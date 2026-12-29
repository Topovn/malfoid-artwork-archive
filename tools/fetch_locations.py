#!/usr/bin/env python3
"""Fetch where X says each artist's account is based, for the Heatmap page.

X shows it on every profile's "About this account" page: a country, or only a region such as "East Asia" when the
artist chose that. The public FxTwitter API passes it on without a login.
It describes the account, so all of an artist's works count under one place.

Answers are cached in data/private/locations.json, keyed by lowercased handle, and artists fetched recently are
skipped, so reruns are cheap and an interrupted run picks up where it stopped. Failed lookups are always retried.
The page reads data/locations.json of the full copy of the site (handle -> place, see tools/site_paths.py), which only
tools/serve.py serves, so the locations are never published.

Usage:
    python3 tools/fetch_locations.py                    # fetch artists never fetched or older than 90 days
    python3 tools/fetch_locations.py --max-age-days 0   # refetch everything
"""

from __future__ import annotations

import argparse
import collections
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from confirm_gone import ask_again  # noqa: E402
from fetch_followers import HANDLE_RE  # noqa: E402
from fetch_tweets import WORKERS, get_json  # noqa: E402
from site_paths import FULL_SITE, PRIVATE, full_manifest  # noqa: E402

CACHE = PRIVATE / "locations.json"
SITE_FILE = FULL_SITE / "data" / "locations.json"
ENDPOINT = "https://api.fxtwitter.com/2/profile/{handle}/about"
SAVE_EVERY = 250


def fetch(handle: str) -> tuple[str, str | None, str]:
    """Return (lowercased handle, place or None if X gives none, status)."""
    code, data = get_json(ENDPOINT.format(handle=handle))
    if code == 200 and data and data.get("code") == 200:
        return handle.lower(), (data.get("about_account") or {}).get("based_in") or None, "ok"
    return handle.lower(), None, "gone" if code in (401, 403, 404) else "failed"


def dump(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    os.replace(tmp, path)


def save(cache: dict[str, dict]) -> None:
    dump(CACHE, cache)
    dump(SITE_FILE, {key: entry["place"] for key, entry in cache.items() if entry["place"]})


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-age-days", type=float, default=90)
    args = ap.parse_args()

    cache: dict[str, dict] = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    cutoff = time.time() - args.max_age_days * 86400
    handles = {it["a"].lower(): it["a"] for it in json.loads(full_manifest().read_text())["items"]
               if HANDLE_RE.match(it["a"])}
    todo = [h for k, h in sorted(handles.items())
            if k not in cache or cache[k]["at"] < cutoff or cache[k]["status"] == "failed"]
    print(f"{len(handles)} artists, {len(handles) - len(todo)} cached, {len(todo)} to fetch.", flush=True)

    counts: collections.Counter[str] = collections.Counter()

    def record(key: str, place: str | None, status: str) -> None:
        # Keep the last known place when an account has since disappeared or a lookup failed.
        kept = place if status == "ok" else cache.get(key, {}).get("place")
        cache[key] = {"place": kept, "status": status, "at": int(time.time())}
        counts[status] += 1

    suspects: list[str] = []
    with ThreadPoolExecutor(WORKERS) as pool:
        for done, answer in enumerate(pool.map(fetch, todo), 1):
            if answer[2] == "gone" and cache.get(answer[0], {}).get("status") != "gone":
                suspects.append(answer[0])
            else:
                record(*answer)
            if done % SAVE_EVERY == 0:
                save(cache)
                print(f"  {done}/{len(todo)} {dict(counts)}", flush=True)
    save(cache)
    ask_again(fetch, suspects, record, "accounts")
    save(cache)
    print(f"Done: {dict(counts)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
