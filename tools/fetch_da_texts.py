#!/usr/bin/env python3
"""Fetch the description and posting date of each DeviantArt work on the Timeline into data/early_years.json.

Reads each artist's gallery from DeviantArt's RSS feed and keeps the description as plain text,
formatted like a tweet's text: line breaks kept, links written out in full, markup dropped,
as 'text', and the posting day as 'date' (YYYY-MM-DD).
Works that already have a date are skipped unless --force is given.

    python3 tools/fetch_da_texts.py [--force]
"""
from __future__ import annotations

import argparse
import html
import json
import re
import subprocess
import time
import urllib.parse
from email.utils import parsedate_to_datetime
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
MAPPING = REPO / "data" / "early_years.json"
FEED = "https://backend.deviantart.com/rss.xml?type=deviation&q=by%3A{user}&offset={offset}"
WAITS = (0, 60, 120, 300, 600)  # DeviantArt answers bursts with 403s for a few minutes


def fetch(url: str) -> str:
    for wait in WAITS:
        time.sleep(wait)
        r = subprocess.run(["curl", "-s", "-f", "-A", "Mozilla/5.0", url], capture_output=True)
        if r.returncode == 0:
            return r.stdout.decode("utf-8", "replace")
    raise SystemExit(f"DeviantArt kept refusing {url}; try again later")


def deviation_id(url: str) -> str:
    return re.search(r"-(\d+)/?$", url).group(1)


def plain_text(desc_html: str) -> str:
    s = re.sub(r"<br\s*/?>", "\n", desc_html, flags=re.I)

    def link(m: re.Match) -> str:
        href = html.unescape(m.group(1))
        out = re.match(r"https?://www\.deviantart\.com/users/outgoing\?(.+)", href)
        return urllib.parse.unquote(out.group(1)) if out else href

    s = re.sub(r'<a\s[^>]*href="([^"]+)"[^>]*>.*?</a>', link, s, flags=re.S | re.I)
    s = html.unescape(re.sub(r"<[^>]+>", "", s))
    lines = [" ".join(line.split()) for line in s.split("\n")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def gallery(user: str) -> dict[str, tuple[str, str]]:
    """Deviation ID -> (description text, posting day) for every work in a user's gallery."""
    texts, offset = {}, 0
    while True:
        items = re.findall(r"<item>(.*?)</item>", fetch(FEED.format(user=urllib.parse.quote(user), offset=offset)), re.S)
        if not items:
            return texts
        for it in items:
            link = re.search(r"<link>(.*?)</link>", it).group(1)
            desc = re.search(r"<media:description[^>]*>(.*?)</media:description>", it, re.S)
            day = parsedate_to_datetime(re.search(r"<pubDate>(.*?)</pubDate>", it).group(1)).date().isoformat()
            texts[deviation_id(link)] = (plain_text(html.unescape(desc.group(1))) if desc else "", day)
        offset += len(items)
        time.sleep(3)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--force", action="store_true", help="refetch works that already have a text and date")
    args = ap.parse_args()
    raw = MAPPING.read_text()
    data = json.loads(raw)
    todo: dict[str, list[str]] = {}
    for name, meta in data["works"].items():
        m = re.match(r"https://www\.deviantart\.com/([^/]+)/art/", meta.get("source", ""))
        if m and (args.force or "date" not in meta):
            todo.setdefault(m.group(1).lower(), []).append(name)
    filled = 0
    for user, names in todo.items():
        texts = gallery(user)
        for name in names:
            found = texts.get(deviation_id(data["works"][name]["source"]))
            if found is None:
                print(f"not in {user}'s gallery: {name}")
                continue
            text, day = found
            data["works"][name].update(date=day, text=text)  # an empty text marks a work without a description
            filled += 1
    MAPPING.write_text(json.dumps(data, indent=1, ensure_ascii=False) + ("\n" if raw.endswith("\n") else ""))
    print(f"Filled {filled} DeviantArt works from {len(todo)} galleries.")


if __name__ == "__main__":
    main()
