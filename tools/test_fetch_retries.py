"""A dropped connection is retried, not fatal. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import contextlib
import http.client
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import confirm_gone  # noqa: E402
import fetch_followers  # noqa: E402
import fetch_likes  # noqa: E402
import fetch_texts  # noqa: E402


class Reply(io.BytesIO):
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class RetryTest(unittest.TestCase):
    def test_dropped_connection_is_retried(self):
        replies = [http.client.RemoteDisconnected("Remote end closed connection without response"),
                   Reply(json.dumps({"favorite_count": 7}).encode())]

        def urlopen(*args, **kwargs):
            r = replies.pop(0)
            if isinstance(r, Exception):
                raise r
            return r

        with mock.patch("urllib.request.urlopen", urlopen), mock.patch("time.sleep"), mock.patch.object(fetch_likes, "pace"):
            self.assertEqual(fetch_likes.get_json("https://example.invalid/"), (200, {"favorite_count": 7}))


class GoneTest(unittest.TestCase):
    def fetch(self, replies):
        def urlopen(*args, **kwargs):
            r = replies.pop(0)
            if isinstance(r, Exception):
                raise r
            return r

        with mock.patch("urllib.request.urlopen", urlopen), mock.patch("time.sleep"), mock.patch.object(fetch_followers, "pace"):
            return fetch_followers.fetch("Artist")

    def test_live_account_answering_not_found_now_and_then_is_counted(self):
        not_found = Reply(json.dumps({"code": 404, "message": "User not found"}).encode())
        found = Reply(json.dumps({"code": 200, "user": {"followers": 623}}).encode())
        self.assertEqual(self.fetch([not_found, found]), ("artist", 623, "ok"))

    def test_account_is_gone_once_every_answer_says_so(self):
        replies = [Reply(json.dumps({"code": 404}).encode()) for _ in range(fetch_followers.GONE_TRIES)]
        self.assertEqual(self.fetch(replies), ("artist", None, "gone"))
        self.assertEqual(replies, [])


class SettleTest(unittest.TestCase):
    """A count is refetched on every run until one is taken a week after both the posting and the saving, then never again."""
    DAY = 86400
    TWEET = "1627515696073650176"  # posted 2023-02-20

    def needs(self, at_days, added_days, status="ok", cutoff=None):
        posted = fetch_likes.posted_at(self.TWEET)
        entry = {"status": status, "likes": 63, "at": posted + at_days * self.DAY}
        return fetch_likes.needs_fetch(self.TWEET, entry, cutoff=cutoff, added=posted + added_days * self.DAY)

    def test_old_post_saved_recently_is_refetched(self):
        self.assertTrue(self.needs(at_days=1000, added_days=997))

    def test_old_post_stops_once_a_count_is_taken_a_week_after_saving(self):
        self.assertFalse(self.needs(at_days=1005, added_days=997))

    def test_new_post_is_refetched_during_its_first_week(self):
        self.assertTrue(self.needs(at_days=2, added_days=1))

    def test_new_post_stops_once_a_count_is_taken_after_both_weeks(self):
        self.assertFalse(self.needs(at_days=8, added_days=0))

    def test_gone_tweet_is_never_refetched(self):
        self.assertFalse(self.needs(at_days=2, added_days=1, status="gone"))

    def test_failed_fetch_is_retried(self):
        self.assertTrue(self.needs(at_days=1005, added_days=0, status="failed"))

    def test_cutoff_refetches_settled_and_gone_tweets_fetched_before_it(self):
        cutoff = fetch_likes.posted_at(self.TWEET) + 2000 * self.DAY
        self.assertTrue(self.needs(at_days=1005, added_days=0, cutoff=cutoff))
        self.assertTrue(self.needs(at_days=1005, added_days=0, status="gone", cutoff=cutoff))
        self.assertFalse(self.needs(at_days=2005, added_days=0, cutoff=cutoff))



class ConfirmGoneTest(unittest.TestCase):
    """A tweet or account not known to be gone is only recorded as gone if it still is in every round of asking again."""
    TWEET = "2106060614028472360"

    def run_main(self, module, item, answers, cache):
        saved = {}
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "manifest.json"
            manifest.write_text(json.dumps({"items": [item]}))
            with mock.patch.object(module, "MANIFESTS", (manifest,)), \
                    mock.patch.object(module, "read_cache", lambda *a, **k: dict(cache)), \
                    mock.patch.object(module, "write_cache", lambda path, data, *a, **k: saved.update(data)), \
                    mock.patch.object(module, "fetch", side_effect=answers), \
                    mock.patch.object(module, "resolve_renames", create=True), \
                    mock.patch("time.sleep"), mock.patch("sys.argv", ["prog"]), \
                    contextlib.redirect_stdout(io.StringIO()):
                module.main()
        return saved

    def test_tweet_live_on_second_ask_is_counted(self):
        item = {"t": self.TWEET, "d": 0, "a": "Artist"}
        saved = self.run_main(fetch_likes, item, [(self.TWEET, None, "gone", "This post was deleted by the post author."), (self.TWEET, 462, "ok", None)], {})
        self.assertEqual((saved[self.TWEET]["likes"], saved[self.TWEET]["status"]), (462, "ok"))

    def test_tweet_already_gone_is_not_asked_twice(self):
        item = {"t": self.TWEET, "d": 0, "a": "Artist"}
        cache = {self.TWEET: {"likes": 5, "status": "gone", "at": 0}}
        saved = self.run_main(fetch_likes, item, [(self.TWEET, None, "gone", "This post was deleted by the post author.")], cache)
        self.assertEqual((saved[self.TWEET]["likes"], saved[self.TWEET]["status"]), (5, "gone"))

    def test_never_counted_tweet_already_gone_is_not_asked_twice(self):
        item = {"t": self.TWEET, "d": 0, "a": "Artist"}
        cache = {self.TWEET: {"likes": None, "status": "gone", "at": 0}}
        saved = self.run_main(fetch_likes, item, [(self.TWEET, None, "gone", "This post was deleted by the post author.")], cache)
        self.assertEqual((saved[self.TWEET]["likes"], saved[self.TWEET]["status"]), (None, "gone"))

    def test_tweet_gone_in_every_round_is_recorded_gone(self):
        item = {"t": self.TWEET, "d": 0, "a": "Artist"}
        answers = [(self.TWEET, None, "gone", "This post was deleted by the post author.")] * (1 + confirm_gone.CONFIRM_ROUNDS)
        saved = self.run_main(fetch_likes, item, answers, {})
        self.assertEqual(saved[self.TWEET]["status"], "gone")
        self.assertEqual(saved[self.TWEET]["reason"], "This post was deleted by the post author.")

    def test_account_live_on_second_ask_is_counted(self):
        item = {"t": self.TWEET, "d": 0, "a": "Artist"}
        saved = self.run_main(fetch_followers, item, [("artist", None, "gone"), ("artist", 7088, "ok")], {})
        self.assertEqual((saved["artist"]["followers"], saved["artist"]["status"]), (7088, "ok"))


class TombstoneTest(unittest.TestCase):
    """FxTwitter supplies the count first. Its "not found" answer is checked against X's embed endpoint,
    which answers a live sensitive tweet with an empty tombstone and an unavailable one with X's reason.
    Only that reason settles a tweet as gone."""
    TWEET = "2106913190839787790"
    EMPTY = {"__typename": "TweetTombstone", "tombstone": {}}
    DELETED = {"__typename": "TweetTombstone",
               "tombstone": {"text": {"text": "This post was deleted by the post author. Learn more", "entities": []}}}
    FX_NOT_FOUND = {"code": 404, "message": "NOT_FOUND", "tweet": None}

    # Replies in the order the services must be asked: FxTwitter first, then X's embed endpoint.
    SERVICES = ("https://api.fxtwitter.com/", "https://cdn.syndication.twimg.com/")

    def served(self, module, replies):
        replies, asked = list(replies), []

        def get_json(url):
            self.assertTrue(url.startswith(self.SERVICES[len(asked)]), f"request {len(asked) + 1} went to {url}")
            asked.append(url)
            return replies.pop(0)
        return mock.patch.object(module, "get_json", side_effect=get_json)

    def answers(self, *replies):
        return self.served(fetch_likes, replies)

    def test_reason_is_read_from_the_tombstone(self):
        self.assertEqual(fetch_likes.tombstone_reason(self.DELETED), "This post was deleted by the post author.")
        self.assertIsNone(fetch_likes.tombstone_reason(self.EMPTY))
        self.assertIsNone(fetch_likes.tombstone_reason(None))

    def test_likes_come_from_fxtwitter_first(self):
        with self.answers((200, {"code": 200, "tweet": {"likes": 21}})):
            self.assertEqual(fetch_likes.fetch(self.TWEET), (self.TWEET, 21, "ok", None))

    def test_likes_of_tweet_fxtwitter_misses_come_from_x(self):
        with self.answers((404, self.FX_NOT_FOUND), (200, {"favorite_count": 21, "__typename": "Tweet"})):
            self.assertEqual(fetch_likes.fetch(self.TWEET), (self.TWEET, 21, "ok", None))

    def test_likes_of_live_sensitive_tweet_x_cannot_see_are_failed_not_gone(self):
        with self.answers((404, self.FX_NOT_FOUND), (200, self.EMPTY)):
            self.assertEqual(fetch_likes.fetch(self.TWEET), (self.TWEET, None, "http 404", None))

    def test_tweet_with_a_reason_is_gone_with_it(self):
        with self.answers((404, self.FX_NOT_FOUND), (200, self.DELETED)):
            self.assertEqual(fetch_likes.fetch(self.TWEET),
                             (self.TWEET, None, "gone", "This post was deleted by the post author."))

    def text_fetch(self, *replies):
        with self.served(fetch_texts, replies):
            return fetch_texts.fetch(self.TWEET)

    def test_text_of_live_sensitive_tweet_fxtwitter_misses_is_failed_not_gone(self):
        self.assertEqual(self.text_fetch((404, self.FX_NOT_FOUND), (200, self.EMPTY)), (self.TWEET, None, None, "http 404"))

    def test_text_of_tweet_with_a_reason_is_gone(self):
        self.assertEqual(self.text_fetch((404, self.FX_NOT_FOUND), (200, self.DELETED)), (self.TWEET, None, None, "gone"))

    def test_text_comes_from_fxtwitter(self):
        self.assertEqual(self.text_fetch((200, {"code": 200, "tweet": {"text": "Malfoid ", "replying_to": None}})),
                         (self.TWEET, "Malfoid", None, "ok"))

if __name__ == "__main__":
    unittest.main()
