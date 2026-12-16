"""
Generates 11 bespoke, high-detail Blender 4.0+ Major International Airport & Walkable Terminal GLBs for Sol Coast:
  Outdoor Major-Airport Assets:
    1. aviation_airliner.glb        — 42m Wide-Body Commercial Airliner (Boeing 787 / A350 class) with raked wingtips & twin turbofans
    2. aviation_jetbridge.glb       — 22m Elevated Glass Passenger Boarding Jetbridge (Jetway) with steel drive column & accordion hood
    3. aviation_pushback_tug.glb    — Wide-Body Aircraft Pushback Tractor + Towbar & Loaded Baggage Dolly
  Indoor Walkable Terminal Assets:
    4. airport_checkin_desk.glb     — Dual-Station Airline Check-In Counter Island with bag belt, monitors & canopy
    5. airport_tsa_scanner.glb      — TSA X-Ray Baggage Screening Tunnel with stainless roller conveyors, bins & monitor
    6. airport_metal_detector.glb   — TSA Walk-Through Security Metal Detector Archway with status LEDs
    7. airport_baggage_carousel.glb — 10.5m Oval Baggage Claim Carousel loaded with colorful hard-shell suitcases
    8. airport_gate_seating.glb     — Linked 5-Seat Brushed-Aluminum & Navy Leather Airport Gate Waiting Row
    9. airport_gate_podium.glb      — Airline Boarding Gate Podium with boarding-pass scanner & overhead gate display
   10. airport_fids_board.glb       — Grand Illuminated Departures / Arrivals Flight Information Display Bank (FIDS)
   11. airport_stanchion.glb        — Chrome Retractable-Belt Airport Queue Stanchion Segment

Run:
  blender --background --python scripts/generate-blender-airport-terminal.py
  node scripts/compress-props.mjs public/assets/props/aviation_airliner.glb public/assets/props/aviation_jetbridge.glb public/assets/props/aviation_pushback_tug.glb public/assets/props/airport_*.glb
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector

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


def add_bevel(obj, width=0.02, segments=2):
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


def add_cyl(name, loc, radius, depth, mat, rot=(0.0, 0.0, 0.0), verts=18, smooth=True):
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


def make_loft(name, rings, mat, cap_ends=True):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    bm_rings = [[bm.verts.new(p) for p in ring] for ring in rings]
    n_seg = len(bm_rings[0])
    for r in range(len(bm_rings) - 1):
        r0, r1 = bm_rings[r], bm_rings[r + 1]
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
    print(f"[blender-terminal] exported {filename} ({sz:.1f} KB)")


# ─── 1. WIDE-BODY COMMERCIAL AIRLINER (BOEING 787 / A350 CLASS — 42m x 44m) ──
def build_airliner():
    clear_scene()
    hull_white = make_mat("Airliner_White", (0.95, 0.96, 0.98), roughness=0.18, metallic=0.12, coat=0.85)
    belly_grey = make_mat("Airliner_BellyGrey", (0.74, 0.78, 0.83), roughness=0.28, metallic=0.35)
    navy = make_mat("Airliner_Navy", (0.06, 0.16, 0.34), roughness=0.24, metallic=0.25, coat=0.72)
    teal = make_mat("Airliner_Teal", (0.08, 0.56, 0.64), roughness=0.26, metallic=0.22, coat=0.65)
    coral_gold = make_mat("Airliner_Gold", (0.92, 0.62, 0.18), roughness=0.26, metallic=0.65)
    chrome = make_mat("Airliner_Chrome", (0.86, 0.89, 0.93), roughness=0.14, metallic=0.95)
    titanium = make_mat("Airliner_Titanium", (0.28, 0.31, 0.36), roughness=0.36, metallic=0.85)
    glass = make_mat("Airliner_Glass", (0.04, 0.07, 0.12), roughness=0.06, metallic=0.45, coat=0.95)
    rubber = make_mat("Airliner_Rubber", (0.07, 0.07, 0.08), roughness=0.88)
    nav_r = make_mat("Airliner_NavRed", (1.0, 0.1, 0.08), roughness=0.2, emission=(1.0, 0.1, 0.08), emission_strength=3.0)
    nav_g = make_mat("Airliner_NavGreen", (0.1, 1.0, 0.35), roughness=0.2, emission=(0.1, 1.0, 0.35), emission_strength=3.0)

    # Nose points +Y in Blender (-> -Z in Three.js). Fuselage length 42m (y = -21 .. +21), centerline z = 4.65m!
    zc = 4.65
    stations = [
        (-21.2, 0.12, 0.14, 1.15),
        (-19.2, 0.78, 0.90, 0.85),
        (-16.0, 1.65, 1.82, 0.45),
        (-12.0, 2.35, 2.52, 0.12),
        (-7.0, 2.68, 2.82, 0.0),
        (11.5, 2.68, 2.82, 0.0),
        (15.2, 2.48, 2.58, -0.08),
        (17.8, 1.88, 1.85, -0.32),
        (19.6, 1.15, 1.05, -0.58),
        (20.7, 0.52, 0.46, -0.76),
        (21.2, 0.06, 0.06, -0.82),
    ]
    n_seg = 24
    rings = []
    for y, rx, rz, zo in stations:
        rings.append([(math.cos(i / n_seg * math.tau) * rx, y, zc + zo + math.sin(i / n_seg * math.tau) * rz) for i in range(n_seg)])
    make_loft("AirlinerFuselage", rings, hull_white, cap_ends=True)

    # Wing-root belly canoe fairing & bold coastal cheatline livery
    add_box("BellyCanoe", (0, -0.8, zc - 2.25), (4.6, 13.5, 1.35), belly_grey, bevel=0.45, smooth=True)
    for side in (-1, 1):
        add_box(f"LiveryNavy_{side}", (side * 2.64, 0.5, zc - 0.55), (0.10, 27.5, 0.65), navy, bevel=0.03)
        add_box(f"LiveryTeal_{side}", (side * 2.66, 0.5, zc - 0.10), (0.08, 28.0, 0.28), teal)
        add_box(f"LiveryGold_{side}", (side * 2.67, 0.5, zc + 0.10), (0.07, 28.2, 0.12), coral_gold)
        # Forward L1 & mid L2 cabin door outlines + cabin window strip (24 windows per side!)
        for dy in (14.2, 5.2, -9.2):
            add_box(f"CabinDoor_{side}_{dy}", (side * 2.66, dy, zc + 0.35), (0.08, 1.05, 1.85), belly_grey, bevel=0.04)
        for wi in range(22):
            wy = 12.6 - wi * 1.12
            if abs(wy - 5.2) < 0.85:
                continue
            add_box(f"CabWin_{side}_{wi}", (side * 2.64, wy, zc + 0.72), (0.10, 0.38, 0.54), glass, bevel=0.06)

    # Sleek Dreamliner 6-pane wrap-around cockpit windshield
    add_box("CockpitGlass", (0, 17.5, zc + 0.65), (3.15, 2.25, 0.95), glass, rot=(math.radians(22), 0, 0), bevel=0.22, smooth=True)

    # 2. Swept High-Aspect Supercritical Wings with Graceful Raked Wingtips (44m wingspan!)
    for side in (-1, 1):
        w_stations = [
            (side * 2.2, 5.2, 10.6, 1.15, zc - 1.55),
            (side * 8.5, 1.8, 7.2, 0.72, zc - 0.95),
            (side * 16.5, -2.8, 4.1, 0.40, zc - 0.15),
            (side * 21.8, -6.5, 1.9, 0.22, zc + 0.85),
            (side * 22.8, -7.8, 0.8, 0.12, zc + 1.55),  # Swept raked Dreamliner tip!
        ]
        wr = []
        for wx, yle, ch, th, wz in w_stations:
            pts = [
                (wx, yle, wz),
                (wx, yle - ch * 0.22, wz + th * 0.55),
                (wx, yle - ch * 0.58, wz + th * 0.38),
                (wx, yle - ch, wz),
                (wx, yle - ch * 0.55, wz - th * 0.28),
                (wx, yle - ch * 0.22, wz - th * 0.35),
            ]
            if side < 0:
                pts = list(reversed(pts))
            wr.append(pts)
        make_loft(f"AirlinerWing_{side}", wr, hull_white, cap_ends=True)

        # Wingtip nav light
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.16, location=(side * 22.85, -7.85, zc + 1.58))
        nl = bpy.context.active_object
        nl.name = f"AirlinerNav_{side}"
        nl.data.materials.append(nav_r if side < 0 else nav_g)

        # Massive Underwing High-Bypass Turbofan Engine Nacelle + Pylon (GE90 / GEnx scale!)
        ex = side * 7.6
        ey = 2.6
        ez = zc - 2.32
        add_box(f"EngPylon_{side}", (ex, ey - 1.0, ez + 1.25), (0.62, 4.4, 1.4), belly_grey, bevel=0.08)
        add_cyl(f"EngCowling_{side}", (ex, ey, ez), 1.48, 4.85, navy, rot=(math.pi * 0.5, 0, 0), verts=24)
        add_cyl(f"EngIntakeRing_{side}", (ex, ey + 2.42, ez), 1.49, 0.52, chrome, rot=(math.pi * 0.5, 0, 0), verts=24)
        add_cyl(f"EngFanDisk_{side}", (ex, ey + 2.05, ez), 1.34, 0.18, titanium, rot=(math.pi * 0.5, 0, 0), verts=20)
        add_cone(f"EngSpinner_{side}", (ex, ey + 2.35, ez), 0.32, 0.04, 0.65, chrome, rot=(-math.pi * 0.5, 0, 0), verts=14)
        add_cone(f"EngExhaustCore_{side}", (ex, ey - 2.85, ez), 1.15, 0.78, 1.45, titanium, rot=(math.pi * 0.5, 0, 0), verts=20)

    # 3. Towering Swept Vertical Tail Fin (Sol Coast Navy & Turquoise Wave Livery!) + Horizontal Stabilizers
    t_rings = [
        [(0.38, -11.8, zc + 1.85), (0.0, -10.8, zc + 1.85), (-0.38, -11.8, zc + 1.85), (-0.24, -19.8, zc + 1.85), (0.0, -20.5, zc + 1.85), (0.24, -19.8, zc + 1.85)],
        [(0.20, -17.6, zc + 8.15), (0.0, -16.9, zc + 8.15), (-0.20, -17.6, zc + 8.15), (-0.12, -21.0, zc + 8.15), (0.0, -21.4, zc + 8.15), (0.12, -21.0, zc + 8.15)],
    ]
    make_loft("AirlinerTailFin", t_rings, navy, cap_ends=True)
    # Tail accent stripe
    add_box("TailTealBand", (0, -17.2, zc + 4.9), (0.46, 5.2, 1.15), teal, rot=(math.radians(38), 0, 0))
    add_box("TailGoldBand", (0, -17.8, zc + 5.7), (0.44, 4.6, 0.42), coral_gold, rot=(math.radians(38), 0, 0))

    for side in (-1, 1):
        ht = [
            [(side * 0.5, -14.8, zc + 1.05), (side * 0.5, -16.8, zc + 1.25), (side * 0.5, -20.2, zc + 1.05), (side * 0.5, -16.8, zc + 0.88)],
            [(side * 8.4, -19.2, zc + 1.75), (side * 8.4, -20.0, zc + 1.85), (side * 8.4, -21.6, zc + 1.75), (side * 8.4, -20.0, zc + 1.66)],
        ]
        if side < 0:
            ht = [list(reversed(r)) for r in ht]
        make_loft(f"AirlinerHStab_{side}", ht, hull_white, cap_ends=True)

    # 4. Heavy Wide-Body Tricycle Landing Gear (grounded cleanly at z = 0!)
    add_cyl("NoseGearStrut", (0, 15.6, 1.65), 0.18, 2.55, chrome, verts=12)
    for ws in (-0.34, 0.34):
        add_cyl(f"NoseTire_{ws}", (ws, 15.6, 0.52), 0.52, 0.28, rubber, rot=(0, math.pi * 0.5, 0), verts=16)
    for side in (-1, 1):
        add_cyl(f"MainGearStrut_{side}", (side * 4.4, -1.6, 1.95), 0.24, 2.9, chrome, verts=12)
        add_box(f"MainBogieBeam_{side}", (side * 4.4, -1.6, 0.68), (0.36, 2.4, 0.28), titanium)
        for ty in (-0.95, 0.95):
            for ws in (-0.42, 0.42):
                add_cyl(f"MainTire_{side}_{ty}_{ws}", (side * 4.4 + ws, -1.6 + ty, 0.68), 0.68, 0.34, rubber, rot=(0, math.pi * 0.5, 0), verts=16)

    export_glb("aviation_airliner.glb")


# ─── 2. ELEVATED GLASS PASSENGER JETBRIDGE (JETWAY — 22m LONG, 5.2m DECK) ────
def build_jetbridge():
    clear_scene()
    alum = make_mat("Jetway_Alum", (0.82, 0.85, 0.89), roughness=0.35, metallic=0.62)
    steel = make_mat("Jetway_Steel", (0.20, 0.24, 0.30), roughness=0.45, metallic=0.72)
    navy = make_mat("Jetway_Navy", (0.08, 0.18, 0.34), roughness=0.38, metallic=0.28)
    glass = make_mat("Jetway_Glass", (0.14, 0.32, 0.38), roughness=0.10, metallic=0.35, coat=0.9)
    yellow = make_mat("Jetway_Yellow", (0.94, 0.74, 0.12), roughness=0.4)
    rubber = make_mat("Jetway_Rubber", (0.08, 0.08, 0.09), roughness=0.9)

    # Runs along X: X = 0 attaches to Terminal Level 2 west wall; extends WEST to X = -22m (aircraft L1 door!)
    deck_z = 5.05
    # 1. Terminal Rotunda Pivot Collar & Fixed Support Column at X = -1.2
    add_cyl("RotundaDrum", (-1.2, 0, deck_z + 1.45), 2.1, 3.1, alum, verts=18)
    add_cyl("RotundaRoof", (-1.2, 0, deck_z + 3.05), 2.25, 0.28, navy, verts=18)
    add_cyl("RotundaColumn", (-1.2, 0, deck_z * 0.5), 0.68, deck_z, steel, verts=14)
    add_cyl("RotundaBase", (-1.2, 0, 0.22), 1.15, 0.44, yellow, verts=14)

    # 2. Telescopic Glass-Walled Passenger Tunnel (X = -2.2 .. -19.8 -> 17.6m span!)
    add_box("TunnelFloor", (-11.0, 0, deck_z + 0.16), (17.8, 2.85, 0.32), steel, bevel=0.03)
    add_box("TunnelRoof", (-11.0, 0, deck_z + 2.95), (17.8, 2.95, 0.32), alum, bevel=0.04)
    add_box("TunnelFasciaN", (-11.0, 1.48, deck_z + 2.92), (17.6, 0.08, 0.36), navy)
    add_box("TunnelFasciaS", (-11.0, -1.48, deck_z + 2.92), (17.6, 0.08, 0.36), navy)
    # Panoramic side glass + lower kick panel + structural aluminum frame ribs
    for side in (-1, 1):
        add_box(f"TunnelKick_{side}", (-11.0, side * 1.38, deck_z + 0.68), (17.6, 0.14, 0.78), alum)
        add_box(f"TunnelGlass_{side}", (-11.0, side * 1.36, deck_z + 1.92), (17.4, 0.08, 1.75), glass)
    for rx in (-3.2, -6.2, -9.2, -12.2, -15.2, -18.2):
        add_box(f"TunnelRib_{rx}", (rx, 0, deck_z + 1.56), (0.22, 3.02, 2.92), steel)

    # 3. Motorized Wheeled Bogie Drive Column at X = -17.5 (grounded cleanly at z = 0!)
    add_box("DriveYoke", (-17.5, 0, deck_z - 0.15), (1.4, 3.55, 0.42), steel, bevel=0.04)
    for side in (-1, 1):
        add_cyl(f"DriveLeg_{side}", (-17.5, side * 1.55, (deck_z - 0.4) * 0.5 + 0.55), 0.24, deck_z - 0.9, steel, verts=12)
    add_box("DriveAxle", (-17.5, 0, 0.72), (1.15, 3.65, 0.48), yellow, bevel=0.04)
    for side in (-1, 1):
        add_cyl(f"DriveWheel_{side}", (-17.5, side * 1.65, 0.62), 0.62, 0.44, rubber, rot=(math.pi * 0.5, 0, 0), verts=16)

    # 4. Aircraft Docking Cab & Flexible Accordion Canopy Hood (X = -19.8 .. -22.2)
    add_cyl("DockCab", (-20.4, 0, deck_z + 1.48), 1.85, 3.0, alum, verts=16)
    add_box("AccordionHood", (-21.9, 0, deck_z + 1.48), (1.25, 2.45, 2.75), rubber, bevel=0.08)

    export_glb("aviation_jetbridge.glb")


# ─── 3. AIRCRAFT PUSHBACK TRACTOR & BAGGAGE DOLLY ────────────────────────────
def build_pushback_tug():
    clear_scene()
    yellow = make_mat("Tug_Yellow", (0.94, 0.72, 0.12), roughness=0.34, coat=0.45, srgb=True)
    steel = make_mat("Tug_Steel", (0.17, 0.20, 0.24), roughness=0.44, metallic=0.78, srgb=True)
    alum = make_mat("Tug_Alum", (0.74, 0.78, 0.82), roughness=0.28, metallic=0.86, srgb=True)
    red = make_mat("Tug_ClampRed", (0.80, 0.14, 0.12), roughness=0.35, srgb=True)
    glass = make_mat("Tug_Glass", (0.07, 0.11, 0.16), roughness=0.06, metallic=0.25, coat=0.92, srgb=True)
    rubber = make_mat("Tug_Rubber", (0.06, 0.06, 0.07), roughness=0.88, srgb=True)
    amber = make_mat("Tug_Amber", (1.0, 0.62, 0.04), roughness=0.18, emission=(1.0, 0.60, 0.05), emission_strength=2.8, srgb=True)
    lamp = make_mat("Tug_HeadLamp", (0.98, 0.96, 0.90), roughness=0.12, emission=(0.98, 0.96, 0.90), emission_strength=1.6, srgb=True)
    lug1 = make_mat("Tug_LugNavy", (0.10, 0.22, 0.44), roughness=0.36, metallic=0.15, srgb=True)
    lug2 = make_mat("Tug_LugBurg", (0.58, 0.12, 0.16), roughness=0.36, metallic=0.12, srgb=True)
    lug3 = make_mat("Tug_LugOlive", (0.24, 0.30, 0.18), roughness=0.78, srgb=True)
    carton = make_mat("Tug_Carton", (0.64, 0.48, 0.30), roughness=0.78, srgb=True)

    # Stepped low-profile pushback chassis & ballast cowls (y = +0.55 .. +5.05)
    add_box("TugBellyFrame", (0, 2.80, 0.56), (2.28, 4.35, 0.34), steel, bevel=0.03)
    add_box("TugDeckHoodF", (0, 4.32, 0.92), (2.36, 1.38, 0.44), yellow, bevel=0.07, smooth=True)
    add_box("TugDeckHoodR", (0, 1.32, 0.96), (2.36, 1.52, 0.52), yellow, bevel=0.07, smooth=True)
    add_box("TugCenterSideDeck", (0, 2.80, 0.88), (2.40, 1.65, 0.36), yellow, bevel=0.05)
    add_box("TugGrilleVentR", (0, 0.56, 0.94), (1.58, 0.05, 0.36), steel, bevel=0.01)
    add_box("TugHeadLampBar", (0, 5.02, 0.98), (1.72, 0.06, 0.12), steel, bevel=0.01)
    for sx in (-0.68, 0.68):
        add_box(f"TugSpotLamp_{sx}", (sx, 5.04, 0.98), (0.24, 0.04, 0.10), lamp, bevel=0.008)
    add_cyl("TugExhaust", (-0.82, 1.68, 1.48), 0.055, 0.68, alum, verts=12)

    # Framed open-view panoramic cab with thin steel mullions, recessed seat & amber beacon
    add_box("CabGlassCore", (0, 3.00, 1.46), (1.82, 1.44, 0.68), glass, bevel=0.04)
    add_box("CabRoof", (0, 2.98, 1.88), (1.96, 1.58, 0.10), yellow, bevel=0.03)
    for cx in (-0.90, 0.90):
        for cy in (2.26, 3.70):
            add_cyl(f"CabPost_{cx}_{cy}", (cx, cy, 1.44), 0.038, 0.84, steel, verts=10)
    add_box("CabDash", (0, 3.55, 1.24), (1.42, 0.24, 0.18), steel, bevel=0.01)
    add_cyl("TugBeacon", (0, 2.98, 2.02), 0.11, 0.16, amber, verts=14)

    # Heavy earthmover tractor wheels with yellow hubcaps
    for wy in (1.24, 4.30):
        for side in (-1, 1):
            add_cyl(f"TugTire_{wy}_{side}", (side * 1.10, wy, 0.48), 0.48, 0.34, rubber, rot=(0, math.pi * 0.5, 0), verts=22)
            add_cyl(f"TugRim_{wy}_{side}", (side * 1.18, wy, 0.48), 0.26, 0.24, yellow, rot=(0, math.pi * 0.5, 0), verts=14)
            add_cyl(f"TugHub_{wy}_{side}", (side * 1.25, wy, 0.48), 0.10, 0.12, steel, rot=(0, math.pi * 0.5, 0), verts=10)

    # A-frame steel aircraft nose-wheel bypass towbar + locking red hydraulic clamp head (y = 5.0 .. 6.85)
    for sx in (-0.28, 0.28):
        add_box(f"TowbarArm_{sx}", (sx * 0.5, 5.88, 0.42), (0.08, 1.78, 0.08), yellow, rot=(0, 0, -sx * 0.28), bevel=0.01)
    add_box("TowbarHead", (0, 6.72, 0.42), (0.34, 0.32, 0.20), red, bevel=0.02)

    # Linked Baggage Dolly Trailer with pipe-mesh end cages & detailed cargo (y = -3.85 .. -0.60)
    for sx in (-0.20, 0.20):
        add_box(f"DollyHitch_{sx}", (sx * 0.5, -0.05, 0.38), (0.06, 1.28, 0.06), steel, rot=(0, 0, sx * 0.45), bevel=0.008)
    add_box("DollyDeck", (0, -2.20, 0.46), (1.84, 3.12, 0.14), steel, bevel=0.02)
    add_box("DollyDeckTrimF", (0, -2.20, 0.54), (1.88, 3.14, 0.03), yellow, bevel=0.005)
    for ry in (-0.68, -3.72):
        add_curve_tube(
            f"DollyCageFrame_{ry}",
            [(-0.90, ry, 0.50), (-0.90, ry, 1.38), (0.90, ry, 1.38), (0.90, ry, 0.50)],
            0.024,
            yellow,
            res=4,
        )
        for bx in (-0.54, -0.18, 0.18, 0.54):
            add_cyl(f"CageBar_{ry}_{bx}", (bx, ry, 0.94), 0.014, 0.86, steel, verts=8)
    for wy in (-1.22, -3.18):
        for side in (-1, 1):
            add_cyl(f"DollyTire_{wy}_{side}", (side * 0.84, wy, 0.24), 0.24, 0.16, rubber, rot=(0, math.pi * 0.5, 0), verts=16)
            add_cyl(f"DollyRim_{wy}_{side}", (side * 0.88, wy, 0.24), 0.12, 0.12, alum, rot=(0, math.pi * 0.5, 0), verts=10)

    # Realistic cargo load: ribbed hardshell spinners (with zip bands), olive duffel barrel, cargo carton
    cargo_specs = [
        ("CaseNavy1", (-0.42, -1.35, 0.72), (0.64, 0.86, 0.32), lug1, 0.10),
        ("CaseBurg1", (0.38, -1.48, 0.72), (0.62, 0.82, 0.30), lug2, -0.14),
        ("CaseBurg2", (-0.36, -2.48, 0.71), (0.60, 0.78, 0.28), lug2, 0.06),
        ("FreightBox", (0.40, -2.56, 0.74), (0.62, 0.74, 0.36), carton, 0.18),
        ("CaseTop", (-0.08, -1.92, 1.04), (0.56, 0.76, 0.28), lug1, -0.09),
    ]
    for cname, cloc, cdim, cmat, cyaw in cargo_specs:
        add_box(cname, cloc, cdim, cmat, rot=(0, 0, cyaw), bevel=0.028)
        add_box(f"{cname}_Zip", cloc, (cdim[0] + 0.015, cdim[1] + 0.015, 0.03), steel, rot=(0, 0, cyaw), bevel=0.005)
    add_cyl("CargoDuffel", (0.18, -2.84, 1.08), 0.18, 0.68, lug3, rot=(0, math.pi * 0.5, 0.22), verts=16)

    export_glb("aviation_pushback_tug.glb")


# ─── 4. AIRLINE CHECK-IN COUNTER ISLAND (4.8m x 1.6m) ────────────────────────
def build_checkin_desk():
    clear_scene()
    corian = make_mat("Chk_CorianWhite", (0.93, 0.94, 0.95), roughness=0.24, coat=0.4)
    navy = make_mat("Chk_Navy", (0.08, 0.18, 0.34), roughness=0.38, metallic=0.22)
    alum = make_mat("Chk_Alum", (0.76, 0.80, 0.84), roughness=0.32, metallic=0.75)
    dark = make_mat("Chk_Dark", (0.14, 0.16, 0.20), roughness=0.65)
    screen = make_mat("Chk_Screen", (0.18, 0.72, 0.95), roughness=0.15, emission=(0.18, 0.72, 0.95), emission_strength=1.8)
    gold = make_mat("Chk_Gold", (0.90, 0.68, 0.22), roughness=0.3, metallic=0.7)

    # Dual-station curved desk front (width X = 4.6m, depth Y = 1.4m)
    add_box("DeskPlinth", (0, 0, 0.08), (4.5, 1.25, 0.16), dark)
    add_box("DeskFront", (0, 0.35, 0.58), (4.5, 0.58, 0.92), corian, bevel=0.04)
    add_box("DeskAccent", (0, 0.65, 0.56), (4.3, 0.06, 0.28), navy)
    add_box("DeskTop", (0, 0.25, 1.06), (4.65, 0.85, 0.08), corian, bevel=0.02)
    # Recessed black baggage weighing scales & rear conveyor belt
    for sx in (-1.45, 1.45):
        add_box(f"BagScale_{sx}", (sx, 0.35, 0.22), (0.85, 0.72, 0.12), dark)
    add_box("RearBagBelt", (0, -0.45, 0.42), (4.4, 0.55, 0.28), dark)
    # 2 Agent computer monitors
    for mx in (-1.05, 1.05):
        add_box(f"MonStand_{mx}", (mx, 0.12, 1.22), (0.12, 0.12, 0.24), alum)
        add_box(f"MonScreen_{mx}", (mx, 0.15, 1.42), (0.56, 0.06, 0.36), dark, bevel=0.01)
    # Overhead illuminated Airline Check-In Header Canopy (z = 2.65m)
    for px in (-2.1, 2.1):
        add_cyl(f"CanopyPole_{px}", (px, -0.35, 1.45), 0.065, 2.85, alum, verts=12)
    add_box("HeaderBeam", (0, -0.25, 2.82), (4.6, 0.42, 0.58), navy, bevel=0.03)
    add_box("HeaderGlow", (0, -0.02, 2.82), (4.2, 0.06, 0.34), screen)
    add_box("HeaderGold", (0, -0.02, 2.56), (4.4, 0.07, 0.07), gold)

    export_glb("airport_checkin_desk.glb")


# ─── 5. TSA X-RAY BAGGAGE SCREENING TUNNEL & ROLLER CONVEYOR ─────────────────
def build_tsa_scanner():
    clear_scene()
    slate = make_mat("TSA_SlateBlue", (0.18, 0.26, 0.38), roughness=0.40, metallic=0.24, srgb=True)
    body_w = make_mat("TSA_OffWhite", (0.86, 0.88, 0.91), roughness=0.34, srgb=True)
    steel = make_mat("TSA_Steel", (0.72, 0.76, 0.81), roughness=0.24, metallic=0.86, srgb=True)
    belt = make_mat("TSA_Belt", (0.08, 0.09, 0.11), roughness=0.86, srgb=True)
    tray = make_mat("TSA_TrayGrey", (0.40, 0.45, 0.52), roughness=0.48, srgb=True)
    red_btn = make_mat("TSA_EStop", (0.86, 0.12, 0.10), roughness=0.30, srgb=True)
    xray_scr = make_mat("TSA_XrayGlow", (0.14, 0.82, 0.76), roughness=0.15, emission=(0.14, 0.82, 0.76), emission_strength=1.7, srgb=True)
    amber = make_mat("TSA_Amber", (1.0, 0.64, 0.06), roughness=0.18, emission=(1.0, 0.64, 0.06), emission_strength=2.2, srgb=True)

    # Tapered Rapiscan X-ray tunnel housing along Y (4.48m total length)
    add_box("TunnelLower", (0, 0, 0.44), (1.16, 2.08, 0.88), slate, bevel=0.04)
    add_box("TunnelKickPlate", (0, 0, 0.06), (1.18, 2.10, 0.12), steel, bevel=0.01)
    # Tapered white upper shield shroud & chamfered steel portal frames
    shroud_rings = [
        [(-0.58, -0.88, 0.88), (0.58, -0.88, 0.88), (0.48, -0.78, 1.62), (-0.48, -0.78, 1.62)],
        [(-0.58, 0.88, 0.88), (0.58, 0.88, 0.88), (0.48, 0.78, 1.62), (-0.48, 0.78, 1.62)],
    ]
    make_loft("TunnelShroud", shroud_rings, body_w, cap_ends=True)
    for ly in (-0.89, 0.89):
        add_box(f"PortalCowlTop_{ly}", (0, ly, 1.38), (0.94, 0.07, 0.08), steel, bevel=0.012)
        for sx in (-0.45, 0.45):
            add_box(f"PortalCowlSide_{ly}_{sx}", (sx, ly, 1.12), (0.07, 0.07, 0.56), steel, bevel=0.01)
        # 7 Individual hanging black lead-vinyl curtain strips across portal opening
        for ci in range(7):
            cx = -0.34 + ci * 0.113
            add_box(f"LeadStrip_{ly}_{ci}", (cx, ly * 0.96, 1.12), (0.10, 0.016, 0.44), belt, bevel=0.002)
        # Emergency-stop red mushroom button & status plaque on tunnel cheek
        add_cyl(f"EStop_{ly}", (-0.58, ly * 0.76, 0.78), 0.032, 0.04, red_btn, rot=(0, math.pi * 0.5, 0), verts=12)

    # Intake & exit stainless roller tables with transverse spinning metal feed rollers & belt bed
    add_box("BeltTrack", (0, 0, 0.83), (0.78, 4.42, 0.08), belt, bevel=0.01)
    for ty in (-1.56, 1.56):
        add_box(f"TableTrayBed_{ty}", (0, ty, 0.77), (0.94, 1.24, 0.11), steel, bevel=0.015)
        for sx in (-0.44, 0.44):
            add_box(f"SideGuideRail_{ty}_{sx}", (sx, ty, 0.87), (0.035, 1.22, 0.08), steel, bevel=0.006)
        for lx in (-0.41, 0.41):
            add_cyl(f"Leg_{ty}_{lx}", (lx, ty + (0.44 if ty > 0 else -0.44), 0.39), 0.034, 0.76, steel, verts=10)
        for ri in range(6):
            ry_pos = (1.06 + ri * 0.21) * (1 if ty > 0 else -1)
            add_cyl(f"Roller_{ty}_{ri}", (0, ry_pos, 0.84), 0.022, 0.80, steel, rot=(0, math.pi * 0.5, 0), verts=10)

    # Molded gray TSA trays on intake & exit conveyor rollers
    for by in (-1.82, 1.54):
        add_box(f"TrayWall_{by}", (0, by, 0.93), (0.54, 0.40, 0.11), tray, bevel=0.015)
        add_box(f"TrayWell_{by}", (0, by, 0.98), (0.44, 0.30, 0.02), belt, bevel=0.004)

    # Overhead X-Ray status beacon bar + articulated dual-screen operator console on pivot arm
    add_cyl("XrayBeaconL", (-0.18, 0, 1.66), 0.045, 0.10, amber, verts=12)
    add_cyl("XrayBeaconR", (0.18, 0, 1.66), 0.045, 0.10, amber, verts=12)
    add_cyl("OpStand", (0.68, -0.35, 0.64), 0.038, 1.28, steel, verts=12)
    add_box("OpKeyboardDeck", (0.68, -0.32, 0.96), (0.42, 0.24, 0.04), slate, rot=(0, 0, 0.25), bevel=0.008)
    for mx, m_yaw in [(-0.18, 0.18), (0.18, 0.42)]:
        px = 0.68 + mx * 0.90
        py = -0.36 + mx * 0.35
        add_box(f"OpMon_{mx}", (px, py, 1.38), (0.34, 0.05, 0.26), slate, rot=(0, 0, m_yaw), bevel=0.012)
        add_box(f"OpScr_{mx}", (px - 0.01, py + 0.025, 1.38), (0.30, 0.015, 0.21), xray_scr, rot=(0, 0, m_yaw), bevel=0.003)

    export_glb("airport_tsa_scanner.glb")


# ─── 6. TSA WALK-THROUGH METAL DETECTOR ARCHWAY ──────────────────────────────
def build_metal_detector():
    clear_scene()
    panel = make_mat("MD_LightGrey", (0.82, 0.85, 0.88), roughness=0.4)
    dark = make_mat("MD_DarkTrim", (0.16, 0.19, 0.24), roughness=0.5)
    green = make_mat("MD_GreenLED", (0.12, 0.95, 0.42), roughness=0.2, emission=(0.12, 0.95, 0.42), emission_strength=2.4)

    for side in (-1, 1):
        add_box(f"MDPanel_{side}", (side * 0.50, 0, 1.12), (0.14, 0.68, 2.24), panel, bevel=0.02)
        add_box(f"MDBase_{side}", (side * 0.50, 0, 0.05), (0.22, 0.76, 0.10), dark)
        add_box(f"MDStrip_{side}", (side * 0.44, 0.35, 1.12), (0.04, 0.03, 1.85), green)
    add_box("MDHeader", (0, 0, 2.26), (1.16, 0.72, 0.26), dark, bevel=0.03)
    add_box("MDHeaderLED", (0, 0.37, 2.26), (0.78, 0.03, 0.09), green)

    export_glb("airport_metal_detector.glb")


# ─── 7. OVAL BAGGAGE CLAIM CAROUSEL LOADED WITH SUITCASES (10.5m x 4.2m) ─────
def build_baggage_carousel():
    clear_scene()
    steel = make_mat("Bag_Steel", (0.74, 0.78, 0.83), roughness=0.28, metallic=0.84)
    rubber = make_mat("Bag_BeltDark", (0.11, 0.12, 0.14), roughness=0.82)
    navy = make_mat("Bag_Navy", (0.09, 0.19, 0.35), roughness=0.38)
    gold = make_mat("Bag_Gold", (0.92, 0.72, 0.22), roughness=0.28, metallic=0.65)
    glow = make_mat("Bag_SignGlow", (0.96, 0.86, 0.42), roughness=0.2, emission=(0.96, 0.84, 0.38), emission_strength=1.6)
    lug_cols = [
        make_mat("Lug_Red", (0.78, 0.16, 0.18), roughness=0.38, coat=0.4),
        make_mat("Lug_Blue", (0.12, 0.30, 0.58), roughness=0.38, coat=0.4),
        make_mat("Lug_Teal", (0.10, 0.54, 0.52), roughness=0.38, coat=0.4),
        make_mat("Lug_Silver", (0.78, 0.81, 0.85), roughness=0.24, metallic=0.65),
        make_mat("Lug_Coral", (0.88, 0.42, 0.24), roughness=0.38, coat=0.4),
    ]

    # Oval carousel (X span = 10.4m, Y span = 4.0m)
    # Straight middle + 2 circular end caps!
    add_box("BeltMid", (0, 0, 0.38), (6.4, 3.9, 0.44), rubber, bevel=0.06)
    add_box("TrimMid", (0, 0, 0.14), (6.4, 4.05, 0.28), steel)
    for ex in (-3.2, 3.2):
        add_cyl(f"BeltEnd_{ex}", (ex, 0, 0.38), 1.95, 0.44, rubber, verts=22)
        add_cyl(f"TrimEnd_{ex}", (ex, 0, 0.14), 2.02, 0.28, steel, verts=22)

    # Raised central brushed-steel island & baggage chute housing + glowing carousel sign ring
    add_box("CenterIsland", (0, 0, 0.76), (5.8, 1.65, 0.56), steel, bevel=0.05)
    for ex in (-2.9, 2.9):
        add_cyl(f"IslandEnd_{ex}", (ex, 0, 0.76), 0.82, 0.56, steel, verts=18)
    add_box("ChuteHood", (0, 0, 1.55), (2.2, 1.45, 1.25), navy, bevel=0.06)
    add_cyl("SignColumn", (0, 0, 2.55), 0.16, 1.2, steel, verts=12)
    add_box("SignBox", (0, 0, 3.15), (3.4, 0.55, 0.52), navy, bevel=0.03)
    add_box("SignGlow", (0, 0, 3.15), (3.1, 0.60, 0.30), glow)
    add_box("SignGold", (0, 0, 2.90), (3.3, 0.58, 0.06), gold)

    # 10 colorful sculpted rolling suitcases resting cleanly on the oval conveyor belt!
    bag_spots = [
        (-4.2, 0.6, 0.4), (-3.8, -1.1, -0.5), (-2.1, 1.42, 0.08), (-0.6, 1.46, -0.12),
        (1.2, 1.42, 0.15), (2.7, 1.38, -0.2), (4.4, 0.2, 1.45), (3.6, -1.25, 0.65),
        (1.4, -1.44, -0.05), (-1.5, -1.42, 0.18),
    ]
    for i, (bx, by, rotz) in enumerate(bag_spots):
        w = 0.68 + (i % 3) * 0.12
        d = 0.46 + (i % 2) * 0.08
        h = 0.28 + (i % 3) * 0.05
        add_box(f"Suitcase_{i}", (bx, by, 0.60 + h * 0.5), (w, d, h), lug_cols[i % len(lug_cols)], rot=(0, 0, rotz), bevel=0.04)

    export_glb("airport_baggage_carousel.glb")


# ─── 8. LINKED 5-SEAT AIRPORT GATE WAITING BENCH ROW (3.4m x 0.85m) ──────────
def build_gate_seating():
    clear_scene()
    alum = make_mat("Seat_Alum", (0.76, 0.80, 0.85), roughness=0.28, metallic=0.84)
    leather = make_mat("Seat_NavyLeather", (0.10, 0.19, 0.32), roughness=0.48)
    dark = make_mat("Seat_Dark", (0.14, 0.16, 0.20), roughness=0.55)

    # Main horizontal aluminum structural beam + 3 leg frames
    add_box("SeatBeam", (0, 0, 0.36), (3.35, 0.12, 0.10), alum)
    for lx in (-1.45, 0.0, 1.45):
        add_box(f"SeatLeg_{lx}", (lx, 0, 0.19), (0.08, 0.62, 0.36), alum)
        add_box(f"SeatFoot_{lx}", (lx, 0, 0.03), (0.10, 0.72, 0.06), dark)
    # 5 contoured seats with backrests & chrome armrests
    for i in range(5):
        sx = -1.32 + i * 0.66
        add_box(f"Cushion_{i}", (sx, 0.04, 0.45), (0.54, 0.50, 0.09), leather, bevel=0.03)
        add_box(f"Backrest_{i}", (sx, -0.22, 0.76), (0.54, 0.09, 0.54), leather, rot=(math.radians(-12), 0, 0), bevel=0.03)
    for ai in range(6):
        ax = -1.65 + ai * 0.66
        add_box(f"Armrest_{ai}", (ax, 0.02, 0.62), (0.05, 0.44, 0.05), alum, bevel=0.01)

    export_glb("airport_gate_seating.glb")


# ─── 9. AIRLINE BOARDING GATE PODIUM & DISPLAY TOTEM ─────────────────────────
def build_gate_podium():
    clear_scene()
    navy = make_mat("Gate_Navy", (0.08, 0.18, 0.34), roughness=0.38, metallic=0.25)
    white = make_mat("Gate_White", (0.92, 0.93, 0.95), roughness=0.26)
    alum = make_mat("Gate_Alum", (0.76, 0.80, 0.84), roughness=0.3, metallic=0.8)
    screen = make_mat("Gate_Screen", (0.16, 0.78, 0.96), roughness=0.15, emission=(0.16, 0.78, 0.96), emission_strength=1.8)
    gold = make_mat("Gate_Gold", (0.92, 0.72, 0.22), roughness=0.28, metallic=0.68)

    add_box("PodiumBody", (0, 0, 0.55), (2.2, 0.85, 1.10), navy, bevel=0.04)
    add_box("PodiumTop", (0, 0, 1.12), (2.32, 0.95, 0.08), white, bevel=0.02)
    add_box("PodiumTrim", (0, 0.44, 0.86), (2.05, 0.04, 0.10), gold)
    # Boarding-pass optical scanner pedestal beside podium
    add_box("ScannerPost", (1.35, 0.05, 0.48), (0.32, 0.36, 0.96), alum, bevel=0.03)
    add_box("ScannerGlow", (1.35, 0.05, 0.98), (0.22, 0.22, 0.04), screen)
    # Tall back display totem rising behind agent desk
    add_box("GateTotem", (0, -0.38, 1.65), (1.75, 0.18, 2.30), navy, bevel=0.03)
    add_box("GateDisplay", (0, -0.27, 2.15), (1.48, 0.05, 0.92), screen)

    export_glb("airport_gate_podium.glb")


# ─── 10. GRAND ILLUMINATED DEPARTURES / ARRIVALS FIDS DISPLAY BANK ───────────
def build_fids_board():
    clear_scene()
    alum = make_mat("FIDS_Alum", (0.74, 0.78, 0.83), roughness=0.3, metallic=0.8)
    dark = make_mat("FIDS_Frame", (0.10, 0.13, 0.18), roughness=0.4)
    amber = make_mat("FIDS_Amber", (0.98, 0.76, 0.22), roughness=0.18, emission=(0.98, 0.76, 0.22), emission_strength=1.6)
    cyan = make_mat("FIDS_Cyan", (0.18, 0.82, 0.96), roughness=0.18, emission=(0.18, 0.82, 0.96), emission_strength=1.5)
    green = make_mat("FIDS_Green", (0.20, 0.90, 0.50), roughness=0.18, emission=(0.20, 0.90, 0.50), emission_strength=1.5)

    # Structural brushed-aluminum twin columns + base plinth
    add_box("FidsBase", (0, 0, 0.12), (4.6, 0.62, 0.24), dark, bevel=0.03)
    for px in (-2.05, 2.05):
        add_box(f"FidsCol_{px}", (px, 0, 1.65), (0.22, 0.28, 3.10), alum, bevel=0.02)
    add_box("FidsCabinet", (0, 0, 2.05), (4.35, 0.26, 1.85), dark, bevel=0.03)
    # 4 high-contrast LED flight schedule panels on both front & back faces!
    for side in (-1, 1):
        add_box(f"FidsHeader_{side}", (0, side * 0.14, 2.74), (4.05, 0.03, 0.24), amber)
        for ci, cx in enumerate((-1.45, -0.48, 0.48, 1.45)):
            add_box(f"FidsScreen_{side}_{ci}", (cx, side * 0.14, 1.92), (0.86, 0.03, 1.24), dark)
            # Crisp glowing flight schedule rows
            for ri in range(5):
                rz = 2.38 - ri * 0.23
                row_mat = green if (ri + ci) % 3 == 0 else cyan if (ri + ci) % 2 == 0 else amber
                add_box(f"FidsRow_{side}_{ci}_{ri}", (cx, side * 0.16, rz), (0.76, 0.02, 0.07), row_mat)

    export_glb("airport_fids_board.glb")


# ─── 11. CHROME RETRACTABLE-BELT AIRPORT QUEUE STANCHION SEGMENT ─────────────
def build_stanchion():
    clear_scene()
    chrome = make_mat("Stan_Chrome", (0.85, 0.88, 0.92), roughness=0.16, metallic=0.94)
    belt = make_mat("Stan_NavyBelt", (0.08, 0.18, 0.36), roughness=0.72)

    for sx in (-1.0, 1.0):
        add_cyl(f"StanBase_{sx}", (sx, 0, 0.025), 0.17, 0.05, chrome, verts=14)
        add_cyl(f"StanPost_{sx}", (sx, 0, 0.50), 0.032, 0.95, chrome, verts=12)
        add_cyl(f"StanCap_{sx}", (sx, 0, 0.96), 0.042, 0.08, chrome, verts=12)
    add_box("StanBelt", (0, 0, 0.90), (2.0, 0.015, 0.065), belt)

    export_glb("airport_stanchion.glb")


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    builders = {
        "airliner": build_airliner,
        "jetbridge": build_jetbridge,
        "pushback_tug": build_pushback_tug,
        "checkin_desk": build_checkin_desk,
        "tsa_scanner": build_tsa_scanner,
        "metal_detector": build_metal_detector,
        "baggage_carousel": build_baggage_carousel,
        "gate_seating": build_gate_seating,
        "gate_podium": build_gate_podium,
        "fids_board": build_fids_board,
        "stanchion": build_stanchion,
    }
    targets = argv if argv else list(builders.keys())
    for key in targets:
        if key in builders:
            builders[key]()
    print(f"[blender-terminal] Generated {len(targets)} major-airport & terminal GLB(s) successfully!")
