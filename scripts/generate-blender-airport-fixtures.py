"""
Sol Coast International Airport (KSLC) — Dining, Retail & Airport Fixtures Blender 4.0+ Generator
Generates 9 bespoke PBR 3D models for the expanded major international airport terminal:
  1. airport_food_kiosk.glb       — Modern airport fast-casual restaurant counter, sneeze-guard display, POS & menu canopy
  2. airport_coffee_bar.glb       — Artisan airport coffee bar with dual-group chrome espresso machine & glass pastry case
  3. airport_newsstand_rack.glb   — Double-sided airport newsstand magazine, book, snack & neck-pillow display gondola
  4. airport_foodcourt_table.glb  — Airport food court dining table with 4 chairs, food trays & coffee cups
  5. airport_vending_machine.glb  — Illuminated glass-front airport snack & cold-drink vending machine
  6. airport_atm_kiosk.glb        — Sleek airport ATM / self-service boarding-pass kiosk with glowing touchscreen
  7. airport_charging_station.glb — Airport USB/AC power charging high-top counter with glowing LED strip & 2 stools
  8. airport_trash_recycling.glb  — Triple-stream stainless-steel airport landfill / recycling / compost bin station
  9. airport_rolling_suitcase.glb — Hardshell spinner rolling suitcase with telescoping handle (static & NPC luggage!)

Run headless:
  blender --background --python scripts/generate-blender-airport-fixtures.py
Then Draco-compress:
  node scripts/compress-props.mjs public/assets/props/airport_food_kiosk.glb ...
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


def make_mat(name, color, roughness=0.45, metallic=0.0, emission=None, emission_strength=1.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(name, loc, dim, mat, rot=(0, 0, 0), bevel=0.015):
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


def add_cyl(name, loc, radius, depth, mat, rot=(0, 0, 0), verts=16):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def add_sphere(name, loc, radius, mat, scale=(1, 1, 1), segs=12):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segs, ring_count=max(6, segs // 2), radius=radius, location=loc
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def ground_all_and_export(filename):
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
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"Exported {filename} ({size_kb:.1f} KB)")


# ─── 1. AIRPORT FOOD COURT KIOSK / RESTAURANT STALL ──────────────────────────
def build_food_kiosk():
    clear_scene()
    wood = make_mat("WoodTrim", (0.36, 0.21, 0.12), roughness=0.52)
    white_panel = make_mat("WhiteFront", (0.92, 0.94, 0.96), roughness=0.35)
    steel = make_mat("Steel", (0.76, 0.80, 0.85), roughness=0.26, metallic=0.82)
    dark_metal = make_mat("DarkMetal", (0.12, 0.16, 0.22), roughness=0.38, metallic=0.65)
    coral = make_mat("AccentCoral", (0.88, 0.26, 0.18), roughness=0.40)
    amber = make_mat("MenuGlow", (0.98, 0.78, 0.30), roughness=0.3, emission=(0.98, 0.78, 0.30), emission_strength=1.35)
    screen_glow = make_mat("ScreenGlow", (0.14, 0.72, 0.96), roughness=0.2, emission=(0.14, 0.72, 0.96), emission_strength=1.1)
    glass = make_mat("SneezeGlass", (0.78, 0.90, 0.96), roughness=0.08, metallic=0.1, alpha=0.34)
    food_warm = make_mat("FoodWarm", (0.86, 0.56, 0.20), roughness=0.62)
    food_green = make_mat("FoodGreen", (0.24, 0.64, 0.28), roughness=0.65)
    food_red = make_mat("FoodRed", (0.78, 0.18, 0.14), roughness=0.55)

    # Main 5.2m wide service counter base
    add_box("BaseBody", (0, 0, 0.48), (5.2, 1.35, 0.96), white_panel, bevel=0.02)
    add_box("KickPlate", (0, 0, 0.07), (5.24, 1.39, 0.14), dark_metal, bevel=0.01)
    add_box("FrontAccentStripe", (0, -0.685, 0.62), (5.16, 0.04, 0.28), coral, bevel=0.01)
    add_box("WoodSlats", (0, -0.68, 0.32), (5.14, 0.03, 0.24), wood, bevel=0.008)
    add_box("CounterTop", (0, 0, 1.00), (5.36, 1.50, 0.08), steel, bevel=0.015)

    # Sneeze-guard glass food display showcase (left half)
    add_box("DisplayTray", (-1.15, -0.18, 1.07), (2.2, 0.78, 0.06), steel, bevel=0.01)
    add_box("GlassFront", (-1.15, -0.56, 1.36), (2.18, 0.04, 0.54), glass, bevel=0.004)
    add_box("GlassTop", (-1.15, -0.22, 1.63), (2.20, 0.72, 0.04), glass, bevel=0.004)
    for sx in (-2.22, -0.08):
        add_box("GlassSide", (sx, -0.22, 1.36), (0.04, 0.72, 0.54), glass, bevel=0.004)
    # Food pans inside showcase
    for idx, (fx, fmat) in enumerate([(-1.85, food_warm), (-1.40, food_red), (-0.95, food_green), (-0.50, food_warm)]):
        add_box(f"Pan_{idx}", (fx, -0.18, 1.13), (0.38, 0.56, 0.08), steel, bevel=0.008)
        add_box(f"Food_{idx}", (fx, -0.18, 1.18), (0.32, 0.48, 0.07), fmat, bevel=0.015)

    # Dual POS registers (right half)
    for px in (0.75, 1.85):
        add_box("PosBase", (px, -0.15, 1.12), (0.42, 0.36, 0.16), dark_metal, bevel=0.01)
        add_box("PosScreen", (px, -0.10, 1.38), (0.38, 0.06, 0.28), dark_metal, rot=(math.radians(-18), 0, 0), bevel=0.008)
        add_box("PosGlow", (px, -0.135, 1.38), (0.32, 0.02, 0.22), screen_glow, rot=(math.radians(-18), 0, 0), bevel=0.002)

    # Beverage dispenser on far right
    add_box("SodaFountain", (2.32, 0.12, 1.38), (0.46, 0.52, 0.68), dark_metal, bevel=0.015)
    add_box("SodaFace", (2.32, -0.15, 1.48), (0.40, 0.03, 0.36), coral, bevel=0.008)

    # Back prep counter + stainless hood + illuminated menu header posts
    for cx in (-2.42, 2.42):
        add_cyl(f"Post_{cx}", (cx, 0.48, 1.88), 0.065, 1.84, dark_metal, verts=12)
    add_box("CanopyFrame", (0, 0.05, 2.86), (5.36, 1.25, 0.32), dark_metal, bevel=0.02)
    # 3 Illuminated digital menu boards suspended from canopy!
    for mx in (-1.65, 0.0, 1.65):
        add_box(f"MenuBoard_{mx}", (mx, -0.56, 2.86), (1.42, 0.08, 0.58), dark_metal, bevel=0.012)
        add_box(f"MenuScreen_{mx}", (mx, -0.605, 2.86), (1.30, 0.02, 0.46), amber, bevel=0.004)

    ground_all_and_export("airport_food_kiosk.glb")


# ─── 2. ARTISAN AIRPORT COFFEE BAR ───────────────────────────────────────────
def build_coffee_bar():
    clear_scene()
    walnut = make_mat("Walnut", (0.28, 0.16, 0.09), roughness=0.48)
    cream = make_mat("CreamStone", (0.93, 0.90, 0.84), roughness=0.28)
    chrome = make_mat("Chrome", (0.86, 0.88, 0.92), roughness=0.14, metallic=0.92)
    espresso_blk = make_mat("EspressoBlk", (0.10, 0.11, 0.13), roughness=0.30, metallic=0.55)
    brass = make_mat("Brass", (0.84, 0.66, 0.28), roughness=0.26, metallic=0.88)
    glass = make_mat("PastryGlass", (0.82, 0.92, 0.96), roughness=0.08, metallic=0.1, alpha=0.34)
    pastry = make_mat("Pastry", (0.76, 0.48, 0.20), roughness=0.68)
    muffin = make_mat("Muffin", (0.42, 0.24, 0.14), roughness=0.72)
    menu_warm = make_mat("CoffeeMenu", (0.98, 0.84, 0.56), roughness=0.3, emission=(0.98, 0.84, 0.56), emission_strength=1.25)
    cup_white = make_mat("CoffeeCup", (0.96, 0.96, 0.94), roughness=0.35)

    # Main 4.6m artisan espresso counter
    add_box("CounterBase", (0, 0, 0.48), (4.6, 1.25, 0.96), walnut, bevel=0.02)
    add_box("BrassTrim", (0, -0.635, 0.82), (4.56, 0.03, 0.06), brass, bevel=0.005)
    add_box("MarbleTop", (0, 0, 1.00), (4.76, 1.38, 0.08), cream, bevel=0.015)

    # Dual-group commercial chrome espresso machine (center-left)
    add_box("EspressoBody", (-0.85, 0.08, 1.32), (1.05, 0.62, 0.56), chrome, bevel=0.02)
    add_box("EspressoBack", (-0.85, 0.22, 1.42), (1.02, 0.36, 0.46), espresso_blk, bevel=0.015)
    for gx in (-1.12, -0.58):
        add_cyl(f"GroupHead_{gx}", (gx, -0.18, 1.34), 0.08, 0.12, chrome, verts=12)
        add_cyl(f"Cup_{gx}", (gx, -0.18, 1.12), 0.055, 0.12, cup_white, verts=10)
    # Espresso grinder
    add_cyl("GrinderBase", (-1.62, 0.06, 1.22), 0.12, 0.36, espresso_blk, verts=12)
    add_cyl("BeanHopper", (-1.62, 0.06, 1.54), 0.14, 0.28, glass, verts=12)

    # Glass pastry display case (right side)
    add_box("CaseBase", (1.20, -0.12, 1.08), (1.65, 0.78, 0.08), espresso_blk, bevel=0.01)
    add_box("CaseGlassF", (1.20, -0.50, 1.40), (1.62, 0.04, 0.56), glass, bevel=0.004)
    add_box("CaseGlassT", (1.20, -0.12, 1.68), (1.64, 0.78, 0.04), glass, bevel=0.004)
    add_box("ShelfMid", (1.20, -0.12, 1.36), (1.56, 0.68, 0.03), glass, bevel=0.003)
    # Croissants & muffins on both shelves
    for px in (0.65, 1.00, 1.35, 1.70):
        add_sphere(f"Croissant_{px}", (px, -0.14, 1.18), 0.09, pastry, scale=(1.35, 0.85, 0.65), segs=10)
        add_cyl(f"Muffin_{px}", (px, -0.14, 1.44), 0.075, 0.11, muffin, verts=10)

    # Stack of to-go cups + register center
    add_box("Register", (0.05, -0.14, 1.16), (0.36, 0.32, 0.22), espresso_blk, bevel=0.01)
    for cx in (0.34, 0.48):
        add_cyl(f"CupStack_{cx}", (cx, 0.18, 1.24), 0.055, 0.38, cup_white, verts=10)

    # Canopy & glowing coffee menu board
    for px in (-2.12, 2.12):
        add_cyl(f"BarPost_{px}", (px, 0.42, 1.88), 0.055, 1.84, espresso_blk, verts=12)
    add_box("CoffeeCanopy", (0, 0.04, 2.82), (4.72, 1.12, 0.28), walnut, bevel=0.02)
    add_box("CoffeeMenuFrame", (0, -0.51, 2.82), (3.4, 0.08, 0.52), espresso_blk, bevel=0.01)
    add_box("CoffeeMenuGlow", (0, -0.555, 2.82), (3.24, 0.02, 0.40), menu_warm, bevel=0.004)

    ground_all_and_export("airport_coffee_bar.glb")


# ─── 3. AIRPORT NEWSSTAND MAGAZINE / BOOK / SNACK GONDOLA ────────────────────
def build_newsstand_rack():
    clear_scene()
    navy = make_mat("NewsNavy", (0.10, 0.18, 0.30), roughness=0.40, metallic=0.35)
    silver = make_mat("NewsSilver", (0.78, 0.82, 0.86), roughness=0.30, metallic=0.72)
    header_glow = make_mat("NewsGlow", (0.98, 0.80, 0.24), roughness=0.3, emission=(0.98, 0.80, 0.24), emission_strength=1.15)
    mag_colors = [
        make_mat("MagRed", (0.86, 0.20, 0.22), roughness=0.35),
        make_mat("MagBlue", (0.16, 0.46, 0.84), roughness=0.35),
        make_mat("MagYellow", (0.94, 0.78, 0.18), roughness=0.35),
        make_mat("MagTeal", (0.14, 0.70, 0.64), roughness=0.35),
        make_mat("MagWhite", (0.94, 0.94, 0.92), roughness=0.35),
        make_mat("MagOrange", (0.92, 0.46, 0.14), roughness=0.35),
    ]

    # Central double-sided retail shelving gondola (2.6m long × 0.95m wide × 1.75m tall)
    add_box("BasePlinth", (0, 0, 0.14), (2.60, 0.96, 0.28), navy, bevel=0.015)
    add_box("CenterSpine", (0, 0, 0.92), (2.52, 0.10, 1.48), navy, bevel=0.01)
    for ex in (-1.28, 1.28):
        add_box(f"EndPanel_{ex}", (ex, 0, 0.88), (0.08, 0.94, 1.56), navy, bevel=0.015)
    add_box("TopSignBox", (0, 0, 1.76), (2.62, 0.34, 0.24), navy, bevel=0.015)
    add_box("TopSignGlowF", (0, -0.175, 1.76), (2.42, 0.02, 0.16), header_glow, bevel=0.002)
    add_box("TopSignGlowB", (0, 0.175, 1.76), (2.42, 0.02, 0.16), header_glow, bevel=0.002)

    # 3 sloped display shelves on both sides stocked with colorful magazines, books & snack bags
    for side in (-1, 1):
        for tier, sz in enumerate((0.46, 0.88, 1.30)):
            add_box(f"Shelf_{side}_{tier}", (0, side * 0.26, sz), (2.44, 0.36, 0.04), silver, bevel=0.006)
            for idx in range(9):
                mx = -1.04 + idx * 0.26
                m = mag_colors[(idx + tier * 2 + (1 if side > 0 else 0)) % len(mag_colors)]
                tilt = side * math.radians(-16)
                add_box(
                    f"Mag_{side}_{tier}_{idx}",
                    (mx, side * 0.22, sz + 0.15),
                    (0.20, 0.04, 0.26),
                    m,
                    rot=(tilt, 0, 0),
                    bevel=0.004,
                )

    ground_all_and_export("airport_newsstand_rack.glb")


# ─── 4. AIRPORT FOOD COURT TABLE + 4 CHAIRS + FOOD TRAYS ─────────────────────
def build_foodcourt_table():
    clear_scene()
    table_top = make_mat("TableTop", (0.92, 0.90, 0.86), roughness=0.28)
    metal = make_mat("TableMetal", (0.24, 0.28, 0.34), roughness=0.32, metallic=0.78)
    chair_shell = make_mat("ChairShell", (0.14, 0.42, 0.64), roughness=0.38)
    tray_mat = make_mat("TrayMat", (0.16, 0.22, 0.30), roughness=0.45)
    cup_mat = make_mat("DrinkCup", (0.94, 0.94, 0.92), roughness=0.35)
    burger_mat = make_mat("Burger", (0.78, 0.48, 0.20), roughness=0.65)

    # Pedestal dining table (1.25m × 1.25m × 0.76m)
    add_box("PedBase", (0, 0, 0.03), (0.64, 0.64, 0.06), metal, bevel=0.01)
    add_cyl("PedPost", (0, 0, 0.39), 0.06, 0.68, metal, verts=12)
    add_box("TableTop", (0, 0, 0.75), (1.28, 1.28, 0.06), table_top, bevel=0.015)

    # Two cafeteria trays with burgers & drinks on the table
    for tx, ty in ((-0.28, -0.24), (0.28, 0.22)):
        add_box(f"Tray_{tx}", (tx, ty, 0.795), (0.42, 0.30, 0.02), tray_mat, bevel=0.004)
        add_cyl(f"Cup_{tx}", (tx + 0.12, ty - 0.06, 0.87), 0.04, 0.13, cup_mat, verts=10)
        add_sphere(f"Food_{tx}", (tx - 0.08, ty + 0.02, 0.84), 0.075, burger_mat, scale=(1.1, 1.1, 0.7), segs=10)

    # 4 Molded airport food-court chairs tucked naturally around the table
    for cx, cy, rz in (
        (0, -0.84, 0),
        (0, 0.84, math.pi),
        (-0.84, 0, -math.pi * 0.5),
        (0.84, 0, math.pi * 0.5),
    ):
        # Chair seat & angled backrest + 4 legs
        add_box(f"Seat_{cx}_{cy}", (cx, cy, 0.46), (0.46, 0.44, 0.05), chair_shell, rot=(0, 0, rz), bevel=0.012)
        bx = cx - math.sin(rz) * (-0.21)
        by = cy + math.cos(rz) * (-0.21)
        add_box(f"Back_{cx}_{cy}", (bx, by, 0.68), (0.46, 0.05, 0.40), chair_shell, rot=(0, 0, rz), bevel=0.012)
        for lx in (-0.18, 0.18):
            for ly in (-0.17, 0.17):
                wx = cx + lx * math.cos(rz) - ly * math.sin(rz)
                wy = cy + lx * math.sin(rz) + ly * math.cos(rz)
                add_cyl(f"Leg_{cx}_{cy}_{lx}_{ly}", (wx, wy, 0.22), 0.018, 0.44, metal, verts=8)

    ground_all_and_export("airport_foodcourt_table.glb")


# ─── 5. AIRPORT VENDING MACHINE ──────────────────────────────────────────────
def build_vending_machine():
    clear_scene()
    body = make_mat("VendBody", (0.12, 0.17, 0.25), roughness=0.35, metallic=0.55)
    trim = make_mat("VendTrim", (0.76, 0.80, 0.86), roughness=0.28, metallic=0.80)
    glass = make_mat("VendGlass", (0.82, 0.93, 0.98), roughness=0.08, metallic=0.1, alpha=0.32)
    interior_glow = make_mat("VendGlow", (0.94, 0.97, 1.0), roughness=0.4, emission=(0.94, 0.97, 1.0), emission_strength=0.95)
    accent = make_mat("VendAccent", (0.14, 0.74, 0.96), roughness=0.25, emission=(0.14, 0.74, 0.96), emission_strength=1.2)
    snack_mats = [
        make_mat("SnackA", (0.88, 0.22, 0.20), roughness=0.4),
        make_mat("SnackB", (0.20, 0.66, 0.88), roughness=0.4),
        make_mat("SnackC", (0.94, 0.76, 0.18), roughness=0.4),
        make_mat("SnackD", (0.24, 0.72, 0.34), roughness=0.4),
    ]

    add_box("Cabinet", (0, 0, 0.96), (1.12, 0.82, 1.92), body, bevel=0.025)
    add_box("BackLit", (-0.12, -0.34, 1.18), (0.76, 0.04, 1.24), interior_glow, bevel=0.005)
    # Product shelves & snacks/drinks
    for row in range(4):
        rz = 0.72 + row * 0.28
        add_box(f"Shelf_{row}", (-0.12, -0.36, rz), (0.74, 0.14, 0.025), trim, bevel=0.003)
        for col in range(5):
            sx = -0.40 + col * 0.14
            add_box(f"Item_{row}_{col}", (sx, -0.36, rz + 0.09), (0.09, 0.08, 0.14), snack_mats[(row + col) % 4], bevel=0.006)
    add_box("FrontGlass", (-0.12, -0.415, 1.18), (0.76, 0.03, 1.26), glass, bevel=0.004)
    # Keypad / card reader column on right
    add_box("PayPanel", (0.40, -0.415, 1.16), (0.22, 0.04, 0.56), trim, bevel=0.008)
    add_box("PayScreen", (0.40, -0.438, 1.32), (0.14, 0.015, 0.14), accent, bevel=0.002)
    # Dispense bin bottom
    add_box("DropBin", (-0.12, -0.38, 0.30), (0.74, 0.12, 0.24), trim, bevel=0.01)

    ground_all_and_export("airport_vending_machine.glb")


# ─── 6. AIRPORT ATM / SELF-CHECK-IN KIOSK ────────────────────────────────────
def build_atm_kiosk():
    clear_scene()
    chassis = make_mat("KioskBody", (0.14, 0.22, 0.34), roughness=0.32, metallic=0.55)
    steel = make_mat("KioskSteel", (0.82, 0.86, 0.90), roughness=0.22, metallic=0.85)
    screen = make_mat("KioskScreen", (0.16, 0.78, 0.98), roughness=0.18, emission=(0.16, 0.78, 0.98), emission_strength=1.35)
    header = make_mat("KioskHeader", (0.98, 0.78, 0.24), roughness=0.3, emission=(0.98, 0.78, 0.24), emission_strength=1.1)

    add_box("BasePedestal", (0, 0, 0.45), (0.72, 0.62, 0.90), chassis, bevel=0.02)
    add_box("UpperHood", (0, 0.04, 1.32), (0.74, 0.54, 0.88), chassis, bevel=0.025)
    add_box("FrontBezel", (0, -0.23, 1.26), (0.62, 0.06, 0.64), steel, bevel=0.01)
    add_box("TouchScreen", (0, -0.265, 1.34), (0.48, 0.02, 0.36), screen, rot=(math.radians(-10), 0, 0), bevel=0.004)
    add_box("PassportShelf", (0, -0.32, 0.94), (0.64, 0.20, 0.05), steel, bevel=0.01)
    add_box("TopSign", (0, -0.22, 1.72), (0.62, 0.04, 0.14), header, bevel=0.005)

    ground_all_and_export("airport_atm_kiosk.glb")


# ─── 7. AIRPORT DEVICE CHARGING STATION + 2 STOOLS ───────────────────────────
def build_charging_station():
    clear_scene()
    white_top = make_mat("ChargeTop", (0.92, 0.94, 0.96), roughness=0.24)
    dark_base = make_mat("ChargeBase", (0.14, 0.19, 0.27), roughness=0.38, metallic=0.55)
    led_cyan = make_mat("ChargeLED", (0.16, 0.86, 0.98), roughness=0.2, emission=(0.16, 0.86, 0.98), emission_strength=1.45)
    chrome = make_mat("StoolChrome", (0.82, 0.85, 0.88), roughness=0.20, metallic=0.90)
    seat = make_mat("StoolSeat", (0.18, 0.38, 0.58), roughness=0.42)

    # High-top power counter (2.2m × 0.72m × 1.05m) with center power pylon
    add_box("CounterBase", (0, 0, 0.48), (1.85, 0.34, 0.96), dark_base, bevel=0.015)
    add_box("CounterTop", (0, 0, 1.00), (2.25, 0.76, 0.08), white_top, bevel=0.015)
    add_box("PowerPylon", (0, 0, 1.32), (1.75, 0.18, 0.56), dark_base, bevel=0.015)
    add_box("LedStripF", (0, -0.095, 1.48), (1.62, 0.02, 0.08), led_cyan, bevel=0.002)
    add_box("LedStripB", (0, 0.095, 1.48), (1.62, 0.02, 0.08), led_cyan, bevel=0.002)

    # 2 High barstools tucked in front
    for sx in (-0.56, 0.56):
        add_cyl(f"StoolBase_{sx}", (sx, -0.58, 0.03), 0.20, 0.05, chrome, verts=14)
        add_cyl(f"StoolStem_{sx}", (sx, -0.58, 0.37), 0.035, 0.66, chrome, verts=10)
        add_cyl(f"StoolPad_{sx}", (sx, -0.58, 0.72), 0.19, 0.08, seat, verts=14)

    ground_all_and_export("airport_charging_station.glb")


# ─── 8. TRIPLE-STREAM AIRPORT TRASH & RECYCLING STATION ──────────────────────
def build_trash_recycling():
    clear_scene()
    steel = make_mat("BinSteel", (0.76, 0.80, 0.84), roughness=0.28, metallic=0.82)
    dark_top = make_mat("BinTop", (0.14, 0.17, 0.22), roughness=0.40, metallic=0.5)
    blue = make_mat("RecycleBlue", (0.14, 0.48, 0.84), roughness=0.35)
    green = make_mat("CompostGreen", (0.20, 0.66, 0.32), roughness=0.35)
    gray = make_mat("TrashGray", (0.30, 0.34, 0.40), roughness=0.42)

    add_box("BinHousing", (0, 0, 0.46), (1.42, 0.52, 0.92), steel, bevel=0.02)
    add_box("TopLid", (0, 0, 0.95), (1.46, 0.56, 0.06), dark_top, bevel=0.01)
    for bx, bmat in ((-0.46, blue), (0.0, green), (0.46, gray)):
        add_box(f"ColorBand_{bx}", (bx, -0.265, 0.76), (0.40, 0.02, 0.18), bmat, bevel=0.004)
        add_box(f"Slot_{bx}", (bx, 0, 0.985), (0.32, 0.22, 0.02), bmat, bevel=0.004)
    add_box("BackSign", (0, 0.24, 1.12), (1.38, 0.04, 0.28), dark_top, bevel=0.008)

    ground_all_and_export("airport_trash_recycling.glb")


# ─── 9. HARDSHELL ROLLING SUITCASE (STATIC & NPC CARRY-ON!) ──────────────────
def build_rolling_suitcase():
    clear_scene()
    shell = make_mat("SuitcaseShell", (0.16, 0.34, 0.56), roughness=0.28, metallic=0.18)
    trim = make_mat("SuitcaseTrim", (0.10, 0.12, 0.16), roughness=0.48, metallic=0.45)
    chrome = make_mat("HandleChrome", (0.82, 0.85, 0.88), roughness=0.22, metallic=0.88)

    # Compact international carry-on roller (0.42m × 0.24m × 0.60m body + extended handle to 1.02m)
    add_box("CaseBody", (0, 0, 0.36), (0.42, 0.24, 0.58), shell, bevel=0.04)
    # Horizontal ribbed hardshell grooves
    for rz in (0.20, 0.36, 0.52):
        add_box(f"Rib_{rz}", (0, 0, rz), (0.435, 0.252, 0.025), trim, bevel=0.005)
    # 4 Spinner wheels
    for wx in (-0.15, 0.15):
        for wy in (-0.08, 0.08):
            add_cyl(f"Wheel_{wx}_{wy}", (wx, wy, 0.035), 0.032, 0.03, trim, rot=(0, math.pi * 0.5, 0), verts=10)
    # Telescoping handle rails + grip
    for hx in (-0.09, 0.09):
        add_cyl(f"Rail_{hx}", (hx, 0.05, 0.82), 0.012, 0.38, chrome, verts=8)
    add_box("HandleGrip", (0, 0.05, 1.01), (0.21, 0.04, 0.04), trim, bevel=0.01)

    ground_all_and_export("airport_rolling_suitcase.glb")


if __name__ == "__main__":
    build_food_kiosk()
    build_coffee_bar()
    build_newsstand_rack()
    build_foodcourt_table()
    build_vending_machine()
    build_atm_kiosk()
    build_charging_station()
    build_trash_recycling()
    build_rolling_suitcase()
    print("All 9 airport dining, retail & fixture GLBs generated!")
