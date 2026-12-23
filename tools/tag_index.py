"""The Gallery's Tags menu: which tags it lists, their groups, and each work's tags.

A work's tags are the WD EVA02 tags scored WD_TAG_MIN or more (tools/private/wd_tags.py), plus the general tags of its
Danbooru post when it has one, which people checked. Character tags are left out on purpose.
A tag is listed once MIN_WORKS works have it. Tags on nearly every work say nothing about one, so they are left out too.
"""
from __future__ import annotations

from collections import Counter

from site_paths import WD_TAG_MIN

MIN_WORKS = 50
MAX_SHARE = 0.6  # a tag on more than this share of the works is too common to list
# The archive is all one girl, mostly genderswapped Draco in a Slytherin uniform, so these say nothing about a work.
# Danbooru's posts carry them on nearly every Malfoid work; MAX_SHARE finds the rest of the too-common ones.
OMIT = {"1girl", "school_uniform", "hogwarts_school_uniform", "slytherin", "genderswap", "genderswap_(mtf)"}
KEEP = {"necktie"}  # common, but still a useful clothing filter
# Names written on the work: no use as a filter, and left out without a note.
DROP = {"twitter_username", "artist_name", "character_name", "patreon_username"}

# Groups by the words in a tag, in order: a tag goes to the first group that names it whole, else the first that names
# one of its words, else Other.
GROUPS = [
    ("style", "Style", "comic monochrome greyscale sketch lineart traditional signature watermark artist_name english_text speech_bubble chibi portrait upper_body full_body cowboy_shot close-up border multiple_views dated twitter_username translated 4koma 2koma 3koma realistic cropped letterboxed spoken halftone transparent meme parody animification blurry graphite_(medium) colored_pencil_(medium) marker_(medium) watercolor_(medium) commentary_request english_commentary"),
    ("people", "People", "1girl 2girls 3girls multiple_girls 1boy 2boys multiple_boys solo yuri hetero couple focus genderswap size age difference"),
    ("expression", "Expression", "smile blush closed_eyes one_eye_closed half-closed_eyes rolling_eyes wide-eyed open_mouth closed_mouth mouth tears crying angry frown smirk grin sweat embarrassed surprised :d ;d :o :3 :< :p wink pout sad nose flustered annoyed looking at viewer parted_lips laughing expressionless shaded face scared ^_^ >_< sweatdrop teeth tongue anger vein drooling smug trembling :t @_@ ? ... ! !! ! spoken_ellipsis nervous jealous"),
    ("clothing", "Clothing", "shirt skirt dress uniform necktie tie sweater jacket coat robe cape hat gloves boots shoes footwear socks thighhighs pantyhose legwear leotard swimsuit bikini kimono apron maid collar bow ribbon bra panties underwear lingerie scarf vest sleeves cardigan hood pants shorts glasses earrings jewelry necklace hairband headband ornament costume cosplay suit armor cloak belt choker bowtie cuffs ears fake headwear crown tiara serafuku blazer sailor pleated miniskirt lapels buttons pocket hoodie strap nude naked topless clothes clothing hairclip veil eyewear loafers zettai_ryouiki off_shoulder bare_shoulders two-sided_fabric makeup lipstick"),
    ("body", "Body & hair", "hair eyes breasts bangs ponytail braid twintails lips skin nails fang tail wings horns cleavage navel thighs ass pointy muscular eyelashes mole sidelocks ahoge bun pupils collarbone armpits nipples feet barefoot legs abs nail_polish scar forehead freckles"),
    ("pose", "Pose", "standing sitting lying holding hand hands arms arm kneeling crossed leaning walking running looking from behind above below spread hug kiss pointing waving own reaching carrying dancing eating drinking sleeping reading squatting all fours on back side stomach v head tilt finger fingers legs_up feet_out_of_frame grabbing pov"),
    ("setting", "Setting", "background indoors outdoors sky night day room bed window classroom school castle forest snow rain water beach cloud tree library bedroom city street sunset moon star table chair couch desk wall door floor grass christmas halloween"),
    ("objects", "Objects", "wand book broom cup food phone sword weapon letter bag candle umbrella flower rose card mug bottle plate cake gift box pillow blanket mirror owl cat snake animal bird dog paper pen fruit apple heart sparkle"),
]
# Plain backgrounds say how a work is drawn, so they sit with Style.
STYLE_BACKGROUNDS = {"simple_background", "white_background", "grey_background", "gradient_background", "black_background",
                     "two-tone_background", "transparent_background", "blue_background", "green_background", "pink_background"}
_WHOLE = [(key, set(words.split())) for key, _, words in GROUPS]
_WORDS = [(key, {w for w in words.split() if "_" not in w}) for key, _, words in GROUPS]


def group_of(tag: str) -> str:
    if tag in STYLE_BACKGROUNDS or tag.endswith("_(medium)"):
        return "style"
    for key, whole in _WHOLE:  # whole-tag matches first, so "multiple_girls" beats the word "multiple"
        if tag in whole:
            return key
    words = set(tag.replace("-", "_").split("_"))
    for key, kw in _WORDS:
        if words & kw:
            return key
    return "other"


def work_tags(wd: dict | None, booru_tags: str | None) -> set[str]:
    """One work's tags: its WD tags scored WD_TAG_MIN or more and its Danbooru post's general tags."""
    return {t for t, s in (wd or {}).items() if s >= WD_TAG_MIN} | set((booru_tags or "").split())


def build(items: list[dict], wd: dict[str, dict[str, float]], booru: dict[str, dict]) -> tuple[dict, dict[str, list[int]]]:
    """The Tags menu for these works, and each tagged work's tag numbers (indexes into the menu's "list").

    Counts cover only the given works, so each copy of the site lists only tags its own works have.
    """
    per = {it["f"]: work_tags(wd.get(it["f"]), booru.get(it["f"], {}).get("tags")) for it in items}
    count = Counter(t for ts in per.values() for t in ts)
    tagged = sum(1 for ts in per.values() if ts)

    def common(t: str) -> bool:
        return t not in KEEP and (t in OMIT or count[t] > MAX_SHARE * tagged)

    omitted = sorted((t for t in count if common(t)), key=lambda t: (-count[t], t))
    vocab = sorted((t for t, n in count.items() if n >= MIN_WORKS and not common(t) and t not in DROP), key=lambda t: (-count[t], t))
    index = {t: i for i, t in enumerate(vocab)}
    menu = {
        "groups": [[key, label] for key, label, _ in GROUPS] + [["other", "Other"]],
        "omitted": [t.replace("_", " ") for t in omitted],
        # Each tag's name, group and number of works; the menu shows names with spaces, the address with underscores.
        "list": [[t, group_of(t), count[t]] for t in vocab],
    }
    ids = {f: sorted(index[t] for t in ts if t in index) for f, ts in per.items()}
    return menu, {f: v for f, v in ids.items() if v}


def scores(menu: dict, work_tags: dict[str, list[int]], wd: dict[str, dict[str, float]]) -> dict[str, list[float | None]]:
    """Each work's WD confidence for its tags, in the order of its tag numbers; None where WD has no score for a tag it
    got from Danbooru (the tagger keeps scores from 0.2). Works WD never tagged are left out."""
    names = [t for t, *_ in menu["list"]]
    return {f: [round(wd[f][names[i]], 2) if names[i] in wd[f] else None for i in ids]
            for f, ids in work_tags.items() if f in wd}
