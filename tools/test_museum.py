"""Tests for the Museum's choice of works. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_museum import FRAMES, MIN_LIKES, MORE_PAGES, museum_pages, museum_works  # noqa: E402


def work(artist, tweet, likes, i=1, **more):
    """A work with this many likes above the least the Museum takes."""
    return {"f": f"{artist}-{tweet}-{i:02}.jpg", "a": artist, "t": tweet, "i": i, "v": None if likes is None else MIN_LIKES + likes, **more}


class MuseumWorksTest(unittest.TestCase):
    def test_one_work_per_artist_most_liked_first(self):
        items = [work("Ann", "1", 50), work("ann", "2", 90), work("Bob", "3", 70), work("Cat", "4", 100)]
        self.assertEqual(museum_works(items), ["Cat-4-01.jpg", "ann-2-01.jpg", "Bob-3-01.jpg"])

    def test_the_owner_gives_some_artists_more_frames(self):
        items = [work("Bob", str(n), n) for n in (1, 2, 3)] + [work("Bob", "3", 3, i=2), work("Ann", "4", 2)]
        with mock.patch.dict(FRAMES, {"bob": 2}):
            self.assertEqual(museum_works(items), ["Bob-3-01.jpg", "Ann-4-01.jpg", "Bob-2-01.jpg"])

    def test_a_picture_the_owner_adds_to_pages_takes_no_frame(self):
        items = [work("Ann", str(n), n) for n in (1, 2, 3)]
        with mock.patch.dict(FRAMES, {"ann": 2}), mock.patch.dict(MORE_PAGES, {"Ann-3-01.jpg": ["Ann-2-01.jpg"]}):
            self.assertEqual(museum_works(items), ["Ann-3-01.jpg", "Ann-1-01.jpg"])

    def test_a_tweet_stands_for_its_first_image(self):
        self.assertEqual(museum_works([work("Ann", "1", 50, i=2), work("Ann", "1", 50, i=1)]), ["Ann-1-01.jpg"])

    def test_leaves_out_long_videos_h_works_and_works_without_likes(self):
        items = [work("Ann", "1", 90, s=30), work("Ann", "2", 10, s=29), work("Bob", "3", 80, j=1), work("Cat", "4", None),
                 work("Dan", "", 70)]
        self.assertEqual(museum_works(items), ["Ann-2-01.jpg"])

    def test_leaves_out_lost_tweets(self):
        items = [work("Ann", "1", 90, l="Tweet no longer available"), work("Ann", "2", 10), work("Bob", "3", 80, l="Deleted")]
        self.assertEqual(museum_works(items), ["Ann-2-01.jpg"])

    def test_leaves_out_the_artists_the_owner_keeps_off(self):
        self.assertEqual(museum_works([work("Yujacha24", "1", 90), work("qiandaiyiyu", "3", 80), work("Ann", "2", 10)]), ["Ann-2-01.jpg"])

    def test_takes_works_from_the_least_likes_up(self):
        self.assertEqual(museum_works([work("Ann", "1", 0), work("Bob", "2", -1)]), ["Ann-1-01.jpg"])

    def test_the_owner_hangs_picks_with_fewer_likes(self):
        items = [work("Ann", "1", 0), work("Bob", "2", -5), work("Bob", "2", -5, i=2), work("Bob", "3", -1), work("Cat", "4", None)]
        with mock.patch("build_museum.PICKS", {"Bob-2-01.jpg", "Cat-4-01.jpg"}):
            self.assertEqual(museum_works(items), ["Ann-1-01.jpg", "Bob-2-01.jpg", "Cat-4-01.jpg"])

    def test_a_picture_brings_the_other_pictures_of_its_tweet(self):
        items = [work("Ann", "1", 50, i=n) for n in (3, 1, 2)] + [work("Bob", "2", 40)]
        items[0]["f"], items[1]["f"], items[2]["f"] = "a3", "a1", "a2"
        for it in items:
            it.setdefault("x", "jpg")
        self.assertEqual(museum_pages(items, ["a1", items[3]["f"]]), {"a1": ["a2", "a3"]})
        items[2]["x"], items[2]["s"] = "mp4", 2
        self.assertEqual(museum_pages(items, ["a1"]), {"a1": ["a2", "a3"]})
        items[2]["s"] = 30
        self.assertEqual(museum_pages(items, ["a1"]), {"a1": ["a3"]})

    def test_the_owner_adds_pictures_of_other_posts_that_are_on_the_site(self):
        items = [dict(work("Ann", t, 50), x="jpg") for t in "12"]
        self.assertEqual(museum_pages(items, ["Ann-1-01.jpg"], {"Ann-1-01.jpg": ["Ann-2-01.jpg", "gone.jpg"], "Bob-3-01.jpg": ["Ann-2-01.jpg"]}),
                         {"Ann-1-01.jpg": ["Ann-2-01.jpg"]})

    def test_a_corrected_repost_hangs_in_the_place_the_first_post_earned(self):
        items = [dict(work("Ann", "1", 50, i=n), x="jpg") for n in (1, 2)] + [dict(work("Ann", "2", -9, i=n), x="jpg") for n in (1, 2, 3)]
        items.append(dict(work("Bob", "3", 40), x="jpg"))
        swap = {"Ann-1-01.jpg": ["Ann-2-01.jpg", "Ann-2-02.jpg"]}
        works = museum_works(items, swap)
        self.assertEqual(works, ["Ann-2-01.jpg", "Bob-3-01.jpg"])
        self.assertEqual(museum_pages(items, works, {}, swap), {"Ann-2-01.jpg": ["Ann-2-02.jpg"]})
        first = [it for it in items if it["t"] != "2"]
        self.assertEqual(museum_works(first, swap), ["Ann-1-01.jpg", "Bob-3-01.jpg"])
        self.assertEqual(museum_pages(first, ["Ann-1-01.jpg"], {}, swap), {"Ann-1-01.jpg": ["Ann-1-02.jpg"]})


if __name__ == "__main__":
    unittest.main()
