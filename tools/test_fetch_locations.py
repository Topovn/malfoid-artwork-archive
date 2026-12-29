"""Run with: python3 -m unittest tools/test_fetch_locations.py"""

from __future__ import annotations

import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_locations as fl  # noqa: E402


def answer(place):
    return 200, {"code": 200, "about_account": {"based_in": place}}


class FetchLocations(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        manifest = self.dir / "manifest.json"
        manifest.write_text(json.dumps({"items": [{"a": a} for a in ("Ann", "ann", "Bob", "Cid", "not a handle")]}))
        for name, value in {"CACHE": self.dir / "cache.json", "SITE_FILE": self.dir / "site" / "locations.json",
                            "full_manifest": lambda: manifest}.items():
            patch = mock.patch.object(fl, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def run_main(self, answers):
        """Run the tool with these answers by handle; returns the handles asked for."""
        asked = []

        def get_json(url):
            handle = url.split("/")[-2].lower()  # X ignores case
            asked.append(handle)
            return answers[handle]

        with (mock.patch.object(fl, "get_json", get_json), mock.patch("confirm_gone.CONFIRM_WAIT", 0),
              mock.patch.object(sys, "argv", ["fetch_locations.py"]), mock.patch("builtins.print")):
            fl.main()
        return asked

    def site(self):
        return json.loads(fl.SITE_FILE.read_text())

    def test_only_known_places_reach_the_page(self):
        self.run_main({"ann": answer("Spain"), "bob": answer(None), "cid": (404, None)})
        self.assertEqual(self.site(), {"ann": "Spain"})

    def test_a_second_run_asks_only_for_failed_lookups(self):
        self.run_main({"ann": answer("Spain"), "bob": (0, None), "cid": (404, None)})
        self.assertEqual(self.run_main({"bob": answer("East Asia")}), ["bob"])
        self.assertEqual(self.site(), {"ann": "Spain", "bob": "East Asia"})

    def test_an_account_that_disappears_keeps_its_place(self):
        fl.dump(fl.CACHE, {k: {"place": "Spain", "status": "ok", "at": 0 if k == "ann" else time.time()}
                           for k in ("ann", "bob", "cid")})
        self.run_main({"ann": (404, None)})
        self.assertEqual(self.site()["ann"], "Spain")


if __name__ == "__main__":
    unittest.main()
