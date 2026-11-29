"""Where each site's files live, shared by the build and the tools around it.

Each site has two copies:
- the public copy in docs/ (the second site in a subfolder), which GitHub Pages publishes, and
- the full copy in data/private/site/, laid out the same, which is gitignored and served only by tools/serve.py.

The full copy holds everything the public one does plus the works of hidden artists: artists whose X bio forbids
reposting or using their art (see tools/fetch_bios.py). Their works are marked "z" in the full manifest, and their
thumbnails live only in the full copy, so visitors never see them. The site's numbers still count them (the manifests'
"totals"). The public copy keeps the shared files (code, styles, icons, My Pick, early works); the full copy holds just
the manifest, post texts and hidden thumbnails, and tools/serve.py fills in the rest from docs/.
Single works can be hidden the same way: those listed in data/private/hidden_works.json, such as works whose image
forbids using or reposting it (see tools/detect_image_notices.py).

Blocked artists (data/private/blocklist.json, reviewed with tools/detect_blocked.py) go further: the build leaves
their works out of both copies and out of the totals, as if the files weren't in the folders at all.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PRIVATE = DATA / "private"
BIO_FLAGS = PRIVATE / "bio_flags.json"
BLOCKLIST = PRIVATE / "blocklist.json"
HIDDEN_WORKS = PRIVATE / "hidden_works.json"

PUBLIC_SITES = {"main": ROOT / "docs", "h": ROOT / "docs" / "h"}  # docs/h/ is local only (gitignored)
FULL_SITES = {"main": PRIVATE / "site", "h": PRIVATE / "site" / "h"}
HARVEST_ROOT = Path.home() / "Downloads/twitter_media_harvest"
# The local-only second site's settings: its source folder under HARVEST_ROOT ("src"), page "title", speech bubble
# "quote", hero "note", the "link" to it from the main page, extra rating names and extra sorting folders.
SECOND_CONFIG = PRIVATE / "second_site.json"


def second_site() -> dict:
    """The second site's settings, or {} on a machine without them."""
    return json.loads(SECOND_CONFIG.read_text(encoding="utf-8")) if SECOND_CONFIG.exists() else {}


def audience_arg(value: str) -> str:
    """An --audience value, where the private config's "alias" also names the second site."""
    return "h" if value == second_site().get("alias") else value


SECOND_SRC = HARVEST_ROOT / second_site()["src"] if second_site().get("src") else None


def manifest_path(audience: str, full: bool = False) -> Path:
    return (FULL_SITES if full else PUBLIC_SITES)[audience] / "data" / "manifest.json"


def full_manifests() -> tuple[Path, ...]:
    """Each site's full manifest, or its public one before the first build that wrote a full copy."""
    return tuple(
        manifest_path(a, full=True) if manifest_path(a, full=True).exists() else manifest_path(a)
        for a in PUBLIC_SITES
    )


def hidden_files() -> set[str]:
    """Filenames of the works by hidden artists, as marked in the full manifests."""
    return {
        it["f"]
        for audience in FULL_SITES
        if (path := manifest_path(audience, full=True)).exists()
        for it in json.loads(path.read_text())["items"]
        if it.get("z")
    }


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


def read_blocklist() -> dict:
    """The block list: {"artists": [handles], "cleared": [filenames reviewed as fine]}.

    Refuses to go on without it, so a build on a machine without the file can never publish blocked artists.
    """
    if not BLOCKLIST.exists():
        sys.exit(f"{BLOCKLIST.relative_to(ROOT)} is missing, so blocked artists can't be left out of the sites.")
    return json.loads(BLOCKLIST.read_text())


def write_blocklist(record: dict) -> None:
    record = {"artists": sorted(record["artists"], key=str.lower), "cleared": sorted(record.get("cleared", []))}
    tmp = BLOCKLIST.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(record, indent=1) + "\n")
    tmp.replace(BLOCKLIST)


def blocked_handles() -> set[str]:
    """Lowercased handles of the blocked artists."""
    return {h.lower() for h in read_blocklist()["artists"]}
