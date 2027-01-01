"""The folder tools/serve.py serves full-size images from, and finding each image in it by file name.

Someone who clones the repo keeps their own copies of the images, laid out however they like. File names match the
site's, so a request for media/<path> is answered with the file at that path if there is one, or else with the file
of that name anywhere under the folder.

The folder is chosen when the server starts, first match wins:
1. --media <folder>, which is also saved as the default from then on;
2. the folder this port chose last time (saved by --media, the question, or the folder button on the page);
3. the docs/media link to the originals (the owner's own machine);
4. a question in the terminal: drag the folder in and press Enter, or press Enter alone to use the online copy.
"""

from __future__ import annotations

import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import contextmanager
from pathlib import Path, PurePosixPath
from typing import Callable

QUESTION = (
    "Where are your Malfoid images? Drag the folder here and press Enter\n"
    "(or just press Enter to load full-size files from the online copy): "
)


def clean_dragged(text: str, windows: bool = os.name == "nt") -> str:
    """A folder path as typed or dragged into a terminal, made plain.

    macOS Terminal escapes spaces ("My\\ Folder") and adds a trailing space; Windows wraps paths with spaces in
    quotes and uses backslashes as separators, so those are kept there.
    """
    text = text.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "'\"":
        text = text[1:-1]
    elif not windows:
        text = re.sub(r"\\(.)", r"\1", text)
    return os.path.expanduser(text)


class MediaIndex:
    """Every file under root by name, skipping hidden files and folders. Safe to share between server threads.

    Symlinked files are followed only when they point inside root, so nothing outside the folder is ever served.
    """

    def __init__(self, root: Path, rescan_after: float = 30.0, clock: Callable[[], float] = time.monotonic) -> None:
        self.root = Path(root).resolve()
        self.rescan_after = rescan_after
        self.clock = clock
        self.files = 0
        self.duplicates = 0
        self._by_name: dict[str, str] = {}
        self._names: list[str] = []
        self._folders: dict[str, int] = {}  # every folder scanned -> when its list of files last changed
        self._lock = threading.Lock()
        self._scan()

    def _scan(self) -> None:
        by_name: dict[str, str] = {}
        folders: dict[str, int] = {}
        files = duplicates = 0
        waiting = [str(self.root)]
        while waiting:
            folder = waiting.pop()
            try:
                changed = os.stat(folder).st_mtime_ns  # before listing, so a file landing meanwhile shows as a change
                with os.scandir(folder) as listing:
                    entries = sorted((e for e in listing if not e.name.startswith(".")), key=lambda e: e.name)
            except OSError:  # gone or unreadable
                continue
            folders[folder] = changed
            waiting += [e.path for e in reversed(entries) if e.is_dir(follow_symlinks=False)]
            for entry in entries:
                if entry.is_dir():
                    continue
                name, path = entry.name, entry.path
                if entry.is_symlink():  # the only ones that can lead elsewhere; resolving every file is slow
                    path = os.path.realpath(path)
                    if not Path(path).is_relative_to(self.root):
                        continue
                files += 1
                if name in by_name:
                    duplicates += 1
                else:
                    by_name[name] = path
        self._by_name, self.files, self.duplicates = by_name, files, duplicates
        self._names, self._folders = sorted(by_name), folders
        self._scanned = self.clock()

    def names(self) -> list[str]:
        """The names of every file in the folder, as it is now. Every page load asks, so the folder is only scanned again
        when a file was added, removed or renamed, which changes the date of the folder holding it."""
        with self._lock:
            if self._changed():
                self._scan()
            return self._names

    def _changed(self) -> bool:
        try:
            return not self._folders or any(os.stat(f).st_mtime_ns != at for f, at in self._folders.items())
        except OSError:  # a folder is gone
            return True

    def find(self, rel: str) -> Path | None:
        """The file for media/<rel>: that exact path under root, else the file of that name anywhere under it."""
        rel = posixpath.normpath(rel.replace("\\", "/"))
        if rel.startswith(("/", "..")) or rel == ".":
            return None
        if any(part.startswith(".") for part in PurePosixPath(rel).parts):
            return None
        exact = (self.root / rel).resolve()
        if exact.is_relative_to(self.root) and exact.is_file():
            return exact
        name = PurePosixPath(rel).name
        with self._lock:
            found = self._by_name.get(name)
            if (found is None or not os.path.isfile(found)) and self.clock() - self._scanned >= self.rescan_after:
                self._scan()
                found = self._by_name.get(name)
        return Path(found) if found is not None and os.path.isfile(found) else None


def _read_saved(saved: Path) -> dict[str, str]:
    """The folder each port chose last time, {"8770": "/path", ...}."""
    try:
        data = json.loads(saved.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {k: v for k, v in data.items() if k.isdigit() and isinstance(v, str) and v}


@contextmanager
def _locked(path: Path):
    """Hold an exclusive lock on path's lock file, so servers starting together never lose each other's choice."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path.with_name(path.name + ".lock"), "a+b") as fh:
        if os.name == "nt":
            import msvcrt
            fh.seek(0)
            while True:
                try:
                    msvcrt.locking(fh.fileno(), msvcrt.LK_LOCK, 1)
                    break
                except OSError:  # LK_LOCK gives up after about 10 seconds; keep waiting
                    pass
            try:
                yield
            finally:
                fh.seek(0)
                msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(fh, fcntl.LOCK_EX)
            yield


def save_folder(saved: Path, port: int, folder: Path) -> None:
    """Remember folder for the server on this port, keeping the other ports' choices."""
    with _locked(saved):
        data = _read_saved(saved)
        data[str(port)] = str(folder)
        fd, tmp = tempfile.mkstemp(dir=saved.parent, prefix=f".{saved.stem}.", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as out:
                out.write(json.dumps(dict(sorted(data.items())), indent=1, ensure_ascii=False) + "\n")
            os.replace(tmp, saved)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise


def choose_folder(
    arg: str | None,
    link: Path,
    saved: Path,
    ask: Callable[[str], str] | None,
    say: Callable[[str], None],
    port: int,
) -> Path | None:
    """The folder to serve full-size images from, or None for the online copy. ask=None means no terminal to ask in.

    Each port remembers its own folder, so a second server for testing never changes the first one's.
    """
    if arg is not None:
        if not clean_dragged(arg):
            raise SystemExit("--media needs a folder")
        folder = Path(clean_dragged(arg)).resolve()
        if not folder.is_dir():
            raise SystemExit(f"Not a folder: {folder}")
        save_folder(saved, port, folder)
        return folder
    with _locked(saved):  # Windows can't replace the file while another server reads it
        previous = _read_saved(saved).get(str(port))
    if previous is not None:
        if Path(previous).is_dir():
            return Path(previous).resolve()
        say(f"Your images folder {previous} is gone.")
    if link.is_dir():
        return link.resolve()
    if ask is None:
        return None
    while True:
        try:
            answer = clean_dragged(ask(QUESTION))
        except EOFError:
            return None
        if not answer:
            return None
        folder = Path(answer).resolve()
        if folder.is_dir():
            save_folder(saved, port, folder)
            return folder
        say(f"Not a folder: {folder}")


PICK_PROMPT = "Choose your Malfoid images folder"
PICK_TIMEOUT = 600  # a window nobody answers gives up after 10 minutes


def _applescript_string(text: str) -> str:
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def pick_folder(
    start: Path | None,
    run: Callable[..., subprocess.CompletedProcess] = subprocess.run,
    platform: str = sys.platform,
) -> Path | None:
    """Open this computer's own folder window, starting at start; the chosen folder, or None when cancelled.

    Raises RuntimeError when this computer has no folder window to open.
    """
    if platform == "darwin":
        where = f" default location (POSIX file {_applescript_string(str(start))})" if start else ""
        cmd = ["osascript", "-e", f"POSIX path of (choose folder with prompt {_applescript_string(PICK_PROMPT)}{where})"]
    elif platform == "win32":
        quoted = "'" + str(start or "").replace("'", "''") + "'"
        cmd = ["powershell", "-NoProfile", "-STA", "-Command", (
            "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; "
            "$d = New-Object System.Windows.Forms.FolderBrowserDialog; "
            f"$d.Description = '{PICK_PROMPT}'; $d.SelectedPath = {quoted}; "
            "$owner = New-Object System.Windows.Forms.Form -Property @{TopMost = $true}; "
            "if ($d.ShowDialog($owner) -eq 'OK') { $d.SelectedPath } else { exit 1 }"
        )]
    elif shutil.which("zenity"):
        cmd = ["zenity", "--file-selection", "--directory", f"--title={PICK_PROMPT}"]
        if start:
            cmd.append(f"--filename={start}/")
    else:
        cmd = [sys.executable, "-c", (
            "import sys, tkinter, tkinter.filedialog as fd; root = tkinter.Tk(); root.withdraw(); "
            "root.attributes('-topmost', True); "
            "p = fd.askdirectory(title=sys.argv[1], initialdir=sys.argv[2] or None, mustexist=True); "
            "print(p) if p else sys.exit(1)"
        ), PICK_PROMPT, str(start or "")]
    try:
        done = run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=PICK_TIMEOUT)
    except FileNotFoundError as err:
        raise RuntimeError("This computer has no folder window to open") from err
    except subprocess.TimeoutExpired:
        return None
    path = (done.stdout or "").strip()
    return Path(path) if done.returncode == 0 and path else None


def can_ask(stdin) -> bool:
    """Whether there is someone at a terminal to answer the question.

    A job started with & keeps the terminal as stdin, but reading from it would stop the job, so it only counts
    when the server runs in the foreground.
    """
    if not stdin.isatty():
        return False
    if os.name == "nt":
        return True
    try:
        return os.getpgrp() == os.tcgetpgrp(stdin.fileno())
    except OSError:
        return False
