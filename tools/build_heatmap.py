#!/usr/bin/env python3
"""Build docs/data/heatmap.json, the totals visitors see on the Heatmap page.

Where each artist is based (tools/fetch_locations.py) stays private; this file holds only finished counts, made from the
public manifest, so hidden artists and works never count. The admin view reads the private places instead.

- A country needs more than MIN_ARTISTS artists to be named. The others count in their region, and a region with as few
  in "Other"; the films leave all of them out.
- "map" is the world map's totals. It is made again once it is a week old.
- "films" is the works each country had by the hour. Beside the posting times on the site, an hour with few works would
  tell whose country went up, so works wait until enough artists have posted (see film_steps). The films cover 2026 only
  and are made once: a remake that adds a few works would tell where those belong.

Usage:
    python3 tools/build_heatmap.py            # what is due
    python3 tools/build_heatmap.py --now      # the map's totals, whatever their age
    python3 tools/build_heatmap.py --films    # the films too
"""

from __future__ import annotations

import argparse
import collections
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_locations import SITE_FILE as PLACES, WORLD, Countries  # noqa: E402
from manifest import read_items  # noqa: E402
from site_paths import PUBLIC_SITE, manifest_path  # noqa: E402

OUT = PUBLIC_SITE / "data" / "heatmap.json"
MIN_ARTISTS = 10
MAX_AGE = 7 * 86400 - 6 * 3600  # a week, give or take the hour of the sync
COMIC_DUBBERS = {"player1_please", "raymnd_x"}  # as in docs/js/state.js
HOUR_MS = 3_600_000
FILM_FROM = 1789948800000  # 2026-09-21 UTC, and the hours until 2027: FILM_FROM and FILMS_LAST in docs/js/heatmap.js
FILM_HOURS = 2448
STEP_ARTISTS = 150  # who must have posted before the films count their works


def places_of(items: list[dict], locations: dict[str, str], countries: Countries) -> dict[str, str]:
    """Lowercased handle -> country, or region where X gives only that."""
    handles = {it["a"].lower() for it in items} - COMIC_DUBBERS
    return {h: countries.names.get(locations[h].casefold(), locations[h]) for h in handles if locations.get(h)}


def named_countries(places: dict[str, str], countries: Countries) -> set[str]:
    artists = collections.Counter(places.values())
    return {p for p, n in artists.items() if p in countries.regions and n > MIN_ARTISTS}


def map_totals(items: list[dict], places: dict[str, str], countries: Countries) -> list[dict]:
    """[{"n": place, "a": artists, "w": works}], the most artists first."""
    named = named_countries(places, countries)

    shown = {h: p if p in named else (countries.regions.get(p) or [p])[-1] for h, p in places.items()}
    artists = collections.Counter(shown.values())
    shown = {h: p if artists[p] > MIN_ARTISTS else "Other" for h, p in shown.items()}
    artists = collections.Counter(shown.values())
    works = collections.Counter(shown[h] for it in items if (h := it["a"].lower()) in shown)
    return [{"n": p, "a": n, "w": works[p]} for p, n in sorted(artists.items(), key=lambda e: (-e[1], e[0])) if n > MIN_ARTISTS]


def film_steps(items: list[dict], places: dict[str, str], named: set[str]) -> dict[str, list[int]]:
    """Country -> [hour, works added, hour, works added, ...].

    Works are held back until STEP_ARTISTS artists have posted since the last step, and then all count at that hour.
    The page spreads them over the hours in between. The works from before the films count at hour 0, so the films open
    with them, and their artists count toward the next step: it ends where it did before hour 0 was split from it, as
    other hours would tell more beside the films first made.
    """
    by_hour = collections.defaultdict(list)
    for it in items:
        hour = max(0, ((it.get("p") or it["d"]) - FILM_FROM) // HOUR_MS)
        if hour <= FILM_HOURS and it["a"].lower() in places:
            by_hour[int(hour)].append(it["a"].lower())
    steps: list[tuple[int, list[str]]] = [(0, by_hour.pop(0, []))]
    waiting: list[str] = []
    posted = set(steps[0][1])
    for hour in sorted(by_hour):
        waiting += by_hour[hour]
        posted.update(by_hour[hour])
        if len(posted) >= STEP_ARTISTS:
            steps.append((hour, waiting))
            waiting, posted = [], set()
    if waiting:
        steps[-1] = (max(by_hour), steps[-1][1] + waiting)
    out: dict[str, list[int]] = {c: [] for c in sorted(named)}
    for hour, handles in steps:
        for place, n in collections.Counter(places[h] for h in handles).items():
            if place in named:
                out[place] += [hour, n]
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--now", action="store_true")
    ap.add_argument("--films", action="store_true")
    args = ap.parse_args()
    if not PLACES.exists():
        print("No artist places on this machine: the Heatmap's totals stay as they are.")
        return 0
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    if old and not args.now and not args.films and time.time() - old["at"] < MAX_AGE:
        print("The Heatmap's totals are less than a week old.")
        return 0
    items = read_items(manifest_path())
    countries = Countries(json.loads(WORLD.read_text(encoding="utf-8")))
    places = places_of(items, json.loads(PLACES.read_text(encoding="utf-8")), countries)
    films = old.get("films")
    if args.films or not films:
        films = film_steps(items, places, named_countries(places, countries))
    data = {"at": int(time.time()), "map": map_totals(items, places, countries), "films": films}
    tmp = OUT.with_name(OUT.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    os.replace(tmp, OUT)
    print(f"Heatmap totals of {len(data['map'])} places, {len(films)} countries in the films.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
