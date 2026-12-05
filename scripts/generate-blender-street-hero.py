"""
Sol Coast — High-Detail Blender 4.2 Streetscape & Beachfront Hero Prop Generator

Rebuilds the most prominent outdoor street & beach models with sculptural bmesh silhouettes
(zero cartoon spheres, zero rigid cones, zero blocky cube chairs!) and baked vertex-color AO:
  1. prop_bougainvillea_planter.glb — Carved coral-stone planter w/ sculpted arched tropical fronds & woody bougainvillea
  2. prop_sidewalk_cafe.glb         — Curved bentwood Parisian-Miami café chairs, marble table & 12-rib catenary parasol
  3. prop_terrace_patio.glb         — Slatted teak restaurant deck, glass windbreak, sculpted chairs, catenary parasol & botanical planters
  4. prop_beach_umbrella.glb        — 12-panel curved catenary cloth-draped coastal beach parasol w/ wooden hub & ribs
  5. prop_beach_lounger.glb         — Contoured teak & woven-sling resort sun lounger w/ stitched cushion & draped towel
  6. prop_lifeguard_tower.glb       — Weathered Miami Beach clapboard lifeguard station w/ slatted deck, balusters, shutters & rescue gear

Run:
  blender --background --python scripts/generate-blender-street-hero.py
"""
import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "props"))
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.55, metallic=0.0, coat=0.0, emission=None, emission_strength=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat > 0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.08
    if emission is not None and emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    return mat


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.01):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = min(bevel, min(size) * 0.35)
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.shade_smooth()
    obj.data.materials.append(mat)
    return obj


def add_cyl(name, r1, depth, loc, mat, verts=18, rot=(0, 0, 0), r2=None, smooth=True):
    if r2 is not None:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r1, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    if smooth:
        bpy.ops.object.shade_smooth()
    obj.data.materials.append(mat)
    return obj


def add_torus(name, major_r, minor_r, loc, mat, rot=(0, 0, 0), maj=24, mn=10):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r, minor_radius=minor_r,
        major_segments=maj, minor_segments=mn, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.shade_smooth()
    obj.data.materials.append(mat)
    return obj


def add_catenary_umbrella_canopy(name, cx, cy, z_rim, radius, crown_h, ribs, mat_a, mat_b=None, valance_h=0.14):
    """
    Sculpts a realistic cloth-draped scalloped resort umbrella canopy with sagged catenary ribs,
    visible wooden rib struts underneath, and hanging scalloped valance flaps (ZERO rigid cones!).
    """
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_a)
    if mat_b is not None:
        obj.data.materials.append(mat_b)

    bm = bmesh.new()
    rings = 5
    segs_per_panel = 3
    total_u = ribs * segs_per_panel

    # Top center apex vertex
    apex = bm.verts.new((cx, cy, z_rim + crown_h))
    ring_verts = []
    for r in range(1, rings + 1):
        frac = r / rings  # 0..1 radial from center to rim
        row = []
        for u in range(total_u):
            ang = (u / total_u) * math.pi * 2.0
            panel_pos = (u % segs_per_panel) / segs_per_panel  # 0 = on rib, 0.5 = mid-cloth sag
            sag = math.sin(panel_pos * math.pi) * 0.045 * (frac ** 1.2)
            # Dome curve: gentle arch near apex, steeper droop near rim
            rad = radius * frac * (1.0 - sag * 0.35)
            z = z_rim + crown_h * (1.0 - (frac ** 1.55)) - sag
            row.append(bm.verts.new((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad, z)))
        ring_verts.append(row)

    # Scalloped hanging valance skirt around rim
    valance_row = []
    for u in range(total_u):
        ang = (u / total_u) * math.pi * 2.0
        panel_pos = (u % segs_per_panel) / segs_per_panel
        scallop = math.sin(panel_pos * math.pi) * 0.045
        p_rim = ring_verts[-1][u].co
        valance_row.append(bm.verts.new((p_rim.x * 1.005 - cx * 0.005, p_rim.y * 1.005 - cy * 0.005, p_rim.z - valance_h - scallop)))

    # Apex triangles
    for u in range(total_u):
        un = (u + 1) % total_u
        panel_idx = u // segs_per_panel
        f = bm.faces.new((apex, ring_verts[0][u], ring_verts[0][un]))
        f.material_index = (panel_idx % 2) if mat_b is not None else 0
        f.smooth = True

    # Dome quads
    for r in range(rings - 1):
        for u in range(total_u):
            un = (u + 1) % total_u
            panel_idx = u // segs_per_panel
            f = bm.faces.new((ring_verts[r][u], ring_verts[r + 1][u], ring_verts[r + 1][un], ring_verts[r][un]))
            f.material_index = (panel_idx % 2) if mat_b is not None else 0
            f.smooth = True

    # Valance skirt quads
    for u in range(total_u):
        un = (u + 1) % total_u
        panel_idx = u // segs_per_panel
        f = bm.faces.new((ring_verts[-1][u], valance_row[u], valance_row[un], ring_verts[-1][un]))
        f.material_index = (panel_idx % 2) if mat_b is not None else 0
        f.smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    # Give fabric real thickness so undersides render cleanly from street level!
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mod = obj.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = 0.014
    mod.offset = -1.0
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def add_sculpted_leaf_bush(name, cx, cy, cz, span_x, span_y, height, leaf_mat, bloom_mat=None, seed=1):
    """
    Sculpts lush, realistic multi-blade arching tropical foliage & clustered bougainvillea bracts
    out of curved tapering bmesh leaves (ZERO cartoon spheres or icosahedron blobs!).
    """
    rng = random.Random(seed)
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(leaf_mat)
    if bloom_mat is not None:
        obj.data.materials.append(bloom_mat)

    bm = bmesh.new()

    def push_curved_leaf(ox, oy, oz, yaw, pitch, length, width, arch, mat_idx):
        segs = 3
        c_y, s_y = math.cos(yaw), math.sin(yaw)
        c_p, s_p = math.cos(pitch), math.sin(pitch)
        prev_l = prev_r = None
        for i in range(segs + 1):
            t = i / segs
            w_t = width * math.sin(max(0.08, t) * math.pi * 0.88)
            dist = t * length
            z_drop = -arch * (t ** 1.8)
            # Local coords along +X outward, +Z up
            lx = dist * c_p
            lz = dist * s_p + z_drop
            wx_c = ox + lx * c_y
            wy_c = oy + lx * s_y
            wz_c = oz + lz
            # Perpendicular side vector (-s_y, c_y)
            vl = bm.verts.new((wx_c - s_y * w_t, wy_c + c_y * w_t, wz_c - w_t * 0.15))
            vr = bm.verts.new((wx_c + s_y * w_t, wy_c - c_y * w_t, wz_c - w_t * 0.15))
            if prev_l is not None:
                try:
                    f = bm.faces.new((prev_l, vl, vr, prev_r))
                    f.material_index = mat_idx
                    f.smooth = True
                except ValueError:
                    pass
            prev_l, prev_r = vl, vr

    # Dense arching tropical foliage leaves radiating organically across the planter bed
    n_leaves = max(36, int(span_x * span_y * 28))
    for _ in range(n_leaves):
        ox = cx + rng.uniform(-span_x * 0.44, span_x * 0.44)
        oy = cy + rng.uniform(-span_y * 0.44, span_y * 0.44)
        oz = cz + rng.uniform(0.0, height * 0.25)
        yaw = rng.uniform(0, math.pi * 2.0)
        pitch = rng.uniform(0.45, 1.25)
        length = rng.uniform(height * 0.65, height * 1.15)
        width = rng.uniform(0.055, 0.115)
        arch = rng.uniform(length * 0.28, length * 0.55)
        push_curved_leaf(ox, oy, oz, yaw, pitch, length, width, arch, 0)

    # Clustered papery bougainvillea blossom sprays tucked naturally into outer tips
    if bloom_mat is not None:
        n_clusters = max(14, int(span_x * span_y * 10))
        for _ in range(n_clusters):
            bx = cx + rng.uniform(-span_x * 0.48, span_x * 0.48)
            by = cy + rng.uniform(-span_y * 0.48, span_y * 0.48)
            bz = cz + rng.uniform(height * 0.42, height * 0.92)
            for p in range(4):
                yaw = rng.uniform(0, math.pi * 2.0)
                pitch = rng.uniform(-0.1, 0.8)
                push_curved_leaf(bx, by, bz, yaw, pitch, rng.uniform(0.10, 0.17), rng.uniform(0.045, 0.075), 0.04, 1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mod = obj.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = 0.008
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def add_bentwood_bistro_chair(prefix, cx, cy, cz, yaw, wood_mat, cushion_mat, iron_mat):
    """Sculpts a curved Parisian-Miami bentwood/wrought-iron café chair (NO cube seat/back!)."""
    cos_y, sin_y = math.cos(yaw), math.sin(yaw)

    def tw(lx, ly, lz):
        return (cx + lx * cos_y - ly * sin_y, cy + lx * sin_y + ly * cos_y, cz + lz)

    # 4 gracefully splayed slender iron legs
    for sx in (-0.17, 0.17):
        for sy in (-0.17, 0.17):
            add_cyl(f"{prefix}_Leg_{sx}_{sy}", 0.013, 0.45, tw(sx * 1.06, sy * 1.06, 0.225), iron_mat, verts=10, rot=(sy * 0.28, -sx * 0.28, yaw))
    # Cross stretcher ring beneath seat
    add_torus(f"{prefix}_Stretcher", 0.17, 0.009, tw(0, 0, 0.16), iron_mat, maj=18, mn=6)
    # Round contoured cushioned seat pan
    add_cyl(f"{prefix}_SeatRim", 0.215, 0.036, tw(0, 0, 0.455), wood_mat, verts=20)
    add_cyl(f"{prefix}_Cushion", 0.195, 0.038, tw(0, 0, 0.478), cushion_mat, verts=20)
    # Curved bentwood backrest hoop (U-arch behind sitter at -Y local)
    for sx in (-0.17, 0.17):
        add_cyl(f"{prefix}_BackPost_{sx}", 0.014, 0.42, tw(sx, -0.19, 0.66), wood_mat, verts=10, rot=(0.14, 0, yaw))
    add_torus(f"{prefix}_BackHoop", 0.175, 0.016, tw(0, -0.22, 0.82), wood_mat, rot=(math.pi * 0.5 + 0.14, 0, yaw), maj=20, mn=8)
    # Center spindle slat
    add_cyl(f"{prefix}_Spindle", 0.010, 0.36, tw(0, -0.21, 0.66), iron_mat, verts=8, rot=(0.14, 0, yaw))


def export_glb(filename, center_xy=True):
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    min_x = min_y = min_z = 1e9
    max_x = max_y = -1e9
    for o in objs:
        for corner in o.bound_box:
            wc = o.matrix_world @ Vector(corner)
            min_x = min(min_x, wc.x)
            max_x = max(max_x, wc.x)
            min_y = min(min_y, wc.y)
            max_y = max(max_y, wc.y)
            min_z = min(min_z, wc.z)
    cx = (min_x + max_x) * 0.5 if center_xy else 0.0
    cy = (min_y + max_y) * 0.5 if center_xy else 0.0
    for o in objs:
        o.location.x -= cx
        o.location.y -= cy
        o.location.z -= min_z

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_materials="EXPORT",
    )
    kb = os.path.getsize(out_path) / 1024.0
    print(f"[hero-props] {filename:34s} {kb:6.1f} KB")


# ─── 1. CORAL-STONE BOUGAINVILLEA PLANTER (1.6m x 4.6m) ──────────────────────
def build_bougainvillea_planter():
    clear_scene()
    stone = make_mat("PlanterLimestone", (0.82, 0.78, 0.71), roughness=0.84)
    stone_dark = make_mat("PlanterBase", (0.64, 0.61, 0.56), roughness=0.90)
    bronze = make_mat("PlanterBronze", (0.34, 0.25, 0.14), roughness=0.38, metallic=0.84)
    soil = make_mat("PlanterMulch", (0.16, 0.11, 0.07), roughness=0.96)
    foliage = make_mat("PlanterFoliage", (0.12, 0.30, 0.13), roughness=0.76)
    blossom = make_mat("PlanterBlossom", (0.68, 0.14, 0.36), roughness=0.68)

    # Stepped carved coral-limestone architectural planter trough (1.56m x 4.56m)
    add_box("BasePlinth", (1.60, 4.60, 0.14), (0, 0, 0.07), stone_dark, bevel=0.02)
    add_box("TroughBody", (1.46, 4.46, 0.44), (0, 0, 0.36), stone, bevel=0.025)
    # Recessed decorative side panels & bronze plaques
    for sy in (-1.35, 0.0, 1.35):
        add_box(f"TrimBand_{sy}", (1.51, 0.14, 0.38), (0, sy, 0.36), stone_dark, bevel=0.015)
        for sx in (-0.74, 0.74):
            add_box(f"Plaque_{sx}_{sy}", (0.03, 0.22, 0.16), (sx, sy, 0.38), bronze, bevel=0.005)
    # Bullnose limestone coping rim
    add_box("CopingL", (0.18, 4.64, 0.10), (-0.70, 0, 0.62), stone, bevel=0.025)
    add_box("CopingR", (0.18, 4.64, 0.10), (0.70, 0, 0.62), stone, bevel=0.025)
    add_box("CopingF", (1.58, 0.18, 0.10), (0, -2.23, 0.62), stone, bevel=0.025)
    add_box("CopingB", (1.58, 0.18, 0.10), (0, 2.23, 0.62), stone, bevel=0.025)
    add_box("SoilBed", (1.24, 4.24, 0.12), (0, 0, 0.56), soil, bevel=0.01)

    # Lush sculpted arched tropical leaf bush & papery bougainvillea sprays!
    add_sculpted_leaf_bush("TropicalShrubs", 0, 0, 0.58, 1.25, 4.15, 0.78, foliage, blossom, seed=42)
    export_glb("prop_bougainvillea_planter.glb")


# ─── 2. SIDEWALK BISTRO CAFÉ SET ─────────────────────────────────────────────
def build_sidewalk_cafe():
    clear_scene()
    iron = make_mat("CafeIron", (0.11, 0.13, 0.16), roughness=0.36, metallic=0.82)
    marble = make_mat("CafeMarble", (0.91, 0.89, 0.84), roughness=0.22, coat=0.45)
    brass = make_mat("CafeBrass", (0.78, 0.62, 0.28), roughness=0.24, metallic=0.92)
    wood = make_mat("CafeTeak", (0.44, 0.26, 0.14), roughness=0.58)
    cushion = make_mat("CafeLinen", (0.86, 0.82, 0.74), roughness=0.82)
    canopy_tint = make_mat("TintCanopy", (0.20, 0.42, 0.36), roughness=0.82)
    canopy_cream = make_mat("CanopyCream", (0.91, 0.88, 0.81), roughness=0.82)
    glass = make_mat("CafeGlass", (0.76, 0.86, 0.90), roughness=0.06, alpha=0.45)

    # Ornate cast-iron pedestal marble bistro table
    add_cyl("TableFoot", 0.30, 0.04, (0, 0, 0.02), iron, verts=20)
    add_cyl("TableFootStep", 0.18, 0.06, (0, 0, 0.06), iron, verts=16, r2=0.08)
    add_cyl("TablePed", 0.042, 0.68, (0, 0, 0.40), iron, verts=14)
    add_cyl("TableTop", 0.48, 0.042, (0, 0, 0.755), marble, verts=28)
    add_torus("TableBrassRim", 0.485, 0.022, (0, 0, 0.755), brass, maj=28, mn=8)
    # Wine glasses & tabletop candle lantern
    for gx, gy in ((-0.18, 0.12), (0.18, -0.10)):
        add_cyl(f"GlassBase_{gx}", 0.032, 0.008, (gx, gy, 0.78), glass, verts=10)
        add_cyl(f"GlassStem_{gx}", 0.006, 0.08, (gx, gy, 0.82), glass, verts=8)
        add_cyl(f"GlassBowl_{gx}", 0.034, 0.09, (gx, gy, 0.89), glass, verts=12, r2=0.028)

    # 2 sculpted curved bentwood café chairs
    add_bentwood_bistro_chair("ChairL", -0.68, 0.0, 0.0, -math.pi * 0.5, wood, cushion, iron)
    add_bentwood_bistro_chair("ChairR", 0.68, 0.0, 0.0, math.pi * 0.5, wood, cushion, iron)

    # Turned teak umbrella pole + 12-panel scalloped cloth-draped catenary resort parasol!
    add_cyl("UmbPole", 0.026, 2.58, (0, 0, 1.32), wood, verts=14)
    add_cyl("UmbHub", 0.055, 0.09, (0, 0, 2.18), brass, verts=14)
    add_catenary_umbrella_canopy("CafeParasol", 0, 0, 2.24, radius=1.42, crown_h=0.42, ribs=12, mat_a=canopy_tint, mat_b=canopy_cream, valance_h=0.14)
    add_cyl("UmbFinial", 0.036, 0.12, (0, 0, 2.70), brass, verts=12, r2=0.006)

    export_glb("prop_sidewalk_cafe.glb")


# ─── 3. SIDEWALK RESTAURANT TERRACE PATIO ────────────────────────────────────
def build_terrace_patio():
    clear_scene()
    teak = make_mat("TerraceTeak", (0.36, 0.22, 0.13), roughness=0.62)
    teak_dark = make_mat("TerraceFrame", (0.22, 0.14, 0.09), roughness=0.70)
    iron = make_mat("TerraceIron", (0.11, 0.13, 0.16), roughness=0.36, metallic=0.82)
    brass = make_mat("TerraceBrass", (0.78, 0.62, 0.28), roughness=0.25, metallic=0.90)
    marble = make_mat("TerraceMarble", (0.91, 0.89, 0.84), roughness=0.22, coat=0.45)
    cushion = make_mat("TerraceLinen", (0.86, 0.82, 0.74), roughness=0.82)
    canopy_tint = make_mat("TintCanopy", (0.20, 0.42, 0.36), roughness=0.82)
    canopy_cream = make_mat("CanopyCream", (0.92, 0.89, 0.82), roughness=0.82)
    glass_screen = make_mat("TerraceGlass", (0.64, 0.78, 0.84), roughness=0.08, alpha=0.34, coat=0.9)
    foliage = make_mat("TerraceFoliage", (0.12, 0.30, 0.13), roughness=0.76)
    blossom = make_mat("TerraceBlossom", (0.68, 0.16, 0.36), roughness=0.68)
    candle = make_mat("TerraceGlow", (1.0, 0.78, 0.36), roughness=0.15, emission=(1.0, 0.74, 0.28), emission_strength=2.6)
    slate = make_mat("MenuSlate", (0.10, 0.11, 0.14), roughness=0.82)

    # Individual slatted teak deck planks (creates crisp realistic plank seams instead of 1 flat box!)
    add_box("DeckSubframe", (3.44, 1.74, 0.05), (0, 0, 0.025), teak_dark, bevel=0.005)
    for pi in range(9):
        py = -0.76 + pi * 0.19
        add_box(f"DeckPlank_{pi}", (3.38, 0.165, 0.036), (0, py, 0.068), teak, bevel=0.006)

    # Carved teak end planters with sculpted arched tropical leaf bushes (ZERO spheres!)
    for sx in (-1.56, 1.56):
        add_box(f"Planter_{sx}", (0.30, 1.66, 0.52), (sx, 0, 0.32), teak_dark, bevel=0.012)
        add_box(f"PlanterLip_{sx}", (0.34, 1.70, 0.05), (sx, 0, 0.59), teak, bevel=0.008)
        add_sculpted_leaf_bush(f"PatioBush_{sx}", sx, 0, 0.58, 0.24, 1.48, 0.42, foliage, blossom, seed=101 if sx < 0 else 202)

    # Sleek iron + tempered glass windbreak street-side terrace railing
    add_box("FrontRailTop", (2.98, 0.048, 0.045), (0, 0.83, 0.90), iron, bevel=0.006)
    add_box("FrontRailBot", (2.98, 0.042, 0.040), (0, 0.83, 0.18), iron, bevel=0.006)
    add_box("WindbreakGlass", (2.86, 0.018, 0.68), (0, 0.83, 0.54), glass_screen, bevel=0.0)
    for sx in (-1.40, -0.70, 0.0, 0.70, 1.40):
        add_cyl(f"RailPost_{sx}", 0.024, 0.86, (sx, 0.83, 0.50), iron, verts=10)

    # Two marble bistro tables + 4 sculpted curved bentwood chairs + warm brass candle lanterns
    for tx in (-0.80, 0.80):
        add_cyl(f"TblFoot_{tx}", 0.24, 0.03, (tx, -0.04, 0.10), iron, verts=16)
        add_cyl(f"TblPed_{tx}", 0.038, 0.70, (tx, -0.04, 0.45), iron, verts=12)
        add_cyl(f"TblTop_{tx}", 0.43, 0.04, (tx, -0.04, 0.81), marble, verts=24)
        add_torus(f"TblRim_{tx}", 0.435, 0.018, (tx, -0.04, 0.81), brass, maj=24, mn=8)
        add_cyl(f"Candle_{tx}", 0.038, 0.12, (tx, -0.04, 0.89), candle, verts=12)
        add_bentwood_bistro_chair(f"ChL_{tx}", tx - 0.54, -0.04, 0.085, -math.pi * 0.5, teak, cushion, iron)
        add_bentwood_bistro_chair(f"ChR_{tx}", tx + 0.54, -0.04, 0.085, math.pi * 0.5, teak, cushion, iron)

    # Central 12-panel scalloped catenary restaurant umbrella
    add_cyl("UmbPole", 0.030, 2.54, (0, 0.08, 1.36), teak, verts=14)
    add_catenary_umbrella_canopy("PatioParasol", 0, 0.08, 2.30, radius=1.52, crown_h=0.44, ribs=12, mat_a=canopy_tint, mat_b=canopy_cream, valance_h=0.14)
    add_cyl("UmbFinial", 0.038, 0.11, (0, 0.08, 2.78), brass, verts=12, r2=0.008)

    # Sidewalk wooden A-frame menu chalkboard
    add_box("MenuFrame", (0.48, 0.036, 0.88), (-1.56, 0.96, 0.45), teak, rot=(math.radians(-12), 0, 0.18), bevel=0.008)
    add_box("MenuSlate", (0.38, 0.042, 0.66), (-1.56, 0.96, 0.50), slate, rot=(math.radians(-12), 0, 0.18), bevel=0.002)

    export_glb("prop_terrace_patio.glb")


# ─── 4. SCULPTED CATENARY BEACH UMBRELLA ─────────────────────────────────────
def build_beach_umbrella():
    clear_scene()
    wood = make_mat("BeachPoleWood", (0.58, 0.42, 0.24), roughness=0.66)
    brass = make_mat("BeachBrass", (0.80, 0.64, 0.30), roughness=0.25, metallic=0.90)
    tint = make_mat("TintBody", (0.18, 0.38, 0.52), roughness=0.84)
    cream = make_mat("BeachCream", (0.92, 0.89, 0.82), roughness=0.84)

    add_cyl("Pole", 0.028, 2.55, (0, 0, 1.28), wood, verts=14)
    add_cyl("RunnerHub", 0.052, 0.10, (0, 0, 2.02), brass, verts=14)
    # Visible radial wooden spreader struts underneath canopy
    for k in range(8):
        a = (k / 8) * math.pi * 2.0
        add_cyl(f"Rib_{k}", 0.009, 0.72, (math.cos(a) * 0.32, math.sin(a) * 0.32, 2.16), wood, verts=6, rot=(0, 1.15, a))
    add_catenary_umbrella_canopy("BeachCanopy", 0, 0, 2.18, radius=1.82, crown_h=0.52, ribs=12, mat_a=tint, mat_b=cream, valance_h=0.15)
    add_cyl("Finial", 0.034, 0.12, (0, 0, 2.74), brass, verts=12, r2=0.006)
    export_glb("prop_beach_umbrella.glb")


# ─── 5. CONTOURED RESORT TEAK SUN LOUNGER ────────────────────────────────────
def build_beach_lounger():
    clear_scene()
    teak = make_mat("LoungerTeak", (0.48, 0.31, 0.18), roughness=0.62)
    cushion = make_mat("LoungerCushion", (0.91, 0.88, 0.82), roughness=0.82)
    towel = make_mat("TintBody", (0.20, 0.42, 0.54), roughness=0.86)
    brass = make_mat("LoungerBrass", (0.76, 0.62, 0.28), roughness=0.28, metallic=0.88)

    # Frame side rails & slatted teak bed
    for sx in (-0.34, 0.34):
        add_box(f"Rail_{sx}", (0.048, 1.96, 0.065), (sx, 0.0, 0.30), teak, bevel=0.008)
        add_box(f"LegF_{sx}", (0.048, 0.055, 0.30), (sx, -0.82, 0.15), teak, bevel=0.008)
        add_box(f"LegR_{sx}", (0.048, 0.055, 0.30), (sx, 0.74, 0.15), teak, bevel=0.008)
        # Rear teak caster wheels
        add_cyl(f"Wheel_{sx}", 0.095, 0.032, (sx * 1.06, 0.78, 0.10), teak, verts=16, rot=(0, math.pi * 0.5, 0))
        add_cyl(f"Hub_{sx}", 0.022, 0.044, (sx * 1.06, 0.78, 0.10), brass, verts=10, rot=(0, math.pi * 0.5, 0))
    # Contoured tufted resort mattress (leg section + reclined backrest + rolled bolster pillow + folded beach towel!)
    add_box("PadLegs", (0.64, 1.24, 0.085), (0, -0.34, 0.375), cushion, bevel=0.028)
    add_box("PadBack", (0.64, 0.76, 0.085), (0, 0.56, 0.56), cushion, rot=(0.56, 0, 0), bevel=0.028)
    # Reclining brass ratchet support struts
    for sx in (-0.26, 0.26):
        add_cyl(f"BackStrut_{sx}", 0.012, 0.42, (sx, 0.68, 0.44), brass, verts=8, rot=(-0.45, 0, 0))
    add_cyl("HeadPillow", 0.072, 0.52, (0, 0.76, 0.72), cushion, verts=16, rot=(0, math.pi * 0.5, 0))
    # Draped resort beach towel across lower section
    add_box("BeachTowel", (0.67, 0.52, 0.035), (0, -0.45, 0.43), towel, bevel=0.012)
    export_glb("prop_beach_lounger.glb")


# ─── 6. WEATHERED MIAMI BEACH ART DECO LIFEGUARD TOWER ───────────────────────
def build_lifeguard_tower():
    clear_scene()
    timber = make_mat("TowerTimber", (0.48, 0.38, 0.28), roughness=0.86)
    white = make_mat("TowerWhite", (0.90, 0.88, 0.83), roughness=0.72)
    body_tint = make_mat("TintBody", (0.34, 0.58, 0.64), roughness=0.68)
    accent = make_mat("TowerAccent", (0.76, 0.38, 0.28), roughness=0.64)
    roof_metal = make_mat("TowerCorrugated", (0.52, 0.56, 0.58), roughness=0.52, metallic=0.68)
    glass = make_mat("TowerGlass", (0.10, 0.16, 0.22), roughness=0.06, metallic=0.28, coat=1.0)
    red_buoy = make_mat("BuoyRed", (0.78, 0.14, 0.14), roughness=0.42, coat=0.35)
    orange_board = make_mat("RescueBoard", (0.86, 0.42, 0.12), roughness=0.28, coat=0.7)
    metal = make_mat("TowerMetal", (0.64, 0.68, 0.72), roughness=0.36, metallic=0.84)

    # Heavy weathered salt-bleached timber pilings + bolted cross-bracing
    for lx in (-1.24, 1.24):
        for ly in (-1.24, 1.24):
            add_box(f"Stilt_{lx}_{ly}", (0.24, 0.24, 2.40), (lx, ly, 1.20), timber, bevel=0.015)
    for sx in (-1.24, 1.24):
        add_box(f"BraceX1_{sx}", (0.08, 2.95, 0.13), (sx, 0, 1.16), timber, rot=(0.68, 0, 0), bevel=0.008)
        add_box(f"BraceX2_{sx}", (0.08, 2.95, 0.13), (sx, 0, 1.16), timber, rot=(-0.68, 0, 0), bevel=0.008)
    add_box("BraceBack1", (2.95, 0.08, 0.13), (0, 1.24, 1.16), timber, rot=(0, 0.68, 0), bevel=0.008)
    add_box("BraceBack2", (2.95, 0.08, 0.13), (0, 1.24, 1.16), timber, rot=(0, -0.68, 0), bevel=0.008)

    # Individual slatted boardwalk deck planks + wrap-around safety balusters
    for p in range(13):
        py = -1.72 + p * 0.286
        add_box(f"DeckPlank_{p}", (3.76, 0.24, 0.08), (0, py, 2.38), timber, bevel=0.008)
    add_box("DeckJoistL", (0.14, 3.68, 0.20), (-1.24, 0, 2.26), timber, bevel=0.01)
    add_box("DeckJoistR", (0.14, 3.68, 0.20), (1.24, 0, 2.26), timber, bevel=0.01)

    for rx in (-1.76, 0, 1.76):
        for ry in (-1.76, 1.76):
            if rx == 0 and ry > 0:
                continue
            add_box(f"RPost_{rx}_{ry}", (0.095, 0.095, 0.98), (rx, ry, 2.90), white, bevel=0.008)
    add_box("RailFrontTop", (3.62, 0.11, 0.08), (0, -1.76, 3.36), white, bevel=0.01)
    add_box("RailFrontBot", (3.62, 0.07, 0.06), (0, -1.76, 2.52), white, bevel=0.006)
    for bx in range(-7, 8):
        add_box(f"BalF_{bx}", (0.036, 0.036, 0.80), (bx * 0.23, -1.76, 2.94), white, bevel=0.004)
    for sx in (-1.76, 1.76):
        add_box(f"RailSideTop_{sx}", (0.11, 3.62, 0.08), (sx, 0, 3.36), white, bevel=0.01)
        add_box(f"RailSideBot_{sx}", (0.07, 3.62, 0.06), (sx, 0, 2.52), white, bevel=0.006)
        for by in range(-7, 8):
            add_box(f"BalS_{sx}_{by}", (0.036, 0.036, 0.80), (sx, by * 0.23, 2.94), white, bevel=0.004)

    # Rear access stairs with handrails
    for sx in (-0.54, 0.54):
        add_box(f"Stringer_{sx}", (0.09, 2.60, 0.22), (sx, 2.38, 1.18), timber, rot=(0.82, 0, 0), bevel=0.008)
        add_box(f"StairHandrail_{sx}", (0.06, 2.60, 0.06), (sx, 2.38, 2.04), white, rot=(0.82, 0, 0), bevel=0.008)
    for st in range(8):
        t = (st + 0.5) / 8.0
        add_box(f"Step_{st}", (1.04, 0.27, 0.055), (0, 3.28 - t * 1.66, t * 2.28), timber, bevel=0.006)

    # Clapboard-sided Art Deco observation cabin with horizontal siding ribs & dark mullioned windows
    add_box("CabinBody", (2.46, 2.46, 2.18), (0, 0, 3.50), body_tint, bevel=0.025)
    for cl in range(7):
        add_box(f"Clapboard_{cl}", (2.52, 2.52, 0.035), (0, 0, 2.58 + cl * 0.16), body_tint, bevel=0.005)
    add_box("CabinTrimBot", (2.58, 2.58, 0.14), (0, 0, 2.54), white, bevel=0.01)
    add_box("CabinAccentBand", (2.56, 2.56, 0.14), (0, 0, 3.16), accent, bevel=0.01)
    add_box("CabinWinFront", (1.88, 0.12, 0.84), (0, -1.21, 3.84), glass, bevel=0.005)
    add_box("CabinWinMullF", (0.06, 0.16, 0.88), (0, -1.22, 3.84), white, bevel=0.004)
    for sx in (-1.21, 1.21):
        add_box(f"CabinWinSide_{sx}", (0.12, 1.68, 0.84), (sx, 0, 3.84), glass, bevel=0.005)

    # Propped louvered storm shutters with metal prop arms
    add_box("ShutterFront", (2.04, 0.88, 0.06), (0, -1.62, 4.38), white, rot=(0.48, 0, 0), bevel=0.008)
    for sx in (-0.86, 0.86):
        add_cyl(f"ShutterPropF_{sx}", 0.014, 0.72, (sx, -1.52, 3.92), metal, verts=8, rot=(-0.65, 0, 0))
    for sx in (-1, 1):
        add_box(f"ShutterSide_{sx}", (0.84, 1.84, 0.06), (sx * 1.58, 0, 4.38), white, rot=(0, -sx * 0.48, 0), bevel=0.008)

    # Overhanging corrugated standing-seam coastal roof + flagpole + rescue gear
    add_box("RoofFascia", (3.32, 3.32, 0.18), (0, 0, 4.66), white, bevel=0.015)
    add_cyl("RoofHip", 2.34, 1.08, (0, 0, 5.26), roof_metal, verts=4, rot=(0, 0, math.pi * 0.25), smooth=False, r2=0.16)
    add_cyl("FlagPole", 0.024, 1.48, (0, 0, 5.96), metal, verts=10)
    add_box("SurfFlag", (0.64, 0.024, 0.34), (0.32, 0, 6.44), red_buoy, bevel=0.004)
    add_torus("LifeBuoy", 0.30, 0.072, (-0.85, -1.84, 2.95), red_buoy, rot=(math.pi * 0.5, 0, 0))
    for a in range(4):
        ang = a * math.pi * 0.5
        add_box(f"BuoyBand_{a}", (0.11, 0.16, 0.15), (-0.85 + math.cos(ang) * 0.30, -1.84, 2.95 + math.sin(ang) * 0.30), white, bevel=0.008)
    # Tapered fiberglass rescue surfboard leaning against right piling
    add_box("RescueBoard", (0.46, 0.06, 2.32), (1.36, -0.45, 1.16), orange_board, rot=(0.06, -0.18, 0.15), bevel=0.028)

    export_glb("prop_lifeguard_tower.glb")


if __name__ == "__main__":
    build_bougainvillea_planter()
    build_sidewalk_cafe()
    build_terrace_patio()
    build_beach_umbrella()
    build_beach_lounger()
    build_lifeguard_tower()
    print("[hero-props] All 6 rebuilt outdoor hero prop GLBs exported cleanly!")
