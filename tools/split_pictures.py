#!/usr/bin/env python3
"""Find pictures an artist split across the images of one tweet, and join the ones the owner confirms.

Pieces of one picture have touching edges that continue each other. Comic pages sometimes look that way too, so a find is
only listed until the owner decides. Decisions are kept in data/split_pictures.json:
  - joined: lists of file names, left to right, shown as one picture;
  - apart: lists of file names that only look like pieces, never listed again.

Each joined picture is made from the originals into docs/joined/<first piece>.webp. Its first piece carries "jw" and "jh"
(the picture's size) and "ps" (the pieces' file names) in the manifests, which the site reads.
Only works visitors can see are ever looked at or joined.

Usage:
    python3 tools/split_pictures.py                       # list new finds, by their first file
    python3 tools/split_pictures.py --join FILE [FILE...]   # join these finds
    python3 tools/split_pictures.py --apart FILE [FILE...]  # these are separate images
A find of the wrong length is joined by writing its files into data/split_pictures.json; the next build picks it up.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
from caches import read_cache, write_cache  # noqa: E402
from manifest import pack, read_items, unpack  # noqa: E402
from site_paths import DATA, HARVEST_ROOT, PUBLIC_SITE, manifest_path  # noqa: E402

DECISIONS = DATA / "split_pictures.json"
GROUPS = ("joined", "apart")
WHOLES = PUBLIC_SITE / "joined"
SOURCES = [HARVEST_ROOT / "Malfoid", HARVEST_ROOT / "Malfoid" / "_LostTweets"]
FOUND_SHEET = DATA / "private" / "split_pictures_found.png"
MAX_WIDTH = 2000
QUALITY = 80


def read_decisions() -> dict[str, list[list[str]]]:
    saved = read_cache(DECISIONS, default={})
    return {g: saved.get(g, []) for g in GROUPS}


# ---------- finding ----------

def _match(a: np.ndarray, b: np.ndarray) -> float:
    """How alike two edges run from top to bottom, 1 at best."""
    a, b = a - a.mean(0), b - b.mean(0)
    return float((a * b).sum() / ((a**2).sum() * (b**2).sum() + 1e-9) ** 0.5)


def continues(left: np.ndarray, right: np.ndarray) -> bool:
    """Whether the right image (height x width x RGB floats) carries on where the left one ends."""
    if abs(len(left) - len(right)) > 2:
        return False
    h = min(len(left), len(right))
    a, b = left[:h, -1], right[:h, 0]
    match = _match(a, b)
    detail = min(a.std(0).mean(), b.std(0).mean())
    if match <= 0.6 or detail <= 5:  # plain edges, such as two white margins, say nothing
        return False
    apart = min(np.abs(a[max(0, s):h + min(0, s)] - b[max(0, -s):h + min(0, -s)]).mean() for s in (-1, 0, 1))
    if apart >= detail:
        return False
    # Pages drawn in one frame share their borders: there the same sides are as alike as the touching ones.
    return max(_match(left[:h, 0], b), _match(a, right[:h, -1])) < match - 0.05


def runs(images: list[np.ndarray]) -> list[range]:
    """The stretches of two or more images that continue each other."""
    out, start = [], 0
    for i in range(1, len(images) + 1):
        if i == len(images) or not continues(images[i - 1], images[i]):
            if i - start > 1:
                out.append(range(start, i))
            start = i
    return out


def _thumb(name: str) -> Image.Image:
    with Image.open(PUBLIC_SITE / "thumbs" / f"{name}.webp") as im:
        return im.convert("RGB")


def find(items: list[dict], decisions: dict) -> list[list[str]]:
    """Likely split pictures the owner has not decided on yet."""
    decided = {f for g in GROUPS for files in decisions[g] for f in files}
    tweets: dict[str, list[dict]] = {}
    for it in items:
        if it["t"] and it["k"] == "art":
            tweets.setdefault(it["t"], []).append(it)
    found = []
    for works in tweets.values():
        works.sort(key=lambda it: it["i"])
        if len(works) < 2 or decided & {it["f"] for it in works} or 2 * sum("c" in it for it in works) > len(works):
            continue
        images = []
        for it in works:
            im = _thumb(it["f"])
            images.append(np.asarray(im.resize((200, max(1, round(200 * im.height / im.width)))), float))
        found += [[works[i]["f"] for i in r] for r in runs(images)]
    return found


def write_sheet(found: list[list[str]]) -> None:
    """One row per find, its pieces side by side, for the owner to look at."""
    if not found:
        FOUND_SHEET.unlink(missing_ok=True)
        return
    rows = [_side_by_side([_thumb(f) for f in files], 240) for files in found]
    sheet = Image.new("RGB", (max(r.width for r in rows), 250 * len(rows)), "#444")
    for n, row in enumerate(rows):
        sheet.paste(row, (0, 250 * n))
    sheet.save(FOUND_SHEET)


# ---------- joining ----------

def _side_by_side(images: list[Image.Image], height: int) -> Image.Image:
    images = [im.resize((max(1, round(im.width * height / im.height)), height), Image.LANCZOS) for im in images]
    out = Image.new("RGB", (sum(im.width for im in images), height), "white")
    x = 0
    for im in images:
        out.paste(im, (x, 0))
        x += im.width
    return out


def _original(name: str) -> Image.Image | None:
    for folder in SOURCES:
        if (folder / name).is_file():
            with Image.open(folder / name) as im:
                im = ImageOps.exif_transpose(im).convert("RGBA")
                return Image.alpha_composite(Image.new("RGBA", im.size, "white"), im).convert("RGB")
    return None


def _make_whole(files: list[str], dst: Path) -> bool:
    pieces = [_original(f) for f in files]
    if any(p is None for p in pieces):
        return False
    height = min(p.height for p in pieces)
    width = sum(p.width * height / p.height for p in pieces)
    dst.parent.mkdir(exist_ok=True)
    _side_by_side(pieces, round(height * min(1, MAX_WIDTH / width))).save(dst, "WEBP", quality=QUALITY, method=6)
    return True


def mark(items: list[dict], public: list[dict]) -> int:
    """Mark the joined pictures on their first pieces, making and clearing docs/joined/ to match. Returns how many."""
    by_file = {it["f"]: it for it in items}
    shown = {it["f"] for it in public}
    for it in items:
        for key in ("ps", "jw", "jh"):
            it.pop(key, None)
    keep = set()
    for files in read_decisions()["joined"]:
        if not shown.issuperset(files):
            continue  # a piece is gone or hidden from visitors
        whole = WHOLES / f"{files[0]}.webp"
        if not whole.exists() and not _make_whole(files, whole):
            print(f"  not joined, an original is missing: {files[0]}")
            continue
        keep.add(whole.name)
        with Image.open(whole) as im:
            by_file[files[0]].update(ps=files, jw=im.width, jh=im.height)
    for p in WHOLES.glob("*.webp"):
        if p.name not in keep:
            p.unlink()
    return len(keep)


def update_manifests() -> int:
    """Apply the decisions to the manifests already built."""
    count = 0
    public = read_items(manifest_path())
    for path in dict.fromkeys((manifest_path(), manifest_path(full=True))):
        if path.exists():
            manifest = json.loads(path.read_text())
            items = unpack(manifest["items"])
            count = mark(items, public)
            manifest["items"] = pack(items)
            path.write_text(json.dumps(manifest, separators=(",", ":"), ensure_ascii=False))
    return count


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--join", nargs="+", metavar="FILE", default=[], help="join the finds starting with these files")
    ap.add_argument("--apart", nargs="+", metavar="FILE", default=[], help="keep the finds starting with these files apart")
    args = ap.parse_args()

    decisions = read_decisions()
    found = {files[0]: files for files in find(read_items(manifest_path()), decisions)}
    unknown = [f for f in args.join + args.apart if f not in found]
    if unknown:
        raise SystemExit(f"Not among the new finds: {', '.join(unknown)}")
    if args.join or args.apart:
        for group, names in (("joined", args.join), ("apart", args.apart)):
            decisions[group] += [found.pop(f) for f in dict.fromkeys(names) if f in found]
        write_cache(DECISIONS, decisions, indent=1, ensure_ascii=False)
        print(f"Joined pictures: {update_manifests()}.")
    write_sheet(list(found.values()))
    print(f"{len(found)} possible split pictures to decide on" + (f", shown in {FOUND_SHEET}:" if found else "."))
    for files in found.values():
        print(f"  {len(files)} images from {files[0]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
