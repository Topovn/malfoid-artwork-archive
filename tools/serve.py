#!/usr/bin/env python3
"""Serve the gallery locally with My Pick and Comic tag editing turned on.

Static hosting (GitHub Pages) can't save anything, so My Pick is edited here and published by committing
data/picks.json. This server serves the gallery folder like `python3 -m http.server` and adds:

    GET /api/picks   the current list
    PUT /api/picks   replace the list, body {"picks": ["<filename>", ...]}
    GET /api/comics  the owner's Comic corrections, {"comic": [...], "art": [...]}
    PUT /api/comics  replace them (stored in data/comics.json, applied to the manifests by the next build)
    GET /api/doodles, PUT /api/doodles  the same for the Doodle tag, {"doodle": [...], "art": [...]} in
                     data/doodles.json
    GET /doodle-picker  the owner's page for marking colorless works doodle or not (tools/doodle_picker.html),
                     and GET /api/doodles/candidates its works: colorless, unmarked and not settled by a rule,
                     likeliest first (see tools/detect_doodles.py); /doodle-picker?review and
                     /api/doodles/candidates?review instead list the marks the classifier strongly disagrees with
    GET /api/hmarks  works the owner moves between the main and H folders, {"marks": [main works to H],
                     "unmarks": [H works back to the main folder]}
    PUT /api/hmarks  replace them (stored in data/private/h_marks.json; tools/private/move_h_marked.py moves them)
    GET /text-twins  the owner's page for picking which version of each text twin to delete
                     (tools/text_twins.html), GET /api/text-twins the twins tools/text_twins.py found with the owner's
                     decisions so far, {"groups": [...], "decisions": {"<group key>": [files to delete]}}, each group
                     with its files' post times and current like counts,
                     PUT /api/text-twins {"decisions": {...}} to replace those decisions
                     (data/private/text_twin_decisions.json), and GET /text-twins/img/<name> the full-size image
                     from Malfoid/ or its _LostTweets/
    GET /api/settings  the extra rating names from the owner's private settings, {"ratings": {...}}
    GET /api/media   {"local": true, "files": [...], "name": "<folder>", "h": <holds __H.txt>, "a": <holds ___A.txt>}
                     when full-size files
                     come from a folder on this machine, else {"local": false}; "pick" says whether this browser may
                     change the folder
    POST /api/media/choose  open this computer's folder window and switch to the folder picked, {"name": ...} or
                     {"cancelled": true}; only from this machine, since the window opens on its screen

Full-size files (media/...) come from a folder of images on this machine, in any layout: each is found by its file
name (see tools/media_folder.py). The folder is --media, else the one this port saved last time (also saved by the
folder button), else the docs/media link, else the server asks for it when it starts. The gallery then shows only the works found in it. Without one, the page
shows every work and loads full-size files from the online copy.

Responses for data/picks.json, /api/comics and /api/doodles carry an X-Malfoid-Edit header, which tells the page
to show the heart buttons and the Comic and Doodle tag toggles.

It also shows the full copy of the site (see tools/site_paths.py): the manifest, post texts, tags and early works come from
data/private/site/, and thumbnails and early images missing from docs/ are looked up there, so the hidden artists' works appear
here, marked Hidden, and so do the private H folder's works when the chosen folder holds them, while the published
site never has either. Those responses carry an X-Malfoid-Admin header,
which shows the page's admin toggle; with ?view=visitor they come from docs/ instead, so the owner can see the
site exactly as visitors do.
It listens on 127.0.0.1, refuses requests addressed to any other host name (DNS rebinding),
and rejects cross-site writes, so only the owner's own browser can edit.

To open it from the owner's other devices over Tailscale, data/private/serve_allow.json (gitignored) adds a
second listener on this machine's Tailscale address that answers only the listed device addresses:

    {"listen": "100.x.y.z", "names": ["<machine>", "<machine>.<tailnet>.ts.net"],
     "clients": {"100.a.b.c": "<device>", ...}}

"names" are the extra host names the page may be opened under, besides the "listen" address itself.
With --https that listener also speaks https, which phones require for the share menu, on the same port. Its certificate is made on this
machine and kept in data/private/, so nothing about the machine is published; the browser warns once and can go on.

Usage:
    python3 tools/serve.py [--port 8770] [--media <folder with your images>] [--https]
    then open http://127.0.0.1:8770/ (or http://<machine>:8770/ from a listed device) and tap the heart on any work.

Publishing: commit and push data/picks.json; rebuild for Comic and Doodle corrections. On the live site both are read-only.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import urllib.parse
import threading
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from site_paths import FULL_SITE, H_AVATARS, settings  # noqa: E402
from caches import folder_keys, read_cache, write_cache  # noqa: E402
# caches.folder_keys imports the build on its first call; loading it now, with the rest, keeps a server that runs for
# days from pairing these modules with a newer build that no longer fits them (the save then fails with no answer).
import build_malfoid_gallery  # noqa: E402, F401
from build_emotes import EMOTES_DIR, EMOTES_SRC  # noqa: E402
import detect_doodles  # noqa: E402
import text_twins  # noqa: E402
from media_folder import MediaIndex, can_ask, choose_folder, pick_folder, save_folder  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "docs"  # serve only the published site, never tools/ or the working caches
FULL = FULL_SITE  # the full copy, laid out like docs/
FULL_FILES = {"/data/manifest.json", "/data/texts.json", "/data/tags.json", "/data/early.json", "/data/museum.json",
              "/data/locations.json"}
FULL_FALLBACK = ("/thumbs/", "/clips/", "/early/", "/museum/")
AVATAR_PREFIX = "/avatars/"  # pictures docs/avatars/ lacks come from the private H_AVATARS
PICKS = SITE / "data" / "picks.json"
COMICS = ROOT / "data" / "comics.json"  # the owner's Comic corrections; private, applied by the next build
DOODLES = detect_doodles.DECISIONS  # the owner's Doodle corrections, likewise
# Tag corrections: API path -> (file, the tag's list name); the other list, "art", holds works marked without it.
TAGS = {"/api/comics": (COMICS, "comic"), "/api/doodles": (DOODLES, "doodle")}
PICKER = ROOT / "tools" / "doodle_picker.html"
TWIN_PAGE = ROOT / "tools" / "text_twins.html"
TWIN_IMG = "/text-twins/img/"
HMARKS = ROOT / "data" / "private" / "h_marks.json"  # works marked to move into the H folder; never published
MAX_PICKS = 20000
MAX_BODY = 4 * 1024 * 1024
EDIT_PATHS = {"/data/picks.json", "/api/picks", "/api/hmarks", "/api/text-twins", *TAGS}
API_PATHS = ("/api/picks", "/api/hmarks", "/api/text-twins", *TAGS)
ALLOW = ROOT / "data" / "private" / "serve_allow.json"  # the owner's Tailscale devices; never published
MEDIA_CHOICE = ROOT / "data" / "private" / "serve_media.json"  # the images folder chosen last time; never published
MEDIA_PREFIX = "/media/"
EMOTES_MEDIA = f"{MEDIA_PREFIX}{EMOTES_DIR}/"
H_MARKER = "__H.txt"  # a folder holding this file gets the H speech bubble line and hides some pages
A_MARKER = "___A.txt"  # the owner's folder; any other folder hides the home page's Archive Activity
CERT = ROOT / "data" / "private" / "serve_cert.pem"  # for --https; never published
CERT_KEY = ROOT / "data" / "private" / "serve_key.pem"
LOOPBACK = "127.0.0.1"


def read_allow() -> tuple[str | None, set[str], set[str]]:
    """(Tailscale address to listen on, extra host names, client addresses) from ALLOW, or (None, empty, empty)."""
    try:
        data = json.loads(ALLOW.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None, set(), set()
    listen = data.get("listen")
    if not isinstance(listen, str) or not listen:
        raise SystemExit(f"{ALLOW}: \"listen\" must be this machine's Tailscale address")
    names = {n for n in data.get("names", []) if isinstance(n, str) and n}
    clients = data.get("clients", {})
    clients = set(clients) if isinstance(clients, (dict, list)) else set()
    if not clients:
        raise SystemExit(f"{ALLOW}: \"clients\" lists no device addresses")
    return listen, {listen, *names}, clients


def cert_is_current(openssl: str, address: str) -> bool:
    checks = (["-checkend", "86400"], ["-ext", "subjectAltName"])
    results = [subprocess.run([openssl, "x509", "-in", str(CERT), "-noout", *c], capture_output=True, text=True) for c in checks]
    return all(r.returncode == 0 for r in results) and f"IP Address:{address}," in results[1].stdout.strip() + ","


def tls_context(address: str, names: set[str]) -> ssl.SSLContext:
    """The https certificate for the Tailscale address, made on first use and again once it expires or the address changes."""
    openssl = shutil.which("openssl")
    if not openssl:
        raise SystemExit("--https needs the openssl command to make its certificate")
    if not (CERT.exists() and CERT_KEY.exists() and cert_is_current(openssl, address)):
        san = ",".join([f"IP:{address}", *(f"DNS:{n}" for n in sorted(names - {address}))])
        CERT_KEY.unlink(missing_ok=True)
        CERT_KEY.touch(mode=0o600)  # openssl writes into it, so the key is never readable by others
        made = subprocess.run(
            [openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "365", "-subj", "/CN=Malfoid local",
             "-addext", f"subjectAltName={san}", "-addext", "extendedKeyUsage=serverAuth",
             "-keyout", str(CERT_KEY), "-out", str(CERT)],
            capture_output=True, text=True)
        if made.returncode:
            raise SystemExit(f"openssl could not make the certificate:\n{made.stderr}")
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(CERT, CERT_KEY)
    return context


def read_picks() -> list[str]:
    try:
        data = json.loads(PICKS.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    picks = data.get("picks", []) if isinstance(data, dict) else []
    return [p for p in picks if isinstance(p, str)]


def write_json(path: Path, data: dict) -> None:
    """Write atomically, so a crash never leaves a half-written file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.stem}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=1, ensure_ascii=False)
            fh.write("\n")
        os.chmod(tmp, 0o644)  # mkstemp creates 0600; keep the file readable like the rest of the site
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def filenames(items: object, what: str) -> list[str]:
    if not isinstance(items, list):
        raise ValueError(f"expected a list of {what}")
    seen: set[str] = set()
    out = []
    for p in items:
        if not isinstance(p, str) or not 0 < len(p) <= 300 or "/" in p or "\\" in p:
            raise ValueError(f"not a gallery filename: {p!r}")
        if p not in seen:
            seen.add(p)
            out.append(p)
    if len(out) > MAX_PICKS:
        raise ValueError(f"too many {what}")
    return out


def validate(body: object) -> list[str]:
    if not isinstance(body, dict):
        raise ValueError('expected {"picks": [...]}')
    return filenames(body.get("picks"), "picks")


def read_hmarks() -> dict:
    try:
        data = json.loads(HMARKS.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    data = data if isinstance(data, dict) else {}
    return {k: [m for m in data.get(k, []) if isinstance(m, str)] for k in ("marks", "unmarks")}


def validate_hmarks(body: object) -> dict:
    if not isinstance(body, dict):
        raise ValueError('expected {"marks": [...], "unmarks": [...]}')
    return {k: sorted(filenames(body.get(k, []), k)) for k in ("marks", "unmarks")}


def validate_twin_decisions(body: object) -> dict:
    """{"decisions": {"<group key>": [files to delete]}}, each file one of its group's (the key lists them)."""
    decisions = body.get("decisions") if isinstance(body, dict) else None
    if not isinstance(decisions, dict) or len(decisions) > MAX_PICKS:
        raise ValueError('expected {"decisions": {"<group key>": [...]}}')
    for key, files in decisions.items():
        if not isinstance(key, str) or not isinstance(files, list):
            raise ValueError('expected {"decisions": {"<group key>": [...]}}')
        members = set(key.split("|"))
        if not all(isinstance(f, str) and f in members for f in files):
            raise ValueError(f"a file outside its group: {key}")
    return decisions


def read_tag(path: Path, tag: str) -> dict:
    """{tag: [...], "art": [...]}: works the owner marked with the tag, and without it."""
    data = read_cache(path, groups=(tag, "art"))
    return {k: [f for f in data.get(k, []) if isinstance(f, str)] for k in (tag, "art")}


def doodle_candidates(review: bool = False) -> list[dict]:
    """The picker's works, likeliest doodles first: colorless, unmarked and not settled by a rule; or for review,
    the marked works the classifier strongly disagrees with, each with "art" when marked not a doodle.
    Works whose post calls them doodles are never listed, as no mark changes them."""
    feats = read_cache(detect_doodles.FEATURES)
    marks = read_tag(DOODLES, "doodle")
    marked = {*marks["doodle"], *marks["art"]}
    texts = read_cache(ROOT / "data" / "texts.json")
    out = []
    for name, f in feats.items():
        if "rank" not in f:
            continue
        handle, tweet = detect_doodles.split_name(name)
        text = (texts.get(tweet) or {}).get("text")
        if review:
            if detect_doodles.disputed(name, f, marks) and not detect_doodles.called_doodle(text):
                out.append({"f": name, "a": handle, "rank": f["rank"], "art": name in marks["art"]})
        elif detect_doodles.colorless(f) and name not in marked and detect_doodles.ruling(handle, text) is None:
            out.append({"f": name, "a": handle, "rank": f["rank"]})
    return sorted(out, key=lambda c: -c["rank"])


def validate_tag(tag: str):
    def check(body: object) -> dict:
        if not isinstance(body, dict):
            raise ValueError(f'expected {{"{tag}": [...], "art": [...]}}')
        out = {k: sorted(filenames(body.get(k, []), k)) for k in (tag, "art")}
        if set(out[tag]) & set(out["art"]):
            raise ValueError(f"a work can't be marked both {tag} and art")
        return out
    return check


RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


class Handler(SimpleHTTPRequestHandler):
    _range: tuple[int, int] | None = None  # (start, length) of the part being sent
    _ranges_ok = False  # the response is a plain file, so Accept-Ranges is advertised
    names: set[str] = set()  # host names the page may be opened under, besides 127.0.0.1 and localhost
    media: MediaIndex | None = None  # the folder full-size files come from, or None for the online copy
    picker = staticmethod(pick_folder)  # opens the folder window; tests swap it
    pick_lock = threading.Lock()  # one folder window at a time

    def _path(self) -> str:
        return self.path.split("?", 1)[0].split("#", 1)[0]

    def translate_path(self, path: str) -> str:
        """Map the manifests and texts to the full copy, and fall back to it for thumbnails docs/ lacks (and to the private
        folder for profile pictures)."""
        local = super().translate_path(path)
        rel = urllib.parse.unquote(path.split("?", 1)[0].split("#", 1)[0])
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(path).query)
        if rel.startswith(EMOTES_MEDIA):
            # The Emotes page's originals always come from the emotes folder in Malfoid/, whichever folder is picked.
            folder = EMOTES_SRC.resolve()
            name = rel[len(EMOTES_MEDIA):]
            found = (folder / name).resolve()
            ok = (found.is_relative_to(folder) and found.is_file()
                  and not any(part.startswith(".") for part in Path(name).parts))
            return str(found) if ok else str(Path(self.directory) / ".missing")
        if rel.startswith(MEDIA_PREFIX):
            found = self.media.find(rel[len(MEDIA_PREFIX):]) if self.media else None
            # A path that can't exist, so a work missing from the folder is a plain 404.
            return str(found) if found else str(Path(self.directory) / ".missing")
        if rel.startswith(TWIN_IMG):
            name = rel[len(TWIN_IMG):]
            found = next((d / name for d in text_twins.SOURCES if "/" not in name and not name.startswith(".")
                          and (d / name).is_file()), None)
            return str(found) if found else str(Path(self.directory) / ".missing")
        if rel.startswith(AVATAR_PREFIX) and not os.path.exists(local):
            found = (H_AVATARS / rel[len(AVATAR_PREFIX):]).resolve()
            return str(found) if found.is_relative_to(H_AVATARS.resolve()) and found.is_file() else local
        if rel in FULL_FILES and query.get("view") == ["visitor"]:
            return local  # the admin toggle is off: the published copy
        if rel in FULL_FILES or (rel.startswith(FULL_FALLBACK) and not os.path.exists(local)):
            full = (FULL / rel.lstrip("/")).resolve()
            if full.is_relative_to(FULL.resolve()) and full.is_file():
                return str(full)
        return local

    def _allowed_hosts(self) -> set[str]:
        port = self.server.server_address[1]
        return {f"{name}:{port}" for name in ("127.0.0.1", "localhost", *self.names)}

    def send_head(self):
        # Never serve hidden paths such as /.git, even to the owner.
        if any(part.startswith(".") for part in self._path().split("/") if part):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        self._range = None
        if self._path() in FULL_FILES:
            # One URL serves the full or the published copy, and both are written in the same second, so the date
            # can't tell them apart: always send the file instead of a 304 that keeps the other copy in the browser.
            del self.headers["If-Modified-Since"]
        path = self.translate_path(self.path)
        self._ranges_ok = os.path.isfile(path)
        m = RANGE_RE.match(self.headers.get("Range", "").strip())
        if not (self._ranges_ok and m and any(m.groups())):
            return super().send_head()
        return self._send_part(path, m)

    def _send_part(self, path: str, m: re.Match):
        """Answer a single byte-range request with 206, so videos can seek (a plain 200 can't)."""
        f = open(path, "rb")
        size = os.fstat(f.fileno()).st_size
        first, last = m.groups()
        if first:
            start, end = int(first), min(int(last), size - 1) if last else size - 1
        else:  # "bytes=-N": the last N bytes
            start, end = max(0, size - int(last)), size - 1
        if start >= size or start > end:
            f.close()
            self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        self.send_response(HTTPStatus.PARTIAL_CONTENT)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Last-Modified", self.date_time_string(int(os.fstat(f.fileno()).st_mtime)))
        self.end_headers()
        f.seek(start)
        self._range = (start, end - start + 1)
        return f

    def copyfile(self, source, outputfile) -> None:
        if self._range is None:
            return super().copyfile(source, outputfile)
        remaining = self._range[1]
        while remaining > 0:
            chunk = source.read(min(64 * 1024, remaining))
            if not chunk:
                break
            outputfile.write(chunk)
            remaining -= len(chunk)

    def _host_ok(self) -> bool:
        """Refuse requests addressed to any other name. A DNS-rebinding page reaches this server
        under its own domain, so its Host header gives it away, for reads as well as writes."""
        if self.headers.get("Host") in self._allowed_hosts():
            return True
        self.send_error(HTTPStatus.FORBIDDEN, "unexpected Host")
        return False

    def _slashes_ok(self) -> bool:
        """Send an address with repeated slashes (such as http://127.0.0.1:8770//) to its clean form.
        Python folds them when serving, so the page would load, but the page's relative URLs would then
        resolve to //data/..., //api/... and so on, all through the session."""
        target = self.requestline.split(" ")[1] if self.requestline.count(" ") >= 2 else self.path
        path, sep, query = target.partition("?")
        if "//" not in path:
            return True
        self.send_response(HTTPStatus.MOVED_PERMANENTLY)
        # One leading slash only: a Location starting with // would point at another host.
        self.send_header("Location", re.sub(r"/{2,}", "/", path) + sep + query)
        self.send_header("Content-Length", "0")
        self.end_headers()
        return False

    def do_HEAD(self) -> None:
        if self._host_ok() and self._slashes_ok():
            super().do_HEAD()

    def end_headers(self) -> None:
        if self._ranges_ok:
            self.send_header("Accept-Ranges", "bytes")
        if self._path() in FULL_FILES:
            self.send_header("X-Malfoid-Admin", "1")
            self.send_header("Cache-Control", "no-store")
        elif self._path() in EDIT_PATHS:
            self.send_header("X-Malfoid-Edit", "1")
            self.send_header("Cache-Control", "no-store")
        else:
            # A local preview should show edits on a plain reload: the browser revalidates every file
            # (a 304 when unchanged) instead of guessing it is still fresh from Last-Modified.
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _json(self, status: HTTPStatus, payload: object) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if not (self._host_ok() and self._slashes_ok()):
            return
        if self._path() == "/api/picks":
            self._json(HTTPStatus.OK, {"picks": read_picks()})
        elif self._path() in TAGS:
            self._json(HTTPStatus.OK, read_tag(*TAGS[self._path()]))
        elif self._path() == "/api/doodles/candidates":
            self._json(HTTPStatus.OK, {"works": doodle_candidates(review="review" in self.path.partition("?")[2])})
        elif self._path() == "/api/text-twins":
            groups = text_twins.with_posts(text_twins.read_json(text_twins.TWINS).get("groups", []))
            self._json(HTTPStatus.OK, {"groups": groups, "decisions": text_twins.read_json(text_twins.DECISIONS)})
        elif self._path() in ("/doodle-picker", "/text-twins"):
            body = (PICKER if self._path() == "/doodle-picker" else TWIN_PAGE).read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif self._path() == "/api/hmarks":
            self._json(HTTPStatus.OK, read_hmarks())
        elif self._path() == "/api/media":
            m = self.media
            body = {"local": True, "files": m.names(), "name": m.root.name or str(m.root),
                    "h": (m.root / H_MARKER).is_file(), "a": (m.root / A_MARKER).is_file()} if m else {"local": False}
            self._json(HTTPStatus.OK, {**body, "pick": self._from_this_machine()})
        elif self._path() == "/api/settings":
            self._json(HTTPStatus.OK, {"ratings": settings().get("ratings", {})})
        else:
            super().do_GET()

    def _same_site(self) -> bool:
        """Refuse writes started by other websites open in the same browser."""
        origin = self.headers.get("Origin")
        if origin and origin not in {f"{scheme}://{h}" for scheme in ("http", "https") for h in self._allowed_hosts()}:
            self.send_error(HTTPStatus.FORBIDDEN, "cross-site request")
            return False
        return True

    def _from_this_machine(self) -> bool:
        return self.client_address[0] == LOOPBACK

    def do_POST(self) -> None:
        if self._path() != "/api/media/choose":
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not (self._host_ok() and self._same_site()):
            return
        if not self._from_this_machine():
            self.send_error(HTTPStatus.FORBIDDEN, "the folder window opens on the computer running the server")
            return
        self.rfile.read(min(int(self.headers.get("Content-Length") or 0), MAX_BODY))
        if not Handler.pick_lock.acquire(blocking=False):
            self._json(HTTPStatus.CONFLICT, {"error": "a folder window is already open"})
            return
        try:
            start = self.media.root if self.media else Path.home()
            folder = type(self).picker(start)
        except RuntimeError as err:
            self._json(HTTPStatus.NOT_IMPLEMENTED, {"error": str(err)})
            return
        finally:
            Handler.pick_lock.release()
        if folder is None or not folder.is_dir():
            self._json(HTTPStatus.OK, {"cancelled": True})
            return
        Handler.media = MediaIndex(folder)
        save_folder(MEDIA_CHOICE, self.server.server_address[1], Handler.media.root)
        m = Handler.media
        print(f"Full-size files from {m.root} ({m.files} files, {m.duplicates} duplicate names)", flush=True)
        self._json(HTTPStatus.OK, {"name": m.root.name or str(m.root)})

    def do_PUT(self) -> None:
        if self._path() not in API_PATHS:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not (self._host_ok() and self._same_site()):
            return
        if not (self.headers.get("Content-Type") or "").startswith("application/json"):
            self.send_error(HTTPStatus.UNSUPPORTED_MEDIA_TYPE)
            return
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            self.send_error(HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return
        target, check = {
            "/api/picks": (PICKS, lambda b: {"picks": validate(b)}),
            "/api/hmarks": (HMARKS, validate_hmarks),
            "/api/text-twins": (text_twins.DECISIONS, validate_twin_decisions),
            **{path: (file, validate_tag(tag)) for path, (file, tag) in TAGS.items()},
        }[self._path()]
        try:
            data = check(json.loads(self.rfile.read(length) or b"null"))
        except (ValueError, json.JSONDecodeError) as exc:
            self._json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            return
        if self._path() in TAGS:
            folder_keys.cache_clear()  # the server runs for days, while works come and go
            write_cache(target, data, groups=(TAGS[self._path()][1], "art"), indent=1, ensure_ascii=False)
        else:
            write_json(target, data)
        self._json(HTTPStatus.OK, data)

    def log_message(self, fmt: str, *args) -> None:
        # Keep the console readable: only API calls and errors.
        if self._path().startswith("/api/") or (len(args) > 1 and str(args[1])[:1] in "45"):
            super().log_message(fmt, *args)


class TailnetServer(ThreadingHTTPServer):
    """Listens on the Tailscale address and drops connections from any device not in ALLOW."""

    def __init__(self, address: tuple[str, int], handler, clients: set[str], tls: ssl.SSLContext | None = None) -> None:
        self.clients = clients
        self.tls = tls
        super().__init__(address, handler)

    def verify_request(self, request, client_address) -> bool:
        if client_address[0] in self.clients:
            return True
        print(f"refused {client_address[0]}: not in {ALLOW.relative_to(ROOT)}", file=sys.stderr, flush=True)
        return False

    def finish_request(self, request, client_address) -> None:
        """Runs in the connection's own thread, so a slow https handshake holds up nobody else."""
        try:
            # An https connection opens with a handshake record, whose first byte is 22; no http request does.
            if self.tls is None or request.recv(1, socket.MSG_PEEK) != b"\x16":
                return super().finish_request(request, client_address)
            secure = self.tls.wrap_socket(request, server_side=True)
        except ssl.SSLError as err:  # usually the browser stopping at the certificate warning
            print(f"https refused by {client_address[0]}: {err.reason}", file=sys.stderr, flush=True)
            return
        with secure:
            super().finish_request(secure, client_address)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--media", metavar="FOLDER", help="folder with your full-size images; remembered for next time")
    ap.add_argument("--https", action="store_true", help="also answer https on the Tailscale address, as phones need for the share menu")
    args = ap.parse_args()
    try:
        ask = input if can_ask(sys.stdin) else None
        folder = choose_folder(args.media, SITE / "media", MEDIA_CHOICE, ask, print, port=args.port)
    except KeyboardInterrupt:
        print()
        return
    Handler.media = MediaIndex(folder) if folder else None
    if Handler.media:
        m = Handler.media
        print(f"Full-size files from {m.root} ({m.files} files, {m.duplicates} duplicate names)", flush=True)
    else:
        print("Full-size files from the online copy", flush=True)
    listen, names, clients = read_allow()
    Handler.names = names
    servers = [ThreadingHTTPServer((LOOPBACK, args.port), partial(Handler, directory=str(SITE)))]
    if args.https and not listen:
        raise SystemExit(f"--https is for the Tailscale address, which {ALLOW.relative_to(ROOT)} sets up")
    if listen:
        tls = tls_context(listen, names) if args.https else None
        try:
            servers.append(TailnetServer((listen, args.port), partial(Handler, directory=str(SITE)), clients, tls))
        except OSError as err:
            # Tailscale is off or its address changed: serve this machine alone rather than not at all.
            print(f"Not listening on {listen} ({err.strerror}); is Tailscale connected?", file=sys.stderr, flush=True)
            listen = None
    print(f"Editing My Pick at http://{LOOPBACK}:{args.port}/  (Ctrl+C to stop)", flush=True)
    if listen:
        for name in sorted(names - {listen}) + [listen]:
            print(f"  and at {'http(s)' if args.https else 'http'}://{name}:{args.port}/ from {len(clients)} allowed devices", flush=True)
    for extra in servers[1:]:
        threading.Thread(target=extra.serve_forever, daemon=True).start()
    try:
        servers[0].serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
