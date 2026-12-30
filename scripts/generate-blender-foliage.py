"""
Renders the foliage sprite sheet used by src/world/foliage.ts from scanned CC0 plants (Poly Haven)
and one modelled palm frond.

  public/assets/textures/foliage_atlas.webp   2x2 cells: oak | poinciana | hibiscus | hedge
  public/assets/textures/foliage_frond.webp   one royal palm frond, stem at the bottom

Fetch shrub_04 and shrub_01 (1k glTF, polyhaven.com) into
$SOLCOAST_FOLIAGE_SRC first, one folder per model. Run:
  blender --background --python scripts/generate-blender-foliage.py [-- oak hibiscus ...]
  solcoast-python scripts/pack-foliage.py
"""
import math
import os
import random
import sys

import bpy
from mathutils import Euler, Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "assets", "textures")
SRC = os.environ.get("SOLCOAST_FOLIAGE_SRC", os.path.expanduser("~/.cache/solcoast/foliage-src"))
WORK = os.environ.get("TMPDIR", SRC)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = 24
    s.cycles.use_denoising = False
    s.render.film_transparent = True
    s.view_settings.view_transform = "Standard"
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA"
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 1.15
    return s


def load(model):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, model, model + ".gltf"))
    out = []
    for o in set(bpy.data.objects) - before:
        if o.type == "MESH":
            me = o.data.copy()
            me.transform(o.matrix_world)
            lo = [min(v.co[i] for v in me.vertices) for i in range(3)]
            hi = [max(v.co[i] for v in me.vertices) for i in range(3)]
            base = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]))
            me.transform(Matrix.Translation(-base))
            me.transform(Matrix.Scale(1 / max(1e-4, hi[2] - lo[2]), 4))  # unit height, root at origin
            for m in me.materials:
                if m and m.use_nodes:
                    b = m.node_tree.nodes.get("Principled BSDF")
                    if b:
                        b.inputs["Specular IOR Level"].default_value = 0.0
                        b.inputs["Roughness"].default_value = 1.0
            out.append(me)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    return out


def put(me, loc, rot, scale):
    o = bpy.data.objects.new("i", me)
    o.matrix_world = Matrix.LocRotScale(Vector(loc), rot, Vector((scale,) * 3))
    bpy.context.collection.objects.link(o)


def clump(meshes, n, rng, length, spread=1.0):
    """Sprigs radiating from the middle toward the viewer (+Z): a round, solid-looking cluster."""
    for i in range(n):
        a = i * 2.39996 + rng.uniform(-0.3, 0.3)
        r = math.sqrt((i + 0.5) / n)
        tilt = 0.25 + r * 1.2 * spread
        rot = Euler((0, 0, a)).to_quaternion() @ Euler((0, tilt, 0)).to_quaternion() @ Euler((0, 0, rng.uniform(0, 6.28))).to_quaternion()
        reach = r * 0.42
        put(rng.choice(meshes), (math.cos(a) * reach, math.sin(a) * reach, -r * 0.5), rot, length * rng.uniform(0.8, 1.15))


def blossom(color, n, rng, size, radius=0.8):
    mat = bpy.data.materials.new("petal")
    mat.use_nodes = True
    b = mat.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = 1
    for _ in range(n):
        a, r = rng.uniform(0, 6.28), math.sqrt(rng.random()) * radius
        cx, cy = math.cos(a) * r, math.sin(a) * r
        verts, faces = [], []
        for p in range(5):
            pa = p / 5 * 6.28318 + a
            t = (-math.sin(pa), math.cos(pa))
            d = (math.cos(pa), math.sin(pa))
            k = len(verts)
            verts += [(0, 0, 0), (d[0] * .6 + t[0] * .38, d[1] * .6 + t[1] * .38, .16), (d[0], d[1], .05), (d[0] * .6 - t[0] * .38, d[1] * .6 - t[1] * .38, .16)]
            faces.append((k, k + 1, k + 2, k + 3))
        me = bpy.data.meshes.new("f")
        me.from_pydata(verts, [], faces)
        me.materials.append(mat)
        put(me, (cx, cy, 0.75 + rng.uniform(-.1, .1)), Euler((rng.uniform(-.5, .5), rng.uniform(-.5, .5), 0)).to_quaternion(), size * rng.uniform(.8, 1.2))


def shoot(scene, path, w, h, ortho):
    cam = bpy.data.cameras.new("c")
    cam.type = "ORTHO"
    cam.ortho_scale = ortho
    o = bpy.data.objects.new("c", cam)
    o.location = (0, 0, 10)
    bpy.context.collection.objects.link(o)
    scene.camera = o
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def render_cell(name):
    scene = reset()
    rng = random.Random(name)
    if name == "oak":
        clump(load("shrub_04"), 64, rng, 0.62)
    elif name == "poinciana":
        clump(load("shrub_04"), 60, rng, 0.58)
        blossom((0.80, 0.07, 0.02), 230, rng, 0.055, 0.92)
    elif name == "hibiscus":
        clump(load("shrub_01"), 80, rng, 0.42)
        blossom((0.86, 0.06, 0.24), 30, rng, 0.11)
    else:
        clump(load("shrub_04"), 110, rng, 0.42, 0.8)
    path = os.path.join(WORK, f"foliage_{name}.png")
    shoot(scene, path, 512, 512, 2.25)
    return path


def render_frond():
    scene = reset()
    rng = random.Random(7)
    leaf, stem = (bpy.data.materials.new(n) for n in ("leaf", "stem"))
    for m, c in ((leaf, (0.13, 0.27, 0.045)), (stem, (0.34, 0.38, 0.12))):
        m.use_nodes = True
        b = m.node_tree.nodes.get("Principled BSDF")
        b.inputs["Base Color"].default_value = (*c, 1)
        b.inputs["Roughness"].default_value = 1
    me = bpy.data.meshes.new("frond")
    verts, faces, mats = [], [], []
    n = 74
    for i in range(n):  # leaflets: long in the middle, short at both ends, swept toward the tip
        t = i / (n - 1)
        y = -1.72 + t * 3.36
        ln = 0.40 * math.sin(math.pi * min(1, 0.16 + t * 0.86)) ** 0.7 + 0.03
        sweep = 0.35 + t * 0.75
        for sx in (-1, 1):
            a = sweep + rng.uniform(-0.07, 0.07)
            d = Vector((sx * math.cos(a), math.sin(a), 0))
            p = Vector((-d.y, d.x, 0)) * 0.021
            o = Vector((0, y, 0.02 + rng.uniform(0, .02)))
            sag = Vector((0, 0, -0.08))
            k = len(verts)
            verts += [o - p * .5, o + p * .5, o + d * ln * .55 + p + sag * .3, o + d * ln * .55 - p + sag * .3, o + d * ln * rng.uniform(.92, 1.06) + sag]
            faces += [(k, k + 1, k + 2, k + 3), (k + 3, k + 2, k + 4)]
            mats += [0, 0]
    k = len(verts)
    verts += [(-.028, -1.98, .05), (.028, -1.98, .05), (.004, 1.7, .05), (-.004, 1.7, .05)]
    faces.append((k, k + 1, k + 2, k + 3))
    mats.append(1)
    me.from_pydata(verts, [], faces)
    me.materials.append(leaf)
    me.materials.append(stem)
    for poly, m in zip(me.polygons, mats):
        poly.material_index = m
    put(me, (0, 0, 0), Euler((0, 0, 0)).to_quaternion(), 1)
    path = os.path.join(WORK, "foliage_frond.png")
    shoot(scene, path, 256, 1024, 4.0)
    return path


ONLY = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["oak", "poinciana", "hibiscus", "hedge", "frond"]
for cell in ONLY:
    render_frond() if cell == "frond" else render_cell(cell)
print("FOLIAGE RENDERED", WORK)
