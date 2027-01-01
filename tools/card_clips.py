#!/usr/bin/env python3
"""Make the small silent clips that short videos play on their cards.

A card is a few hundred pixels wide, so it plays clips/<file>.mp4 rather than the original, which the viewer opens.
tools/build_malfoid_gallery.py keeps the clips in step with the works; the originals are only ever read.

Usage:
    python3 tools/card_clips.py    # make missing clips and drop leftover ones, without a full build
"""

from __future__ import annotations

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from manifest import read_items  # noqa: E402
from site_paths import FULL_SITE, PUBLIC_SITE, manifest_path  # noqa: E402

VIDEO_EXTS = {"mp4", "mov", "webm"}
LOOP_UNDER = 16  # seconds; longer videos show as pictures on cards, as in docs/js/cards.js
WIDTH = 480
FPS = 30
CRF = 28


def plays_on_card(it: dict) -> bool:
    return it["x"] in VIDEO_EXTS and it.get("s", LOOP_UNDER) < LOOP_UNDER


def make_clip(src: Path, dst: Path) -> str:
    """Returns the error, or "" when the clip is there and up to date."""
    if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
        return ""
    tmp = dst.with_name(dst.name + ".tmp")
    size = f"fps='min({FPS},source_fps)',scale='trunc(min({WIDTH},iw)/2)*2':-2"
    r = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", "-i", str(src), "-an", "-map_metadata", "-1", "-vf", size,
                        "-c:v", "libx264", "-crf", str(CRF), "-preset", "slow", "-pix_fmt", "yuv420p",
                        "-movflags", "+faststart", "-f", "mp4", str(tmp)], capture_output=True, text=True)
    if r.returncode != 0:
        tmp.unlink(missing_ok=True)
        return r.stderr.strip()[:200] or "ffmpeg failed"
    os.replace(tmp, dst)
    return ""


def publish_clips(items: list[dict], sources: dict[str, Path], site: Path, full_site: Path) -> list[tuple[str, str]]:
    """Make both copies' clips/ hold exactly the clips of their works: hidden and H-folder works only in the full copy.
    A clip whose original is missing stays. Returns (file, error) for those that failed; their cards keep the picture."""
    folders = {False: site / "clips", True: full_site / "clips"}
    wanted: dict[Path, Path | None] = {}
    for it in items:
        if plays_on_card(it):
            private = "z" in it or "j" in it
            dst, other = (folders[side] / f"{it['f']}.mp4" for side in (private, not private))
            if other.exists() and not dst.exists():
                dst.parent.mkdir(parents=True, exist_ok=True)
                os.replace(other, dst)  # hidden or unhidden since
            wanted[dst] = sources.get(it["f"])
    for folder in folders.values():
        folder.mkdir(parents=True, exist_ok=True)
        for p in folder.iterdir():
            if p.suffix in (".mp4", ".tmp") and p not in wanted:
                p.unlink()
    jobs = [(src, dst) for dst, src in wanted.items() if src]
    with ThreadPoolExecutor(max_workers=max(1, (os.cpu_count() or 2) // 4)) as pool:  # ffmpeg itself uses several cores
        errors = pool.map(lambda job: make_clip(*job), jobs)
        return [(src.name, err) for (src, _), err in zip(jobs, errors) if err]


def main() -> int:
    from build_malfoid_gallery import MAIN_SRC, h_source_for, source_files

    sources = {p.name: p for p, _, _ in source_files(MAIN_SRC, h_source_for(MAIN_SRC))}
    failed = publish_clips(read_items(manifest_path(full=True)), sources, PUBLIC_SITE, FULL_SITE)
    for site in (PUBLIC_SITE, FULL_SITE):
        clips = list((site / "clips").glob("*.mp4"))
        print(f"{site}: {len(clips)} clips, {sum(p.stat().st_size for p in clips) / 1e6:.1f} MB")
    for name, err in failed:
        print(f"  {name}: {err}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
