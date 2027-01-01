#!/usr/bin/env python3
"""Build a Malfoid Artwork Archive site and thumbnails.

The build scans the top level of the Malfoid folder plus its _LostTweets subfolder, and writes the site in docs/.
It also scans the top level of the private H folder named in data/private/settings.json (its subfolders are ignored).
The H folder's works go only into the full copy below, never into docs/, and never count in the site's numbers;
tools/serve.py shows them when the folder it serves full-size files from holds them. A work there counts as a lost
tweet when a lost-tweet log (_LostTweets.csv) lists it. Malfoid AI/ is never scanned.

A tweet with half or more of its still images tagged as comics has the rest tagged too.
For the artists in COMIC_BY_IMAGE_COUNT, a tweet's size decides instead: big enough, all its still images are comics.

Writes data/manifest.json, one WebP thumbnail per work and the clips short videos play on cards (tools/card_clips.py)
into the chosen site folder.
Works by skipped artists are skipped as if they weren't in the folder, and a work in both folders counts as the
H folder's.
Works by hidden artists, and single hidden works (see tools/site_paths.py), stay out of it: the build also writes a full copy of the site's
manifest, post texts and the hidden works' thumbnails to data/private/site/, which only the owner's
local server shows. A work in the hidden works file's "kept" list stays public even when its artist is hidden.
Thumbnails are only regenerated when the source file is newer, so reruns are cheap.

Usage:
    python3 tools/build_malfoid_gallery.py
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
import subprocess
import sys
from collections import Counter
from functools import cache
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import median

from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
import comic_threads  # noqa: E402
import detect_comics  # noqa: E402
import detect_doodles  # noqa: E402
import split_pictures  # noqa: E402
import tag_index  # noqa: E402
from caches import read_cache  # noqa: E402
from card_clips import publish_clips  # noqa: E402
from fetch_tweets import SETTLE_DAYS  # noqa: E402
from manifest import pack, posted_ms  # noqa: E402
from site_paths import (  # noqa: E402
    AVATARS, FULL_SITE, H_SRC, HARVEST_ROOT, find_avatar, h_only_artists, place_avatar, skipped_handles,
    hidden_handles, read_hidden_works, wd_tags,
)

REPO = Path(__file__).resolve().parent.parent
DEFAULT_SITE = REPO / "docs"  # the main site; GitHub Pages publishes this folder
DATA = REPO / "data"  # working caches (likes, followers, handles, releases); never published
MAIN_SRC = HARVEST_ROOT / "Malfoid"
AI_SRC = HARVEST_ROOT / "Malfoid AI"

# Archive Activity counts days from this date on, as docs/js/home-activity.js does.
ACTIVITY_START = "2026-09-01"

THUMB_WIDTH = 400
THUMB_QUALITY = 72
BLACK_FRAME_MAX = 40  # a video frame whose brightest gray (0-255) is below this is a black opening or a fade-in
LOST_DIR = "_LostTweets"
IMAGE_EXTS = {"jpg", "jpeg", "png", "webp", "gif"}
VIDEO_EXTS = {"mp4", "mov", "webm"}
ANIMATED_EXTS = {"gif"} | VIDEO_EXTS

# Stands in for the tweet ID in the filename of a lost tweet whose real ID is unknown: handle-404-NN.ext.
# NN only tells the artist's unknown works apart. Such a work has no tweet ID, date or likes on the site.
LOST_TWEET_ID = "404"

# handle-tweetId-NN.ext, handle-404-NN.ext, handle-tweetId.ext, or a bare handle.ext
NAME_RE = re.compile(
    rf"^(?P<handle>.+?)(?:-(?P<tweet>\d{{15,20}}|{LOST_TWEET_ID}(?=-\d{{1,3}}$)))?(?:-(?P<idx>\d{{1,3}}))?$"
)


def parse_name(stem: str) -> tuple[str, str, int]:
    m = NAME_RE.match(stem)
    handle, tweet, idx = m.group("handle"), m.group("tweet") or "", m.group("idx")
    if tweet == LOST_TWEET_ID:
        tweet = ""
    return handle, tweet, int(idx) if idx else 1


@cache
def aliases() -> dict:
    """The owner's manual fixes in data/aliases.json: "handles" (renames) and "danbooru" (artist tags)."""
    path = DATA / "aliases.json"
    return json.loads(path.read_text()) if path.exists() else {}


@cache
def renames() -> dict[str, str]:
    """Saved handle (lowercase) -> current handle, for every renamed artist.

    From tools/trace_handles.py (data/handles.json), with the manual renames in data/aliases.json on top.
    """
    traced = read_cache(DATA / "handles.json")
    manual = aliases().get("handles", {})
    out = {k: v["current"] for k, v in traced.items() if v.get("current")}
    out.update({k.lower(): v for k, v in manual.items()})
    return out


@cache
def manual_works() -> dict[str, dict]:
    """The owner's details for works whose filename names no tweet, from data/manual_works.json:
    {"files": {"<filename>": {"artist": "<X handle>", "title": "<shown as the post text>"}}}."""
    path = DATA / "manual_works.json"
    return json.loads(path.read_text()).get("files", {}) if path.exists() else {}


def work_handles(filename: str, saved: str | None = None) -> tuple[str, str | None]:
    """(saved handle, current handle if the account was renamed) of one work.
    An "artist" set in data/manual_works.json wins over the filename."""
    saved = saved or manual_works().get(filename, {}).get("artist")
    saved = saved or parse_name(Path(filename).stem)[0]
    return saved, renames().get(saved.lower())


def is_skipped(filename: str, skipped: set[str]) -> bool:
    return any(h and h.lower() in skipped for h in work_handles(filename))


def add_lost_likes(items: list[dict], estimates: dict) -> None:
    """Give works with no fetched like count a hidden one ("e"), which the site sorts and filters by but never shows.

    A lost tweet keeps its last fetched count ("v"); one deleted before any fetch counts as 0. A manual number in
    data/like_estimates.json wins over the 0, and also covers deleted tweets outside _LostTweets.
    """
    for it in items:
        it.pop("e", None)
        if "v" in it:
            continue
        if it["t"] in estimates:
            it["e"] = int(estimates[it["t"]])
        elif "l" in it:
            it["e"] = 0


def add_young_ranks(items: list[dict], young_tweets: set[str]) -> None:
    """Give tweets whose like count was taken during their first week a hidden ranking value ("g").

    Such a count is still climbing, so it ranks below older tweets of the same pull. The value is the artist's
    median likes per settled tweet, which one or two viral tweets barely move. A young tweet that already beats
    that median ranks by its own count and joins it, lifting the artist's other young tweets. Artists with no settled tweet yet rank by their
    current counts. Lost tweets are left out. The site sorts by it but never shows it.
    """
    by_artist: dict[str, dict[str, int]] = {}
    for it in items:
        if "v" in it and "l" not in it and it["t"]:
            by_artist.setdefault(it["a"].lower(), {})[it["t"]] = it["v"]
    rank: dict[str, int] = {}
    for counts in by_artist.values():
        settled = [v for t, v in counts.items() if t not in young_tweets]
        if not settled:
            continue
        floor = median(settled)
        exploding = [v for t, v in counts.items() if t in young_tweets and v > floor]
        typical = round(median(settled + exploding))
        for t, v in counts.items():
            if t in young_tweets and v <= floor and typical > v:
                rank[t] = typical
    for it in items:
        it.pop("g", None)
        if it["t"] in rank and "v" in it and "l" not in it:
            it["g"] = rank[it["t"]]


def added_ms(path: Path) -> int:
    st = path.stat()
    return int(getattr(st, "st_birthtime", st.st_mtime) * 1000)


def read_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8-sig") as fh:
        return list(csv.DictReader(fh))


def video_seconds(src: str) -> float | None:
    """Video length in seconds, or None if ffprobe is missing or can't tell."""
    try:
        r = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src],
            capture_output=True, text=True,
        )
        return float(r.stdout.strip())
    except (OSError, ValueError):
        return None


def is_black(im: Image.Image) -> bool:
    small = im.convert("L")
    small.thumbnail((THUMB_WIDTH, THUMB_WIDTH))  # averages away stray compression noise
    return small.getextrema()[1] < BLACK_FRAME_MAX


def video_frame(src: str, frame: Path, seconds: float | None) -> Image.Image:
    """The frame that stands for a video: an early one, or a later one when the video opens on black.

    ffmpeg builds often lack libwebp, so each frame goes through a PNG at `frame` and Pillow encodes the thumbnail.
    """
    seeks = [0.5, 0.0]  # very short clips have no frame at 0.5s
    if seconds:
        seeks += [seconds * part for part in (0.25, 0.5, 0.75)]
    first, error = None, "no frame found"
    try:
        for seek in seeks:
            frame.unlink(missing_ok=True)
            r = subprocess.run(
                ["ffmpeg", "-v", "error", "-y", "-ss", f"{seek:.3f}", "-i", src, "-frames:v", "1", str(frame)],
                capture_output=True, text=True,
            )
            if r.returncode != 0 or not frame.exists():
                error = r.stderr.strip() or error
                continue
            with Image.open(frame) as opened:
                im = opened.copy()
            if not is_black(im):
                return im
            first = first or im
    finally:
        frame.unlink(missing_ok=True)
    if first is None:
        raise RuntimeError(error)
    return first


def make_thumb(job: tuple[str, str, str]) -> tuple[str, int, int, float | None, str]:
    """Return (thumb name, width, height, video seconds or None, error) for one source file."""
    src, dst, kind = job
    src_p, dst_p = Path(src), Path(dst)
    seconds = video_seconds(src) if kind == "video" else None
    try:
        if not (dst_p.exists() and dst_p.stat().st_mtime >= src_p.stat().st_mtime):
            tmp = dst_p.with_name(dst_p.name + ".tmp")
            if kind == "video":
                source = video_frame(src, dst_p.with_name(dst_p.name + ".frame.png"), seconds)
            else:
                source = Image.open(src)
            with source as im:
                im = ImageOps.exif_transpose(im)
                im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
                if im.width > THUMB_WIDTH:
                    im = im.resize((THUMB_WIDTH, round(im.height * THUMB_WIDTH / im.width)), Image.LANCZOS)
                im.save(tmp, "WEBP", quality=THUMB_QUALITY, method=5)
            os.replace(tmp, dst_p)
        with Image.open(dst_p) as im:
            return dst_p.name, im.width, im.height, seconds, ""
    except Exception as exc:  # noqa: BLE001 - report and keep going
        return dst_p.name, 0, 0, seconds, str(exc)[:200]


def h_source_for(src: Path) -> Path | None:
    """The H folder to build along with src: whenever src is the main folder (tools/upload_originals.py names it
    with --src too), and never for a test build of another folder."""
    return H_SRC if src.resolve() == MAIN_SRC.resolve() else None


def source_files(src: Path, h_src: Path | None) -> list[tuple[Path, bool, bool]]:
    """Every work the build reads, as (path, is lost tweet, from the H folder), in a stable order.

    The main folder is read at its top level and _LostTweets; the H folder only at its top level.
    A file in both counts as the H folder's. Works by skipped artists are left out.
    The source files always stay where the owner put them.
    """
    skipped = skipped_handles()
    h_names = {p.name for p in h_src.iterdir() if p.is_file()} if h_src and h_src.is_dir() else set()
    folders = [(src, False, False), (src / LOST_DIR, True, False)] + ([(h_src, False, True)] if h_names else [])
    files: list[tuple[Path, bool, bool]] = []
    for folder, lost, from_h in folders:
        if not folder.is_dir():
            continue
        for p in sorted(folder.iterdir()):
            ext = p.suffix.lower().lstrip(".")
            if (p.is_file() and not p.name.startswith(".") and ext in IMAGE_EXTS | VIDEO_EXTS
                    and (from_h or p.name not in h_names) and not is_skipped(p.name, skipped)):
                files.append((p, lost, from_h))
    return files


def site_day(ms: int) -> str:
    """The day of a moment, in UTC like every date on the site (docs/js/dates.js)."""
    return datetime.fromtimestamp(ms / 1000, timezone.utc).date().isoformat()


def activity_totals(items: list[dict]) -> dict:
    """The Archive Activity headline numbers for these works, worked out as docs/js/home-activity.js does from a manifest:
    artists first seen in the latest 7 days with posts, and works posted per day over those 7 days."""
    posted = []
    for it in items:
        ms = it["p"] or (int(datetime(it["y"], 1, 1, tzinfo=timezone.utc).timestamp() * 1000) if it.get("y") else 0)
        posted.append((it["a"].lower(), site_day(ms or it["d"])))
    first: dict[str, str] = {}
    for artist, d in posted:
        first[artist] = min(first.get(artist, d), d)
    per_day = Counter(d for _, d in posted)
    shown = sorted(k for k in per_day if k >= ACTIVITY_START)
    if not shown:
        return {}
    last = datetime.fromisoformat(shown[-1])
    week = [(last - timedelta(days=i)).date().isoformat() for i in range(7)]
    week_from = max(week[-1], shown[0])
    return {
        "newArtists7": sum(1 for d in first.values() if week_from <= d <= week[0]),
        "perDay7": math.floor(sum(per_day[d] for d in week) / 7 * 10 + 0.5) / 10,
        "weekEnding": week[0],
    }


# Danbooru's placeholder artist tags, which name no one.
NO_ARTIST_TAGS = {"banned_artist", "unknown_artist", "anonymous_artist", "artist_request"}


def booru_artists(items: list[dict], danbooru: dict, pages: dict) -> dict[str, str]:
    """Each artist's Danbooru artist tag (lowercased handle -> tag): of the tags on their matched posts whose artist
    page names their X handle (current or saved), the one most posts carry. A tag whose page doesn't name them is
    someone else's, as when a commissioner or an animator posts the artist's work.

    An account with no such post, as an artist's second account often is, gets the tag whose page links to its X
    profile. The page's other names don't count there: with no post to back them, a nickname may be a stranger's."""
    seen: dict[str, Counter] = {}
    posts = Counter(tag for e in danbooru.values() for tag in e.get("artists", "").split())
    linked: dict[str, str] = {}  # X handle -> the tag whose page links to it, the one with most posts here if several
    for tag in sorted(pages, key=lambda t: (posts[t], t)):
        if tag not in NO_ARTIST_TAGS:
            linked.update(dict.fromkeys(pages[tag].get("x", []), tag))
    out: dict[str, str] = {}
    for it in items:
        handles = {it["a"].lower(), it.get("o", "").lower()} - {""}
        for h in sorted(handles & linked.keys()):
            out.setdefault(it["a"].lower(), linked[h])
        for tag in danbooru.get(it["f"], {}).get("artists", "").split():
            if tag not in NO_ARTIST_TAGS and handles & set(pages.get(tag, {}).get("handles", [])):
                seen.setdefault(it["a"].lower(), Counter())[tag] += 1
    out.update({k: c.most_common(1)[0][0] for k, c in seen.items()})
    # The owner's links, for artists neither rule finds.
    out.update({k.lower(): v for k, v in aliases().get("danbooru", {}).items()})
    return out


def publish_avatars(items: list[dict], arrange: bool = True) -> set[str]:
    """Return the lowercased handles of the artists (full manifest items) with an X profile picture from
    tools/fetch_avatars.py. With arrange, first move each picture into the one folder it belongs in (site_paths
    AVATARS or H_AVATARS) when the artist's works moved, and pictures of artists left without works into the private
    H_AVATARS, so they are never published and come back with the artist. Test builds to another folder only look."""
    keys = {it["a"].lower() for it in items}
    if not arrange:
        return {k for k in keys if find_avatar(k)}
    h_only = h_only_artists(items)
    if AVATARS.is_dir():
        for old in AVATARS.glob("*.webp"):
            if old.stem not in keys:
                place_avatar(old.stem, True)
    return {k for k in keys if place_avatar(k, k in h_only)}


def write_site_data(site_data: Path, items: list[dict], followers: dict, booru_tags: dict, rel: dict,
                    text_cache: dict, totals: dict, avatars: set[str], wd: dict, danbooru: dict,
                    tag_scores: bool = False) -> None:
    """Write one copy's manifest, post texts and tags, covering only the given works and their artists.

    `tag_scores` adds each tag's WD confidence, which only the owner's full copy shows in the viewer.
    """
    manifest = {"generated": max((it["d"] for it in items), default=0), "count": len(items), "totals": totals, "items": pack(items)}
    artist_keys = {it["a"].lower() for it in items}
    manifest["followers"] = {
        k: v["followers"]
        for k, v in sorted(followers.items())
        if k in artist_keys and v.get("followers") is not None
    }
    # Accounts the follower fetch found missing, suspended or protected, so the viewer offers no profile link for them.
    manifest["gone"] = sorted(k for k, v in followers.items() if k in artist_keys and v.get("status") == "gone")
    # Each artist's Danbooru artist tag, where their works are on Danbooru, for a link beside their X profile.
    manifest["danbooru"] = {k: v for k, v in sorted(booru_tags.items()) if k in artist_keys}
    # Artists with an X profile picture in avatars/ (tools/fetch_avatars.py), for the search's artist suggestions.
    manifest["avatars"] = sorted(artist_keys & avatars)
    if rel.get("repo"):
        manifest["releaseBase"] = f"https://github.com/{rel['repo']}/releases/download/"
    site_data.mkdir(parents=True, exist_ok=True)
    (site_data / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":"), ensure_ascii=False))
    # Post texts from tools/fetch_tweets.py, keyed by tweet ID, for live tweets only.
    # They sit in their own file, which the viewer loads after the page is up, so the manifest stays small.
    texts = {
        tid: text
        for tid in sorted({it["t"] for it in items if it["t"] and "l" not in it})
        if (text := text_cache.get(tid, {}).get("text"))
    }
    (site_data / "texts.json").write_text(json.dumps(texts, separators=(",", ":"), ensure_ascii=False))
    # The Gallery's Tags menu (tools/tag_index.py), counted over this copy's works, and each work's tags by file name.
    # Also its own file, loaded when the Gallery or the viewer first needs it.
    menu, work_tags = tag_index.build(items, wd, danbooru)
    out = {**menu, "works": work_tags}
    if tag_scores:
        out["scores"] = tag_index.scores(menu, work_tags, wd)
    (site_data / "tags.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))


# Artists whose tweets are comics exactly when they hold at least this many images, whatever the measurements say:
# they post single panels one or two at a time and comics as one tweet of many images, often one panel per image.
# Keyed by lowercased handle.
COMIC_BY_IMAGE_COUNT = {"vlakdra": 3, "slayerines": 3}


def tag_tweet_comics(items: list[dict], decisions: dict) -> None:
    """When half or more of a tweet's still images are comics, tag the rest too: they were uploaded as one.
    A tweet by an artist in COMIC_BY_IMAGE_COUNT is tagged by its size instead. Either way the owner's corrections win.

    A tweet's size is its number of works here, or its highest image number when that is more, since works the
    owner left out of the folder still count."""
    tweets: dict[str, list[dict]] = {}
    for it in items:
        if it["t"]:
            tweets.setdefault(it["t"], []).append(it)
    comic, not_comic = set(decisions.get("comic", [])), set(decisions.get("art", []))
    for works in tweets.values():
        stills = [it for it in works if it["x"] in detect_comics.STILL_EXTS]
        if not stills:
            continue
        least = COMIC_BY_IMAGE_COUNT.get(stills[0]["a"].lower())
        if least is not None:
            on = max(len(works), *(it.get("i") or 0 for it in works)) >= least
        else:
            on = 2 * sum("c" in it for it in stills) >= len(stills)
            if not on:
                continue  # the measured tags stand
        for it in stills:
            if it["f"] in comic or (on and it["f"] not in not_comic):
                it["c"] = 1
            else:
                it.pop("c", None)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", help="source folder for a test build (default Malfoid/, with the H folder)")
    ap.add_argument("--site", help="output folder (default docs/)")
    args = ap.parse_args()

    src = Path(args.src).expanduser() if args.src else MAIN_SRC
    if src.resolve() == AI_SRC.resolve():
        sys.exit("Malfoid AI/ is never built.")
    if H_SRC and src.resolve() == H_SRC.resolve():
        sys.exit("That's the private H folder; the default build already includes it.")
    h_src = h_source_for(src)

    site = Path(args.site).expanduser() if args.site else DEFAULT_SITE
    if not site.is_absolute():
        site = REPO / site
    thumbs = site / "thumbs"
    site_data = site / "data"
    # The full copy, with the hidden artists' and the H folder's works; a test build to another folder keeps its own next to it.
    full_site = FULL_SITE if site == DEFAULT_SITE else site.with_name(site.name + "-full")
    full_thumbs = full_site / "thumbs"
    hidden = hidden_handles()
    if not src.is_dir():
        sys.exit(f"Source folder not found: {src}")

    # Lost tweets moved to the H folder keep their row in the main folder's log.
    lost_logs = [src] + ([h_src] if h_src else [])
    lost_meta = {row["file"]: row for folder in lost_logs for row in read_csv(folder / LOST_DIR / f"{LOST_DIR}.csv")}

    files = source_files(src, h_src)
    h_files = {p.name for p, _, from_h in files if from_h}

    def artist(p: Path) -> tuple[str, str | None]:
        """(saved handle, current handle if the account was renamed) of one work."""
        return work_handles(p.name, lost_meta.get(p.name, {}).get("artist_handle"))

    # Hidden from visitors: works by hidden artists, and single works the owner keeps off (data/private/hidden_works.json).
    # A work in that file's "kept" list is shown anyway, even when its artist is hidden.
    record = read_hidden_works()
    hidden_files = {p.name for p, _, _ in files
                    if p.name not in record["kept"]
                    and (any(h and h.lower() in hidden for h in artist(p)) or p.name in record["files"])}

    thumbs.mkdir(parents=True, exist_ok=True)
    full_thumbs.mkdir(parents=True, exist_ok=True)
    DATA.mkdir(parents=True, exist_ok=True)

    jobs = []
    for p, _, _ in files:
        kind = "video" if p.suffix.lower().lstrip(".") in VIDEO_EXTS else "image"
        name = f"{p.name}.webp"
        private = p.name in hidden_files or p.name in h_files
        dst, other = (full_thumbs, thumbs) if private else (thumbs, full_thumbs)
        if (other / name).exists() and not (dst / name).exists():
            os.replace(other / name, dst / name)  # an artist was hidden or unhidden: move the thumbnail over
        jobs.append((str(p), str(dst / name), kind))

    print(f"Processing {len(jobs)} files with {os.cpu_count()} workers...", flush=True)
    results = {}
    errors = []
    with ProcessPoolExecutor() as pool:
        for i, (name, w, h, seconds, err) in enumerate(pool.map(make_thumb, jobs, chunksize=16), 1):
            results[name] = (w, h, seconds)
            if err:
                errors.append((name, err))
            if i % 500 == 0:
                print(f"  {i}/{len(jobs)}", flush=True)

    # Drop thumbnails whose source no longer exists, or that belong in the other copy.
    for folder in (thumbs, full_thumbs):
        wanted = {Path(j[1]).name for j in jobs if Path(j[1]).parent == folder}
        for t in folder.glob("*.webp"):
            if t.name not in wanted:
                t.unlink()

    # Full-size originals uploaded by tools/upload_originals.py, as "tag/asset name".
    rel_path = DATA / "releases.json"
    rel = json.loads(rel_path.read_text()) if rel_path.exists() else {}
    released = rel.get("assets", {})
    # Each file's Danbooru post and rating from tools/fetch_danbooru.py.
    danbooru_path = DATA / "danbooru.json"
    danbooru_cache = read_cache(danbooru_path, groups=("files", "tweets", "artists"))
    danbooru = danbooru_cache.get("files", {})
    booru_pages = danbooru_cache.get("artists", {})
    # Approximate like counts from tools/fetch_tweets.py.
    likes_path = DATA / "likes.json"
    likes = read_cache(likes_path)
    # Comics: tools/detect_comics.py measures each still image; the owner's corrections in data/comics.json win.
    comic_feats = read_cache(detect_comics.FEATURES)
    comic_fixes = read_cache(detect_comics.DECISIONS, groups=("comic", "art"))
    # Doodles: tools/detect_doodles.py scans the Malfoid folder; the owner's corrections in data/doodles.json win.
    doodle_feats = read_cache(detect_doodles.FEATURES)
    doodle_fixes = read_cache(detect_doodles.DECISIONS, groups=detect_doodles.GROUPS)
    # WD EVA02 tags fill in the comics and doodles both detectors miss, and make the Gallery's Tags menu.
    tags = wd_tags()
    # Works the owner keeps off the Timeline wall, such as a long comic series that would flood its year.
    timeline_hidden = set(read_cache(DATA / "timeline_hidden.json", groups=("files",)).get("files", []))
    texts_path = DATA / "texts.json"
    text_cache = read_cache(texts_path)
    estimates_path = DATA / "like_estimates.json"
    estimates = read_cache(estimates_path, groups=("tweets",)).get("tweets", {})

    # Approximate follower counts from tools/fetch_followers.py, keyed by lowercased handle.
    followers_path = DATA / "followers.json"
    followers = read_cache(followers_path)

    items = []
    young_tweets: set[str] = set()  # like count taken during the tweet's first week
    for p, lost, from_h in files:
        if from_h:
            lost = p.name in lost_meta  # the H folder has no _LostTweets folder
        ext = p.suffix.lower().lstrip(".")
        w, h, seconds = results.get(f"{p.name}.webp", (0, 0, None))
        if not w:
            continue
        _, tweet, idx = parse_name(p.stem)
        meta = lost_meta.get(p.name, {})
        handle, current = artist(p)
        item = {
            "f": p.name,
            "a": handle,
            "t": tweet,
            "i": idx,
            "x": ext,
            "k": "anim" if ext in ANIMATED_EXTS else "art",
            "w": w,
            "h": h,
            "p": posted_ms(tweet),
            "d": added_ms(p),
        }
        if seconds is not None:
            item["s"] = round(seconds)  # video length, used to keep long videos off the home shelves
        title = manual_works().get(p.name, {}).get("title")
        if title:
            item["n"] = title  # the owner's title, shown where a tweet's text would be
        if lost:
            item["l"] = meta.get("reason") or "Tweet no longer available"
            # Moving a file into _LostTweets resets its timestamps, so prefer the logged download time.
            try:
                item["d"] = int(datetime.strptime(meta["downloaded"], "%Y-%m-%d %H:%M").timestamp() * 1000)
            except (KeyError, ValueError):
                pass
        # Show renamed artists under their current handle; "o" keeps the saved one for search.
        # Two saved handles of one account resolve to the same current handle, so they merge.
        if current and current != handle:
            item["a"] = current
            if current.lower() != handle.lower():
                item["o"] = handle
        booru = danbooru.get(p.name, {})
        if booru.get("post"):
            item["b"] = booru["post"]
            item["r"] = booru["rating"]
        if item["k"] == "art" and detect_comics.is_comic(p.name, comic_feats.get(p.name), comic_fixes, tags.get(p.name)):
            item["c"] = 1
        if item["k"] == "art" and detect_doodles.is_doodle(
                p.name, handle, text_cache.get(tweet, {}).get("text"), doodle_feats.get(p.name), doodle_fixes,
                tags.get(p.name)):
            item["m"] = 1
        if p.name in timeline_hidden:
            item["nt"] = 1  # kept off the Timeline wall
        if text_cache.get(tweet, {}).get("reply"):
            item["q"] = 1  # a reply (to the artist's own thread or another account), kept off Buried Malfoid
        if tweet in likes and likes[tweet].get("likes") is not None:
            item["v"] = likes[tweet]["likes"]
            fetched = likes[tweet].get("at")
            if fetched and fetched * 1000 - posted_ms(tweet) < SETTLE_DAYS * 86400 * 1000:
                young_tweets.add(tweet)
        if p.name in released and not from_h:  # the H folder's originals stay local
            item["u"] = f"{released[p.name]['tag']}/{released[p.name]['name']}"
        if p.name in hidden_files:
            item["z"] = 1  # by a hidden artist, or a hidden work: in the full copy only
        if from_h:
            item["j"] = 1  # from the private H folder: in the full copy only, and never counted
        items.append(item)

    tag_tweet_comics(items, comic_fixes)
    comic_threads.mark(items, comic_threads.read_decisions()["threads"])  # comics posted over several tweets

    add_lost_likes(items, estimates)
    add_young_ranks(items, young_tweets)

    public = [it for it in items if "z" not in it and "j" not in it]

    if site == DEFAULT_SITE:
        split_pictures.mark(items, public)  # pictures split across a tweet's images, joined by the owner

    def copy_totals(works: list[dict]) -> dict:
        return {"works": len(works), "posts": len({it["t"] or it["f"] for it in works}),
                "artists": len({it["a"].lower() for it in works}), **activity_totals(works)}

    # Each copy counts only its own works: visitors' numbers leave out hidden artists, the owner's full copy has them.
    # Neither counts the H folder's works.
    booru_tags = booru_artists(items, danbooru, booru_pages)
    avatars = publish_avatars(items, arrange=site == DEFAULT_SITE)
    write_site_data(site_data, public, followers, booru_tags, rel, text_cache, copy_totals(public), avatars, tags, danbooru)
    write_site_data(full_site / "data", items, followers, booru_tags, rel, text_cache,
                    copy_totals([it for it in items if "j" not in it]), avatars, tags, danbooru, tag_scores=True)

    errors += publish_clips(items, {p.name: p for p, _, _ in files}, site, full_site)

    n_h = sum(1 for it in items if "j" in it)
    print(f"Wrote {len(public)} works ({sum(1 for i in public if 'l' in i)} lost tweets) to {site}, "
          f"and {len(items) - len(public) - n_h} more by hidden artists plus {n_h} from the H folder to {full_site}.")
    if errors:
        print(f"{len(errors)} files failed:")
        for name, err in errors:
            print(f"  {name}: {err}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
