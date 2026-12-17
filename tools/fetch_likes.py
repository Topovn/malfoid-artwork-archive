#!/usr/bin/env python3
"""Fetch approximate like counts for every tweet in the gallery, the H folder's included.

Uses X's public embed endpoint (the one that powers embedded tweets), which needs no login.
That endpoint hides sensitive (age-restricted) tweets behind an empty tombstone, so those are
looked up again through the public FxTwitter API, which still sees them.
Both are undocumented, so requests are paced gently and retried on rate limits.
Results are cached in data/likes.json, so reruns are cheap.
A count taken during a tweet's first week is still climbing, and so is one taken during its work's first week
in the folder (an old post saved because it is getting attention again), so those tweets are fetched again on
every run until a count is taken more than a week after both the posting and the saving.
That settled count, like a tweet recorded gone, is never fetched again; failed fetches are retried on every run.
Run tools/build_malfoid_gallery.py afterwards to put the counts into the manifests.

Usage:
    python3 tools/fetch_likes.py                   # fetch tweets never fetched, failed, or fetched young or newly saved
    python3 tools/fetch_likes.py --max-age-days 30 # also refetch settled and gone tweets fetched over 30 days ago
    python3 tools/fetch_likes.py --max-age-days 0  # refetch everything
"""

from __future__ import annotations

import argparse
import http.client
import json
import ssl
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tls import SSL_CONTEXT  # noqa: E402
from site_paths import full_manifest  # noqa: E402
from caches import read_cache, write_cache  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
# Both sites share the caches.
# The full manifests, so hidden artists (see tools/site_paths.py) stay current in the owner's view too.
MANIFESTS = (full_manifest(),)
LIKES = ROOT / "data" / "likes.json"
ENDPOINT = "https://cdn.syndication.twimg.com/tweet-result?id={id}&lang=en&token=0"
FALLBACK = "https://api.fxtwitter.com/status/{id}"
SETTLE_DAYS = 7  # a count taken before the tweet, or its work in the folder, is this old is refetched on every run
SNOWFLAKE_EPOCH_MS = 1288834974657  # X tweet IDs carry their creation time in milliseconds since this epoch
WORKERS = 4
CONFIRM_WAIT = 60  # seconds between rounds of asking again about a tweet answered gone
CONFIRM_ROUNDS = 3
MIN_INTERVAL = 0.15  # seconds between requests across all workers

_lock = threading.Lock()
_next_slot = 0.0


def pace() -> None:
    global _next_slot
    with _lock:
        now = time.monotonic()
        wait = _next_slot - now
        _next_slot = max(now, _next_slot) + MIN_INTERVAL
    if wait > 0:
        time.sleep(wait)


def get_json(url: str) -> tuple[int, dict | None]:
    """GET url and return (HTTP status, parsed JSON or None). Retries rate limits and network errors."""
    backoff = 5.0
    for _ in range(6):
        pace()
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(req, timeout=20, context=SSL_CONTEXT) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504):
                time.sleep(backoff)
                backoff *= 2
                continue
            return e.code, None
        except urllib.error.URLError as e:
            if isinstance(e.reason, ssl.SSLError):
                raise SystemExit(f"TLS error: {e.reason}. Install certifi (pip install certifi).")
            time.sleep(backoff)
            backoff *= 2
        except (OSError, http.client.HTTPException, json.JSONDecodeError):  # dropped connection, timeout, cut-off reply
            time.sleep(backoff)
            backoff *= 2
    return 0, None


def fetch(tweet_id: str) -> tuple[str, int | None, str]:
    """Return (id, likes or None if the tweet is gone, status)."""
    code, data = get_json(ENDPOINT.format(id=tweet_id))
    if data is not None and "favorite_count" in data and data.get("__typename") != "TweetTombstone":
        return tweet_id, int(data["favorite_count"]), "ok"
    if code not in (200, 404):
        return tweet_id, None, "failed" if code == 0 else f"http {code}"
    # A tombstone or 404 here can also mean a live sensitive tweet; ask FxTwitter.
    code, data = get_json(FALLBACK.format(id=tweet_id))
    tweet = (data or {}).get("tweet") or {}
    if isinstance(tweet.get("likes"), int):
        return tweet_id, tweet["likes"], "ok"
    if code in (401, 404):  # deleted, suspended or protected
        return tweet_id, None, "gone"
    return tweet_id, None, "failed"


def posted_at(tweet_id: str) -> float:
    """Seconds since the Unix epoch when the tweet was posted, read from its ID."""
    return ((int(tweet_id) >> 22) + SNOWFLAKE_EPOCH_MS) / 1000


def needs_fetch(tweet_id: str, entry: dict | None, cutoff: float | None = None, added: float = 0) -> bool:
    """added: seconds since the Unix epoch when the tweet's newest work was added to the folder.
    cutoff: refetch any entry fetched before it (seconds since the Unix epoch); None refetches no settled or gone tweet."""
    if entry is None or (cutoff is not None and entry["at"] < cutoff):
        return True
    if entry.get("status") == "gone":
        return False
    if entry.get("status") != "ok":
        return True
    # Taken while the count was still climbing: within a week of the posting or of the saving.
    return entry["at"] - max(posted_at(tweet_id), added) < SETTLE_DAYS * 86400


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-age-days", type=float, help="also refetch settled and gone tweets fetched this many days ago or more")
    args = ap.parse_args()

    items = [it for m in MANIFESTS if m.exists() for it in json.loads(m.read_text())["items"]]
    cache: dict[str, dict] = read_cache(LIKES)
    cutoff = None if args.max_age_days is None else time.time() - args.max_age_days * 86400
    added: dict[str, float] = {}
    for it in items:
        if it["t"]:
            added[it["t"]] = max(added.get(it["t"], 0), it["d"] / 1000)
    ids = sorted(added)
    todo = [i for i in ids if needs_fetch(i, cache.get(i), cutoff, added[i])]
    print(f"{len(ids)} tweets, {len(ids) - len(todo)} cached, {len(todo)} to fetch.", flush=True)

    counts: dict[str, int] = {}

    def record(tweet_id: str, likes: int | None, status: str) -> None:
        # Keep the last known count if a tweet has since disappeared.
        prev = cache.get(tweet_id, {}).get("likes")
        cache[tweet_id] = {"likes": likes if likes is not None else prev, "status": status, "at": int(time.time())}
        counts[status] = counts.get(status, 0) + 1

    # FxTwitter answers "not found" for live tweets now and then, so a tweet not gone last time (or never
    # fetched) is only recorded as gone once it is still gone in every round of asking again.
    suspects: list[str] = []
    done = 0
    with ThreadPoolExecutor(WORKERS) as pool:
        for tweet_id, likes, status in pool.map(fetch, todo):
            known = cache.get(tweet_id, {})
            if status == "gone" and known.get("status") != "gone":
                suspects.append(tweet_id)
            else:
                record(tweet_id, likes, status)
            done += 1
            if done % 250 == 0:
                write_cache(LIKES, cache, separators=(",", ":"), sort_keys=True)
                print(f"  {done}/{len(todo)} {counts}", flush=True)
    for round_ in range(CONFIRM_ROUNDS):
        if not suspects:
            break
        print(f"Asking again about {len(suspects)} tweets answered gone in {CONFIRM_WAIT} s...", flush=True)
        time.sleep(CONFIRM_WAIT)
        answers = [fetch(tweet_id) for tweet_id in suspects]
        suspects = [a[0] for a in answers if a[2] == "gone"]
        for answer in answers:
            if answer[2] != "gone" or round_ == CONFIRM_ROUNDS - 1:
                record(*answer)
    write_cache(LIKES, cache, separators=(",", ":"), sort_keys=True)
    print(f"Done: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
