"""Tests for the Comic tag following a whole tweet. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_malfoid_gallery as build  # noqa: E402


def works(*spec, tweet="2100000000000000001"):
    """One tweet's works from (filename, tagged as comic) pairs."""
    items = []
    for name, comic in spec:
        item = {"f": name, "t": tweet, "x": name.rsplit(".", 1)[1]}
        if comic:
            item["c"] = 1
        items.append(item)
    return items


def tagged(items):
    return [it["f"] for it in items if it.get("c")]


class TweetComicTest(unittest.TestCase):
    def test_half_tagged_tags_the_rest(self):
        items = works(("a.jpg", True), ("b.jpg", True), ("c.png", False), ("d.webp", False))
        build.tag_tweet_comics(items, {})
        self.assertEqual(tagged(items), ["a.jpg", "b.jpg", "c.png", "d.webp"])

    def test_under_half_leaves_the_rest(self):
        items = works(("a.jpg", True), ("b.jpg", False), ("c.jpg", False))
        build.tag_tweet_comics(items, {})
        self.assertEqual(tagged(items), ["a.jpg"])

    def test_manual_not_comic_stays_untagged(self):
        items = works(("a.jpg", True), ("b.jpg", False), ("c.jpg", False), ("d.jpg", True))
        build.tag_tweet_comics(items, {"art": ["b.jpg"]})
        self.assertEqual(tagged(items), ["a.jpg", "c.jpg", "d.jpg"])

    def test_animations_neither_count_nor_get_tagged(self):
        items = works(("a.jpg", True), ("b.jpg", False), ("c.gif", False), ("d.mp4", False))
        build.tag_tweet_comics(items, {})
        self.assertEqual(tagged(items), ["a.jpg", "b.jpg"])

    def test_tweets_are_judged_separately(self):
        items = works(("a.jpg", True), tweet="1") + works(("b.jpg", False), tweet="2")
        build.tag_tweet_comics(items, {})
        self.assertEqual(tagged(items), ["a.jpg"])

    def test_works_without_a_tweet_id_are_not_grouped(self):
        items = works(("a.jpg", True), ("b.jpg", False), tweet="")
        build.tag_tweet_comics(items, {})
        self.assertEqual(tagged(items), ["a.jpg"])


if __name__ == "__main__":
    unittest.main()
