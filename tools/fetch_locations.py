#!/usr/bin/env python3
"""Fetch where X says each artist's account is based, for the Heatmap page.

X shows it on every profile's "About this account" page: a country, or only a region such as "East Asia" when the
artist chose that. The public FxTwitter API passes it on without a login.
Where X gives only a region, the country the artist names on their profile counts instead, if it lies in that region.
Places set by hand in data/private/locations_set.json (lowercased handle -> place) win over both.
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
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from confirm_gone import ask_again  # noqa: E402
from fetch_followers import HANDLE_RE  # noqa: E402
from fetch_tweets import WORKERS, get_json  # noqa: E402
from manifest import read_items  # noqa: E402
from site_paths import FULL_SITE, PRIVATE, PUBLIC_SITE, full_manifest  # noqa: E402

CACHE = PRIVATE / "locations.json"
SITE_FILE = FULL_SITE / "data" / "locations.json"
SET_BY_HAND = PRIVATE / "locations_set.json"
WORLD = PUBLIC_SITE / "data" / "world.json"  # the countries, their other names and regions (tools/build_world.py)
ENDPOINT = "https://api.fxtwitter.com/2/profile/{handle}/about"
PROFILE = "https://api.fxtwitter.com/2/profile/{handle}"
SAVE_EVERY = 250
# Names artists write on their profiles beside those in world.json: country -> names. One that is also the start of a
# language's name (日本語) doesn't count there.
WRITTEN = {
    "Argentina": ["アルゼンチン"], "Brazil": ["Brasil"], "Canada": ["カナダ"], "China": ["中国", "中國", "中华人民共和国", "PRC"],
    "France": ["フランス"], "Germany": ["Deutschland", "ドイツ"], "Hong Kong": ["香港"], "Indonesia": ["インドネシア"],
    "Italy": ["Italia"], "Japan": ["日本", "Nippon"], "Malaysia": ["マレーシア"], "Mexico": ["México"],
    "Peru": ["Perú"], "Philippines": ["Pilipinas", "The Philippines"], "Poland": ["Polska"], "Russia": ["Россия"],
    "South Korea": ["한국", "대한민국", "韓国"], "Spain": ["España"], "Switzerland": ["Suisse", "Schweiz"],
    "Taiwan": ["台灣", "台湾", "臺灣"], "Thailand": ["ประเทศไทย", "ไทย", "タイ王国"], "Turkey": ["Türkiye"],
    "Ukraine": ["Україна"], "United Kingdom": ["UK", "U.K.", "England", "Scotland", "Wales"],
    "United States": ["USA", "U.S.A.", "U.S.", "America"], "Vietnam": ["Việt Nam", "ベトナム"],
}


class Countries:
    """The map's countries, and which of them a profile names."""

    def __init__(self, world: dict):
        self.regions = {c["n"]: c["r"] for c in world["countries"]}
        self.codes = {c["f"]: c["n"] for c in world["countries"] if "f" in c}
        self.names = {name.casefold(): c["n"] for c in world["countries"]
                      for name in (c["n"], *c.get("x", []), *WRITTEN.get(c["n"], []))}
        # Longest first, so "Papua New Guinea" isn't Guinea.
        self.pattern = re.compile("|".join(
            rf"(?<!\w){re.escape(n)}(?!\w)" if n.isascii() or n[0].isalpha() and n[0] < "\u0600" else rf"{re.escape(n)}(?![語语어])"
            for n in sorted(self.names, key=len, reverse=True)))

    def is_region(self, place: str | None) -> bool:
        return bool(place) and place.casefold() not in self.names

    def within(self, region: str, profile: str) -> str | None:
        """The one country of a region that a profile's location names, by name, flag or as nothing but its code."""
        text = profile.strip()
        found = {self.names[m] for m in self.pattern.findall(text.casefold())}
        for a, b in re.findall("([\U0001F1E6-\U0001F1FF])([\U0001F1E6-\U0001F1FF])", text):
            found.add(self.codes.get("".join(chr(ord(c) - 0x1F1E6 + ord("a")) for c in (a, b))))
        if re.fullmatch("[A-Z]{2}", text):
            found.add(self.codes.get(text.lower()))
        found = {c for c in found if c and region in self.regions[c]}
        return found.pop() if len(found) == 1 else None


def fetch(handle: str) -> tuple[str, str | None, str]:
    """Return (lowercased handle, place or None if X gives none, status)."""
    code, data = get_json(ENDPOINT.format(handle=handle))
    if code == 200 and data and data.get("code") == 200:
        return handle.lower(), (data.get("about_account") or {}).get("based_in") or None, "ok"
    return handle.lower(), None, "gone" if code in (401, 403, 404) else "failed"


def fetch_profile(handle: str) -> str | None:
    """The location an artist wrote on their profile, "" for none, or None if the profile didn't come. An account whose
    place X has just given exists, so "not found" is the API's own trouble."""
    code, data = get_json(PROFILE.format(handle=handle))
    user = (data or {}).get("user")
    return (user.get("location") or "") if code == 200 and user else None


def dump(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    os.replace(tmp, path)


def save(cache: dict[str, dict], countries: Countries) -> None:
    dump(CACHE, cache)
    places = {key: entry["place"] for key, entry in cache.items() if entry["place"]}
    for key, place in places.items():
        if countries.is_region(place):
            places[key] = countries.within(place, cache[key].get("profile") or "") or place
    if SET_BY_HAND.exists():
        places |= json.loads(SET_BY_HAND.read_text(encoding="utf-8"))
    dump(SITE_FILE, places)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-age-days", type=float, default=90)
    args = ap.parse_args()

    cache: dict[str, dict] = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    countries = Countries(json.loads(WORLD.read_text(encoding="utf-8")))
    cutoff = time.time() - args.max_age_days * 86400
    handles = {it["a"].lower(): it["a"] for it in read_items(full_manifest())
               if HANDLE_RE.match(it["a"])}
    todo = [h for k, h in sorted(handles.items())
            if k not in cache or cache[k]["at"] < cutoff or cache[k]["status"] == "failed"]
    print(f"{len(handles)} artists, {len(handles) - len(todo)} cached, {len(todo)} to fetch.", flush=True)

    counts: collections.Counter[str] = collections.Counter()

    def record(key: str, place: str | None, status: str) -> None:
        # Keep the last known place when an account has since disappeared or a lookup failed.
        kept = place if status == "ok" else cache.get(key, {}).get("place")
        profile = {k: v for k, v in cache.get(key, {}).items() if k == "profile"}
        cache[key] = {"place": kept, "status": status, "at": int(time.time())} | profile
        counts[status] += 1

    suspects: list[str] = []
    with ThreadPoolExecutor(WORKERS) as pool:
        for done, answer in enumerate(pool.map(fetch, todo), 1):
            if answer[2] == "gone" and cache.get(answer[0], {}).get("status") != "gone":
                suspects.append(answer[0])
            else:
                record(*answer)
            if done % SAVE_EVERY == 0:
                save(cache, countries)
                print(f"  {done}/{len(todo)} {dict(counts)}", flush=True)
    save(cache, countries)
    ask_again(fetch, suspects, record, "accounts")
    save(cache, countries)

    fresh = {h.lower() for h in todo}
    regional = [k for k in sorted(handles) if countries.is_region(cache[k]["place"]) and cache[k]["status"] == "ok"
                and (k in fresh or "profile" not in cache[k])]
    came = 0
    with ThreadPoolExecutor(WORKERS) as pool:
        for key, profile in zip(regional, pool.map(fetch_profile, regional)):
            if profile is not None:
                cache[key]["profile"] = profile
                came += 1
    save(cache, countries)
    print(f"Done: {dict(counts)}; {came} of {len(regional)} profiles of artists with only a region.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
