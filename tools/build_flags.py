#!/usr/bin/env python3
"""Build docs/flags/<code>.webp, the small flags of the Heatmap page's country lists, from the flag-icons set (MIT).

Download and unpack https://registry.npmjs.org/flag-icons and pass its folder. Only needed again when
tools/build_world.py adds a country. Brave draws the flags, since some are far too detailed to ship as SVG.

Usage:
    .venv/bin/python tools/build_flags.py <flag-icons folder>
"""

from __future__ import annotations

import io
import json
import shutil
import sys
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

DOCS = Path(__file__).resolve().parent.parent / "docs"
OUT = DOCS / "flags"
BRAVE = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
WIDTH, HEIGHT = 60, 45  # three times the size on the page


def main() -> int:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = Path(sys.argv[1])
    codes = sorted({c["f"] for c in json.loads((DOCS / "data" / "world.json").read_text())["countries"] if "f" in c})
    missing = [c for c in codes if not (source / "flags" / "4x3" / f"{c}.svg").exists()]
    if missing:
        sys.exit(f"flag-icons has no flag for {', '.join(missing)}.")
    OUT.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=BRAVE)
        page = browser.new_page(viewport={"width": WIDTH * 4, "height": HEIGHT * 4})
        for code in codes:
            svg = (source / "flags" / "4x3" / f"{code}.svg").read_text(encoding="utf-8")
            page.set_content(f"<style>*{{margin:0}}svg{{display:block;width:100vw;height:100vh}}</style>{svg}")
            shot = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
            shot.resize((WIDTH, HEIGHT), Image.LANCZOS).save(OUT / f"{code}.webp", quality=90, method=6)
        browser.close()
    shutil.copyfile(source / "LICENSE", OUT / "LICENSE")
    print(f"{len(codes)} flags, {sum(f.stat().st_size for f in OUT.glob('*.webp')) / 1024:.0f} KB.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
