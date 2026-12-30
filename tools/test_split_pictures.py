"""Tests for finding and marking split pictures. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import split_pictures as split  # noqa: E402


def picture(width, seed=1):
    """A smooth, detailed picture, so neighbouring columns are nearly alike and far ones are not."""
    small = np.random.default_rng(seed).integers(0, 255, (12, max(2, width // 60), 3), dtype=np.uint8)
    return np.asarray(Image.fromarray(small).resize((width, 300), Image.BICUBIC), float)


class FindTest(unittest.TestCase):
    def test_pieces_of_one_picture_continue(self):
        whole = picture(600)
        pieces = [whole[:, x:x + 200] for x in (0, 200, 400)]
        self.assertEqual(split.runs([*pieces, picture(200, seed=9)]), [range(0, 3)])

    def test_separate_pictures_do_not(self):
        self.assertEqual(split.runs([picture(200, seed=s) for s in (1, 2, 3)]), [])

    def test_white_margins_do_not(self):
        pages = [picture(200, seed=s).copy() for s in (1, 2)]
        for page in pages:
            page[:, :5] = page[:, -5:] = 255
        self.assertEqual(split.runs(pages), [])

    def test_pages_in_the_same_frame_do_not(self):
        frame = picture(600)[:, :1]
        pages = [picture(200, seed=s).copy() for s in (1, 2)]
        for page in pages:
            page[:, :5] = page[:, -5:] = frame
        self.assertEqual(split.runs(pages), [])


class MarkTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for name in ("a.png", "b.png"):
            Image.new("RGB", (100, 200), "red").save(self.root / name)
        for name, value in {"WHOLES": self.root / "joined", "SOURCES": [self.root],
                            "read_decisions": lambda: {"joined": [["a.png", "b.png"]], "apart": []}}.items():
            patch = mock.patch.object(split, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def test_joined_picture_is_made_and_marked(self):
        items = [{"f": "a.png"}, {"f": "b.png"}]
        self.assertEqual(split.mark(items, items), 1)
        self.assertEqual(items, [{"f": "a.png", "ps": ["a.png", "b.png"], "jw": 200, "jh": 200}, {"f": "b.png"}])

    def test_hiding_a_piece_removes_the_picture(self):
        items = [{"f": "a.png"}, {"f": "b.png"}]
        split.mark(items, items)
        self.assertEqual(split.mark(items, items[:1]), 0)
        self.assertEqual(items, [{"f": "a.png"}, {"f": "b.png"}])
        self.assertEqual(list((self.root / "joined").iterdir()), [])


if __name__ == "__main__":
    unittest.main()
