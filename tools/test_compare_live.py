"""Tests for tools/compare_live.py. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from compare_live import compare  # noqa: E402


def site(items, followers=None, picks=(), texts=None):
    return {
        "data/manifest.json": {"items": items, "followers": followers or {}, "totals": {"works": len(items)}},
        "data/picks.json": {"picks": list(picks)},
        "data/texts.json": texts or {},
    }


class CompareTest(unittest.TestCase):
    def test_works_counts_and_tags(self):
        live = site([{"f": "a-1-01.jpg", "a": "a", "v": 10, "b": 5, "r": "g"},
                     {"f": "b-2-01.jpg", "a": "b", "v": 3}],
                    followers={"a": 100, "b": 7}, picks=["b-2-01.jpg"], texts={"1": "hi"})
        local = site([{"f": "a-1-01.jpg", "a": "a", "v": 25, "b": 5, "r": "s", "c": 1},
                      {"f": "c-3-01.jpg", "a": "c"}],
                     followers={"a": 120, "c": 4}, picks=["c-3-01.jpg"], texts={"1": "hi", "3": "new"})
        d = compare(live, local)
        self.assertEqual([i["f"] for i in d["added"]], ["c-3-01.jpg"])
        self.assertEqual([i["f"] for i in d["removed"]], ["b-2-01.jpg"])
        self.assertEqual(d["likes"], {"a-1-01.jpg": (10, 25)})
        self.assertEqual(d["ratings"], {"a-1-01.jpg": ("g", "s")})
        self.assertEqual(d["danbooru"], {})
        self.assertEqual(d["comic"], {"a-1-01.jpg": (None, 1)})
        self.assertEqual(d["followers"], {"a": (100, 120), "b": (7, None), "c": (None, 4)})
        self.assertEqual(d["picks"], (["c-3-01.jpg"], ["b-2-01.jpg"]))
        self.assertEqual(d["texts"], (["3"], [], []))

    def test_identical_sites_differ_in_nothing(self):
        s = site([{"f": "a-1-01.jpg", "a": "a", "v": 1}], followers={"a": 1}, picks=["a-1-01.jpg"])
        d = compare(s, s)
        for key in ("added", "removed", "likes", "danbooru", "ratings", "comic", "artist", "original", "followers"):
            self.assertFalse(d[key], key)


if __name__ == "__main__":
    unittest.main()
