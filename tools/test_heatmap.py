"""Tests for tools/build_heatmap.py. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_heatmap as bh  # noqa: E402

WORLD = {"countries": [{"n": "Japan", "r": ["Asia", "East Asia"]}, {"n": "Norway", "r": ["Europe"]}, {"n": "Malta", "r": ["Europe"]},
                       {"n": "Fiji", "r": ["Oceania"]}]}


def works(handle: str, hours: list[int]) -> list[dict]:
    return [{"a": handle, "p": bh.FILM_FROM + h * bh.HOUR_MS, "d": 0} for h in hours]


class HeatmapTest(unittest.TestCase):
    def setUp(self):
        self.countries = bh.Countries(WORLD)
        based = {"Japan": 11, "Norway": 10, "Malta": 1, "Fiji": 2, "Europe": 1, "Africa": 9}
        self.locations = {f"{p}{i}".lower(): p for p, n in based.items() for i in range(n)}
        self.items = [w for i, h in enumerate(self.locations) for w in works(h, [i, i + 100])] + works("raymnd_x", [5])
        self.places = bh.places_of(self.items, self.locations | {"raymnd_x": "Japan"}, self.countries)

    def test_few_artists_count_in_their_region_or_other(self):
        self.assertEqual(bh.map_totals(self.items, self.places, self.countries),
                         [{"n": "Europe", "a": 12, "w": 24}, {"n": "Japan", "a": 11, "w": 22}, {"n": "Other", "a": 11, "w": 22}])

    def test_films_name_only_countries_of_many_and_count_every_work(self):
        bh.STEP_ARTISTS, kept = 5, bh.STEP_ARTISTS
        self.addCleanup(setattr, bh, "STEP_ARTISTS", kept)
        films = bh.film_steps(self.items, self.places, bh.named_countries(self.places, self.countries))
        self.assertEqual(list(films), ["Japan"])
        self.assertEqual(sum(films["Japan"][1::2]), 22)
        self.assertEqual(films["Japan"][:6], [0, 1, 4, 4, 9, 5])  # the start, which counts toward the first step of five artists

    def test_published_file_holds_no_handles(self):
        data = json.loads(bh.OUT.read_text())
        self.assertEqual(set(data), {"at", "map", "films"})
        names = {c["n"] for c in json.loads(bh.WORLD.read_text())["countries"]}
        self.assertLessEqual(set(data["films"]), names)
        self.assertTrue(all(set(p) == {"n", "a", "w"} and p["a"] > bh.MIN_ARTISTS for p in data["map"]))


class PublicCopyTest(unittest.TestCase):
    def test_places_are_not_published(self):
        self.assertFalse((bh.PUBLIC_SITE / "data" / "locations.json").exists())


if __name__ == "__main__":
    unittest.main()
