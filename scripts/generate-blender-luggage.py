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


# 13. Upgrade airport_baggage_carousel.glb with 10 Realistic Varied Luggage Pieces (Mixed Shapes & Colors!)
def build_upgraded_baggage_carousel():
    clear_scene()
    steel = make_mat("Carousel_Steel", (0.76, 0.80, 0.84), roughness=0.28, metallic=0.82)
    belt = make_mat("Carousel_Belt", (0.12, 0.14, 0.18), roughness=0.78, metallic=0.12)
    navy = make_mat("Carousel_Navy", (0.11, 0.20, 0.34), roughness=0.38, metallic=0.25)
    glow = make_mat("Carousel_SignGlow", (0.94, 0.97, 1.0), roughness=0.2, emission=(0.94, 0.97, 1.0), emission_strength=1.2)
    trim = make_mat("Bag_Trim", (0.09, 0.10, 0.12), roughness=0.55, metallic=0.3)

    # 10m × 3.8m oval sloped carousel base + conveyor belt + center baggage drop-chute tower
    add_box("StraightBase", (0, 0, 0.26), (6.4, 3.8, 0.52), steel, bevel=0.04)
    add_box("StraightBelt", (0, 0, 0.55), (6.4, 3.55, 0.08), belt, bevel=0.02)
    for sx in (-3.2, 3.2):
        add_cyl(f"EndBase_{sx}", (sx, 0, 0.26), 1.9, 0.52, steel, verts=22)
        add_cyl(f"EndBelt_{sx}", (sx, 0, 0.55), 1.78, 0.08, belt, verts=22)
    # Inner stainless island + baggage chute hood + overhead carousel number display
    add_box("IslandBase", (0, 0, 0.72), (5.6, 1.55, 0.34), steel, bevel=0.03)
    for sx in (-2.8, 2.8):
        add_cyl(f"IslandEnd_{sx}", (sx, 0, 0.72), 0.78, 0.34, steel, verts=16)
    add_box("ChuteTower", (0, 0, 1.48), (2.2, 1.45, 1.32), navy, bevel=0.04)
    add_cyl("SignPost", (0, 0, 2.48), 0.16, 0.78, steel, verts=12)
    add_box("OverheadSign", (0, 0, 2.95), (2.8, 0.44, 0.44), navy, bevel=0.02)
    add_box("SignFaceF", (0, -0.225, 2.95), (2.5, 0.02, 0.30), glow, bevel=0.003)
    add_box("SignFaceB", (0, 0.225, 2.95), (2.5, 0.02, 0.30), glow, bevel=0.003)

    # 12 Realistic Varied Suitcases, Duffels, Trunks & Checked Bags riding around the belt!
    real_bag_specs = [
        # (x, y, rotZ, kind, dim, color)
        (-3.6, -1.20, 0.45, "hardshell", (0.76, 0.50, 0.30), (0.11, 0.12, 0.14)),   # Matte Black Checked
        (-1.8, -1.32, 0.08, "duffel",    (0.68, 0.34, 0.32), (0.24, 0.31, 0.21)),   # Olive Drab Duffel
        ( 0.4, -1.30, -0.12,"hardshell", (0.64, 0.44, 0.26), (0.76, 0.79, 0.82)),   # Rimowa Silver
        ( 2.4, -1.28, 0.18, "trunk",     (0.72, 0.44, 0.36), (0.48, 0.14, 0.18)),   # Burgundy Trunk
        ( 4.1, -0.55, 1.15, "softside",  (0.68, 0.46, 0.28), (0.12, 0.20, 0.34)),   # Midnight Navy Softside
        ( 4.0,  0.75, 2.15, "hardshell", (0.58, 0.40, 0.24), (0.78, 0.62, 0.44)),   # Camel Tan Carry-On
        ( 2.2,  1.32, 3.02, "duffel",    (0.64, 0.32, 0.30), (0.34, 0.22, 0.14)),   # Espresso Leather Weekender
        ( 0.2,  1.30, 3.22, "hardshell", (0.78, 0.52, 0.30), (0.20, 0.23, 0.27)),   # Charcoal Graphite Large
        (-1.9,  1.32, 2.95, "hardshell", (0.62, 0.42, 0.25), (0.14, 0.42, 0.48)),   # Deep Coastal Teal
        (-3.9,  0.85, 4.15, "softside",  (0.70, 0.46, 0.28), (0.68, 0.32, 0.18)),   # Terracotta Rust
        (-4.3, -0.15, 4.85, "hardshell", (0.56, 0.38, 0.24), (0.88, 0.85, 0.78)),   # Warm Ivory Cream
        ( 1.3, -1.25, 0.30, "hardshell", (0.54, 0.36, 0.22), (0.76, 0.46, 0.48)),   # Dusty Rose Carry-On
    ]
    for idx, (bx, by, brz, bkind, (bw, bd, bh), col) in enumerate(real_bag_specs):
        mat = make_mat(f"CarouselBag_{idx}", col, roughness=0.65 if bkind in ("duffel", "softside") else 0.30, metallic=0.45 if idx == 2 else 0.08)
        z_center = 0.60 + bh * 0.5
        if bkind == "duffel":
            add_cyl(f"CBag_{idx}", (bx, by, z_center), bh * 0.48, bw, mat, rot=(0, math.pi * 0.5, brz), verts=12)
        else:
            add_box(f"CBag_{idx}", (bx, by, z_center), (bw, bd, bh), mat, rot=(0, 0, brz), bevel=0.03)
            # Subtle strap/handle detail
            add_box(f"CStrap_{idx}", (bx, by, z_center), (bw * 0.16, bd + 0.02, bh + 0.015), trim, rot=(0, 0, brz), bevel=0.005)

    ground_and_export("airport_baggage_carousel.glb")


if __name__ == "__main__":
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
    build_upgraded_baggage_carousel()
    print("All 12 distinct luggage models + upgraded baggage carousel generated!")
