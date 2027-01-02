"""Tests for the Hall of Fame's works and pages. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_museum import museum_pages, museum_works  # noqa: E402


def work(artist, tweet, i=1, x="jpg", **more):
    return {"f": f"{artist}-{tweet}-{i:02}.{x}", "a": artist, "t": tweet, "i": i, "x": x, **more}


class MuseumTest(unittest.TestCase):
    def test_keeps_the_list_order_and_leaves_out_works_visitors_cannot_see(self):
        items = [work("Ann", "1"), work("Bob", "2"), work("Cat", "4", j=1), work("Dan", "5", l="Deleted"), work("Eve", "6", z=1)]
        listed = ["Cat-4-01.jpg", "Bob-2-01.jpg", "Dan-5-01.jpg", "Eve-6-01.jpg", "gone.jpg", "Ann-1-01.jpg"]
        self.assertEqual(museum_works(items, listed, {}), ["Bob-2-01.jpg", "Ann-1-01.jpg"])

    def test_a_picture_brings_the_other_pictures_of_its_tweet(self):
        items = [work("Ann", "1", i=3), work("Ann", "1"), work("Ann", "1", i=2), work("Bob", "2")]
        self.assertEqual(museum_pages(items, ["Ann-1-01.jpg", "Bob-2-01.jpg"], {}, {}), {"Ann-1-01.jpg": ["Ann-1-02.jpg", "Ann-1-03.jpg"]})

    def test_short_videos_are_pages_and_long_ones_are_not(self):
        items = [work("Ann", "1"), work("Ann", "1", i=2, x="mp4", s=2), work("Ann", "1", i=3, x="mp4", s=30)]
        self.assertEqual(museum_pages(items, ["Ann-1-01.jpg"], {}, {}), {"Ann-1-01.jpg": ["Ann-1-02.mp4"]})

    def test_the_owner_adds_pictures_of_other_posts_that_are_on_the_site(self):
        items = [work("Ann", "1"), work("Ann", "2")]
        extra = {"Ann-1-01.jpg": ["Ann-2-01.jpg", "gone.jpg"], "Bob-3-01.jpg": ["Ann-2-01.jpg"]}
        self.assertEqual(museum_pages(items, ["Ann-1-01.jpg"], extra, {}), {"Ann-1-01.jpg": ["Ann-2-01.jpg"]})

    def test_a_stand_in_hangs_in_the_place_of_the_work_that_earned_it(self):
        swap = {"Ann-1-01.jpg": ["Ann-2-01.jpg", "Ann-2-02.jpg"]}
        listed = ["Ann-1-01.jpg", "Bob-3-01.jpg"]
        first = [work("Ann", "1"), work("Ann", "1", i=2), work("Bob", "3")]
        items = [*first, *(work("Ann", "2", i=n) for n in (1, 2, 3))]
        self.assertEqual(museum_works(items, listed, swap), ["Ann-2-01.jpg", "Bob-3-01.jpg"])
        self.assertEqual(museum_pages(items, ["Ann-2-01.jpg"], {}, swap), {"Ann-2-01.jpg": ["Ann-2-02.jpg"]})
        self.assertEqual(museum_works(first, listed, swap), listed)
        self.assertEqual(museum_pages(first, listed, {}, swap), {"Ann-1-01.jpg": ["Ann-1-02.jpg"]})


if __name__ == "__main__":
    unittest.main()
