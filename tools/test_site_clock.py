"""Tests for the site's clock. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_malfoid_gallery import site_day  # noqa: E402


class SiteDayTest(unittest.TestCase):
    def day(self, iso):
        return site_day(int(datetime.fromisoformat(iso).timestamp() * 1000))

    def test_day_starts_at_midnight_utc(self):
        self.assertEqual(self.day("2026-10-31T23:59:59+00:00"), "2026-10-31")
        self.assertEqual(self.day("2026-11-01T00:00:00+00:00"), "2026-11-01")
        self.assertEqual(self.day("2026-11-01T09:00:00+11:00"), "2026-10-31")


if __name__ == "__main__":
    unittest.main()
