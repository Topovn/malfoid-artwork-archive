#!/usr/bin/env python3
"""Fetch the like count and post text of every tweet in the gallery, the H folder's included, one request per tweet.

Uses the public FxTwitter API, which needs no login, sees sensitive (age-restricted) tweets, and returns clean text:
entities decoded, t.co links expanded, media links dropped and long posts in full.
When it misses a live tweet, X's public embed endpoint is asked as a backup for the count, for the text (except long
posts, which it cuts short) and for X's reason when a tweet is gone.
Both are undocumented, so requests are paced gently and retried on rate limits.

Like counts are cached in data/likes.json. A count taken during a tweet's first week is still climbing, and so is one
taken during its work's first week in the folder (an old post saved because it is getting attention again), so those
tweets are fetched again, at most every MIN_REFETCH_HOURS, until a count is taken more than a week after both the
posting and the saving. That settled count, like a tweet X gives a reason for being gone, is never fetched again; failed
fetches, a tweet not found without a reason among them, are retried on every run.

Post texts are cached in data/texts.json, with "reply": the handle the tweet replies to, or null for an original post.
A text barely changes after posting, so it is fetched once; only tweets never fetched, whose last fetch failed, or
cached before "reply" was recorded are fetched for their text. Lost tweets get no text, since the site never shows it.
Each tweet fetched for either cache updates both.
Run tools/build_malfoid_gallery.py afterwards to put the counts and texts on the site.

Usage:
    python3 tools/fetch_tweets.py                    # fetch what is new, failed or still climbing
    python3 tools/fetch_tweets.py --max-age-days 30  # also refetch settled and gone counts fetched over 30 days ago
    python3 tools/fetch_tweets.py --max-age-days 0   # refetch every count
    python3 tools/fetch_tweets.py --refetch-texts    # refetch every text
"""

from __future__ import annotations

import argparse
import html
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
from manifest import read_items  # noqa: E402
from site_paths import full_manifest  # noqa: E402
from caches import read_cache, write_cache  # noqa: E402
from confirm_gone import ask_again  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
# Both sites share the caches.
# The full manifests, so hidden artists (see tools/site_paths.py) stay current in the owner's view too.
MANIFESTS = (full_manifest(),)
LIKES = ROOT / "data" / "likes.json"
TEXTS = ROOT / "data" / "texts.json"
ENDPOINT = "https://api.fxtwitter.com/status/{id}"
FALLBACK = "https://cdn.syndication.twimg.com/tweet-result?id={id}&lang=en&token=0"
SETTLE_DAYS = 7  # a count taken before the tweet, or its work in the folder, is this old is still climbing
MIN_REFETCH_HOURS = 6  # a climbing count is fetched again once it is this old
SNOWFLAKE_EPOCH_MS = 1288834974657  # X tweet IDs carry their creation time in milliseconds since this epoch
WORKERS = 8  # FxTwitter takes about 3.5 s to answer, so requests overlap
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


def tombstone_reason(data: dict | None) -> str | None:
    """X's reason a tweet is unavailable, from its embed endpoint's tombstone ("This post was deleted by the post
    author.", "This post is from a suspended account.", "...limits who can view their posts.", ...), or None.
    A live sensitive tweet gets an empty tombstone, so no reason means the tweet may well be live."""
    text = (((data or {}).get("tombstone") or {}).get("text") or {}).get("text")
    return text.removesuffix("Learn more").strip() or None if isinstance(text, str) else None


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


def fetch(tweet_id: str) -> tuple[str, int | None, str, str | None, str | None, str | None]:
    """Return (id, likes or None if unknown, status, X's reason if the tweet is gone,
    text or None if unknown, handle replied to or None)."""
    code, data = get_json(ENDPOINT.format(id=tweet_id))
    tweet = (data or {}).get("tweet") or {}
    if isinstance(tweet.get("likes"), int):
        text = tweet["text"].strip() if isinstance(tweet.get("text"), str) else None
        return tweet_id, tweet["likes"], "ok", None, text, tweet.get("replying_to")
    # FxTwitter misses the odd live tweet, and answers "not found" for sensitive tweets now and then.
    # X's embed endpoint is the backup for those, and names the reason when a tweet is really unavailable.
    fx_code = code
    _, data = get_json(FALLBACK.format(id=tweet_id))
    if data is not None and "favorite_count" in data and data.get("__typename") != "TweetTombstone":
        return tweet_id, int(data["favorite_count"]), "ok", None, embed_text(data), data.get("in_reply_to_screen_name")
    if reason := tombstone_reason(data):  # deleted, suspended, protected or removed
        return tweet_id, None, "gone", reason, None, None
    # Both services sometimes refuse a live tweet, so without X's reason it counts as failed and is asked about again.
    return tweet_id, None, "failed" if fx_code == 0 else f"http {fx_code}", None, None, None


def posted_at(tweet_id: str) -> float:
    """Seconds since the Unix epoch when the tweet was posted, read from its ID."""
    return ((int(tweet_id) >> 22) + SNOWFLAKE_EPOCH_MS) / 1000


def needs_fetch(tweet_id: str, entry: dict | None, cutoff: float | None = None, added: float = 0,
                now: float | None = None) -> bool:
    """Whether a tweet's cached like count is missing, failed or still climbing.
    added: seconds since the Unix epoch when the tweet's newest work was added to the folder.
    cutoff: refetch any entry fetched before it (seconds since the Unix epoch); None refetches no settled tweet,
    nor one gone for a reason X gave."""
    if entry is None or (cutoff is not None and entry["at"] < cutoff):
        return True
    if entry.get("status") == "gone":
        return not entry.get("reason")  # recorded gone without X's reason, so it may be live
    if entry.get("status") != "ok":
        return True
    # Taken while the count was still climbing (within a week of the posting or of the saving), and not just now.
    climbing = entry["at"] - max(posted_at(tweet_id), added) < SETTLE_DAYS * 86400
    return climbing and (time.time() if now is None else now) - entry["at"] >= MIN_REFETCH_HOURS * 3600


def needs_text(entry: dict | None) -> bool:
    """Whether a cached text is missing, failed, or an ok entry from before "reply" was recorded."""
    status = (entry or {}).get("status")
    return status not in ("ok", "gone") or (status == "ok" and "reply" not in entry)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-age-days", type=float, help="also refetch settled and gone counts fetched this many days ago or more")
    ap.add_argument("--refetch-texts", action="store_true", help="refetch every text, not only new and failed ones")
    args = ap.parse_args()

    items = [it for m in MANIFESTS if m.exists() for it in read_items(m)]
    likes: dict[str, dict] = read_cache(LIKES)
    texts: dict[str, dict] = read_cache(TEXTS)
    cutoff = None if args.max_age_days is None else time.time() - args.max_age_days * 86400
    added: dict[str, float] = {}
    for it in items:
        if it["t"]:
            added[it["t"]] = max(added.get(it["t"], 0), it["d"] / 1000)
    ids = sorted(added)
    text_ids = {it["t"] for it in items if it["t"] and "l" not in it}  # lost tweets get no text
    like_todo = {i for i in ids if needs_fetch(i, likes.get(i), cutoff, added[i])}
    text_todo = {i for i in text_ids if args.refetch_texts or needs_text(texts.get(i))}
    todo = sorted(like_todo | text_todo)
    print(f"{len(ids)} tweets, {len(ids) - len(todo)} cached, {len(todo)} to fetch "
          f"({len(like_todo)} for likes, {len(text_todo)} for texts).", flush=True)

    counts: dict[str, int] = {}

    def record(tweet_id: str, count: int | None, status: str, reason: str | None, text: str | None,
               reply: str | None) -> None:
        # Keep the last known count and text if a tweet has since disappeared.
        now = int(time.time())
        likes[tweet_id] = {"likes": count if count is not None else likes.get(tweet_id, {}).get("likes"),
                           "status": status, "at": now}
        if reason:  # X's words, e.g. "This post was deleted by the post author."
            likes[tweet_id]["reason"] = reason
        counts[status] = counts.get(status, 0) + 1
        if tweet_id not in text_ids:
            return
        prev = texts.get(tweet_id, {})
        # A count from X's embed endpoint can come without a trustworthy text (a long post it cuts short).
        text_status = "failed" if status == "ok" and text is None else status
        if text_status not in ("ok", "gone") and prev.get("status") == "ok":
            return  # a failed answer never overwrites a text already fetched
        entry = {"text": text if text is not None else prev.get("text"), "status": text_status, "at": now}
        if text_status == "ok":
            entry["reply"] = reply
        elif "reply" in prev:
            entry["reply"] = prev["reply"]
        texts[tweet_id] = entry

    def save() -> None:
        write_cache(LIKES, likes, separators=(",", ":"), sort_keys=True)
        write_cache(TEXTS, texts, separators=(",", ":"), sort_keys=True, ensure_ascii=False)

    # A tweet not gone last time (or never fetched) is only recorded as gone once it is still gone in every
    # round of asking again, since a gone tweet is never fetched again.
    suspects: list[str] = []
    done = 0
    with ThreadPoolExecutor(WORKERS) as pool:
        for answer in pool.map(fetch, todo):
            tweet_id, status = answer[0], answer[2]
            if status == "gone" and likes.get(tweet_id, {}).get("status") != "gone":
                suspects.append(tweet_id)
            else:
                record(*answer)
            done += 1
            if done % 250 == 0:
                save()
                print(f"  {done}/{len(todo)} {counts}", flush=True)
    ask_again(fetch, suspects, record, "tweets")
    save()
    print(f"Done: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
