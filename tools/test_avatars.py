"""Tests for the artists' profile pictures. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_malfoid_gallery as build  # noqa: E402
import fetch_avatars  # noqa: E402
import site_paths  # noqa: E402


class PictureUrlTest(unittest.TestCase):
    def test_bigger_size(self):
        url = "https://pbs.twimg.com/profile_images/1/abc_normal.jpg"
        self.assertEqual(fetch_avatars.picture_url({"avatar_url": url}),
                         "https://pbs.twimg.com/profile_images/1/abc_bigger.jpg")

    def test_embed_user_and_other_sizes(self):
        url = "https://pbs.twimg.com/profile_images/1/abc_200x200.png"
        self.assertEqual(fetch_avatars.picture_url({"profile_image_url_https": url}),
                         "https://pbs.twimg.com/profile_images/1/abc_bigger.png")

    def test_picture_from_tweets(self):
        answers = {"1": (404, None), "2": (200, {"tweet": {"author": {"avatar_url": "https://x/p/a_normal.jpg"}}})}
        with mock.patch.object(fetch_avatars, "get_json", side_effect=lambda url: answers.get(url.split("=")[-1].split("/")[-1].split("&")[0], (404, None))):
            self.assertEqual(fetch_avatars.picture_from_tweets(["1", "2"]), "https://x/p/a_bigger.jpg")

    def test_default_picture_kept(self):
        default = "https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png"
        self.assertEqual(fetch_avatars.picture_url({"avatar_url": default}),
                         "https://abs.twimg.com/sticky/default_profile_images/default_profile_bigger.png")

    def test_none_for_gone(self):
        self.assertIsNone(fetch_avatars.picture_url(None))


class AskAgainTest(unittest.TestCase):
    """An account answered gone is only recorded gone once it still is in every round of asking again."""
    URL = "https://pbs.twimg.com/profile_images/1/abc_normal.jpg"

    def run_main(self, answers, record):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            manifest = tmp / "manifest.json"
            manifest.write_text(json.dumps({"items": [{"a": "Artist", "t": ""}]}))
            (tmp / "avatars.json").write_text(json.dumps(record))
            with mock.patch.object(fetch_avatars, "full_manifest", lambda: manifest), \
                    mock.patch.object(site_paths, "AVATARS", tmp / "avatars"), \
                    mock.patch.object(site_paths, "H_AVATARS", tmp / "havatar"), \
                    mock.patch.object(fetch_avatars, "RECORD", tmp / "avatars.json"), \
                    mock.patch.object(fetch_avatars, "fetch_profile", side_effect=answers), \
                    mock.patch.object(fetch_avatars, "download", lambda url, dest: dest.write_bytes(b"")), \
                    mock.patch("time.sleep"), mock.patch("sys.argv", ["prog"]), \
                    contextlib.redirect_stdout(io.StringIO()):
                fetch_avatars.main()
            return json.loads((tmp / "avatars.json").read_text())["artist"]

    def test_live_on_second_ask_gets_its_picture(self):
        saved = self.run_main([("artist", None, "gone"), ("artist", {"avatar_url": self.URL}, "ok")], {})
        self.assertEqual(saved["url"], "https://pbs.twimg.com/profile_images/1/abc_bigger.jpg")
        self.assertNotIn("gone", saved)

    def test_known_gone_is_asked_again_and_comes_back(self):
        saved = self.run_main([("artist", {"avatar_url": self.URL}, "ok")], {"artist": {"at": 2**40, "gone": True}})
        self.assertNotIn("gone", saved)


class PublishAvatarsTest(unittest.TestCase):
    """Each picture is kept once: docs/avatars/ for artists in the main folder, the private folder for H-only ones."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.site = root / "site"
        self.pub, self.priv = root / "avatars", root / "private" / "havatar"
        self.pub.mkdir()
        self.priv.mkdir(parents=True)
        for key in ("pub", "hid", "moved", "nowork"):
            (self.pub / f"{key}.webp").write_bytes(key.encode())
        (self.priv / "honly.webp").write_bytes(b"honly")
        (self.priv / "back.webp").write_bytes(b"back")  # an artist moved out of the H folder since the last build
        for name, value in (("AVATARS", self.pub), ("H_AVATARS", self.priv)):
            for module in (site_paths, build):
                if hasattr(module, name):
                    patch = mock.patch.object(module, name, value)
                    patch.start()
                    self.addCleanup(patch.stop)

    def names(self, folder):
        return sorted(p.name for p in folder.iterdir())

    def test_each_picture_in_one_folder(self):
        items = [{"a": "Pub"}, {"a": "hid", "z": 1}, {"a": "Moved", "j": 1}, {"a": "HOnly", "j": 1},
                 {"a": "back"}, {"a": "back", "j": 1}, {"a": "nopic"}]
        have = build.publish_avatars(items)
        self.assertEqual(have, {"pub", "hid", "moved", "honly", "back"})
        self.assertEqual(self.names(self.pub), ["back.webp", "hid.webp", "pub.webp"])
        # An artist left without works keeps their picture, but only in the private folder.
        self.assertEqual(self.names(self.priv), ["honly.webp", "moved.webp", "nowork.webp"])
        self.assertEqual((self.priv / "moved.webp").read_bytes(), b"moved")

    def test_test_build_only_looks(self):
        have = build.publish_avatars([{"a": "Moved", "j": 1}, {"a": "back"}], arrange=False)
        self.assertEqual(have, {"moved", "back"})
        self.assertEqual(self.names(self.pub), ["hid.webp", "moved.webp", "nowork.webp", "pub.webp"])

    def test_fetch_saves_once(self):
        with mock.patch.object(fetch_avatars, "download", lambda url, dest: dest.write_bytes(b"new")):
            fetch_avatars.save_picture("u", "pub", True)
        self.assertFalse((self.pub / "pub.webp").exists())
        self.assertEqual((self.priv / "pub.webp").read_bytes(), b"new")

    def test_manifest_lists_only_its_own_artists(self):
        data = self.site / "data"
        build.write_site_data(data, [{"f": "Pub-1-01.jpg", "a": "Pub", "d": 1, "t": ""}], {}, {}, {}, {}, {}, {"pub", "hid"}, {}, {})
        self.assertEqual(json.loads((data / "manifest.json").read_text())["avatars"], ["pub"])


if __name__ == "__main__":
    unittest.main()
