"""
Procedural Headless Blender Generator for the Port Sol yard tractor
(`public/assets/models/yardtruck.glb`) — a cab-over terminal shunt tractor
used to marshal container chassis around the Port Sol yard.

Conventions (matching the drivable car fleet):
- Front of vehicle faces -Z in glTF/three.js space. This script builds in
  Blender space (X right, Y forward/nose, Z up); the glTF exporter maps
  (x,y,z) -> (x,z,-y), so Blender +Y (nose) becomes glTF -Z (forward). 
- Origin at ground level, centered between the axles.
- Wheels are separate objects named wheel_fl / wheel_fr / wheel_rl /
  wheel_rr with origins at their hub centers (existing vehicle mesh code
  rewires these for spin + front steering).
- Materials are named for the vehicle material remap: Paint (cab/frame,
  tinted by the paint system), Glass, ClearLens, RedLens, Tire, Alloy,
  Chrome, DarkTrim.

Run:
  PYTHONDONTWRITEBYTECODE=1 blender --background --python scripts/generate-blender-yardtruck.py
  node scripts/compress-props.mjs public/assets/models/yardtruck.glb
"""
import math
import os

import bpy

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models", "yardtruck.glb"))

bpy.ops.wm.read_factory_settings(use_empty=True)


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


def _basis(p1, p2):
    import mathutils
    d = mathutils.Vector(p2) - mathutils.Vector(p1)
    length = d.length
    d.normalize()
    ref = mathutils.Vector((0, 0, 1))
    if abs(d.dot(ref)) > 0.9:
        ref = mathutils.Vector((1, 0, 0))
    u = d.cross(ref); u.normalize()
    v = d.cross(u); v.normalize()
    return d, u, v, length


def tube_into(verts, faces, p1, p2, r, seg=10):
    """Cylinder between two points (verts may be uncentered/local)."""
    import mathutils
    d, u, v, length = _basis(p1, p2)
    p1v = mathutils.Vector(p1)
    i = len(verts)
    for p, w in ((p1v, 0.0), (p1v + d * length, 1.0)):
        for si in range(seg):
            a = 2 * math.pi * si / seg
            off = u * (r * math.cos(a)) + v * (r * math.sin(a))
            q = p + off
            verts.append((q.x, q.y, q.z))
    for si in range(seg):
        a0 = i + si; a1 = i + (si + 1) % seg
        b0 = i + seg + si; b1 = i + seg + (si + 1) % seg
        faces.append((a0, b0, b1, a1))
    faces.append(tuple(i + seg + si for si in range(seg)))
    faces.append(tuple(i + (seg - 1 - si) for si in range(seg)))


def torus_x_into(verts, faces, center, ring_r, tube_r, seg_t=20, seg_p=10):
    """Tire torus around the X axis (wheel plane YZ), verts relative to center."""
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


def mesh_obj(name, verts, faces, material, loc=(0, 0, 0), smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    ob.location = loc
    bpy.context.collection.objects.link(ob)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    me.update()
    return ob


# ── Materials (names drive the three.js vehicle material remap) ──────────────
M_PAINT = mat("Paint", (0.85, 0.55, 0.12), rough=0.42, metal=0.35)   # port orange (resprayable)
M_GLASS = mat("Glass", (0.04, 0.07, 0.10), rough=0.08, metal=0.4)
M_CLEAR = mat("ClearLens", (0.85, 0.92, 0.97), rough=0.15, metal=0.1)
M_RED = mat("RedLens", (0.55, 0.05, 0.08), rough=0.2, metal=0.1)
M_TIRE = mat("Tire", (0.045, 0.045, 0.05), rough=0.95, metal=0.0)
M_ALLOY = mat("Alloy", (0.62, 0.65, 0.70), rough=0.35, metal=0.9)
M_CHROME = mat("Chrome", (0.88, 0.91, 0.95), rough=0.14, metal=1.0)
M_DARK = mat("DarkTrim", (0.10, 0.11, 0.12), rough=0.7, metal=0.4)
M_STEEL = mat("SteelDark", (0.20, 0.21, 0.23), rough=0.5, metal=0.7)

# ── Key dimensions (Blender: x right, y forward, z up; front axle y=+1.95) ──
WHEEL_R = 0.52
FRONT_Y, REAR_Y = 1.95, -1.55
TRACK_X = 1.02

# ── Chassis + frame (Paint) ──────────────────────────────────────────────────
for target, build in (
    ("Frame", lambda v, f: (
        box_into(v, f, -0.45, -0.05, 1.08, 0.22, 5.5, 0.30),
        box_into(v, f, 0.45, -0.05, 1.08, 0.22, 5.5, 0.30),
        box_into(v, f, 0, -2.75, 1.02, 2.0, 0.35, 0.42),          # rear crossmember
        box_into(v, f, 0, 2.62, 0.95, 2.2, 0.3, 0.5),             # front bumper beam
        box_into(v, f, 0, 2.45, 0.62, 2.3, 0.55, 0.35),           # lower valance
        box_into(v, f, -1.02, -1.55, 0.98, 0.5, 1.5, 0.28),       # rear mudguard L
        box_into(v, f, 1.02, -1.55, 0.98, 0.5, 1.5, 0.28),        # rear mudguard R
    )),
):
    pv, pf = [], []
    build(pv, pf)
    mesh_obj(target, pv, pf, M_PAINT)

# Fifth-wheel plate + pivot (DarkTrim) at the rear frame
pv, pf = [], []
tube_into(pv, pf, (0, -1.85, 1.26), (0, -1.85, 1.40), 0.58, seg=18)
box_into(pv, pf, 0, -1.85, 1.22, 1.1, 0.5, 0.16)
mesh_obj("FifthWheel", pv, pf, M_DARK)

# Fuel tank (Alloy cylinder along Y, right side) + battery box (left)
pv, pf = [], []
tube_into(pv, pf, (1.08, -0.85, 0.82), (1.08, 0.75, 0.82), 0.34, seg=14)
mesh_obj("FuelTank", pv, pf, M_ALLOY)
pv, pf = [], []
box_into(pv, pf, -1.05, -0.1, 0.78, 0.55, 1.3, 0.5)
mesh_obj("BatteryBox", pv, pf, M_DARK)

# Steps below both cab doors (SteelDark)
pv, pf = [], []
for sx in (-1.18, 1.18):
    box_into(pv, pf, sx, 1.55, 0.32, 0.42, 0.9, 0.08)
    box_into(pv, pf, sx, 1.55, 0.68, 0.42, 0.9, 0.08)
    box_into(pv, pf, sx, 1.55, 1.02, 0.42, 0.9, 0.36)
mesh_obj("CabSteps", pv, pf, M_STEEL)

# ── Cab-over cab (Paint shell, Glass band, roof) ─────────────────────────────
pv, pf = [], []
box_into(pv, pf, 0, 1.78, 1.85, 2.3, 1.55, 1.5)            # lower cab
box_into(pv, pf, 0, 1.78, 3.10, 2.36, 1.58, 0.12)          # roof
for sx in (-1.13, 1.13):
    for sy in (1.06, 2.50):
        box_into(pv, pf, sx, sy, 2.62, 0.10, 0.10, 0.92)   # corner pillars
box_into(pv, pf, 0, 2.54, 2.62, 0.09, 0.07, 0.88)          # windshield divider
box_into(pv, pf, 0, 1.78, 2.16, 2.3, 1.55, 0.08)           # glass band sill
mesh_obj("Cab", pv, pf, M_PAINT)

pv, pf = [], []
box_into(pv, pf, 0, 1.78, 2.62, 2.24, 1.50, 0.86)          # wraparound glass band
box_into(pv, pf, 0, 1.005, 2.62, 1.7, 0.05, 0.66)          # rear window
mesh_obj("CabGlass", pv, pf, M_GLASS)

# Front face: headlights, grille, indicators (ClearLens / DarkTrim / RedLens rear)
pv, pf = [], []
for sx in (-0.78, 0.78):
    box_into(pv, pf, sx, 2.57, 1.74, 0.54, 0.09, 0.36)     # headlight buckets
    box_into(pv, pf, sx * 1.32, 2.57, 1.74, 0.20, 0.09, 0.22)  # indicators
mesh_obj("Headlights", pv, pf, M_CLEAR)
pv, pf = [], []
box_into(pv, pf, 0, 2.56, 1.52, 0.95, 0.08, 0.52)          # grille
mesh_obj("Grille", pv, pf, M_DARK)
pv, pf = [], []
for sx in (-0.85, 0.85):
    box_into(pv, pf, sx, -2.94, 1.30, 0.5, 0.08, 0.28)     # tail lights
    box_into(pv, pf, sx, -2.94, 1.72, 0.34, 0.08, 0.16)
mesh_obj("TailLights", pv, pf, M_RED)
pv, pf = [], []
for mx in (-0.55, 0, 0.55):
    box_into(pv, pf, mx, 2.52, 3.13, 0.16, 0.3, 0.07)      # roof marker lights
mesh_obj("MarkerLights", pv, pf, M_CLEAR)

# Door handles, seams, mirrors (Chrome arms, DarkTrim mirror heads)
pv, pf = [], []
for sx in (-1.16, 1.16):
    box_into(pv, pf, sx, 1.30, 2.02, 0.04, 0.34, 0.07)     # door handle
    box_into(pv, pf, sx, 1.06, 1.90, 0.03, 0.05, 1.25)     # door seams
    box_into(pv, pf, sx, 2.42, 1.90, 0.03, 0.05, 1.25)
    tube_into(pv, pf, (sx * 0.98, 2.48, 2.78), (sx * 1.28, 2.40, 2.72), 0.022, seg=6)
mesh_obj("CabTrim", pv, pf, M_CHROME)
pv, pf = [], []
for sx in (-1.32, 1.32):
    box_into(pv, pf, sx, 2.38, 2.58, 0.07, 0.30, 0.46)     # mirror heads
mesh_obj("Mirrors", pv, pf, M_DARK)

# Exhaust stack behind cab (right) + muffler (SteelDark / Chrome tip)
pv, pf = [], []
tube_into(pv, pf, (0.98, 0.88, 1.15), (0.98, 0.88, 3.28), 0.07, seg=10)
box_into(pv, pf, 0.85, 0.35, 0.92, 0.5, 1.1, 0.42)
mesh_obj("Exhaust", pv, pf, M_CHROME)
pv, pf = [], []
for hx in (-0.5, 0.5):
    tube_into(pv, pf, (hx, 1.85, 3.22), (hx, 2.32, 3.26), 0.045, seg=8)  # air horns
mesh_obj("AirHorns", pv, pf, M_CHROME)

# Interior hints: dash, seats, steering wheel + column (DarkTrim)
pv, pf = [], []
box_into(pv, pf, 0, 2.22, 1.98, 2.0, 0.38, 0.34)           # dash
box_into(pv, pf, -0.38, 1.72, 1.42, 0.62, 0.55, 0.18)      # driver cushion
box_into(pv, pf, -0.38, 1.42, 1.86, 0.62, 0.16, 0.80)      # driver backrest
box_into(pv, pf, 0.38, 1.72, 1.42, 0.62, 0.55, 0.18)       # passenger cushion
box_into(pv, pf, 0.38, 1.42, 1.86, 0.62, 0.16, 0.80)       # passenger backrest
tube_into(pv, pf, (-0.38, 2.28, 1.82), (-0.38, 2.10, 2.02), 0.035, seg=8)  # column
mesh_obj("Interior", pv, pf, M_DARK)
# Steering wheel rim: 12-segment ring tilted back toward the driver.
pv, pf = [], []
_wc = (-0.38, 2.08, 2.04)
for si in range(12):
    a0 = 2 * math.pi * si / 12
    a1 = 2 * math.pi * (si + 1) / 12
    p0 = (_wc[0] + 0.21 * math.cos(a0), _wc[1] + 0.10 * math.sin(a0), _wc[2] + 0.19 * math.sin(a0))
    p1 = (_wc[0] + 0.21 * math.cos(a1), _wc[1] + 0.10 * math.sin(a1), _wc[2] + 0.19 * math.sin(a1))
    tube_into(pv, pf, p0, p1, 0.024, seg=6)
mesh_obj("SteeringWheel", pv, pf, M_DARK)


# ── Wheels (named pivots wheel_fl/fr/rl/rr, geometry relative to hub) ───────
def build_wheel(name, x, y, dual=False):
    pivot = bpy.data.objects.new(name, None)
    pivot.location = (x, y, WHEEL_R)
    bpy.context.collection.objects.link(pivot)
    bpy.context.view_layer.update()
    inv = pivot.matrix_world.inverted()

    tv, tf = [], []
    offsets = (-0.155, 0.155) if dual else (0.0,)
    for ox in offsets:
        torus_x_into(tv, tf, (ox, 0, 0), WHEEL_R - 0.13, 0.13, seg_t=22, seg_p=12)
    tire = mesh_obj(name + "_tire", tv, tf, M_TIRE, loc=(x, y, WHEEL_R))
    tire.parent = pivot
    tire.matrix_parent_inverse = inv

    av, af = [], []
    rim_x = 0.17 if x > 0 else -0.17
    if dual:
        tube_into(av, af, (-0.30, 0, 0), (0.30, 0, 0), 0.27, seg=14)
    else:
        tube_into(av, af, (-0.15, 0, 0), (0.15, 0, 0), 0.27, seg=14)
    tube_into(av, af, (rim_x - 0.05, 0, 0), (rim_x + 0.05, 0, 0), 0.12, seg=10)
    rim = mesh_obj(name + "_rim", av, af, M_ALLOY, loc=(x, y, WHEEL_R))
    rim.parent = pivot
    rim.matrix_parent_inverse = inv
    return pivot


build_wheel("wheel_fl", -TRACK_X, FRONT_Y)
build_wheel("wheel_fr", TRACK_X, FRONT_Y)
build_wheel("wheel_rl", -TRACK_X, REAR_Y, dual=True)
build_wheel("wheel_rr", TRACK_X, REAR_Y, dual=True)

# ── Axles (SteelDark, static) ────────────────────────────────────────────────
pv, pf = [], []
tube_into(pv, pf, (-1.05, FRONT_Y, WHEEL_R), (1.05, FRONT_Y, WHEEL_R), 0.09, seg=10)
tube_into(pv, pf, (-1.05, REAR_Y, WHEEL_R), (1.05, REAR_Y, WHEEL_R), 0.11, seg=10)
box_into(pv, pf, 0, REAR_Y, 0.62, 0.55, 0.55, 0.4)          # rear differential
mesh_obj("Axles", pv, pf, M_STEEL)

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
print(f"[yardtruck] Wrote {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024.0:.1f} KB)")
