#!/usr/bin/env python3
"""Find the doodles (rkgk) among the Malfoid folder's still images, for the Doodle tag.

A work is a doodle when, in order:
  1. its post text calls it one (rkgk, doodle, sketch, 落書き, 낙서, 涂鸦, ...): the artist's word beats everything,
     except that when the owner marks some of the post's images as doodles ("+ some sketches" after a finished
     piece), the words cover only those, and the owner's "art" marks hold for the rest;
  2. the owner marked it, in data/doodles.json ("doodle" and "art" lists of filenames);
  3. its artist never draws doodles (NOT_DOODLE_ARTISTS), or only doodles (DOODLE_ARTISTS);
  4. it has no colors and the doodle classifier says its linework is rough, or the WD EVA02 tagger tags it
     sketch or lineart (WD_DOODLE_TAGS).

Only the top of Malfoid/ and its _LostTweets/ are scanned; the H folder never gets the tag.
Two measurements are cached per file in data/doodle_features.json, so reruns only measure new works:
  - colored: the share of pixels with clear color, from a small copy of the image;
  - for colorless works, an image embedding from the WD EVA02 tagger (dghs-imgutils, run locally), kept in
    data/private/doodle_embeddings.npz.
Each run then trains the classifier (logistic regression on the standardized embeddings) from the colorless doodles the rules
and marks name, against the colorless works marked "art" or ruled out, and scores every colorless work:
  - "score": the classifier's doodle probability, written once there are enough marked non-doodles to train on;
    the build tags a colorless work at SCORE_MIN or more;
  - "rank": the same probability, or before then, one learned against all unmarked colorless works; it only
    orders the picker (tools/serve.py, /doodle-picker), where the owner marks the likeliest ones first.
Run it with the project environment, which has the tagger (see tools/requirements-comics.txt).

Usage:
    .venv/bin/python tools/detect_doodles.py            # measure new works and retrain
    .venv/bin/python tools/detect_doodles.py --report   # also print how the classifier does on the marks
"""

from __future__ import annotations

import argparse
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from site_paths import HARVEST_ROOT, wd_tagged  # noqa: E402
from caches import read_cache, write_cache  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
DATA = REPO / "data"
FEATURES = DATA / "doodle_features.json"
DECISIONS = DATA / "doodles.json"
GROUPS = ("doodle", "art")
EMBEDDINGS = DATA / "private" / "doodle_embeddings.npz"
SOURCES = [HARVEST_ROOT / "Malfoid", HARVEST_ROOT / "Malfoid" / "_LostTweets"]
STILL_EXTS = {"jpg", "jpeg", "png", "webp"}
# Bump when the color measurement changes, so every work is measured again.
COLOR_VERSION = 1
EMBED_MODEL = "EVA02_Large"

COLOR_SIDE = 256  # long side the color measurement runs at
CHROMA_MIN = 40  # a pixel whose channels differ by this much has clear color
COLORLESS_MAX = 0.005  # share of colored pixels a colorless work may have (a stray dot, a tinted paper scan)
SCORE_MIN = 0.5
MIN_MARKED_ART = 300  # marked colorless non-doodles needed before the classifier tags anything (at 114 it tagged clean comic pages)

# Post texts that call the work a doodle. Not inside a word, a handle or a link, so @Sketchie71 and
# x.com/Sketchie71 don't count.
DOODLE_TEXT = re.compile(r"(?<![@/_a-z0-9])(?:rkgk|doodl|sketch)|落書|らくがき|ラクガキ|スケッチ|낙서|涂鸦|塗鴉", re.I)
# Artists (saved handle, lowercase) whose every work is a doodle, and whose works never are, whatever the post says.
DOODLE_ARTISTS = {"ashitagawa_hrak"}
NOT_DOODLE_ARTISTS = {
    "sachi_hwa", "ni7nia7", "kagawaraifu", "xgd1xgd", "fukei_mono", "ccat0915", "strittposter", "sketchie71",
    "ashaoguant60501", "schwannitysan", "starbind_s", "psp3dass",
}


# ---------- the decision ----------

def colorless(feats: dict | None) -> bool:
    return bool(feats) and feats.get("colored", 1) < COLORLESS_MAX


def called_doodle(text: str | None) -> bool:
    """Whether the post text calls the work a doodle."""
    return bool(text and DOODLE_TEXT.search(text))


def artist_says(name: str, text: str | None, decisions: dict) -> bool:
    """Whether the artist's own words make this image a doodle: the post calls it one, and the owner hasn't
    narrowed the words to other images of the post (marked this one "art" and another of the post "doodle")."""
    if not called_doodle(text):
        return False
    if name not in decisions.get("art", []):
        return True
    post = name.rsplit("-", 1)[0] + "-"  # "handle-tweet-": the post's other images share it
    return not any(f.startswith(post) for f in decisions.get("doodle", []))


def ruling(handle: str, text: str | None) -> bool | None:
    """What the post-text and artist rules say about a work: a doodle, not one, or None when they don't say."""
    if called_doodle(text):
        return True
    if handle.lower() in NOT_DOODLE_ARTISTS:
        return False
    if handle.lower() in DOODLE_ARTISTS:
        return True
    return None


DISPUTE = 0.2  # how far from the owner's mark the classifier's score must be to put the mark up for review


def disputed(name: str, feats: dict | None, decisions: dict) -> bool:
    """Whether the classifier strongly disagrees with the owner's mark on a work (the picker's review)."""
    score = (feats or {}).get("score")
    if score is None:
        return False
    if name in decisions.get("doodle", []):
        return score < DISPUTE
    return name in decisions.get("art", []) and score > 1 - DISPUTE


# WD EVA02 tags that make a work a doodle when the classifier doesn't.
WD_DOODLE_TAGS = {"sketch", "lineart"}


def is_doodle(name: str, handle: str, text: str | None, feats: dict | None, decisions: dict,
              tags: dict | None = None) -> bool:
    """Whether a scanned work is a doodle. Works the detector never scanned (the H folder's) never are."""
    if not feats:
        return False
    if artist_says(name, text, decisions):
        return True
    if name in decisions.get("doodle", []):
        return True
    if name in decisions.get("art", []):
        return False
    if (ruled := ruling(handle, text)) is not None:
        return ruled
    return (colorless(feats) and feats.get("score", 0) >= SCORE_MIN) or wd_tagged(tags, WD_DOODLE_TAGS)


# ---------- measurement ----------

def measure_color(path: str) -> tuple[str, dict]:
    import numpy as np
    from PIL import Image, ImageOps

    name = Path(path).name
    try:
        with Image.open(path) as im:
            im.draft("RGB", (COLOR_SIDE, COLOR_SIDE))
            im = ImageOps.exif_transpose(im)
            if im.mode in ("RGBA", "LA", "P", "PA"):
                im = im.convert("RGBA")
                bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
                im = Image.alpha_composite(bg, im)
            im = im.convert("RGB")
            im.thumbnail((COLOR_SIDE, COLOR_SIDE))
            a = np.asarray(im, dtype=np.int16)
        chroma = a.max(-1) - a.min(-1)
        return name, {"colored": round(float((chroma > CHROMA_MIN).mean()), 4), "v": COLOR_VERSION}
    except Exception as e:  # a broken file shouldn't stop the run
        return name, {"error": str(e)[:200], "v": COLOR_VERSION}


def embed(path: Path):
    import numpy as np
    from imgutils.tagging import get_wd14_tags

    vec = np.asarray(get_wd14_tags(str(path), model_name=EMBED_MODEL, fmt="embedding"), dtype=np.float32)
    return (vec / (np.linalg.norm(vec) or 1)).astype(np.float16)


def load_embeddings() -> dict:
    import numpy as np

    if not EMBEDDINGS.exists():
        return {}
    with np.load(EMBEDDINGS) as npz:
        return {k: npz[k] for k in npz.files}


def save_embeddings(vecs: dict) -> None:
    import numpy as np

    EMBEDDINGS.parent.mkdir(parents=True, exist_ok=True)
    tmp = EMBEDDINGS.with_suffix(".tmp.npz")
    np.savez(tmp, **vecs)
    tmp.replace(EMBEDDINGS)


# ---------- training ----------

def new_classifier():
    """Logistic regression on standardized embeddings, strongly regularized: it cross-checked best on the owner's
    marks (88%, against 86% unscaled); a comic tag and the post's image count as extra inputs didn't help."""
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    return make_pipeline(StandardScaler(), LogisticRegression(C=0.01, class_weight="balanced", max_iter=4000))


def train_and_score(feats: dict, vecs: dict, decisions: dict, texts: dict, report: bool) -> dict:
    """Fit the classifier on the marked and ruled colorless works and score every colorless one.
    Returns {"doodles", "marked_art", "trained"} counts for the summary."""
    import numpy as np
    from sklearn.model_selection import StratifiedKFold, cross_val_predict

    marked_doodle, marked_art = set(decisions.get("doodle", [])), set(decisions.get("art", []))
    names = sorted(n for n, f in feats.items() if colorless(f) and n in vecs)
    for f in feats.values():
        f.pop("score", None)
        f.pop("rank", None)
    if not names:
        return {"doodles": 0, "marked_art": 0, "trained": False}

    def label(name: str) -> int | None:
        handle, tweet = split_name(name)
        text = (texts.get(tweet) or {}).get("text")
        if artist_says(name, text, decisions):
            return 1
        if name in marked_art:
            return 0
        if name in marked_doodle:
            return 1
        ruled = ruling(handle, text)
        return None if ruled is None else int(ruled)

    labels = {n: label(n) for n in names}
    pos = [n for n in names if labels[n] == 1]
    neg = [n for n in names if labels[n] == 0]
    trained = len(neg) >= MIN_MARKED_ART and len(pos) >= MIN_MARKED_ART
    # Before there are enough marked non-doodles, every unmarked colorless work stands in for them: most aren't
    # doodles, so the ones that still score high are the likeliest, which is all the picker's order needs.
    train = pos + (neg if trained else [n for n in names if labels[n] != 1])
    if len(pos) < 2 or len(train) == len(pos):
        return {"doodles": len(pos), "marked_art": len(neg), "trained": False}
    x = np.stack([vecs[n].astype(np.float32) for n in train])
    y = np.array([1 if labels[n] == 1 else 0 for n in train])
    model = new_classifier().fit(x, y)
    probs = model.predict_proba(np.stack([vecs[n].astype(np.float32) for n in names]))[:, 1]
    for n, p in zip(names, probs):
        feats[n]["rank"] = round(float(p), 3)
        if trained:
            feats[n]["score"] = round(float(p), 3)

    if report and trained:
        folds = StratifiedKFold(5, shuffle=True, random_state=0)  # the works are in artist order; mix them
        held = cross_val_predict(new_classifier(), x, y, cv=folds, method="predict_proba")[:, 1]
        right = sum((p >= SCORE_MIN) == bool(t) for p, t in zip(held, y))
        print(f"Cross-checked on the marks: {right}/{len(y)} right ({right / len(y):.0%}).")
        for n, p, t in sorted(zip(train, held, y), key=lambda r: -abs(r[1] - r[2]))[:15]:
            if (p >= SCORE_MIN) != bool(t):
                print(f"  {'doodle' if t else 'art':6} scored {p:.2f}  {n}")
    return {"doodles": len(pos), "marked_art": len(neg), "trained": trained}


def split_name(name: str) -> tuple[str, str]:
    """(saved handle, tweet ID) of a file name, through the build's own parser."""
    from build_malfoid_gallery import parse_name

    handle, tweet, _ = parse_name(name.rsplit(".", 1)[0])
    return handle, tweet


# ---------- run ----------

def still_files() -> list[Path]:
    files = []
    for folder in SOURCES:
        if folder.is_dir():
            files += [p for p in folder.iterdir() if p.is_file() and p.suffix[1:].lower() in STILL_EXTS]
    return sorted(files)


def save_features(feats: dict) -> None:
    write_cache(FEATURES, feats, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true", help="print how the classifier does on the marks")
    ap.add_argument("--workers", type=int, default=6, help="processes measuring colors at once (default 6)")
    args = ap.parse_args()

    files = still_files()
    names = {p.name for p in files}
    cache = read_cache(FEATURES)
    feats = {n: f for n, f in cache.items() if n in names}  # works gone from the folder drop out
    todo = [p for p in files if feats.get(p.name, {}).get("v") != COLOR_VERSION]
    print(f"{len(files)} still images, {len(todo)} to measure for color.", flush=True)
    if todo:
        with ProcessPoolExecutor(max_workers=args.workers) as pool:
            for name, f in pool.map(measure_color, [str(p) for p in todo], chunksize=32):
                feats[name] = f
        save_features(feats)

    vecs = {n: v for n, v in load_embeddings().items() if n in names}
    by_name = {p.name: p for p in files}
    todo = [n for n, f in sorted(feats.items()) if colorless(f) and n not in vecs]
    print(f"{sum(colorless(f) for f in feats.values())} colorless, {len(todo)} to embed.", flush=True)
    for i, n in enumerate(todo, 1):
        try:
            vecs[n] = embed(by_name[n])
        except Exception as e:  # a broken file shouldn't stop the run
            print(f"  failed: {n}: {e}", flush=True)
        if i % 100 == 0 or i == len(todo):
            save_embeddings(vecs)
            print(f"  embedded {i}/{len(todo)}", flush=True)
    if not todo:
        save_embeddings(vecs)  # drops the embeddings of works gone from the folder

    decisions = read_cache(DECISIONS, groups=GROUPS)
    if not DECISIONS.exists():  # the sync commits this file, so it exists before the owner's first mark
        write_cache(DECISIONS, {g: [] for g in GROUPS}, groups=GROUPS, indent=1)
    texts = read_cache(DATA / "texts.json")
    summary = train_and_score(feats, vecs, decisions, texts, args.report)
    save_features(feats)
    tagged = 0
    for n, f in feats.items():
        handle, tweet = split_name(n)
        tagged += is_doodle(n, handle, (texts.get(tweet) or {}).get("text"), f, decisions)
    state = "trained" if summary["trained"] else f"waiting for {MIN_MARKED_ART} marked non-doodles"
    print(f"Classifier {state}: {summary['doodles']} colorless doodles, {summary['marked_art']} marked art.")
    print(f"{tagged} works tagged Doodle.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
