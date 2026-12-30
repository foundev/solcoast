"""Turns three CC0 Poly Haven "pure sky" panoramas into the game's skies.

For each time of day it writes into public/assets/skies/:
  <name>.jpg   the upper half of the panorama at 4096x1024

The game draws it behind the city and derives reflections and ambient light from it. It also
prints the numbers `SKY_PHOTOS` in src/world/sky.ts needs.

Run: solcoast-python scripts/build-skies.py [dir-with-downloaded-4k-hdrs] [name ...]
"""
import pathlib
import sys
import urllib.request

import numpy as np
from PIL import Image

OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "assets" / "skies"
URL = "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/{0}_4k.hdr"
# The photo is scaled to `middle`, its median brightness. `white` is the radiance stored as pure white. `grade` tints the photo at the horizon,
# at 25 degrees up and overhead: the evening photo has the clouds we want but only a mild sunset.
SKIES = {
    "midday": {
        "asset": "kloofendal_48d_partly_cloudy_puresky",
        "middle": 0.36,
        "white": 1.8,
        "grade": None,
        "blue": (0.74, 1.04, 1.10),
    },
    "sunset": {
        "asset": "evening_road_01_puresky",
        "middle": 0.20,
        "white": 1.8,
        "grade": ((1.55, 0.88, 0.60), (1.28, 0.80, 0.78), (0.78, 0.74, 1.02)),
    },
    "night": {
        "asset": "qwantani_moon_noon_puresky",
        "middle": 0.022,
        "white": 0.4,
        "grade": ((0.60, 0.70, 1.10), (0.55, 0.70, 1.15), (0.50, 0.68, 1.20)),
    },
}
LUMA = np.array([0.2126, 0.7152, 0.0722])


def read_hdr(blob: bytes) -> np.ndarray:
    start = blob.index(b"\n\n") + 2
    end = blob.index(b"\n", start)
    height, width = (int(v) for v in blob[start:end].split()[1::2])
    out = np.zeros((height, width, 4), np.uint8)
    k = end + 1
    for y in range(height):
        k += 4
        for c in range(4):
            line = bytearray()
            while len(line) < width:
                n = blob[k]
                if n > 128:
                    line += blob[k + 1 : k + 2] * (n - 128)
                    k += 2
                else:
                    line += blob[k + 1 : k + 1 + n]
                    k += n + 1
            out[y, :, c] = np.frombuffer(line, np.uint8)
    return out[..., :3] * np.ldexp(1.0, out[..., 3].astype(int) - 136)[..., None]


def build(name: str, source: pathlib.Path | None) -> None:
    spec = SKIES[name]
    asset, white = spec["asset"], spec["white"]
    if source:
        blob = (source / f"{asset}.hdr").read_bytes()
    else:
        req = urllib.request.Request(URL.format(asset), headers={"User-Agent": "asset-fetcher/1.0"})
        with urllib.request.urlopen(req, timeout=300) as res:
            blob = res.read()
    sky = read_hdr(blob)
    h, w, _ = sky.shape
    up = sky[: h // 2]
    up = up * (spec["middle"] / float(np.median(up @ LUMA)))
    if spec["grade"]:
        elevation = 90 - (np.arange(h // 2) + 0.5) / h * 180
        tint = np.stack([np.interp(elevation, (0, 25, 90), [g[c] for g in spec["grade"]]) for c in range(3)], -1)
        up = up * tint[:, None, :]

    if "blue" in spec:  # shift only the open sky between the clouds, from purple towards azure
        clear = np.clip((up[..., 2] - up[..., 0]) / np.maximum(up[..., 2], 1e-6) * 2.2, 0, 1)[..., None]
        up = up * (1 + (np.array(spec["blue"]) - 1) * clear)

    sun_y, sun_x = np.unravel_index(np.argmax(up @ LUMA), up.shape[:2])
    photo = np.clip(up / white, 0, 1)
    photo = np.where(photo <= 0.0031308, photo * 12.92, 1.055 * photo ** (1 / 2.4) - 0.055)
    noise = np.random.default_rng(1).uniform(-0.5, 0.5, photo.shape[:2])[..., None]
    Image.fromarray(np.clip(photo * 255 + noise + 0.5, 0, 255).astype(np.uint8)).save(
        OUT / f"{name}.jpg", quality=84, optimize=True, progressive=True
    )

    elevation = 90 - sun_y / h * 180
    print(
        f"{name}: white {white}, "
        f"sunAzimuth {(sun_x / w - 0.5) * 2 * np.pi:.3f}, sun elevation {elevation:.0f} deg, "
        f"{(OUT / f'{name}.jpg').stat().st_size // 1024} KB"
    )


args = sys.argv[1:]
folder = pathlib.Path(args.pop(0)) if args and pathlib.Path(args[0]).is_dir() else None
for sky_name in args or SKIES:
    build(sky_name, folder)
