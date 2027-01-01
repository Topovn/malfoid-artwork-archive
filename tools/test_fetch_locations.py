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


WORLD = {"countries": [
    {"n": "Spain", "r": ["Europe"], "f": "es"}, {"n": "Norway", "r": ["Europe"], "f": "no"},
    {"n": "Japan", "r": ["Asia", "East Asia"], "f": "jp"}, {"n": "Taiwan", "r": ["Asia", "East Asia"], "f": "tw"},
    {"n": "Guinea", "r": ["Africa"]}, {"n": "Papua New Guinea", "r": ["Oceania"]},
]}


def answer(place):
    return 200, {"code": 200, "about_account": {"based_in": place}}


class FetchLocations(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        manifest = self.dir / "manifest.json"
        manifest.write_text(json.dumps({"items": [{"a": a} for a in ("Ann", "ann", "Bob", "Cid", "not a handle")]}))
        (self.dir / "world.json").write_text(json.dumps(WORLD))
        for name, value in {"CACHE": self.dir / "cache.json", "SITE_FILE": self.dir / "site" / "locations.json",
                            "WORLD": self.dir / "world.json", "SET_BY_HAND": self.dir / "set.json",
                            "full_manifest": lambda: manifest}.items():
            patch = mock.patch.object(fl, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def run_main(self, answers, profiles=None):
        """Run the tool with these answers and profile locations by handle; returns the handles whose place it asked for."""
        asked = []

        def get_json(url):
            if not url.endswith("/about"):
                written = (profiles or {}).get(url.split("/")[-1].lower())
                return (404, None) if written is None else (200, {"user": {"location": written}})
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

    def test_a_region_gives_way_to_the_country_on_the_profile(self):
        self.run_main({"ann": answer("East Asia"), "bob": answer("East Asia"), "cid": answer("Spain")},
                      {"ann": "Japan!", "bob": "Spain", "cid": "Japan"})
        self.assertEqual(self.site(), {"ann": "Japan", "bob": "East Asia", "cid": "Spain"})

    def test_a_profile_that_did_not_come_is_asked_for_again(self):
        self.run_main({h: answer("East Asia") for h in ("ann", "bob", "cid")}, {"bob": ""})
        self.assertEqual(self.run_main({}, {"ann": "Taiwan"}), [])
        self.assertEqual(self.site(), {"ann": "Taiwan", "bob": "East Asia", "cid": "East Asia"})

    def test_a_place_set_by_hand_wins(self):
        fl.SET_BY_HAND.write_text('{"ann": "Japan"}')
        self.run_main({h: answer("Spain") for h in ("ann", "bob", "cid")})
        self.assertEqual(self.site()["ann"], "Japan")

    def test_what_counts_as_naming_a_country(self):
        within = fl.Countries(WORLD).within
        for region, text, country in [
            ("East Asia", "🇯🇵 osaka", "Japan"), ("East Asia", "日本", "Japan"), ("East Asia", "日本語 OK", None),
            ("East Asia", "JP", "Japan"), ("Europe", "NO AI", None), ("East Asia", "Japan / Taiwan", None),
            ("Africa", "Papua New Guinea", None), ("Europe", "ESPAÑA", "Spain"), ("Europe", "Spainful", None),
        ]:
            with self.subTest(text):
                self.assertEqual(within(region, text), country)


if __name__ == "__main__":
    unittest.main()
