"""
Sol Coast International Airport (KSLC) — Realistic Multi-Silhouette Luggage Collection (Blender 4.0+)
Generates 12 genuinely distinct real-world airport luggage 3D models using canonical tintable materials
(`Luggage_Shell` & `Luggage_Accent`) so runtime real-world palettes yield 200+ authentic combinations:
  1. luggage_hardshell_ribbed.glb   — Rimowa-style vertical-ribbed aluminum/polycarb spinner carry-on
  2. luggage_hardshell_checked.glb  — Large 28" horizontal-grooved checked hardshell spinner
  3. luggage_softside_carryon.glb   — Ballistic-nylon 2-wheel roller with zippered front laptop pocket
  4. luggage_softside_checked.glb   — Tall 26" softside checked bag with twin pouches & compression straps
  5. luggage_duffel_wheeled.glb     — Sport/expedition wheeled rolling duffel with domed top & pull handle
  6. luggage_weekender_duffel.glb   — Classic leather/canvas weekender duffel with arched handles & straps
  7. luggage_trunk_vintage.glb      — Tall luxury expedition trunk spinner with corner caps & leather belts
  8. luggage_pilot_case.glb         — Wide-body rolling pilot/business catalog flight case
  9. luggage_backpack_roller.glb    — Convertible hybrid travel backpack-roller with front organizer
 10. luggage_garment_roller.glb     — Slim tall rolling business suit/garment carrier
 11. luggage_stacked_set.glb        — Spinner carry-on topped with matching personal-item vanity/tote bag!
 12. luggage_compact_dome.glb       — Modern curved-shell polycarbonate carry-on with contrast zip band

Also upgrades `airport_baggage_carousel.glb` so its 10 riding suitcases have realistic mixed silhouettes & colors!

Run headless:
  blender --background --python scripts/generate-blender-luggage.py
Then Draco-compress:
  node scripts/compress-props.mjs public/assets/props/luggage_*.glb public/assets/props/airport_baggage_carousel.glb
"""

import math
import os
import bpy
import bmesh

OUT_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "public", "assets", "props")
)
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.42, metallic=0.0, emission=None, emission_strength=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def make_luggage_mats(shell_rough=0.32, shell_metal=0.14):
    # Canonical white base for TintShell / TintAccent so runtime vertex/material color tinting is crisp & accurate!
    shell = make_mat("Luggage_Shell", (0.86, 0.88, 0.90), roughness=shell_rough, metallic=shell_metal)
    accent = make_mat("Luggage_Accent", (0.48, 0.50, 0.54), roughness=0.48, metallic=0.08)
    trim = make_mat("Luggage_Trim", (0.09, 0.10, 0.12), roughness=0.52, metallic=0.35)
    chrome = make_mat("Luggage_Chrome", (0.84, 0.86, 0.90), roughness=0.20, metallic=0.90)
    return shell, accent, trim, chrome


def add_box(name, loc, dim, mat, rot=(0, 0, 0), bevel=0.018):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = dim
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = min(bevel, min(dim) * 0.28)
        mod.segments = 2
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def add_cyl(name, loc, radius, depth, mat, rot=(0, 0, 0), verts=12):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def add_wheels(w, d, trim, count=4):
    xs = (-w * 0.36, w * 0.36)
    ys = (-d * 0.34, d * 0.34) if count == 4 else (d * 0.32,)
    for wx in xs:
        for wy in ys:
            add_cyl(f"Whl_{wx:.2f}_{wy:.2f}", (wx, wy, 0.036), 0.034, 0.028, trim, rot=(0, math.pi * 0.5, 0), verts=10)


def add_trolley_handle(top_z, handle_h, y_off, chrome, trim, width=0.18):
    mid_z = top_z + handle_h * 0.5
    for sx in (-width * 0.5, width * 0.5):
        add_cyl(f"Rail_{sx:.2f}", (sx, y_off, mid_z), 0.011, handle_h, chrome, verts=8)
    add_box("Grip", (0, y_off, top_z + handle_h + 0.015), (width + 0.035, 0.038, 0.036), trim, bevel=0.01)


def ground_and_export(filename):
    bpy.context.view_layer.update()
    min_z = 1e9
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        for v in obj.bound_box:
            wz = (obj.matrix_world @ bpy.context.scene.cursor.location.__class__(v)).z
            if wz < min_z:
                min_z = wz
    if min_z < 1e8 and abs(min_z) > 1e-4:
        for obj in bpy.data.objects:
            if obj.type == "MESH" and obj.parent is None:
                obj.location.z -= min_z

    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"Exported {filename} ({os.path.getsize(out_path) / 1024.0:.1f} KB)")


# 1. Rimowa-Style Vertical-Ribbed Spinner Carry-On
def build_1_hardshell_ribbed():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.24, 0.42)
    add_box("Body", (0, 0, 0.35), (0.40, 0.23, 0.56), shell, bevel=0.032)
    for rx in (-0.14, -0.07, 0.0, 0.07, 0.14):
        add_box(f"VRib_{rx:.2f}", (rx, 0, 0.35), (0.018, 0.246, 0.51), accent, bevel=0.004)
    # Metal corner bumpers
    for sx in (-0.185, 0.185):
        for sz in (0.10, 0.60):
            add_box(f"Corner_{sx}_{sz}", (sx, 0, sz), (0.055, 0.244, 0.065), chrome, bevel=0.01)
    add_box("MidFrame", (0, 0, 0.35), (0.41, 0.03, 0.57), chrome, bevel=0.005)
    add_wheels(0.40, 0.23, trim, 4)
    add_trolley_handle(0.63, 0.39, 0.04, chrome, trim)
    ground_and_export("luggage_hardshell_ribbed.glb")


# 2. Large 28" Horizontal-Grooved Checked Hardshell Spinner
def build_2_hardshell_checked():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.28, 0.16)
    add_box("Body", (0, 0, 0.44), (0.49, 0.29, 0.74), shell, bevel=0.045)
    for rz in (0.20, 0.34, 0.48, 0.62):
        add_box(f"HRib_{rz:.2f}", (0, 0, rz), (0.506, 0.304, 0.022), accent, bevel=0.005)
    add_box("ZipperBand", (0, 0, 0.44), (0.502, 0.028, 0.752), trim, bevel=0.004)
    add_box("SideHandle", (0.255, 0, 0.46), (0.028, 0.045, 0.18), trim, bevel=0.008)
    add_box("TSALock", (0.25, 0, 0.64), (0.025, 0.055, 0.07), chrome, bevel=0.006)
    add_wheels(0.49, 0.29, trim, 4)
    add_trolley_handle(0.81, 0.27, 0.06, chrome, trim, 0.20)
    ground_and_export("luggage_hardshell_checked.glb")


# 3. Softside Ballistic-Nylon 2-Wheel Carry-On with Laptop Pocket
def build_3_softside_carryon():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.76, 0.02)
    add_box("Body", (0, 0, 0.34), (0.39, 0.24, 0.55), shell, bevel=0.03)
    add_box("FrontPocket", (0, -0.135, 0.28), (0.33, 0.055, 0.34), accent, bevel=0.015)
    add_box("TopPocket", (0, -0.13, 0.52), (0.31, 0.045, 0.10), accent, bevel=0.012)
    add_box("ZipLine", (0, -0.162, 0.44), (0.30, 0.012, 0.014), chrome, bevel=0.002)
    add_box("TopWebHandle", (0, -0.02, 0.63), (0.16, 0.04, 0.03), trim, bevel=0.008)
    # Front kick stand + rear 2 wheels
    add_box("KickStand", (0, -0.09, 0.04), (0.24, 0.04, 0.06), trim, bevel=0.008)
    add_wheels(0.39, 0.24, trim, 2)
    add_trolley_handle(0.61, 0.40, 0.05, chrome, trim)
    ground_and_export("luggage_softside_carryon.glb")


# 4. Tall Softside Checked Bag with Twin Pouches & Compression Straps
def build_4_softside_checked():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.78, 0.02)
    add_box("Body", (0, 0, 0.43), (0.47, 0.28, 0.72), shell, bevel=0.035)
    add_box("LowerPouch", (0, -0.155, 0.27), (0.40, 0.06, 0.30), accent, bevel=0.016)
    add_box("UpperPouch", (0, -0.15, 0.58), (0.38, 0.055, 0.20), accent, bevel=0.015)
    for sz in (0.34, 0.54):
        add_box(f"Strap_{sz}", (0, 0, sz), (0.49, 0.31, 0.036), trim, bevel=0.006)
        add_box(f"Buckle_{sz}", (0, -0.16, sz), (0.06, 0.024, 0.048), chrome, bevel=0.005)
    add_wheels(0.47, 0.28, trim, 4)
    add_trolley_handle(0.79, 0.28, 0.06, chrome, trim, 0.20)
    ground_and_export("luggage_softside_checked.glb")


# 5. Wheeled Adventure / Sport Rolling Duffel
def build_5_duffel_wheeled():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.74, 0.04)
    # Armored rigid lower pan + rounded soft upper duffel bay
    add_box("LowerPan", (0, 0, 0.16), (0.36, 0.28, 0.20), trim, bevel=0.025)
    add_box("UpperBag", (0, 0, 0.44), (0.36, 0.26, 0.42), shell, bevel=0.055)
    add_box("SideStripe", (0, -0.135, 0.42), (0.32, 0.03, 0.30), accent, bevel=0.01)
    for sz in (0.34, 0.54):
        add_box(f"Cinch_{sz}", (0, 0, sz), (0.375, 0.275, 0.032), trim, bevel=0.005)
    add_wheels(0.36, 0.28, trim, 2)
    add_trolley_handle(0.65, 0.36, 0.05, chrome, trim, 0.16)
    ground_and_export("luggage_duffel_wheeled.glb")


# 6. Classic Leather / Canvas Weekender Duffel (Horizontal Barrel Profile)
def build_6_weekender_duffel():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.58, 0.06)
    add_cyl("Barrel", (0, 0, 0.18), 0.17, 0.54, shell, rot=(0, math.pi * 0.5, 0), verts=14)
    add_box("FlatBase", (0, 0, 0.045), (0.52, 0.26, 0.07), accent, bevel=0.015)
    for sx in (-0.15, 0.15):
        add_cyl(f"RingStrap_{sx}", (sx, 0, 0.18), 0.176, 0.036, accent, rot=(0, math.pi * 0.5, 0), verts=14)
    # Twin arched leather carry handles
    for sy in (-0.09, 0.09):
        add_box(f"HandleTop_{sy}", (0, sy, 0.42), (0.20, 0.024, 0.026), accent, bevel=0.006)
        for sx in (-0.10, 0.10):
            add_box(f"HandleLeg_{sy}_{sx}", (sx, sy, 0.35), (0.024, 0.022, 0.14), accent, bevel=0.005)
    add_box("BrassTag", (0.20, -0.14, 0.22), (0.05, 0.018, 0.07), chrome, bevel=0.004)
    ground_and_export("luggage_weekender_duffel.glb")


# 7. Tall Vintage Luxury Expedition Trunk Spinner (Boxy with Leather Belts)
def build_7_trunk_vintage():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.36, 0.12)
    add_box("TrunkBody", (0, 0, 0.44), (0.40, 0.34, 0.74), shell, bevel=0.02)
    # Reinforced leather corner caps & twin vertical straps
    for sx in (-0.19, 0.19):
        for sy in (-0.16, 0.16):
            for sz in (0.10, 0.78):
                add_box(f"Cap_{sx}_{sy}_{sz}", (sx, sy, sz), (0.06, 0.06, 0.07), accent, bevel=0.008)
    for sx in (-0.12, 0.12):
        add_box(f"Belt_{sx}", (sx, 0, 0.44), (0.042, 0.36, 0.755), accent, bevel=0.005)
        add_box(f"Clasp_{sx}", (sx, -0.185, 0.48), (0.052, 0.022, 0.052), chrome, bevel=0.004)
    add_wheels(0.40, 0.34, trim, 4)
    add_trolley_handle(0.81, 0.26, 0.08, chrome, accent, 0.18)
    ground_and_export("luggage_trunk_vintage.glb")


# 8. Wide-Body Rolling Pilot / Business Flight Case
def build_8_pilot_case():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.42, 0.12)
    add_box("CaseBody", (0, 0, 0.25), (0.48, 0.24, 0.38), shell, bevel=0.022)
    add_box("TopFlap", (0, 0, 0.44), (0.49, 0.25, 0.05), accent, bevel=0.012)
    add_box("FrontFolio", (0, -0.135, 0.22), (0.40, 0.045, 0.26), accent, bevel=0.012)
    for sx in (-0.14, 0.14):
        add_box(f"Latch_{sx}", (sx, -0.125, 0.42), (0.045, 0.024, 0.055), chrome, bevel=0.004)
    add_wheels(0.48, 0.24, trim, 2)
    add_trolley_handle(0.46, 0.52, 0.05, chrome, trim, 0.20)
    ground_and_export("luggage_pilot_case.glb")


# 9. Hybrid Convertible Travel Backpack-Roller
def build_9_backpack_roller():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.75, 0.02)
    add_box("MainPack", (0, 0, 0.34), (0.36, 0.24, 0.54), shell, bevel=0.055)
    add_box("FrontOrg", (0, -0.14, 0.26), (0.29, 0.07, 0.32), accent, bevel=0.03)
    add_box("TopCap", (0, -0.02, 0.58), (0.31, 0.21, 0.09), accent, bevel=0.03)
    # Shoulder harness straps tucked cleanly on rear
    for sx in (-0.10, 0.10):
        add_box(f"Strap_{sx}", (sx, 0.13, 0.36), (0.055, 0.024, 0.38), trim, bevel=0.008)
    add_wheels(0.36, 0.24, trim, 2)
    add_trolley_handle(0.61, 0.39, 0.06, chrome, trim, 0.16)
    ground_and_export("luggage_backpack_roller.glb")


# 10. Slim Tall Rolling Garment / Suit Carrier
def build_10_garment_roller():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.68, 0.04)
    add_box("SuitBody", (0, 0, 0.39), (0.54, 0.19, 0.64), shell, bevel=0.025)
    add_box("DiagonalPanel", (0, -0.105, 0.39), (0.46, 0.03, 0.54), accent, bevel=0.012)
    add_box("CenterSeam", (0, -0.122, 0.39), (0.022, 0.012, 0.52), chrome, bevel=0.003)
    add_box("TopHandle", (0, 0, 0.725), (0.16, 0.04, 0.03), trim, bevel=0.008)
    add_wheels(0.54, 0.19, trim, 4)
    add_trolley_handle(0.71, 0.31, 0.04, chrome, trim, 0.22)
    ground_and_export("luggage_garment_roller.glb")


# 11. Stacked Carry-On + Personal-Item Vanity / Tote Bag Set (Iconic Airport Combo!)
def build_11_stacked_set():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.30, 0.14)
    # Bottom spinner carry-on
    add_box("CarryOn", (0, 0, 0.34), (0.41, 0.24, 0.54), shell, bevel=0.038)
    for rz in (0.20, 0.34, 0.48):
        add_box(f"Groove_{rz}", (0, 0, rz), (0.422, 0.252, 0.018), trim, bevel=0.004)
    # Matching personal-item vanity / tote perched right on top around the handle rails!
    add_box("TopTote", (0, -0.01, 0.74), (0.34, 0.20, 0.24), accent, bevel=0.032)
    add_box("ToteZip", (0, -0.01, 0.80), (0.35, 0.21, 0.018), chrome, bevel=0.003)
    for sy in (-0.07, 0.07):
        add_box(f"ToteStrap_{sy}", (0, sy, 0.89), (0.14, 0.02, 0.08), trim, bevel=0.006)
    add_wheels(0.41, 0.24, trim, 4)
    add_trolley_handle(0.61, 0.42, 0.05, chrome, trim, 0.18)
    ground_and_export("luggage_stacked_set.glb")


# 12. Modern Rounded Polycarbonate Dome Carry-On with Accent Band
def build_12_compact_dome():
    clear_scene()
    shell, accent, trim, chrome = make_luggage_mats(0.22, 0.22)
    add_box("DomeShell", (0, 0, 0.33), (0.38, 0.25, 0.52), shell, bevel=0.065)
    add_box("AccentCenter", (0, 0, 0.33), (0.392, 0.06, 0.532), accent, bevel=0.012)
    add_box("Badge", (0, -0.128, 0.45), (0.10, 0.016, 0.04), chrome, bevel=0.004)
    add_wheels(0.38, 0.25, trim, 4)
    add_trolley_handle(0.59, 0.41, 0.05, chrome, accent, 0.17)
    ground_and_export("luggage_compact_dome.glb")


def add_prism_2d(name, pts_2d, z0, z1, mat, bevel=0.0):
    """Creates a clean, manifold, non-overlapping extruded 3D prism from a CCW 2D polygon."""
    bm = bmesh.new()
    bot_verts = [bm.verts.new((x, y, z0)) for (x, y) in pts_2d]
    top_verts = [bm.verts.new((x, y, z1)) for (x, y) in pts_2d]
    n = len(pts_2d)
    bm.faces.new(list(reversed(bot_verts)))
    bm.faces.new(top_verts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([bot_verts[i], bot_verts[j], top_verts[j], top_verts[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if bevel > 0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def make_carousel_with_feeder_outline(R, y_inner, x_wall=10.44, x_straight=3.20, segs_arc=24):
    """
    Returns ONE single continuous CCW 2D polygon combining:
      - The full oval carousel (straight X = -x_straight..+x_straight, radius R)
      - The flush tangential floor-level feeder belt along Y in [-R, y_inner] up to x_wall
    Because the west curved arc terminates cleanly at the exact intersection point
    (x_cut = x_straight + sqrt(R^2 - y_inner^2), y_inner) and the outer flank runs
    straight along Y = -R from -x_straight to +x_wall, there is ZERO overlap or clipping!
    """
    pts = []
    # 1. Outer south/east straight edge all the way to the airside wall portal
    pts.append((-x_straight, -R))
    pts.append((x_wall, -R))
    # 2. Airside wall end of feeder & inner flank stopping cleanly at exact rim intersection
    pts.append((x_wall, y_inner))
    ang_cut = math.asin(max(-0.999, min(0.999, y_inner / R)))
    # 3. West semicircular arc from ang_cut -> +PI/2 (smoothly wrapping around the nose!)
    west_steps = max(12, int(segs_arc * ((math.pi * 0.5 - ang_cut) / math.pi)))
    for i in range(west_steps + 1):
        a = ang_cut + (math.pi * 0.5 - ang_cut) * (i / west_steps)
        pts.append((x_straight + math.cos(a) * R, math.sin(a) * R))
    # 4. North straight edge back to east end & full east semicircle (+PI/2 -> +3*PI/2)
    for i in range(segs_arc):
        a = math.pi * 0.5 + math.pi * (i / segs_arc)
        pts.append((-x_straight + math.cos(a) * R, math.sin(a) * R))
    return pts


# 13. Photorealistic Modern International Airport Flat-Plate Baggage Claim Carousel
#     - Unified bmesh footprint joining the oval carousel + floor-level tangential feeder seamlessly
#       with ZERO overlapping skirts, guardrails, or track penetration!
#     - ZERO static baked bags or frozen cleats (driven live by airportSimulation + baggageClaimSystem!)
def build_upgraded_baggage_carousel():
    clear_scene()
    steel = make_mat("Carousel_Steel", (0.78, 0.82, 0.86), roughness=0.24, metallic=0.86)
    steel_dark = make_mat("Carousel_SteelDark", (0.24, 0.28, 0.34), roughness=0.38, metallic=0.76)
    rubber_slat = make_mat("Carousel_Slat", (0.10, 0.11, 0.13), roughness=0.80, metallic=0.14)
    curtain_mat = make_mat("Carousel_Curtain", (0.06, 0.07, 0.09), roughness=0.68, metallic=0.05)
    navy_anod = make_mat("Carousel_AnodNavy", (0.09, 0.15, 0.24), roughness=0.32, metallic=0.55)
    chrome = make_mat("Carousel_Chrome", (0.88, 0.90, 0.94), roughness=0.14, metallic=0.95)
    led_cyan = make_mat("Carousel_LED", (0.18, 0.86, 0.98), roughness=0.2, emission=(0.18, 0.86, 0.98), emission_strength=1.2)
    screen_dark = make_mat("Carousel_Screen", (0.06, 0.10, 0.16), roughness=0.22, metallic=0.15)
    beacon_glass = make_mat("Carousel_BeaconOff", (0.28, 0.19, 0.05), roughness=0.18, metallic=0.12)
    hazard_yel = make_mat("Carousel_Hazard", (0.94, 0.74, 0.12), roughness=0.40, metallic=0.10)

    # ── A. UNIFIED SEAMLESS OVAL + TANGENTIAL FLOOR FEEDER CHASSIS (ZERO CLIPPING!) ──
    # 1. Recessed dark toe-kick plinth (Z = 0.00..0.16)
    kick_pts = make_carousel_with_feeder_outline(R=1.76, y_inner=-0.88, x_wall=10.44)
    add_prism_2d("CarouselKickUnified", kick_pts, 0.00, 0.16, steel_dark, bevel=0.012)

    # 2. Continuous subtle cyan LED accent band wrapping oval & feeder cleanly (Z = 0.16..0.19)
    led_pts = make_carousel_with_feeder_outline(R=1.80, y_inner=-0.86, x_wall=10.44)
    add_prism_2d("CarouselLedUnified", led_pts, 0.16, 0.19, led_cyan, bevel=0.004)

    # 3. Brushed stainless-steel sloped outer skirt wrapping cleanly around oval & feeder (Z = 0.19..0.46)
    skirt_pts = make_carousel_with_feeder_outline(R=1.90, y_inner=-0.82, x_wall=10.44)
    add_prism_2d("CarouselSkirtUnified", skirt_pts, 0.19, 0.46, steel, bevel=0.024)

    # 4. Flush flat black rubber conveyor track bed across BOTH oval & feeder (Z = 0.46..0.55)
    track_pts = make_carousel_with_feeder_outline(R=1.83, y_inner=-0.89, x_wall=10.44)
    add_prism_2d("CarouselTrackUnified", track_pts, 0.46, 0.55, rubber_slat, bevel=0.012)

    # 5. Polished chrome bumper rub-rails (stop cleanly at exact non-overlapping tangent points!)
    add_cyl("BumperRail_Pos", (0.0, 1.92, 0.43), 0.034, 6.4, chrome, rot=(0, math.pi * 0.5, 0), verts=10)
    add_cyl("BumperRail_Neg", (3.425, -1.92, 0.43), 0.034, 13.25, chrome, rot=(0, math.pi * 0.5, 0), verts=10)

    # 6. Feeder low stainless bumper guardrails — strictly OUTSIDE the oval carousel radius!
    # Outer feeder guardrail (Y = -1.87, X = +3.60..+9.95, smoothly aligned with outer skirt)
    add_box("FeedGuard_Outer", (6.78, -1.87, 0.59), (6.35, 0.065, 0.16), steel, bevel=0.01)
    add_cyl("FeedRail_Outer", (6.78, -1.87, 0.68), 0.022, 6.35, chrome, rot=(0, math.pi * 0.5, 0), verts=8)
    add_cyl("FeedPost_OuterEnd", (3.60, -1.87, 0.59), 0.036, 0.19, chrome, verts=10)
    # Inner feeder guardrail (Y = -0.84, X = +4.96..+9.95 — ends cleanly OUTSIDE R=1.90 at X=+4.96!)
    add_box("FeedGuard_Inner", (7.45, -0.84, 0.59), (4.98, 0.065, 0.16), steel, bevel=0.01)
    add_cyl("FeedRail_Inner", (7.45, -0.84, 0.68), 0.022, 4.98, chrome, rot=(0, math.pi * 0.5, 0), verts=8)
    add_cyl("FeedPost_InnerEnd", (4.96, -0.84, 0.59), 0.036, 0.19, chrome, verts=10)

    # ── B. SLEEK LOW STREAMLINED STAINLESS CENTER ISLAND & INNER SHROUD ──────
    add_box("InnerShroudS", (0, 0, 0.65), (6.1, 1.66, 0.24), steel, bevel=0.05)
    for sx in (-3.05, 3.05):
        add_cyl(f"InnerShroudE_{sx}", (sx, 0, 0.65), 0.83, 0.24, steel, verts=24)
    add_box("InnerDeckS", (0, 0, 0.78), (5.8, 1.36, 0.04), steel_dark, bevel=0.015)
    for sx in (-2.9, 2.9):
        add_cyl(f"InnerDeckE_{sx}", (sx, 0, 0.78), 0.68, 0.04, steel_dark, verts=20)
    for sx in (-2.6, 0.0, 2.6):
        add_cyl(f"CenterPost_{sx}", (sx, 0, 0.96), 0.032, 0.34, chrome, verts=10)
    add_cyl("CenterRailTop", (0, 0, 1.12), 0.026, 5.4, chrome, rot=(0, math.pi * 0.5, 0), verts=10)

    # ── C. SLENDER DUAL-POST OVERHEAD FLIGHT DISPLAY HOUSING & BEACON MAST ───
    for px in (-1.15, 1.15):
        add_cyl(f"DispMast_{px}", (px, 0, 1.82), 0.052, 2.08, chrome, verts=12)
        add_cyl(f"DispFoot_{px}", (px, 0, 0.82), 0.11, 0.06, steel_dark, verts=12)
    add_box("DispFrame", (0, 0, 2.86), (2.78, 0.18, 0.66), navy_anod, bevel=0.02)
    add_box("DispScreenF", (0, -0.092, 2.86), (2.56, 0.012, 0.50), screen_dark, bevel=0.003)
    add_box("DispScreenB", (0,  0.092, 2.86), (2.56, 0.012, 0.50), screen_dark, bevel=0.003)
    add_cyl("BeaconBase", (1.15, 0, 3.22), 0.075, 0.08, steel_dark, verts=12)
    add_cyl("BeaconLens", (1.15, 0, 3.31), 0.062, 0.12, beacon_glass, verts=14)

    # ── D. FLOOR-STANDING AIRSIDE BAGGAGE WALL PORTAL HOOD & VINYL STRIP CURTAINS ──
    fy = -1.36
    add_box("PortalWallL", (10.18, fy - 0.82, 1.02), (0.64, 0.18, 2.04), steel_dark, bevel=0.02)
    add_box("PortalWallR", (10.18, fy + 0.82, 1.02), (0.64, 0.18, 2.04), steel_dark, bevel=0.02)
    add_box("PortalHeader", (10.18, fy, 1.92), (0.68, 1.84, 0.28), steel, bevel=0.025)
    add_box("PortalHazard", (9.83, fy, 1.88), (0.04, 1.68, 0.12), hazard_yel, bevel=0.008)
    add_box("PortalBackDark", (10.42, fy, 1.18), (0.10, 1.48, 1.26), curtain_mat, bevel=0.01)

    for si in range(7):
        cy = fy - 0.54 + si * 0.18
        add_box(f"CurtainStrip_{si}", (9.90, cy, 1.19), (0.026, 0.155, 1.16), curtain_mat, bevel=0.004)

    ground_and_export("airport_baggage_carousel.glb")


# 14. Self-Propelled Mobile Airport Cargo Belt-Loader Truck (`aviation_belt_loader.glb`)
def build_aviation_belt_loader():
    clear_scene()
    gse_yel = make_mat("GSE_Yellow", (0.94, 0.72, 0.10), roughness=0.36, metallic=0.14)
    gse_wht = make_mat("GSE_White", (0.90, 0.92, 0.95), roughness=0.34, metallic=0.10)
    steel = make_mat("GSE_Steel", (0.72, 0.76, 0.80), roughness=0.30, metallic=0.82)
    dark_metal = make_mat("GSE_DarkMetal", (0.16, 0.19, 0.23), roughness=0.52, metallic=0.68)
    rubber = make_mat("GSE_Rubber", (0.09, 0.10, 0.12), roughness=0.84, metallic=0.08)
    glass = make_mat("GSE_Glass", (0.14, 0.24, 0.34), roughness=0.12, metallic=0.30)
    beacon = make_mat("GSE_Beacon", (0.98, 0.62, 0.08), roughness=0.2, emission=(0.98, 0.62, 0.08), emission_strength=1.8)
    headlight = make_mat("GSE_Headlight", (1.0, 0.97, 0.88), roughness=0.15, emission=(1.0, 0.97, 0.88), emission_strength=1.4)

    add_box("ChassisFrame", (0.0, 0.10, 0.56), (1.96, 4.55, 0.42), dark_metal, bevel=0.02)
    add_box("BodyMain", (0.0, 0.12, 0.86), (2.02, 4.45, 0.48), gse_wht, bevel=0.03)
    add_box("BodyStripe", (0.0, 0.12, 0.78), (2.05, 4.48, 0.16), gse_yel, bevel=0.01)
    add_box("FrontBumper", (0.0, 2.38, 0.66), (2.06, 0.16, 0.28), rubber, bevel=0.02)
    add_box("RearBumper", (0.0, -2.18, 0.66), (2.06, 0.16, 0.28), gse_yel, bevel=0.02)

    for wx in (-0.98, 0.98):
        for wy in (-1.38, 1.42):
            add_cyl(f"Tire_{wx}_{wy}", (wx, wy, 0.34), 0.34, 0.26, rubber, rot=(0, math.pi * 0.5, 0), verts=16)
            add_cyl(f"Rim_{wx}_{wy}", (wx * 1.03, wy, 0.34), 0.18, 0.22, steel, rot=(0, math.pi * 0.5, 0), verts=12)

    for hx in (-0.72, 0.72):
        add_box(f"Headlight_{hx}", (hx, 2.38, 0.92), (0.24, 0.06, 0.14), headlight, bevel=0.008)

    add_box("CabFloor", (0.58, 1.10, 1.12), (0.82, 1.55, 0.08), dark_metal, bevel=0.01)
    add_box("CabDash", (0.58, 1.72, 1.38), (0.78, 0.32, 0.46), dark_metal, bevel=0.02)
    add_box("CabSeatBase", (0.58, 0.74, 1.28), (0.46, 0.44, 0.24), rubber, bevel=0.02)
    add_box("CabSeatBack", (0.58, 0.54, 1.58), (0.46, 0.12, 0.48), rubber, bevel=0.02)
    add_cyl("SteerCol", (0.58, 1.48, 1.48), 0.03, 0.46, dark_metal, rot=(math.radians(32), 0, 0), verts=8)
    add_cyl("SteerWheel", (0.58, 1.36, 1.66), 0.17, 0.03, rubber, rot=(math.radians(58), 0, 0), verts=14)
    add_box("Windshield", (0.58, 1.84, 1.76), (0.76, 0.04, 0.56), glass, bevel=0.006)
    for px in (0.22, 0.94):
        for py in (0.42, 1.84):
            add_cyl(f"CabPost_{px}_{py}", (px, py, 1.62), 0.028, 1.02, dark_metal, verts=8)
    add_box("CabRoof", (0.58, 1.13, 2.14), (0.82, 1.52, 0.06), gse_yel, bevel=0.015)
    add_cyl("CabBeacon", (0.58, 1.13, 2.25), 0.075, 0.14, beacon, verts=12)

    boom_pitch = math.atan2(2.68 - 0.82, 3.55 - (-3.30))
    boom_len = math.hypot(3.55 - (-3.30), 2.68 - 0.82)
    boom_mid_y = (-3.30 + 3.55) * 0.5
    boom_mid_z = (0.82 + 2.68) * 0.5
    bx = -0.34

    add_box("BoomChassis", (bx, boom_mid_y, boom_mid_z - 0.08), (1.02, boom_len, 0.20), steel, rot=(boom_pitch, 0, 0), bevel=0.018)
    add_box("BoomBelt", (bx, boom_mid_y, boom_mid_z + 0.04), (0.84, boom_len - 0.10, 0.06), rubber, rot=(boom_pitch, 0, 0), bevel=0.008)
    for sdx in (-0.48, 0.48):
        add_box(f"BoomRail_{sdx}", (bx + sdx, boom_mid_y, boom_mid_z + 0.11), (0.07, boom_len - 0.06, 0.18), gse_yel, rot=(boom_pitch, 0, 0), bevel=0.01)
    add_box("BoomNosePad", (bx, 3.58, 2.68), (1.06, 0.18, 0.26), rubber, rot=(boom_pitch, 0, 0), bevel=0.025)
    for ki in range(14):
        f = -0.46 + (ki / 13.0) * 0.92
        ly = boom_mid_y + f * boom_len * math.cos(boom_pitch)
        lz = boom_mid_z + f * boom_len * math.sin(boom_pitch) + 0.08
        add_box(f"BoomCleat_{ki}", (bx, ly, lz), (0.78, 0.04, 0.025), dark_metal, rot=(boom_pitch, 0, 0), bevel=0.004)

    add_box("BoomRearPivot", (bx, -1.65, 1.04), (0.92, 0.28, 0.40), dark_metal, bevel=0.015)
    for sdx in (-0.34, 0.34):
        add_cyl(f"HydCyl_{sdx}", (bx + sdx, 1.25, 1.48), 0.065, 1.15, dark_metal, rot=(math.radians(-18), 0, 0), verts=10)
        add_cyl(f"HydRod_{sdx}", (bx + sdx, 1.42, 1.88), 0.042, 0.72, steel, rot=(math.radians(-18), 0, 0), verts=10)

    ground_and_export("aviation_belt_loader.glb")


# 15. Authentic Covered Airport Baggage Dolly Cart (`aviation_baggage_cart.glb`)
def build_aviation_baggage_cart():
    clear_scene()
    galv = make_mat("Cart_Galv", (0.74, 0.78, 0.82), roughness=0.34, metallic=0.80)
    steel_dark = make_mat("Cart_Dark", (0.18, 0.21, 0.26), roughness=0.52, metallic=0.68)
    hazard = make_mat("Cart_Hazard", (0.94, 0.74, 0.10), roughness=0.38, metallic=0.14)
    rubber = make_mat("Cart_Rubber", (0.09, 0.10, 0.12), roughness=0.85, metallic=0.06)
    curtain = make_mat("Cart_Curtain", (0.88, 0.90, 0.93), roughness=0.55, metallic=0.04)

    add_box("CartChassis", (0, 0, 0.36), (1.46, 2.74, 0.16), steel_dark, bevel=0.015)
    add_box("CartDeck", (0, 0, 0.46), (1.56, 2.86, 0.08), galv, bevel=0.015)
    add_box("CartBumperF", (0, 1.45, 0.44), (1.60, 0.08, 0.12), hazard, bevel=0.012)
    add_box("CartBumperB", (0, -1.45, 0.44), (1.60, 0.08, 0.12), hazard, bevel=0.012)
    for sx in (-0.79, 0.79):
        add_box(f"CartLip_{sx}", (sx, 0, 0.52), (0.05, 2.86, 0.08), hazard, bevel=0.008)

    for wx in (-0.68, 0.68):
        for wy in (-0.98, 0.98):
            add_cyl(f"CartTire_{wx}_{wy}", (wx, wy, 0.21), 0.21, 0.18, rubber, rot=(0, math.pi * 0.5, 0), verts=14)
            add_cyl(f"CartHub_{wx}_{wy}", (wx * 1.02, wy, 0.21), 0.10, 0.19, galv, rot=(0, math.pi * 0.5, 0), verts=10)
    for wy in (-0.98, 0.98):
        add_cyl(f"CartAxle_{wy}", (0, wy, 0.21), 0.045, 1.38, steel_dark, rot=(0, math.pi * 0.5, 0), verts=8)

    for sx in (-0.74, 0.74):
        for sy in (-1.38, 0.0, 1.38):
            r = 0.032 if sy != 0 else 0.022
            add_cyl(f"CartPost_{sx}_{sy}", (sx, sy, 1.24), r, 1.50, galv, verts=8)
        add_cyl(f"CartCurtainRoll_{sx}", (sx * 0.98, 0, 1.90), 0.068, 2.80, curtain, rot=(math.pi * 0.5, 0, 0), verts=10)
        add_cyl(f"CartSideBar_{sx}", (sx, 0, 0.78), 0.020, 2.76, hazard, rot=(math.pi * 0.5, 0, 0), verts=8)
    for sy in (-1.38, 1.38):
        add_box(f"CartEndWall_{sy}", (0, sy, 1.24), (1.48, 0.045, 1.44), galv, bevel=0.01)

    add_box("CartRoofL", (-0.39, 0, 2.02), (0.82, 2.92, 0.045), galv, rot=(0, math.radians(-6), 0), bevel=0.008)
    add_box("CartRoofR", (0.39, 0, 2.02), (0.82, 2.92, 0.045), galv, rot=(0, math.radians(6), 0), bevel=0.008)

    for sx in (-0.28, 0.28):
        ang = math.atan2(sx, 0.86)
        add_cyl(f"TowArm_{sx}", (sx * 0.5, 1.86, 0.34), 0.030, 0.92, hazard, rot=(math.pi * 0.5, 0, ang), verts=8)
    add_cyl("TowEye", (0, 2.34, 0.34), 0.065, 0.045, steel_dark, verts=12)
    add_box("RearHitch", (0, -1.56, 0.34), (0.14, 0.18, 0.10), steel_dark, bevel=0.01)

    ground_and_export("aviation_baggage_cart.glb")


if __name__ == "__main__":
    import sys
    only = set(sys.argv[sys.argv.index("--") + 1 :]) if "--" in sys.argv else set()
    if not only or "luggage" in only:
        build_1_hardshell_ribbed()
        build_2_hardshell_checked()
        build_3_softside_carryon()
        build_4_softside_checked()
        build_5_duffel_wheeled()
        build_6_weekender_duffel()
        build_7_trunk_vintage()
        build_8_pilot_case()
        build_9_backpack_roller()
        build_10_garment_roller()
        build_11_stacked_set()
        build_12_compact_dome()
    if not only or "carousel" in only:
        build_upgraded_baggage_carousel()
    if not only or "gse" in only:
        build_aviation_belt_loader()
        build_aviation_baggage_cart()
    print("Luggage / Carousel / Airport GSE models generated!")
