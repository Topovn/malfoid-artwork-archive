#!/usr/bin/env python3
"""Fetch every artist's X profile picture for the artist suggestions under the Gallery search.

The picture's address comes from the public FxTwitter API, through the same paced request tools/fetch_followers.py
makes. Each picture is saved once, as a 64 px square WebP in the folder tools/site_paths.py names for the artist
(docs/avatars/, or the private docs/private/havatar/ for artists only in the H folder), with its address and date in
data/private/avatars.json, so reruns ask again only about artists not asked in 30 days and download only pictures
whose address changed. Gone accounts are asked about again on every run, since FxTwitter sometimes answers "not
found" for live ones (see tools/confirm_gone.py). A gone account (deleted, suspended or protected) keeps its last
picture; one never fetched is
looked up through its newest tweets in this archive, whose cached copies on FxTwitter, or else X's embed endpoint,
still name the author's picture, and X keeps serving it after the account is gone. Danbooru keeps no profile pictures.
Artists left without one get none; the site shows a blank circle.
tools/build_malfoid_gallery.py moves a picture to the other folder when the artist's works move.

Usage:
    python3 tools/fetch_avatars.py                   # artists never asked or asked over 30 days ago
    python3 tools/fetch_avatars.py --max-age-days 0  # ask about everyone again
"""

from __future__ import annotations

import argparse
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_followers import HANDLE_RE, fetch_profile  # noqa: E402
from confirm_gone import ask_again  # noqa: E402
from fetch_tweets import ENDPOINT as TWEET_API, FALLBACK as TWEET_EMBED, get_json  # noqa: E402
from manifest import read_items  # noqa: E402
from site_paths import PRIVATE, avatar_path, find_avatar, full_manifest, h_only_artists  # noqa: E402
from tls import SSL_CONTEXT  # noqa: E402

RECORD = PRIVATE / "avatars.json"
SIZE = 64  # px: the suggestions show 32 px circles, sharp on 2x screens
QUALITY = 80
WORKERS = 4  # FxTwitter is slow to answer profiles but takes 4 at a time without rate limits
TWEETS_TRIED = 3  # newest tweets looked up for a gone account's picture
SIZE_SUFFIX = re.compile(r"_(?:normal|bigger|mini|reasonably_small|\d+x\d+)(\.\w+)$")


def picture_url(user: dict | None) -> str | None:
    """The 73 px version of the account's picture (an FxTwitter user or X embed user), X's default picture included,
    or None for a gone account."""
    url = (user or {}).get("avatar_url") or (user or {}).get("profile_image_url_https") or ""
    if not url:
        return None
    return SIZE_SUFFIX.sub(r"_bigger\1", url)


def picture_from_tweets(tweet_ids: list[str]) -> str | None:
    """A gone account's picture, from the author of the first of its tweets FxTwitter or X's embed still answers."""
    for tweet_id in tweet_ids[:TWEETS_TRIED]:
        for endpoint in (TWEET_API, TWEET_EMBED):
            _, data = get_json(endpoint.format(id=tweet_id))
            author = ((data or {}).get("tweet") or {}).get("author") or (data or {}).get("user")
            if url := picture_url(author):
                return url
    return None


def download(url: str, dest: Path) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    for wait in (2, 5, 15, None):
        try:
            with urllib.request.urlopen(req, timeout=20, context=SSL_CONTEXT) as r:
                data = r.read()
            break
        except (urllib.error.URLError, OSError):
            if wait is None:
                raise
            time.sleep(wait)
    with Image.open(io.BytesIO(data)) as im:
        im = im.convert("RGB")
        side = min(im.size)  # centered square, in case a picture isn't one
        left, top = (im.width - side) // 2, (im.height - side) // 2
        im = im.crop((left, top, left + side, top + side)).resize((SIZE, SIZE), Image.LANCZOS)
        tmp = dest.with_name(dest.name + ".tmp")
        im.save(tmp, "WEBP", quality=QUALITY, method=6)
    os.replace(tmp, dest)


def save(record: dict) -> None:
    tmp = RECORD.with_name(RECORD.name + ".tmp")
    tmp.write_text(json.dumps(record, separators=(",", ":"), sort_keys=True))
    os.replace(tmp, RECORD)


def save_picture(url: str, key: str, h_only: bool) -> None:
    """Download an artist's picture into the folder it belongs in, leaving no copy in the other."""
    dest = avatar_path(key, h_only)
    dest.parent.mkdir(parents=True, exist_ok=True)
    download(url, dest)
    avatar_path(key, not h_only).unlink(missing_ok=True)


def drop_picture(key: str) -> None:
    for h_only in (False, True):
        avatar_path(key, h_only).unlink(missing_ok=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-age-days", type=float, default=30)
    args = ap.parse_args()

    items = read_items(full_manifest())
    handles, tweets = {}, {}
    for it in items:
        if HANDLE_RE.match(it["a"]):
            handles.setdefault(it["a"].lower(), it["a"])
            if it["t"]:
                tweets.setdefault(it["a"].lower(), set()).add(it["t"])
    h_only = h_only_artists(items)
    record: dict[str, dict] = json.loads(RECORD.read_text()) if RECORD.exists() else {}
    cutoff = time.time() - args.max_age_days * 86400
    todo = [
        h for k, h in sorted(handles.items())
        if k not in record or record[k]["at"] < cutoff or record[k].get("gone")
        or (record[k].get("url") and not find_avatar(k))
    ]
    print(f"{len(handles)} artists, {len(handles) - len(todo)} up to date, {len(todo)} to ask about.", flush=True)

    counts: dict[str, int] = {}

    def take(key: str, user: dict | None, status: str) -> None:
        if status == "failed" or status.startswith("http"):
            outcome = "failed"  # asked again next run
        elif status == "gone":
            outcome = "gone"  # keeps the last picture, like the follower count
            record[key] = {**record.get(key, {}), "at": int(time.time()), "gone": True}
        elif not (url := picture_url(user)):
            outcome = "none"
            drop_picture(key)
            record[key] = {"url": None, "at": int(time.time())}
        else:
            outcome = "same"
            if url != record.get(key, {}).get("url") or not find_avatar(key):
                try:
                    save_picture(url, key, key in h_only)
                    outcome = "downloaded"
                except Exception as e:  # noqa: BLE001 - one bad picture must not stop the run
                    print(f"  {key}: {e}", flush=True)
                    outcome = "failed"
            if outcome != "failed":
                record[key] = {"url": url, "at": int(time.time())}
        counts[outcome] = counts.get(outcome, 0) + 1

    suspects: list[str] = []
    with ThreadPoolExecutor(WORKERS) as pool:
        for done, (key, user, status) in enumerate(pool.map(fetch_profile, todo), 1):
            if status == "gone" and not record.get(key, {}).get("gone"):
                suspects.append(key)
            else:
                take(key, user, status)
            if done % 200 == 0:
                save(record)
                print(f"  {done}/{len(todo)} {counts}", flush=True)
    ask_again(fetch_profile, suspects, take, "accounts")
    save(record)
    print(f"Done: {counts}")

    # Gone accounts never fetched: their picture through their tweets, looked up again at most every 30 days.
    lost = [k for k in sorted(handles) if record.get(k, {}).get("gone") and not record[k].get("url")
            and record[k].get("tweets_at", 0) < cutoff and tweets.get(k)]
    found = 0
    for key in lost:
        url = picture_from_tweets(sorted(tweets[key], key=int, reverse=True))
        record[key]["tweets_at"] = int(time.time())
        if url:
            try:
                save_picture(url, key, key in h_only)
            except Exception as e:  # noqa: BLE001
                print(f"  {key}: {e}", flush=True)
                continue
            record[key]["url"] = url
            found += 1
    if lost:
        save(record)
        print(f"Gone accounts: found {found} of {len(lost)} pictures through their tweets.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
