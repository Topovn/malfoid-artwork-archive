#!/usr/bin/env python3
"""Hang the Museum page: the most liked work of each artist (more for those in FRAMES), where it has MIN_LIKES likes or more
or the owner picked it (PICKS).

Reads the like counts in the manifests, so it runs after build_malfoid_gallery.py, and writes, for each copy of the site
(see tools/site_paths.py):
    data/museum.json      {"works": [filenames, most liked first], "loops": [the videos among them and their pages],
                          "spoilers": [those of SPOILERS among them],
                          "pages": {filename: [the other pictures of its post and those of MORE_PAGES, which a visitor turns to]}}
    museum/<file>.webp    each work at a size that holds up on a wall seen from close by
    museum/<file>.mp4     a small silent copy of each video, which plays over and over in its frame: the short ones on
                          the wall, the others once a visitor holds them (docs/js/museum.js decides)
    museum/<file>.wall.mp4  the moment of a video in WALL_CUTS, for the wall ("cuts" in museum.json lists these videos)
The full copy's list also has the hidden artists' works; only the pictures the public copy lacks are kept there, and
tools/serve.py finds the rest in docs/. The H folder's works, lost tweets and the artists in LEFT_OUT never hang. Videos of LONG_VIDEO seconds
or more are left out, as on the home shelves.

3D pictures can only be drawn from the site's own files, so these can't come from the originals on GitHub Releases.
A work whose original is missing keeps the picture it has, else the page shows its thumbnail.

Usage:
    python3 tools/build_museum.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_malfoid_gallery import ANIMATED_EXTS, LOST_DIR, MAIN_SRC, VIDEO_EXTS, video_frame, video_seconds  # noqa: E402
from manifest import read_items  # noqa: E402
from site_paths import FULL_SITE, PUBLIC_SITE  # noqa: E402

MIN_LIKES = 100_000
LEFT_OUT = {"qiandaiyiyu", "yosio_re", "yujacha24", "zirraunlimited"}  # lowercase handles the owner keeps off the walls
FRAMES = {"kurenaizv2": 6, "masoq095": 5, "vanillanighttt": 2, "yunayuispink": 2}  # lowercase handle -> how many works the owner hangs; one for everyone else
# Works with fewer likes that the owner hangs anyway, each the first picture of its post.
PICKS = {
    "Grin2702-2107563000630743495-01.jpg",
    "manapilyo-2106285931158528069-01.jpg",
    "mom_ongi-2105900312544608362-01.jpg",
    "osc_argos-2105750415178379763-01.mp4",
    "O2H2_OH4-2107368116720468023-01.jpg",
    "cheshirrrrrko-2110757960817442840-01.jpg",
    "caitaron-2107068753657954808-01.jpg",
    "tentenchan2525-2107753892276850965-01.jpg",
    "tokkyusan-2106756383106564542-01.jpg",
    "Ni7NiA7-2106095294459080736-01.jpg",
    "tsukiguke-2106044034120831080-01.mp4",
    "basedbinkie-2106004696939078030-01.jpg",
    "hallow_leaf-2105950990516273231-01.jpg",
    "Sco_ttie-2109567168077799496-01.jpg",
    "gichi_kanda-2106340895075524672-01.jpg",
    "ship_o_man1015-2105930888064430381-01.jpg",
    "OrangTheMan-2105810493151879525-01.jpg",
    "Laizent_7011-2106635149936836791-01.jpg",
    "DANCHUKKEY-2105593854951043334-01.jpg",
    "lianbiglian-2109437996378575357-01.jpg",
    "nitekidoe-2108202326586687990-01.jpg",
    "FeintHeart721-2108210344011403545-01.jpg",
    "rinrihime-2107619960268771561-01.jpg",
    "KKato_66-2107078361046552589-01.jpg",
    "eNuNu_7e-2108816472944570661-01.jpg",
    "mawsteryowda_-2105578100939763824-01.jpg",
    "0202ase-2106274298918846751-01.jpg",
    "wgtmy_-2106408561157062673-01.jpg",
    "avi_onion-2108279863643906064-01.jpg",
    "RikuJe-2108497643802694133-01.jpg",
    "T1kosewad78-2107256540709409133-01.jpg",
    "ArtOfOpal-2107913634114388445-01.jpg",
    "95Hoody-2108890291994337695-01.jpg",
    "MaroonR19-2105559347602563297-01.jpg",
    "AidiaChronel-2105686111737774160-01.jpg",
    "ZION_TOEY-2104686180038271433-01.jpg",
    "norito_a-2105946646374924768-01.jpg",
    "lattekoi5252-2106745727179165957-01.jpg",
    "kivonotbabu-2104961157945770203-01.jpg",
    "SNovelite-2110810397347569836-01.jpg",
    "kenpai_arts-2107188213702181081-01.jpg",
    "vampitellanine-2106790243563348287-01.jpg",
    "Sachi_Hwa-2106049172092908004-01.jpg",
    "shiki1125-2106010940303163645-01.jpg",
    "yayl_xyd-2105725605589500179-01.jpg",
    "HimeHinghoi-2105356083963515083-01.jpg",
    "ZetaVisualWorks-2105083377183514995-01.jpg",
    "usedgov-2115069815505203483-01.jpg",
    "Westes_-2107177237082526162-01.jpg",
    "Vitaminechan-2105746480937971825-01.jpg",
    "himago000-2106365964673798385-01.jpg",
    "Mg991998-2110037044345106629-01.jpg",
    "LiLi_C1228-2108420577258315795-01.jpg",
    "gekkoshuchu-2105678618496250280-01.jpg",
    "flochiz-2111079783392256022-01.mp4",
    "tomatoketchup96-2105823197157527951-01.jpg",
    "Sesield-2107634180800790901-01.jpg",
    "tktktktknoko-2106481429890884083-01.jpg",
    "yutkiho_-2109960588906348622-01.jpg",
    "io_lleu-2111863597810991112-01.mp4",
    "MaxVines4-2106430716322214241-01.jpg",
    "DasPreKuu-2108088113239052389-01.jpg",
}
# Hung blurred, as a spoiler, until a visitor takes them off the wall.
SPOILERS = {"basedbinkie-2106004696939078030-01.jpg", "OrangTheMan-2105810493151879525-01.jpg"}
# Hung picture -> pictures of the artist's other posts the owner adds to its pages, after those of its own post.
# They get no frame of their own.
MORE_PAGES = {"yunayuispink-2106879066737627403-01.png": ["yunayuispink-2107018089489719625-01.png"],
              "ArtOfOpal-2107913634114388445-01.jpg": ["ArtOfOpal-2107913637734371496-01.jpg"]}
# Picture that earned a frame -> the pictures that hang there instead, of a corrected repost or of a story that starts in an
# earlier post, the first on the wall and the others as its only pages. The frame keeps its place by the first post's likes.
STAND_INS = {"vanillanighttt-2107604688208339192-01.jpg": ["vanillanighttt-2108873856823992416-01.jpg",
                                                           "vanillanighttt-2108873856823992416-02.jpg"],
             "rinrihime-2107619960268771561-01.jpg": ["rinrihime-2107530307427877164-01.jpg",
                                                      "rinrihime-2107619960268771561-01.jpg"]}
# Video -> (first frame, frames) of the moment that plays over and over on the wall; the full video plays in the hand.
# harikyon_DZS also posted this moment alone as a portrait GIF (2108913303313436735). The video opens with the same
# drawings, so the cut comes from there and fits the video's frame.
WALL_CUTS = {"harikyon_DZS-2108616639994331400-01.mp4": (4, 19)}
CUT_ROUNDS = 10  # times the moment repeats in its file, so the player starts over less often
LONG_VIDEO = 30  # seconds, as in docs/js/state.js
MAX_SIDE = 2000  # a held picture fills a phone's or a 4K screen
LOOP_SIDE = 960
QUALITY = 82


def museum_works(items: list[dict], stand_ins: dict[str, list[str]] = STAND_INS) -> list[str]:
    """Filenames of the most liked work of each artist, or as many as FRAMES gives them, and of PICKS, most liked first.

    A tweet stands for its first image, or for the one in STAND_INS while that is on the site.
    """
    paged = {f for more in MORE_PAGES.values() for f in more}
    tweets: dict[str, dict] = {}
    for it in items:
        if ((it.get("v") or 0) < MIN_LIKES and it["f"] not in PICKS) or not it["t"] or it.get("j") or it.get("l"):
            continue
        if it.get("s", 0) >= LONG_VIDEO or it["a"].lower() in LEFT_OUT or it["f"] in paged:
            continue
        if it["t"] not in tweets or it["i"] < tweets[it["t"]]["i"]:
            tweets[it["t"]] = it
    there = {it["f"] for it in items}
    works: list[str] = []
    hung: Counter[str] = Counter()
    for it in sorted(tweets.values(), key=lambda it: (-(it.get("v") or 0), it["f"])):
        artist = it["a"].lower()
        if it["f"] in PICKS or hung[artist] < FRAMES.get(artist, 1):
            hung[artist] += 1
            stand_in = stand_ins.get(it["f"], [it["f"]])[0]
            works.append(stand_in if stand_in in there else it["f"])
    return works


def museum_pages(items: list[dict], works: list[str], extra: dict[str, list[str]] = MORE_PAGES,
                 stand_ins: dict[str, list[str]] = STAND_INS) -> dict[str, list[str]]:
    """The other pictures and short videos of each hung picture's tweet, in order, then its extra ones. A hung video has no pages.

    A stand-in brings only the pictures listed with it.
    """
    def still(it: dict) -> bool:
        return it["x"].lower() not in ANIMATED_EXTS and "j" not in it

    hung = {it["t"]: it["f"] for it in items if it["f"] in set(works) and it.get("t") and still(it)}
    pages: dict[str, list[str]] = {}
    for it in sorted(items, key=lambda it: it.get("i") or 0):
        first = hung.get(it.get("t"))
        if first and it["f"] != first and "j" not in it and it.get("s", 0) < LONG_VIDEO:
            pages.setdefault(first, []).append(it["f"])
    there = {it["f"] for it in items}
    for first, *more in stand_ins.values():
        pages[first] = [f for f in more if f in there]
    for first, more in extra.items():
        if more := [f for f in more if f in there]:
            pages.setdefault(first, []).extend(more)
    return {f: pages[f] for f in works if pages.get(f)}


def make_picture(src: Path, dst: Path) -> None:
    if src.suffix.lower().lstrip(".") in VIDEO_EXTS:
        with tempfile.TemporaryDirectory() as tmp:
            source = video_frame(str(src), Path(tmp) / "frame.png", video_seconds(str(src)))
    else:
        source = Image.open(src)
    with source as im:
        im = ImageOps.exif_transpose(im)
        im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
        if im.mode == "RGBA":
            im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im).convert("RGB")
        im.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
        tmp_file = dst.with_name(dst.name + ".tmp")
        im.save(tmp_file, "WEBP", quality=QUALITY, method=6)
    os.replace(tmp_file, dst)


def make_loop(src: Path, dst: Path, cut: tuple[int, int] | None = None) -> None:
    tmp_file = dst.with_name(dst.name + ".tmp")
    size = f"scale='min({LOOP_SIDE},iw)':'min({LOOP_SIDE},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"
    if cut:
        first, count = cut
        size = f"trim=start_frame={first}:end_frame={first + count},setpts=PTS-STARTPTS,loop={CUT_ROUNDS - 1}:{count},{size}"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-an", "-vf", size, "-c:v", "libx264", "-crf", "23",
                    "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-f", "mp4", str(tmp_file)], check=True)
    os.replace(tmp_file, dst)


def hang(folder: Path, works: list[str]) -> list[str]:
    """Make the folder hold the pictures and loops of exactly these works, remaking those whose original changed.
    Returns the works that loop."""
    loops = []
    folder.mkdir(parents=True, exist_ok=True)
    for f in works:
        dst = folder / f"{f}.webp"
        src = next((p for p in (MAIN_SRC / f, MAIN_SRC / LOST_DIR / f) if p.is_file()), None)
        if src is None:
            if not dst.exists():
                print(f"  {f}: the original isn't in {MAIN_SRC.name}/, so the Museum shows its thumbnail")
        elif not dst.exists() or dst.stat().st_mtime < src.stat().st_mtime:
            make_picture(src, dst)
        if Path(f).suffix.lower().lstrip(".") not in ANIMATED_EXTS:
            continue
        loop = folder / f"{f}.mp4"
        if src is not None and video_seconds(str(src)):
            if not loop.exists() or loop.stat().st_mtime < src.stat().st_mtime:
                make_loop(src, loop)
            loops.append(f)
        elif src is None and loop.exists():
            loops.append(f)
        cut = folder / f"{f}.wall.mp4"
        if f in WALL_CUTS and src is not None and (not cut.exists() or cut.stat().st_mtime < src.stat().st_mtime):
            make_loop(src, cut, WALL_CUTS[f])
    wanted = {f"{f}.webp" for f in works} | {f"{f}.mp4" for f in loops} | {f"{f}.wall.mp4" for f in loops if f in WALL_CUTS}
    for p in [*folder.glob("*.webp"), *folder.glob("*.mp4")]:
        if p.name not in wanted:
            p.unlink()
    return loops


def write_list(site: Path, works: list[str], loops: list[str], pages: dict[str, list[str]]) -> None:
    cuts = [f for f in loops if f in WALL_CUTS]
    spoilers = [f for f in works if f in SPOILERS]
    (site / "data" / "museum.json").write_text(json.dumps({"works": works, "loops": loops, "cuts": cuts, "spoilers": spoilers, "pages": pages}, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> int:
    items = read_items(PUBLIC_SITE / "data" / "manifest.json")
    public = museum_works(items)
    pages = museum_pages(items, public)
    shown = [*public, *(f for more in pages.values() for f in more)]
    loops = hang(PUBLIC_SITE / "museum", shown)
    write_list(PUBLIC_SITE, public, loops, pages)
    print(f"Hung {len(public)} works in the Museum, {len(pages)} of them with more pages.")
    if (FULL_SITE / "data" / "manifest.json").exists():
        items = read_items(FULL_SITE / "data" / "manifest.json")
        full = museum_works(items)
        pages = museum_pages(items, full)
        extra = [f for f in [*full, *(f for more in pages.values() for f in more)] if f not in set(shown)]
        all_loops = {*loops, *hang(FULL_SITE / "museum", extra)}
        write_list(FULL_SITE, full, [f for f in [*full, *(f for more in pages.values() for f in more)] if f in all_loops], pages)
        print(f"The full copy hangs {len(set(full) - set(public))} works by hidden artists or hidden from visitors.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
