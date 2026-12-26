#!/usr/bin/env python3
"""Build the Vocaloid page: the owner's 31 daily Vocaloid drawings, one per day, with their X posts and songs.

Reads the _Vocaloid folder inside Malfoid/:
- Song list.txt: a "Day N: Title" line opens each day (the title may be left out), followed by the day's X post
  link and its songs as "Label: URL" lines ("Original", "Ado Cover"); any other bare link (Day 19's pixiv page) is
  labeled with its site. The post links are only linked, never fetched.
  An "Extra" line ends the days and opens the extras, shown below them: each is a title line followed by the same
  kind of links, where a bare YouTube link is its "Original". Extras are numbered by their place in the list from 0.
- One image per day, named by its two-digit day number with anything after it ("01_Goodbye.png", "19.png"), and one
  per extra, named by E and its two-digit number ("E00_Angel.png"). An entry without one shows the first image of its
  X post when that post is a work in Malfoid/ ("Topovn-2119943125233709087-01.jpg").

Writes a thumbnail and a full-size WebP per day and extra to docs/vocaloid/ (sRGB, with no metadata, like the early
works) and the lists to docs/data/vocaloid.json, {"days": [...], "extras": [...]}. A day without an image is listed
without one; an extra without one is left out.

Each song link gets its video's title and thumbnail (YouTube's oEmbed and its 16:9 preview, or niconico's public
getthumbinfo API), and a pixiv link its work's title and picture, saved to docs/vocaloid/links/. They are fetched
once: a later build reuses what the last one wrote. A link whose details can't be fetched is listed with its label
alone.

Usage:
    python3 tools/build_vocaloid.py
"""

from __future__ import annotations

import html
import io
import json
import re
import ssl
import sys
import urllib.error
import unicodedata
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse

import certifi
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_early import IMAGE_EXTS, clean_rgb, save_webp  # noqa: E402
from build_malfoid_gallery import DEFAULT_SITE, MAIN_SRC  # noqa: E402

SRC = MAIN_SRC / "_Vocaloid"
SONG_LIST = SRC / "Song list.txt"
OUT_DIR = DEFAULT_SITE / "vocaloid"
OUT_JSON = DEFAULT_SITE / "data" / "vocaloid.json"
DAYS = 31
THUMB_WIDTH = 640  # a grid cell is at most about 300 CSS pixels wide
FULL_MAX_WIDTH = 2400
QUALITY = {"thumb": 80, "full": 88}

DAY_RE = re.compile(r"Day\s+(\d{1,2})\s*(?::\s*(.*))?", re.I)
POST_RE = re.compile(r"https://(?:x|twitter)\.com/\w{1,15}/status/(\d+)")
LINK_RE = re.compile(r"(?:(.+?):\s*)?(https?://\S+)")
IMAGE_RE = re.compile(r"(E?)(\d{2})(?:\D.*)?", re.I)
SITES = {"pixiv.net": "Pixiv", "youtube.com": "YouTube", "youtu.be": "YouTube", "nicovideo.jp": "niconico"}
LINK_DIR = OUT_DIR / "links"
LINK_THUMB_WIDTH = 480
PIXIV_THUMB_WIDTH = 960  # shown as wide as its card
PIXIV_RE = re.compile(r"https://www\.pixiv\.net/(?:\w{2}/)?artworks/(\d+)")
NICOVIDEO_RE = re.compile(r"https://(?:(?:www|sp)\.)?nicovideo\.jp/watch/((?:sm|so|nm)\d+)")
SSL_CONTEXT = ssl.create_default_context(cafile=certifi.where())
HEADERS = {"User-Agent": "Mozilla/5.0", "Referer": "https://www.pixiv.net/"}  # pixiv serves images only with it


def site_name(url: str) -> str:
    host = urlparse(url).hostname or ""
    return next((name for domain, name in SITES.items() if host == domain or host.endswith("." + domain)), host)


def parse_song_list(text: str) -> tuple[list[dict], list[dict]]:
    """The days of Song list.txt in day order, as {"day", "title", "post", "links": [{"label", "url"}]}, and the
    extras in list order, as {"extra": <place from 1>, ...} with the same fields."""
    days: dict[int, dict] = {}
    extras: list[dict] = []
    entry = None
    in_extras = False
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.casefold() == "extra" and not in_extras:
            in_extras, entry = True, None
        elif not in_extras and (m := DAY_RE.fullmatch(line)):
            n = int(m[1])
            if not 1 <= n <= DAYS or n in days:
                sys.exit(f"Song list.txt: bad or repeated day: {line!r}")
            entry = days[n] = {"day": n, "title": (m[2] or "").strip(), "post": "", "links": []}
        elif entry and (m := LINK_RE.fullmatch(line)):
            label, url = m[1], m[2]
            if not label and POST_RE.fullmatch(url):
                entry["post"] = url
            else:
                bare = "Original" if in_extras and youtube_id(url) else site_name(url)
                entry["links"].append({"label": (label or bare).strip(), "url": url})
        elif in_extras and not LINK_RE.fullmatch(line):
            entry = {"extra": len(extras), "title": line, "post": "", "links": []}
            extras.append(entry)
        elif entry or in_extras:
            sys.exit(f"Song list.txt: unreadable line: {line!r}")
        # Lines before Day 1 are the owner's notes.
    return [days[n] for n in sorted(days)], extras


def youtube_id(url: str) -> str | None:
    u = urlparse(url)
    host = (u.hostname or "").removeprefix("www.").removeprefix("m.")
    if host == "youtu.be":
        return u.path.strip("/") or None
    if host == "youtube.com":
        return (parse_qs(u.query).get("v") or [None])[0]
    return None


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=20, context=SSL_CONTEXT) as r:
        return r.read()


def visible(title: str) -> str:
    """The title, or "" when it shows nothing (some uploaders title a video with an invisible character)."""
    title = title.strip()
    shown = [c for c in title if unicodedata.category(c)[0] not in "CZ" and c not in "\u3164\u115f\u1160"]
    return title if shown else ""


def youtube_title(vid: str) -> str:
    """The video's title from oEmbed, else from its page (oEmbed refuses videos whose owner turned off embedding)."""
    watch = f"https://www.youtube.com/watch?v={quote(vid)}"
    try:
        return json.loads(fetch(f"https://www.youtube.com/oembed?format=json&url={quote(watch, safe='')}"))["title"]
    except urllib.error.HTTPError:
        m = re.search(r'<meta name="title" content="([^"]*)"', fetch(watch).decode("utf-8", "replace"))
        if not m:
            raise ValueError("no title on the video page") from None
        return html.unescape(m[1])


def nicovideo_details(vid: str) -> tuple[str, bytes]:
    """Title and thumbnail of a niconico video from its public getthumbinfo API."""
    xml = fetch(f"https://ext.nicovideo.jp/api/getthumbinfo/{quote(vid)}").decode("utf-8", "replace")
    title = re.search(r"<title>(.*?)</title>", xml, re.S)
    thumb = re.search(r"<thumbnail_url>(.*?)</thumbnail_url>", xml, re.S)
    if not (title and thumb):
        raise ValueError("no title or thumbnail in the niconico response")
    return html.unescape(title.group(1)), fetch(html.unescape(thumb.group(1)) + ".L")


def link_details(url: str) -> tuple[str, str, bytes] | None:
    """(file stem, title, picture bytes) of a YouTube/niconico video or pixiv work, else None for other links."""
    if vid := youtube_id(url):
        return f"yt-{vid}", youtube_title(vid), fetch(f"https://i.ytimg.com/vi/{quote(vid)}/mqdefault.jpg")
    if m := PIXIV_RE.match(url):
        body = json.loads(fetch(f"https://www.pixiv.net/ajax/illust/{m[1]}"))["body"]
        return f"pixiv-{m[1]}", body["illustTitle"], fetch(body["urls"]["regular"])
    if m := NICOVIDEO_RE.match(url):
        title, data = nicovideo_details(m[1])
        return f"nico-{m[1]}", title, data
    return None


def add_link_details(entries: list[dict], before: dict[str, dict]) -> list[str]:
    """Give each link its "title" and "thumb", reusing the last build's; returns the links that failed."""
    failed, wanted = [], set()
    LINK_DIR.mkdir(parents=True, exist_ok=True)
    for link in (link for d in entries for link in d["links"]):
        old = before.get(link["url"], {})
        if old.get("thumb") and (DEFAULT_SITE / old["thumb"]).is_file():
            link.update(title=visible(old["title"]), thumb=old["thumb"])
        else:
            try:
                found = link_details(link["url"])
            except (OSError, ValueError, KeyError) as e:
                failed.append(f"{link['url']} ({e})")
                continue
            if not found:
                continue
            stem, title, data = found
            dest = LINK_DIR / f"{stem}.webp"
            with Image.open(io.BytesIO(data)) as im:
                save_webp(im.convert("RGB"), PIXIV_THUMB_WIDTH if stem.startswith("pixiv-") else LINK_THUMB_WIDTH, dest, QUALITY["thumb"])
            link.update(title=visible(title), thumb=f"vocaloid/links/{dest.name}")
        wanted.add(Path(link["thumb"]).name)
    for stale in LINK_DIR.iterdir():
        if stale.name not in wanted:
            stale.unlink()
    return failed


def image_stem(entry: dict) -> str:
    return f"e{entry['extra']:02d}" if "extra" in entry else f"{entry['day']:02d}"


def entry_images(folder: Path) -> dict[str, Path]:
    """The images by the stem of the entry they belong to: "01" for Day 1, "e00" for the first extra."""
    found: dict[str, Path] = {}
    for p in sorted(folder.iterdir()):
        m = IMAGE_RE.fullmatch(p.stem)
        if not (p.is_file() and p.suffix.lower() in IMAGE_EXTS and m):
            continue
        stem = m[1].lower() + m[2]
        if stem in found:
            sys.exit(f"Two images for {stem}: {found[stem].name} and {p.name}")
        found[stem] = p
    return found


def post_image(post: str) -> Path | None:
    """The first image of the X post when it is a work at the top level of Malfoid/."""
    m = POST_RE.fullmatch(post)
    found = sorted(p for p in MAIN_SRC.glob(f"*-{m[1]}-01.*") if p.suffix.lower() in IMAGE_EXTS) if m else []
    return found[0] if found else None


def main() -> int:
    if not SONG_LIST.is_file():
        sys.exit(f"Song list not found: {SONG_LIST}")
    days, extras = parse_song_list(SONG_LIST.read_text(encoding="utf-8"))
    entries = days + extras
    images = entry_images(SRC)
    unlisted = sorted(set(images) - {image_stem(d) for d in entries})
    if unlisted:
        sys.exit(f"Images for entries missing from Song list.txt: {[images[s].name for s in unlisted]}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    wanted = set()
    for d in entries:
        stem = image_stem(d)
        src = images.get(stem) or post_image(d["post"])
        if not src:
            continue
        im = clean_rgb(src)
        thumb, full = OUT_DIR / f"{stem}.webp", OUT_DIR / f"{stem}-full.webp"
        d["w"], d["h"] = save_webp(im, THUMB_WIDTH, thumb, QUALITY["thumb"])
        d["fw"], d["fh"] = save_webp(im, FULL_MAX_WIDTH, full, QUALITY["full"])
        d["thumb"], d["full"] = f"vocaloid/{thumb.name}", f"vocaloid/{full.name}"
        wanted |= {thumb.name, full.name}
    for stale in OUT_DIR.iterdir():
        if stale.is_file() and stale.name not in wanted:
            stale.unlink()
    extras = [d for d in extras if "thumb" in d]
    entries = days + extras
    old = json.loads(OUT_JSON.read_text()) if OUT_JSON.exists() else {}
    old_entries = old.get("days", []) + old.get("extras", [])
    failed = add_link_details(entries, {link["url"]: link for d in old_entries for link in d.get("links", [])})

    tmp = OUT_JSON.with_suffix(".json.tmp")
    tmp.write_text(json.dumps({"days": days, "extras": extras}, indent=1, ensure_ascii=False) + "\n")
    tmp.replace(OUT_JSON)
    missing = [image_stem(d) for d in entries if "thumb" not in d]
    print(f"Wrote {len(days)} days and {len(extras)} extras to {OUT_JSON.relative_to(DEFAULT_SITE.parent)}"
          + (f", without an image: {missing}." if missing else ", each with its image."))
    for f in failed:
        print(f"  no title or thumbnail: {f}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
