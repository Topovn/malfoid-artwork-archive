#!/usr/bin/env python3
"""Fetch the post text of every live tweet in the gallery, the H folder's included.

Uses the public FxTwitter API, which needs no login, sees sensitive (age-restricted) tweets,
and returns clean text: entities decoded, t.co links expanded, media links dropped and long posts in full.
When FxTwitter fails on a tweet, X's public embed endpoint fills in, except for long posts it cuts short.
Lost tweets are skipped, since the site never shows their text.
Each entry also keeps "reply": the handle the tweet replies to, or null for an original post.
A tweet's text barely changes after posting, so each tweet is fetched once and cached in data/texts.json;
only tweets never fetched, whose last fetch failed, or cached before "reply" was recorded are fetched again.
Run tools/build_malfoid_gallery.py afterwards to publish the texts.

Usage:
    python3 tools/fetch_texts.py            # fetch tweets never fetched or that failed last time
    python3 tools/fetch_texts.py --refetch  # refetch everything
"""

from __future__ import annotations

import argparse
import html
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_likes import ENDPOINT, FALLBACK as EMBED, MANIFESTS, WORKERS, get_json, tombstone_reason  # noqa: E402
from caches import read_cache, write_cache  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
TEXTS = ROOT / "data" / "texts.json"


def embed_text(data: dict) -> str | None:
    """The post text from X's embed endpoint, cleaned like FxTwitter's, or None if it can't be trusted.

    That endpoint HTML-escapes the text, shortens links to t.co, appends media links,
    keeps the leading @mentions of a reply and cuts long posts short.
    """
    if data.get("__typename") != "Tweet" or not isinstance(data.get("text"), str) or data.get("note_tweet"):
        return None  # a tombstone, or a long post this endpoint truncates
    text = data["text"][(data.get("display_text_range") or [0])[0]:]  # drop a reply's leading @mentions
    entities = data.get("entities") or {}
    for url in entities.get("urls") or []:
        text = text.replace(url["url"], url.get("expanded_url") or url["url"])
    for media in entities.get("media") or []:
        text = text.replace(media["url"], "")
    return html.unescape(text).strip()


def fetch(tweet_id: str) -> tuple[str, str | None, str | None, str]:
    """Return (id, text or None if unknown, handle replied to or None, status)."""
    code, data = get_json(ENDPOINT.format(id=tweet_id))
    tweet = (data or {}).get("tweet") or {}
    if isinstance(tweet.get("text"), str):
        return tweet_id, tweet["text"].strip(), tweet.get("replying_to"), "ok"
    # FxTwitter fails on the odd tweet, and answers "not found" for live sensitive tweets now and then;
    # X's embed endpoint serves most of the first and names the reason when a tweet is really unavailable.
    embed_code, data = get_json(EMBED.format(id=tweet_id))
    text = embed_text(data or {})
    if text is not None:
        return tweet_id, text, data.get("in_reply_to_screen_name"), "ok"
    if tombstone_reason(data) or (code in (401, 404) and embed_code == 404):  # deleted, suspended or protected
        return tweet_id, None, None, "gone"
    return tweet_id, None, None, "failed" if code == 0 else f"http {code}"


def needs_fetch(entry: dict) -> bool:
    """Whether a cached entry is missing, failed, or an ok entry from before "reply" was recorded."""
    status = entry.get("status")
    return status not in ("ok", "gone") or (status == "ok" and "reply" not in entry)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refetch", action="store_true", help="refetch every tweet, not only new and failed ones")
    args = ap.parse_args()

    items = [it for m in MANIFESTS if m.exists() for it in json.loads(m.read_text())["items"]]
    cache: dict[str, dict] = read_cache(TEXTS)
    ids = sorted({it["t"] for it in items if it["t"] and "l" not in it})
    todo = [i for i in ids if args.refetch or needs_fetch(cache.get(i, {}))]
    print(f"{len(ids)} tweets, {len(ids) - len(todo)} cached, {len(todo)} to fetch.", flush=True)

    counts: dict[str, int] = {}
    done = 0
    with ThreadPoolExecutor(WORKERS) as pool:
        for tweet_id, text, reply, status in pool.map(fetch, todo):
            # Keep the last known text and reply if a tweet has since disappeared.
            prev = cache.get(tweet_id, {})
            entry = {"text": text if text is not None else prev.get("text"), "status": status, "at": int(time.time())}
            if status == "ok":
                entry["reply"] = reply
            elif "reply" in prev:
                entry["reply"] = prev["reply"]
            cache[tweet_id] = entry
            counts[status] = counts.get(status, 0) + 1
            done += 1
            if done % 250 == 0:
                write_cache(TEXTS, cache, separators=(",", ":"), sort_keys=True, ensure_ascii=False)
                print(f"  {done}/{len(todo)} {counts}", flush=True)
    write_cache(TEXTS, cache, separators=(",", ":"), sort_keys=True, ensure_ascii=False)
    print(f"Done: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
