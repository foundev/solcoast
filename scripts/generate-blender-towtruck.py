"""Generate the sculpted City Tow Service rollback flatbed truck GLB.

Creates ``public/assets/models/towtruck.glb`` with a medium-duty Ford F-650 /
Freightliner rollback recovery truck silhouette:
  - Contoured hood, louvered chrome radiator grille, recessed dual headlights,
    heavy front push-bumper with tow shackles, roofed cab with real window frames
    & clear tinted glass panes, side mirrors, cab steps & diesel tanks
  - Full-width amber LED strobe bar (material ``AmberBeacon`` for live strobe)
  - Steel headache rack, cable winch drum, ribbed hydraulic flatbed deck (deck top
    calibrated at z = 0.98 m covering y = -3.70..+1.00 m so wrecks placed at
    BED_BACK = 1.2 / BED_Y = 0.98 ride flush!), side stake pockets, under-lift wheel
    stinger & mudflaps
  - Articulated ``wheel_fl``, ``wheel_fr``, ``wheel_rl``, ``wheel_rr`` pivots

Coordinate convention (export_yup=True):
  - Blender +Y -> glTF -Z (front)
  - Blender -Y -> glTF +Z (rear; deck center sits around y = -1.2 == glTF z = +1.2)
  - Blender +Z -> glTF +Y (up; grounded at min_z = 0, deck top = 0.98 m).
"""

import math
import os
import bpy
import bmesh
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models", "towtruck.glb"))


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_mat(name, srgb, rough=0.45, metal=0.1, alpha=1.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (
        srgb_to_lin(srgb[0]),
        srgb_to_lin(srgb[1]),
        srgb_to_lin(srgb[2]),
        1.0,
    )
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND"
    return m


def add_bm_obj(name, bm, material, smooth=True, bevel=0.0, seg=1):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(material)
    bpy.context.collection.objects.link(obj)
    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = seg
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(34.0)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier="Bevel")
    return obj


def bm_box(bm, cx, cy, cz, sx, sy, sz, rx=0.0, ry=0.0, rz=0.0):
    m = Matrix.Translation((cx, cy, cz))
    if rz:
        m = m @ Matrix.Rotation(rz, 4, "Z")
    if ry:
        m = m @ Matrix.Rotation(ry, 4, "Y")
    if rx:
        m = m @ Matrix.Rotation(rx, 4, "X")
    m = m @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def bm_cyl(bm, p1, p2, r1, r2=None, seg=14, cap=True):
    if r2 is None:
        r2 = r1
    a, b = Vector(p1), Vector(p2)
    d = b - a
    if d.length < 1e-6:
        return
    z_ax = d.normalized()
    up = Vector((0, 0, 1)) if abs(z_ax.z) < 0.92 else Vector((1, 0, 0))
    x_ax = up.cross(z_ax).normalized()
    y_ax = z_ax.cross(x_ax).normalized()
    ring0, ring1 = [], []
    for i in range(seg):
        th = 2.0 * math.pi * i / seg
        radial = x_ax * math.cos(th) + y_ax * math.sin(th)
        ring0.append(bm.verts.new(a + radial * r1))
        ring1.append(bm.verts.new(b + radial * r2))
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
    if cap:
        bm.faces.new(tuple(reversed(ring0)))
        bm.faces.new(tuple(ring1))


def bm_extruded_poly_x(bm, x0, x1, pts_yz):
    v0 = [bm.verts.new((x0, y, z)) for y, z in pts_yz]
    v1 = [bm.verts.new((x1, y, z)) for y, z in pts_yz]
    n = len(pts_yz)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    bm.faces.new(tuple(reversed(v0)))
    bm.faces.new(tuple(v1))


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    M_PAINT = make_mat("TowYellow", (0.94, 0.72, 0.14), rough=0.30, metal=0.14, coat=0.5)
    M_ACCENT = make_mat("TowNavy", (0.08, 0.15, 0.25), rough=0.40, metal=0.12)
    M_STEEL = make_mat("DeckSteel", (0.17, 0.19, 0.22), rough=0.58, metal=0.72)
    M_DARK = make_mat("TrimDark", (0.07, 0.08, 0.09), rough=0.65, metal=0.25)
    M_CHROME = make_mat("chrome", (0.88, 0.91, 0.95), rough=0.16, metal=0.96)
    M_GLASS = make_mat("glass", (0.05, 0.10, 0.15), rough=0.05, metal=0.2, alpha=0.78, coat=1.0)
    M_HEAD = make_mat("clearlens", (0.98, 0.98, 0.94), rough=0.10, metal=0.1)
    M_TAIL = make_mat("redlens", (0.86, 0.09, 0.08), rough=0.18, metal=0.05)
    M_AMBER = make_mat("AmberBeacon", (0.98, 0.56, 0.05), rough=0.14, metal=0.1)
    M_SEAT = make_mat("Interior", (0.14, 0.15, 0.17), rough=0.82, metal=0.0)
    M_TIRE = make_mat("tire", (0.045, 0.048, 0.052), rough=0.88, metal=0.02)
    M_RIM = make_mat("rim", (0.72, 0.75, 0.80), rough=0.24, metal=0.90)

    FRONT_Y = 2.68
    REAR_Y = -2.18
    TRACK_X = 1.04
    WHEEL_R = 0.46

    # ── 1. Steel Chassis Frame & Rollback Carrier Bed (deck top = z=0.98 m) ──
    bm_st = bmesh.new()
    for sx in (-0.44, 0.44):
        bm_box(bm_st, sx, -0.15, 0.62, 0.12, 7.20, 0.24)
    # Main Rollback Flatbed platform: z = 0.82 .. 0.98 (y = -3.72 .. +1.10 -> glTF z = -1.10 .. +3.72)
    bm_box(bm_st, 0.0, -1.28, 0.90, 2.46, 4.78, 0.16)
    # Tapered rear rollback dovetail ramp edge
    bm_extruded_poly_x(
        bm_st,
        -1.23,
        1.23,
        [
            (-3.66, 0.82),
            (-4.04, 0.68),
            (-4.04, 0.76),
            (-3.66, 0.98),
        ],
    )
    # Side rub-rails with stake pockets along flatbed edges
    for sx in (-1.24, 1.24):
        bm_box(bm_st, sx, -1.28, 0.93, 0.08, 4.78, 0.18)
        for py in (-3.3, -2.5, -1.7, -0.9, -0.1, 0.7):
            bm_box(bm_st, sx * 1.03, py, 0.93, 0.06, 0.12, 0.16)
    # Heavy Headache Pylon Rack behind cab (y = 1.12)
    for sx in (-1.08, 1.08):
        bm_box(bm_st, sx, 1.12, 1.72, 0.14, 0.16, 1.56)
    bm_box(bm_st, 0.0, 1.12, 2.46, 2.30, 0.18, 0.14)
    for px in (-0.65, -0.25, 0.25, 0.65):
        bm_box(bm_st, px, 1.12, 1.72, 0.05, 0.06, 1.38)
    # Hydraulic cable winch drum & steel wire spool + forged tow hook at head of bed
    bm_cyl(bm_st, (-0.36, 0.86, 1.12), (0.36, 0.86, 1.12), 0.14, seg=14)
    bm_box(bm_st, -0.44, 0.86, 1.08, 0.12, 0.34, 0.26)
    bm_box(bm_st, 0.44, 0.86, 1.08, 0.12, 0.34, 0.26)
    bm_cyl(bm_st, (0.0, 0.86, 1.12), (0.0, 0.02, 1.00), 0.018, seg=6)
    # Articulated rear under-lift wheel-lift stinger + crossbar
    bm_box(bm_st, 0.0, -3.55, 0.46, 0.22, 1.45, 0.14)
    bm_box(bm_st, 0.0, -4.16, 0.44, 1.88, 0.18, 0.10)
    # Axles
    bm_cyl(bm_st, (-0.98, FRONT_Y, WHEEL_R), (0.98, FRONT_Y, WHEEL_R), 0.075, seg=12)
    bm_cyl(bm_st, (-0.98, REAR_Y, WHEEL_R), (0.98, REAR_Y, WHEEL_R), 0.095, seg=14)
    add_bm_obj("BedAndChassis", bm_st, M_STEEL, bevel=0.012, seg=1)

    # ── 2. Contoured Medium-Duty Cab & Hood (WITH full Roof + Pillars!) ──────
    bm_cab = bmesh.new()
    # Lower cab tub (y = 1.24 .. 2.74, z = 0.72 .. 1.62)
    bm_box(bm_cab, 0.0, 1.98, 1.18, 2.24, 1.46, 0.88)
    # Sculpted sloped engine hood & arched front fenders (y = 2.66 .. 3.84)
    bm_extruded_poly_x(
        bm_cab,
        -1.08,
        1.08,
        [
            (2.64, 0.72),
            (3.84, 0.74),
            (3.84, 1.40),
            (3.70, 1.56),
            (2.74, 1.66),
            (2.64, 1.66),
        ],
    )
    # Open cab window pillars framing real sloped windshield + side doors + rear glass
    for sx in (-1.04, 1.04):
        bm_cyl(bm_cab, (sx, 2.70, 1.60), (sx, 2.38, 2.40), 0.068, 0.058, seg=8)  # A-pillars
        bm_box(bm_cab, sx, 1.38, 2.00, 0.11, 0.26, 0.86)                         # C-pillars
    # Real solid cab roof cap & subtle visor brow (NO missing roof!)
    bm_box(bm_cab, 0.0, 1.84, 2.42, 2.20, 1.22, 0.14)
    bm_box(bm_cab, 0.0, 2.46, 2.38, 2.16, 0.22, 0.08, rx=0.22)
    add_bm_obj("CabBody", bm_cab, M_PAINT, bevel=0.025, seg=2)

    # Navy municipal livery stripes on cab doors & rollback side rails
    bm_acc = bmesh.new()
    bm_box(bm_acc, 0.0, 2.04, 1.42, 2.27, 1.36, 0.22)
    for sx in (-1.27, 1.27):
        bm_box(bm_acc, sx, -1.28, 0.94, 0.04, 4.48, 0.12)
    add_bm_obj("TowLiveryStripe", bm_acc, M_ACCENT, bevel=0.005, seg=1)

    # Flush clear cab window panes & bench seat interior
    bm_gls = bmesh.new()
    bm_box(bm_gls, 0.0, 2.54, 1.99, 1.98, 0.024, 0.78, rx=-0.38)
    for sx in (-1.06, 1.06):
        bm_box(bm_gls, sx, 1.94, 1.98, 0.02, 0.74, 0.68)
    bm_box(bm_gls, 0.0, 1.32, 2.00, 1.66, 0.022, 0.60)
    add_bm_obj("CabGlass", bm_gls, M_GLASS, bevel=0.004, seg=1)

    bm_int = bmesh.new()
    bm_box(bm_int, 0.0, 1.72, 1.40, 1.80, 0.56, 0.16)
    bm_box(bm_int, 0.0, 1.48, 1.74, 1.78, 0.14, 0.62)
    bm_box(bm_int, 0.0, 2.36, 1.56, 1.88, 0.34, 0.24)
    add_bm_obj("CabInterior", bm_int, M_SEAT, bevel=0.01, seg=1)

    # ── 3. Chrome Grille, Push-Bumper, Mirrors & Steps ──────────────────────
    bm_chr = bmesh.new()
    # Chrome front bumper + hollow grille surround bezel + horizontal louver bars
    bm_box(bm_chr, 0.0, 3.92, 0.62, 2.34, 0.22, 0.28)
    bm_box(bm_chr, 0.0, 3.855, 1.44, 1.24, 0.06, 0.06)
    bm_box(bm_chr, 0.0, 3.855, 1.02, 1.24, 0.06, 0.06)
    for gx in (-0.59, 0.59):
        bm_box(bm_chr, gx, 3.855, 1.23, 0.06, 0.06, 0.44)
    for gz in (1.13, 1.23, 1.33):
        bm_box(bm_chr, 0.0, 3.85, gz, 1.12, 0.04, 0.03)
    # West-Coast truck mirror brackets L/R
    for sx in (-1.12, 1.12):
        out = -1 if sx < 0 else 1
        mx = sx + out * 0.22
        bm_cyl(bm_chr, (sx, 2.42, 2.18), (mx, 2.40, 2.18), 0.015, seg=6)
        bm_cyl(bm_chr, (sx, 2.42, 1.72), (mx, 2.40, 1.72), 0.015, seg=6)
        bm_box(bm_chr, mx, 2.38, 1.95, 0.07, 0.14, 0.34)
        # Side aluminum cab steps & saddle fuel tanks
        bm_box(bm_chr, sx * 0.96, 1.88, 0.48, 0.24, 0.88, 0.06)
        bm_cyl(bm_chr, (sx * 0.82, 0.92, 0.58), (sx * 0.82, 1.46, 0.58), 0.22, seg=14)
    add_bm_obj("ChromeTrim", bm_chr, M_CHROME, bevel=0.01, seg=1)

    # Dark trim: fender flares, grille mesh inner, mudflaps, wipers
    bm_tr = bmesh.new()
    bm_box(bm_tr, 0.0, 3.84, 1.24, 1.12, 0.05, 0.40)
    for sx in (-1.04, 1.04):
        bm_box(bm_tr, sx, REAR_Y - 0.62, 0.36, 0.58, 0.04, 0.48)
    for sx in (-0.42, 0.42):
        bm_box(bm_tr, sx, 4.02, 0.62, 0.10, 0.12, 0.14)  # front bumper push pads / hooks
    add_bm_obj("TrimDark", bm_tr, M_DARK, bevel=0.008, seg=1)

    # ── 4. Lights & Live Amber LED Lightbar ──────────────────────────────────
    bm_hd = bmesh.new()
    for sx in (-0.86, 0.86):
        bm_box(bm_hd, sx, 3.85, 1.20, 0.26, 0.05, 0.16)
    add_bm_obj("Headlights", bm_hd, M_HEAD, bevel=0.006, seg=1)

    bm_tl = bmesh.new()
    for sx in (-0.98, -0.78, 0.78, 0.98):
        bm_box(bm_tl, sx, -3.72, 0.86, 0.14, 0.04, 0.10)
    add_bm_obj("TailLights", bm_tl, M_TAIL, bevel=0.005, seg=1)

    bm_amb = bmesh.new()
    bm_box(bm_amb, 0.0, 1.98, 2.54, 1.38, 0.24, 0.11)
    for sx in (-0.86, 0.86):
        bm_box(bm_amb, sx, 1.12, 2.56, 0.14, 0.10, 0.08)
    add_bm_obj("AmberBeacon", bm_amb, M_AMBER, bevel=0.012, seg=1)

    # ── 5. Wheels (wheel_fl, wheel_fr, wheel_rl, wheel_rr) ───────────────────
    def build_wheel(name, wx, wy, dual=False):
        pivot = bpy.data.objects.new(name, None)
        pivot.location = (wx, wy, WHEEL_R)
        bpy.context.collection.objects.link(pivot)
        offsets = [-0.14, 0.14] if dual else [0.0]
        bm_t = bmesh.new()
        bm_r = bmesh.new()
        side = -1.0 if wx < 0 else 1.0
        for off in offsets:
            hw = 0.12
            prof = [
                (0.24, hw * 0.82), (0.35, hw * 0.98), (0.43, hw * 0.92), (0.46, hw * 0.74),
                (0.46, -hw * 0.74), (0.43, -hw * 0.92), (0.35, -hw * 0.98), (0.24, -hw * 0.82),
            ]
            seg_t = 22
            rings = []
            for s in range(seg_t):
                ang = 2.0 * math.pi * s / seg_t
                ca, sa = math.cos(ang), math.sin(ang)
                rings.append([bm_t.verts.new((off + w, ca * r, sa * r)) for r, w in prof])
            np = len(prof)
            for s in range(seg_t):
                ns = (s + 1) % seg_t
                for k in range(np):
                    nk = (k + 1) % np
                    bm_t.faces.new((rings[s][k], rings[ns][k], rings[ns][nk], rings[s][nk]))
            bm_cyl(bm_r, (off - hw * 0.6, 0, 0), (off + hw * 0.6, 0, 0), 0.245, seg=16)
        bm_cyl(bm_r, (-0.05, 0, 0), (side * (0.24 if dual else 0.13), 0, 0), 0.095, 0.08, seg=12)
        t_obj = add_bm_obj(name + "_tire", bm_t, M_TIRE, smooth=True)
        r_obj = add_bm_obj(name + "_rim", bm_r, M_RIM, smooth=True)
        t_obj.parent = pivot
        r_obj.parent = pivot

    build_wheel("wheel_fl", -TRACK_X, FRONT_Y)
    build_wheel("wheel_fr", TRACK_X, FRONT_Y)
    build_wheel("wheel_rl", -TRACK_X, REAR_Y, dual=True)
    build_wheel("wheel_rr", TRACK_X, REAR_Y, dual=True)

    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[towtruck] Exported {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
