#!/usr/bin/env python3
"""Group the comics an artist posted over several tweets, one page after another, so the site shows each as one post.

Decisions are kept in data/comic_threads.json, as lists of tweet IDs in posting order, which is the reading order:
  - threads: shown as one post;
  - apart: separate works that only look like a thread, or like a thread's next page, never listed again.

Each work of a thread carries "th", the ID of the thread's first tweet, in the manifests. Its own tweet ID, likes and
text stay its own.

Usage:
    python3 tools/comic_threads.py                     # list new finds
    python3 tools/comic_threads.py --group ID [ID...]  # group the finds with these IDs
    python3 tools/comic_threads.py --apart ID [ID...]  # keep the finds with these IDs apart
A find is either a new thread (tweets numbered 1/3, 2/3, 3/3 and so on), named by its first tweet, or one tweet that may
go on with a grouped thread: it has the next page number or the same title, or the thread still lacks its last page.
A find of the wrong length is grouped by writing its tweets into data/comic_threads.json; --apply then marks the manifests.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from caches import read_cache, write_cache  # noqa: E402
from manifest import pack, posted_ms, read_items, unpack  # noqa: E402
from site_paths import DATA, PUBLIC_SITE, manifest_path  # noqa: E402

DECISIONS = DATA / "comic_threads.json"
GROUPS = ("threads", "apart")
FOUND_SHEET = DATA / "private" / "comic_threads_found.png"
# "2/5", "Page 3/17", "4-7/7", "1,2,3/8" or "4/?": the pages a tweet holds, out of how many.
NUMBERED = re.compile(r"(?<![\d/])(\d{1,2})(?:\s*[-,~&]\s*(\d{1,2}))*\s*/\s*(\d{1,2}(?![\d/])|\?)")
# What a title is not: links, hashtags and mentions.
EXTRAS = re.compile(r"https?://\S+|[#@]\w+")
LONGEST_GAP_MS = 30 * 86400 * 1000  # between two tweets of one comic
COVER_GAP_MS = 3600 * 1000  # between a cover and the "1/17" that answers it


def read_decisions() -> dict[str, list[list[str]]]:
    saved = read_cache(DECISIONS)
    return {g: saved.get(g, []) for g in GROUPS}


def mark(items: list[dict], threads: list[list[str]]) -> int:
    """Mark the works of each thread. Returns how many threads have works from two tweets or more here."""
    lead = {tweet: ids[0] for ids in threads for tweet in ids}
    seen: dict[str, set[str]] = {}
    for it in items:
        it.pop("th", None)
        if it["t"] in lead:
            it["th"] = lead[it["t"]]
            seen.setdefault(it["th"], set()).add(it["t"])
    return sum(len(tweets) > 1 for tweets in seen.values())


def numbering(text: str) -> tuple[int, int, int] | None:
    """(first page, last page, pages in all or 0 for "?") a tweet's text gives, or None."""
    for m in NUMBERED.finditer(unicodedata.normalize("NFKC", text)):
        first, last, total = int(m[1]), int(m[2] or m[1]), int(m[3].replace("?", "0"))
        if 1 <= first <= last and (total == 0 or total >= max(last, 2)):
            return first, last, total
    return None


def title(text: str) -> str:
    """A tweet's title, to compare: its words before any page number, or its first line without a number at the end."""
    text = unicodedata.normalize("NFKC", text)
    m = NUMBERED.search(text)
    text = EXTRAS.sub(" ", text[:m.start()] if m else text).strip()
    words = re.findall(r"[^\W_]+", (text if m else text.partition("\n")[0]).lower())
    while words and (words[-1].isdigit() or words[-1] in ("page", "pages", "pg", "part")):
        words.pop()
    return " ".join(words)


def undecided(items: list[dict], decisions: dict) -> dict[str, list[str]]:
    """Each artist's tweets in no group yet, in posting order."""
    decided = {t for g in GROUPS for ids in decisions[g] for t in ids}
    artists: dict[str, set[str]] = {}
    for it in items:
        if it["t"] and it["t"] not in decided:
            artists.setdefault(it["a"].lower(), set()).add(it["t"])
    return {artist: sorted(tweets, key=int) for artist, tweets in artists.items()}


def find(items: list[dict], texts: dict, decisions: dict) -> list[list[str]]:
    """Likely new threads the owner has not decided on yet."""
    found = []
    for tweets in undecided(items, decisions).values():
        open_runs: dict[int, tuple[list[str], int]] = {}  # pages in all -> (tweets so far, last page)
        before = None
        for tweet in tweets:
            entry = texts.get(tweet, {})
            pages = numbering(entry.get("text") or "")
            if pages:
                first, last, total = pages
                key = total if total in open_runs else 0  # "4/?" may end as "11/11"
                run, reached = open_runs.get(key, ([], 0))
                if run and first == reached + 1 and posted_ms(tweet) - posted_ms(run[-1]) <= LONGEST_GAP_MS:
                    run.append(tweet)
                    open_runs[key] = (run, last)
                elif first == 1:
                    run = [tweet]
                    if entry.get("reply") and before and posted_ms(tweet) - posted_ms(before) <= COVER_GAP_MS:
                        run.insert(0, before)
                    open_runs[total] = (run, last)
                    found.append(run)
            before = tweet
    return [run for run in found if len(run) > 1]


def find_next(items: list[dict], texts: dict, decisions: dict, skip: set[str] = frozenset()) -> dict[str, tuple[list[str], str]]:
    """Undecided tweets that may go on with a grouped thread: tweet -> (the thread, why). "skip" holds those in new finds."""
    def text(tweet: str) -> str:
        return texts.get(tweet, {}).get("text") or ""

    artist_of = {it["t"]: it["a"].lower() for it in items if it["t"]}
    threads: dict[str, list[dict]] = {}
    for ids in decisions["threads"]:
        artist = next((artist_of[t] for t in ids if t in artist_of), None)
        if not artist:
            continue
        pages = [p for p in map(numbering, map(text, ids)) if p]
        # A last tweet without a number, after numbered ones, is the page after theirs.
        last = pages[-1][1] + (numbering(text(ids[-1])) is None) if pages else 0
        threads.setdefault(artist, []).append({"ids": ids, "end": ids[-1], "last": last, "total": pages[-1][2] if pages else 0,
                                               "titles": {title(text(t)) for t in ids} - {""}})
    found = {}
    for artist, tweets in undecided(items, decisions).items():
        for tweet in tweets:
            if tweet in skip:
                continue
            pages, name = numbering(text(tweet)), title(text(tweet))
            best = None
            for thread in reversed(threads.get(artist, [])):
                if int(tweet) < int(thread["end"]):
                    continue
                near = posted_ms(tweet) - posted_ms(thread["end"]) <= LONGEST_GAP_MS
                titled = name in thread["titles"]
                open_end = thread["last"] < thread["total"]
                numbered = bool(pages and thread["last"] and pages[0] == thread["last"] + 1
                                and (pages[2] == thread["total"] or not pages[2] or not thread["total"]))
                if titled:
                    rank, why = 3 + numbered, "same title"
                elif numbered and (near or (open_end and pages[2] == thread["total"])):  # a missing page may take months
                    rank, why = 2, "next page number"
                elif open_end and near and not pages:
                    rank, why = 1, f"thread stops at {thread['last']}/{thread['total']}"
                else:
                    continue
                if not best or rank > best[0]:
                    best = rank, why, thread
            if best:
                rank, why, thread = best
                found[tweet] = thread["ids"], why
                if rank > 1:  # a guess doesn't move the thread on
                    thread["end"] = tweet
                    if pages:
                        thread["last"], thread["total"] = pages[1], pages[2] or thread["total"]
    return found


def write_sheet(rows: list[tuple[str, list[str], list[str]]], items: list[dict]) -> None:
    """One row per find for the owner to look at: its label, and its images after the last ones of the thread it may go on with."""
    if not rows:
        FOUND_SHEET.unlink(missing_ok=True)
        return
    files: dict[str, list[str]] = {}
    for it in sorted(items, key=lambda it: it["i"] or 0):
        files.setdefault(it["t"], []).append(it["f"])

    def strip(names: list[str]) -> list[Image.Image]:
        out = []
        for name in names:
            with Image.open(PUBLIC_SITE / "thumbs" / f"{name}.webp") as im:
                out.append(im.convert("RGB").resize((max(1, round(im.width * 260 / im.height)), 260)))
        return out

    drawn = []
    for label, before, tweets in rows:
        old = strip([f for t in before for f in files.get(t, [])][-3:])
        drawn.append((label, old, strip([f for t in tweets for f in files.get(t, [])])))
    width = max(sum(im.width + 6 for im in old + new) + (40 if old else 0) for _, old, new in drawn)
    sheet = Image.new("RGB", (max(width, 500), 290 * len(drawn)), "#222")
    draw = ImageDraw.Draw(sheet)
    for n, (label, old, new) in enumerate(drawn):
        draw.text((4, 290 * n + 5), label, fill="white", font_size=14)
        x = 0
        for im in old:
            sheet.paste(im, (x, 290 * n + 26))
            x += im.width + 6
        if old:
            draw.text((x + 8, 290 * n + 140), "+", fill="white", font_size=28)
            x += 40
        for im in new:
            sheet.paste(im, (x, 290 * n + 26))
            x += im.width + 6
    sheet.save(FOUND_SHEET)


def update_manifests(threads: list[list[str]]) -> int:
    """Apply the decisions to the manifests already built."""
    count = 0
    for path in dict.fromkeys((manifest_path(), manifest_path(full=True))):
        if path.exists():
            manifest = json.loads(path.read_text(encoding="utf-8"))
            items = unpack(manifest["items"])
            count = mark(items, threads)
            manifest["items"] = pack(items)
            path.write_text(json.dumps(manifest, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    return count


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--group", nargs="+", metavar="ID", default=[], help="group the finds with these IDs")
    ap.add_argument("--apart", nargs="+", metavar="ID", default=[], help="keep the finds with these IDs apart")
    ap.add_argument("--apply", action="store_true", help="mark the manifests from data/comic_threads.json")
    args = ap.parse_args()

    decisions = read_decisions()
    items = read_items(manifest_path())
    texts = read_cache(DATA / "texts.json")
    found = {ids[0]: ids for ids in find(items, texts, decisions)}
    following = find_next(items, texts, decisions, {t for ids in found.values() for t in ids})
    unknown = [t for t in args.group + args.apart if t not in found and t not in following]
    if unknown:
        raise SystemExit(f"Not among the new finds: {', '.join(unknown)}")
    for tweet in dict.fromkeys(args.group):
        if tweet in found:
            decisions["threads"].append(found[tweet])
        else:
            thread = following[tweet][0]  # the list in decisions itself
            thread.append(tweet)
            thread.sort(key=int)
    decisions["apart"] += [found.get(t, [t]) for t in dict.fromkeys(args.apart) if t not in args.group]
    if args.group or args.apart:
        write_cache(DECISIONS, decisions, indent=1)
    if args.group or args.apart or args.apply:
        print(f"Comic threads: {update_manifests(decisions['threads'])}.")
        found = {ids[0]: ids for ids in find(items, texts, decisions)}
        following = find_next(items, texts, decisions, {t for ids in found.values() for t in ids})

    handles = {it["t"]: it["a"] for it in items}
    rows = [(f"{t}  @{handles[t]}  new thread, {len(ids)} tweets", [], ids) for t, ids in found.items()]
    rows += [(f"{t}  @{handles[t]}  {why}", ids, [t]) for t, (ids, why) in following.items()]
    write_sheet(rows, items)
    print(f"{len(rows)} possible comic threads or next pages to decide on" + (f", shown in {FOUND_SHEET}:" if rows else "."))
    for label, _, _ in rows:
        print(f"  {label}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
