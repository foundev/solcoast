"""Paints the eight pictures that hang in Sol Coast's venues.

    solcoast-python scripts/generate-wall-art.py

Writes public/assets/textures/wall_art.webp: a 4 x 2 sheet of 4:3 paintings.
"""

import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1024, 768  # painted at double size, then scaled down
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "textures", "wall_art.webp")


def hexes(*codes):
    return [tuple(int(c[i : i + 2], 16) for i in (0, 2, 4)) for c in codes]


def gradient(stops):
    keys = np.linspace(0, 1, len(stops))
    t = np.linspace(0, 1, H)
    rows = np.stack([np.interp(t, keys, [s[c] for s in stops]) for c in range(3)], -1)
    return Image.fromarray(np.repeat(rows[:, None], W, 1).astype(np.uint8))


def palm(draw, x, base, height, colour, rng, lean=0.12):
    top = None
    for i in range(40):
        t = i / 39
        px, py = x + math.sin(t * 1.4) * lean * height, base - t * height
        r = height * (0.026 - 0.012 * t)
        draw.ellipse((px - r, py - r, px + r, py + r), fill=colour)
        top = (px, py)
    for k in range(11):
        a = -math.pi * (k + rng.uniform(0.2, 0.8)) / 11
        length = height * rng.uniform(0.34, 0.46)
        for i in range(26):
            t = i / 25
            px = top[0] + math.cos(a) * length * t
            py = top[1] + math.sin(a) * length * t * 0.7 + length * 0.75 * t * t
            leaflet = length * 0.3 * math.sin(math.pi * min(1, t + 0.12)) ** 0.7
            for side in (-0.35, 0.35):
                draw.line((px, py, px + math.cos(a) * leaflet * 0.35 + side * leaflet, py + leaflet), fill=colour, width=5)


def sunset(rng):
    sky = gradient(hexes("34436b", "b4577a", "f08a5d", "f9c784"))
    d = ImageDraw.Draw(sky)
    d.ellipse((330, 190, 690, 550), fill=hexes("fbe3a6")[0])
    for i, y in enumerate(range(400, 560, 26)):
        d.rectangle((320, y, 700, y + 4 + i * 2), fill=hexes("f3a56b")[0])
    d.rectangle((0, 560, W, H), fill=hexes("275d73")[0])
    for _ in range(70):
        y = rng.uniform(566, H)
        w = (y - 540) * rng.uniform(0.3, 1.1)
        x = 510 + rng.gauss(0, 60 + (y - 560) * 0.9)
        d.line((x - w, y, x + w, y), fill=hexes("f3b57c")[0], width=4)
    dark = hexes("1c2b3a")[0]
    palm(d, 130, 790, 560, dark, rng, 0.14)
    palm(d, 890, 800, 430, dark, rng, -0.16)
    return sky


def deco_hotel(rng):
    img = gradient(hexes("7cc4c9", "bfe3da", "f6e7cb"))
    d = ImageDraw.Draw(img)
    wall, shade, trim, glass = hexes("f3b8a4", "dd9484", "fbf4e4", "35616b")
    d.rectangle((250, 210, 790, 680), fill=wall)
    d.rectangle((650, 210, 790, 680), fill=shade)
    d.rectangle((455, 90, 555, 680), fill=trim)
    for i in range(3):
        d.rectangle((473 + i * 26, 60, 487 + i * 26, 640), fill=hexes("e8745a")[0])
    for floor in range(4):
        y = 250 + floor * 100
        d.rectangle((235, y - 20, 805, y - 6), fill=trim)
        for x in (285, 370, 585, 700):
            d.rectangle((x, y, x + 62, y + 58), fill=glass)
            d.line((x, y + 58, x + 62, y), fill=hexes("5e94a0")[0], width=5)
    d.rectangle((0, 680, W, H), fill=hexes("e2c9a0")[0])
    d.rectangle((0, 676, W, 690), fill=trim)
    palm(d, 150, 700, 430, hexes("2f6b57")[0], rng, 0.1)
    palm(d, 890, 700, 360, hexes("3c7f63")[0], rng, -0.1)
    return img


def colour_field(rng):
    img = Image.new("RGB", (W, H), hexes("e9d8bf")[0])
    for box, colour in (((70, 60, 954, 330), "e2705a"), ((70, 360, 954, 520), "f0b36c"), ((70, 548, 954, 706), "2f7f86")):
        layer = Image.new("L", (W, H), 0)
        ld = ImageDraw.Draw(layer)
        for _ in range(500):
            y = rng.uniform(box[1], box[3])
            ld.line((box[0] + rng.uniform(-8, 26), y, box[2] - rng.uniform(-8, 26), y + rng.uniform(-6, 6)), fill=rng.randrange(170, 246), width=9)
        img.paste(Image.new("RGB", (W, H), hexes(colour)[0]), mask=layer.filter(ImageFilter.GaussianBlur(5)))
    return img


def arcs(rng):
    img = Image.new("RGB", (W, H), hexes("f3ead8")[0])
    d = ImageDraw.Draw(img)
    colours = hexes("d9583f", "f2a65a", "2d6a6f", "7fb7a8", "1f3441", "e9c08d")
    size = 256
    for i in range(4):
        for j in range(3):
            x, y = i * size, j * size
            a, b = rng.sample(colours, 2)
            d.rectangle((x, y, x + size, y + size), fill=a if (i + j) % 2 else hexes("f3ead8")[0])
            cx, cy = x + size * rng.randrange(2), y + size * rng.randrange(2)
            cell = Image.new("RGB", (size, size), a if (i + j) % 2 else hexes("f3ead8")[0])
            cd = ImageDraw.Draw(cell)
            for r, c in ((256, b), (190, hexes("f3ead8")[0]), (150, rng.choice(colours)), (70, hexes("f3ead8")[0])):
                cd.ellipse((cx - x - r, cy - y - r, cx - x + r, cy - y + r), fill=c)
            img.paste(cell, (x, y))
    return img


def umbrellas(rng):
    img = Image.new("RGB", (W, H), hexes("ecd6ae")[0])
    d = ImageDraw.Draw(img)
    edge = [(x, 235 + 26 * math.sin(x / 90) + 12 * math.sin(x / 37)) for x in range(0, W + 8, 8)]
    for lift, colour in ((26, "fbf6ea"), (0, "8fd0cb"), (-70, "4fb0b5"), (-150, "2b8d9b")):
        d.polygon([(0, 0), (W, 0)] + [(x, y + lift) for x, y in edge[::-1]], fill=hexes(colour)[0])
    stripes = [hexes("e2614e", "fbf3e4"), hexes("2c7a86", "fbf3e4"), hexes("f0b04f", "fbf3e4"), hexes("e88f7d", "f9dfc0")]
    spots = [(150, 420), (360, 350), (590, 440), (820, 370), (250, 620), (480, 640), (720, 610), (930, 560), (70, 700)]
    for x, y in spots:
        r = rng.uniform(62, 82)
        d.ellipse((x - r + 26, y - r + 30, x + r + 26, y + r + 30), fill=hexes("c9ab7d")[0])
        d.rectangle((x + r * 0.9, y - 14, x + r * 0.9 + 92, y + 24), fill=rng.choice(hexes("fbf3e4", "e88f7d", "6fb3b0")))
        pair = rng.choice(stripes)
        turn = rng.uniform(0, 45)
        for k in range(12):
            d.pieslice((x - r, y - r, x + r, y + r), turn + k * 30, turn + k * 30 + 30, fill=pair[k % 2])
        d.ellipse((x - 5, y - 5, x + 5, y + 5), fill=hexes("5a4634")[0])
    return img


def pool(rng):
    img = Image.new("RGB", (W, H), hexes("f0a893")[0])
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, W, 130), fill=hexes("8ccbd6")[0])
    d.rectangle((120, 60, 720, 300), fill=hexes("f7ead2")[0])
    d.rectangle((150, 120, 690, 290), fill=hexes("4a7f89")[0])
    for x in (285, 420, 555):
        d.rectangle((x, 120, x + 8, 290), fill=hexes("f7ead2")[0])
    d.rectangle((0, 300, W, 372), fill=hexes("e9b69b")[0])
    d.rectangle((0, 372, W, H), fill=hexes("2ea3b8")[0])
    for row in range(9):
        for _ in range(9):
            x, y = rng.uniform(0, W), 400 + row * 44 + rng.uniform(-14, 14)
            pts = [(x + t * 13, y + 9 * math.sin(t * 0.9 + x)) for t in range(int(rng.uniform(6, 15)))]
            d.line(pts, fill=rng.choice(hexes("7fd3dc", "bfeaea", "4dbccb")), width=6, joint="curve")
    d.polygon([(690, 768), (820, 768), (690, 480), (630, 480)], fill=hexes("f4e2b8")[0])
    palm(d, 880, 330, 270, hexes("2f7a5a")[0], rng, -0.08)
    palm(d, 60, 330, 230, hexes("3b8a63")[0], rng, 0.08)
    return img


def leaves(rng):
    img = Image.new("RGB", (W, H), hexes("f2d9c4")[0])
    d = ImageDraw.Draw(img)
    greens = hexes("1f5145", "2f6f57", "5a9270", "8fb58a", "d98a6a")
    for k in range(15):
        cx, cy = rng.uniform(60, W - 60), rng.uniform(H * 0.5, H + 80)
        a, length = -math.pi / 2 + rng.uniform(-0.8, 0.8), rng.uniform(420, 640)
        colour = greens[k % len(greens)]
        for side in (-1, 1):
            pts = []
            for i in range(31):
                t = i / 30
                w = 86 * math.sin(math.pi * min(1, t * 0.95 + 0.04)) ** 0.7
                pts.append((cx + math.cos(a) * length * t - math.sin(a) * w * side, cy + math.sin(a) * length * t + math.cos(a) * w * side))
            tone = tuple(int(c * (0.84 if side > 0 else 1.0)) for c in colour)
            d.polygon(pts + [(cx, cy)], fill=tone)
        tip = (cx + math.cos(a) * length, cy + math.sin(a) * length)
        d.line((cx, cy, *tip), fill=hexes("f2d9c4")[0], width=5)
    return img


def strokes(rng):
    img = Image.new("RGB", (W, H), hexes("efe6d6")[0])
    palette = hexes("214e5c", "e0664e", "f0b35d", "1d2a33", "7fb3ac", "cf8f7f")
    for k in range(16):
        layer = Image.new("L", (W, H), 0)
        ld = ImageDraw.Draw(layer)
        x, y, a = rng.uniform(120, W - 120), rng.uniform(100, H - 100), rng.uniform(-0.7, 0.4)
        length, width = rng.uniform(220, 460), rng.uniform(40, 110)
        for _ in range(int(width)):  # bristles
            off = rng.uniform(-width / 2, width / 2)
            s, e = rng.uniform(-0.55, -0.4), rng.uniform(0.3, 0.6)
            ld.line(
                (x + math.cos(a) * length * s - math.sin(a) * off, y + math.sin(a) * length * s + math.cos(a) * off,
                 x + math.cos(a) * length * e - math.sin(a) * off, y + math.sin(a) * length * e + math.cos(a) * off),
                fill=rng.randrange(150, 256), width=5,
            )
        img.paste(Image.new("RGB", (W, H), palette[k % len(palette)]), mask=layer.filter(ImageFilter.GaussianBlur(1)))
    return img


sheet = Image.new("RGB", (W * 2, H))
for i, paint in enumerate((sunset, deco_hotel, colour_field, arcs, umbrellas, pool, leaves, strokes)):
    picture = paint(random.Random(20 + i))
    canvas = np.random.default_rng(i).normal(0, 5, (H, W, 1))  # canvas grain
    picture = Image.fromarray(np.clip(np.asarray(picture) + canvas, 0, 255).astype(np.uint8))
    sheet.paste(picture.resize((W // 2, H // 2), Image.LANCZOS), ((i % 4) * W // 2, (i // 4) * H // 2))
sheet.save(OUT, quality=82, method=6)
print("wrote wall_art.webp", os.path.getsize(OUT) // 1024, "KB")
