"""A dropped connection is retried, not fatal. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import http.client
import io
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_followers  # noqa: E402
import fetch_likes  # noqa: E402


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


if __name__ == "__main__":
    unittest.main()
