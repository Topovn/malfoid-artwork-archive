#!/usr/bin/env python3
"""Build the anonymized early-art set for the Timeline view.

Reads the works listed in data/early_years.json from folders inside Malfoid/ ('dir', default '_Early Arts').
A work named after a subfolder is a comic: its images, in file-name order, become its pages,
published one after another with a shared 'g' (the first page's id) so the viewer reads them as one work;
its 'pages' (file names) limits it to those images, the rest staying off the site.
The handles in those filenames belong to reposters, not the artists, so nothing identifying is published:
files get neutral names like 2013-1, are converted to sRGB and re-encoded with no metadata,
and docs/data/early.json carries only years and labels.
Entries the owner marks with a 'credit' (artist name and link), a public 'source' link, a 'title', the source post's 'text', a 'translator_note' on it and extra 'links' are published with them.
An entry with a 'posted' time sits on its exact day of the Timeline; the rest sit under their year label.
Works in data/private/early_hidden.json (same format, gitignored) are for the owner only, such as those by artists who
forbid reposting: marked "z", they and their images go only into the full copy that tools/serve.py shows (see tools/site_paths.py).
These works never enter the main manifest, the gallery, the shelves or the artist list.

Usage:
    python3 tools/build_early.py [--root ~/Downloads/twitter_media_harvest/Malfoid]
"""

from __future__ import annotations

import argparse
import io
import json
import sys
from datetime import datetime
from pathlib import Path

from PIL import Image, ImageCms, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
from site_paths import FULL_SITE, PRIVATE  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
MAPPING = REPO / "data" / "early_years.json"  # private: source filenames and reposter wording
HIDDEN_MAPPING = PRIVATE / "early_hidden.json"
OUT_DIR = REPO / "docs" / "early"
OUT_JSON = REPO / "docs" / "data" / "early.json"
FULL_DIR = FULL_SITE / "early"  # the hidden works' images only
FULL_JSON = FULL_SITE / "data" / "early.json"  # every work
THUMB_WIDTH = 400
FULL_MAX_WIDTH = 1600
QUALITY = {"thumb": 72, "full": 85}
SRGB = ImageCms.createProfile("sRGB")
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".webp"}


def clean_rgb(path: Path) -> Image.Image:
    """Open, apply orientation, convert to sRGB, and return a fresh image carrying no metadata."""
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        icc = im.info.get("icc_profile")
        im = im.convert("RGB")
        if icc:
            src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
            im = ImageCms.profileToProfile(im, src, SRGB, outputMode="RGB")
        fresh = Image.new("RGB", im.size)
        fresh.paste(im)
        return fresh


def save_webp(im: Image.Image, width: int, dest: Path, quality: int) -> tuple[int, int]:
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    tmp = dest.with_name(dest.name + ".tmp")
    im.save(tmp, "WEBP", quality=quality, method=6)  # no exif/icc/xmp arguments, so none are written
    tmp.replace(dest)
    return im.width, im.height


def pages(path: Path, only: list[str] | None = None) -> list[Path]:
    """The work's images: the file itself, or a comic folder's images in file-name order (only those named in 'only', if given)."""
    if path.is_file():
        return [path]
    found = sorted(p for p in path.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS)
    if only is None:
        return found
    unknown = set(only) - {p.name for p in found}
    if unknown:
        sys.exit(f"Missing pages in {path}: {sorted(unknown)}")
    return [p for p in found if p.name in only]


def build_entry(src: Path, wid: str, meta: dict, group: str | None, wanted: set[str], out: Path) -> dict:
    """Write one image's thumbnail and full size, and return its published entry."""
    im = clean_rgb(src)
    thumb, full = out / f"{wid}.webp", out / f"{wid}-full.webp"
    w, h = save_webp(im, THUMB_WIDTH, thumb, QUALITY["thumb"])
    fw, fh = save_webp(im, FULL_MAX_WIDTH, full, QUALITY["full"])
    wanted |= {thumb.name, full.name}
    entry = {
        "id": wid, "year": meta["year"], "label": meta["label"],
        "thumb": f"early/{thumb.name}", "full": f"early/{full.name}",
        "w": w, "h": h, "fw": fw, "fh": fh,
    }
    # A comic's pages share the id of its first page.
    if group:
        entry["g"] = group
    # Only works the owner chose to credit carry an artist name; a source link is published when given.
    # Private reposter wording lives in "note" and is never published.
    if meta.get("credit"):
        entry["credit"] = {"name": meta["credit"]["name"], "url": meta["credit"]["url"]}
    if meta.get("source", "").startswith("https://"):
        entry["source"] = meta["source"]
    if meta.get("title"):
        entry["title"] = meta["title"]
    if meta.get("date"):
        entry["d"] = meta["date"]  # the source's posting day, shown in the viewer only; 'posted' places a work on the Timeline
    if meta.get("text"):
        entry["n"] = meta["text"]  # the source post's own text, shown where a tweet's text would be
    if meta.get("translator_note"):
        entry["tn"] = meta["translator_note"]  # shown below the post's text
    # An exact posting time (ms) puts the work on its day of the Timeline instead of under its year.
    if meta.get("posted"):
        entry["p"] = round(datetime.fromisoformat(meta["posted"]).timestamp() * 1000)
    links = [{"label": l["label"], "url": l["url"]} for l in meta.get("links", []) if l.get("url", "").startswith("https://")]
    if links:
        entry["links"] = links
    return entry


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(Path.home() / "Downloads/twitter_media_harvest/Malfoid"))
    args = ap.parse_args()
    root = Path(args.root).expanduser()
    hidden = json.loads(HIDDEN_MAPPING.read_text())["works"] if HIDDEN_MAPPING.exists() else {}
    # A work listed in both files is hidden.
    works = {f: m for f, m in (json.loads(MAPPING.read_text())["works"] | hidden).items() if not m.get("hidden")}
    path_of = {f: root / works[f].get("dir", "_Early Arts") / f for f in works}

    missing = [str(p) for p in path_of.values() if not p.exists()]
    if missing:
        sys.exit(f"Missing: {missing}")
    pages_of = {f: pages(p, works[f].get("pages")) for f, p in path_of.items()}
    empty = [str(path_of[f]) for f, ps in pages_of.items() if not ps]
    if empty:
        sys.exit(f"No images in: {empty}")

    for folder in (OUT_DIR, FULL_DIR, FULL_JSON.parent):
        folder.mkdir(parents=True, exist_ok=True)
    entries, counters, wanted = [], {}, {OUT_DIR: set(), FULL_DIR: set()}
    for f in sorted(works, key=lambda f: (works[f]["year"], f)):
        meta = works[f]
        group = None
        out = FULL_DIR if f in hidden else OUT_DIR
        # Hidden works count apart ("2020-x1"), so the published names show no gaps.
        prefix = f"{meta['year']}-x" if f in hidden else f"{meta['year']}-"
        for page in pages_of[f]:
            counters[prefix] = counters.get(prefix, 0) + 1
            wid = f"{prefix}{counters[prefix]}"
            if len(pages_of[f]) > 1:
                group = group or wid
            entry = build_entry(page, wid, meta, group, wanted[out], out)
            entries.append(entry | {"z": 1} if f in hidden else entry)

    for folder, names in wanted.items():
        for stale in folder.iterdir():
            if stale.name not in names:
                stale.unlink()
    public = [e for e in entries if "z" not in e]
    OUT_JSON.write_text(json.dumps({"early": public}, indent=1, ensure_ascii=False))
    FULL_JSON.write_text(json.dumps({"early": entries}, indent=1, ensure_ascii=False))
    print(f"Wrote {len(public)} early works to {OUT_DIR.relative_to(REPO)} and {OUT_JSON.relative_to(REPO)}, "
          f"and {len(entries) - len(public)} hidden ones to {FULL_DIR.relative_to(REPO)}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
