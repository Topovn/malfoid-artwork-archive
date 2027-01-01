#!/usr/bin/env python3
"""Bring the site's data up to date: scan new images, build, fetch, and build again, running independent steps at once.

The fetchers wait on the network and the scans on the processor, so they overlap:

    scans     tools/private/wd_tags.py (when present) -> detect_comics.py -> detect_image_notices.py
    site      build_malfoid_gallery.py, so the fetchers see new works, and then at once:
      x         fetch_tweets.py -> fetch_followers.py -> fetch_avatars.py -> fetch_locations.py
      danbooru  fetch_danbooru.py
    doodles   detect_doodles.py, once the WD tags and post texts are in (fetch_tweets.py done)
    final     build_malfoid_gallery.py -> split_pictures.py -> comic_threads.py -> build_museum.py -> build_emotes.py
              -> build_early.py -> build_heatmap.py

The FxTwitter fetchers take turns, since each paces its requests only against its own.
The comic and doodle scans run on the efficiency cores (taskpolicy -b) so the fans stay quiet.
Every step only does what is new or stale and keeps its progress in its cache, so an interrupted run picks up where it
stopped when run again. A failed step doesn't stop the others; the run lists the failures at the end and exits 1.
Each output line starts with its lane's name.

Run it in the foreground: a background shell runs at low priority, which slows the scans to a crawl.

Usage:
    python3 tools/refresh.py
"""

from __future__ import annotations

import os
import subprocess
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = sys.executable
VENV = str(ROOT / ".venv" / "bin" / "python")  # the scans' models live here, see tools/requirements-comics.txt
WD_TAGS = ROOT / "tools" / "private" / "wd_tags.py"
QUIET = ["taskpolicy", "-b"]

_print_lock = threading.Lock()
failures: list[str] = []


def say(lane: str, line: str) -> None:
    with _print_lock:
        print(f"[{lane}] {line}", flush=True)


def step(lane: str, cmd: list[str]) -> bool:
    """Run one command from the repo root, printing its output under the lane's name. Returns whether it succeeded."""
    name = next(Path(a).name for a in cmd if a.endswith(".py"))
    say(lane, f"> {name}")
    start = time.monotonic()
    proc = subprocess.Popen(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            env={**os.environ, "PYTHONUNBUFFERED": "1"})
    for line in proc.stdout:
        say(lane, line.rstrip("\n"))
    ok = proc.wait() == 0
    say(lane, f"{'done' if ok else f'FAILED (exit {proc.returncode})'}: {name} in {time.monotonic() - start:.0f} s")
    if not ok:
        with _print_lock:
            failures.append(name)
    return ok


def lane(name: str, cmds: list[list[str]], after_first: threading.Event | None = None) -> threading.Thread:
    """Run cmds one after another in a thread; set after_first once the first has finished."""
    def run() -> None:
        for i, cmd in enumerate(cmds):
            step(name, cmd)
            if i == 0 and after_first:
                after_first.set()

    thread = threading.Thread(target=run, name=name)
    thread.start()
    return thread


def tool(script: str) -> str:
    return str(ROOT / "tools" / script)


def main() -> int:
    if not Path(VENV).exists():
        raise SystemExit(f"{VENV} is missing: set it up as tools/requirements-comics.txt describes.")
    start = time.monotonic()

    scans = [[VENV, str(WD_TAGS)]] if WD_TAGS.exists() else []
    scans += [QUIET + [VENV, tool("detect_comics.py")], [PY, tool("detect_image_notices.py")]]
    scans_lane = lane("scans", scans)

    step("site", [PY, tool("build_malfoid_gallery.py")])
    texts_in = threading.Event()
    x_lane = lane("x", [[PY, tool("fetch_tweets.py")], [PY, tool("fetch_followers.py")], [PY, tool("fetch_avatars.py")],
                       [PY, tool("fetch_locations.py")]],
                  after_first=texts_in)
    danbooru_lane = lane("danbooru", [[PY, tool("fetch_danbooru.py")]])

    # The doodle scan reads the WD tags and the post texts, so it starts once both are in.
    texts_in.wait()
    scans_lane.join()
    step("doodles", QUIET + [VENV, tool("detect_doodles.py")])

    x_lane.join()
    danbooru_lane.join()
    for script in ("build_malfoid_gallery.py", "split_pictures.py", "comic_threads.py", "build_museum.py", "build_emotes.py",
                   "build_early.py", "build_heatmap.py"):
        step("final", [PY, tool(script)])

    took = f"{(time.monotonic() - start) / 60:.1f} min"
    if failures:
        print(f"Finished in {took} with failures: {', '.join(failures)}")
        return 1
    print(f"Finished in {took}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
