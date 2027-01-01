#!/usr/bin/env python3
"""Build docs/data/world.json, the country shapes of the Heatmap page, from Natural Earth's public-domain map.

Download ne_50m_admin_0_countries.geojson (https://github.com/nvkelso/natural-earth-vector, folder geojson/) and pass
its path. Only needed again to change the shapes or the names below.

The shapes are drawn in the Patterson projection, a flat map with straight north-south lines that stretches the far north
less than Mercator's, on a map WIDTH wide with a margin of PAD. The map is cut through the Bering Strait, so Russia is whole.
Each country has "n", its name on the page; "d", its SVG path; "r", the regions X may name that hold it;
"x", the other names X gives it, if any; "f", the code of its flag (docs/flags/, see tools/build_flags.py); and "c", the point to mark with a dot, for countries too small to see.
"zoom" holds the part of the map that shows each region, as [x, y, width, height].

Usage:
    python3 tools/build_world.py <ne_50m_admin_0_countries.geojson>
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "docs" / "data" / "world.json"
WIDTH = 1000
PAD = 14
CUT = -171  # the longitude of the map's left and right edges; land lies wholly on the side that holds its middle
TOLERANCE = 0.2  # how far a simplified outline may stray, in map units
MIN_RING = 0.3  # islands with a smaller area are left out, unless they are the country's largest
DOT_UNDER = 8  # a country whose largest piece has a smaller area gets a dot
LEFT_OUT = {"Antarctica"}
# Natural Earth's name -> the page's.
NAMES = {
    "Republic of Korea": "South Korea", "Dem. Rep. Korea": "North Korea", "Russian Federation": "Russia",
    "Lao PDR": "Laos", "Brunei Darussalam": "Brunei", "Czech Republic": "Czechia", "Kingdom of eSwatini": "Eswatini",
    "Republic of Cabo Verde": "Cape Verde", "The Gambia": "Gambia", "Faeroe Islands": "Faroe Islands",
    "Falkland Islands / Malvinas": "Falkland Islands", "Federated States of Micronesia": "Micronesia",
    "São Tomé and Principe": "São Tomé and Príncipe",
}
# The page's name -> the other names X uses.
X_NAMES = {
    "South Korea": ["Korea", "Republic of Korea", "Korea, Republic of"], "Vietnam": ["Viet Nam"],
    "Russia": ["Russian Federation"], "Turkey": ["Türkiye", "Turkiye"], "Czechia": ["Czech Republic"],
    "Laos": ["Lao People's Democratic Republic"], "Macao": ["Macau"], "Brunei": ["Brunei Darussalam"],
    "Côte d'Ivoire": ["Ivory Coast", "Cote d'Ivoire"], "Palestine": ["State of Palestine"],
    "Syria": ["Syrian Arab Republic"], "Moldova": ["Republic of Moldova"], "Curaçao": ["Curacao"],
    "Myanmar": ["Burma"], "Cape Verde": ["Cabo Verde"],
}

# Parts of France that X lists as places of their own: name -> (a box around it as west, south, east, north; its regions).
OVERSEAS = {
    "Réunion": ((55, -22, 56, -20), ["Africa"]),
    "Mayotte": ((44, -14, 46, -12), ["Africa"]),
    "Martinique": ((-61.3, 14.3, -60.7, 15), ["Caribbean", "North America"]),
    "Guadeloupe": ((-62, 15.8, -60.9, 16.6), ["Caribbean", "North America"]),
    "French Guiana": ((-55, 2, -51, 6), ["South America"]),
}
OVERSEAS_CODES = {"Réunion": "re", "Mayotte": "yt", "Martinique": "mq", "Guadeloupe": "gp", "French Guiana": "gf"}
# X's regions -> the Natural Earth property that names their countries, and its value.
REGIONS = {
    "Africa": ("REGION_UN", "Africa"), "Asia": ("REGION_UN", "Asia"), "Europe": ("REGION_UN", "Europe"),
    "Oceania": ("REGION_UN", "Oceania"), "North America": ("CONTINENT", "North America"),
    "South America": ("CONTINENT", "South America"), "Central America": ("SUBREGION", "Central America"),
    "Caribbean": ("SUBREGION", "Caribbean"), "Australasia": ("SUBREGION", "Australia and New Zealand"),
    "East Asia": ("SUBREGION", "Eastern Asia"), "Southeast Asia": ("SUBREGION", "South-Eastern Asia"),
    "South Asia": ("SUBREGION", "Southern Asia"), "Central Asia": ("SUBREGION", "Central Asia"),
    "West Asia": ("SUBREGION", "Western Asia"), "North Africa": ("SUBREGION", "Northern Africa"),
}
# X's region for the countries of the UN's Eastern Europe outside the EU.
NON_EU_EAST = ("Eastern Europe (Non-EU)", {"Belarus", "Moldova", "Russian Federation", "Ukraine"})

# What the map shows when it zooms to a region, as west, south, east, north. Drawn by hand: the outlines reach too far,
# since Europe's hold all of Russia and North America's Hawaii.
ZOOMS = {
    "Africa": (-20, -36, 52, 38), "Asia": (25, -11, 146, 56), "Europe": (-25, 35, 45, 71),
    "Oceania": (112, -48, 180, 20), "North America": (-165, 7, -52, 72), "South America": (-82, -56, -34, 13),
    "Central America": (-118, 6, -76, 33), "Caribbean": (-86, 9, -59, 28), "Australasia": (112, -48, 179, -9),
    "East Asia": (73, 18, 146, 54), "Southeast Asia": (92, -11, 141, 29), "South Asia": (60, -1, 98, 39),
    "Central Asia": (46, 35, 88, 56), "West Asia": (25, 12, 64, 44), "North Africa": (-18, 15, 38, 38),
    "Eastern Europe (Non-EU)": (22, 40, 62, 70),
}


def regions(props: dict) -> list[str]:
    """The regions X may name that hold a country (its Natural Earth properties)."""
    found = [name for name, (key, value) in REGIONS.items() if props[key] == value]
    return found + [NON_EU_EAST[0]] * (props["NAME_LONG"] in NON_EU_EAST[1])


def split_overseas(polygons: list) -> tuple[list, dict[str, list]]:
    """France's polygons without its OVERSEAS parts, and those parts' own."""
    rest, parts = [], {name: [] for name in OVERSEAS}
    for polygon in polygons:
        lons, lats = zip(*(p[:2] for p in polygon[0]))
        name = next((n for n, ((w, s, e, north), _) in OVERSEAS.items()
                     if w <= min(lons) and max(lons) <= e and s <= min(lats) and max(lats) <= north), None)
        (parts[name] if name else rest).append(polygon)
    missing = [name for name, found in parts.items() if not found]
    if missing:
        sys.exit(f"No shape for {', '.join(missing)}: check the boxes in OVERSEAS.")
    return rest, parts


def project(lon: float, lat: float) -> tuple[float, float]:
    """Patterson (Patterson, Šavrič and Jenny, 2014), x from the map's left edge and y pointing down."""
    t = math.radians(lat)
    t2 = t * t
    return math.radians(lon - CUT), -t * (1.0148 + t2 * t2 * (0.23185 + t2 * (-0.14499 + t2 * 0.02406)))


def seam_last(ring: list, east: bool) -> tuple[list, list] | None:
    """A ring's points off the 180th meridian and its run of points on it, in order; None unless it has such a run."""
    points = [p[:2] for p in ring[:-1]]
    on = [abs(p[0] - (180 if east else -180)) < 1e-3 for p in points]
    if sum(on) < 2 or all(on):
        return None
    start = next(i for i in range(len(points)) if on[i - 1] and not on[i])
    points, on = points[start:] + points[:start], on[start:] + on[:start]
    first = on.index(True)
    return (points[:first], points[first:]) if all(on[first:]) else None


def make_whole(rings: list) -> list:
    """A country's rings, with land that the 180th meridian splits joined again, on longitudes from CUT on."""
    rings = list(rings)
    for a in [r for r in rings if seam_last(r, True)]:
        land, seam = seam_last(a, True)
        for b in rings:
            other = seam_last(b, False)
            if other and abs(other[1][0][1] - seam[-1][1]) < 0.01 and abs(other[1][-1][1] - seam[0][1]) < 0.01:
                joined = [*land, seam[0], *([lon + 360, lat] for lon, lat in other[0]), seam[-1]]
                rings = [r for r in rings if r is not a and r is not b] + [[*joined, joined[0]]]
                break
    out = []
    for ring in rings:
        lons = [p[0] for p in ring]
        turn = 360 if (min(lons) + max(lons)) / 2 < CUT else 0
        out.append([(p[0] + turn, p[1]) for p in ring])
    return out


def simplify(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Douglas-Peucker, without recursion."""
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = points[a], points[b]
        length = math.hypot(bx - ax, by - ay)
        far, at = TOLERANCE, None
        for i in range(a + 1, b):
            px, py = points[i]
            off = (abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length if length
                   else math.hypot(px - ax, py - ay))
            if off > far:
                far, at = off, i
        if at is not None:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [points[i] for i in sorted(keep)]


def area_and_center(ring: list[tuple[float, float]]) -> tuple[float, tuple[float, float]]:
    twice = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        cross = x0 * y1 - x1 * y0
        twice += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if not twice:
        return 0.0, ring[0]
    return abs(twice) / 2, (cx / (3 * twice), cy / (3 * twice))


def main() -> int:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    features = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))["features"]
    features = [f for f in features if f["properties"]["NAME_LONG"] not in LEFT_OUT]
    scale = (WIDTH - 2 * PAD) / (2 * math.pi)

    outlines = []  # (name, code, regions, polygons)
    for f in features:
        g, name = f["geometry"], f["properties"]["NAME_LONG"]
        polygons = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        if name == "France":
            polygons, parts = split_overseas(polygons)
            outlines += [(part, OVERSEAS_CODES[part], OVERSEAS[part][1], own) for part, own in parts.items()]
        outlines.append((name, f["properties"]["ISO_A2_EH"].lower(), regions(f["properties"]), polygons))

    shapes = []
    top, bottom = math.inf, -math.inf
    for name, code, within, polygons in outlines:
        rings = []
        for ring in make_whole([ring for polygon in polygons for ring in polygon]):
            points = [(x * scale + PAD, y * scale) for x, y in (project(*p) for p in ring)]
            rings.append((*area_and_center(points), points))
        rings.sort(key=lambda r: -r[0])
        rings = [r for i, r in enumerate(rings) if i == 0 or r[0] >= MIN_RING]
        top = min(top, *(y for r in rings for _, y in r[2]))
        bottom = max(bottom, *(y for r in rings for _, y in r[2]))
        shapes.append((name, code, within, rings))

    top -= PAD

    countries = []
    for name, code, within, rings in shapes:
        name = NAMES.get(name, name)
        path = ""
        for _, _, points in rings:
            line = [(round(x, 1), round(y - top, 1)) for x, y in simplify(points)]
            path += "M" + "L".join(f"{x:g},{y:g}" for x, y in line[:-1]) + "Z"
        country: dict = {"n": name, "d": path, "r": within}
        if len(code) == 2:  # "-99" for the few without one
            country["f"] = code
        if name in X_NAMES:
            country["x"] = X_NAMES[name]
        if rings[0][0] < DOT_UNDER:
            x, y = rings[0][1]
            country["c"] = [round(x, 1), round(y - top, 1)]
        countries.append(country)
    missing = X_NAMES.keys() - {c["n"] for c in countries}
    if missing:
        sys.exit(f"No shape for {', '.join(sorted(missing))}: X_NAMES must use the page's names.")
    zoom = {}
    for name, (w, s, e, n) in ZOOMS.items():
        edge = [project(lon, lat) for lon in (w, e) for lat in (s, n)]
        xs, ys = [x * scale + PAD for x, _ in edge], [y * scale - top for _, y in edge]
        zoom[name] = [round(v, 1) for v in (min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))]
    countries.sort(key=lambda c: c["n"])
    OUT.write_text(json.dumps({"w": WIDTH, "h": math.ceil(bottom - top + PAD), "zoom": zoom, "countries": countries},
                              ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(countries)} countries, {OUT.stat().st_size / 1024:.0f} KB, {sum('c' in c for c in countries)} dots.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
