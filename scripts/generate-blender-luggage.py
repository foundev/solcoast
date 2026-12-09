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


# 13. Photorealistic Modern International Airport Inclined-Pallet Baggage Claim Carousel
#     - ZERO baked static bags (all bags are live, individually varied 3D suitcases animated at runtime!)
#     - Sleek brushed-stainless oval chassis, LED under-lip strip, sloped black ribbed pallet track,
#       low streamlined center island, slender dual-post overhead flight status display, amber safety beacon,
#       AND full enclosed airside Baggage Feed Tunnel + Split Rubber Strip Curtains + Sloped Slide Chute
#       extending cleanly to local +X = +10.45m (bolting flush into the Baggage Claim West Airside Wall!).
def build_upgraded_baggage_carousel():
    clear_scene()
    steel = make_mat("Carousel_Steel", (0.78, 0.82, 0.86), roughness=0.24, metallic=0.86)
    steel_dark = make_mat("Carousel_SteelDark", (0.28, 0.32, 0.38), roughness=0.34, metallic=0.78)
    rubber_slat = make_mat("Carousel_Slat", (0.10, 0.11, 0.13), roughness=0.80, metallic=0.14)
    curtain_mat = make_mat("Carousel_Curtain", (0.06, 0.07, 0.09), roughness=0.68, metallic=0.05)
    navy_anod = make_mat("Carousel_AnodNavy", (0.09, 0.15, 0.24), roughness=0.32, metallic=0.55)
    chrome = make_mat("Carousel_Chrome", (0.88, 0.90, 0.94), roughness=0.14, metallic=0.95)
    led_cyan = make_mat("Carousel_LED", (0.18, 0.86, 0.98), roughness=0.2, emission=(0.18, 0.86, 0.98), emission_strength=1.35)
    screen_glow = make_mat("Carousel_Screen", (0.12, 0.24, 0.42), roughness=0.2, emission=(0.24, 0.62, 0.95), emission_strength=1.15)
    beacon_amber = make_mat("Carousel_Beacon", (0.98, 0.68, 0.10), roughness=0.2, emission=(0.98, 0.68, 0.10), emission_strength=1.8)
    hazard_yel = make_mat("Carousel_Hazard", (0.94, 0.74, 0.12), roughness=0.40, metallic=0.10)

    # ── A. OVAL BASE PLINTH, RECESSED LED STRIP & BRUSHED STAINLESS BUMPER RAIL ──
    # Straight span X = -3.2..+3.2 (6.4m), End radius R = 1.92m -> total 10.24m × 3.84m
    # Recessed dark toe-kick plinth
    add_box("KickStraight", (0, 0, 0.08), (6.4, 3.52, 0.16), steel_dark, bevel=0.015)
    for sx in (-3.2, 3.2):
        add_cyl(f"KickEnd_{sx}", (sx, 0, 0.08), 1.76, 0.16, steel_dark, verts=28)

    # Glowing subtle cyan LED under-glow accent band around toe-kick
    add_box("LedStraight", (0, 0, 0.175), (6.4, 3.60, 0.03), led_cyan, bevel=0.005)
    for sx in (-3.2, 3.2):
        add_cyl(f"LedEnd_{sx}", (sx, 0, 0.175), 1.80, 0.03, led_cyan, verts=28)

    # Brushed stainless-steel sloped outer skirt + chrome baggage bumper lip (y: 0.19..0.46)
    add_box("SkirtStraight", (0, 0, 0.32), (6.4, 3.80, 0.26), steel, bevel=0.035)
    for sx in (-3.2, 3.2):
        add_cyl(f"SkirtEnd_{sx}", (sx, 0, 0.32), 1.90, 0.26, steel, verts=32)

    # Polished chrome rub-rail guarding the outer lip
    for sy in (-1.92, 1.92):
        add_cyl(f"BumperRail_{sy}", (0, sy, 0.43), 0.036, 6.4, chrome, rot=(0, math.pi * 0.5, 0), verts=10)

    # ── B. INCLINED BLACK SLATTED CONVEYOR TRACK BED (y: 0.45..0.56) ──────────
    add_box("TrackStraight", (0, 0, 0.50), (6.4, 3.66, 0.10), rubber_slat, bevel=0.02)
    for sx in (-3.2, 3.2):
        add_cyl(f"TrackEnd_{sx}", (sx, 0, 0.50), 1.83, 0.10, rubber_slat, verts=32)

    # Sculpted raised ribbed conveyor pallet divider cleats all the way around the oval!
    for ix in range(-10, 11):
        cx = ix * 0.30
        for sy in (-1.36, 1.36):
            add_box(f"SlatS_{ix}_{sy}", (cx, sy, 0.56), (0.045, 0.94, 0.024), steel_dark, bevel=0.004)
    for side_x in (-3.2, 3.2):
        for step in range(9):
            ang = (-math.pi * 0.5 + (step + 0.5) * (math.pi / 9.0)) if side_x > 0 else (math.pi * 0.5 + (step + 0.5) * (math.pi / 9.0))
            rx = side_x + math.cos(ang) * 1.36
            ry = math.sin(ang) * 1.36
            add_box(f"SlatC_{side_x}_{step}", (rx, ry, 0.56), (0.92, 0.045, 0.024), steel_dark, rot=(0, 0, ang), bevel=0.004)

    # ── C. SLEEK LOW STREAMLINED STAINLESS CENTER ISLAND & INNER SHROUD ──────
    # Low brushed-stainless sloped dome shroud (smooth modern airport look — NO clunky giant blue box!)
    add_box("InnerShroudS", (0, 0, 0.65), (6.1, 1.66, 0.24), steel, bevel=0.05)
    for sx in (-3.05, 3.05):
        add_cyl(f"InnerShroudE_{sx}", (sx, 0, 0.65), 0.83, 0.24, steel, verts=24)
    # Dark slate recessed center cap deck with brushed chrome trim ring
    add_box("InnerDeckS", (0, 0, 0.78), (5.8, 1.36, 0.04), steel_dark, bevel=0.015)
    for sx in (-2.9, 2.9):
        add_cyl(f"InnerDeckE_{sx}", (sx, 0, 0.78), 0.68, 0.04, steel_dark, verts=20)
    # Slim stainless safety guard rail along center island
    for sx in (-2.6, 0.0, 2.6):
        add_cyl(f"CenterPost_{sx}", (sx, 0, 0.96), 0.032, 0.34, chrome, verts=10)
    add_cyl("CenterRailTop", (0, 0, 1.12), 0.026, 5.4, chrome, rot=(0, math.pi * 0.5, 0), verts=10)

    # ── D. SLENDER DUAL-POST OVERHEAD FLIGHT DISPLAY & AMBER WARNING BEACON ──
    for px in (-1.15, 1.15):
        add_cyl(f"DispMast_{px}", (px, 0, 1.82), 0.052, 2.08, chrome, verts=12)
        add_cyl(f"DispFoot_{px}", (px, 0, 0.82), 0.11, 0.06, steel_dark, verts=12)
    # Ultra-slim anodized dual-sided flight status display monitor housing
    add_box("DispFrame", (0, 0, 2.86), (2.78, 0.18, 0.66), navy_anod, bevel=0.02)
    add_box("DispScreenF", (0, -0.095, 2.86), (2.56, 0.018, 0.50), screen_glow, bevel=0.004)
    add_box("DispScreenB", (0,  0.095, 2.86), (2.56, 0.018, 0.50), screen_glow, bevel=0.004)
    # Amber carousel startup/running safety beacon perched atop north-west mast
    add_cyl("BeaconBase", (1.15, 0, 3.22), 0.075, 0.08, steel_dark, verts=12)
    add_cyl("BeaconLens", (1.15, 0, 3.33), 0.068, 0.15, beacon_amber, verts=14)

    # ── E. REAL BACK-OF-HOUSE BAGGAGE INFEED TUNNEL, STRIP CURTAINS & SLIDE CHUTE ──
    # Extends along +X from X = +10.45m (flush into the West Airside Tarmac Wall!) down to X = +3.35m on the oval belt!
    # 1. Wall-mounted stainless baggage handling portal frame bolted flush at X = +10.40m
    add_box("WallCollar", (10.38, 0, 2.02), (0.28, 2.30, 1.66), steel_dark, bevel=0.03)
    add_box("WallHazardTop", (10.22, 0, 2.74), (0.06, 2.10, 0.14), hazard_yel, bevel=0.01)
    add_box("WallRecess", (10.30, 0, 1.98), (0.22, 1.80, 1.24), curtain_mat, bevel=0.01)

    # 2. Enclosed brushed-stainless inclined infeed conveyor hood (X = +10.3 -> +5.25, sloping DOWNWARD from wall!)
    # Note: In Blender right-handed coords, negative Y rotation lifts +X (wall) and lowers -X (carousel mouth)!
    tilt_rad = math.radians(-5.2)
    add_box("TunnelBed", (7.80, 0, 1.46), (5.30, 1.66, 0.14), rubber_slat, rot=(0, tilt_rad, 0), bevel=0.015)
    add_box("TunnelRoof", (7.80, 0, 2.54), (5.35, 1.84, 0.12), steel, rot=(0, tilt_rad, 0), bevel=0.025)
    for sy in (-0.86, 0.86):
        add_box(f"TunnelWall_{sy}", (7.80, sy, 2.00), (5.32, 0.10, 1.06), steel, rot=(0, tilt_rad, 0), bevel=0.015)
        add_box(f"TunnelTrim_{sy}", (7.80, sy * 1.06, 2.00), (5.26, 0.03, 0.16), navy_anod, rot=(0, tilt_rad, 0), bevel=0.006)
    # Structural brushed-steel support legs anchoring the elevated baggage tunnel solidly to the floor!
    for lx in (5.9, 8.9):
        for ly in (-0.76, 0.76):
            leg_h = 1.26 if lx < 7.5 else 1.54
            add_cyl(f"TunnelLeg_{lx}_{ly}", (lx, ly, leg_h * 0.5), 0.065, leg_h, steel_dark, verts=10)
            add_box(f"TunnelFoot_{lx}_{ly}", (lx, ly, 0.03), (0.22, 0.22, 0.06), steel_dark, bevel=0.008)

    # 3. Hanging split black heavy-duty vinyl strip curtains at the tunnel exit mouth (X = +5.20m)!
    for si in range(7):
        cy = -0.66 + si * 0.22
        add_box(f"CurtainStrip_{si}", (5.20, cy, 1.76), (0.028, 0.19, 0.92), curtain_mat, bevel=0.004)
    add_box("MouthHazard", (5.20, 0, 2.26), (0.14, 1.84, 0.10), hazard_yel, bevel=0.01)

    # 4. Angled Brushed-Stainless Baggage Slide Chute (X = +5.25 -> +3.05, sloping smoothly DOWNWARD y: 1.24 -> 0.56 onto belt!)
    chute_tilt = math.radians(-17.5)
    add_box("ChuteSlide", (4.15, 0, 0.90), (2.42, 1.54, 0.08), chrome, rot=(0, chute_tilt, 0), bevel=0.015)
    for sy in (-0.78, 0.78):
        add_box(f"ChuteGuard_{sy}", (4.15, sy, 1.08), (2.38, 0.07, 0.34), steel, rot=(0, chute_tilt, 0), bevel=0.012)
        add_cyl(f"ChuteRail_{sy}", (4.15, sy, 1.26), 0.025, 2.34, chrome, rot=(0, math.pi * 0.5 + chute_tilt, 0), verts=8)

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
