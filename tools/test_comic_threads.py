"""Tests for grouping comics posted over several tweets. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import comic_threads as threads  # noqa: E402

BASE = 2110607089613873615
MINUTE = 60_000 << 22
NONE = {"threads": [], "apart": []}


def posts(*texts, gap=MINUTE, reply=None):
    """An artist's tweets, as (items, texts, IDs); all but the first answer "reply"."""
    ids = [str(BASE + n * gap) for n in range(len(texts))]
    return ([{"a": "artist", "t": t} for t in ids],
            {t: {"text": text, "reply": reply if n else None} for n, (t, text) in enumerate(zip(ids, texts))}, ids)


class FindTest(unittest.TestCase):
    def test_numbered_tweets_make_a_thread(self):
        items, texts, ids = posts("Page 1/3", "Pages 2-3/3", "Something else")
        self.assertEqual(threads.find(items, texts, NONE), [ids[:2]])

    def test_a_cover_answered_by_page_one_leads(self):
        items, texts, ids = posts("My comic!", "Page 1/2", "Page 2/2", reply="artist")
        self.assertEqual(threads.find(items, texts, NONE), [ids])

    def test_dates_and_far_apart_tweets_are_left_alone(self):
        self.assertEqual(threads.find(*posts("Day 12/11", "Day 13/11")[:2], NONE), [])
        self.assertEqual(threads.find(*posts("1/2", "2/2", gap=MINUTE * 60 * 24 * 40)[:2], NONE), [])

    def test_decided_tweets_are_not_listed(self):
        items, texts, ids = posts("1/2", "2/2")
        self.assertEqual(threads.find(items, texts, {"threads": [], "apart": [ids]}), [])


    def test_an_unknown_total_can_end_as_a_number(self):
        items, texts, ids = posts("1/?", "2-3/?", "4/4")
        self.assertEqual(threads.find(items, texts, NONE), [ids])


class FindNextTest(unittest.TestCase):
    def following(self, *texts, grouped, apart=()):
        items, cache, ids = posts(*texts)
        decisions = {"threads": [ids[:grouped]], "apart": [[ids[n]] for n in apart]}
        return [(ids.index(t), why) for t, (_, why) in threads.find_next(items, cache, decisions).items()]

    def test_next_numbers_follow_one_another(self):
        self.assertEqual(self.following("1/4", "2/4", "3/4", "4/4", "Hello", grouped=2),
                         [(2, "next page number"), (3, "next page number")])

    def test_a_missing_page_is_found_months_later(self):
        items, cache, ids = posts("1/3", "2/3", "3/3", "1/?", gap=MINUTE * 60 * 24 * 40)
        found = threads.find_next(items, cache, {"threads": [ids[:2]], "apart": []})
        self.assertEqual(list(found), [ids[2]])

    def test_same_title(self):
        self.assertEqual(self.following("Earrings #a", "Earrings 2", "A cat", "Earrings 3\n\nnote", grouped=2), [(3, "same title")])

    def test_unnumbered_post_while_the_last_page_is_missing(self):
        self.assertEqual(self.following("1/3", "2/3", "The end!", grouped=2), [(2, "thread stops at 2/3")])
        self.assertEqual(self.following("1/3", "2/3", "The end!", "A cat", grouped=3), [])

    def test_decided_tweets_are_not_listed(self):
        self.assertEqual(self.following("1/3", "2/3", "A cat", grouped=2, apart=[2]), [])


class MarkTest(unittest.TestCase):
    def test_works_carry_the_first_tweet(self):
        items = [{"t": "1"}, {"t": "2"}, {"t": "3", "th": "9"}]
        self.assertEqual(threads.mark(items, [["1", "2"]]), 1)
        self.assertEqual(items, [{"t": "1", "th": "1"}, {"t": "2", "th": "1"}, {"t": "3"}])


if __name__ == "__main__":
    unittest.main()
