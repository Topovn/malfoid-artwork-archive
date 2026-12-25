#!/usr/bin/env python3
"""Find text twins in the Malfoid folder: the same drawing posted with and without text, or with text in two languages.

The owner keeps one version of each, in this order: English text, then no text, then text in another language.

  scan   finds the twins and writes them to data/private/text_twins.json:
           1. a difference hash of every still image in Malfoid/ and its _LostTweets/;
           2. near-identical pairs by the same artist (renamed handles count as one artist);
           3. Apple Vision reads the text in those images (tools/vision_ocr.swift); OCR is cached per file
              in data/private/text_twins_ocr.json, so reruns only read new files;
           4. a pair is a twin when one image has text the other lacks; pairs sharing an image join one group.
         A group gets an automatic decision only when the classifier is sure: two images of the same shape that match
         pixel for pixel outside the text (every small block of them, so a changed face counts against it), one with
         no text at all and one with clear English (keep it) or clear Japanese, Chinese or Korean (delete it).
         The owner decides the rest in the picker (tools/serve.py, /text-twins), saved to
         data/private/text_twin_decisions.json, and can overrule any automatic one there.
  trash  lists the files those decisions delete, keeping any file whose tweet keeps none of its group's versions
         (a version posted as its own tweet stays, whatever was decided); with --go, moves them to the Trash (they can be put back from there).

Usage:
    python3 tools/text_twins.py scan
    python3 tools/text_twins.py trash          # dry run
    python3 tools/text_twins.py trash --go
"""

from __future__ import annotations

import argparse
import difflib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unicodedata
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_malfoid_gallery import LOST_DIR, MAIN_SRC, parse_name, posted_ms, renames  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
PRIVATE = REPO / "data" / "private"
TWINS = PRIVATE / "text_twins.json"
OCR = PRIVATE / "text_twins_ocr.json"
DECISIONS = PRIVATE / "text_twin_decisions.json"
LIKES = REPO / "data" / "likes.json"  # like counts by tweet id, from tools/fetch_tweets.py
OCR_SCRIPT = Path(__file__).resolve().parent / "vision_ocr.swift"
SOURCES = [MAIN_SRC, MAIN_SRC / LOST_DIR]
STILL_EXTS = {".jpg", ".jpeg", ".png", ".webp"}

HASH_MAX = 40  # of 256 bits: pairs at most this far apart are compared (text overlays alone moved them up to ~15)
LINE_CONF = 0.3  # OCR lines read with less confidence are ignored
SAME_TEXT = 0.75  # two lines this similar are the same text (a signature on both versions)
# The automatic decision's bar:
SURE_RATIO = 0.015  # widths over heights within 1.5%
# Gray difference (of 255) the most different blocks outside the text may have (the 99th percentile of BLOCK-pixel
# blocks at SIDE pixels). A face redrawn with another expression gave 12-70, a speech bubble OCR saw no text in up to
# 160; an overlay alone stays under 8.
SURE_DIFF = 8.0
BLOCK = 16
SURE_EN = 12  # English letters the text version needs, at least this share of its letters
SURE_EN_SHARE = 0.9
SURE_CJK = 4  # Japanese, Chinese or Korean characters, at least this share of its letters
SURE_CJK_SHARE = 0.8
SIDE = 256
OCR_BATCH = 40


def handle_key(name: str) -> str:
    handle = parse_name(Path(name).stem)[0]
    return renames().get(handle.lower(), handle).lower()


def stills() -> dict[str, Path]:
    out = {}
    for folder in SOURCES:
        if folder.is_dir():
            for p in sorted(folder.iterdir()):
                if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in STILL_EXTS:
                    out.setdefault(p.name, p)
    return out


def dhash(path: Path) -> tuple[str, np.ndarray | None, tuple[int, int] | None]:
    try:
        with Image.open(path) as im:
            size = im.size
            im.draft("L", (128, 128))
            g = np.asarray(im.convert("L").resize((17, 16), Image.LANCZOS), dtype=np.int16)
        return path.name, (g[:, 1:] > g[:, :-1]).flatten(), size
    except (OSError, ValueError):
        return path.name, None, None


def near_pairs(hashes: dict[str, np.ndarray]) -> list[tuple[str, str, int]]:
    by_artist: dict[str, list[str]] = {}
    for name in hashes:
        by_artist.setdefault(handle_key(name), []).append(name)
    pairs = []
    for names in by_artist.values():
        if len(names) < 2:
            continue
        h = np.array([hashes[n] for n in names])
        d = (h[:, None, :] != h[None, :, :]).sum(2)
        for i, j in zip(*np.triu_indices(len(names), 1)):
            if d[i, j] <= HASH_MAX:
                pairs.append((names[i], names[j], int(d[i, j])))
    return pairs


def run_ocr(paths: list[Path], cache: dict) -> None:
    """Read the text of every path not in the cache (keyed by file name, with its size and mtime)."""
    def stamp(p: Path) -> str:
        st = p.stat()
        return f"{st.st_size}:{int(st.st_mtime)}"

    todo = [p for p in paths if cache.get(p.name, {}).get("stamp") != stamp(p)]
    for start in range(0, len(todo), OCR_BATCH):
        chunk = todo[start:start + OCR_BATCH]
        out = subprocess.run(["swift", str(OCR_SCRIPT), *map(str, chunk)], capture_output=True, text=True, check=True)
        for line in out.stdout.splitlines():
            r = json.loads(line)
            p = Path(r["file"])
            if "error" in r:
                print(f"  OCR failed on {p.name}: {r['error']}", file=sys.stderr)
                continue
            lines = [{"text": x["text"], "conf": round(x["conf"], 2), "box": [round(v, 4) for v in x["box"]]}
                     for x in r["lines"]]
            cache[p.name] = {"stamp": stamp(p), "lines": lines}
        write_json(OCR, cache)
        print(f"  OCR {min(start + OCR_BATCH, len(todo))}/{len(todo)}", flush=True)


def norm(text: str) -> str:
    return re.sub(r"\W+", "", unicodedata.normalize("NFKC", text)).lower()


def lines_of(ocr: dict, name: str) -> list[dict]:
    return [x for x in ocr.get(name, {}).get("lines", []) if x["conf"] >= LINE_CONF and norm(x["text"])]


def extra_lines(a: list[dict], b: list[dict]) -> list[dict]:
    """The lines of a with no matching text in b."""
    bs = [norm(x["text"]) for x in b]
    return [x for x in a if not any(difflib.SequenceMatcher(None, norm(x["text"]), t).ratio() >= SAME_TEXT for t in bs)]


def is_cjk(ch: str) -> bool:
    o = ord(ch)
    return (0x3040 <= o <= 0x30FF or 0x3400 <= o <= 0x4DBF or 0x4E00 <= o <= 0x9FFF or 0xAC00 <= o <= 0xD7AF
            or 0xFF66 <= o <= 0xFF9F)


# Words that only show up in English among the Latin-script languages the artists post in.
EN_WORDS = set("""the you and what are is to of it this that my your me i im dont can not no yes oh why how so
but for with be was were have has do did all just get got go going know like love here there now he she they his
her we our us look looking at pottah potter malfoy draco harry hey stop please sorry thank thanks happy birthday
come on out up down off too very really who where when will would could should then than been being""".split())


def language(lines: list[dict]) -> tuple[str | None, bool]:
    """("en", "cjk", "other" or None for no text) and whether that is certain enough to act on."""
    text = "".join(x["text"] for x in lines)
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return None, False
    cjk = sum(is_cjk(c) for c in letters)
    if cjk / len(letters) >= 0.5:
        return "cjk", cjk >= SURE_CJK and cjk / len(letters) >= SURE_CJK_SHARE
    ascii_letters = sum(c.isascii() for c in letters)
    words = re.findall(r"[a-z']+", " ".join(x["text"] for x in lines).lower())
    hits = sum(w.strip("'") in EN_WORDS for w in words)
    accented = sum(not c.isascii() for c in letters)
    english = words and hits / len(words) >= 0.3 and accented == 0 and "¡" not in text and "¿" not in text
    if english:
        return "en", ascii_letters >= SURE_EN and ascii_letters / len(letters) >= SURE_EN_SHARE and hits >= 2
    return "other", False


def gray(path: Path, size: tuple[int, int]) -> np.ndarray:
    with Image.open(path) as im:
        im.draft("L", (size[0] * 2, size[1] * 2))
        return np.asarray(im.convert("L").resize(size, Image.LANCZOS), dtype=np.float32)


def diff_outside(a: Path, b: Path, boxes: list[list[float]]) -> float:
    """How different the most different parts of two images scaled to one size are, outside the text boxes (padded):
    the 99th percentile of the mean gray difference over BLOCK-pixel blocks, half a block apart."""
    with Image.open(a) as im:
        w, h = im.size
    size = (SIDE, max(1, round(SIDE * h / w)))
    ga, gb = gray(a, size), gray(b, size)
    keep = np.ones(ga.shape, bool)
    for x, y, bw, bh in boxes:
        pad = 0.02
        x0, y0 = int(max(0, x - pad) * size[0]), int(max(0, y - pad) * size[1])
        x1, y1 = int(min(1, x + bw + pad) * size[0]) + 1, int(min(1, y + bh + pad) * size[1]) + 1
        keep[y0:y1, x0:x1] = False
    diff = np.where(keep, np.abs(ga - gb), np.nan)
    blocks = [diff[y:y + BLOCK, x:x + BLOCK] for y in range(0, size[1] - BLOCK + 1, BLOCK // 2)
              for x in range(0, size[0] - BLOCK + 1, BLOCK // 2)]
    means = [np.nanmean(blk) for blk in blocks if np.isnan(blk).mean() < 0.5]
    return float(np.percentile(means, 99)) if means else 255.0


def groups_of(pairs: list[tuple[str, str]]) -> list[list[str]]:
    parent: dict[str, str] = {}

    def find(x: str) -> str:
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a, b in pairs:
        parent[find(a)] = find(b)
    out: dict[str, list[str]] = {}
    for x in parent:
        out.setdefault(find(x), []).append(x)
    return [sorted(g, key=lambda n: (parse_name(Path(n).stem)[1] or "0", n)) for g in out.values()]


def group_key(files: list[str]) -> str:
    return "|".join(sorted(files))


def scan() -> None:
    files = stills()
    print(f"Hashing {len(files)} images", flush=True)
    with ProcessPoolExecutor() as pool:
        results = list(pool.map(dhash, files.values(), chunksize=64))
    hashes = {n: h for n, h, _ in results if h is not None}
    sizes = {n: s for n, _, s in results if s}
    pairs = near_pairs(hashes)
    names = sorted({n for a, b, _ in pairs for n in (a, b)})
    print(f"{len(pairs)} near-identical pairs over {len(names)} images; reading their text", flush=True)
    ocr = read_json(OCR)
    run_ocr([files[n] for n in names], ocr)

    twins = []
    sure_pairs: dict[tuple[str, str], float] = {}
    for a, b, dist in pairs:
        la, lb = lines_of(ocr, a), lines_of(ocr, b)
        ea, eb = extra_lines(la, lb), extra_lines(lb, la)
        if not ea and not eb:
            continue  # the same text on both (or none): a plain repeat, which the build already folds together
        twins.append((a, b))
        ra, rb = sizes[a][0] / sizes[a][1], sizes[b][0] / sizes[b][1]
        if abs(ra - rb) / ra <= SURE_RATIO:
            sure_pairs[(a, b)] = diff_outside(files[a], files[b], [x["box"] for x in ea + eb])

    out = []
    for g in groups_of(twins):
        info = {}
        for n in g:
            lang, sure = language(lines_of(ocr, n))
            info[n] = {"lang": lang, "sure": sure, "text": " / ".join(x["text"] for x in lines_of(ocr, n))}
        auto = None
        if len(g) == 2:
            a, b = g
            d = sure_pairs.get((a, b), sure_pairs.get((b, a)))
            blank = [n for n in g if info[n]["lang"] is None]
            texted = [n for n in g if info[n]["lang"] is not None]
            same_tweet = tweet_of(a) == tweet_of(b)
            if same_tweet and d is not None and d <= SURE_DIFF and len(blank) == 1 and info[texted[0]]["sure"]:
                t = texted[0]
                lose = blank[0] if info[t]["lang"] == "en" else t if info[t]["lang"] == "cjk" else None
                if lose:
                    auto = [lose]
        out.append({"key": group_key(g), "artist": parse_name(Path(g[0]).stem)[0], "files": g, "info": info,
                    "auto": auto})
    out.sort(key=lambda x: (x["artist"].lower(), x["files"][0]))
    write_json(TWINS, {"scanned": int(time.time()), "groups": out})
    print(f"{len(out)} groups, {sum(1 for x in out if x['auto'])} decided automatically -> {TWINS.relative_to(REPO)}")


def tweet_of(name: str) -> str:
    return parse_name(Path(name).stem)[1]


def deletions() -> list[str]:
    """Every file the owner's decisions, or else the automatic ones, delete: only a version whose own tweet keeps
    another version of the group, so each tweet in the archive keeps at least one image of the drawing."""
    groups = read_json(TWINS).get("groups", [])
    decided = read_json(DECISIONS)
    out = []
    for g in groups:
        chosen = set(decided.get(g["key"], g["auto"]) or []) & set(g["files"])
        kept = {tweet_of(f) for f in g["files"] if f not in chosen}
        out += [f for f in g["files"] if f in chosen and tweet_of(f) in kept]
    return out


def trash(go: bool) -> None:
    files = stills()
    doomed = [files[n] for n in deletions() if n in files]
    for p in doomed:
        print(p.name)
    if not go:
        print(f"{len(doomed)} files would go to the Trash; rerun with --go to move them")
        return
    for p in doomed:
        subprocess.run(["osascript", "-e", f'tell application "Finder" to delete POSIX file "{p}"'],
                       check=True, capture_output=True)
    print(f"Moved {len(doomed)} files to the Trash")


def read_json(path: Path) -> dict:
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return {}


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    with os.fdopen(fd, "w") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def with_posts(groups: list[dict]) -> list[dict]:
    """The groups with each file's post time (ms, 0 when unknown) and like count (None when never fetched),
    from data/likes.json as it is now, under "posts": {"<file>": {"p": ..., "v": ...}}."""
    likes = read_json(LIKES)
    for g in groups:
        g["posts"] = {}
        for f in g["files"]:
            tweet = parse_name(Path(f).stem)[1]
            g["posts"][f] = {"p": posted_ms(tweet), "v": likes.get(tweet, {}).get("likes") if tweet else None}
    return groups


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("scan")
    t = sub.add_parser("trash")
    t.add_argument("--go", action="store_true", help="move the files to the Trash instead of listing them")
    args = ap.parse_args()
    scan() if args.cmd == "scan" else trash(args.go)


if __name__ == "__main__":
    main()
