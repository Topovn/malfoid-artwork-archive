"""Which clips each copy of the site holds. Run: python3 tools/test_card_clips.py"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import card_clips  # noqa: E402


def fake_clip(src: Path, dst: Path) -> str:
    dst.write_bytes(src.read_bytes())
    return ""


class PublishClipsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.site, self.full = self.root / "site", self.root / "full"
        self.sources = {}
        for name in ("short.mp4", "long.mp4", "hidden.mp4", "h.mp4"):
            self.sources[name] = self.root / name
            self.sources[name].write_text(name)

    def publish(self, *items):
        with mock.patch.object(card_clips, "make_clip", fake_clip):
            card_clips.publish_clips(list(items), self.sources, self.site, self.full)
        return [sorted(p.name for p in (s / "clips").iterdir()) for s in (self.site, self.full)]

    def test_only_short_videos_and_private_ones_apart(self):
        self.assertEqual(self.publish(
            {"f": "short.mp4", "x": "mp4", "s": 15}, {"f": "long.mp4", "x": "mp4", "s": 16}, {"f": "a.gif", "x": "gif"},
            {"f": "hidden.mp4", "x": "mp4", "s": 3, "z": 1}, {"f": "h.mp4", "x": "mp4", "s": 3, "j": 1},
        ), [["short.mp4.mp4"], ["h.mp4.mp4", "hidden.mp4.mp4"]])

    def test_a_work_hidden_later_leaves_the_public_copy(self):
        work = {"f": "short.mp4", "x": "mp4", "s": 3}
        self.publish(work)
        self.assertEqual(self.publish({**work, "z": 1}), [[], ["short.mp4.mp4"]])
        self.assertEqual(self.publish(), [[], []])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "needs ffmpeg")
    def test_a_clip_is_small_and_silent(self):
        src, dst = self.root / "in.mp4", self.root / "out.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=1281x721:rate=60:duration=1", "-f", "lavfi",
                        "-i", "sine=duration=1", "-pix_fmt", "yuv444p", str(src)], check=True)
        self.assertEqual(card_clips.make_clip(src, dst), "")
        streams = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height,r_frame_rate", "-of", "csv=p=0",
                                  str(dst)], capture_output=True, text=True).stdout.split()
        self.assertEqual(streams, ["video,480,270,30/1"])
        made = dst.stat().st_mtime_ns
        os.utime(src, (1, 1))
        card_clips.make_clip(src, dst)
        self.assertEqual(dst.stat().st_mtime_ns, made)


if __name__ == "__main__":
    unittest.main()
