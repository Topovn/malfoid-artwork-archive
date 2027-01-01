"""The manifest's packed works read back whole. Run: python3 tools/test_manifest.py"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from manifest import pack, posted_ms, unpack  # noqa: E402

TWEET = "2108918130739474611"
PLAIN = {"f": f"some_one-{TWEET}-01.jpg", "a": "some_one", "t": TWEET, "i": 1, "x": "jpg", "k": "art", "w": 400, "h": 294,
         "p": posted_ms(TWEET), "d": 1791643847000, "v": 12, "u": f"media-001/some_one-{TWEET}-01.jpg"}
WORKS = [
    PLAIN,
    {**PLAIN, "a": "NewName", "o": "some_one"},  # a renamed artist
    {**PLAIN, "f": f"a-b-{TWEET}-12.MP4", "a": "a-b", "i": 12, "x": "mp4", "k": "anim", "s": 9, "u": "media-002/other name.mp4"},
    {**PLAIN, "f": "lost-404-02.png", "a": "lost", "t": "", "i": 2, "x": "png", "p": 0, "u": "media-003/lost-404-02.png"},
    {"f": "bare.webp", "a": "bare", "t": "", "i": 1, "x": "webp", "k": "art", "p": 0, "d": 1791643847000},
    {**PLAIN, "p": 5},  # a time that isn't the tweet's own
]


class ManifestTest(unittest.TestCase):
    def test_packed_works_read_back_whole(self):
        self.assertEqual(unpack(pack(WORKS)), WORKS)

    def test_a_plain_work_keeps_only_what_its_name_does_not_say(self):
        self.assertEqual(pack([PLAIN]), [{"f": PLAIN["f"], "w": 400, "h": 294, "d": 1791643847, "v": 12, "u": "media-001"}])

    def test_an_older_manifest_reads_the_same(self):
        self.assertEqual(unpack(WORKS), WORKS)

    @unittest.skipUnless(shutil.which("node"), "needs node")
    def test_the_site_reads_the_same_works(self):
        source = (Path(__file__).resolve().parent.parent / "docs/js/state.js").read_text(encoding="utf-8")
        rules = source[source.index("const FILE_NAME_RE"):]
        rules = rules[:rules.index("\n}\n") + 3].replace("export ", "")
        script = f"{rules}\nconsole.log(JSON.stringify([{json.dumps(pack(WORKS))}, {json.dumps(WORKS)}].map((l) => l.map(fullWork))))"
        out = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True).stdout
        self.assertEqual(json.loads(out), [WORKS, WORKS])


if __name__ == "__main__":
    unittest.main()
