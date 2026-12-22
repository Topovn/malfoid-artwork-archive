"""Hidden like values: lost tweets never fetched count as 0, young tweets rank by the artist's median.

Run: python3 tools/test_like_ranks.py
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_malfoid_gallery as build  # noqa: E402


def work(tweet: str, likes: int | None = None, lost: bool = False) -> dict:
    it: dict = {"a": "Artist", "t": tweet}
    if likes is not None:
        it["v"] = likes
    if lost:
        it["l"] = 1
    return it


class LostLikes(unittest.TestCase):
    def test_last_fetched_count_else_zero(self):
        fetched, never, by_hand, live = work("1", 70, True), work("2", lost=True), work("3", lost=True), work("4")
        build.add_lost_likes([fetched, never, by_hand, live, work("5", 9000)], {"3": 39})
        self.assertNotIn("e", fetched)
        self.assertEqual(never["e"], 0)
        self.assertEqual(by_hand["e"], 39)
        self.assertNotIn("e", live)


class YoungRanks(unittest.TestCase):
    def test_viral_tweets_do_not_lift_a_young_one(self):
        items = [work(str(i), n) for i, n in enumerate((9205, 8872, 672, 497, 65))]
        young = work("9", 464)
        build.add_young_ranks([*items, young], {"9"})
        self.assertEqual(young["g"], 672)

    def test_young_tweet_above_the_median_keeps_its_count(self):
        young = work("9", 800)
        build.add_young_ranks([work("1", 100), work("2", 300), young], {"9"})
        self.assertNotIn("g", young)


if __name__ == "__main__":
    unittest.main()
