"""Packs the renders from generate-blender-foliage.py into the two foliage textures the game loads."""
import os
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "assets", "textures")
WORK = os.environ.get("TMPDIR", os.path.expanduser("~/.cache/solcoast/foliage-src"))
# Scanned leaves are dusty olive; push each toward healthy, sunlit green.
GRADE = {"oak": (0.92, 1.30, 0.62), "poinciana": (1.0, 1.28, 0.6), "hibiscus": (0.95, 1.15, 0.8), "hedge": (0.72, 1.22, 0.55), "frond": (1.0, 1.0, 0.9)}


def cell(name):
    a = np.asarray(Image.open(os.path.join(WORK, f"foliage_{name}.png")).convert("RGBA"), dtype=np.float32) / 255
    rgb, alpha = a[..., :3], a[..., 3]
    leaf = (rgb[..., 1] >= rgb[..., 0] * 0.8)[..., None]  # leave petals alone
    rgb = np.where(leaf, rgb * np.array(GRADE[name]), rgb)
    # Bleed leaf colour into the empty area so edges don't pick up a dark fringe when minified.
    idx = ndimage.distance_transform_edt(alpha < 0.5, return_distances=False, return_indices=True)
    rgb = rgb[tuple(idx)]
    return Image.fromarray((np.clip(np.dstack([rgb, alpha]), 0, 1) * 255).astype(np.uint8), "RGBA")


atlas = Image.new("RGBA", (1024, 1024))
for i, name in enumerate(("oak", "poinciana", "hibiscus", "hedge")):
    atlas.paste(cell(name), ((i % 2) * 512, (i // 2) * 512))
atlas.save(os.path.join(OUT, "foliage_atlas.webp"), quality=86, exact=True)
cell("frond").save(os.path.join(OUT, "foliage_frond.webp"), quality=88, exact=True)
print("packed", [os.path.getsize(os.path.join(OUT, f)) // 1024 for f in ("foliage_atlas.webp", "foliage_frond.webp")], "KB")
