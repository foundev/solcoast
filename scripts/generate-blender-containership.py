"""
Procedural Headless Blender Generator for the Port Sol container ship
(`public/assets/models/boat_containership.glb`).

A post-Panamax cellular container ship (~185m LOA, 32m beam) on the same
conventions as the existing boat fleet: length along the ship axis, keel
origin at y=0 (three.js places it by baseY draft), flat maritime paint —
dark hull, weathered deck, white castle with dark bridge glass and a teal
funnel band, deck stacks in real shipping-line colours. All geometry is
built with explicit verts/faces (no operator joins) for determinism.

Run:
  PYTHONDONTWRITEBYTECODE=1 blender --background --python scripts/generate-blender-containership.py
  node scripts/compress-props.mjs public/assets/models/boat_containership.glb
"""
import math
import os
import random

import bpy

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models", "boat_containership.glb"))

bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, rgb, rough=0.62, metal=0.28):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    return m


def box_into(verts, faces, cx, cy, cz, sx, sy, sz):
    x0, x1 = cx - sx / 2, cx + sx / 2
    y0, y1 = cy - sy / 2, cy + sy / 2
    z0, z1 = cz - sz / 2, cz + sz / 2
    i = len(verts)
    verts += [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
              (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    faces += [(i, i + 1, i + 2, i + 3), (i + 4, i + 5, i + 6, i + 7),
              (i, i + 1, i + 5, i + 4), (i + 1, i + 2, i + 6, i + 5),
              (i + 2, i + 3, i + 7, i + 6), (i + 3, i, i + 4, i + 7)]


def cyl_into(verts, faces, cx, cy, cz, r, h, seg=10):
    i = len(verts)
    for zi, zz in enumerate((cz - h / 2, cz + h / 2)):
        for si in range(seg):
            a = 2 * math.pi * si / seg
            verts.append((cx + r * math.cos(a), cy + r * math.sin(a), zz))
    for si in range(seg):
        a0 = i + si
        a1 = i + (si + 1) % seg
        b0 = i + seg + si
        b1 = i + seg + (si + 1) % seg
        faces.append((a0, b0, b1, a1))
    faces.append(tuple(i + seg + si for si in range(seg)))
    faces.append(tuple(i + (seg - 1 - si) for si in range(seg)))


def mesh_obj(name, verts, faces, material, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    me.update()
    return ob


# ── Hull loft ────────────────────────────────────────────────────────────────
# Stations: (y, deckHalfW, keelHalfW, keelZ, deckZ). Bow at -Y (raked stem),
# stern transom at +Y. Keel origin z=0; main deck z=16.
STATIONS = [
    (-92.5, 0.7, 0.25, 11.0, 17.8),
    (-84.0, 4.5, 1.8, 7.5, 17.2),
    (-70.0, 10.5, 5.5, 3.2, 16.6),
    (-52.0, 14.8, 10.0, 1.0, 16.1),
    (-30.0, 16.0, 13.2, 0.0, 16.0),
    (0.0, 16.0, 13.8, 0.0, 16.0),
    (40.0, 16.0, 13.8, 0.0, 16.0),
    (70.0, 15.9, 13.4, 0.1, 16.0),
    (86.0, 15.0, 12.2, 0.8, 16.2),
    (92.5, 14.2, 11.0, 1.8, 16.4),
]


def ring_points(st):
    _y, dw, kw, kz, dz = st
    return [(-dw, dz), (-kw - 1.6, kz + 1.4), (-kw, kz), (kw, kz), (kw + 1.6, kz + 1.4), (dw, dz)]


hull_mat = mat("ShipHull", (0.10, 0.16, 0.22), rough=0.55, metal=0.35)
deck_mat = mat("ShipDeck", (0.23, 0.27, 0.25), rough=0.85, metal=0.15)

hull_verts = []
for (y, dw, kw, kz, dz) in STATIONS:
    for (x, z) in ring_points((y, dw, kw, kz, dz)):
        hull_verts.append((x, y, z))
hull_faces = []
RING = 6
for si in range(len(STATIONS) - 1):
    for ri in range(RING):
        a0 = si * RING + ri
        a1 = si * RING + (ri + 1) % RING
        b0 = (si + 1) * RING + ri
        b1 = (si + 1) * RING + (ri + 1) % RING
        hull_faces.append((a0, b0, b1, a1))
hull_verts.append((0.0, STATIONS[-1][0], 9.0))
stern_c = len(hull_verts) - 1
base = (len(STATIONS) - 1) * RING
for ri in range(RING):
    hull_faces.append((base + ri, base + (ri + 1) % RING, stern_c))
hull_verts.append((0.0, STATIONS[0][0], 13.0))
bow_c = len(hull_verts) - 1
for ri in range(RING):
    hull_faces.append((ri, bow_c, (ri + 1) % RING))

hull_mesh = bpy.data.meshes.new("HullMesh")
hull_mesh.from_pydata(hull_verts, [], hull_faces)
hull_mesh.materials.append(hull_mat)
hull_mesh.materials.append(deck_mat)
for idx, p in enumerate(hull_mesh.polygons):
    p.use_smooth = True
    if idx < (len(STATIONS) - 1) * RING and idx % RING == 5:
        p.material_index = 1
hull_obj = bpy.data.objects.new("Hull", hull_mesh)
bpy.context.collection.objects.link(hull_obj)
hull_mesh.update()

# ── Bulwarks, hatch coamings, bollards ───────────────────────────────────────
dark_steel = mat("ShipDarkSteel", (0.13, 0.15, 0.17), rough=0.6, metal=0.5)
bv, bf = [], []
for sx in (-15.75, 15.75):
    box_into(bv, bf, sx, 8.0, 16.55, 0.35, 128.0, 1.1)
mesh_obj("Bulwarks", bv, bf, hull_mat)

hv, hf = [], []
for sx in (-14.9, 14.9):
    box_into(hv, hf, sx, -6.0, 16.35, 0.8, 118.0, 0.7)
for bx in (-14.6, 14.6):
    for by in (-72, -38, -4, 30, 64, 84):
        cyl_into(hv, hf, bx, by, 16.55, 0.32, 1.1, seg=10)
mesh_obj("DeckEdgeGear", hv, hf, dark_steel)

# ── Deck container stacks (shipping-line colours, merged per colour) ───────
CONTAINER_COLORS = [
    ("Maersk", (0.42, 0.62, 0.72)),
    ("Evergreen", (0.16, 0.45, 0.28)),
    ("ONE", (0.82, 0.20, 0.50)),
    ("Hapag", (0.85, 0.42, 0.14)),
    ("COSCO", (0.16, 0.33, 0.62)),
    ("MSC", (0.72, 0.58, 0.24)),
    ("Triton", (0.62, 0.20, 0.16)),
    ("ReeferWhite", (0.85, 0.87, 0.88)),
    ("Grey", (0.45, 0.47, 0.48)),
]
color_buckets = {name: ([], []) for name, _rgb in CONTAINER_COLORS}
rng = random.Random(7)
CW, CL, CH = 2.44, 12.2, 2.59
for bay in range(10):
    cy = -66.0 + bay * 12.8
    for row in range(12):
        cx = -14.3 + row * 2.6
        if bay < 2:
            tiers = rng.randint(1, 3)
        elif bay < 8:
            tiers = rng.randint(3, 6)
        else:
            tiers = rng.randint(2, 4)
        if rng.random() < 0.10:
            tiers = 0
        for tier in range(tiers):
            cname, _ = CONTAINER_COLORS[rng.randrange(len(CONTAINER_COLORS) - 2)]
            verts, faces = color_buckets[cname]
            box_into(verts, faces, cx, cy, 16.0 + CH / 2 + tier * (CH + 0.06), CW, CL, CH)
for cname, rgb in CONTAINER_COLORS:
    verts, faces = color_buckets[cname]
    if faces:
        mesh_obj(f"DeckContainers_{cname}", verts, faces, mat(f"Contain_{cname}", rgb, rough=0.66, metal=0.3))

# ── Castle (superstructure), bridge glass, funnel, masts ───────────────────
white_mat = mat("CastleWhite", (0.88, 0.89, 0.88), rough=0.55, metal=0.15)
glass_mat = mat("BridgeGlass", (0.05, 0.09, 0.13), rough=0.18, metal=0.4)
teal_mat = mat("FunnelTeal", (0.05, 0.38, 0.40), rough=0.55, metal=0.2)

cv, cf = [], []
box_into(cv, cf, 0, 72.0, 20.5, 26.0, 15.0, 9.0)
box_into(cv, cf, 0, 70.0, 27.0, 29.0, 9.0, 4.0)
box_into(cv, cf, 0, 81.0, 25.0, 18.0, 6.0, 12.0)
mesh_obj("Castle", cv, cf, white_mat)

gv, gf = [], []
box_into(gv, gf, 0, 65.3, 27.4, 27.0, 0.5, 1.9)
box_into(gv, gf, 0, 64.4, 21.5, 20.0, 0.5, 1.4)
mesh_obj("BridgeGlass", gv, gf, glass_mat)

fv, ff = [], []
box_into(fv, ff, 0, 82.0, 33.5, 7.5, 5.0, 6.5)
mesh_obj("Funnel", fv, ff, white_mat)
tv, tf = [], []
box_into(tv, tf, 0, 82.0, 36.4, 7.7, 5.2, 1.4)
mesh_obj("FunnelBand", tv, tf, teal_mat)

mv, mf = [], []
cyl_into(mv, mf, 0, 68.0, 32.5, 0.16, 7.0, seg=8)
cyl_into(mv, mf, 0, -80.0, 19.8, 0.14, 6.0, seg=8)
box_into(mv, mf, 0, 68.0, 35.4, 5.2, 0.56, 0.56)
mesh_obj("Masts", mv, mf, white_mat)

# ── Deck gear + lifeboats ────────────────────────────────────────────────────
dv, df = [], []
for sx in (-4.5, 4.5):
    box_into(dv, df, sx, -82.0, 17.4, 3.2, 4.0, 1.6)
for sx in (-10.0, 10.0):
    box_into(dv, df, sx, 86.0, 17.2, 4.0, 3.0, 1.4)
mesh_obj("DeckGear", dv, df, dark_steel)

orange_mat = mat("LifeboatOrange", (0.92, 0.42, 0.08), rough=0.5, metal=0.1)
for sx in (-13.8, 13.8):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=1.0, location=(sx, 74.0, 24.5))
    lb = bpy.context.active_object
    lb.name = f"Lifeboat_{sx}"
    for v in lb.data.vertices:
        v.co = (v.co.x * 1.1, v.co.y * 3.4, v.co.z * 1.1)
    lb.data.materials.append(orange_mat)
    lb.data.update()

# ── Export ───────────────────────────────────────────────────────────────────
bpy.ops.export_scene.gltf(
    filepath=OUT_PATH,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_materials="EXPORT",
)
print(f"[containership] Wrote {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024.0:.1f} KB)")
