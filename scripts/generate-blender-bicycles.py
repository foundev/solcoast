"""
Procedural Headless Blender Generator for the three rideable Port Sol bicycles
(`public/assets/models/bike_cruiser.glb`, `bike_road.glb`, `bike_beach.glb`).

Built in Blender space (X right, Y forward/nose, Z up); the glTF exporter
maps (x,y,z) -> (x,z,-y), so Blender +Y (front wheel) becomes glTF -Z,
matching the vehicle fleet's forward axis.

Articulated pivots the game animates every frame:
- "Steer"      empty at the head-tube top; fork, stem, bars and the front
               wheel pivot are its children (steering rotation).
- "WheelFront" empty at the front hub (child of Steer; spin).
- "WheelRear"  empty at the rear hub (spin).
- "Crank"      empty at the bottom bracket; chainring, arms, pedals (spin).
All pivot geometry is built relative to its pivot origin.

Run:
  PYTHONDONTWRITEBYTECODE=1 blender --background --python scripts/generate-blender-bicycles.py
  node scripts/compress-props.mjs public/assets/models/bike_cruiser.glb ...
"""
import math
import os

import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))


def mat(name, rgb, rough=0.55, metal=0.3):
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


def tube_into(verts, faces, p1, p2, r, seg=8):
    d = Vector(p2) - Vector(p1)
    length = d.length
    d.normalize()
    ref = Vector((0, 0, 1))
    if abs(d.dot(ref)) > 0.9:
        ref = Vector((1, 0, 0))
    u = d.cross(ref); u.normalize()
    v = d.cross(u); v.normalize()
    p1v = Vector(p1)
    i = len(verts)
    for p in (p1v, p1v + d * length):
        for si in range(seg):
            a = 2 * math.pi * si / seg
            q = p + u * (r * math.cos(a)) + v * (r * math.sin(a))
            verts.append((q.x, q.y, q.z))
    for si in range(seg):
        a0 = i + si; a1 = i + (si + 1) % seg
        b0 = i + seg + si; b1 = i + seg + (si + 1) % seg
        faces.append((a0, b0, b1, a1))
    faces.append(tuple(i + seg + si for si in range(seg)))
    faces.append(tuple(i + (seg - 1 - si) for si in range(seg)))


def torus_x_into(verts, faces, center, ring_r, tube_r, seg_t=24, seg_p=10):
    """Tire torus around the X axle (wheel plane YZ), verts relative to center."""
    cx, cy, cz = center
    i = len(verts)
    for ti in range(seg_t):
        th = 2 * math.pi * ti / seg_t
        for pi in range(seg_p):
            ph = 2 * math.pi * pi / seg_p
            rr = ring_r + tube_r * math.cos(ph)
            verts.append((cx + tube_r * math.sin(ph), cy + rr * math.cos(th), cz + rr * math.sin(th)))
    for ti in range(seg_t):
        for pi in range(seg_p):
            a = i + ti * seg_p + pi
            b = i + ((ti + 1) % seg_t) * seg_p + pi
            c = i + ((ti + 1) % seg_t) * seg_p + (pi + 1) % seg_p
            dd = i + ti * seg_p + (pi + 1) % seg_p
            faces.append((a, b, c, dd))


def arc_strip_into(verts, faces, cy, cz, r, width, a0_deg, a1_deg, seg=10):
    """Fender strip over a wheel (center axis along X at (cy,cz) in YZ)."""
    i = len(verts)
    for si in range(seg + 1):
        a = math.radians(a0_deg + (a1_deg - a0_deg) * si / seg)
        y = cy + r * math.cos(a)
        z = cz + r * math.sin(a)
        verts.append((-width / 2, y, z))
        verts.append((width / 2, y, z))
    for si in range(seg):
        a0 = i + si * 2; a1 = a0 + 1; b0 = a0 + 2; b1 = a0 + 3
        faces.append((a0, b0, b1, a1))


def mesh_obj(name, verts, faces, material, loc=(0, 0, 0), parent=None, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    ob.location = loc
    bpy.context.collection.objects.link(ob)
    if parent is not None:
        bpy.context.view_layer.update()
        ob.parent = parent
        ob.matrix_parent_inverse = parent.matrix_world.inverted()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    me.update()
    return ob


def empty_obj(name, loc, parent=None):
    ob = bpy.data.objects.new(name, None)
    ob.location = loc
    bpy.context.collection.objects.link(ob)
    if parent is not None:
        bpy.context.view_layer.update()
        ob.parent = parent
        ob.matrix_parent_inverse = parent.matrix_world.inverted()
    return ob


# ── Shared materials (names drive the three.js vehicle material remap;
#    frame "Paint" is replaced by the game's paint material per vehicle) ────
M_PAINT = mat("Paint", (0.75, 0.75, 0.75), rough=0.35, metal=0.45)
M_TIRE = mat("Tire", (0.05, 0.05, 0.055), rough=0.95, metal=0.0)
M_ALLOY = mat("Alloy", (0.62, 0.65, 0.70), rough=0.35, metal=0.9)
M_CHROME = mat("Chrome", (0.88, 0.91, 0.95), rough=0.15, metal=1.0)
M_RUBBER = mat("Rubber", (0.08, 0.08, 0.09), rough=0.9, metal=0.0)
M_LEATHER = mat("Leather", (0.32, 0.20, 0.12), rough=0.85, metal=0.0)
M_DARKMETAL = mat("DarkMetal", (0.16, 0.17, 0.19), rough=0.5, metal=0.6)

RH = (0.0, -0.52, 0.34)   # rear hub
FH = (0.0, 0.52, 0.34)    # front hub


def build_wheel(pivot, hub, tire_tube, spokes=12):
    ring_r = 0.34 - tire_tube
    tv, tf = [], []
    torus_x_into(tv, tf, hub, ring_r, tire_tube, seg_t=24, seg_p=10)
    mesh_obj("Tire", tv, tf, M_TIRE, parent=pivot)
    av, af = [], []
    torus_x_into(av, af, hub, ring_r - 0.028, 0.009, seg_t=24, seg_p=8)
    tube_into(av, af, (hub[0] - 0.045, hub[1], hub[2]), (hub[0] + 0.045, hub[1], hub[2]), 0.016, seg=8)
    for si in range(spokes):
        a = 2 * math.pi * si / spokes
        rim_p = (hub[0], hub[1] + (ring_r - 0.03) * math.cos(a), hub[2] + (ring_r - 0.03) * math.sin(a))
        hub_p = (hub[0] + (0.02 if si % 2 else -0.02), hub[1], hub[2])
        tube_into(av, af, hub_p, rim_p, 0.0016, seg=5)
    mesh_obj("Rim", av, af, M_ALLOY, parent=pivot)


def build_bike(cfg):
    bb = cfg["bb"]; st = cfg["seat_top"]; ht = cfg["head_top"]
    rake = math.radians(cfg["rake_deg"])
    axis = (0.0, -math.sin(rake), math.cos(rake))  # head-tube axis, pointing up-back
    hb = (ht[0] - axis[0] * 0.17, ht[1] - axis[1] * 0.17, ht[2] - axis[2] * 0.17)

    steer = empty_obj("Steer", ht)
    wheel_f = empty_obj("WheelFront", FH, parent=steer)
    wheel_r = empty_obj("WheelRear", RH)
    crank = empty_obj("Crank", bb)

    steered = []   # (verts, faces, material) built in world coords, parented to Steer
    frame = []
    chrome = []

    def tube(lst, p1, p2, r, seg=8):
        v, f = [], []
        tube_into(v, f, p1, p2, r, seg=seg)
        lst.append((v, f))

    # ── Frame (Paint) ──
    if cfg["frame"] == "cruiser":
        tube(frame, hb, (0, 0.16, 0.40), 0.026)                       # low step-through down tube
        tube(frame, (0, 0.16, 0.40), bb, 0.026)
        tube(frame, (0, -0.04, 0.62), (0, st[1] + 0.04, st[2] - 0.10), 0.020)  # seat cluster brace
    elif cfg["frame"] == "beach":
        tube(frame, hb, (0, 0.10, 0.42), 0.032)                       # fat loop down tube
        tube(frame, (0, 0.10, 0.42), bb, 0.032)
    else:  # road diamond
        tube(frame, ht, st, 0.019)                                    # top tube
        tube(frame, hb, bb, 0.024)                                    # down tube
    tube(frame, bb, st, 0.021)                                        # seat tube
    tube(frame, hb, ht, 0.024)                                        # head tube
    for sx in (-1, 1):
        tube(frame, (sx * 0.02, st[1] + 0.03, st[2] - 0.05), (sx * 0.045, RH[1], RH[2]), 0.011)  # seat stays
        tube(frame, (sx * 0.04, bb[1], bb[2]), (sx * 0.045, RH[1], RH[2]), 0.012)               # chain stays
    if cfg.get("kickstand"):
        # Separate pivot node so the game can flip the stand up while riding.
        stand = empty_obj("Kickstand", (-0.05, -0.30, 0.30))
        kv2, kf2 = [], []
        tube_into(kv2, kf2, (-0.05, -0.30, 0.30), (-0.24, -0.40, 0.015), 0.011)
        mesh_obj("KickstandLeg", kv2, kf2, M_DARKMETAL, parent=stand)
    fv, ff = [], []
    for v, f in frame:
        off = len(fv); fv += v; ff += [tuple(i + off for i in t) for t in f]
    mesh_obj("Frame", fv, ff, M_PAINT)

    # Chain runs (DarkMetal, static)
    cv, cf = [], []
    tube_into(cv, cf, (0.035, bb[1], bb[2] + 0.10), (0.045, RH[1], RH[2] + 0.045), 0.006, seg=5)
    tube_into(cv, cf, (0.035, bb[1], bb[2] - 0.10), (0.045, RH[1], RH[2] - 0.045), 0.006, seg=5)
    mesh_obj("Chain", cv, cf, M_DARKMETAL)

    # ── Fork + stem + bars (Steer children) ──
    for sx in (-1, 1):
        tube(steered, (sx * 0.028, hb[1], hb[2]), (sx * 0.045, FH[1], FH[2]), 0.011)
    bc = cfg["bar_center"]
    tube(steered, ht, bc, 0.017)                                      # stem
    sv, sf = [], []
    for v, f in steered:
        off = len(sv); sv += v; sf += [tuple(i + off for i in t) for t in f]
    mesh_obj("Fork", sv, sf, M_PAINT, parent=steer)

    bv, bf = [], []
    if cfg["bars"] == "swept":
        for sx in (-1, 1):
            grip = (sx * cfg["grip_x"], cfg["grip_y"], cfg["grip_z"])
            mid = (sx * 0.16, bc[1] - 0.02, bc[2])
            tube_into(bv, bf, bc, mid, 0.0115, seg=8)
            tube_into(bv, bf, mid, grip, 0.0115, seg=8)
    else:  # road drops
        tube_into(bv, bf, (-0.19, bc[1], bc[2]), (0.19, bc[1], bc[2]), 0.0115, seg=8)
        for sx in (-1, 1):
            p0 = (sx * 0.19, bc[1], bc[2])
            p1 = (sx * 0.205, bc[1] + 0.06, bc[2] - 0.04)
            p2 = (sx * 0.205, bc[1] + 0.04, bc[2] - 0.12)
            p3 = (sx * 0.19, bc[1] - 0.02, bc[2] - 0.14)
            tube_into(bv, bf, p0, p1, 0.011, seg=8)
            tube_into(bv, bf, p1, p2, 0.011, seg=8)
            tube_into(bv, bf, p2, p3, 0.011, seg=8)
    mesh_obj("Handlebar", bv, bf, M_CHROME, parent=steer)

    # Grips / hoods (Rubber, Steer children)
    gv, gf = [], []
    if cfg["bars"] == "swept":
        for sx in (-1, 1):
            grip = (sx * cfg["grip_x"], cfg["grip_y"], cfg["grip_z"])
            inner = (grip[0] * 0.78, grip[1] + 0.035, grip[2])
            tube_into(gv, gf, inner, grip, 0.016, seg=8)
    else:
        for sx in (-1, 1):
            box_into(gv, gf, sx * 0.205, bc[1] + 0.045, bc[2] - 0.045, 0.038, 0.10, 0.055)
    mesh_obj("Grips", gv, gf, M_RUBBER, parent=steer)

    # ── Wheels ──
    build_wheel(wheel_f, FH, cfg["tire_tube"])
    build_wheel(wheel_r, RH, cfg["tire_tube"])
    # Rear cog (spins with the rear wheel)
    cog_v, cog_f = [], []
    torus_x_into(cog_v, cog_f, (0.045, RH[1], RH[2]), 0.045, 0.006, seg_t=16, seg_p=6)
    mesh_obj("RearCog", cog_v, cog_f, M_DARKMETAL, parent=wheel_r)

    # ── Crankset (Crank pivot children; right arm forward at rest angle 0) ──
    kv, kf = [], []
    torus_x_into(kv, kf, (0.035, bb[1], bb[2]), 0.10, 0.009, seg_t=20, seg_p=6)   # chainring
    tube_into(kv, kf, (-0.05, bb[1], bb[2]), (0.05, bb[1], bb[2]), 0.022, seg=10)  # axle
    for sx, fwd in ((1, 1), (-1, -1)):
        # crank arm: from axle outward-forward (right) / backward (left)
        tube_into(kv, kf, (sx * 0.055, bb[1] + fwd * 0.01, bb[2]), (sx * 0.055, bb[1] + fwd * 0.17, bb[2]), 0.013, seg=6)
        tube_into(kv, kf, (sx * 0.055, bb[1] + fwd * 0.17, bb[2]), (sx * 0.16, bb[1] + fwd * 0.17, bb[2]), 0.009, seg=6)
    mesh_obj("Crankset", kv, kf, M_ALLOY, parent=crank)
    pv, pf = [], []
    for sx, fwd in ((1, 1), (-1, -1)):
        box_into(pv, pf, sx * 0.175, bb[1] + fwd * 0.17, bb[2] + 0.012, 0.10, 0.075, 0.022)  # pedal bodies
    mesh_obj("Pedals", pv, pf, M_RUBBER, parent=crank)

    # ── Saddle + seatpost ──
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1.0, location=(0, st[1] - 0.02, st[2] + 0.035))
    saddle = bpy.context.active_object
    saddle.name = "Saddle"
    saddle.scale = cfg["saddle_scale"]
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    saddle.data.materials.append(M_LEATHER)
    post_v, post_f = [], []
    tube_into(post_v, post_f, st, (0, st[1] - 0.01, st[2] + 0.03), 0.014, seg=8)
    mesh_obj("Seatpost", post_v, post_f, M_ALLOY)

    # ── Fenders (cruiser / beach) ──
    if cfg.get("fenders"):
        wdt = cfg["fender_w"]
        for hub, a0, a1, nm in ((FH, 15, 150, "FenderFront"), (RH, 25, 165, "FenderRear")):
            fv2, ff2 = [], []
            arc_strip_into(fv2, ff2, hub[1], hub[2], 0.375, wdt, a0, a1, seg=12)
            mesh_obj(nm, fv2, ff2, M_PAINT, parent=(steer if nm == "FenderFront" else None))


VARIANTS = [
    {
        "file": "bike_cruiser.glb", "frame": "cruiser", "bars": "swept",
        "bb": (0, 0.06, 0.30), "seat_top": (0, -0.20, 0.88), "head_top": (0, 0.40, 0.94),
        "rake_deg": 20, "bar_center": (0, 0.30, 1.02),
        "grip_x": 0.27, "grip_y": 0.20, "grip_z": 1.02,
        "tire_tube": 0.035, "saddle_scale": (0.085, 0.14, 0.035),
        "fenders": True, "fender_w": 0.055, "kickstand": True,
    },
    {
        "file": "bike_road.glb", "frame": "road", "bars": "drops",
        "bb": (0, 0.07, 0.29), "seat_top": (0, -0.16, 0.88), "head_top": (0, 0.42, 0.90),
        "rake_deg": 16, "bar_center": (0, 0.40, 0.94),
        "grip_x": 0.205, "grip_y": 0.44, "grip_z": 0.895,
        "tire_tube": 0.018, "saddle_scale": (0.065, 0.13, 0.028),
        "fenders": False, "kickstand": False,
    },
    {
        "file": "bike_beach.glb", "frame": "beach", "bars": "swept",
        "bb": (0, 0.02, 0.30), "seat_top": (0, -0.24, 0.84), "head_top": (0, 0.36, 1.00),
        "rake_deg": 24, "bar_center": (0, 0.24, 1.10),
        "grip_x": 0.29, "grip_y": 0.22, "grip_z": 1.08,
        "tire_tube": 0.04, "saddle_scale": (0.10, 0.15, 0.04),
        "fenders": True, "fender_w": 0.07, "kickstand": True,
    },
]

for cfg in VARIANTS:
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    build_bike(cfg)
    out = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models", cfg["file"]))
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_materials="EXPORT",
    )
    print(f"[bicycles] Wrote {out} ({os.path.getsize(out) / 1024.0:.1f} KB)")
