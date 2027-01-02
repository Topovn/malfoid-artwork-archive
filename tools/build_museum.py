#!/usr/bin/env python3
"""Hang the Hall of Fame page: the works the owner ranks by views, likes and bookmarks.

Reads the owner's list, data/private/hall_of_fame.json, which holds the scores and stays on this machine:
    works       {filename: its score and counts}, in the order they hang, the one at the walk's end first
    stand_ins   {filename: [the pictures that hang in its place, the first on the wall and the others as its only pages]}
    more_pages  {filename: [pictures of the artist's other posts added to its pages, after those of its own post]}
    spoilers    [works hung blurred until a visitor takes them off the wall]
Works that aren't on the public site (moved, hidden or of the H folder) and lost tweets stay off the walls, so this runs after
build_malfoid_gallery.py. It writes:
    docs/data/museum.json      {"works": [filenames in that order], "loops": [the videos among them and their pages],
                               "cuts": [those of WALL_CUTS], "spoilers": [...], "pages": {filename: [pictures a visitor turns to]}}
    docs/museum/<file>.webp    each work at a size that holds up on a wall seen from close by
    docs/museum/<file>.mp4     a small silent copy of each video, which plays over and over in its frame: the short ones on
                               the wall, the others once a visitor holds them (docs/js/museum.js decides)
    docs/museum/<file>.wall.mp4  the moment of a video in WALL_CUTS, for the wall
Both views of the site show this one hall. Without the list, the hall stays as it is.

3D pictures can only be drawn from the site's own files, so these can't come from the originals on GitHub Releases.
A work whose original is missing keeps the picture it has, else the page shows its thumbnail.

Usage:
    python3 tools/build_museum.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Iterable

from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_malfoid_gallery import ANIMATED_EXTS, LOST_DIR, MAIN_SRC, VIDEO_EXTS, video_frame, video_seconds  # noqa: E402
from manifest import read_items  # noqa: E402
from site_paths import PRIVATE, PUBLIC_SITE  # noqa: E402

HALL = PRIVATE / "hall_of_fame.json"
# Video -> (first frame, frames) of the moment that plays over and over on the wall; the full video plays in the hand.
# harikyon_DZS also posted this moment alone as a portrait GIF (2108913303313436735). The video opens with the same
# drawings, so the cut comes from there and fits the video's frame.
WALL_CUTS = {"harikyon_DZS-2108616639994331400-01.mp4": (4, 19)}
CUT_ROUNDS = 10  # times the moment repeats in its file, so the player starts over less often
LONG_VIDEO = 30  # seconds, as in docs/js/state.js; a longer one is never a page
MAX_SIDE = 2000  # a held picture fills a phone's or a 4K screen
LOOP_SIDE = 960
QUALITY = 82


def museum_works(items: list[dict], listed: Iterable[str], stand_ins: dict[str, list[str]]) -> list[str]:
    """Filenames of the listed works that are on the site, in the list's order, each replaced by its stand-in if that is there.
    Lost tweets and works hidden from visitors stay out."""
    there = {it["f"] for it in items if not any(it.get(mark) for mark in "jlz")}
    works = []
    for f in listed:
        if f not in there:
            continue
        stand_in = stand_ins.get(f, [f])[0]
        works.append(stand_in if stand_in in there else f)
    return works


def museum_pages(items: list[dict], works: list[str], extra: dict[str, list[str]], stand_ins: dict[str, list[str]]) -> dict[str, list[str]]:
    """The other pictures and short videos of each hung picture's tweet, in order, then its extra ones. A hung video has no pages.

    A stand-in brings only the pictures listed with it.
    """
    def still(it: dict) -> bool:
        return it["x"].lower() not in ANIMATED_EXTS and "j" not in it

    hung = {it["t"]: it["f"] for it in items if it["f"] in set(works) and it.get("t") and still(it)}
    pages: dict[str, list[str]] = {}
    for it in sorted(items, key=lambda it: it.get("i") or 0):
        first = hung.get(it.get("t"))
        if first and it["f"] != first and "j" not in it and it.get("s", 0) < LONG_VIDEO:
            pages.setdefault(first, []).append(it["f"])
    there = {it["f"] for it in items}
    for first, *more in stand_ins.values():
        pages[first] = [f for f in more if f in there]
    for first, more in extra.items():
        if more := [f for f in more if f in there]:
            pages.setdefault(first, []).extend(more)
    return {f: pages[f] for f in works if pages.get(f)}


def make_picture(src: Path, dst: Path) -> None:
    if src.suffix.lower().lstrip(".") in VIDEO_EXTS:
        with tempfile.TemporaryDirectory() as tmp:
            source = video_frame(str(src), Path(tmp) / "frame.png", video_seconds(str(src)))
    else:
        source = Image.open(src)
    with source as im:
        im = ImageOps.exif_transpose(im)
        im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
        if im.mode == "RGBA":
            im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im).convert("RGB")
        im.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
        tmp_file = dst.with_name(dst.name + ".tmp")
        im.save(tmp_file, "WEBP", quality=QUALITY, method=6)
    os.replace(tmp_file, dst)


def make_loop(src: Path, dst: Path, cut: tuple[int, int] | None = None) -> None:
    tmp_file = dst.with_name(dst.name + ".tmp")
    size = f"scale='min({LOOP_SIDE},iw)':'min({LOOP_SIDE},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"
    if cut:
        first, count = cut
        size = f"trim=start_frame={first}:end_frame={first + count},setpts=PTS-STARTPTS,loop={CUT_ROUNDS - 1}:{count},{size}"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-an", "-vf", size, "-c:v", "libx264", "-crf", "23",
                    "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-f", "mp4", str(tmp_file)], check=True)
    os.replace(tmp_file, dst)


def hang(folder: Path, works: list[str]) -> list[str]:
    """Make the folder hold the pictures and loops of exactly these works, remaking those whose original changed.
    Returns the works that loop."""
    loops = []
    folder.mkdir(parents=True, exist_ok=True)
    for f in works:
        dst = folder / f"{f}.webp"
        src = next((p for p in (MAIN_SRC / f, MAIN_SRC / LOST_DIR / f) if p.is_file()), None)
        if src is None:
            if not dst.exists():
                print(f"  {f}: the original isn't in {MAIN_SRC.name}/, so the Museum shows its thumbnail")
        elif not dst.exists() or dst.stat().st_mtime < src.stat().st_mtime:
            make_picture(src, dst)
        if Path(f).suffix.lower().lstrip(".") not in ANIMATED_EXTS:
            continue
        loop = folder / f"{f}.mp4"
        if src is not None and video_seconds(str(src)):
            if not loop.exists() or loop.stat().st_mtime < src.stat().st_mtime:
                make_loop(src, loop)
            loops.append(f)
        elif src is None and loop.exists():
            loops.append(f)
        cut = folder / f"{f}.wall.mp4"
        if f in WALL_CUTS and src is not None and (not cut.exists() or cut.stat().st_mtime < src.stat().st_mtime):
            make_loop(src, cut, WALL_CUTS[f])
    wanted = {f"{f}.webp" for f in works} | {f"{f}.mp4" for f in loops} | {f"{f}.wall.mp4" for f in loops if f in WALL_CUTS}
    for p in [*folder.glob("*.webp"), *folder.glob("*.mp4")]:
        if p.name not in wanted:
            p.unlink()
    return loops


def main() -> int:
    if not HALL.exists():
        print(f"{HALL.name} isn't here, so the Hall of Fame stays as it is.")
        return 0
    hall = json.loads(HALL.read_text(encoding="utf-8"))
    items = read_items(PUBLIC_SITE / "data" / "manifest.json")
    works = museum_works(items, hall["works"], hall["stand_ins"])
    pages = museum_pages(items, works, hall["more_pages"], hall["stand_ins"])
    loops = hang(PUBLIC_SITE / "museum", [*works, *(f for more in pages.values() for f in more)])
    listing = {"works": works, "loops": loops, "cuts": [f for f in loops if f in WALL_CUTS],
               "spoilers": [f for f in works if f in hall["spoilers"]], "pages": pages}
    (PUBLIC_SITE / "data" / "museum.json").write_text(json.dumps(listing, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Hung {len(works)} works in the Hall of Fame, {len(pages)} of them with more pages.")
    if missing := len(hall["works"]) - len(works):
        print(f"  {missing} listed works aren't on the site, so they stay off the walls.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
