#!/usr/bin/env python3
"""Build the main site's Emotes page data from the emotes folder inside Malfoid/.

The folder holds one subfolder per artist, named after their handle, with their GIF and PNG emotes in it (in further
subfolders or not). PNG stills of the artist's GIFs are left out. Each artist gets a tab of their own on the page.

Writes docs/data/emotes.json, one still WebP thumbnail per emote into docs/emotes/<artist>/still/ and one full-size
WebP per emote into docs/emotes/<artist>/anim/ (what the page plays, animated for GIFs; served by GitHub Pages), and
drops the files of removed emotes. Artists and their emotes keep the order of the existing emotes.json (an artist's
own order, such as their Discord's); new artists are added at the end in folder name order and new emotes in file
name order.

An artist listed in LINKS shares their emotes from a page of their own, which the page's download buttons open.
Every other artist's emotes go to GitHub Releases with `tools/upload_originals.py --audience emotes`, which reruns
this build so the page links to them. The same goes for ZIP_ARTIST's emotes.zip, the every-emote archive behind the
page's Download all button; once it is on Releases the local copy can be deleted.

Usage:
    python3 tools/build_emotes.py
"""

from __future__ import annotations

import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image, ImageSequence

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_malfoid_gallery import DATA, DEFAULT_SITE, MAIN_SRC, THUMB_QUALITY  # noqa: E402

EMOTES_DIR = "_Emotes"
EMOTES_SRC = MAIN_SRC / EMOTES_DIR
EMOTE_EXTS = {".gif", ".png"}
ZIP_NAME = "emotes.zip"
ZIP_ARTIST = "CuteAssTigerENVtuber"  # releases.json records the zip by file name alone, so only one artist can have one
LINKS = {
    "AsuzuReincarnat": "https://vgen.co/AsuzuHikari/product/-free-malfoid-emotes-more-emotes-soon-/"
                       "f1764fd2-5510-404b-91c1-5bc7f09b133e",
}
MANIFEST = DEFAULT_SITE / "data" / "emotes.json"
THUMBS = DEFAULT_SITE / "emotes"
THUMB_SIZE = 320
# Previews keep the emote's size and every frame: scaling down saves almost nothing on this flat art.
PREVIEW_QUALITY = 60
# Some emotes start almost empty (the character slides in). Their first frame is replaced by the fullest one.
MOSTLY_EMPTY = 0.6


def ranked(paths, listed: list[str], key) -> list:
    rank = {name: i for i, name in enumerate(listed)}
    return sorted(paths, key=lambda p: (rank.get(key(p), len(rank)), key(p).casefold(), key(p)))


def artist_folders(listed: list[dict]) -> list[Path]:
    folders = (p for p in EMOTES_SRC.iterdir() if p.is_dir() and not p.name.startswith("."))
    return ranked(folders, [s["handle"] for s in listed], lambda p: p.name)


def emote_files(folder: Path, listed: list[dict]) -> list[str]:
    """The artist's emotes as paths relative to their folder, in page order.

    A PNG named like one of the artist's GIFs is a still copy of that GIF and stays off the page."""
    paths = [p for p in folder.rglob("*") if p.suffix.lower() in EMOTE_EXTS and p.is_file()
             and not any(part.startswith(".") for part in p.relative_to(folder).parts)]
    gifs = {p.stem.casefold() for p in paths if p.suffix.lower() == ".gif"}
    files = (p.relative_to(folder).as_posix() for p in paths
             if p.suffix.lower() == ".gif" or p.stem.casefold() not in gifs)
    return ranked(files, [it["f"] for it in listed], lambda f: f)


def still_path(handle: str, f: str) -> Path:
    return THUMBS / handle / "still" / f"{f}.webp"


def preview_path(handle: str, f: str) -> Path:
    return THUMBS / handle / "anim" / f"{f}.webp"


def coverage(frame: Image.Image) -> int:
    """How many pixels of the frame show anything."""
    return sum(frame.getchannel("A").histogram()[128:])


def frames_of(src: Path) -> tuple[list[Image.Image], list[int]]:
    with Image.open(src) as im:
        frames = [(f.convert("RGBA"), f.info.get("duration", 100)) for f in ImageSequence.Iterator(im)]
    return [f for f, _ in frames], [d for _, d in frames]


def still_frame(frames: list[Image.Image]) -> Image.Image:
    fullest = max(frames, key=coverage)
    return frames[0] if coverage(frames[0]) >= MOSTLY_EMPTY * coverage(fullest) else fullest


def is_current(dst: Path, src: Path) -> bool:
    return dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime


def save_webp(im: Image.Image, dst: Path, **options) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".tmp")
    im.save(tmp, "WEBP", **options)
    os.replace(tmp, dst)


def make_images(job: tuple[str, str]) -> None:
    handle, f = job
    src = EMOTES_SRC / handle / f
    still, preview = still_path(handle, f), preview_path(handle, f)
    if is_current(still, src) and is_current(preview, src):
        return
    frames, durations = frames_of(src)
    im = still_frame(frames).copy()
    im.thumbnail((THUMB_SIZE, THUMB_SIZE), Image.LANCZOS)
    save_webp(im, still, quality=THUMB_QUALITY, method=5)
    if len(frames) > 1:
        save_webp(frames[0], preview, save_all=True, append_images=frames[1:], duration=durations, loop=0,
                  quality=PREVIEW_QUALITY, method=4)
    else:
        save_webp(frames[0], preview, quality=THUMB_QUALITY, method=5)


def release_files(manifest: dict) -> list[tuple[str, Path]]:
    """(file name recorded in data/releases.json, local path) of every file the page downloads from Releases."""
    return [(it["f"], EMOTES_SRC / s["handle"] / it["f"])
            for s in manifest["sets"] if "link" not in s
            for it in s["items"] + ([s["zip"]] if "zip" in s else [])]


def main() -> int:
    if not EMOTES_SRC.is_dir():
        sys.exit(f"Emotes folder not found: {EMOTES_SRC}")
    listed = json.loads(MANIFEST.read_text())["sets"] if MANIFEST.exists() else []
    listed_items = {s["handle"]: s["items"] for s in listed}
    folders = artist_folders(listed)
    files = {p.name: emote_files(p, listed_items.get(p.name, [])) for p in folders}
    with ProcessPoolExecutor() as pool:
        list(pool.map(make_images, [(h, f) for h, fs in files.items() for f in fs]))

    keep = {path for h, fs in files.items() for f in fs for path in (still_path(h, f), preview_path(h, f))}
    for old in THUMBS.rglob("*"):
        if old.is_file() and old not in keep:
            old.unlink()
    for d in sorted((d for d in THUMBS.rglob("*") if d.is_dir()), key=lambda d: len(d.parts), reverse=True):
        if not any(d.iterdir()):
            d.rmdir()

    releases = DATA / "releases.json"
    assets = (json.loads(releases.read_text()) if releases.exists() else {}).get("assets", {})
    sets = []
    for handle, fs in files.items():
        link = LINKS.get(handle)
        s = {"handle": handle, "items": [{"f": f} for f in fs]}
        if link:
            s["link"] = link
        elif handle == ZIP_ARTIST and (ZIP_NAME in assets or (EMOTES_SRC / handle / ZIP_NAME).exists()):
            s["zip"] = {"f": ZIP_NAME}
        for it in s["items"] + ([s["zip"]] if "zip" in s else []):
            if not link and (entry := assets.get(it["f"])):
                it["u"] = f"{entry['tag']}/{entry['name']}"
        sets.append(s)
    data = {"folder": EMOTES_DIR, "sets": sets}
    rel_repo = json.loads(releases.read_text()).get("repo") if releases.exists() else None
    if rel_repo:
        data["releaseBase"] = f"https://github.com/{rel_repo}/releases/download/"
    tmp = MANIFEST.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, separators=(",", ":")))
    os.replace(tmp, MANIFEST)
    for s in sets:
        where = (f"downloads from {s['link']}" if "link" in s
                 else f"{sum('u' in it for it in s['items'])} with originals on Releases")
        print(f"{s['handle']}: {len(s['items'])} emotes, {where}.")
        if "zip" in s:
            print(f"  {ZIP_NAME} {'on Releases' if 'u' in s['zip'] else 'not on Releases yet'}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
