"""Tests for the private settings in tools/site_paths.py. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import importlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import site_paths  # noqa: E402


class SettingsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.settings = self.tmp / "settings.json"
        for name, value in (("SETTINGS", self.settings), ("HARVEST_ROOT", self.tmp / "harvest")):
            patch = mock.patch.object(site_paths, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def test_settings_missing_is_empty(self):
        self.assertEqual(site_paths.settings(), {})
        self.assertIsNone(site_paths.h_source())

    def test_h_src_from_settings(self):
        self.settings.write_text(json.dumps({"h_src": "Some Folder", "ratings": {"e": "Explicit"}}))
        self.assertEqual(site_paths.h_source(), self.tmp / "harvest" / "Some Folder")
        self.assertEqual(site_paths.settings()["ratings"], {"e": "Explicit"})

    def test_no_h_src_means_none(self):
        self.settings.write_text(json.dumps({"ratings": {}}))
        self.assertIsNone(site_paths.h_source())

    def test_second_site_is_gone(self):
        for name in ("second_site", "SECOND_SRC", "SECOND_CONFIG", "audience_arg"):
            self.assertFalse(hasattr(importlib.reload(site_paths), name), name)



class SkipListTest(unittest.TestCase):
    TEXT = ("# Skipped artists: left out.\n# One X handle per line, any case.\n\n# Reposters: copy art\nRp\n\n"
            "# AI: post AI-made images\nBot  # tweet labelled Made with AI\n\n# Blocked: hate speech\nBad\n")

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "skip_artists.txt"
        self.path.write_text(self.TEXT)
        patch = mock.patch.object(site_paths, "SKIP_ARTISTS", self.path)
        patch.start()
        self.addCleanup(patch.stop)

    def test_sections_and_notes(self):
        self.assertEqual(site_paths.skip_list(), {"rp": "Reposters", "bot": "AI", "bad": "Blocked"})
        self.assertEqual(site_paths.skipped_handles(), {"rp", "bot", "bad"})
        self.assertEqual(site_paths.ai_handles(), {"bot"})

    def test_add_to_end_of_section_once(self):
        self.assertEqual(site_paths.add_skipped("AI", {"@New": "bio says AI", "BOT": "", "other": ""}), ["New", "other"])
        self.assertEqual(site_paths.add_skipped("Reposters", {"new": ""}), [])
        self.assertEqual(self.path.read_text(), self.TEXT.replace(
            "with AI\n", "with AI\nNew  # bio says AI\nother\n"))
        self.assertEqual(site_paths.ai_handles(), {"bot", "new", "other"})

    def test_missing_section_stops(self):
        with self.assertRaises(SystemExit):
            site_paths.add_skipped("Nope", {"x": ""})
        self.assertEqual(self.path.read_text(), self.TEXT)


if __name__ == "__main__":
    unittest.main()
