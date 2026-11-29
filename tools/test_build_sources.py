"""Tests for which files the build reads. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_malfoid_gallery as build  # noqa: E402


class SourceFilesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.main = root / "Main"
        self.h = root / "H"
        for path in (
            self.main / "a-2100000000000000001-01.jpg",
            self.main / "_LostTweets" / "b-2100000000000000002-01.jpg",
            self.main / "sub" / "c-2100000000000000003-01.jpg",
            self.main / "both-2100000000000000004-01.jpg",
            self.main / "blocked-2100000000000000005-01.jpg",
            self.h / "both-2100000000000000004-01.jpg",
            self.h / "h-2100000000000000006-01.mp4",
            self.h / "__H.txt",
            self.h / "gallery" / "g-2100000000000000007-01.jpg",
        ):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"x")
        patch = mock.patch.object(build, "blocked_handles", return_value={"blocked"})
        patch.start()
        self.addCleanup(patch.stop)

    def names(self, h_src):
        return [(p.name, lost, from_h) for p, lost, from_h in build.source_files(self.main, h_src)]

    def test_main_top_and_lost(self):
        self.assertEqual(self.names(None), [("a-2100000000000000001-01.jpg", False, False), ("both-2100000000000000004-01.jpg", False, False),
                                            ("b-2100000000000000002-01.jpg", True, False)])

    def test_h_top_level_only(self):
        got = self.names(self.h)
        self.assertIn(("h-2100000000000000006-01.mp4", False, True), got)
        self.assertNotIn("g-2100000000000000007-01.jpg", [n for n, _, _ in got])
        self.assertNotIn("__H.txt", [n for n, _, _ in got])

    def test_h_names_skipped_in_main(self):
        got = self.names(self.h)
        self.assertEqual([x for x in got if x[0] == "both-2100000000000000004-01.jpg"], [("both-2100000000000000004-01.jpg", False, True)])

    def test_blocked_skipped(self):
        self.assertNotIn("blocked-2100000000000000005-01.jpg", [n for n, _, _ in self.names(self.h)])

    def test_h_folder_kept_whenever_main_folder_is_built(self):
        with mock.patch.object(build, "MAIN_SRC", self.main), mock.patch.object(build, "H_SRC", self.h):
            self.assertEqual(build.h_source_for(self.main), self.h)
            self.assertEqual(build.h_source_for(Path(str(self.main) + "/")), self.h)
            self.assertIsNone(build.h_source_for(self.h.parent / "Other"))

    def test_second_site_is_gone(self):
        for name in ("write_second_page", "SECOND_SITE", "MAIN_QUOTE", "NOTE_SLOT"):
            self.assertFalse(hasattr(build, name), name)


if __name__ == "__main__":
    unittest.main()
