"""The works in a copy's data/manifest.json, stored without what can be worked out.

Every page waits for the manifest, so it leaves out whatever a work's file name says (handle, tweet ID, image number,
extension), "k" when it is "art", and the posting time a tweet's own ID holds. "u" keeps only the release when the
original has the work's own name there, and "d" is in seconds. fullWork in docs/js/state.js has the same rules.

    items = read_items(path)             # whole works, as the build made them ("d" in ms, to the second)
    manifest["items"] = pack(items)      # what goes in the file

An unpacked manifest from before this format reads the same way.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

TWITTER_EPOCH_MS = 1288834974657
# handle-tweetId-NN.ext; works named otherwise keep every field.
NAME_RE = re.compile(r"^(?P<a>.+)-(?P<t>[0-9]{15,20})-(?P<i>[0-9]{1,3})\.[^.]+$")
MS_FROM = 10**11  # a "d" from here on is in milliseconds


def posted_ms(tweet_id: str) -> int:
    """When a tweet was posted, from its ID; 0 without one."""
    return (int(tweet_id) >> 22) + TWITTER_EPOCH_MS if tweet_id else 0


def _from_name(name: str) -> dict:
    known = {"x": name.rsplit(".", 1)[-1].lower(), "k": "art"}
    if m := NAME_RE.match(name):
        known.update(a=m["a"], t=m["t"], i=int(m["i"]))
    return known


def _is_tweet_id(tweet: object) -> bool:
    return tweet == "" or (isinstance(tweet, str) and tweet.isascii() and tweet.isdigit())


def pack_work(it: dict) -> dict:
    known = _from_name(it["f"])
    out = {k: v for k, v in it.items() if k not in known or known[k] != v}
    if _is_tweet_id(it.get("t")) and it.get("p") == posted_ms(it["t"]):
        out.pop("p", None)
    release, _, name = it.get("u", "").partition("/")
    if release and name == it["f"]:
        out["u"] = release
    if it.get("d", 0) >= MS_FROM:
        out["d"] = it["d"] // 1000
    return out


def unpack_work(it: dict) -> dict:
    if "f" not in it:
        return it
    out = {**_from_name(it["f"]), **it}
    if "p" not in out and _is_tweet_id(out.get("t")):
        out["p"] = posted_ms(out["t"])
    if out.get("u") and "/" not in out["u"]:
        out["u"] = f"{out['u']}/{out['f']}"
    if 0 < out.get("d", 0) < MS_FROM:
        out["d"] *= 1000
    return out


def pack(items: list[dict]) -> list[dict]:
    return [pack_work(it) for it in items]


def unpack(items: list[dict]) -> list[dict]:
    return [unpack_work(it) for it in items]


def read_items(path: Path) -> list[dict]:
    return unpack(json.loads(path.read_text(encoding="utf-8"))["items"])
