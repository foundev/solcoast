"""Builds the lawn and beach texture sets in public/assets/textures/ from ambientCG scans (CC0):
grass_* from https://ambientcg.com/view?id=Grass004, sand_* from https://ambientcg.com/view?id=Ground080.

Run: solcoast-python scripts/fetch-ground-textures.py [dir-with-downloaded-zips]
"""
import io
import pathlib
import sys
import urllib.request
import zipfile

import numpy as np
from PIL import Image

URL = "https://ambientcg.com/get?file={0}_1K-JPG.zip"
OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "assets" / "textures"
# prefix: (ambientCG id, colour grade)
SETS = {
    "grass": ("Grass004", (0.84, 1.0, 0.92)),
    "sand": ("Ground080", (1.13, 1.12, 1.22)),
}


def build(prefix: str) -> None:
    asset, grade = SETS[prefix]
    if len(sys.argv) > 1:
        blob = next(pathlib.Path(sys.argv[1]).rglob(f"{asset}.zip")).read_bytes()
    else:
        req = urllib.request.Request(URL.format(asset), headers={"User-Agent": "asset-fetcher/1.0"})
        with urllib.request.urlopen(req, timeout=120) as res:
            blob = res.read()
    pack = zipfile.ZipFile(io.BytesIO(blob))

    def read(channel: str) -> Image.Image:
        return Image.open(io.BytesIO(pack.read(f"{asset}_1K-JPG_{channel}.jpg"))).convert("RGB")

    colour = np.asarray(read("Color")).astype(float) * np.array(grade)
    Image.fromarray(np.clip(colour, 0, 255).astype("uint8")).save(OUT / f"{prefix}_diff.jpg", quality=86)
    read("NormalGL").save(OUT / f"{prefix}_nor.jpg", quality=86)
    read("Roughness").convert("L").save(OUT / f"{prefix}_rough.jpg", quality=82)
    print(prefix, [(OUT / f"{prefix}_{n}.jpg").stat().st_size // 1024 for n in ("diff", "nor", "rough")], "KB")


for name in SETS:
    build(name)
