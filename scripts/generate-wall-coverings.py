"""Draws the wallpapers and joinery that no photo library has in Sol Coast's style.

    solcoast-python scripts/generate-wall-coverings.py

Writes diffuse, normal and roughness maps for four tileable wall finishes to public/assets/textures:
  int_deco       tone-on-tone art deco fan wallpaper (tinted per room)
  int_palm       banana-leaf wallpaper in full colour
  int_beadboard  painted tongue-and-groove boards (tinted per room)
  int_slat       vertical timber slats over a dark backing (tinted per room), cut from int_wood_panel
"""

import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw

N = 1024
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "textures")


def normals(height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(height)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5


def save(name, diff, height, strength, rough):
    if diff.ndim == 2:
        diff = np.repeat(diff[..., None], 3, -1)
    for suffix, data, quality in (
        ("diff", diff, 86),
        ("nor", normals(height, strength), 82),
        ("rough", np.repeat(np.broadcast_to(rough, (N, N))[..., None], 3, -1), 75),
    ):
        img = Image.fromarray((np.clip(data, 0, 1) * 255).astype(np.uint8))
        img.save(os.path.join(OUT, f"int_{name}_{suffix}.jpg"), quality=quality, optimize=True)


def grain(seed, blur_x, blur_y):
    """Tileable streaky noise, roughly -1..1."""
    noise = np.random.default_rng(seed).normal(size=(N, N))
    fy, fx = np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N, indexing="ij")
    out = np.fft.ifft2(np.fft.fft2(noise) * np.exp(-((fx * blur_x) ** 2 + (fy * blur_y) ** 2))).real
    return out / (out.std() * 2.5)


def deco():
    r = N / 8
    y, x = np.mgrid[0:N, 0:N].astype(float) + 0.5
    dist = np.full((N, N), np.nan)
    angle = np.zeros((N, N))
    for row in range(-2, 18):  # each row of fans overlaps the one above it
        cy = row * r / 2 + r
        cx = (np.floor((x - (row % 2) * r) / (2 * r)) + 0.5) * 2 * r + (row % 2) * r
        d = np.hypot(x - cx, y - cy)
        inside = d < r
        dist[inside] = d[inside] / r
        angle[inside] = np.arctan2(cy - y, x - cx)[inside]
    d = np.nan_to_num(dist)

    def line(v, at, width):
        return np.clip(1.6 - np.abs(v - at) / width, 0, 1)

    ink = np.maximum.reduce([line(d, at, w) for at, w in ((0.97, 0.022), (0.83, 0.01), (0.42, 0.012), (0.36, 0.008))])
    rays = np.abs(((angle / math.pi * 14) % 1) - 0.5) * 2
    ink = np.maximum(ink, np.clip((rays - 0.9) * 9, 0, 1) * ((d > 0.42) & (d < 0.83)) * 0.8)
    weave = grain(1, 0.004, 0.0006) * 0.018
    save("deco", 0.93 - ink * 0.26 + weave - (d < 0.36) * 0.06, ink * 0.6 + weave, 1.6, 0.78 - ink * 0.34)


def palm():
    rng = random.Random(7)
    big = N * 2
    ground = Image.new("RGB", (big, big), (236, 228, 206))
    relief = Image.new("L", (big, big), 60)
    greens = [(38, 78, 56), (52, 102, 66), (78, 128, 76), (116, 152, 92), (64, 112, 92)]

    def leaf(cx, cy, length, width, turn, colour, depth):
        steps = 34
        bend = rng.uniform(-0.5, 0.5)
        spine, left, right = [], [], []
        for i in range(steps + 1):
            t = i / steps
            a = turn + bend * (t - 0.5)
            px, py = cx + math.cos(a) * length * (t - 0.5), cy + math.sin(a) * length * (t - 0.5)
            half = width * math.sin(math.pi * min(1, t * 0.94 + 0.05)) ** 0.62
            notch = 1 - (0.16 if i % 7 == 3 else 0)
            spine.append((px, py))
            left.append((px - math.sin(a) * half * notch, py + math.cos(a) * half * notch))
            right.append((px + math.sin(a) * half * notch, py - math.cos(a) * half * notch))
        shade = lambda k: tuple(int(min(255, c * k)) for c in colour)
        # wrap: only draw the copies that can touch the sheet
        for ox in (-big, 0, big):
            for oy in (-big, 0, big):
                if not (-length < cx + ox < big + length and -length < cy + oy < big + length):
                    continue
                move = lambda pts: [(x + ox, y + oy) for x, y in pts]
                for target, l, r_, vein, mid in (
                    (ImageDraw.Draw(ground), shade(1.0), shade(0.8), shade(1.22), shade(1.55)),
                    (ImageDraw.Draw(relief), depth, depth - 14, depth + 10, depth + 40),
                ):
                    target.polygon(move(spine + left[::-1]), fill=l)
                    target.polygon(move(spine + right[::-1]), fill=r_)
                    for i in range(3, steps - 1, 2):
                        j = min(steps, i + 2)
                        for side in (left, right):
                            target.line(move([spine[i], side[j]]), fill=vein, width=3)
                    target.line(move(spine), fill=mid, width=9)

    for layer in range(3):  # shadowy leaves first, bright ones on top
        grid = 6
        cells = [(i, j) for i in range(grid) for j in range(grid)]
        rng.shuffle(cells)
        for i, j in cells:
            if layer == 2 and (i + j) % 2:
                continue
            step = big / grid
            leaf(
                (i + 0.5 + rng.uniform(-0.35, 0.35)) * step,
                (j + 0.5 + rng.uniform(-0.35, 0.35)) * step,
                rng.uniform(480, 720),
                rng.uniform(78, 118),
                -math.pi / 2 + rng.uniform(-1.2, 1.2),
                greens[min(4, layer + rng.randrange(3))],
                90 + layer * 45,
            )
    diff = np.asarray(ground.resize((N, N), Image.LANCZOS)) / 255.0
    height = np.asarray(relief.resize((N, N), Image.LANCZOS)) / 255.0
    paper = grain(3, 0.0012, 0.0012) * 0.015
    save("palm", diff + paper[..., None], height + paper, 1.1, np.full((N, N), 0.82))


def beadboard():
    boards = 10
    u = (np.arange(N) + 0.5) / N * boards % 1
    edge = np.minimum(u, 1 - u)
    groove = np.clip(edge / 0.035, 0, 1)
    bead = np.clip(np.sin(np.clip((u - 0.05) / 0.12, 0, 1) * math.pi), 0, 1) * 0.5
    profile = np.broadcast_to(groove + bead, (N, N))
    brush = grain(5, 0.0025, 0.03) * 0.05
    save("beadboard", 0.93 * (0.55 + 0.45 * np.clip(edge / 0.05, 0, 1)) + brush * 0.4, profile * 0.7 + brush, 4.0, 0.52 + brush)


def slat():
    count = 24
    wood = np.asarray(Image.open(os.path.join(OUT, "int_wood_panel_diff.jpg")).convert("RGB")) / 255.0
    pos = (np.arange(N) + 0.5) / N * count
    index, u = pos.astype(int), pos % 1
    rng = np.random.default_rng(11)
    sheet = np.zeros((N, N, 3))
    for s in range(count):  # each slat is its own strip of timber
        cols = index == s
        sheet[:, cols] = np.roll(wood, int(rng.integers(N)), 0)[:, (np.arange(cols.sum()) + rng.integers(N)) % N]
        sheet[:, cols] *= rng.uniform(0.84, 1.0)
    face = np.clip(np.minimum(u, 0.68 - u) / 0.05, 0, 1)
    lit = np.broadcast_to(face, (N, N))
    save("slat", sheet * (0.1 + 0.86 * lit[..., None]), lit, 7.0, 0.95 - lit * 0.45)


os.makedirs(OUT, exist_ok=True)
for draw in (deco, palm, beadboard, slat):
    draw()
    print("wrote", draw.__name__)
