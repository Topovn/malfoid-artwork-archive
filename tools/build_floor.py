#!/usr/bin/env python3
"""Lay the Museum's stone floor: docs/museum-room/floor-{color,normal,arm}.webp.

Irregular rectangular slabs in staggered courses, some split in two, over a 5 m square that repeats seamlessly. Every
slab's surface is a piece of a block in the wall's scan (stone-*.webp), so floor and walls share one grain; the tones
are those of the checkered tiles that lay here before.

    python3 tools/build_floor.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOM = Path(__file__).resolve().parent.parent / "docs" / "museum-room"
SIZE = 2048  # pixels across
SIDE = 5  # metres
METRE = SIZE / SIDE
DARK, LIGHT = np.array([57.0, 51, 45]), np.array([115.0, 98, 80])  # the old tiles
JOINT = np.array([43.0, 37, 31])
# The clean faces of the scan's blocks: left, top, right, bottom, in its own pixels.
BLOCKS = [(307, 35, 942, 386), (983, 35, 1565, 386), (105, 445, 544, 796), (603, 445, 1331, 796), (59, 860, 737, 1223),
          (796, 860, 1147, 1223), (1194, 860, 2019, 1223), (23, 1287, 609, 1633), (661, 1287, 1516, 1633),
          (410, 1691, 1039, 2025), (1346, 1691, 2019, 2025)]
rng = np.random.default_rng(11)


def noise(scale):
    """Soft noise that repeats with the square, about `scale` pixels from bump to bump, mostly within -2 to 2."""
    f = np.hypot(np.fft.fftfreq(SIZE)[:, None], np.fft.rfftfreq(SIZE)[None])
    n = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((SIZE, SIZE))) * np.exp(-((f * scale) ** 2) * 2), (SIZE, SIZE))
    return (n - n.mean()) / n.std()


def split(low, high):
    """Cut the square's side into lengths between low and high metres."""
    while True:
        cuts = rng.uniform(low, high, int(rng.integers(SIDE / high, SIDE / low + 1)))
        cuts *= SIDE / cuts.sum()
        if cuts.min() >= low and cuts.max() <= high:
            return cuts * METRE


def lay():
    """The slabs as (left, top, width, height), no joint within 14 cm of one in the course before."""
    while True:
        slabs, courses, top = [], [], 0
        for height in split(0.5, 0.8):
            for _ in range(400):
                widths = split(0.55, 1.4)
                lefts = (np.cumsum(widths) + rng.uniform(0, SIZE)) % SIZE
                near = [courses[-1]] if courses else []
                if top + height > SIZE - 1:
                    near.append(courses[0])
                if all((np.abs((lefts[:, None] - c[None] + SIZE / 2) % SIZE - SIZE / 2) > 0.14 * METRE).all() for c in near):
                    break
            else:
                break
            courses.append(lefts)
            for left, width in zip(lefts, np.roll(widths, -1)):
                if height > 0.66 * METRE and width > 0.8 * METRE and rng.random() < 0.25:
                    part = height * rng.uniform(0.42, 0.58)
                    slabs += [(left, top, width, part), (left, top + part, width, height - part)]
                else:
                    slabs.append((left, top, width, height))
            top += height
        else:
            return slabs


def smooth(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def main():
    scan = [np.asarray(Image.open(ROOM / f"stone-{part}.webp").convert("RGB"), float) for part in ("color", "normal")]
    color = np.tile(JOINT, (SIZE, SIZE, 1)) * (1 + 0.16 * noise(5))[..., None]
    slope = np.stack([noise(5), noise(5)], -1) * 0.1  # grit in the joints
    height = np.zeros((SIZE, SIZE))
    rough = np.full((SIZE, SIZE), 0.97)
    # Edges wander over a hand's width and crumble over a finger's.
    wander = [noise(90) * 2.4 + noise(22) * 1.1 for _ in range(2)]
    crumble, worn, stain = noise(9), noise(260), noise(70)

    for left, top, w, h in lay():
        pad = 12
        rows, cols = np.arange(int(top) - pad, int(top + h) + pad), np.arange(int(left) - pad, int(left + w) + pad)
        at = np.ix_(rows % SIZE, cols % SIZE)
        y, x = np.meshgrid(rows - top, cols - left, indexing="ij")
        x, y = x + wander[0][at], y + wander[1][at]
        # How far inside the slab a point lies, its corners rounded and every side set back by its own joint.
        a, b, c, d = rng.uniform(2, 5.5, 4)
        corner = rng.uniform(5, 16)
        dx, dy = np.maximum(a - x, x - (w - b)) + corner, np.maximum(c - y, y - (h - d)) + corner
        inside = corner - np.hypot(np.maximum(dx, 0), np.maximum(dy, 0)) - np.minimum(np.maximum(dx, dy), 0) + crumble[at] * 1.1
        face = smooth(-1, 2.5, inside)

        fits = [k for k in BLOCKS if k[2] - k[0] >= len(cols) and k[3] - k[1] >= len(rows)]
        l, t, r, bottom = fits[rng.integers(len(fits))]
        l, t = rng.integers(l, r - len(cols) + 1), rng.integers(t, bottom - len(rows) + 1)
        skin, relief = (s[t:t + len(rows), l:l + len(cols)] for s in scan)
        tilt = relief / 127.5 - 1
        tilt = tilt[..., :2] * [-1, 1] / np.maximum(tilt[..., 2:], 0.3)  # the scan's green points down (DirectX), the floor's up
        for axis in (0, 1):  # turned about, so no block is known again
            if rng.random() < 0.5:
                skin, tilt = np.flip(skin, axis), np.flip(tilt, axis) * ([1, -1] if axis == 0 else [-1, 1])
        grain = skin.mean(-1)
        grain = np.clip(grain / grain.mean(), 0.45, 1.5) ** 0.75

        tone = DARK + (LIGHT - DARK) * np.clip(rng.normal(0.52, 0.2), 0.12, 0.92)
        wear = smooth(-0.6, 1.6, worn[at])  # where feet have rubbed the stone smoother and paler
        rim = np.exp(-((inside - 5) / 5) ** 2)
        shade = grain * (1 + 0.08 * wear + 0.07 * rim - 0.08 * smooth(0.8, 2, stain[at]))
        k = face[..., None]
        color[at] = color[at] * (1 - k) + tone * shade[..., None] * k
        lean = rng.normal(0, 0.012, 2)  # no slab lies quite level
        slope[at] = slope[at] * (1 - k) + (tilt * (0.62 - 0.27 * wear)[..., None] + lean) * k
        height[at] = np.maximum(height[at], smooth(-2, 9, inside) * rng.uniform(4.5, 6))
        rough[at] = rough[at] * (1 - face) + (0.92 - 0.12 * wear + 0.05 * (1 - grain)) * face

    # Rises per pixel along x and down the picture; the relief's green points up it.
    slope[..., 0] += (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / 2
    slope[..., 1] -= (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / 2
    normal = np.dstack([-slope, np.ones((SIZE, SIZE))])
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    shadow = 0.55 + 0.45 * smooth(0, 4.5, height)
    arm = np.dstack([shadow, np.clip(rough, 0, 1), np.zeros((SIZE, SIZE))]) * 255
    for name, data, size, quality in (("color", color, SIZE, 82), ("normal", (normal + 1) * 127.5, SIZE, 80), ("arm", arm, 1024, 80)):
        picture = Image.fromarray(np.clip(data + 0.5, 0, 255).astype(np.uint8))
        picture.resize((size, size), Image.LANCZOS).save(ROOM / f"floor-{name}.webp", quality=quality, method=6)


if __name__ == "__main__":
    main()
