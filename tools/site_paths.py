"""Where the site's files live, shared by the build and the tools around it.

The site has two copies:
- the public copy in docs/, which GitHub Pages publishes, and
- the full copy in data/private/site/, laid out the same, which is gitignored and served only by tools/serve.py.

The full copy also holds the works of the private H folder, named in data/private/settings.json ("h_src"). They never
reach the public copy and never count in the site's numbers; tools/serve.py shows them when the folder it serves
full-size files from holds them, like any other folder.

The full copy holds everything the public one does plus the works of hidden artists: artists whose X bio forbids
reposting or using their art (see tools/fetch_bios.py). Their works are marked "z" in the full manifest, and their
thumbnails live only in the full copy, so visitors never see them. The site's numbers still count them (the manifests'
"totals"). The public copy keeps the shared files (code, styles, icons, My Pick, early works); the full copy holds just
the manifest, post texts, the early works' list and hidden images, and tools/serve.py fills in the rest from docs/.
Single works can be hidden the same way: those listed in data/private/hidden_works.json, such as works whose image
forbids using or reposting it (see tools/detect_image_notices.py). Hidden early works of the Timeline are listed in
data/private/early_hidden.json (see tools/build_early.py).

The artists' X profile pictures (tools/fetch_avatars.py) are kept once each: in docs/avatars/ for every artist with
works in the main folder, hidden ones included, and in docs/private/havatar/ (gitignored, served only by
tools/serve.py) for artists whose works are all in the H folder. The manifests list only the pictures their copy shows.

Skipped artists (data/private/skip_artists.txt, one X handle per line) go further: the build leaves their works out
of both copies and out of the totals, as if the files weren't in the folders at all. The list is also how every scan and
fetch knows which accounts to pass by; its "# AI:" section holds the artists who post AI works.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PRIVATE = DATA / "private"
BIO_FLAGS = PRIVATE / "bio_flags.json"
SKIP_ARTISTS = PRIVATE / "skip_artists.txt"
HIDDEN_WORKS = PRIVATE / "hidden_works.json"
WD_TAGS = PRIVATE / "wd_tags.json"  # WD EVA02 tags per file, from tools/private/wd_tags.py
WD_TAG_MIN = 0.5  # a tag's score at which a work counts as tagged

PUBLIC_SITE = ROOT / "docs"
FULL_SITE = PRIVATE / "site"
AVATARS = PUBLIC_SITE / "avatars"  # profile pictures of artists with works in the main folder; published
H_AVATARS = PUBLIC_SITE / "private" / "havatar"  # those of artists only in the H folder; gitignored
HARVEST_ROOT = Path.home() / "Downloads/twitter_media_harvest"
# The owner's private settings: the H folder under HARVEST_ROOT ("h_src"), extra rating names the local server adds
# ("ratings") and extra Danbooru sorting folders ("sorting").
SETTINGS = PRIVATE / "settings.json"


def h_only_artists(items: list[dict]) -> set[str]:
    """Lowercased handles of the artists whose works (full manifest items) all come from the H folder."""
    return {it["a"].lower() for it in items if it.get("j")} - {it["a"].lower() for it in items if not it.get("j")}


def avatar_path(key: str, h_only: bool) -> Path:
    """Where an artist's profile picture belongs, by lowercased handle."""
    return (H_AVATARS if h_only else AVATARS) / f"{key}.webp"


def find_avatar(key: str) -> Path | None:
    """An artist's profile picture in either folder, or None without one."""
    return next((p for p in (AVATARS / f"{key}.webp", H_AVATARS / f"{key}.webp") if p.is_file()), None)


def place_avatar(key: str, h_only: bool) -> Path | None:
    """Move an artist's profile picture into the folder it belongs in, and return it (None without one)."""
    found = find_avatar(key)
    if found is None:
        return None
    dest = avatar_path(key, h_only)
    if found != dest:
        dest.parent.mkdir(parents=True, exist_ok=True)
        os.replace(found, dest)
    return dest

def settings() -> dict:
    """The private settings, or {} on a machine without them."""
    return json.loads(SETTINGS.read_text(encoding="utf-8")) if SETTINGS.exists() else {}


def h_source() -> Path | None:
    """The private H folder, or None on a machine without one."""
    name = settings().get("h_src")
    return HARVEST_ROOT / name if name else None


H_SRC = h_source()


def manifest_path(full: bool = False) -> Path:
    return (FULL_SITE if full else PUBLIC_SITE) / "data" / "manifest.json"


def full_manifest() -> Path:
    """The full manifest, or the public one before the first build that wrote a full copy."""
    return manifest_path(full=True) if manifest_path(full=True).exists() else manifest_path()


def wd_tags() -> dict[str, dict[str, float]]:
    """Filename -> WD EVA02 tag scores, or {} on a machine without the tags."""
    if not WD_TAGS.exists():
        return {}
    return {name: entry.get("tags", {}) for name, entry in json.loads(WD_TAGS.read_text()).items()}


def wd_tagged(tags: dict[str, float] | None, names: set[str]) -> bool:
    """Whether the tagger gave the work any of these tags."""
    return bool(tags) and any(tags.get(name, 0) >= WD_TAG_MIN for name in names)


def hidden_files() -> set[str]:
    """Filenames of the works by hidden artists, as marked in the full manifest."""
    path = manifest_path(full=True)
    if not path.exists():
        return set()
    return {it["f"] for it in json.loads(path.read_text())["items"] if it.get("z") and not it.get("j")}


def hidden_handles() -> set[str]:
    """Lowercased handles of the artists kept off the public sites.

    Refuses to go on without the review file, so a build on a machine without it can never publish them.
    """
    if not BIO_FLAGS.exists():
        sys.exit(f"{BIO_FLAGS.relative_to(ROOT)} is missing, so hidden artists can't be kept off the public sites. "
                 "Run tools/fetch_bios.py and review its bios first.")
    return {k.lower() for k, v in json.loads(BIO_FLAGS.read_text()).items() if v.get("flag")}


def read_hidden_works() -> dict:
    """Single works kept off the public sites: {"files": {filename: {"reason", "text"}}, "kept": [filenames shown anyway]}.

    Refuses to go on without it, so a build on a machine without the file can never publish them.
    """
    if not HIDDEN_WORKS.exists():
        sys.exit(f"{HIDDEN_WORKS.relative_to(ROOT)} is missing, so hidden works can't be kept off the public sites. "
                 "Run tools/detect_image_notices.py first.")
    record = json.loads(HIDDEN_WORKS.read_text())
    return {"files": record.get("files", {}), "kept": record.get("kept", [])}


def write_hidden_works(record: dict) -> None:
    out = {"files": dict(sorted(record["files"].items(), key=lambda kv: kv[0].lower())), "kept": sorted(record["kept"])}
    tmp = HIDDEN_WORKS.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    tmp.replace(HIDDEN_WORKS)


SECTION_RE = re.compile(r"# (\w[\w ]*):")  # a section heading such as "# AI: post AI-made images"


def skip_list() -> dict[str, str]:
    """Lowercased handle -> section ("Reposters", "AI", "Blocked") of every artist in skip_artists.txt.

    One handle per line under its section heading; any other '#' starts a note, such as why the artist is listed.
    Refuses to go on without the file, so a build on a machine without it can never publish skipped artists.
    """
    if not SKIP_ARTISTS.exists():
        sys.exit(f"{SKIP_ARTISTS.relative_to(ROOT)} is missing, so skipped artists can't be left out of the sites.")
    section, out = "", {}
    for line in SKIP_ARTISTS.read_text().splitlines():
        if m := SECTION_RE.match(line):
            section = m.group(1)
        handle = line.split("#", 1)[0].strip().lower()
        if handle:
            out[handle] = section
    return out


def skipped_handles() -> set[str]:
    """Lowercased handles of every skipped artist, whatever their section."""
    return set(skip_list())


def ai_handles() -> set[str]:
    """Lowercased handles of the artists in the skip list's AI section."""
    return {h for h, section in skip_list().items() if section == "AI"}


def add_skipped(section: str, notes: dict[str, str]) -> list[str]:
    """Add each handle (handle -> note, may be empty) to the end of the section, unless the list has it already.

    Returns the handles added, in the order given.
    """
    have = skipped_handles()
    lines = SKIP_ARTISTS.read_text().splitlines()
    at = next((i for i, line in enumerate(lines) if (m := SECTION_RE.match(line)) and m.group(1) == section), None)
    if at is None:
        sys.exit(f"No '# {section}:' section in {SKIP_ARTISTS.name}.")
    at += 1
    while at < len(lines) and lines[at].strip() and not lines[at].startswith("#"):
        at += 1
    added = []
    for handle, note in notes.items():
        handle = handle.strip().lstrip("@")
        if handle and handle.lower() not in have:
            have.add(handle.lower())
            added.append(handle)
            lines.insert(at, f"{handle}  # {note}" if note else handle)
            at += 1
    if added:
        SKIP_ARTISTS.write_text("\n".join(lines) + "\n")
    return added
