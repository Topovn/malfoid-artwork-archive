"""Tests for the Doodle tag's decision and its corrections API. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import detect_doodles as dd  # noqa: E402
import serve  # noqa: E402

COLORLESS = {"colored": 0.0, "v": dd.COLOR_VERSION}
COLORED = {"colored": 0.4, "v": dd.COLOR_VERSION}
NO_MARKS = {"doodle": [], "art": []}


def doodle(text=None, feats=COLORED, handle="artist", name="artist-1-01.jpg", marks=NO_MARKS, tags=None):
    return dd.is_doodle(name, handle, text, feats, marks, tags)


class DoodleRuleTest(unittest.TestCase):
    def test_post_text_words(self):
        for text in ("Malfoid rkgk", "a quick DOODLE", "doodles of her", "sketch dump", "フェム・マルフォイ落書き",
                     "らくがき", "말포이 낙서", "涂鸦"):
            self.assertTrue(doodle(text), text)

    def test_handles_and_plain_text_dont_count(self):
        for text in ("art by @Sketchie71", "https://x.com/Sketchie71/status/1", "by _Sketchie", "#Malfoid",
                     "finished piece", None):
            self.assertFalse(doodle(text), text)

    def test_doodle_artist(self):
        self.assertTrue(doodle(handle="ashitagawa_hrak"))
        self.assertTrue(doodle(handle="Ashitagawa_Hrak"))

    def test_post_text_beats_owner_marks_and_artist_rules(self):
        name = "Sachi_Hwa-1-01.jpg"
        self.assertTrue(doodle("rkgk", name=name, marks={"doodle": [], "art": [name]}))
        self.assertTrue(doodle("rkgk", handle="Sachi_Hwa", name=name))

    def test_owner_narrows_the_artists_words_to_some_images(self):
        sketch, piece, other = "artist-7-03.jpg", "artist-7-01.jpg", "artist-8-01.jpg"
        marks = {"doodle": [sketch], "art": [piece, other]}
        self.assertTrue(doodle("+ some sketches", name=sketch, marks=marks))
        self.assertFalse(doodle("+ some sketches", name=piece, marks=marks))
        self.assertTrue(doodle("rkgk", name=other, marks=marks))  # no doodle mark in its own post

    def test_never_doodle_artist_beats_classifier(self):
        scored = {**COLORLESS, "score": 0.99}
        self.assertFalse(doodle(None, feats=scored, handle="Sachi_Hwa", name="Sachi_Hwa-1-01.jpg"))
        name = "Sachi_Hwa-1-01.jpg"
        self.assertTrue(doodle(handle="Sachi_Hwa", name=name, marks={"doodle": [name], "art": []}))

    def test_owner_marks_win(self):
        name = "artist-1-01.jpg"
        self.assertFalse(doodle(None, name=name, marks={"doodle": [], "art": [name]}))
        self.assertTrue(doodle(None, name=name, marks={"doodle": [name], "art": []}))

    def test_classifier_only_tags_colorless_works(self):
        self.assertTrue(doodle(feats={**COLORLESS, "score": 0.9}))
        self.assertFalse(doodle(feats={**COLORLESS, "score": 0.1}))
        self.assertFalse(doodle(feats={**COLORED, "score": 0.9}))
        self.assertFalse(doodle(feats={**COLORLESS, "rank": 0.9}))  # the picker's order never tags

    def test_wd_sketch_or_lineart_tags_colored_works_too(self):
        self.assertTrue(doodle(tags={"sketch": 0.7}))
        self.assertTrue(doodle(tags={"lineart": 0.6}))
        self.assertFalse(doodle(tags={"sketch": 0.3}))

    def test_owner_marks_and_artist_rules_beat_wd_tags(self):
        name = "Sachi_Hwa-1-01.jpg"
        self.assertFalse(doodle(name=name, marks={"doodle": [], "art": [name]}, tags={"sketch": 0.9}))
        self.assertFalse(doodle(handle="Sachi_Hwa", name=name, tags={"sketch": 0.9}))

    def test_unscanned_works_are_never_doodles(self):
        self.assertFalse(doodle("rkgk", feats=None, handle="ashitagawa_hrak"))


class DoodleApiTest(unittest.TestCase):
    def test_valid_body(self):
        check = serve.validate_tag("doodle")
        self.assertEqual(check({"doodle": ["b.jpg", "a.jpg"], "art": ["c.png"]}),
                         {"doodle": ["a.jpg", "b.jpg"], "art": ["c.png"]})

    def test_rejects_both_lists(self):
        with self.assertRaises(ValueError):
            serve.validate_tag("doodle")({"doodle": ["a.jpg"], "art": ["a.jpg"]})

    def test_rejects_other_shapes(self):
        with self.assertRaises(ValueError):
            serve.validate_tag("doodle")(["a.jpg"])


if __name__ == "__main__":
    unittest.main()
