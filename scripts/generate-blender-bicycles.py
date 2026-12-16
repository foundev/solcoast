"""Generate Sol Coast's 3 articulated rideable bicycle GLBs in headless Blender.

Produces cleanly articulated, non-kinked, doubly-thick fendered bicycles:
  - ``public/assets/models/bike_cruiser.glb`` (Cantilever frame, chrome rack, bullet lamp)
  - ``public/assets/models/bike_road.glb``    (Deep-section aero wheels, disc rotors, STI drops, water bottle)
  - ``public/assets/models/bike_beach.glb``   (Step-through swan frame, whitewalls, woven front basket)

Articulated node contract preserved verbatim for ``src/entities/vehicle.ts`` & ``BIKE_FIT`` in ``src/entities/player.ts``:
  - ``Steer``      pivot at head-tube top (axis tilted back by ``head_deg``; fork, stem, bars, WheelFront)
  - ``WheelFront`` pivot at front hub (child of Steer; spin around +X)
  - ``WheelRear``  pivot at rear hub (spin around +X)
  - ``Crank``      pivot at bottom bracket (chainring spider, crank arms, pedals; right arm +Y forward at rest)
  - ``Kickstand``  pivot at left rear stay (grounded leg + foot pad, rotates cleanly via script)
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models"))


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def mat(name, srgb, rough=0.45, metal=0.15, coat=0.0):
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
    return m


def mesh_obj(name, verts, faces, material, loc=(0, 0, 0), parent=None, smooth=True):
    mesh = bpy.data.meshes.new(name + "Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(material)
    for p in mesh.polygons:
        p.use_smooth = smooth
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.data = mesh
    if parent is not None:
        px, py, pz = parent.matrix_world.translation
        for v in mesh.vertices:
            v.co.x -= px
            v.co.y -= py
            v.co.z -= pz
        obj.parent = parent
        obj.location = (loc[0] - px, loc[1] - py, loc[2] - pz)
        # Counteract only if caller specified shifted loc: children built in world coords sit cleanly at local offset
        obj.location = (0, 0, 0)
    else:
        obj.location = loc
    bpy.context.collection.objects.link(obj)
    return obj


def empty_obj(name, world_loc, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        px, py, pz = parent.matrix_world.translation
        obj.parent = parent
        obj.location = (world_loc[0] - px, world_loc[1] - py, world_loc[2] - pz)
    else:
        obj.location = world_loc
    bpy.context.view_layer.update()
    return obj


def _frame(p1, p2):
    a = Vector(p1)
    b = Vector(p2)
    t = b - a
    if t.length < 1e-6:
        t = Vector((0, 1, 0))
    else:
        t.normalize()
    up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
    u = t.cross(up).normalized()
    v = t.cross(u).normalized()
    return a, b, u, v


def tube_into(verts, faces, p1, p2, r1, r2=None, seg=10, cap=True):
    if r2 is None:
        r2 = r1
    a, b, u, v = _frame(p1, p2)
    base = len(verts)
    for pt, rad in ((a, r1), (b, r2)):
        for i in range(seg):
            ang = 2.0 * math.pi * i / seg
            off = u * (math.cos(ang) * rad) + v * (math.sin(ang) * rad)
            verts.append((pt.x + off.x, pt.y + off.y, pt.z + off.z))
    for i in range(seg):
        j = (i + 1) % seg
        faces.append((base + i, base + j, base + seg + j, base + seg + i))
    if cap:
        faces.append(tuple(range(base + seg - 1, base - 1, -1)))
        faces.append(tuple(range(base + seg, base + 2 * seg)))


def sweep_into(verts, faces, pts, radii, seg=12, cap=True):
    """Sweep a smooth connected continuous tube along polyline points with parallel transport."""
    if len(pts) < 2:
        return
    if isinstance(radii, (int, float)):
        rads = [float(radii)] * len(pts)
    else:
        rads = list(radii)
    vecs = [Vector(p) for p in pts]
    base = len(verts)
    t0 = (vecs[1] - vecs[0]).normalized()
    up = Vector((0, 0, 1)) if abs(t0.z) < 0.88 else Vector((1, 0, 0))
    u = t0.cross(up).normalized()
    v = t0.cross(u).normalized()
    prev_t = t0

    for idx, p in enumerate(vecs):
        if idx == 0:
            t = t0
        elif idx == len(vecs) - 1:
            t = (vecs[-1] - vecs[-2]).normalized()
        else:
            t1 = (vecs[idx] - vecs[idx - 1]).normalized()
            t2 = (vecs[idx + 1] - vecs[idx]).normalized()
            s = t1 + t2
            t = s.normalized() if s.length > 1e-5 else t2
        # Parallel transport frame so twist never flips
        q = prev_t.rotation_difference(t)
        u = (q @ u).normalized()
        v = t.cross(u).normalized()
        prev_t = t
        rad = rads[idx]
        for s_i in range(seg):
            ang = 2.0 * math.pi * s_i / seg
            off = u * (math.cos(ang) * rad) + v * (math.sin(ang) * rad)
            verts.append((p.x + off.x, p.y + off.y, p.z + off.z))

    n = len(vecs)
    for k in range(n - 1):
        rA = base + k * seg
        rB = base + (k + 1) * seg
        for s_i in range(seg):
            ns = (s_i + 1) % seg
            faces.append((rA + s_i, rA + ns, rB + ns, rB + s_i))
    if cap:
        faces.append(tuple(range(base + seg - 1, base - 1, -1)))
        last = base + (n - 1) * seg
        faces.append(tuple(range(last, last + seg)))


def bezier_pts(p0, p1, p2, p3, n=12):
    a, b, c, d = Vector(p0), Vector(p1), Vector(p2), Vector(p3)
    out = []
    for i in range(n + 1):
        t = i / n
        mt = 1.0 - t
        pt = a * (mt ** 3) + b * (3 * mt * mt * t) + c * (3 * mt * t * t) + d * (t ** 3)
        out.append((pt.x, pt.y, pt.z))
    return out


def box_into(verts, faces, cx, cy, cz, sx, sy, sz, rx=0.0):
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    local = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz),  (hx, -hy, hz),  (hx, hy, hz),  (-hx, hy, hz),
    ]
    c, s = math.cos(rx), math.sin(rx)
    base = len(verts)
    for lx, ly, lz in local:
        verts.append((cx + lx, cy + ly * c - lz * s, cz + ly * s + lz * c))
    for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        faces.append(tuple(base + i for i in f))


def torus_x_into(verts, faces, cx, cy, cz, ring_r, tube_r, seg_t=36, seg_p=12, half_wall=0.0):
    """Torus revolving around +X axis centered at (cx, cy, cz); optional flat side-wall facet."""
    base = len(verts)
    for i in range(seg_t):
        th = 2.0 * math.pi * i / seg_t
        ct, st = math.cos(th), math.sin(th)
        for j in range(seg_p):
            ph = 2.0 * math.pi * j / seg_p
            cp, sp = math.cos(ph), math.sin(ph)
            rr = ring_r + cp * tube_r
            xx = cx + sp * tube_r * (1.0 - half_wall * max(0.0, cp))
            verts.append((xx, cy + ct * rr, cz + st * rr))
    for i in range(seg_t):
        ni = (i + 1) % seg_t
        for j in range(seg_p):
            nj = (j + 1) % seg_p
            a = base + i * seg_p + j
            b = base + ni * seg_p + j
            c = base + ni * seg_p + nj
            d = base + i * seg_p + nj
            faces.append((a, b, c, d))


def disc_x_into(verts, faces, x0, x1, cy, cz, radius, seg=18):
    base = len(verts)
    verts.append((x0, cy, cz))
    verts.append((x1, cy, cz))
    for i in range(seg):
        a = 2.0 * math.pi * i / seg
        verts.append((x0, cy + math.cos(a) * radius, cz + math.sin(a) * radius))
    for i in range(seg):
        a = 2.0 * math.pi * i / seg
        verts.append((x1, cy + math.cos(a) * radius, cz + math.sin(a) * radius))
    for i in range(seg):
        ni = (i + 1) % seg
        faces.append((base, base + 2 + ni, base + 2 + i))
        faces.append((base + 1, base + 2 + seg + i, base + 2 + seg + ni))
        faces.append((base + 2 + i, base + 2 + ni, base + 2 + seg + ni, base + 2 + seg + i))


def solid_fender_into(verts, faces, hub, radius, half_w, a_start_deg, a_end_deg, seg=20, thick=0.0045):
    """Double-sided solidified curved fender shell (visible from inside & out!) with stay flanges."""
    base = len(verts)
    # 4-point cross section U-arch around wheel circumference: outer edge, top-left, top-right, inner edge
    prof_angles = (-55.0, -25.0, 25.0, 55.0)
    rings_out = []
    rings_in = []
    for i in range(seg + 1):
        a = math.radians(a_start_deg + (a_end_deg - a_start_deg) * (i / seg))
        ca, sa = math.cos(a), math.sin(a)
        row_o, row_i = [], []
        for pa in prof_angles:
            s_off = math.sin(math.radians(pa)) * half_w
            lip_drop = (1.0 - math.cos(math.radians(pa))) * (half_w * 0.42)
            ro = radius - lip_drop
            ri = ro - thick
            idx_o = len(verts)
            verts.append((hub[0] + s_off, hub[1] + sa * ro, hub[2] + ca * ro))
            idx_i = len(verts)
            verts.append((hub[0] + s_off, hub[1] + sa * ri, hub[2] + ca * ri))
            row_o.append(idx_o)
            row_i.append(idx_i)
        rings_out.append(row_o)
        rings_in.append(row_i)

    np = len(prof_angles)
    for i in range(seg):
        for j in range(np - 1):
            # Outer convex surface
            faces.append((rings_out[i][j], rings_out[i][j + 1], rings_out[i + 1][j + 1], rings_out[i + 1][j]))
            # Inner concave surface (opposite winding so normals face inward toward tire)
            faces.append((rings_in[i][j], rings_in[i + 1][j], rings_in[i + 1][j + 1], rings_in[i][j + 1]))
        # Left & right rolled edges
        faces.append((rings_out[i][0], rings_out[i + 1][0], rings_in[i + 1][0], rings_in[i][0]))
        faces.append((rings_out[i][-1], rings_in[i][-1], rings_in[i + 1][-1], rings_out[i + 1][-1]))
    # Fore & aft thickness caps
    for j in range(np - 1):
        faces.append((rings_out[0][j], rings_in[0][j], rings_in[0][j + 1], rings_out[0][j + 1]))
        faces.append((rings_out[-1][j], rings_out[-1][j + 1], rings_in[-1][j + 1], rings_in[-1][j]))


def build_sculpted_saddle(verts, faces, center, width=0.145, length=0.25, arch=0.022):
    """Sculpted anatomical bicycle saddle (tapered nose, contoured pear wings, thickness skirt)."""
    cx, cy, cz = center
    # Longitudinal stations from rear tail (u=0) -> rear wings (u=0.28) -> waist (u=0.55) -> nose (u=1.0)
    stations = [
        (0.00, 0.35, -0.005, 0.018),
        (0.18, 0.96, 0.002, 0.022),
        (0.34, 1.00, 0.000, 0.020),
        (0.55, 0.56, -0.006, 0.016),
        (0.80, 0.34, -0.003, 0.014),
        (1.00, 0.22, 0.004, 0.012),
    ]
    top_rings, bot_rings = [], []
    nx = 7  # cross-profile points across X
    for u, wf, dz, th in stations:
        y = cy - length * 0.5 + u * length
        hw = width * 0.5 * wf
        row_t, row_b = [], []
        for k in range(nx):
            t = (k / (nx - 1)) * 2.0 - 1.0  # -1..+1
            x = cx + t * hw
            crown = arch * (1.0 - t * t) * 0.55
            zt = cz + dz + crown
            zb = zt - th * (1.0 - 0.5 * t * t)
            row_t.append(len(verts))
            verts.append((x, y, zt))
            row_b.append(len(verts))
            verts.append((x, y, zb))
        top_rings.append(row_t)
        bot_rings.append(row_b)

    ns = len(stations)
    for i in range(ns - 1):
        for k in range(nx - 1):
            faces.append((top_rings[i][k], top_rings[i][k + 1], top_rings[i + 1][k + 1], top_rings[i + 1][k]))
            faces.append((bot_rings[i][k], bot_rings[i + 1][k], bot_rings[i + 1][k + 1], bot_rings[i][k + 1]))
        # Side skirt walls
        faces.append((top_rings[i][0], top_rings[i + 1][0], bot_rings[i + 1][0], bot_rings[i][0]))
        faces.append((top_rings[i][-1], bot_rings[i][-1], bot_rings[i + 1][-1], top_rings[i + 1][-1]))
    for k in range(nx - 1):
        faces.append((top_rings[0][k], bot_rings[0][k], bot_rings[0][k + 1], top_rings[0][k + 1]))
        faces.append((top_rings[-1][k], top_rings[-1][k + 1], bot_rings[-1][k + 1], bot_rings[-1][k]))


def build_wheel(name_suffix, hub, tire_r, rim_r, spokes, tire_mat, rim_mat, spoke_mat, rotor_mat=None, parent=None, sidewall_mat=None):
    # Main tire torus
    tv, tf = [], []
    torus_x_into(tv, tf, hub[0], hub[1], hub[2], 0.34 - tire_r, tire_r, seg_t=36, seg_p=12)
    mesh_obj(f"Tire{name_suffix}", tv, tf, tire_mat, parent=parent)

    # Cream whitewall inner band if requested (for beach cruiser)
    if sidewall_mat is not None:
        wv, wf = [], []
        torus_x_into(wv, wf, hub[0], hub[1], hub[2], rim_r + 0.013, 0.015, seg_t=32, seg_p=8)
        mesh_obj(f"Whitewall{name_suffix}", wv, wf, sidewall_mat, parent=parent)

    # Alloy / carbon rim + brake rotor + spoked hub
    rv, rf = [], []
    torus_x_into(rv, rf, hub[0], hub[1], hub[2], rim_r, 0.014 if rotor_mat is None else 0.019, seg_t=34, seg_p=10)
    disc_x_into(rv, rf, hub[0] - 0.036, hub[0] + 0.036, hub[1], hub[2], 0.020, seg=14)
    for sx in (-0.026, 0.026):
        disc_x_into(rv, rf, hub[0] + sx - 0.002, hub[0] + sx + 0.002, hub[1], hub[2], 0.030, seg=14)
    mesh_obj(f"Rim{name_suffix}", rv, rf, rim_mat, parent=parent)

    # Stainless spoke matrix (crossed pairs!)
    sv, sf = [], []
    for k in range(spokes):
        a0 = 2.0 * math.pi * k / spokes
        sx = 0.025 if (k % 2 == 0) else -0.025
        a_rim = a0 + (0.20 if k % 2 == 0 else -0.20)
        p_hub = (hub[0] + sx, hub[1] + math.cos(a0) * 0.026, hub[2] + math.sin(a0) * 0.026)
        p_rim = (hub[0] + sx * 0.15, hub[1] + math.cos(a_rim) * rim_r, hub[2] + math.sin(a_rim) * rim_r)
        tube_into(sv, sf, p_hub, p_rim, 0.0018, seg=4, cap=False)
    mesh_obj(f"Spokes{name_suffix}", sv, sf, spoke_mat, parent=parent, smooth=False)

    # Left-side 160mm perforated stainless disc rotor (for road & modern specs)
    if rotor_mat is not None:
        dv, df = [], []
        disc_x_into(dv, df, hub[0] - 0.039, hub[0] - 0.035, hub[1], hub[2], 0.082, seg=20)
        mesh_obj(f"DiscRotor{name_suffix}", dv, df, rotor_mat, parent=parent, smooth=False)


def build_bike(cfg):
    bpy.ops.wm.read_factory_settings(use_empty=True)

    M_PAINT = mat("paint", cfg["paint"], rough=0.22, metal=0.58, coat=0.7)
    M_DARK = mat("plastic", (0.10, 0.11, 0.13), rough=0.52, metal=0.2)
    M_RUBBER = mat("tire", (0.04, 0.042, 0.046), rough=0.86, metal=0.02)
    M_LEATHER = mat("trim", cfg["leather"], rough=0.62, metal=0.05)
    M_CHROME = mat("chrome", (0.88, 0.90, 0.94), rough=0.14, metal=0.96)
    M_ALLOY = mat("rim", cfg["alloy"], rough=0.24, metal=0.88)
    M_LAMP = mat("clearlens", (0.96, 0.96, 0.90), rough=0.08, metal=0.1)
    M_WHITEWALL = mat("Whitewall", (0.90, 0.88, 0.80), rough=0.72, metal=0.0)
    M_BASKET = mat("Wicker", (0.64, 0.45, 0.25), rough=0.82, metal=0.02)
    M_BOTTLE = mat("Bottle", (0.14, 0.62, 0.72), rough=0.30, metal=0.05)

    FH = (0.0, 0.52, 0.34)
    RH = (0.0, -0.52, 0.34)
    bb = cfg["bb"]
    ht = cfg["ht"]
    head_rad = math.radians(cfg["head_deg"])
    hy_axis = math.cos(head_rad)
    hz_axis = -math.sin(head_rad)  # matches Steer tilt back (-Y top)
    ht_len = cfg["ht_len"]
    ht_bot = (ht[0], ht[1] + hz_axis * (-ht_len), ht[2] + hy_axis * (-ht_len))
    # Wait: verify head axis direction carefully!
    # In vehicle.ts: BIKE_HEAD_AXIS = (0, cos(a), sin(a)) in glTF -> (0, -sin(a), cos(a)) in Blender:
    # top of head tube is rotated UP (+Z) and slightly AFT (-Y), bottom of head tube goes DOWN (-Z) and FORWARD (+Y)!
    ht_top = ht
    ht_bot = (0.0, ht[1] + math.sin(head_rad) * ht_len, ht[2] - math.cos(head_rad) * ht_len)
    seat_post_top = cfg["seat_post_top"]
    st_top = (0.0, seat_post_top[1] + (bb[1] - seat_post_top[1]) * 0.16, seat_post_top[2] - 0.08)

    # Articulated hierarchy pivots
    steer = empty_obj("Steer", ht_top)
    wheel_f = empty_obj("WheelFront", FH, parent=steer)
    wheel_r = empty_obj("WheelRear", RH)
    crank = empty_obj("Crank", bb)

    # ── 1. Smooth Continuous Frame Tubes ─────────────────────────────────────
    fv, ff = [], []
    tube_into(fv, ff, ht_bot, (ht_top[0], ht_top[1], ht_top[2]), 0.019, seg=14)
    tube_into(fv, ff, bb, st_top, 0.017, seg=14)

    if cfg["kind"] == "cruiser":
        # Sweeping authentic twin-tube cantilevered cruiser top & arch stays
        top_arc = bezier_pts(
            (0.0, ht_top[1] - 0.02, ht_top[2] - 0.03),
            (0.0, 0.18, 0.90),
            (0.0, -0.04, 0.84),
            st_top,
            n=14,
        )
        sweep_into(fv, ff, top_arc, 0.015, seg=12)
        down_arc = bezier_pts(ht_bot, (0.0, 0.25, 0.56), (0.0, 0.12, 0.38), bb, n=14)
        sweep_into(fv, ff, down_arc, 0.017, seg=12)
        # Signature cantilever twin arch bars from mid-headtube straight past seat-tube to rear dropouts!
        for sx in (-0.015, 0.015):
            cant = bezier_pts(
                (sx * 0.5, ht_bot[1] - 0.02, ht_bot[2] + 0.04),
                (sx, 0.14, 0.72),
                (sx * 1.4, -0.22, 0.56),
                (sx * 3.8, RH[1], RH[2]),
                n=16,
            )
            sweep_into(fv, ff, cant, 0.0085, seg=8)
        # Chainstays & seatstays
        for sx in (-0.056, 0.056):
            tube_into(fv, ff, (sx * 0.35, bb[1], bb[2]), (sx, RH[1], RH[2]), 0.010, seg=8)
            tube_into(fv, ff, (sx * 0.35, st_top[1], st_top[2] - 0.03), (sx, RH[1], RH[2]), 0.009, seg=8)

    elif cfg["kind"] == "beach":
        # Smooth graceful swan step-through beach frame!
        top_swan = bezier_pts(
            (0.0, ht_top[1] - 0.01, ht_top[2] - 0.04),
            (0.0, 0.16, 0.84),
            (0.0, 0.04, 0.56),
            (0.0, bb[1] - 0.03, bb[2] + 0.16),
            n=16,
        )
        sweep_into(fv, ff, top_swan, 0.015, seg=12)
        low_swan = bezier_pts(ht_bot, (0.0, 0.22, 0.62), (0.0, 0.14, 0.36), bb, n=16)
        sweep_into(fv, ff, low_swan, 0.018, seg=12)
        # Curved twin rear stays
        for sx in (-0.058, 0.058):
            cs = bezier_pts((sx * 0.3, bb[1], bb[2]), (sx * 0.85, -0.22, 0.31), (sx, -0.38, 0.32), (sx, RH[1], RH[2]), n=8)
            sweep_into(fv, ff, cs, 0.010, seg=8)
            ss = bezier_pts((sx * 0.35, st_top[1] - 0.02, st_top[2] - 0.04), (sx * 0.75, -0.35, 0.65), (sx, -0.46, 0.46), (sx, RH[1], RH[2]), n=10)
            sweep_into(fv, ff, ss, 0.0095, seg=8)

    else:  # road diamond frame with dropped aero seatstays
        tube_into(fv, ff, (0.0, ht_top[1] - 0.01, ht_top[2] - 0.025), st_top, 0.0155, 0.0145, seg=12)
        tube_into(fv, ff, (0.0, ht_bot[1], ht_bot[2] + 0.02), bb, 0.0195, 0.0185, seg=12)
        for sx in (-0.056, 0.056):
            tube_into(fv, ff, (sx * 0.35, bb[1], bb[2]), (sx, RH[1], RH[2]), 0.011, 0.0085, seg=8)
            tube_into(fv, ff, (sx * 0.30, st_top[1] - 0.01, st_top[2] - 0.09), (sx, RH[1], RH[2]), 0.008, 0.007, seg=8)

    # Seatstays/dropout gusset plates + BB shell
    tube_into(fv, ff, (-0.036, bb[1], bb[2]), (0.036, bb[1], bb[2]), 0.022, seg=12)
    mesh_obj("Frame", fv, ff, M_PAINT)

    # Seatpost + sculpted anatomical saddle
    spv, spf = [], []
    tube_into(spv, spf, st_top, seat_post_top, 0.0135, seg=10)
    mesh_obj("Seatpost", spv, spf, M_ALLOY)

    sv, sf = [], []
    build_sculpted_saddle(
        sv,
        sf,
        (0.0, seat_post_top[1] + 0.01, seat_post_top[2] + 0.018),
        width=0.19 if cfg["kind"] != "road" else 0.132,
        length=0.27 if cfg["kind"] != "road" else 0.265,
        arch=0.026 if cfg["kind"] != "road" else 0.014,
    )
    mesh_obj("Saddle", sv, sf, M_LEATHER if cfg["kind"] != "road" else M_DARK)

    # Road bike water bottle + bottle cage on downtube; Cruiser chrome cargo rack & chain guard!
    if cfg["kind"] == "road":
        bv, bf = [], []
        tube_into(bv, bf, (0.0, 0.19, 0.48), (0.0, 0.28, 0.62), 0.036, 0.036, seg=14)
        tube_into(bv, bf, (0.0, 0.28, 0.62), (0.0, 0.31, 0.67), 0.020, 0.022, seg=12)
        mesh_obj("WaterBottle", bv, bf, M_BOTTLE)
    elif cfg["kind"] == "cruiser":
        rcv, rcf = [], []
        # Rear tubular luggage rack
        for sx in (-0.068, 0.068):
            tube_into(rcv, rcf, (sx, -0.78, 0.73), (sx, -0.34, 0.73), 0.0055, seg=6)
            tube_into(rcv, rcf, (sx * 0.85, RH[1] - 0.02, RH[2] + 0.01), (sx, -0.74, 0.73), 0.005, seg=6)
            tube_into(rcv, rcf, (sx * 0.4, -0.28, 0.76), (sx, -0.35, 0.73), 0.005, seg=6)
        for ry in (-0.75, -0.61, -0.48, -0.36):
            tube_into(rcv, rcf, (-0.068, ry, 0.73), (0.068, ry, 0.73), 0.0045, seg=6)
        # Retro curved chain guard
        cg = bezier_pts((0.042, bb[1] + 0.06, bb[2] + 0.07), (0.044, -0.08, 0.43), (0.046, -0.32, 0.40), (0.046, RH[1], RH[2] + 0.04), n=10)
        sweep_into(rcv, rcf, cg, 0.016, seg=6)
        mesh_obj("RearRack", rcv, rcf, M_CHROME)
    else:  # beach chain guard
        cgv, cgf = [], []
        cg = bezier_pts((0.042, bb[1] + 0.05, bb[2] + 0.07), (0.044, -0.10, 0.42), (0.046, -0.34, 0.40), (0.046, RH[1], RH[2] + 0.04), n=10)
        sweep_into(cgv, cgf, cg, 0.016, seg=6)
        mesh_obj("ChainGuard", cgv, cgf, M_PAINT)

    # ── 2. Kickstand (cruiser & beach) ───────────────────────────────────────
    if cfg["kind"] in ("cruiser", "beach"):
        stand = empty_obj("Kickstand", (-0.05, -0.30, 0.30))
        kv, kf = [], []
        tube_into(kv, kf, (-0.05, -0.30, 0.30), (-0.21, -0.38, 0.018), 0.008, 0.006, seg=8)
        box_into(kv, kf, -0.215, -0.38, 0.012, 0.038, 0.032, 0.012)
        mesh_obj("KickstandLeg", kv, kf, M_DARK, parent=stand)

    # ── 3. Steered Assembly: Crowned Fork, Smooth Curved Bars, Basket/Lamp ───
    fkv, fkf = [], []
    crown = (0.0, ht_bot[1] + 0.012, ht_bot[2] - 0.04)
    tube_into(fkv, fkf, (-0.054, crown[1], crown[2]), (0.054, crown[1], crown[2]), 0.017, seg=10)
    for sx in (-0.052, 0.052):
        # Curved raked fork blades from sculpted crown -> FH hub
        fk_pts = bezier_pts((sx * 0.9, crown[1], crown[2]), (sx, crown[1] + 0.03, 0.60), (sx, FH[1] - 0.02, 0.46), (sx, FH[1], FH[2]), n=8)
        sweep_into(fkv, fkf, fk_pts, [0.013, 0.012, 0.011, 0.010, 0.010, 0.0095, 0.009, 0.0085, 0.008], seg=8)
    # Quill stem rising to handlebar clamp
    stem_top = (0.0, cfg["stem_top_y"], cfg["stem_top_z"])
    tube_into(fkv, fkf, ht_top, (0.0, ht_top[1] - 0.015, stem_top[2]), 0.0125, seg=10)
    tube_into(fkv, fkf, (0.0, ht_top[1] - 0.015, stem_top[2]), stem_top, 0.0135, seg=10)
    mesh_obj("Fork", fkv, fkf, M_PAINT if cfg["kind"] == "road" else M_CHROME, parent=steer)

    hbv, hbf = [], []
    grv, grf = [], []
    g = cfg["grip"]
    if cfg["kind"] in ("cruiser", "beach"):
        rise = 0.06 if cfg["kind"] == "cruiser" else 0.11
        for sx in (-1, 1):
            bar_pts = bezier_pts(
                stem_top,
                (sx * 0.08, stem_top[1] + 0.02, stem_top[2] + rise * 0.7),
                (sx * (g[0] * 0.75), g[1] + 0.06, g[2] + 0.01),
                (sx * g[0], g[1], g[2]),
                n=12,
            )
            sweep_into(hbv, hbf, bar_pts, 0.0115, seg=10)
            # Ergonomic stitched barrel grip
            p_in = Vector(bar_pts[-3])
            p_out = Vector(bar_pts[-1])
            d_g = (p_out - p_in).normalized()
            tube_into(grv, grf, p_out - d_g * 0.115, p_out + d_g * 0.015, 0.0165, 0.0155, seg=12)
            tube_into(hbv, hbf, p_out - d_g * 0.125, p_out - d_g * 0.115, 0.020, seg=10)  # chrome grip collar
    else:
        # Road compact aero drop bars passing cleanly through lower drop grip (g) + STI hoods!
        for sx in (-1, 1):
            drop_pts = bezier_pts(
                stem_top,
                (sx * g[0] * 0.85, stem_top[1] + 0.01, stem_top[2]),
                (sx * g[0], stem_top[1] + 0.10, stem_top[2] - 0.01),
                (sx * g[0], g[1] + 0.075, stem_top[2] - 0.04),
                n=10,
            )
            hook_pts = bezier_pts(
                (sx * g[0], g[1] + 0.075, stem_top[2] - 0.04),
                (sx * g[0], g[1] + 0.095, g[2] + 0.02),
                (sx * g[0], g[1] + 0.055, g[2] - 0.01),
                (sx * g[0], g[1] - 0.045, g[2] - 0.005),
                n=10,
            )
            sweep_into(hbv, hbf, drop_pts + hook_pts[1:], 0.0115, seg=10)
            # Bar-tape wrap sleeve on hooks passing right through grip anchor g
            tape_pts = bezier_pts(
                (sx * g[0], g[1] + 0.08, g[2] + 0.055),
                (sx * g[0], g[1] + 0.088, g[2] + 0.01),
                (sx * g[0], g[1] + 0.03, g[2] - 0.006),
                (sx * g[0], g[1] - 0.04, g[2] - 0.003),
                n=8,
            )
            sweep_into(grv, grf, tape_pts, 0.0145, seg=10)
            # Organic tapered Shimano-style STI brake hoods & alloy brake blade levers
            hood = bezier_pts(
                (sx * g[0], g[1] + 0.07, stem_top[2] - 0.02),
                (sx * g[0], g[1] + 0.10, stem_top[2] + 0.015),
                (sx * g[0], g[1] + 0.125, stem_top[2] + 0.042),
                (sx * g[0], g[1] + 0.120, stem_top[2] + 0.068),
                n=6,
            )
            sweep_into(grv, grf, hood, [0.015, 0.016, 0.017, 0.018, 0.016, 0.014, 0.012], seg=10)
            lever = bezier_pts(
                (sx * g[0], g[1] + 0.11, stem_top[2] + 0.005),
                (sx * g[0], g[1] + 0.115, g[2] + 0.04),
                (sx * g[0], g[1] + 0.095, g[2] - 0.005),
                (sx * g[0], g[1] + 0.075, g[2] - 0.025),
                n=6,
            )
            sweep_into(hbv, hbf, lever, [0.0055, 0.005, 0.0045, 0.0045, 0.004, 0.0035, 0.003], seg=6)

    mesh_obj("Handlebar", hbv, hbf, M_CHROME if cfg["kind"] != "road" else M_DARK, parent=steer)
    mesh_obj("Grips", grv, grf, M_LEATHER if cfg["kind"] != "road" else M_DARK, parent=steer)

    # Cruiser bullet headlamp vs Beach woven wicker front basket
    if cfg["kind"] == "cruiser":
        lv, lf = [], []
        tube_into(lv, lf, (0.0, crown[1] + 0.04, crown[2] + 0.11), (0.0, crown[1] + 0.12, crown[2] + 0.12), 0.012, 0.032, seg=12)
        tube_into(lv, lf, (0.0, crown[1] + 0.12, crown[2] + 0.12), (0.0, crown[1] + 0.145, crown[2] + 0.12), 0.032, 0.028, seg=12)
        mesh_obj("Headlamp", lv, lf, M_CHROME, parent=steer)
        glv, glf = [], []
        tube_into(glv, glf, (0.0, crown[1] + 0.144, crown[2] + 0.12), (0.0, crown[1] + 0.152, crown[2] + 0.12), 0.027, 0.018, seg=12)
        mesh_obj("HeadlampLens", glv, glf, M_LAMP, parent=steer)
    elif cfg["kind"] == "beach":
        bkv, bkf = [], []
        by0, by1 = stem_top[1] + 0.14, stem_top[1] + 0.36
        bz0, bz1 = stem_top[2] - 0.22, stem_top[2] - 0.02
        # Flared woven wicker basket rim, corner ribs, horizontal weave rings & floor
        for sx in (-0.155, 0.155):
            tube_into(bkv, bkf, (sx * 0.85, by0 + 0.02, bz0), (sx, by0, bz1), 0.008, seg=8)
            tube_into(bkv, bkf, (sx * 0.85, by1 - 0.02, bz0), (sx, by1, bz1), 0.008, seg=8)
        for rz in (bz0, bz0 + 0.05, bz0 + 0.10, bz0 + 0.15, bz1):
            t = (rz - bz0) / (bz1 - bz0)
            wx = 0.132 + 0.024 * t
            ya = by0 + (1.0 - t) * 0.018
            yb = by1 - (1.0 - t) * 0.018
            tube_into(bkv, bkf, (-wx, ya, rz), (wx, ya, rz), 0.006, seg=6)
            tube_into(bkv, bkf, (wx, ya, rz), (wx, yb, rz), 0.006, seg=6)
            tube_into(bkv, bkf, (wx, yb, rz), (-wx, yb, rz), 0.006, seg=6)
            tube_into(bkv, bkf, (-wx, yb, rz), (-wx, ya, rz), 0.006, seg=6)
        box_into(bkv, bkf, 0.0, (by0 + by1) * 0.5, bz0 + 0.005, 0.25, 0.17, 0.012)
        mesh_obj("FrontBasket", bkv, bkf, M_BASKET, parent=steer)

    # Front & Rear Wheels
    build_wheel(
        "Front",
        FH,
        cfg["tire_r"],
        cfg["rim_r"],
        28 if cfg["kind"] != "road" else 20,
        M_RUBBER,
        M_ALLOY,
        M_CHROME,
        rotor_mat=M_CHROME if cfg["kind"] == "road" else None,
        parent=wheel_f,
        sidewall_mat=M_WHITEWALL if cfg["kind"] == "beach" else None,
    )
    build_wheel(
        "Rear",
        RH,
        cfg["tire_r"],
        cfg["rim_r"],
        28 if cfg["kind"] != "road" else 24,
        M_RUBBER,
        M_ALLOY,
        M_CHROME,
        rotor_mat=M_CHROME if cfg["kind"] == "road" else None,
        parent=wheel_r,
        sidewall_mat=M_WHITEWALL if cfg["kind"] == "beach" else None,
    )

    # ── 4. Crankset, Chainring Spider, Pedals & Chain ────────────────────────
    ckv, ckf = [], []
    # Chainring disc + 5-arm forged crank spider
    disc_x_into(ckv, ckf, 0.042, 0.048, bb[1], bb[2], 0.095, seg=24)
    for si in range(5):
        sa = 2.0 * math.pi * si / 5
        tube_into(ckv, ckf, (0.045, bb[1], bb[2]), (0.048, bb[1] + math.cos(sa) * 0.088, bb[2] + math.sin(sa) * 0.088), 0.009, 0.006, seg=6)
    # Right arm FORWARD (+Y) & Left arm AFT (-Y) at rest crankAngle = 0!
    tube_into(ckv, ckf, (0.060, bb[1], bb[2]), (0.068, bb[1] + 0.17, bb[2]), 0.014, 0.010, seg=8)
    tube_into(ckv, ckf, (-0.060, bb[1], bb[2]), (-0.068, bb[1] - 0.17, bb[2]), 0.014, 0.010, seg=8)
    mesh_obj("Crankset", ckv, ckf, M_ALLOY, parent=crank)

    pv, pf = [], []
    box_into(pv, pf, 0.155, bb[1] + 0.17, bb[2], 0.098, 0.076, 0.022)
    box_into(pv, pf, -0.155, bb[1] - 0.17, bb[2], 0.098, 0.076, 0.022)
    tube_into(pv, pf, (0.068, bb[1] + 0.17, bb[2]), (0.160, bb[1] + 0.17, bb[2]), 0.006, seg=6)
    tube_into(pv, pf, (-0.068, bb[1] - 0.17, bb[2]), (-0.160, bb[1] - 0.17, bb[2]), 0.006, seg=6)
    mesh_obj("Pedals", pv, pf, M_DARK, parent=crank)

    # Rear cassette + roller chain
    cgv, cgf = [], []
    disc_x_into(cgv, cgf, 0.040, 0.052, RH[1], RH[2], 0.048, seg=18)
    mesh_obj("RearCog", cgv, cgf, M_ALLOY, parent=wheel_r)
    chv, chf = [], []
    tube_into(chv, chf, (0.045, bb[1], bb[2] + 0.090), (0.045, RH[1], RH[2] + 0.044), 0.0045, seg=6)
    tube_into(chv, chf, (0.045, bb[1], bb[2] - 0.090), (0.045, RH[1], RH[2] - 0.044), 0.0045, seg=6)
    mesh_obj("Chain", chv, chf, M_DARK)

    # ── 5. Double-Sided Solidified Fenders + Stay Wires (Cruiser & Beach) ────
    if cfg["kind"] in ("cruiser", "beach"):
        hw = cfg["tire_r"] + 0.004
        # Front fender (parent=steer)
        ffv, fff = [], []
        solid_fender_into(ffv, fff, FH, 0.362, hw, -72.0, 58.0, seg=20, thick=0.0045)
        mesh_obj("FenderFront", ffv, fff, M_PAINT, parent=steer)
        # Fender stays front
        fsv, fsf = [], []
        for sx in (-hw * 0.95, hw * 0.95):
            tube_into(fsv, fsf, (sx, FH[1], FH[2]), (sx, FH[1] - 0.25, FH[2] + 0.26), 0.003, seg=6)
        mesh_obj("FenderStayFront", fsv, fsf, M_CHROME, parent=steer)

        # Rear fender + stays
        rfv, rff = [], []
        solid_fender_into(rfv, rff, RH, 0.362, hw, -118.0, 42.0, seg=22, thick=0.0045)
        mesh_obj("FenderRear", rfv, rff, M_PAINT)
        rsv, rsf = [], []
        for sx in (-hw * 0.95, hw * 0.95):
            tube_into(rsv, rsf, (sx, RH[1], RH[2]), (sx, RH[1] - 0.31, RH[2] + 0.18), 0.003, seg=6)
        mesh_obj("FenderStayRear", rsv, rsf, M_CHROME)

    out_path = os.path.join(MODELS_DIR, cfg["file"])
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[bicycles] Exported {out_path} ({os.path.getsize(out_path) / 1024:.1f} KB)")


SPECS = [
    {
        "file": "bike_cruiser.glb",
        "kind": "cruiser",
        "paint": (0.76, 0.14, 0.16),
        "alloy": (0.78, 0.81, 0.85),
        "leather": (0.34, 0.19, 0.10),
        "bb": (0.0, 0.06, 0.30),
        "ht": (0.0, 0.40, 0.94),
        "ht_len": 0.16,
        "head_deg": 20.0,
        "seat_post_top": (0.0, -0.23, 0.96),
        "stem_top_y": 0.34,
        "stem_top_z": 1.00,
        "grip": (0.27, 0.20, 1.02),
        "tire_r": 0.029,
        "rim_r": 0.285,
    },
    {
        "file": "bike_road.glb",
        "kind": "road",
        "paint": (0.14, 0.24, 0.56),
        "alloy": (0.22, 0.24, 0.28),
        "leather": (0.08, 0.08, 0.10),
        "bb": (0.0, 0.07, 0.29),
        "ht": (0.0, 0.42, 0.90),
        "ht_len": 0.15,
        "head_deg": 16.0,
        "seat_post_top": (0.0, -0.18, 0.955),
        "stem_top_y": 0.46,
        "stem_top_z": 0.985,
        "grip": (0.19, 0.40, 0.94),
        "tire_r": 0.017,
        "rim_r": 0.305,
    },
    {
        "file": "bike_beach.glb",
        "kind": "beach",
        "paint": (0.16, 0.66, 0.64),
        "alloy": (0.80, 0.83, 0.87),
        "leather": (0.58, 0.38, 0.20),
        "bb": (0.0, 0.02, 0.30),
        "ht": (0.0, 0.36, 1.00),
        "ht_len": 0.16,
        "head_deg": 24.0,
        "seat_post_top": (0.0, -0.26, 0.915),
        "stem_top_y": 0.31,
        "stem_top_z": 1.04,
        "grip": (0.29, 0.22, 1.08),
        "tire_r": 0.036,
        "rim_r": 0.274,
    },
]

if __name__ == "__main__":
    for spec in SPECS:
        build_bike(spec)
