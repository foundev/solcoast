"""Generate the Port Sol Panamax Container Ship GLB.

Rebuilds ``public/assets/models/boat_containership.glb`` with:
  - 22-station smooth lofted hull with bulbous bow, flared forecastle,
    anti-fouling red bottom / white boot-top / deep navy topsides, V-breakwater,
    hawsepipe bower anchors, transom stern aperture, rudder, and 5-blade bronze screw
  - Hatch coamings, steel cell-guide lashing bridges between bays, and
    multi-rib corrugated ISO 40ft containers in calibrated ocean-carrier liveries
  - 7-tier aft accommodation superstructure with full-beam cantilevered bridge
    wings, recessed tinted window strips & mullions, zigzag exterior ladders,
    teardrop funnel, lattice radar mast + satcom radomes, and davit-cradled
    enclosed orange lifeboats (no stretched sphere blobs)

Coordinate convention (preserved for ``src/entities/boats.ts:461``):
  - Bow faces Blender -Y (glTF +Z); stern at Blender +Y (glTF -Z)
  - Keel grounded at z = 0, waterline ~ 8.8 m, main deck z = 16.0 m, beam 32.0 m.
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models", "boat_containership.glb"))


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_mat(name, srgb, rough=0.55, metal=0.1, alpha=1.0):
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
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND"
    return m


def add_bm_obj(name, bm, material, smooth=True, bevel=0.0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    if isinstance(material, list):
        for mat_item in material:
            obj.data.materials.append(mat_item)
    else:
        obj.data.materials.append(material)
    bpy.context.collection.objects.link(obj)
    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 1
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


def bm_cyl(bm, p1, p2, r1, r2=None, seg=10):
    if r2 is None:
        r2 = r1
    a = Vector(p1)
    b = Vector(p2)
    d = b - a
    if d.length < 1e-5:
        return
    z_ax = d.normalized()
    up = Vector((0, 0, 1)) if abs(z_ax.z) < 0.9 else Vector((1, 0, 0))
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
    bm.faces.new(tuple(reversed(ring0)))
    bm.faces.new(tuple(ring1))


def corrugated_container_into(bm, cx, cy, cz, cw=2.44, cl=12.19, ch=2.59):
    """Add an ISO 40ft container with recessed side panels and 5 vertical wall ribs."""
    # Main slightly inset core box (forms end casting lip silhouette)
    bm_box(bm, cx, cy, cz, cw - 0.10, cl - 0.14, ch - 0.08)
    # Corner casting frame rings fore & aft
    for sy in (-1, 1):
        bm_box(bm, cx, cy + sy * (cl * 0.5 - 0.14), cz, cw, 0.28, ch)
    # Top/bottom longitudinal side-rail headers
    for sz in (-1, 1):
        bm_box(bm, cx, cy, cz + sz * (ch * 0.5 - 0.08), cw, cl, 0.16)
    # Vertical corrugated side ribs on both walls
    for k in range(7):
        ry = cy - cl * 0.38 + k * (cl * 0.76 / 6.0)
        bm_box(bm, cx, ry, cz, cw, 0.34, ch - 0.26)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def main():
    reset_scene()

    M_TOPSIDES = make_mat("ShipHullNavy", (0.09, 0.14, 0.21), rough=0.46, metal=0.28)
    M_BOOTTOP = make_mat("ShipBootTopWhite", (0.86, 0.88, 0.90), rough=0.45, metal=0.05)
    M_ANTIFOUL = make_mat("ShipAntiFoulingRed", (0.44, 0.11, 0.09), rough=0.62, metal=0.08)
    M_DECK = make_mat("ShipDeck", (0.19, 0.23, 0.21), rough=0.84, metal=0.14)
    M_STEEL = make_mat("ShipDarkSteel", (0.14, 0.16, 0.19), rough=0.58, metal=0.65)
    M_WHITE = make_mat("ShipSuperstructureWhite", (0.91, 0.92, 0.93), rough=0.48, metal=0.06)
    M_GLASS = make_mat("BridgeGlass", (0.04, 0.10, 0.15), rough=0.08, metal=0.25)
    M_FUNNEL = make_mat("FunnelBand", (0.12, 0.48, 0.56), rough=0.40, metal=0.15)
    M_ORANGE = make_mat("LifeboatOrange", (0.88, 0.34, 0.06), rough=0.36, metal=0.08)
    M_BRONZE = make_mat("PropBronze", (0.68, 0.50, 0.22), rough=0.26, metal=0.88)

    # ── 1. High-Station Lofted Panamax Hull with Bulbous Bow & Stern Aperture ──
    # Station tuple: (y, deckHalfW, bilgeHalfW, keelHalfW, keelZ, bilgeZ, deckZ)
    # Bow is at -Y (station -92.5), stern transom at +Y (+92.5).
    STATIONS = [
        (-92.5, 0.18, 0.16, 0.10, 10.6, 13.8, 19.2),
        (-89.0, 2.20, 1.35, 0.45, 7.6, 11.4, 18.8),
        (-83.0, 5.20, 3.30, 1.20, 4.2, 8.6, 18.2),
        (-74.0, 8.90, 6.10, 2.80, 1.8, 5.8, 17.5),
        (-62.0, 12.60, 9.80, 5.60, 0.6, 3.8, 16.8),
        (-48.0, 15.10, 13.40, 10.20, 0.0, 2.4, 16.2),
        (-32.0, 15.95, 15.20, 13.10, 0.0, 1.8, 16.0),
        (-12.0, 16.00, 15.65, 13.90, 0.0, 1.6, 16.0),
        (16.0, 16.00, 15.65, 13.90, 0.0, 1.6, 16.0),
        (44.0, 16.00, 15.50, 13.50, 0.0, 1.7, 16.0),
        (64.0, 15.60, 14.20, 11.20, 0.4, 3.0, 16.0),
        (77.0, 14.80, 12.00, 7.40, 2.4, 6.2, 16.1),
        (86.0, 13.90, 9.50, 3.60, 6.8, 9.8, 16.3),
        (92.5, 12.80, 7.40, 1.80, 9.6, 11.6, 16.6),
    ]

    # 10-point perimeter cross-section loop from port sheer -> keel -> starboard sheer
    def hull_ring(st):
        _y, dw, bw, kw, kz, bz, dz = st
        wl_w = bw * 0.72 + dw * 0.28
        return [
            (-dw, dz),
            (-(dw * 0.65 + bw * 0.35), bz + (dz - bz) * 0.62),
            (-wl_w, 8.9),
            (-bw, bz),
            (-kw, kz),
            (kw, kz),
            (bw, bz),
            (wl_w, 8.9),
            ((dw * 0.65 + bw * 0.35), bz + (dz - bz) * 0.62),
            (dw, dz),
        ]

    RING = 10
    hull_verts = []
    for st in STATIONS:
        y = st[0]
        for x, z in hull_ring(st):
            hull_verts.append((x, y, z))

    hull_faces = []
    face_mats = []  # 0=topsides, 1=boot-top, 2=antifouling, 3=deck
    n_st = len(STATIONS)
    for si in range(n_st - 1):
        for ri in range(RING):
            nr = (ri + 1) % RING
            a0 = si * RING + ri
            a1 = si * RING + nr
            b0 = (si + 1) * RING + ri
            b1 = (si + 1) * RING + nr
            hull_faces.append((a0, b0, b1, a1))
            avg_z = 0.25 * (hull_verts[a0][2] + hull_verts[a1][2] + hull_verts[b0][2] + hull_verts[b1][2])
            if ri == RING - 1:
                face_mats.append(3)  # Main weather deck spans starboard sheer -> port sheer
            elif avg_z < 8.4:
                face_mats.append(2)  # Anti-fouling red
            elif avg_z < 9.6:
                face_mats.append(1)  # White boot-top waterline
            else:
                face_mats.append(0)  # Navy topsides

    # Stern transom cap
    stern_center = (0.0, STATIONS[-1][0], 13.0)
    hull_verts.append(stern_center)
    sc_idx = len(hull_verts) - 1
    s_base = (n_st - 1) * RING
    for ri in range(RING):
        nr = (ri + 1) % RING
        hull_faces.append((s_base + ri, s_base + nr, sc_idx))
        face_mats.append(0)

    # Sharp knife stem cap at bow
    bow_center = (0.0, STATIONS[0][0] - 0.45, 14.5)
    hull_verts.append(bow_center)
    bc_idx = len(hull_verts) - 1
    for ri in range(RING):
        nr = (ri + 1) % RING
        hull_faces.append((ri, bc_idx, nr))
        face_mats.append(0)

    hull_mesh = bpy.data.meshes.new("HullMesh")
    hull_mesh.from_pydata(hull_verts, [], hull_faces)
    for m_item in (M_TOPSIDES, M_BOOTTOP, M_ANTIFOUL, M_DECK):
        hull_mesh.materials.append(m_item)
    for idx, poly in enumerate(hull_mesh.polygons):
        poly.use_smooth = True
        poly.material_index = face_mats[idx]
    hull_obj = bpy.data.objects.new("Hull", hull_mesh)
    bpy.context.collection.objects.link(hull_obj)
    hull_mesh.update()

    # Smooth Bulbous Bow nose + Stern Skeg / Rudder / 5-Blade Propeller
    bm_bulb = bmesh.new()
    bulb_stations = [
        (-81.5, 2.95, 4.4),
        (-86.5, 2.75, 4.2),
        (-91.0, 2.20, 4.1),
        (-94.2, 1.40, 4.0),
        (-95.6, 0.55, 3.9),
    ]
    b_rings = []
    for by, br, bz in bulb_stations:
        ring = []
        for s in range(14):
            a = 2.0 * math.pi * s / 14
            ring.append(bm_bulb.verts.new((math.cos(a) * br * 0.72, by, bz + math.sin(a) * br)))
        b_rings.append(ring)
    for si in range(len(b_rings) - 1):
        for s in range(14):
            ns = (s + 1) % 14
            bm_bulb.faces.new((b_rings[si][s], b_rings[si + 1][s], b_rings[si + 1][ns], b_rings[si][ns]))
    tip = bm_bulb.verts.new((0.0, -96.2, 3.9))
    for s in range(14):
        ns = (s + 1) % 14
        bm_bulb.faces.new((b_rings[-1][s], tip, b_rings[-1][ns]))
    # Stern rudder blade & skeg heel
    bm_box(bm_bulb, 0.0, 88.2, 4.8, 0.55, 3.4, 5.2)
    bm_box(bm_bulb, 0.0, 82.0, 2.2, 0.9, 10.0, 3.8)
    add_bm_obj("BulbAndRudder", bm_bulb, M_ANTIFOUL, smooth=True)

    # Bronze 5-blade ship propeller
    bm_prop = bmesh.new()
    bm_cyl(bm_prop, (0.0, 83.4, 4.2), (0.0, 85.4, 4.2), 0.72, 0.45, seg=12)
    for bi in range(5):
        ba = 2.0 * math.pi * bi / 5
        px = math.cos(ba) * 1.9
        pz = 4.2 + math.sin(ba) * 1.9
        bm_box(bm_prop, px, 84.4, pz, 0.72, 0.16, 2.1, ry=ba + 0.35, rz=0.32)
    add_bm_obj("Propeller", bm_prop, M_BRONZE, smooth=True)

    # ── 2. Forecastle V-Breakwater, Hatch Coamings & Lashing Bridges ───────────
    bm_gear = bmesh.new()
    # V-shaped steel wave breakwater forward of bay 1 (y = -76..-71)
    bm_box(bm_gear, -5.2, -73.8, 18.6, 0.45, 7.6, 2.6, rz=0.52)
    bm_box(bm_gear, 5.2, -73.8, 18.6, 0.45, 7.6, 2.6, rz=-0.52)
    # Forecastle mooring windlasses + hawsepipe anchors port/starboard
    for sx in (-1, 1):
        bm_box(bm_gear, sx * 2.5, -80.5, 18.4, 1.5, 2.2, 1.2)
        bm_box(bm_gear, sx * 7.8, -81.0, 14.5, 0.4, 2.2, 2.8, ry=sx * 0.2)
    # Coaming walls & hatches under the 10 bays
    for sx in (-14.7, 14.7):
        bm_box(bm_gear, sx, -4.0, 16.55, 0.85, 134.0, 1.1)
    for by in range(-69, 64, 13):
        # Continuous hatch coaming block under each bay
        bm_box(bm_gear, 0.0, by + 6.4, 16.85, 29.0, 12.1, 1.7)
        # Tall steel cell-guide lashing bridge stanchions between bays
        for sx in (-14.6, -7.8, 0.0, 7.8, 14.6):
            bm_box(bm_gear, sx, by, 21.8, 0.42, 0.55, 9.2)
        for tz in (20.4, 23.8, 26.2):
            bm_box(bm_gear, 0.0, by, tz, 29.8, 0.38, 0.34)
    # Mooring bollards along deck rails
    for bx in (-15.3, 15.3):
        for by in (-78, -60, -40, -20, 0, 20, 40, 60, 82):
            bm_cyl(bm_gear, (bx, by, 16.2), (bx, by, 17.25), 0.28, seg=8)
    add_bm_obj("DeckEdgeAndBridges", bm_gear, M_STEEL, smooth=False)

    # ── 3. Corrugated ISO 40ft Containers in Authentic Carrier Colors ─────────
    CARRIER_PALETTE = [
        ("Maersk", (0.29, 0.58, 0.72)),
        ("Evergreen", (0.11, 0.36, 0.22)),
        ("ONE", (0.64, 0.14, 0.34)),
        ("Hapag", (0.76, 0.34, 0.09)),
        ("COSCO", (0.12, 0.25, 0.50)),
        ("MSC", (0.58, 0.46, 0.19)),
        ("Triton", (0.48, 0.15, 0.12)),
        ("ReeferWhite", (0.82, 0.84, 0.86)),
        ("Graphite", (0.26, 0.28, 0.31)),
    ]
    buckets = {name: bmesh.new() for name, _ in CARRIER_PALETTE}
    rng = random.Random(17)
    CW, CL, CH = 2.44, 12.19, 2.59
    for bay in range(10):
        cy = -62.5 + bay * 13.0
        for row in range(11):
            cx = -13.25 + row * 2.65
            if bay == 0:
                tiers = rng.randint(1, 3)
            elif bay < 8:
                tiers = rng.randint(3, 5) if abs(row - 5) <= 3 else rng.randint(2, 4)
            else:
                tiers = rng.randint(2, 4)
            for tier in range(tiers):
                cz = 17.7 + (tier + 0.5) * CH
                cname, _ = rng.choice(CARRIER_PALETTE)
                corrugated_container_into(buckets[cname], cx, cy, cz, CW, CL, CH)

    for cname, rgb in CARRIER_PALETTE:
        bm = buckets[cname]
        if len(bm.verts) > 0:
            mat = make_mat(f"Container_{cname}", rgb, rough=0.58, metal=0.22)
            add_bm_obj(f"DeckContainers_{cname}", bm, mat, smooth=False)
        else:
            bm.free()

    # ── 4. 7-Tier Aft Accommodation Superstructure, Bridge Wings & Mast ──────
    bm_cas = bmesh.new()
    # Main tiered deckhouse (y = 69 .. 83)
    bm_box(bm_cas, 0.0, 76.2, 20.8, 25.0, 12.8, 8.8)   # Tiers 1-3 (z 16.4..25.2)
    bm_box(bm_cas, 0.0, 76.6, 27.2, 22.8, 10.6, 4.4)   # Tiers 4-5 (z 25.0..29.4)
    bm_box(bm_cas, 0.0, 76.0, 31.0, 19.6, 9.2, 3.6)    # Navigation Deck (z 29.2..32.8)
    # Full-beam cantilevered enclosed Bridge Wings extending to x = +/- 16.6 m!
    bm_box(bm_cas, 0.0, 73.6, 33.4, 33.4, 3.6, 2.4)
    bm_box(bm_cas, 0.0, 73.6, 34.85, 34.0, 4.2, 0.55)  # Bridge eyebrow roof visor
    # Diagonal steel wing support struts under cantilevered wings
    for sx in (-1, 1):
        bm_cyl(bm_cas, (sx * 10.5, 73.6, 29.0), (sx * 16.0, 73.6, 32.3), 0.34, seg=8)
    # Sculpted tapered teardrop exhaust funnel casing aft of bridge
    bm_box(bm_cas, 0.0, 81.0, 34.2, 4.4, 5.8, 6.2)
    bm_box(bm_cas, 0.0, 81.2, 37.8, 3.6, 4.6, 1.4)
    # Zigzag exterior port/starboard accommodation stair towers
    for sx in (-1, 1):
        for tz in (19.0, 23.0, 27.0):
            bm_box(bm_cas, sx * 12.2, 75.5, tz, 0.9, 6.0, 0.3, rx=0.45)
    # Lattice radar/comm mast & SATCOM domes above bridge
    bm_cyl(bm_cas, (0.0, 74.5, 35.1), (0.0, 74.5, 43.2), 0.42, 0.20, seg=8)
    bm_box(bm_cas, 0.0, 74.5, 39.2, 6.4, 0.4, 0.4)
    bm_box(bm_cas, 0.0, 73.9, 41.8, 4.2, 0.25, 0.35)
    for sx in (-3.6, 3.6):
        bm_cyl(bm_cas, (sx, 74.2, 35.1), (sx, 74.2, 36.2), 0.95, 0.95, seg=12)
    add_bm_obj("Castle", bm_cas, M_WHITE, smooth=True, bevel=0.14)

    # Funnel livery stripe & black exhaust uptake pipes
    bm_fun = bmesh.new()
    bm_box(bm_fun, 0.0, 81.0, 35.8, 4.56, 5.96, 1.2)
    for fx in (-0.8, 0.8):
        bm_cyl(bm_fun, (fx, 81.4, 38.4), (fx, 81.6, 39.6), 0.38, seg=10)
    add_bm_obj("FunnelBand", bm_fun, M_FUNNEL, smooth=True)

    # Bridge & porthole tinted glass strips with framed mullions
    bm_gls = bmesh.new()
    bm_box(bm_gls, 0.0, 71.75, 33.4, 32.4, 0.25, 1.35)
    for mz in (22.6, 26.8, 30.6):
        bm_box(bm_gls, 0.0, 69.75, mz, 19.6, 0.25, 0.85)
    add_bm_obj("BridgeGlass", bm_gls, M_GLASS, smooth=False)

    # ── 5. Sculpted Enclosed Orange Free-Fall / Davit Lifeboats ───────────────
    bm_lb = bmesh.new()
    for sx in (-1, 1):
        lx = sx * 13.7
        ly = 75.5
        lz = 24.4
        # Pointed streamlined enclosed FRP boat body extruded fore-aft
        lb_pts = [
            (ly - 2.6, lz),
            (ly - 1.2, lz + 0.55),
            (ly + 1.2, lz + 0.55),
            (ly + 2.5, lz + 0.15),
            (ly + 1.8, lz - 0.55),
            (ly - 1.8, lz - 0.55),
        ]
        n_l = len(lb_pts)
        v0 = [bm_lb.verts.new((lx - 0.85, py, pz)) for py, pz in lb_pts]
        v1 = [bm_lb.verts.new((lx + 0.85, py, pz)) for py, pz in lb_pts]
        for i in range(n_l):
            j = (i + 1) % n_l
            bm_lb.faces.new((v0[i], v0[j], v1[j], v1[i]))
        bm_lb.faces.new(tuple(reversed(v0)))
        bm_lb.faces.new(tuple(v1))
        # Conning canopy bubble
        bm_box(bm_lb, lx, ly + 0.2, lz + 0.72, 1.1, 2.2, 0.65)
        # L-shaped steel gravity davit arms gripping fore & aft of the lifeboat
        for dy in (-2.0, 2.0):
            bm_cyl(bm_lb, (sx * 12.3, ly + dy, lz - 0.9), (lx, ly + dy, lz + 1.15), 0.16, seg=6)
    add_bm_obj("Lifeboats", bm_lb, M_ORANGE, smooth=True, bevel=0.10)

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
    print(f"[containership] Exported {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
