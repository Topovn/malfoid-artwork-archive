"""Working caches in data/, split so the public repo holds only what the main site uses.

An entry (keyed by filename, tweet ID or lowercased handle) that only the local-only second site uses is saved
under data/private/second/ instead. Reading merges the two, so the tools see one cache.
"""

from __future__ import annotations

import json
import os
import sys
from functools import cache
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from site_paths import HARVEST_ROOT, PRIVATE, SECOND_SRC  # noqa: E402

PRIVATE_CACHES = PRIVATE / "second"
MAIN_FOLDERS = (HARVEST_ROOT / "Malfoid", HARVEST_ROOT / "Malfoid" / "_LostTweets")


@cache
def folder_keys() -> tuple[set[str], set[str]]:
    """(keys of the second site's files, keys of the main site's files)."""
    if not SECOND_SRC or not SECOND_SRC.is_dir():
        return set(), set()
    from build_malfoid_gallery import parse_name  # imported here: the build itself imports this module

    renamed: dict[str, str] = {}
    for path in (PRIVATE_CACHES / "handles.json", PRIVATE.parent / "handles.json"):
        for old, entry in _load(path, {}).items():
            if entry.get("current"):
                renamed[old] = entry["current"].lower()

    def keys(files) -> set[str]:
        out: set[str] = set()
        for p in files:
            if not p.is_file() or p.name.startswith("."):
                continue
            handle, tweet, _ = parse_name(p.stem)
            out |= {p.name, handle.lower(), renamed.get(handle.lower(), handle.lower())}
            if tweet:
                out.add(tweet)
        return out

    main = (p for folder in MAIN_FOLDERS if folder.is_dir() for p in folder.iterdir())
    return keys(SECOND_SRC.rglob("*")), keys(main)


def _load(path: Path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def _dump(path: Path, data, **dump) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, **dump), encoding="utf-8")
    os.replace(tmp, path)


def read_cache(path: Path, default=None, groups: tuple[str, ...] = ()):
    """The cache at path with its private entries merged in. "groups" names the top-level dicts or lists that
    hold the entries, for a cache whose entries are not its top level."""
    public, private = _load(path, None), _load(PRIVATE_CACHES / path.name, None)
    if public is None and private is None:
        return {} if default is None else default
    out = dict(public or {})
    for key, value in (private or {}).items():
        if key not in groups:
            out[key] = value
        elif isinstance(value, list):
            out[key] = sorted({*out.get(key, []), *value})
        else:
            out[key] = {**out.get(key, {}), **value}
    return out


def write_cache(path: Path, data: dict, groups: tuple[str, ...] = (), **dump) -> None:
    """Save the cache, moving the second site's entries to data/private/. "dump" is passed to json.dumps."""
    second, main = folder_keys()
    # What was private stays private, even once its file is gone, until the main site has it too.
    old = _load(PRIVATE_CACHES / path.name, {})
    held = {k for key, value in old.items() for k in (value if key in groups else [key])}
    hide = (second | held) - main

    public: dict = {}
    private: dict = {}
    for key, value in data.items():
        if key in groups and isinstance(value, list):
            public[key] = [v for v in value if v not in hide]
            private[key] = [v for v in value if v in hide]
        elif key in groups:
            public[key] = {k: v for k, v in value.items() if k not in hide}
            private[key] = {k: v for k, v in value.items() if k in hide}
        else:
            (private if key in hide else public)[key] = value
    # Private first: an interrupted run may repeat an entry, but never loses one.
    _dump(PRIVATE_CACHES / path.name, private, **dump)
    _dump(path, public, **dump)
