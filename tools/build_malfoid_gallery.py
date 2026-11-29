#!/usr/bin/env python3
"""Build a Malfoid Artwork Archive site and thumbnails.

The main build scans the top level of the Malfoid folder plus its _LostTweets subfolder. It writes the site in docs/.
The second build (--audience h) is local only and never published. It scans only the top level of its own source folder; its subfolders are ignored.
A work there counts as a lost tweet when the lost-tweet log (_LostTweets.csv) lists it.
That site shares the main site's code, styles and icons and adds only its own data and thumbnails.
Malfoid AI/ is never scanned by either build.

In both builds, a tweet with half or more of its still images tagged as comics has the rest tagged too.

Writes data/manifest.json and one WebP thumbnail per work into the chosen site folder.
Works by blocked artists are skipped as if they weren't in the folder, and the main build also skips any work
that is in the second site's folder.
Works by hidden artists, and single hidden works (see tools/site_paths.py), stay out of it: the build also writes a full copy of the site's
manifest, post texts and the hidden works' thumbnails to data/private/site/, which only the owner's
local server shows. A work in the hidden works file's "kept" list stays public even when its artist is hidden.
Thumbnails are only regenerated when the source file is newer, so reruns are cheap.

Usage:
    python3 tools/build_malfoid_gallery.py
    python3 tools/build_malfoid_gallery.py --audience h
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
from html import escape
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
import detect_comics  # noqa: E402
from caches import read_cache  # noqa: E402
from fetch_likes import SETTLE_DAYS  # noqa: E402
from site_paths import (  # noqa: E402
    FULL_SITES, HARVEST_ROOT, SECOND_SRC, audience_arg, blocked_handles, hidden_handles, read_hidden_works, second_site,
)

REPO = Path(__file__).resolve().parent.parent
DEFAULT_SITE = REPO / "docs"  # the main site; GitHub Pages publishes this folder
SECOND_SITE = DEFAULT_SITE / "h"  # the second site, local only
DATA = REPO / "data"  # working caches (likes, followers, handles, releases); never published
MAIN_SRC = HARVEST_ROOT / "Malfoid"
AI_SRC = HARVEST_ROOT / "Malfoid AI"
# Relative links in the main index.html that the second site keeps pointing at its own folder.
OWN_PATH_PREFIXES = ("data/", "thumbs/", "media/")
MAIN_TITLE = "The Malfoid Artwork Archive"
MAIN_QUOTE = "Since when have you been collecting my artwork, Potter?"
NOTE_SLOT = 'id="h-coverage" data-h-only><span></span>'
ASSET_REF_RE = re.compile(r'\b(href|src)="([^"#?:]+)(\?[^"]*)?"')

# Archive Activity counts days in this time zone from this date on, as docs/app.js does.
ACTIVITY_TZ = ZoneInfo("Australia/Sydney")
ACTIVITY_START = "2026-09-01"

THUMB_WIDTH = 400
THUMB_QUALITY = 72
LOST_DIR = "_LostTweets"
IMAGE_EXTS = {"jpg", "jpeg", "png", "webp", "gif"}
VIDEO_EXTS = {"mp4", "mov", "webm"}
ANIMATED_EXTS = {"gif"} | VIDEO_EXTS
TWITTER_EPOCH_MS = 1288834974657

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
def renames() -> dict[str, str]:
    """Saved handle (lowercase) -> current handle, for every renamed artist.

    From tools/trace_handles.py (data/handles.json), with the manual renames in data/aliases.json on top.
    """
    traced = read_cache(DATA / "handles.json")
    manual = json.loads((DATA / "aliases.json").read_text()).get("handles", {}) if (DATA / "aliases.json").exists() else {}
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


def is_blocked(filename: str, blocked: set[str]) -> bool:
    return any(h and h.lower() in blocked for h in work_handles(filename))


def posted_ms(tweet_id: str) -> int:
    return (int(tweet_id) >> 22) + TWITTER_EPOCH_MS if tweet_id else 0


def add_young_ranks(items: list[dict], young_tweets: set[str]) -> None:
    """Give tweets whose like count was taken during their first week a hidden ranking value ("g").

    Such a count is still climbing, so it ranks below older tweets of the same pull. The value is the artist's
    average likes per settled tweet. A young tweet that already beats that average ranks by its own count and
    joins the average, lifting the artist's other young tweets. Artists with no settled tweet yet rank by their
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
        floor = sum(settled) / len(settled)
        exploding = [v for t, v in counts.items() if t in young_tweets and v > floor]
        average = round((sum(settled) + sum(exploding)) / (len(settled) + len(exploding)))
        for t, v in counts.items():
            if t in young_tweets and v <= floor and average > v:
                rank[t] = average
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


def make_thumb(job: tuple[str, str, str]) -> tuple[str, int, int, float | None, str]:
    """Return (thumb name, width, height, video seconds or None, error) for one source file."""
    src, dst, kind = job
    src_p, dst_p = Path(src), Path(dst)
    seconds = video_seconds(src) if kind == "video" else None
    try:
        if not (dst_p.exists() and dst_p.stat().st_mtime >= src_p.stat().st_mtime):
            tmp = dst_p.with_name(dst_p.name + ".tmp")
            if kind == "video":
                # ffmpeg builds often lack libwebp, so grab a PNG frame and let Pillow encode it.
                frame = dst_p.with_name(dst_p.name + ".frame.png")
                for seek in ("0.5", "0"):  # very short clips have no frame at 0.5s
                    r = subprocess.run(
                        ["ffmpeg", "-v", "error", "-y", "-ss", seek, "-i", src, "-frames:v", "1", str(frame)],
                        capture_output=True, text=True,
                    )
                    if r.returncode == 0 and frame.exists():
                        break
                else:
                    return dst_p.name, 0, 0, seconds, r.stderr.strip()[:200]
                src = str(frame)
            try:
                with Image.open(src) as im:
                    im = ImageOps.exif_transpose(im)
                    im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
                    if im.width > THUMB_WIDTH:
                        im = im.resize((THUMB_WIDTH, round(im.height * THUMB_WIDTH / im.width)), Image.LANCZOS)
                    im.save(tmp, "WEBP", quality=THUMB_QUALITY, method=5)
            finally:
                if kind == "video":
                    Path(src).unlink(missing_ok=True)
            os.replace(tmp, dst_p)
        with Image.open(dst_p) as im:
            return dst_p.name, im.width, im.height, seconds, ""
    except Exception as exc:  # noqa: BLE001 - report and keep going
        return dst_p.name, 0, 0, seconds, str(exc)[:200]


def source_files(src: Path, audience: str = "main") -> list[tuple[Path, bool]]:
    """Every work the chosen site should show, as (path, is lost tweet), in a stable order.

    The main site reads the top level and _LostTweets; the second site reads only the top level of its folder.
    Works by blocked artists are left out. The source files always stay where the owner put them.
    """
    blocked = blocked_handles()
    second = set()
    if audience == "main" and SECOND_SRC and SECOND_SRC.is_dir():
        second = {p.name for p in SECOND_SRC.iterdir() if p.is_file()}
    folders = [(src, False)] if audience == "h" else [(src, False), (src / LOST_DIR, True)]
    files: list[tuple[Path, bool]] = []
    for folder, lost in folders:
        if not folder.is_dir():
            continue
        for p in sorted(folder.iterdir()):
            ext = p.suffix.lower().lstrip(".")
            if p.is_file() and not p.name.startswith(".") and ext in IMAGE_EXTS | VIDEO_EXTS and p.name not in second and not is_blocked(p.name, blocked):
                files.append((p, lost))
    return files


def write_second_page() -> None:
    """Write the second site's index.html from the main one, so both pages always share one layout.

    It is the main page marked with data-site="h", with the shared code, styles and icons
    loaded from the main site one folder up. Its data, thumbnails and media stay in its own folder.
    """
    html = (DEFAULT_SITE / "index.html").read_text(encoding="utf-8")
    cfg = second_site()

    def shared(m: re.Match) -> str:
        attr, path, query = m.group(1), m.group(2), m.group(3) or ""
        if path.startswith(OWN_PATH_PREFIXES) or not (DEFAULT_SITE / path).is_file():
            return m.group(0)
        return f'{attr}="../{path}{query}"'

    html, marked = re.subn(r"<html\b", '<html data-site="h"', html, count=1)
    if not marked:
        sys.exit("docs/index.html has no <html> tag.")
    html = ASSET_REF_RE.sub(shared, html)
    html = html.replace(MAIN_TITLE, cfg.get("title", MAIN_TITLE))  # the tab title, the heading and the home link's label
    if MAIN_QUOTE not in html:
        sys.exit("docs/index.html no longer has the speech bubble quote; update MAIN_QUOTE.")
    html = html.replace(MAIN_QUOTE, cfg.get("quote", MAIN_QUOTE))  # the speech bubble under the icon
    if NOTE_SLOT not in html:
        sys.exit("docs/index.html no longer has the second site's note slot; update NOTE_SLOT.")
    html = html.replace(NOTE_SLOT, NOTE_SLOT.replace("<span></span>", f"<span>{escape(cfg.get('note', ''))}</span>"))
    SECOND_SITE.mkdir(parents=True, exist_ok=True)
    (SECOND_SITE / "index.html").write_text(html, encoding="utf-8")
    # The page also asks for My Pick and the Timeline's early works; neither exists there.
    for name, empty in (("picks.json", {"picks": []}), ("early.json", {"early": []})):
        path = SECOND_SITE / "data" / name
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(empty) + "\n", encoding="utf-8")
    # A local link to the originals for previewing full-size files, like docs/media; never published.
    media = SECOND_SITE / "media"
    if not media.exists() and not media.is_symlink():
        media.symlink_to(SECOND_SRC, target_is_directory=True)


def activity_totals(items: list[dict]) -> dict:
    """The Archive Activity headline numbers for these works, worked out as docs/app.js does from a manifest:
    artists first seen in the latest 7 days with posts, and works posted per day over those 7 days."""
    def day(ms: int) -> str:
        return datetime.fromtimestamp(ms / 1000, ACTIVITY_TZ).date().isoformat()

    posted = []
    for it in items:
        ms = it["p"] or (int(datetime(it["y"], 1, 1, tzinfo=timezone.utc).timestamp() * 1000) if it.get("y") else 0)
        posted.append((it["a"].lower(), day(ms or it["d"])))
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


def write_site_data(site_data: Path, items: list[dict], followers: dict, rel: dict, text_cache: dict,
                    totals: dict) -> None:
    """Write one copy's manifest and post texts, covering only the given works and their artists."""
    manifest = {"generated": max((it["d"] for it in items), default=0), "count": len(items), "totals": totals, "items": items}
    artist_keys = {it["a"].lower() for it in items}
    manifest["followers"] = {
        k: v["followers"]
        for k, v in sorted(followers.items())
        if k in artist_keys and v.get("followers") is not None
    }
    # Accounts the follower fetch found missing, suspended or protected, so the viewer offers no profile link for them.
    manifest["gone"] = sorted(k for k, v in followers.items() if k in artist_keys and v.get("status") == "gone")
    if rel.get("repo"):
        manifest["releaseBase"] = f"https://github.com/{rel['repo']}/releases/download/"
    site_data.mkdir(parents=True, exist_ok=True)
    (site_data / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":"), ensure_ascii=False))
    # Post texts from tools/fetch_texts.py, keyed by tweet ID, for live tweets only.
    # They sit in their own file, which the viewer loads after the page is up, so the manifest stays small.
    texts = {
        tid: text
        for tid in sorted({it["t"] for it in items if it["t"] and "l" not in it})
        if (text := text_cache.get(tid, {}).get("text"))
    }
    (site_data / "texts.json").write_text(json.dumps(texts, separators=(",", ":"), ensure_ascii=False))


def tag_tweet_comics(items: list[dict], decisions: dict) -> None:
    """When half or more of a tweet's still images are comics, tag the rest too: they were uploaded as one.
    A work the owner marked as not a comic stays untagged."""
    tweets: dict[str, list[dict]] = {}
    for it in items:
        if it["t"] and it["x"] in detect_comics.STILL_EXTS:
            tweets.setdefault(it["t"], []).append(it)
    not_comic = set(decisions.get("art", []))
    for stills in tweets.values():
        if 2 * sum("c" in it for it in stills) >= len(stills):
            for it in stills:
                if it["f"] not in not_comic:
                    it["c"] = 1


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", help="main-build source folder (default Malfoid/)")
    ap.add_argument("--audience", type=audience_arg, choices=("main", "h"), default="main")
    ap.add_argument("--site", help="main-build output folder (default docs/)")
    args = ap.parse_args()

    if args.audience == "h":
        if args.src or args.site:
            sys.exit("--src and --site are only for the main build.")
        if not SECOND_SRC:
            sys.exit("data/private/second_site.json is missing, so there is no second site here.")
        src = SECOND_SRC
    else:
        src = Path(args.src).expanduser() if args.src else MAIN_SRC
    if src.resolve() == AI_SRC.resolve():
        sys.exit("Malfoid AI/ is never built.")
    if args.audience == "main" and SECOND_SRC and src.resolve() == SECOND_SRC.resolve():
        sys.exit("That folder is for the second site; use --audience h.")

    site = SECOND_SITE if args.audience == "h" else Path(args.site).expanduser() if args.site else DEFAULT_SITE
    if not site.is_absolute():
        site = REPO / site
    thumbs = site / "thumbs"
    site_data = site / "data"
    # The full copy, with the hidden artists' works; a test build to another folder keeps its own next to it.
    full_site = FULL_SITES[args.audience] if site in (DEFAULT_SITE, SECOND_SITE) else site.with_name(site.name + "-full")
    full_thumbs = full_site / "thumbs"
    hidden = hidden_handles()
    if not src.is_dir():
        sys.exit(f"Source folder not found: {src}")

    # Lost tweets moved to the second site's folder keep their row in the main folder's log.
    lost_logs = [MAIN_SRC, src] if args.audience == "h" else [src]
    lost_meta = {row["file"]: row for folder in lost_logs for row in read_csv(folder / LOST_DIR / f"{LOST_DIR}.csv")}

    files = source_files(src, args.audience)

    def artist(p: Path) -> tuple[str, str | None]:
        """(saved handle, current handle if the account was renamed) of one work."""
        return work_handles(p.name, lost_meta.get(p.name, {}).get("artist_handle"))

    # Hidden from visitors: works by hidden artists, and single works the owner keeps off (data/private/hidden_works.json).
    # A work in that file's "kept" list is shown anyway, even when its artist is hidden.
    record = read_hidden_works()
    hidden_files = {p.name for p, _ in files
                    if p.name not in record["kept"]
                    and (any(h and h.lower() in hidden for h in artist(p)) or p.name in record["files"])}

    thumbs.mkdir(parents=True, exist_ok=True)
    full_thumbs.mkdir(parents=True, exist_ok=True)
    DATA.mkdir(parents=True, exist_ok=True)

    jobs = []
    for p, _ in files:
        kind = "video" if p.suffix.lower().lstrip(".") in VIDEO_EXTS else "image"
        name = f"{p.name}.webp"
        dst, other = (full_thumbs, thumbs) if p.name in hidden_files else (thumbs, full_thumbs)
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
    released = {} if args.audience == "h" else rel.get("assets", {})  # the second site's originals stay local
    # Each file's Danbooru post and rating from tools/fetch_danbooru.py.
    danbooru_path = DATA / "danbooru.json"
    danbooru = read_cache(danbooru_path, groups=("files", "tweets")).get("files", {})
    # Approximate like counts from tools/fetch_likes.py.
    likes_path = DATA / "likes.json"
    likes = read_cache(likes_path)
    # Comics: tools/detect_comics.py measures each still image; the owner's corrections in data/comics.json win.
    comic_feats = read_cache(detect_comics.FEATURES)
    comic_fixes = read_cache(detect_comics.DECISIONS, groups=("comic", "art"))
    estimates_path = DATA / "like_estimates.json"
    estimates = read_cache(estimates_path, groups=("tweets",)).get("tweets", {})

    # Approximate follower counts from tools/fetch_followers.py, keyed by lowercased handle.
    followers_path = DATA / "followers.json"
    followers = read_cache(followers_path)

    items = []
    young_tweets: set[str] = set()  # like count taken during the tweet's first week
    for p, lost in files:
        if args.audience == "h":
            lost = p.name in lost_meta  # the second site has no _LostTweets folder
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
        if item["k"] == "art" and detect_comics.is_comic(p.name, comic_feats.get(p.name), comic_fixes):
            item["c"] = 1
        if tweet in likes and likes[tweet].get("likes") is not None:
            item["v"] = likes[tweet]["likes"]
            fetched = likes[tweet].get("at")
            if fetched and fetched * 1000 - posted_ms(tweet) < SETTLE_DAYS * 86400 * 1000:
                young_tweets.add(tweet)
        if p.name in released:
            item["u"] = f"{released[p.name]['tag']}/{released[p.name]['name']}"
        if p.name in hidden_files:
            item["z"] = 1  # by a hidden artist, or a hidden work: in the full copy only
        items.append(item)

    tag_tweet_comics(items, comic_fixes)

    # Lost tweets were mostly deleted before their likes could be fetched. Give those a hidden estimate ("e"):
    # the artist's average likes per tweet still up, counting each tweet once however many images it has.
    # The site sorts and filters by it but never shows it, since it is a guess.
    live_likes: dict[str, dict[str, int]] = {}
    for it in items:
        if "v" in it and "l" not in it and it["t"]:
            live_likes.setdefault(it["a"].lower(), {})[it["t"]] = it["v"]
    # A manual estimate in data/like_estimates.json wins over the average, and also covers deleted tweets outside _LostTweets.
    for it in items:
        counts = live_likes.get(it["a"].lower())
        if "v" in it:
            continue
        if it["t"] in estimates:
            it["e"] = int(estimates[it["t"]])
        elif "l" in it and counts:
            it["e"] = round(sum(counts.values()) / len(counts))

    add_young_ranks(items, young_tweets)

    texts_path = DATA / "texts.json"
    text_cache = read_cache(texts_path)
    public = [it for it in items if "z" not in it]

    def copy_totals(works: list[dict]) -> dict:
        return {"works": len(works), "posts": len({it["t"] or it["f"] for it in works}),
                "artists": len({it["a"].lower() for it in works}), **activity_totals(works)}

    # Each copy counts only its own works: visitors' numbers leave out hidden artists, the owner's full copy has all.
    write_site_data(site_data, public, followers, rel, text_cache, copy_totals(public))
    write_site_data(full_site / "data", items, followers, rel, text_cache, copy_totals(items))
    # The second site copies the main index.html, so either build refreshes it once it exists.
    if args.audience == "h" or SECOND_SITE.is_dir():
        write_second_page()

    print(f"Wrote {len(public)} {args.audience} works ({sum(1 for i in public if 'l' in i)} lost tweets) to {site}, "
          f"and {len(items) - len(public)} more by hidden artists to {full_site}.")
    if errors:
        print(f"{len(errors)} files failed:")
        for name, err in errors:
            print(f"  {name}: {err}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
