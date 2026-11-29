"""Tests for the caches split between data/ and data/private/. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import caches  # noqa: E402


class SplitCacheTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "cache.json"
        self.private = Path(tmp.name) / "private"
        for target, value in (("PRIVATE_CACHES", self.private),):
            patch = mock.patch.object(caches, target, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.keys({"b.jpg", "2"}, set())

    def keys(self, second, main):
        patch = mock.patch.object(caches, "folder_keys", return_value=(second, main))
        patch.start()
        self.addCleanup(patch.stop)

    def public(self):
        return json.loads(self.path.read_text())

    def test_second_only_entries_stay_out_of_the_public_file(self):
        data = {"files": {"a.jpg": 1, "b.jpg": 2}, "tweets": {"1": 1, "2": 2}}
        caches.write_cache(self.path, data, groups=("files", "tweets"))
        self.assertEqual(self.public(), {"files": {"a.jpg": 1}, "tweets": {"1": 1}})
        self.assertEqual(caches.read_cache(self.path, groups=("files", "tweets")), data)

    def test_lists_split_too(self):
        data = {"comic": ["a.jpg", "b.jpg"], "art": []}
        caches.write_cache(self.path, data, groups=("comic", "art"))
        self.assertEqual(self.public(), {"comic": ["a.jpg"], "art": []})
        self.assertEqual(caches.read_cache(self.path, groups=("comic", "art")), data)

    def test_private_entry_stays_private_after_its_file_is_gone(self):
        caches.write_cache(self.path, {"2": 1})
        self.keys(set(), set())
        caches.write_cache(self.path, caches.read_cache(self.path))
        self.assertEqual(self.public(), {})

    def test_entry_the_main_site_gains_becomes_public(self):
        caches.write_cache(self.path, {"2": 1})
        self.keys(set(), {"2"})
        caches.write_cache(self.path, caches.read_cache(self.path))
        self.assertEqual(self.public(), {"2": 1})
        self.assertEqual(caches.read_cache(self.path), {"2": 1})

    def test_missing_file_gives_the_default(self):
        self.assertEqual(caches.read_cache(self.path), {})


if __name__ == "__main__":
    unittest.main()
