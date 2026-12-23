"""Tests for the Comic tag following a whole tweet. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_malfoid_gallery as build  # noqa: E402
import detect_comics  # noqa: E402


def works(*spec, tweet="2100000000000000001"):
    """One tweet's works from (filename, tagged as comic) pairs."""
    items = []
    for name, comic in spec:
        item = {"f": name, "t": tweet, "a": "artist", "x": name.rsplit(".", 1)[1]}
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



def numbered(artist, *spec, tweet="2100000000000000002"):
    """One tweet's works by artist from (image number, extension, measured as comic) triples."""
    items = []
    for i, ext, comic in spec:
        item = {"f": f"{artist}-{tweet}-{i:02}.{ext}", "t": tweet, "a": artist, "i": i, "x": ext}
        if comic:
            item["c"] = 1
        items.append(item)
    return items


class ImageCountComicTest(unittest.TestCase):
    """Vlakdra's tweets are comics exactly when they hold three images or more."""

    def test_one_or_two_images_are_not_comics_even_when_measured_so(self):
        items = numbered("Vlakdra", (1, "jpg", True), tweet="1") + numbered("Vlakdra", (1, "jpg", True), (2, "png", True), tweet="2")
        build.tag_tweet_comics(items, {})
        self.assertEqual(tagged(items), [])

    def test_three_images_or_more_are_comics_even_when_measured_not(self):
        items = numbered("Vlakdra", (1, "jpg", False), (2, "jpg", True), (3, "jpg", False))
        build.tag_tweet_comics(items, {})
        self.assertEqual(len(tagged(items)), 3)

    def test_a_high_image_number_counts_images_left_out(self):
        items = numbered("Vlakdra", (2, "jpg", False), (4, "jpg", False), tweet="1") + numbered("Vlakdra", (15, "jpg", False), tweet="2")
        build.tag_tweet_comics(items, {})
        self.assertEqual(len(tagged(items)), 3)

    def test_animations_count_towards_the_size_but_are_not_tagged(self):
        items = numbered("Vlakdra", (1, "jpg", False), (2, "jpg", False), (3, "mp4", False))
        build.tag_tweet_comics(items, {})
        self.assertEqual([f.rsplit(".", 1)[1] for f in tagged(items)], ["jpg", "jpg"])

    def test_the_owners_corrections_win(self):
        items = numbered("Vlakdra", (1, "jpg", False), tweet="1") + numbered("Vlakdra", (1, "jpg", True), (2, "jpg", True), (3, "jpg", True), tweet="2")
        build.tag_tweet_comics(items, {"comic": [items[0]["f"]], "art": [items[2]["f"]]})
        self.assertEqual(tagged(items), [items[0]["f"], items[1]["f"], items[3]["f"]])

    def test_the_handle_matches_in_any_case(self):
        items = numbered("vlakdra", (1, "jpg", True))
        build.tag_tweet_comics(items, {})
        self.assertEqual(tagged(items), [])

    def test_other_artists_keep_the_half_rule(self):
        items = numbered("someone", (1, "jpg", True), tweet="1") + numbered("someone", (1, "jpg", True), (2, "jpg", False), (3, "jpg", False), tweet="2")
        build.tag_tweet_comics(items, {})
        self.assertEqual(tagged(items), [items[0]["f"], items[1]["f"]])


if __name__ == "__main__":
    unittest.main()


class WdComicTest(unittest.TestCase):
    def test_wd_comic_and_koma_tags_make_a_comic(self):
        for tag in ("comic", "2koma", "4koma"):
            self.assertTrue(detect_comics.is_comic("a.jpg", None, {}, {tag: 0.6}), tag)
        self.assertFalse(detect_comics.is_comic("a.jpg", None, {}, {"comic": 0.3}))
        self.assertFalse(detect_comics.is_comic("a.jpg", None, {}, {"speech_bubble": 0.9}))

    def test_owner_art_mark_beats_wd_tags(self):
        self.assertFalse(detect_comics.is_comic("a.jpg", None, {"art": ["a.jpg"]}, {"comic": 0.9}))
