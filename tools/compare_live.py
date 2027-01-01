#!/usr/bin/env python3
"""Show what the local build would change on the live site.

Compares the public copy in docs/ (what a push would publish) with the same files on GitHub Pages:
works added and removed, like and follower counts, Danbooru links and ratings, the Comic tag, My Favorite
and post texts. Only the public copy is compared, since hidden and H-folder works never reach the live site.

Usage:
    python3 tools/compare_live.py              # summary with the largest changes
    python3 tools/compare_live.py --top 30     # show more of each list
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from collections import Counter
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from manifest import unpack  # noqa: E402
from site_paths import PUBLIC_SITE  # noqa: E402
from tls import SSL_CONTEXT  # noqa: E402

LIVE = "https://topovn.github.io/malfoid-artwork-archive/"
FILES = ("data/manifest.json", "data/picks.json", "data/texts.json")


def fetch_live(path: str) -> dict:
    # Pages caches files for about 10 minutes; a fresh query string skips that cache.
    with urllib.request.urlopen(f"{LIVE}{path}?t={int(time.time())}", timeout=60, context=SSL_CONTEXT) as r:
        return json.load(r)


def read_local(path: str) -> dict:
    return json.loads((PUBLIC_SITE / path).read_text())


def compare(live: dict, local: dict) -> dict:
    """The differences between two sets of the site's files, keyed like FILES."""
    lm, nm = live["data/manifest.json"], local["data/manifest.json"]
    li = {i["f"]: i for i in unpack(lm["items"])}
    ni = {i["f"]: i for i in unpack(nm["items"])}
    both = li.keys() & ni.keys()

    def changed(key):
        return {f: (li[f].get(key), ni[f].get(key)) for f in sorted(both) if li[f].get(key) != ni[f].get(key)}

    lf, nf = lm.get("followers", {}), nm.get("followers", {})
    lp, np_ = live["data/picks.json"]["picks"], local["data/picks.json"]["picks"]
    lt, nt = live["data/texts.json"], local["data/texts.json"]
    return {
        "generated": (lm.get("generated"), nm.get("generated")),
        "totals": (lm.get("totals", {}), nm.get("totals", {})),
        "added": [ni[f] for f in sorted(ni.keys() - li.keys())],
        "removed": [li[f] for f in sorted(li.keys() - ni.keys())],
        "likes": changed("v"),
        "danbooru": changed("b"),
        "ratings": {f: v for f, v in changed("r").items() if f not in changed("b")},
        "comic": changed("c"),
        "artist": changed("a"),
        "original": {f: v for f, v in changed("u").items() if v[0] and v[1]},
        "followers": {a: (lf.get(a), nf.get(a)) for a in sorted(lf.keys() | nf.keys()) if lf.get(a) != nf.get(a)},
        "picks": ([p for p in np_ if p not in lp], [p for p in lp if p not in np_]),
        "texts": (sorted(nt.keys() - lt.keys()), sorted(lt.keys() - nt.keys()),
                  sorted(t for t in nt.keys() & lt.keys() if nt[t] != lt[t])),
    }


def when(ms) -> str:
    return datetime.fromtimestamp(ms / 1000).strftime("%Y-%m-%d %H:%M") if ms else "?"


def by_artist(items: list[dict]) -> str:
    return ", ".join(f"{a} {n}" if n > 1 else a for a, n in Counter(i["a"] for i in items).most_common())


def report(d: dict, top: int) -> None:
    (lg, ng), (lt, nt) = d["generated"], d["totals"]
    print(f"Live built {when(lg)}, local built {when(ng)}")
    for key, label in (("works", "Works"), ("artists", "Artists"), ("posts", "Posts")):
        a, b = lt.get(key), nt.get(key)
        print(f"{label}: {a} live, {b} local" + (f" ({b - a:+})" if a is not None and b is not None else ""))

    for key, label in (("added", "Added"), ("removed", "Removed")):
        if d[key]:
            print(f"\n{label}: {len(d[key])} works\n  {by_artist(d[key])}")

    likes = d["likes"]
    if likes:
        new = {f: v for f, v in likes.items() if v[0] is None}
        moved = {f: v for f, v in likes.items() if v[0] is not None and v[1] is not None}
        lost = [f for f, v in likes.items() if v[0] is not None and v[1] is None]
        gain = sum(b - a for a, b in moved.values())
        print(f"\nLikes: {len(moved)} works changed ({gain:+,} in total), {len(new)} newly counted, {len(lost)} lost a count")
        for f, (a, b) in sorted(moved.items(), key=lambda kv: -abs(kv[1][1] - kv[1][0]))[:top]:
            print(f"  {b - a:+,}  {a:,} -> {b:,}  {f}")
        for f in lost[:top]:
            print(f"  no count now  {f}")

    fol = d["followers"]
    if fol:
        moved = {a: v for a, v in fol.items() if v[0] is not None and v[1] is not None}
        print(f"\nFollowers: {len(moved)} artists changed, {sum(1 for v in fol.values() if v[0] is None)} newly counted, "
              f"{sum(1 for v in fol.values() if v[1] is None)} gone")
        for a, (x, y) in sorted(moved.items(), key=lambda kv: -abs(kv[1][1] - kv[1][0]))[:top]:
            print(f"  {y - x:+,}  {x:,} -> {y:,}  {a}")

    if d["danbooru"] or d["ratings"]:
        linked = sum(1 for a, b in d["danbooru"].values() if not a and b)
        unlinked = sum(1 for a, b in d["danbooru"].values() if a and not b)
        print(f"\nDanbooru: {linked} newly linked, {unlinked} unlinked, "
              f"{len(d['danbooru']) - linked - unlinked} moved to another post, {len(d['ratings'])} rating changes")
        for f, (a, b) in list(d["ratings"].items())[:top]:
            print(f"  rating {a} -> {b}  {f}")

    if d["comic"]:
        on = [f for f, (a, b) in d["comic"].items() if b]
        off = [f for f, (a, b) in d["comic"].items() if not b]
        print(f"\nComic tag: {len(on)} added, {len(off)} removed")
        for f in (on + off)[:top]:
            print(f"  {'+' if f in on else '-'} {f}")

    if d["artist"]:
        print(f"\nShown under another handle: {len(d['artist'])} works")
        for (a, b), n in Counter(d["artist"].values()).most_common(top):
            print(f"  {a} -> {b} ({n})")

    if d["original"]:
        print(f"\nOriginal moved to another release: {len(d['original'])} works")

    added, removed = d["picks"]
    if added or removed:
        print(f"\nMy Favorite: {len(added)} added, {len(removed)} removed")
        for p in added:
            print(f"  + {p}")
        for p in removed:
            print(f"  - {p}")

    new, gone, edited = d["texts"]
    if new or gone or edited:
        print(f"\nPost texts: {len(new)} new, {len(gone)} removed, {len(edited)} changed")

    published = [i for i in d["added"] if not i.get("u")]
    if published:
        print(f"\nNot on Releases yet (original links won't work until uploaded): {len(published)} works")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--top", type=int, default=10, help="how many of each list to show (default 10)")
    args = ap.parse_args()
    live = {p: fetch_live(p) for p in FILES}
    local = {p: read_local(p) for p in FILES}
    report(compare(live, local), args.top)


if __name__ == "__main__":
    main()
