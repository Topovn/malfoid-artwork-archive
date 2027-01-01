#!/usr/bin/env python3
"""Give the site's own JS and CSS a new version, so browsers holding the old files fetch the new ones.

    python3 tools/stamp_assets.py

Run it before committing any change to docs/js/, docs/css/ or docs/theme.js. Every link to them (in docs/index.html and in the
imports between the modules) carries one shared ?v=YYYYMMDD-NN: two versions of a module's address would load it twice, each
with its own state. It also lists every module for docs/index.html to load at once, rather than one import after another.
"""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"
VERSION = r"\?v=(\d{8}-\d{2})"
# The addresses that share the version, in index.html and in a module's imports. three.js keeps its own.
LINK = re.compile(r'("(?:js/|css/|\./)?[\w-]+\.(?:js|css))' + VERSION + '"')
PRELOADS = re.compile(r'(?:  <link rel="modulepreload" href="js/[^"]+">\n)+')
# main.js has its own script tag; the scene loads when the Hall of Fame opens, and the Heatmap's admin view for the owner only
LAZY = {"main.js", "museum-scene.js", "heatmap-owner.js"}


def pages(docs: Path) -> list[Path]:
    return [docs / "index.html", *sorted((docs / "js").glob("*.js"))]


def versions(docs: Path) -> set[str]:
    return {v for p in pages(docs) for _, v in LINK.findall(p.read_text(encoding="utf-8"))}


def next_version(used: set[str], today: str) -> str:
    n = max((int(v[-2:]) for v in used if v.startswith(today)), default=0) + 1
    return f"{today}-{n:02d}"


def stamp(docs: Path, version: str) -> None:
    for page in pages(docs):
        old = page.read_text(encoding="utf-8")
        new = LINK.sub(rf'\1?v={version}"', old)
        if page.name == "index.html":
            mods = [p.name for p in pages(docs)[1:] if p.name not in LAZY]
            links = "".join(f'  <link rel="modulepreload" href="js/{m}?v={version}">\n' for m in mods)
            new = PRELOADS.sub(lambda _: links, new, count=1)
        if new != old:
            page.write_text(new, encoding="utf-8")


def main() -> None:
    version = next_version(versions(DOCS), date.today().strftime("%Y%m%d"))
    stamp(DOCS, version)
    print(f"docs/js and docs/css are now at {version}")


if __name__ == "__main__":
    main()
