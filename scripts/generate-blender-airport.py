"""
Generates 7 bespoke, high-detail Blender 4.0+ Aviation & Airport GLB models for Sol Coast Executive Airport (KSLC):
  1. public/assets/props/aviation_atc_tower.glb       — 30m Coastal Air Traffic Control Tower with 2-story ops base,
                                                        tapered ribbed shaft, angled panoramic green-glass observation cab,
                                                        wrap-around catwalk, radar pedestal & VHF antennas
  2. public/assets/props/aviation_hangar.glb          — 24m x 34m x 12.2m Arched Barrel-Roof Coastal Aviation Hangar
                                                        with ribbed aluminum siding, open bi-fold bay door facing -X,
                                                        exposed interior steel bowstring trusses & warm bay lights
  3. public/assets/props/aviation_bizjet.glb          — Sleek Twin-Engine Executive Business Jet (Gulfstream/Citation class)
                                                        with swept wings, winglets, T-tail, rear turbofans & tricycle gear
  4. public/assets/props/aviation_turboprop.glb       — Twin-Engine Coastal Charter Turboprop (King Air 350 island hopper)
                                                        with wing-mounted nacelles, 4-blade props, T-tail & coastal livery
  5. public/assets/props/aviation_fuel_truck.glb      — Jet-A Airport Refueling Tanker Truck with cab, oval tank & hoses
  6. public/assets/props/aviation_boarding_stairs.glb — Mobile Passenger Boarding Airstairs with handrails & upper deck
  7. public/assets/props/aviation_fuel_farm.glb       — Twin Horizontal Jet-A / 100LL Fuel Storage Tanks in Concrete Dike

Run:
  blender --background --python scripts/generate-blender-airport.py
  node scripts/compress-props.mjs public/assets/props/aviation_*.glb
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROPS_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "props"))
os.makedirs(PROPS_DIR, exist_ok=True)


def srgb_to_lin(c):
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(
    name,
    color,
    roughness=0.5,
    metallic=0.0,
    coat=0.0,
    coat_roughness=0.06,
    emission=None,
    emission_strength=0.0,
    alpha=1.0,
    srgb=False,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    col = srgb_to_lin(color) if srgb else color
    bsdf.inputs["Base Color"].default_value = (*col, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat > 0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission is not None and emission_strength > 0 and "Emission Color" in bsdf.inputs:
        ecol = srgb_to_lin(emission) if srgb else emission
        bsdf.inputs["Emission Color"].default_value = (*ecol, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.999:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    return mat


def add_curve_tube(name, pts, radius, mat, res=8):
    curve_data = bpy.data.curves.new(name=f"{name}_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = 3
    curve_data.use_fill_caps = True
    spline = curve_data.splines.new("NURBS")
    spline.points.add(len(pts) - 1)
    for idx, p in enumerate(pts):
        spline.points[idx].co = (p[0], p[1], p[2], 1.0)
    spline.use_endpoint_u = True
    spline.resolution_u = res
    obj = bpy.data.objects.new(name, curve_data)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    mesh_obj = bpy.context.active_object
    mesh_obj.data.materials.append(mat)
    set_smooth(mesh_obj)
    return mesh_obj


def set_smooth(obj):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.object.shade_smooth()


def add_bevel(obj, width=0.03, segments=2):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def add_box(name, loc, size, mat, rot=(0.0, 0.0, 0.0), bevel=0.0, smooth=False):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        add_bevel(obj, bevel, 2)
    if smooth:
        set_smooth(obj)
    obj.data.materials.append(mat)
    return obj


def add_cyl(name, loc, radius, depth, mat, rot=(0.0, 0.0, 0.0), verts=20, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    if smooth:
        set_smooth(obj)
    obj.data.materials.append(mat)
    return obj


def add_cone(name, loc, r1, r2, depth, mat, rot=(0.0, 0.0, 0.0), verts=16, smooth=True):
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    if smooth:
        set_smooth(obj)
    obj.data.materials.append(mat)
    return obj


def ground_scene():
    min_z = 1e9
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for obj in meshes:
        mw = obj.matrix_world
        for c in obj.bound_box:
            p = mw @ Vector(c)
            if p.z < min_z:
                min_z = p.z
    if min_z < 1e8 and abs(min_z) > 1e-4:
        for obj in meshes:
            obj.location.z -= min_z


def export_glb(filename):
    ground_scene()
    out_path = os.path.join(PROPS_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    sz = os.path.getsize(out_path) / 1024.0
    print(f"[blender-airport] exported {filename} ({sz:.1f} KB)")


def make_loft_mesh(name, rings, mat, cap_ends=True):
    """Creates a smooth lofted mesh from a list of rings; each ring is a list of (x, y, z) tuples of equal length."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    bm_rings = []
    for ring in rings:
        bm_rings.append([bm.verts.new(p) for p in ring])
    n_seg = len(bm_rings[0])
    for r in range(len(bm_rings) - 1):
        r0 = bm_rings[r]
        r1 = bm_rings[r + 1]
        for i in range(n_seg):
            j = (i + 1) % n_seg
            try:
                bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            except ValueError:
                pass
    if cap_ends and len(bm_rings) >= 2:
        try:
            bm.faces.new(list(reversed(bm_rings[0])))
        except ValueError:
            pass
        try:
            bm.faces.new(bm_rings[-1])
        except ValueError:
            pass
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(obj)
    obj.data.materials.append(mat)
    return obj


# ─── 1. COASTAL AIR TRAFFIC CONTROL (ATC) TOWER (30m) ────────────────────────
def build_atc_tower():
    clear_scene()
    conc_light = make_mat("ATC_ConcreteLight", (0.82, 0.84, 0.86), roughness=0.72)
    conc_mid = make_mat("ATC_ConcreteMid", (0.52, 0.56, 0.62), roughness=0.78)
    alum = make_mat("ATC_BrushedAlum", (0.76, 0.80, 0.85), roughness=0.34, metallic=0.68)
    steel_dark = make_mat("ATC_SteelDark", (0.14, 0.17, 0.22), roughness=0.45, metallic=0.72)
    navy_band = make_mat("ATC_NavyAccent", (0.08, 0.18, 0.32), roughness=0.42, metallic=0.25)
    gold_trim = make_mat("ATC_GoldTrim", (0.86, 0.66, 0.24), roughness=0.32, metallic=0.75)
    cab_glass = make_mat("ATC_CabGlass", (0.09, 0.26, 0.24), roughness=0.08, metallic=0.35, coat=0.9)
    obs_red = make_mat("ATC_RedBeacon", (1.0, 0.12, 0.10), roughness=0.2, emission=(1.0, 0.14, 0.1), emission_strength=3.5)
    warm_int = make_mat("ATC_WarmWindow", (0.95, 0.84, 0.58), roughness=0.25, emission=(0.95, 0.82, 0.52), emission_strength=0.9)

    # 1. Two-story Terminal Operations Base (14m x 14m x 6.4m)
    add_box("OpsBasePlinth", (0, 0, 0.4), (14.6, 14.6, 0.8), conc_mid, bevel=0.06)
    add_box("OpsBaseMain", (0, 0, 3.6), (13.8, 13.8, 5.6), conc_light, bevel=0.08)
    add_box("OpsBaseBand", (0, 0, 6.5), (14.2, 14.2, 0.45), navy_band, bevel=0.04)
    # Recessed dark window strips on all 4 faces of ops base
    for z_w in (2.3, 4.8):
        add_box(f"OpsWinX_{z_w}", (0, 0, z_w), (13.95, 9.8, 1.15), cab_glass)
        add_box(f"OpsWinY_{z_w}", (0, 0, z_w), (9.8, 13.95, 1.15), cab_glass)
    # West entry canopy facing apron (-X)
    add_box("OpsEntryCanopy", (-7.8, 0, 3.2), (2.4, 5.6, 0.28), steel_dark, bevel=0.03)
    add_box("OpsEntryTrim", (-8.95, 0, 3.2), (0.14, 5.6, 0.22), gold_trim)
    for py in (-2.4, 2.4):
        add_cyl(f"OpsCanopyPost_{py}", (-8.6, py, 1.6), 0.11, 3.2, steel_dark, verts=10)

    # 2. Tapered Architectural Octagonal Control Shaft (z = 6.6 .. 20.6m)
    add_cone("TowerShaft", (0, 0, 13.6), 4.4, 3.15, 14.0, conc_light, verts=8, smooth=False)
    # 4 vertical structural concrete-and-steel buttress ribs + elevator core
    for ang_deg in (0, 90, 180, 270):
        rad = math.radians(ang_deg)
        rx = math.cos(rad) * 3.55
        ry = math.sin(rad) * 3.55
        add_box(f"ShaftRib_{ang_deg}", (rx, ry, 13.6), (0.72, 0.72, 14.0), conc_mid, rot=(0, 0, rad), bevel=0.05)
    # Horizontal brushed-aluminum collar bands along the shaft
    for bz, br in ((10.2, 4.12), (14.2, 3.74), (18.2, 3.42)):
        add_cone(f"ShaftCollar_{bz}", (0, 0, bz), br, br * 0.98, 0.42, alum, verts=8, smooth=False)

    # 3. Sub-Cab Equipment Level (z = 20.4 .. 22.0m) + Exterior Catwalk Deck
    add_cone("SubCabFlare", (0, 0, 21.1), 3.3, 4.85, 1.5, conc_mid, verts=12, smooth=False)
    add_cyl("CatwalkDeck", (0, 0, 22.0), 5.65, 0.36, steel_dark, verts=12, smooth=False)
    # Catwalk safety handrail (12 vertical posts + upper/mid rail ring)
    n_posts = 12
    r_rail = 5.48
    for i in range(n_posts):
        a0 = (i / n_posts) * math.tau
        a1 = ((i + 1) / n_posts) * math.tau
        px, py = math.cos(a0) * r_rail, math.sin(a0) * r_rail
        add_cyl(f"CatPost_{i}", (px, py, 22.68), 0.045, 1.08, alum, verts=8)
        mx = (math.cos(a0) + math.cos(a1)) * 0.5 * r_rail
        my = (math.sin(a0) + math.sin(a1)) * 0.5 * r_rail
        seg_len = 2.0 * r_rail * math.sin(math.pi / n_posts)
        rot_z = math.atan2(math.sin(a1) - math.sin(a0), math.cos(a1) - math.cos(a0))
        for rz in (22.72, 23.16):
            add_box(f"CatRail_{i}_{rz}", (mx, my, rz), (seg_len, 0.06, 0.06), alum, rot=(0, 0, rot_z))

    # 4. Iconic Flared 360° Panoramic Observation Cab (angled outward 16° to eliminate glare!)
    add_cone("CabBaseSill", (0, 0, 22.45), 4.45, 4.72, 0.65, navy_band, verts=12, smooth=False)
    # Recessed warm interior control console core visible softly behind tinted glass
    add_cyl("CabCoreInterior", (0, 0, 23.6), 2.8, 2.2, warm_int, verts=12)
    # Outward-sloped panoramic green-tinted cab glass
    add_cone("CabGlassRing", (0, 0, 24.05), 4.65, 5.45, 2.65, cab_glass, verts=12, smooth=False)
    # 12 sloped mullions hugging the panoramic glass cone cleanly from exact sill (r=4.68, z=22.72) to visor (r=5.48, z=25.38)
    m_mesh = bpy.data.meshes.new("CabMullions")
    m_obj = bpy.data.objects.new("CabMullions", m_mesh)
    bpy.context.collection.objects.link(m_obj)
    mbm = bmesh.new()
    for i in range(12):
        ang = (i / 12) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        tx, ty = -sa, ca  # tangent around ring
        p0 = Vector((ca * 4.68, sa * 4.68, 22.72))
        p1 = Vector((ca * 5.48, sa * 5.48, 25.38))
        hw = 0.085
        hd = 0.095
        b_ring = [
            mbm.verts.new(p0 + Vector((ca * hd + tx * hw, sa * hd + ty * hw, 0))),
            mbm.verts.new(p0 + Vector((ca * hd - tx * hw, sa * hd - ty * hw, 0))),
            mbm.verts.new(p0 + Vector((-ca * hd - tx * hw, -sa * hd - ty * hw, 0))),
            mbm.verts.new(p0 + Vector((-ca * hd + tx * hw, -sa * hd + ty * hw, 0))),
        ]
        t_ring = [
            mbm.verts.new(p1 + Vector((ca * hd + tx * hw, sa * hd + ty * hw, 0))),
            mbm.verts.new(p1 + Vector((ca * hd - tx * hw, sa * hd - ty * hw, 0))),
            mbm.verts.new(p1 + Vector((-ca * hd - tx * hw, -sa * hd - ty * hw, 0))),
            mbm.verts.new(p1 + Vector((-ca * hd + tx * hw, -sa * hd + ty * hw, 0))),
        ]
        for k in range(4):
            nk = (k + 1) % 4
            mbm.faces.new((b_ring[k], b_ring[nk], t_ring[nk], t_ring[k]))
    mbm.normal_update()
    mbm.to_mesh(m_mesh)
    mbm.free()
    m_obj.data.materials.append(steel_dark)

    # Overhanging sun-visor roof + fascia ring (z = 25.4 .. 26.35m)
    add_cone("CabRoofVisor", (0, 0, 25.55), 6.05, 5.45, 0.55, conc_light, verts=12, smooth=False)
    add_cyl("CabRoofCap", (0, 0, 26.05), 5.35, 0.48, steel_dark, verts=12, smooth=False)
    add_cyl("CabGoldStripe", (0, 0, 25.42), 5.95, 0.12, gold_trim, verts=12, smooth=False)

    # 5. Rooftop Radar Pedestal, VHF Antenna Forest & Obstruction Beacons (z = 26.3 .. 30.2m)
    # (Rotating primary radar bar & green/white airport beacon animate live in cityBuilder.ts at y = 27.6m!)
    add_cyl("RadarPedestal", (0, 0, 26.85), 0.72, 1.15, alum, verts=14)
    add_cyl("RadarCollar", (0, 0, 27.45), 0.45, 0.25, steel_dark, verts=12)
    # Weather radome + 4 VHF comms masts around roof edge
    add_cyl("AuxRadomeBase", (2.6, 1.8, 26.65), 0.48, 0.7, steel_dark, verts=12)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.58, location=(2.6, 1.8, 27.32))
    radome = bpy.context.active_object
    radome.name = "AuxRadome"
    set_smooth(radome)
    radome.data.materials.append(conc_light)

    for idx, (ax, ay, ah) in enumerate([(-2.8, 2.2, 3.2), (-2.6, -2.4, 2.6), (2.4, -2.6, 2.9), (-0.4, 3.4, 2.4)]):
        add_cyl(f"VhfMast_{idx}", (ax, ay, 26.3 + ah * 0.5), 0.045, ah, alum, verts=8)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.14, location=(ax, ay, 26.3 + ah + 0.08))
        b = bpy.context.active_object
        b.name = f"ObsLight_{idx}"
        b.data.materials.append(obs_red)

    export_glb("aviation_atc_tower.glb")


# ─── 2. ARCHED BARREL-ROOF COASTAL AVIATION HANGAR (24m x 34m x 12.2m) ───────
def build_hangar():
    clear_scene()
    alum_wall = make_mat("Hangar_AlumWall", (0.76, 0.80, 0.84), roughness=0.42, metallic=0.58)
    alum_roof = make_mat("Hangar_AlumRoof", (0.84, 0.87, 0.90), roughness=0.35, metallic=0.65)
    conc_stem = make_mat("Hangar_ConcreteStem", (0.48, 0.52, 0.57), roughness=0.82)
    navy_fascia = make_mat("Hangar_NavyFascia", (0.09, 0.18, 0.30), roughness=0.44, metallic=0.28)
    steel_dark = make_mat("Hangar_SteelDark", (0.16, 0.19, 0.24), roughness=0.48, metallic=0.72)
    gold_stripe = make_mat("Hangar_GoldStripe", (0.88, 0.68, 0.22), roughness=0.35, metallic=0.68)
    interior_dark = make_mat("Hangar_InteriorDark", (0.12, 0.14, 0.18), roughness=0.85)
    bay_light = make_mat("Hangar_BayLight", (1.0, 0.94, 0.80), roughness=0.2, emission=(1.0, 0.92, 0.74), emission_strength=2.6)
    obs_red = make_mat("Hangar_RedBeacon", (1.0, 0.15, 0.12), roughness=0.2, emission=(1.0, 0.15, 0.12), emission_strength=3.0)

    # Footprint: X in [-12, +12] (24m E-W), Y in [-17, +17] (34m N-S), open bay faces -X!
    W = 24.0
    D = 34.0
    wall_h = 8.4
    crown_h = 12.2

    # 1. Rear (+X) and Side (±Y) Structural Walls + Concrete Stem Base
    add_box("BackWall", (11.55, 0, wall_h * 0.5), (0.9, D, wall_h), alum_wall, bevel=0.05)
    add_box("BackStem", (11.65, 0, 1.15), (1.05, D + 0.1, 2.3), conc_stem)
    for side in (-1, 1):
        add_box(f"SideWall_{side}", (0, side * 16.55, wall_h * 0.5), (W, 0.9, wall_h), alum_wall, bevel=0.05)
        add_box(f"SideStem_{side}", (0, side * 16.65, 1.15), (W + 0.1, 1.05, 2.3), conc_stem)
        # Exterior vertical structural I-beam pilasters along side walls
        for px in (-9.0, -4.5, 0.0, 4.5, 9.0):
            add_box(f"Pilaster_{side}_{px}", (px, side * 17.08, wall_h * 0.5), (0.48, 0.28, wall_h), steel_dark)
        # Front (-X) flanking wing walls leaving a massive 26m-wide open hangar bay!
        add_box(f"FrontPier_{side}", (-11.55, side * 14.8, wall_h * 0.5), (0.9, 4.4, wall_h), navy_fascia, bevel=0.05)

    # 2. Recessed Dark Interior Floor & Back Backdrop + Exposed Roof Steel Trusses + Warm Overhead Bay Lights
    add_box("HangarFloor", (0.2, 0, 0.08), (W - 0.8, D - 1.2, 0.16), conc_stem)
    add_box("InteriorBackPanel", (10.9, 0, wall_h * 0.5), (0.25, D - 2.0, wall_h - 0.4), interior_dark)
    # 5 interior steel roof truss beams + glowing LED bay strips
    for ty in (-11.0, -5.5, 0.0, 5.5, 11.0):
        add_box(f"TrussChord_{ty}", (0.0, ty, 8.2), (W - 1.6, 0.32, 0.45), steel_dark)
        add_box(f"BayLight_{ty}", (-3.5, ty, 7.92), (10.5, 0.42, 0.12), bay_light)

    # 3. Graceful Arched Barrel-Vault Standing-Seam Aluminum Roof (extruded along X, arched across Y!)
    n_arch = 18
    arch_pts = []
    for i in range(n_arch + 1):
        u = i / n_arch  # 0..1
        y = -17.3 + u * 34.6
        # Parabolic/circular barrel arch peaking at crown_h
        t = (u - 0.5) * 2.0  # -1..+1
        z = wall_h + (crown_h - wall_h) * (1.0 - t * t)
        arch_pts.append((y, z))

    # Build thick arched roof shell via bmesh
    mesh = bpy.data.meshes.new("BarrelRoof")
    roof_obj = bpy.data.objects.new("BarrelRoof", mesh)
    bpy.context.collection.objects.link(roof_obj)
    bm = bmesh.new()
    thick = 0.42
    x_front = -12.6
    x_back = 12.4
    front_out = [bm.verts.new((x_front, y, z + thick)) for (y, z) in arch_pts]
    front_in = [bm.verts.new((x_front, y, z)) for (y, z) in arch_pts]
    back_out = [bm.verts.new((x_back, y, z + thick)) for (y, z) in arch_pts]
    back_in = [bm.verts.new((x_back, y, z)) for (y, z) in arch_pts]
    for i in range(n_arch):
        bm.faces.new((front_out[i], back_out[i], back_out[i + 1], front_out[i + 1]))
        bm.faces.new((front_in[i + 1], back_in[i + 1], back_in[i], front_in[i]))
        bm.faces.new((front_in[i], front_out[i], front_out[i + 1], front_in[i + 1]))
        bm.faces.new((back_out[i], back_in[i], back_in[i + 1], back_out[i + 1]))
    # Cap roof side eaves
    bm.faces.new((front_in[0], back_in[0], back_out[0], front_out[0]))
    bm.faces.new((back_in[-1], front_in[-1], front_out[-1], back_out[-1]))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(roof_obj)
    roof_obj.data.materials.append(alum_roof)

    # Front & Back Arched Gable Tympanum Panels closing the arch above z = wall_h
    for label, gx in (("FrontGable", -11.75), ("BackGable", 11.75)):
        gmesh = bpy.data.meshes.new(label)
        gobj = bpy.data.objects.new(label, gmesh)
        bpy.context.collection.objects.link(gobj)
        gbm = bmesh.new()
        v_top = [gbm.verts.new((gx, y, z + 0.08)) for (y, z) in arch_pts]
        v_bot = [gbm.verts.new((gx, y, wall_h - 0.1)) for (y, _) in arch_pts]
        for i in range(n_arch):
            if gx < 0:
                gbm.faces.new((v_bot[i], v_top[i], v_top[i + 1], v_bot[i + 1]))
            else:
                gbm.faces.new((v_bot[i + 1], v_top[i + 1], v_top[i], v_bot[i]))
        gbm.normal_update()
        gbm.to_mesh(gmesh)
        gbm.free()
        gobj.data.materials.append(navy_fascia)

    # 4. Iconic Raised Bi-Fold Hangar Door Canopy (tilted outward at top of the 26m bay opening!)
    add_box("FrontFasciaHeader", (-11.9, 0, 8.2), (0.65, 26.8, 1.25), navy_fascia, bevel=0.04)
    add_box("FrontGoldBand", (-12.26, 0, 8.2), (0.12, 26.2, 0.24), gold_stripe)
    # Open bi-fold door upper leaf canted out as an awning over the apron (-X)
    add_box(
        "BiFoldDoorCanopy",
        (-13.6, 0, 7.65),
        (3.2, 25.4, 0.28),
        alum_wall,
        rot=(0.0, math.radians(-14.0), 0.0),
        bevel=0.03,
    )
    for dy in (-10.0, -5.0, 0.0, 5.0, 10.0):
        add_box(
            f"BiFoldRib_{dy}",
            (-13.6, dy, 7.5),
            (3.1, 0.18, 0.24),
            steel_dark,
            rot=(0.0, math.radians(-14.0), 0.0),
        )

    # 5. Rooftop Red Aviation Obstruction Beacons
    for rx in (-11.5, 11.5):
        add_cyl(f"RoofBeaconPost_{rx}", (rx, 0, crown_h + 0.6), 0.05, 0.85, steel_dark, verts=8)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.18, location=(rx, 0, crown_h + 1.1))
        b = bpy.context.active_object
        b.name = f"RoofBeacon_{rx}"
        b.data.materials.append(obs_red)

    export_glb("aviation_hangar.glb")


# ─── 3. EXECUTIVE BUSINESS JET (GULFSTREAM / CITATION CLASS) ─────────────────
def build_bizjet():
    clear_scene()
    hull_white = make_mat("Jet_WhiteGloss", (0.94, 0.95, 0.97), roughness=0.18, metallic=0.12, coat=0.85)
    livery_navy = make_mat("Jet_NavyLivery", (0.07, 0.15, 0.29), roughness=0.22, metallic=0.28, coat=0.7)
    livery_gold = make_mat("Jet_GoldStripe", (0.86, 0.66, 0.24), roughness=0.24, metallic=0.72)
    chrome = make_mat("Jet_Chrome", (0.86, 0.89, 0.92), roughness=0.14, metallic=0.95)
    titanium = make_mat("Jet_Titanium", (0.34, 0.37, 0.42), roughness=0.35, metallic=0.85)
    glass_dark = make_mat("Jet_GlassDark", (0.04, 0.07, 0.12), roughness=0.06, metallic=0.45, coat=0.95)
    rubber = make_mat("Jet_RubberTire", (0.07, 0.07, 0.08), roughness=0.85)
    nav_red = make_mat("Jet_NavRed", (1.0, 0.1, 0.08), roughness=0.2, emission=(1.0, 0.1, 0.08), emission_strength=3.0)
    nav_green = make_mat("Jet_NavGreen", (0.1, 1.0, 0.35), roughness=0.2, emission=(0.1, 1.0, 0.35), emission_strength=3.0)
    landing_w = make_mat("Jet_LandingWhite", (1.0, 0.98, 0.90), roughness=0.1, emission=(1.0, 0.98, 0.9), emission_strength=3.5)

    # Nose points +Y in Blender (-> -Z North in Three.js). Grounded at z = 0, cabin centerline at z = 2.05m.
    zc = 2.05
    # 1. Sculpted Lofted Aerodynamic Fuselage (y = -8.6 .. +8.8 -> 17.4m length)
    stations = [
        # (y, rx, rz, z_offset)
        (-8.6, 0.04, 0.05, 0.42),
        (-7.4, 0.36, 0.42, 0.28),
        (-5.6, 0.72, 0.78, 0.14),
        (-3.6, 0.98, 1.02, 0.04),
        (-1.5, 1.08, 1.12, 0.0),
        (2.8, 1.08, 1.12, 0.0),
        (5.0, 1.02, 1.05, -0.02),
        (6.4, 0.82, 0.78, -0.14),
        (7.6, 0.50, 0.46, -0.26),
        (8.45, 0.22, 0.20, -0.34),
        (8.85, 0.03, 0.03, -0.37),
    ]
    n_seg = 24
    rings = []
    for y, rx, rz, zo in stations:
        ring = []
        for i in range(n_seg):
            ang = (i / n_seg) * math.tau
            x = math.cos(ang) * rx
            z = zc + zo + math.sin(ang) * rz
            ring.append((x, y, z))
        rings.append(ring)
    make_loft_mesh("JetFuselage", rings, hull_white, cap_ends=True)

    # Belly fairing / wing-root canoe + navy & gold coastal cheatline bands
    add_box("WingRootFairing", (0, -0.2, zc - 0.88), (1.7, 5.2, 0.56), livery_navy, bevel=0.18, smooth=True)
    for side in (-1, 1):
        add_box(f"CheatNavy_{side}", (side * 1.07, 0.2, zc - 0.16), (0.06, 9.8, 0.28), livery_navy, bevel=0.02)
        add_box(f"CheatGold_{side}", (side * 1.08, 0.2, zc + 0.02), (0.05, 10.2, 0.10), livery_gold, bevel=0.01)
        # 6 iconic Gulfstream oval cabin porthole windows per side
        for wy in (3.6, 2.5, 1.4, 0.3, -0.8, -1.9):
            add_cyl(
                f"CabWin_{side}_{wy}",
                (side * 1.04, wy, zc + 0.28),
                0.24,
                0.12,
                glass_dark,
                rot=(0.0, math.pi * 0.5, 0.0),
                verts=14,
            )

    # Flush dark-tinted cockpit windshield panes
    add_box(
        "CockpitWindshield",
        (0, 6.25, zc + 0.30),
        (1.42, 1.38, 0.52),
        glass_dark,
        rot=(math.radians(24.0), 0.0, 0.0),
        bevel=0.14,
        smooth=True,
    )

    # 2. Swept Low-Mounted Main Wings + Blended Upturned Winglets + Nav Lights (16.8m span)
    for side in (-1, 1):
        # Lofted airfoil wing from root to tip
        wing_stations = [
            # (x, y_le, chord, thick, z)
            (side * 0.85, 1.55, 3.65, 0.42, zc - 0.72),
            (side * 3.80, 0.20, 2.45, 0.28, zc - 0.52),
            (side * 7.80, -1.55, 1.15, 0.15, zc - 0.26),
            (side * 8.35, -1.95, 0.75, 0.10, zc + 0.68),  # Blended upturned winglet!
        ]
        w_rings = []
        for wx, yle, ch, th, wz in wing_stations:
            # 8-point streamlined airfoil cross-section
            pts = [
                (wx, yle, wz),
                (wx, yle - ch * 0.22, wz + th * 0.55),
                (wx, yle - ch * 0.55, wz + th * 0.42),
                (wx, yle - ch, wz),
                (wx, yle - ch * 0.55, wz - th * 0.28),
                (wx, yle - ch * 0.22, wz - th * 0.36),
            ]
            if side < 0:
                pts = list(reversed(pts))
            w_rings.append(pts)
        make_loft_mesh(f"MainWing_{side}", w_rings, hull_white, cap_ends=True)
        # Navy winglet accent & wingtip nav light
        add_box(
            f"WingletAccent_{side}",
            (side * 8.15, -2.18, zc + 0.32),
            (0.14, 0.78, 0.82),
            livery_navy,
            rot=(math.radians(-18), side * math.radians(-18), 0),
            bevel=0.02,
        )
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.09, location=(side * 8.38, -1.98, zc + 0.72))
        nl = bpy.context.active_object
        nl.name = f"WingNav_{side}"
        nl.data.materials.append(nav_red if side < 0 else nav_green)
        # Wing-root landing light
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.10, location=(side * 1.45, 1.48, zc - 0.68))
        ll = bpy.context.active_object
        ll.name = f"LandingLight_{side}"
        ll.data.materials.append(landing_w)

    # 3. Rear-Mounted Twin Turbofan Engine Nacelles + Pylons
    for side in (-1, 1):
        ex = side * 1.62
        ey = -4.25
        ez = zc + 0.22
        add_box(f"EngPylon_{side}", (side * 1.08, ey + 0.1, ez - 0.05), (0.85, 1.45, 0.20), titanium, bevel=0.03)
        add_cyl(f"EngNacelle_{side}", (ex, ey, ez), 0.56, 2.75, hull_white, rot=(math.pi * 0.5, 0, 0), verts=22)
        add_cyl(f"EngIntakeLip_{side}", (ex, ey + 1.38, ez), 0.56, 0.26, chrome, rot=(math.pi * 0.5, 0, 0), verts=22)
        add_cyl(f"EngFanCore_{side}", (ex, ey + 1.24, ez), 0.48, 0.16, titanium, rot=(math.pi * 0.5, 0, 0), verts=18)
        add_cone(f"EngExhaust_{side}", (ex, ey - 1.56, ez), 0.44, 0.30, 0.55, titanium, rot=(math.pi * 0.5, 0, 0), verts=18)

    # 4. Swept T-Tail Vertical Fin & High Horizontal Stabilizer
    tail_rings = [
        [(0.18, -5.0, zc + 0.68), (0.0, -4.4, zc + 0.68), (-0.18, -5.0, zc + 0.68), (-0.12, -7.8, zc + 0.68), (0.0, -8.2, zc + 0.68), (0.12, -7.8, zc + 0.68)],
        [(0.11, -6.9, zc + 2.95), (0.0, -6.4, zc + 2.95), (-0.11, -6.9, zc + 2.95), (-0.08, -8.7, zc + 2.95), (0.0, -8.9, zc + 2.95), (0.08, -8.7, zc + 2.95)],
    ]
    make_loft_mesh("TailFin", tail_rings, livery_navy, cap_ends=True)
    # T-tail horizontal stabilizer wings
    for side in (-1, 1):
        ht_rings = [
            [(side * 0.08, -6.65, zc + 2.86), (side * 0.08, -7.4, zc + 2.96), (side * 0.08, -8.65, zc + 2.86), (side * 0.08, -7.4, zc + 2.78)],
            [(side * 2.85, -7.85, zc + 2.84), (side * 2.85, -8.3, zc + 2.90), (side * 2.85, -8.95, zc + 2.84), (side * 2.85, -8.3, zc + 2.80)],
        ]
        if side < 0:
            ht_rings = [list(reversed(r)) for r in ht_rings]
        make_loft_mesh(f"TailStab_{side}", ht_rings, hull_white, cap_ends=True)

    # 5. Tricycle Landing Gear (grounded at z = 0)
    # Nose gear at y = +5.9
    add_cyl("NoseStrut", (0, 5.9, 0.72), 0.075, 1.15, chrome, verts=12)
    for side in (-1, 1):
        add_cyl(f"NoseWheel_{side}", (side * 0.16, 5.9, 0.24), 0.24, 0.12, rubber, rot=(0, math.pi * 0.5, 0), verts=16)
    # Main dual-wheel bogies at x = ±1.85, y = -0.55
    for side in (-1, 1):
        add_cyl(f"MainStrut_{side}", (side * 1.85, -0.55, 0.85), 0.095, 1.25, chrome, verts=12)
        for ws in (-0.18, 0.18):
            add_cyl(
                f"MainWheel_{side}_{ws}",
                (side * 1.85 + ws, -0.55, 0.34),
                0.34,
                0.16,
                rubber,
                rot=(0, math.pi * 0.5, 0),
                verts=16,
            )

    export_glb("aviation_bizjet.glb")


# ─── 4. COASTAL CHARTER TWIN-TURBOPROP (KING AIR 350 CLASS) ──────────────────
def build_turboprop():
    clear_scene()
    hull_white = make_mat("Prop_WhiteGloss", (0.94, 0.95, 0.96), roughness=0.22, metallic=0.1, coat=0.75)
    teal_livery = make_mat("Prop_TealLivery", (0.06, 0.44, 0.50), roughness=0.28, metallic=0.22, coat=0.6)
    coral_stripe = make_mat("Prop_CoralStripe", (0.92, 0.42, 0.24), roughness=0.3, metallic=0.18)
    chrome = make_mat("Prop_Chrome", (0.86, 0.89, 0.92), roughness=0.15, metallic=0.95)
    blade_dark = make_mat("Prop_BladeDark", (0.10, 0.11, 0.13), roughness=0.35, metallic=0.45)
    glass_dark = make_mat("Prop_GlassDark", (0.04, 0.08, 0.14), roughness=0.07, metallic=0.4, coat=0.92)
    rubber = make_mat("Prop_Rubber", (0.07, 0.07, 0.08), roughness=0.85)

    zc = 1.78
    # 1. Fuselage (13.0m long: y = -6.6 .. +6.4)
    stations = [
        (-6.6, 0.05, 0.06, 0.32),
        (-5.2, 0.34, 0.42, 0.22),
        (-3.2, 0.68, 0.78, 0.08),
        (-1.4, 0.84, 0.92, 0.0),
        (2.4, 0.84, 0.92, 0.0),
        (3.8, 0.78, 0.82, -0.04),
        (4.8, 0.58, 0.54, -0.18),
        (5.9, 0.32, 0.30, -0.28),
        (6.4, 0.06, 0.06, -0.32),
    ]
    rings = []
    for y, rx, rz, zo in stations:
        rings.append([(math.cos(i / 20 * math.tau) * rx, y, zc + zo + math.sin(i / 20 * math.tau) * rz) for i in range(20)])
    make_loft_mesh("PropFuselage", rings, hull_white, cap_ends=True)

    # Coastal turquoise & coral livery stripes + 5 cabin windows per side
    for side in (-1, 1):
        add_box(f"PropTeal_{side}", (side * 0.83, -0.2, zc - 0.18), (0.05, 7.6, 0.24), teal_livery)
        add_box(f"PropCoral_{side}", (side * 0.84, -0.2, zc - 0.02), (0.04, 7.8, 0.08), coral_stripe)
        for wy in (2.2, 1.3, 0.4, -0.5, -1.4):
            add_box(f"PropWin_{side}_{wy}", (side * 0.82, wy, zc + 0.24), (0.08, 0.46, 0.38), glass_dark, bevel=0.05)

    add_box("PropCockpit", (0, 4.15, zc + 0.28), (1.18, 1.15, 0.46), glass_dark, rot=(math.radians(26), 0, 0), bevel=0.10, smooth=True)

    # 2. Straight Tapered Wings (14.6m span)
    for side in (-1, 1):
        w_stations = [
            (side * 0.65, 1.35, 2.35, 0.34, zc - 0.56),
            (side * 3.80, 1.05, 1.85, 0.25, zc - 0.40),
            (side * 7.25, 0.62, 1.05, 0.14, zc - 0.18),
        ]
        wr = []
        for wx, yle, ch, th, wz in w_stations:
            pts = [
                (wx, yle, wz),
                (wx, yle - ch * 0.25, wz + th * 0.55),
                (wx, yle - ch * 0.6, wz + th * 0.38),
                (wx, yle - ch, wz),
                (wx, yle - ch * 0.55, wz - th * 0.28),
                (wx, yle - ch * 0.22, wz - th * 0.34),
            ]
            if side < 0:
                pts = list(reversed(pts))
            wr.append(pts)
        make_loft_mesh(f"PropWing_{side}", wr, hull_white, cap_ends=True)

        # Twin Wing-Mounted Turboprop Nacelles + Chrome Spinners + 4-Blade Propellers!
        nx = side * 2.45
        ny = 0.85
        nz = zc - 0.36
        add_box(f"Nacelle_{side}", (nx, ny, nz), (0.72, 2.85, 0.72), hull_white, bevel=0.18, smooth=True)
        add_box(f"NacelleTrim_{side}", (nx, ny, nz - 0.22), (0.74, 2.45, 0.16), teal_livery)
        add_cone(f"Spinner_{side}", (nx, ny + 1.65, nz + 0.04), 0.24, 0.03, 0.52, chrome, rot=(-math.pi * 0.5, 0, 0), verts=16)
        for bi in range(4):
            bang = bi * (math.pi * 0.5) + 0.35
            bx = nx + math.cos(bang) * 0.62
            bz = nz + 0.04 + math.sin(bang) * 0.62
            add_box(
                f"PropBlade_{side}_{bi}",
                (bx, ny + 1.52, bz),
                (1.18, 0.04, 0.14),
                blade_dark,
                rot=(0.22, bang, 0.0),
                bevel=0.01,
            )

    # 3. T-Tail Empennage
    t_rings = [
        [(0.14, -4.1, zc + 0.52), (0.0, -3.7, zc + 0.52), (-0.14, -4.1, zc + 0.52), (-0.10, -6.2, zc + 0.52), (0.0, -6.4, zc + 0.52), (0.10, -6.2, zc + 0.52)],
        [(0.09, -5.2, zc + 2.35), (0.0, -4.9, zc + 2.35), (-0.09, -5.2, zc + 2.35), (-0.06, -6.6, zc + 2.35), (0.0, -6.75, zc + 2.35), (0.06, -6.6, zc + 2.35)],
    ]
    make_loft_mesh("PropTailFin", t_rings, teal_livery, cap_ends=True)
    add_box("PropTailStab", (0, -5.9, zc + 2.28), (4.6, 1.15, 0.14), hull_white, bevel=0.04, smooth=True)

    # 4. Tricycle Landing Gear (grounded at z = 0)
    add_cyl("PropNoseStrut", (0, 4.45, 0.62), 0.065, 1.02, chrome, verts=10)
    add_cyl("PropNoseWheel", (0, 4.45, 0.22), 0.22, 0.16, rubber, rot=(0, math.pi * 0.5, 0), verts=14)
    for side in (-1, 1):
        add_cyl(f"PropMainStrut_{side}", (side * 2.45, 0.1, 0.65), 0.08, 1.05, chrome, verts=10)
        add_cyl(f"PropMainWheel_{side}", (side * 2.45, 0.1, 0.28), 0.28, 0.22, rubber, rot=(0, math.pi * 0.5, 0), verts=14)

    export_glb("aviation_turboprop.glb")


# ─── 5. JET-A AIRPORT REFUELING TANKER TRUCK ─────────────────────────────────
def build_fuel_truck():
    clear_scene()
    white = make_mat("Fuel_White", (0.91, 0.92, 0.94), roughness=0.28, metallic=0.10, coat=0.55, srgb=True)
    navy = make_mat("Fuel_Navy", (0.08, 0.16, 0.30), roughness=0.34, metallic=0.18, coat=0.4, srgb=True)
    red_band = make_mat("Fuel_HazardRed", (0.76, 0.10, 0.12), roughness=0.32, coat=0.35, srgb=True)
    steel = make_mat("Fuel_Steel", (0.19, 0.22, 0.26), roughness=0.42, metallic=0.78, srgb=True)
    alum = make_mat("Fuel_Alum", (0.76, 0.80, 0.84), roughness=0.24, metallic=0.88, srgb=True)
    grille_dk = make_mat("Fuel_GrilleDark", (0.07, 0.08, 0.10), roughness=0.55, metallic=0.45, srgb=True)
    glass = make_mat("Fuel_Glass", (0.07, 0.11, 0.16), roughness=0.06, metallic=0.25, coat=0.95, srgb=True)
    rubber = make_mat("Fuel_Rubber", (0.06, 0.06, 0.07), roughness=0.88, srgb=True)
    hose_mat = make_mat("Fuel_Hose", (0.09, 0.09, 0.10), roughness=0.72, srgb=True)
    amber = make_mat("Fuel_Amber", (1.0, 0.62, 0.04), roughness=0.18, emission=(1.0, 0.60, 0.05), emission_strength=2.8, srgb=True)
    headlamp = make_mat("Fuel_Lamp", (0.98, 0.96, 0.90), roughness=0.12, emission=(0.98, 0.96, 0.90), emission_strength=1.8, srgb=True)
    taillamp = make_mat("Fuel_Tail", (0.92, 0.10, 0.08), roughness=0.18, emission=(0.90, 0.08, 0.06), emission_strength=1.4, srgb=True)

    # Heavy twin C-channel frame rails & fuel tank cradle saddle (y = -3.85 .. +3.95)
    for sx in (-0.52, 0.52):
        add_box(f"FrameRail_{sx}", (sx, 0.0, 0.62), (0.16, 7.65, 0.28), steel, bevel=0.02)
    add_box("CrossDeckFront", (0, 2.85, 0.72), (1.92, 1.85, 0.14), steel, bevel=0.02)
    for cy in (-3.2, -1.1, 1.0):
        add_box(f"TankSaddle_{cy}", (0, cy, 0.86), (1.42, 0.36, 0.28), steel, bevel=0.02)

    # Framed cab-over-engine aerodynamic nose with pillars, flush recessed glazing, slatted grille & headlamps
    add_box("CabLower", (0, 2.96, 1.12), (2.28, 1.88, 0.82), white, bevel=0.07, smooth=True)
    add_box("CabBellyTrim", (0, 2.96, 0.80), (2.30, 1.90, 0.16), navy, bevel=0.03)
    add_box("CabBackWall", (0, 2.16, 1.98), (2.26, 0.28, 1.04), white, bevel=0.06, smooth=True)
    add_box("CabRoof", (0, 2.94, 2.52), (2.22, 1.80, 0.20), white, bevel=0.07, smooth=True)
    # Recessed cabin interior backing + flush curved dark glass windshield & side door windows
    add_box("CabGlassCore", (0, 3.04, 1.96), (2.06, 1.56, 0.82), glass, bevel=0.04)
    add_box("CabWindshield", (0, 3.84, 1.96), (1.98, 0.12, 0.78), glass, rot=(math.radians(9), 0, 0), bevel=0.02)
    for side in (-1, 1):
        # A-pillars & B-pillars framing the glazing
        add_box(f"APillar_{side}", (side * 1.07, 3.74, 1.98), (0.11, 0.14, 0.96), white, rot=(math.radians(9), 0, 0), bevel=0.02)
        add_box(f"SideWinTrim_{side}", (side * 1.08, 2.94, 1.48), (0.10, 1.54, 0.06), grille_dk, bevel=0.01)
        add_box(f"DoorHandle_{side}", (side * 1.15, 2.52, 1.30), (0.04, 0.14, 0.04), steel, bevel=0.008)
        # Euro wing mirror assembly on arched bracket arms
        add_curve_tube(
            f"MirrorArm_{side}",
            [(side * 1.10, 3.62, 2.28), (side * 1.24, 3.68, 2.28), (side * 1.24, 3.68, 1.72), (side * 1.10, 3.62, 1.72)],
            0.016,
            steel,
            res=4,
        )
        add_box(f"MirrorHousing_{side}", (side * 1.26, 3.66, 2.00), (0.09, 0.16, 0.36), grille_dk, bevel=0.02)

    # Open recessed black radiator grille cavity + horizontal brushed chrome louvers + lamps
    add_box("GrilleRecess", (0, 3.88, 1.14), (1.58, 0.08, 0.44), grille_dk, bevel=0.015)
    add_box("GrilleSurround", (0, 3.87, 1.14), (1.66, 0.05, 0.50), alum, bevel=0.012)
    for gz in (1.02, 1.14, 1.26):
        add_box(f"GrilleSlat_{gz}", (0, 3.91, gz), (1.46, 0.03, 0.03), alum, bevel=0.006)
    add_box("CabBumper", (0, 3.95, 0.58), (2.34, 0.26, 0.28), steel, bevel=0.035)
    for side in (-1, 1):
        add_box(f"Headlamp_{side}", (side * 0.90, 3.92, 0.96), (0.28, 0.08, 0.16), headlamp, bevel=0.015)
        add_box(f"Signal_{side}", (side * 0.90, 3.92, 1.12), (0.28, 0.08, 0.08), amber, bevel=0.01)
        add_box(f"CabStep_{side}", (side * 1.10, 2.86, 0.52), (0.20, 0.56, 0.06), alum, bevel=0.01)
    # Cab roof air deflector visor & amber beacon lightbar
    add_box("SunVisor", (0, 3.84, 2.48), (2.14, 0.18, 0.10), navy, rot=(math.radians(-18), 0, 0), bevel=0.02)
    add_box("BeaconBase", (0, 3.22, 2.64), (0.64, 0.20, 0.06), steel, bevel=0.01)
    add_box("BeaconLens", (0, 3.22, 2.71), (0.58, 0.16, 0.09), amber, bevel=0.02)

    # Pumping & Hose Reel Control Module between cab and tanker (y = 1.40 .. 1.98)
    add_box("PumpModule", (0, 1.72, 1.38), (2.18, 0.62, 1.24), alum, bevel=0.035)
    for side in (-1, 1):
        add_box(f"PumpBayRecess_{side}", (side * 1.07, 1.72, 1.38), (0.06, 0.52, 0.96), grille_dk, bevel=0.01)
        add_cyl(f"HoseReel_{side}", (side * 0.88, 1.72, 1.54), 0.22, 0.24, hose_mat, rot=(0, math.pi * 0.5, 0), verts=16)
        add_box(f"GaugePanel_{side}", (side * 1.08, 1.54, 1.12), (0.04, 0.14, 0.22), white, bevel=0.005)
    add_cyl("FireExtinguisher", (-0.98, 2.02, 1.18), 0.085, 0.44, red_band, verts=12)

    # Smooth elliptical Jet-A fuel barrel (y = -3.72 .. +1.34) with dished bulkheads & ring stiffeners
    tank_pts = []
    segs_n = 28
    for si in range(segs_n):
        ang = (si / segs_n) * 2.0 * math.pi
        tank_pts.append((math.cos(ang) * 1.16, math.sin(ang) * 0.86 + 1.80))
    rings = []
    for y_pos, r_sc in [(-3.72, 0.55), (-3.58, 0.88), (-3.35, 1.0), (1.15, 1.0), (1.32, 0.88), (1.42, 0.55)]:
        rings.append([(x * r_sc, y_pos, 1.80 + (z - 1.80) * r_sc) for x, z in tank_pts])
    make_loft_mesh("FuelTankLoft", rings, white, cap_ends=True)

    # Circumferential hazard bands, stiffening ribs, roof perforated catwalk & safety rails
    for ry, mat_b, w_b in [(-3.0, red_band, 0.34), (-2.62, navy, 0.10), (0.55, red_band, 0.34), (0.93, navy, 0.10)]:
        band_ring = [
            [(x * 1.012, ry - w_b * 0.5, z) for x, z in tank_pts],
            [(x * 1.012, ry + w_b * 0.5, z) for x, z in tank_pts],
        ]
        make_loft_mesh(f"TankBand_{ry}", band_ring, mat_b, cap_ends=False)
    for rr in (-2.0, -0.8, 0.1):
        rib_ring = [
            [(x * 1.018, rr - 0.03, z) for x, z in tank_pts],
            [(x * 1.018, rr + 0.03, z) for x, z in tank_pts],
        ]
        make_loft_mesh(f"TankRib_{rr}", rib_ring, alum, cap_ends=False)

    add_box("TankCatwalk", (0, -1.10, 2.70), (0.86, 4.35, 0.07), alum, bevel=0.01)
    for dy in (-2.9, -1.1, 0.7):
        add_cyl(f"ManwayHatch_{dy}", (0, dy, 2.76), 0.26, 0.08, steel, verts=16)
    for sx in (-0.42, 0.42):
        add_curve_tube(
            f"TopSafetyRail_{sx}",
            [(sx, -3.20, 2.72), (sx, -3.20, 3.04), (sx, 1.02, 3.04), (sx, 1.02, 2.72)],
            0.018,
            alum,
            res=4,
        )

    # Rear safety underride bumper & tail lamps + curved side fender mudguards over tandem wheels
    add_box("RearCrashBar", (0, -3.92, 0.48), (2.28, 0.16, 0.18), steel, bevel=0.02)
    for side in (-1, 1):
        add_box(f"TailLamp_{side}", (side * 0.88, -3.86, 0.66), (0.28, 0.06, 0.12), taillamp, bevel=0.01)
        add_box(f"TandemFender_{side}", (side * 1.06, -2.15, 0.96), (0.36, 2.38, 0.08), steel, bevel=0.02)
        add_box(f"RearMudflap_{side}", (side * 1.06, -3.32, 0.42), (0.34, 0.03, 0.56), rubber, bevel=0.005)
        add_box(f"FrontFender_{side}", (side * 1.10, 2.85, 0.94), (0.28, 1.04, 0.08), grille_dk, bevel=0.02)

    # 6 Heavy truck tires + aluminum dished rims & hub caps (grounded at z = 0)
    for wy in (2.85, -1.55, -2.75):
        w_thick = 0.28 if wy > 0 else 0.36
        for side in (-1, 1):
            add_cyl(f"Tire_{wy}_{side}", (side * 1.08, wy, 0.46), 0.46, w_thick, rubber, rot=(0, math.pi * 0.5, 0), verts=22)
            add_cyl(f"Rim_{wy}_{side}", (side * (1.08 + side * 0.05), wy, 0.46), 0.26, w_thick * 0.72, alum, rot=(0, math.pi * 0.5, 0), verts=16)
            add_cyl(f"Hub_{wy}_{side}", (side * (1.16 + side * 0.05), wy, 0.46), 0.10, 0.12, steel, rot=(0, math.pi * 0.5, 0), verts=12)

    export_glb("aviation_fuel_truck.glb")


# ─── 6. MOBILE PASSENGER BOARDING AIRSTAIRS ──────────────────────────────────
def build_boarding_stairs():
    clear_scene()
    white = make_mat("Stairs_White", (0.90, 0.92, 0.94), roughness=0.32, coat=0.35, srgb=True)
    navy = make_mat("Stairs_Navy", (0.08, 0.16, 0.30), roughness=0.38, metallic=0.22, srgb=True)
    alum = make_mat("Stairs_Alum", (0.76, 0.80, 0.84), roughness=0.24, metallic=0.88, srgb=True)
    steel = make_mat("Stairs_Steel", (0.17, 0.20, 0.24), roughness=0.44, metallic=0.76, srgb=True)
    yellow = make_mat("Stairs_Yellow", (0.94, 0.72, 0.10), roughness=0.36, srgb=True)
    rubber = make_mat("Stairs_Rubber", (0.06, 0.06, 0.07), roughness=0.88, srgb=True)

    # Towable wide chassis frame + 4 pneumatic tires + 4 hydraulic outrigger stabilizer jacks
    for sx in (-0.72, 0.72):
        add_box(f"ChassisRail_{sx}", (sx, 0.0, 0.34), (0.14, 4.15, 0.20), steel, bevel=0.02)
        for wy in (-1.55, 1.55):
            add_cyl(f"StairTire_{wy}_{sx}", (sx * 1.12, wy, 0.22), 0.22, 0.14, rubber, rot=(0, math.pi * 0.5, 0), verts=18)
            add_cyl(f"StairRim_{wy}_{sx}", (sx * 1.15, wy, 0.22), 0.11, 0.11, alum, rot=(0, math.pi * 0.5, 0), verts=12)
        for jy in (-1.92, 1.92):
            add_cyl(f"JackCol_{sx}_{jy}", (sx * 1.06, jy, 0.20), 0.045, 0.38, steel, verts=10)
            add_box(f"JackPad_{sx}_{jy}", (sx * 1.06, jy, 0.02), (0.18, 0.18, 0.04), yellow, bevel=0.008)
    add_box("ChassisDeckFront", (0, 1.45, 0.34), (1.36, 1.15, 0.14), steel, bevel=0.02)
    add_box("ChassisDeckRear", (0, -1.45, 0.34), (1.36, 1.05, 0.14), steel, bevel=0.02)

    # Tow bar A-frame at rear (-Y) with draw eye
    for sx in (-0.32, 0.32):
        add_box(f"TowArm_{sx}", (sx * 0.5, -2.55, 0.32), (0.07, 1.05, 0.07), yellow, rot=(0, 0, sx * 0.65), bevel=0.01)
    add_cyl("TowRing", (0, -3.05, 0.32), 0.08, 0.05, steel, verts=14)

    # 11 Corrugated aluminum non-slip steps rising smoothly from y=-1.82 (z=0.38) to y=+0.92 (z=2.14)
    y_bot, z_bot = -1.82, 0.38
    y_top, z_top = 0.92, 2.14
    n_steps = 11
    for i in range(n_steps):
        t = i / (n_steps - 1)
        sy = y_bot + t * (y_top - y_bot)
        sz = z_bot + t * (z_top - z_bot)
        add_box(f"Step_{i}", (0, sy, sz), (1.28, 0.28, 0.06), alum, bevel=0.008)
        add_box(f"StepNose_{i}", (0, sy - 0.13, sz + 0.024), (1.26, 0.032, 0.016), yellow, bevel=0.004)

    # Upper aircraft boarding landing (y = 0.92 .. 2.24) + yellow accordion fuselage bumper cushion (+Y)
    add_box("UpperDeck", (0, 1.58, 2.14), (1.50, 1.32, 0.14), alum, bevel=0.02)
    add_box("UpperDeckMat", (0, 1.58, 2.215), (1.32, 1.18, 0.02), rubber, bevel=0.005)
    add_box("FuselageBumper", (0, 2.29, 2.20), (1.56, 0.16, 0.24), rubber, bevel=0.04, smooth=True)
    add_box("BumperStripe", (0, 2.29, 2.20), (1.58, 0.12, 0.08), yellow, bevel=0.02)
    # Structural elevator column + diagonal scissors lift struts supporting upper deck
    for side in (-1, 1):
        add_box(f"DeckLiftPost_{side}", (side * 0.66, 1.58, 1.24), (0.14, 0.24, 1.78), steel, bevel=0.015)

    # Angled continuous side stringer aprons & mathematically aligned seamless curved stainless handrails!
    dx_stair = y_top - y_bot
    dz_stair = z_top - z_bot
    slope_len = math.hypot(dx_stair, dz_stair)
    slope_pitch = math.atan2(dz_stair, dx_stair)
    mid_y = (y_bot + y_top) * 0.5
    mid_z = (z_bot + z_top) * 0.5
    rail_h = 0.92

    for side in (-1, 1):
        px = side * 0.72
        # Continuous inclined white aluminum stringer skirt + Sol Coast navy livery band
        add_box(
            f"Stringer_{side}",
            (side * 0.69, mid_y, mid_z),
            (0.08, slope_len + 0.35, 0.68),
            white,
            rot=(slope_pitch, 0, 0),
            bevel=0.02,
        )
        add_box(
            f"StringerNavy_{side}",
            (side * 0.735, mid_y, mid_z + 0.04),
            (0.02, slope_len + 0.15, 0.18),
            navy,
            rot=(slope_pitch, 0, 0),
        )
        # Upper platform side skirt & navy accent
        add_box(f"DeckApron_{side}", (side * 0.70, 1.58, 2.14), (0.08, 1.32, 0.38), white, bevel=0.015)
        # Stanchion vertical balusters cleanly joining stringer/deck to continuous rail height
        for u in (0.0, 0.33, 0.67):
            sy = y_bot + u * dx_stair
            sz = z_bot + u * dz_stair
            add_cyl(f"BalusterS_{side}_{u:.1f}", (px, sy, sz + rail_h * 0.5), 0.022, rail_h, alum, verts=10)
        for py in (0.94, 1.56, 2.18):
            add_cyl(f"BalusterD_{side}_{py}", (px, py, z_top + rail_h * 0.5), 0.024, rail_h, alum, verts=10)
        # ONE continuous seamless stainless top handrail + mid-rail (NO disconnected segments!)
        add_curve_tube(
            f"ContinuousTopRail_{side}",
            [
                (px, y_bot, z_bot),
                (px, y_bot, z_bot + 0.15),
                (px, y_bot, z_bot + rail_h - 0.10),
                (px, y_bot, z_bot + rail_h),
                (px, y_bot + 0.15, z_bot + rail_h + 0.10),
                (px, mid_y, mid_z + rail_h),
                (px, y_top - 0.15, z_top + rail_h - 0.10),
                (px, y_top, z_top + rail_h),
                (px, y_top + 0.25, z_top + rail_h),
                (px, 1.56, z_top + rail_h),
                (px, 2.04, z_top + rail_h),
                (px, 2.18, z_top + rail_h),
                (px, 2.18, z_top + rail_h - 0.10),
                (px, 2.18, z_top + 0.15),
                (px, 2.18, z_top),
            ],
            0.028,
            alum,
            res=4,
        )
        add_curve_tube(
            f"ContinuousMidRail_{side}",
            [
                (px, y_bot, z_bot + rail_h * 0.50),
                (px, mid_y, mid_z + rail_h * 0.50),
                (px, y_top - 0.08, z_top + rail_h * 0.50),
                (px, y_top, z_top + rail_h * 0.50),
                (px, 1.56, z_top + rail_h * 0.50),
                (px, 2.18, z_top + rail_h * 0.50),
            ],
            0.016,
            alum,
            res=4,
        )

    export_glb("aviation_boarding_stairs.glb")


# ─── 7. AVIATION JET-A / 100LL FUEL FARM ─────────────────────────────────────
def build_fuel_farm():
    clear_scene()
    conc = make_mat("Farm_Concrete", (0.52, 0.55, 0.59), roughness=0.84)
    white = make_mat("Farm_TankWhite", (0.90, 0.92, 0.94), roughness=0.34, metallic=0.15)
    yellow = make_mat("Farm_SafetyYellow", (0.94, 0.74, 0.12), roughness=0.4)
    red_pipe = make_mat("Farm_RedPipe", (0.82, 0.14, 0.14), roughness=0.36, metallic=0.4)
    blue_pipe = make_mat("Farm_BluePipe", (0.14, 0.36, 0.76), roughness=0.36, metallic=0.4)
    steel = make_mat("Farm_Steel", (0.24, 0.27, 0.32), roughness=0.46, metallic=0.72)

    # Concrete secondary containment berm / dike (16m x 18m)
    add_box("DikeFloor", (0, 0, 0.15), (15.6, 17.6, 0.30), conc)
    for side in (-1, 1):
        add_box(f"DikeWallX_{side}", (side * 7.65, 0, 0.65), (0.42, 17.6, 1.10), conc, bevel=0.03)
        add_box(f"DikeWallY_{side}", (0, side * 8.65, 0.65), (15.6, 0.42, 1.10), conc, bevel=0.03)
        add_box(f"DikeCapX_{side}", (side * 7.65, 0, 1.24), (0.46, 17.6, 0.10), yellow)
        add_box(f"DikeCapY_{side}", (0, side * 8.65, 1.24), (15.6, 0.46, 0.10), yellow)

    # Twin massive horizontal cylindrical Jet-A & 100LL tanks (aligned along Y)
    for idx, tx in enumerate((-3.4, 3.4)):
        add_cyl(f"FuelTankCyl_{idx}", (tx, 0.5, 2.75), 1.85, 11.4, white, rot=(math.pi * 0.5, 0, 0), verts=24)
        # Hemispherical tank end caps
        for ey in (-5.2, 6.2):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=1.84, location=(tx, ey, 2.75))
            cap = bpy.context.active_object
            cap.name = f"TankCap_{idx}_{ey}"
            cap.scale = (1.0, 0.42, 1.0)
            bpy.ops.object.transform_apply(scale=True)
            set_smooth(cap)
            cap.data.materials.append(white)
        # Color-coded aviation fuel stripe (Black/Red Jet-A vs Blue 100LL)
        band_mat = red_pipe if idx == 0 else blue_pipe
        add_cyl(f"TankFuelBand_{idx}", (tx, 0.5, 2.75), 1.87, 0.85, band_mat, rot=(math.pi * 0.5, 0, 0), verts=24)
        # 3 concrete saddle cradles under each tank
        for cy in (-3.6, 0.5, 4.6):
            add_box(f"Cradle_{idx}_{cy}", (tx, cy, 1.05), (3.4, 0.65, 1.65), conc, bevel=0.04)

    # Elevated inspection catwalk bridge + pump manifold shelter at south (-Y)
    add_box("CatwalkBridge", (0, 0.5, 4.78), (9.2, 1.15, 0.14), steel)
    for py in (-0.02, 1.02):
        add_box(f"CatwalkRail_{py}", (0, py, 5.65), (9.2, 0.08, 0.08), yellow)
    add_box("PumpShelterRoof", (0, -6.4, 2.95), (6.4, 2.8, 0.18), steel)
    for px in (-2.9, 2.9):
        for py in (-7.5, -5.3):
            add_cyl(f"PumpPost_{px}_{py}", (px, py, 1.55), 0.08, 2.8, steel, verts=8)
    add_cyl("ManifoldRed", (-1.2, -5.8, 1.1), 0.14, 3.2, red_pipe, rot=(0, math.pi * 0.5, 0), verts=10)
    add_cyl("ManifoldBlue", (1.2, -5.8, 1.45), 0.14, 3.2, blue_pipe, rot=(0, math.pi * 0.5, 0), verts=10)

    export_glb("aviation_fuel_farm.glb")


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    builders = {
        "atc_tower": build_atc_tower,
        "hangar": build_hangar,
        "bizjet": build_bizjet,
        "turboprop": build_turboprop,
        "fuel_truck": build_fuel_truck,
        "boarding_stairs": build_boarding_stairs,
        "fuel_farm": build_fuel_farm,
    }
    targets = argv if argv else list(builders.keys())
    for key in targets:
        if key in builders:
            builders[key]()
    print(f"[blender-airport] Generated {len(targets)} airport GLB(s) successfully!")
