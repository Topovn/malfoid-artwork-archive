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
the manifest, post texts and hidden thumbnails, and tools/serve.py fills in the rest from docs/.
Single works can be hidden the same way: those listed in data/private/hidden_works.json, such as works whose image
forbids using or reposting it (see tools/detect_image_notices.py).

Skipped artists (data/private/skip_artists.txt, one X handle per line) go further: the build leaves their works out
of both copies and out of the totals, as if the files weren't in the folders at all.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PRIVATE = DATA / "private"
BIO_FLAGS = PRIVATE / "bio_flags.json"
SKIP_ARTISTS = PRIVATE / "skip_artists.txt"
HIDDEN_WORKS = PRIVATE / "hidden_works.json"

PUBLIC_SITE = ROOT / "docs"
FULL_SITE = PRIVATE / "site"
HARVEST_ROOT = Path.home() / "Downloads/twitter_media_harvest"
# The owner's private settings: the H folder under HARVEST_ROOT ("h_src"), extra rating names the local server adds
# ("ratings") and extra Danbooru sorting folders ("sorting").
SETTINGS = PRIVATE / "settings.json"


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


def skipped_handles() -> set[str]:
    """Lowercased handles of the skipped artists: one per line in skip_artists.txt, '#' starts a comment.

    Refuses to go on without the file, so a build on a machine without it can never publish skipped artists.
    """
    if not SKIP_ARTISTS.exists():
        sys.exit(f"{SKIP_ARTISTS.relative_to(ROOT)} is missing, so skipped artists can't be left out of the sites.")
    lines = (line.split("#", 1)[0].strip() for line in SKIP_ARTISTS.read_text().splitlines())
    return {line.lower() for line in lines if line}
