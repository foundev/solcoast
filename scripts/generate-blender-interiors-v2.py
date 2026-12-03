"""
Generates 14 bespoke, beveled, smooth-shaded PBR 3D interior & interactive world models
for Sol Coast using Blender 5.2+ and exports them as compact Draco-compressed GLBs
into public/assets/props/:

  1.  garage_car_lift.glb        — 2-post hydraulic automotive lift with arms & control unit
  2.  garage_toolbox.glb         — Rolling crimson mechanic tool chest with chrome pulls
  3.  garage_tire_rack.glb       — Heavy steel tire rack stacked with alloy sport wheels
  4.  arcade_cabinet.glb         — Retro synthwave neon upright arcade cabinet
  5.  pool_table.glb             — Mahogany & emerald-felt billiard table with racked balls
  6.  bank_vault_door.glb        — Heavy circular steel bank vault door with spoked wheel
  7.  atm_terminal.glb           — Illuminated coastal bank ATM terminal kiosk
  8.  display_pedestal_glass.glb — Luxury illuminated glass watch/jewelry vitrine
  9.  tactical_workbench.glb     — Steel ops planning table with blueprint map & monitors
  10. boat_helm_console.glb      — Teak & chrome marina charter helm & compass console
  11. record_turntable_rack.glb  — Walnut vinyl listening station with dual turntables & LPs
  12. diner_booth.glb            — Retro pastel-turquoise vinyl diner booth & chrome table
  13. stunt_ramp_steel.glb       — Steel chevron-striped urban stunt jump ramp
  14. cash_stash_briefcase.glb   — Brushed aluminum high-value drop briefcase with glowing latch

Run:
  blender --background --python scripts/generate-blender-interiors-v2.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "props"))
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, base_color, roughness=0.4, metallic=0.0, emission=None, emission_strength=0.0, alpha=1.0, coat=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat > 0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.06
    if emission is not None and emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    return mat


def add_bevel_smooth(obj, width=0.015, segments=2):
    if width > 0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = width
        mod.segments = segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.shade_smooth()
    return obj


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.014):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    return add_bevel_smooth(obj, bevel, 2)


def add_cyl(name, radius, depth, loc, mat, rot=(0, 0, 0), verts=20, bevel=0.008):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return add_bevel_smooth(obj, bevel, 2)


def add_sphere(name, radius, loc, mat, scale=(1, 1, 1), segs=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=10, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return obj


def add_torus(name, major_r, minor_r, loc, mat, rot=(0, 0, 0), maj_seg=24, min_seg=10):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=maj_seg,
        minor_segments=min_seg,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return obj


def export_glb(filename):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.convert(target="MESH")
    # Ground mesh bottom at z=0 in Blender space (maps to y=0 in glTF)
    min_z = min(
        (obj.matrix_world @ Vector(corner)).z
        for obj in bpy.context.scene.objects
        if obj.type == "MESH"
        for corner in obj.bound_box
    )
    if abs(min_z) > 1e-4:
        for obj in bpy.context.scene.objects:
            if obj.type == "MESH":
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
    kb = os.path.getsize(out_path) / 1024.0
    print(f"Exported {filename} ({kb:.1f} KB)")


# ── 1. 2-POST HYDRAULIC CAR LIFT ──────────────────────────────────────────────
def build_garage_car_lift():
    clear_scene()
    cyan_steel = make_mat("LiftCyan", (0.04, 0.45, 0.62), roughness=0.32, metallic=0.65, coat=0.3)
    dark_steel = make_mat("DarkSteel", (0.11, 0.13, 0.16), roughness=0.4, metallic=0.82)
    chrome = make_mat("Chrome", (0.86, 0.89, 0.93), roughness=0.14, metallic=0.96)
    yellow = make_mat("SafetyYellow", (0.95, 0.72, 0.08), roughness=0.35, metallic=0.18)
    rubber = make_mat("Rubber", (0.06, 0.06, 0.07), roughness=0.88)

    for side in (-1, 1):
        px = side * 1.48
        # Floor anchor plate + bolts
        add_box(f"Base_{side}", (0.56, 0.62, 0.05), (px, 0, 0.025), dark_steel, bevel=0.008)
        # Main vertical H-column
        add_box(f"Col_{side}", (0.30, 0.34, 3.40), (px, 0, 1.75), cyan_steel, bevel=0.015)
        # Inner hydraulic cylinder
        add_cyl(f"Hyd_{side}", 0.045, 2.7, (px - side * 0.10, 0, 1.45), chrome, bevel=0.005)
        # Lifting carriage
        add_box(f"Carriage_{side}", (0.38, 0.46, 0.68), (px - side * 0.06, 0, 0.95), dark_steel, bevel=0.012)
        # Dual swing arms with yellow rubber lift pads
        for ay in (-0.28, 0.28):
            arm_x = px - side * 0.62
            arm_y = ay * 2.1
            rot_z = side * (0.42 if ay > 0 else -0.42)
            add_box(f"Arm_{side}_{ay}", (0.96, 0.12, 0.10), (arm_x, arm_y * 0.55, 0.68), dark_steel, rot=(0, 0, rot_z), bevel=0.008)
            add_cyl(f"Pad_{side}_{ay}", 0.10, 0.06, (px - side * 0.96, ay * 1.85, 0.76), yellow, bevel=0.006)
            add_cyl(f"PadTop_{side}_{ay}", 0.09, 0.025, (px - side * 0.96, ay * 1.85, 0.80), rubber, bevel=0.004)

    # Overhead equalizer crossbar
    add_box("TopBeam", (3.28, 0.22, 0.20), (0, 0, 3.42), cyan_steel, bevel=0.014)
    add_box("TopStripe", (2.80, 0.24, 0.06), (0, 0, 3.42), yellow, bevel=0.005)
    # Power pack motor on +X post
    add_box("PowerBox", (0.28, 0.26, 0.44), (1.76, 0.16, 1.45), dark_steel, bevel=0.01)
    add_cyl("Motor", 0.10, 0.34, (1.76, 0.16, 1.84), chrome, bevel=0.006)
    export_glb("garage_car_lift.glb")


# ── 2. ROLLING MECHANIC TOOL CHEST ────────────────────────────────────────────
def build_garage_toolbox():
    clear_scene()
    red = make_mat("ToolRed", (0.76, 0.07, 0.10), roughness=0.26, metallic=0.42, coat=0.45)
    chrome = make_mat("Chrome", (0.88, 0.90, 0.94), roughness=0.12, metallic=0.96)
    black = make_mat("MatteBlack", (0.07, 0.08, 0.09), roughness=0.75)

    # Main cabinet body
    add_box("Body", (1.24, 0.56, 0.96), (0, 0, 0.60), red, bevel=0.014)
    # Black rubber top work mat
    add_box("TopMat", (1.20, 0.52, 0.025), (0, 0, 1.095), black, bevel=0.005)
    # 6 drawers + chrome pulls
    drawer_zs = [0.24, 0.40, 0.54, 0.68, 0.80, 0.93]
    drawer_hs = [0.14, 0.13, 0.11, 0.11, 0.10, 0.10]
    for i, (dz, dh) in enumerate(zip(drawer_zs, drawer_hs)):
        add_box(f"Drawer_{i}", (1.14, 0.03, dh - 0.012), (0, 0.285, dz), red, bevel=0.006)
        add_box(f"Pull_{i}", (1.06, 0.035, 0.022), (0, 0.308, dz + dh * 0.22), chrome, bevel=0.004)
    # Side push handle
    add_cyl("HandleTop", 0.018, 0.44, (0.69, 0, 0.96), chrome, rot=(math.pi / 2, 0, 0), bevel=0.003)
    for sy in (-0.18, 0.18):
        add_cyl(f"HandleArm_{sy}", 0.014, 0.12, (0.64, sy, 0.96), chrome, rot=(0, math.pi / 2, 0), bevel=0.003)
    # 4 caster wheels
    for sx in (-0.50, 0.50):
        for sy in (-0.20, 0.20):
            add_cyl(f"Wheel_{sx}_{sy}", 0.06, 0.045, (sx, sy, 0.06), black, rot=(math.pi / 2, 0, 0), bevel=0.005)
    export_glb("garage_toolbox.glb")


# ── 3. SPORT TIRE & ALLOY WHEEL RACK ──────────────────────────────────────────
def build_garage_tire_rack():
    clear_scene()
    steel = make_mat("RackSteel", (0.12, 0.15, 0.20), roughness=0.45, metallic=0.8)
    rubber = make_mat("TireRubber", (0.05, 0.055, 0.06), roughness=0.88)
    alloy = make_mat("AlloyRim", (0.82, 0.85, 0.90), roughness=0.18, metallic=0.95)
    gold_rim = make_mat("GoldRim", (0.85, 0.65, 0.22), roughness=0.22, metallic=0.92)

    # Vertical posts
    for sx in (-0.95, 0.95):
        for sy in (-0.26, 0.26):
            add_box(f"Post_{sx}_{sy}", (0.06, 0.06, 1.88), (sx, sy, 0.94), steel, bevel=0.006)
    # Two horizontal rail tiers
    for rz in (0.48, 1.32):
        for sy in (-0.22, 0.22):
            add_box(f"Rail_{rz}_{sy}", (1.94, 0.05, 0.06), (0, sy, rz), steel, bevel=0.005)
        # 5 sport tires per tier
        for ti in range(5):
            tx = -0.68 + ti * 0.34
            add_torus(f"Tire_{rz}_{ti}", 0.22, 0.11, (tx, 0, rz + 0.26), rubber, rot=(0, math.pi / 2, 0), maj_seg=20, min_seg=10)
            rim_mat = gold_rim if (rz > 1.0 and ti % 2 == 0) else alloy
            add_cyl(f"Rim_{rz}_{ti}", 0.17, 0.14, (tx, 0, rz + 0.26), rim_mat, rot=(0, math.pi / 2, 0), verts=14, bevel=0.006)
    export_glb("garage_tire_rack.glb")


# ── 4. SYNTHWAVE NEON ARCADE CABINET ──────────────────────────────────────────
def build_arcade_cabinet():
    clear_scene()
    body = make_mat("CabBody", (0.07, 0.06, 0.14), roughness=0.32, metallic=0.25, coat=0.3)
    pink = make_mat("NeonPink", (1.0, 0.18, 0.58), roughness=0.2, emission=(1.0, 0.18, 0.58), emission_strength=3.0)
    cyan = make_mat("NeonCyan", (0.12, 0.95, 1.0), roughness=0.2, emission=(0.12, 0.95, 1.0), emission_strength=2.8)
    screen = make_mat("CRTScreen", (0.12, 0.72, 0.98), roughness=0.08, emission=(0.18, 0.55, 0.95), emission_strength=2.2, coat=0.8)
    chrome = make_mat("Chrome", (0.85, 0.88, 0.92), roughness=0.16, metallic=0.92)
    red_btn = make_mat("BtnRed", (0.95, 0.16, 0.24), roughness=0.25)

    # Lower cabinet pedestal
    add_box("Base", (0.72, 0.74, 0.96), (0, 0, 0.48), body, bevel=0.015)
    # Upper monitor hood
    add_box("Upper", (0.72, 0.62, 0.94), (0, -0.06, 1.42), body, bevel=0.015)
    # Control deck jutting forward
    add_box("Deck", (0.72, 0.34, 0.14), (0, 0.30, 0.98), body, rot=(0.14, 0, 0), bevel=0.012)
    # Tilted glowing CRT screen
    add_box("Screen", (0.56, 0.05, 0.44), (0, 0.18, 1.38), screen, rot=(-0.24, 0, 0), bevel=0.006)
    # Glowing marquee header
    add_box("Marquee", (0.64, 0.06, 0.22), (0, 0.26, 1.76), pink, rot=(-0.12, 0, 0), bevel=0.006)
    # Side T-molding cyan neon strips
    for sx in (-0.365, 0.365):
        add_box(f"TrimLow_{sx}", (0.025, 0.03, 0.96), (sx, 0.36, 0.48), cyan, bevel=0.004)
        add_box(f"TrimUp_{sx}", (0.025, 0.03, 0.88), (sx, 0.24, 1.42), cyan, bevel=0.004)
    # Joysticks & arcade buttons
    for jx in (-0.18, 0.12):
        add_cyl(f"Stick_{jx}", 0.012, 0.09, (jx, 0.30, 1.09), chrome, bevel=0.002)
        add_sphere(f"Knob_{jx}", 0.026, (jx, 0.30, 1.14), red_btn)
    for bi in range(4):
        add_cyl(f"Btn_{bi}", 0.018, 0.02, (-0.06 + bi * 0.07, 0.34 + (bi % 2) * 0.04, 1.06), pink if bi % 2 == 0 else cyan, bevel=0.003)
    # Coin door
    add_box("CoinDoor", (0.34, 0.04, 0.32), (0, 0.37, 0.52), chrome, bevel=0.006)
    export_glb("arcade_cabinet.glb")


# ── 5. MAHOGANY & EMERALD POOL TABLE ──────────────────────────────────────────
def build_pool_table():
    clear_scene()
    wood = make_mat("Mahogany", (0.28, 0.12, 0.06), roughness=0.30, coat=0.45)
    felt = make_mat("EmeraldFelt", (0.04, 0.42, 0.24), roughness=0.88)
    brass = make_mat("Brass", (0.86, 0.68, 0.24), roughness=0.22, metallic=0.94)
    dark = make_mat("Pocket", (0.03, 0.03, 0.04), roughness=0.9)
    white = make_mat("CueBall", (0.96, 0.95, 0.90), roughness=0.12, coat=0.6)
    ball_cols = [
        make_mat("Ball1", (0.95, 0.78, 0.08), roughness=0.12, coat=0.6),
        make_mat("Ball2", (0.12, 0.32, 0.85), roughness=0.12, coat=0.6),
        make_mat("Ball3", (0.86, 0.12, 0.16), roughness=0.12, coat=0.6),
        make_mat("Ball8", (0.05, 0.05, 0.06), roughness=0.12, coat=0.6),
    ]

    # Legs
    for sx in (-0.54, 0.54):
        for sy in (-0.98, 0.98):
            add_cyl(f"Leg_{sx}_{sy}", 0.09, 0.74, (sx, sy, 0.37), wood, verts=14, bevel=0.008)
            add_cyl(f"Foot_{sx}_{sy}", 0.10, 0.06, (sx, sy, 0.03), brass, verts=14, bevel=0.005)
    # Apron & table frame
    add_box("Apron", (1.36, 2.36, 0.20), (0, 0, 0.76), wood, bevel=0.015)
    # Playing slate felt
    add_box("Felt", (1.16, 2.16, 0.04), (0, 0, 0.87), felt, bevel=0.004)
    # Cushion rails
    for sx in (-0.64, 0.64):
        add_box(f"RailX_{sx}", (0.14, 2.38, 0.08), (sx, 0, 0.90), wood, bevel=0.012)
    for sy in (-1.14, 1.14):
        add_box(f"RailY_{sy}", (1.38, 0.14, 0.08), (0, sy, 0.90), wood, bevel=0.012)
    # 6 brass corner & side pockets
    for px, py in [(-0.62, -1.12), (0.62, -1.12), (-0.62, 1.12), (0.62, 1.12), (-0.64, 0), (0.64, 0)]:
        add_cyl(f"Pocket_{px}_{py}", 0.075, 0.06, (px, py, 0.915), dark, bevel=0.004)
        add_torus(f"PBrass_{px}_{py}", 0.078, 0.012, (px, py, 0.94), brass)
    # Cue ball + triangle rack of billiard balls
    add_sphere("CueBall", 0.032, (0, 0.62, 0.922), white)
    idx = 0
    for row in range(4):
        for col in range(row + 1):
            bx = (col - row * 0.5) * 0.068
            by = -0.35 - row * 0.060
            add_sphere(f"Ball_{idx}", 0.032, (bx, by, 0.922), ball_cols[idx % len(ball_cols)])
            idx += 1
    export_glb("pool_table.glb")


# ── 6. HEAVY CIRCULAR STEEL BANK VAULT DOOR ───────────────────────────────────
def build_bank_vault_door():
    clear_scene()
    steel = make_mat("BrushedSteel", (0.62, 0.66, 0.72), roughness=0.24, metallic=0.94)
    dark_steel = make_mat("VaultFrame", (0.18, 0.21, 0.26), roughness=0.38, metallic=0.88)
    brass = make_mat("VaultBrass", (0.88, 0.70, 0.28), roughness=0.20, metallic=0.95)
    led = make_mat("VaultCyan", (0.14, 0.95, 1.0), roughness=0.2, emission=(0.14, 0.95, 1.0), emission_strength=2.5)

    # Outer reinforced steel surround frame
    add_box("Surround", (2.85, 0.44, 2.85), (0, 0, 1.425), dark_steel, bevel=0.025)
    # Massive circular vault door slab
    add_cyl("DoorDrum", 1.18, 0.34, (0, 0.18, 1.42), steel, rot=(math.pi / 2, 0, 0), verts=36, bevel=0.02)
    add_torus("DoorBezel", 1.19, 0.07, (0, 0.32, 1.42), brass, rot=(math.pi / 2, 0, 0), maj_seg=36, min_seg=12)
    # 12 perimeter locking bolts
    for i in range(12):
        ang = (i / 12.0) * math.pi * 2
        bx = math.cos(ang) * 1.12
        bz = 1.42 + math.sin(ang) * 1.12
        add_cyl(f"Bolt_{i}", 0.05, 0.22, (bx, 0.22, bz), brass, rot=(0, math.pi / 2, ang), verts=12, bevel=0.005)
    # Heavy hinge assembly on right side
    add_box("HingeBar", (0.46, 0.26, 1.45), (1.16, 0.32, 1.42), dark_steel, bevel=0.015)
    # Spoked central locking wheel
    add_torus("WheelRim", 0.42, 0.036, (0, 0.46, 1.42), brass, rot=(math.pi / 2, 0, 0), maj_seg=28, min_seg=10)
    add_cyl("WheelHub", 0.13, 0.22, (0, 0.41, 1.42), dark_steel, rot=(math.pi / 2, 0, 0), verts=18, bevel=0.008)
    for sp in range(5):
        ang = (sp / 5.0) * math.pi * 2
        add_cyl(f"Spoke_{sp}", 0.022, 0.40, (math.cos(ang) * 0.21, 0.46, 1.42 + math.sin(ang) * 0.21), brass, rot=(0, math.pi / 2, ang), verts=10, bevel=0.003)
    # Digital biometric keypad beside vault
    add_box("Keypad", (0.24, 0.08, 0.36), (-1.18, 0.24, 1.38), dark_steel, bevel=0.008)
    add_box("KeypadLED", (0.16, 0.03, 0.09), (-1.18, 0.28, 1.46), led, bevel=0.003)
    export_glb("bank_vault_door.glb")


# ── 7. ILLUMINATED BANK ATM TERMINAL ──────────────────────────────────────────
def build_atm_terminal():
    clear_scene()
    chassis = make_mat("ATMShell", (0.12, 0.16, 0.24), roughness=0.30, metallic=0.55)
    silver = make_mat("ATMTrim", (0.78, 0.82, 0.88), roughness=0.20, metallic=0.92)
    screen = make_mat("ATMScreen", (0.08, 0.88, 0.72), roughness=0.1, emission=(0.08, 0.88, 0.72), emission_strength=2.2)
    header = make_mat("ATMHeader", (0.14, 0.92, 1.0), roughness=0.2, emission=(0.14, 0.92, 1.0), emission_strength=2.6)

    add_box("Base", (0.74, 0.62, 1.05), (0, 0, 0.525), chassis, bevel=0.016)
    add_box("Top", (0.74, 0.52, 0.86), (0, -0.05, 1.48), chassis, bevel=0.016)
    add_box("Hood", (0.76, 0.64, 0.12), (0, 0.01, 1.92), chassis, bevel=0.012)
    add_box("BannerGlow", (0.64, 0.04, 0.14), (0, 0.33, 1.82), header, bevel=0.004)
    add_box("Screen", (0.44, 0.04, 0.34), (-0.04, 0.22, 1.44), screen, rot=(-0.18, 0, 0), bevel=0.005)
    add_box("Keypad", (0.34, 0.20, 0.06), (-0.04, 0.30, 1.08), silver, rot=(0.25, 0, 0), bevel=0.006)
    add_box("CashSlot", (0.28, 0.04, 0.07), (-0.04, 0.315, 0.90), silver, bevel=0.004)
    add_box("CardSlot", (0.12, 0.05, 0.06), (0.24, 0.24, 1.38), header, bevel=0.004)
    export_glb("atm_terminal.glb")


# ── 8. LUXURY ILLUMINATED GLASS VITRINE ───────────────────────────────────────
def build_display_pedestal_glass():
    clear_scene()
    marble = make_mat("BlackMarble", (0.09, 0.10, 0.13), roughness=0.18, metallic=0.1, coat=0.55)
    gold = make_mat("BrushedGold", (0.88, 0.72, 0.32), roughness=0.20, metallic=0.95)
    glass = make_mat("ClearGlass", (0.85, 0.95, 1.0), roughness=0.05, metallic=0.05, alpha=0.28, coat=1.0)
    velvet = make_mat("Velvet", (0.14, 0.08, 0.20), roughness=0.88)
    gem = make_mat("JewelGlow", (0.28, 0.96, 1.0), roughness=0.08, emission=(0.28, 0.96, 1.0), emission_strength=2.2)

    add_box("Plinth", (0.86, 0.86, 1.04), (0, 0, 0.52), marble, bevel=0.015)
    add_box("GoldTrimLow", (0.90, 0.90, 0.05), (0, 0, 0.04), gold, bevel=0.006)
    add_box("GoldTrimTop", (0.90, 0.90, 0.05), (0, 0, 1.04), gold, bevel=0.006)
    # Velvet jewelry pillow + glowing watch/gem sculpture inside
    add_box("Pillow", (0.42, 0.42, 0.08), (0, 0, 1.10), velvet, bevel=0.015)
    add_torus("WatchRing", 0.11, 0.025, (0, 0, 1.25), gold, rot=(0.35, 0.2, 0))
    add_sphere("CenterGem", 0.075, (0, 0, 1.28), gem)
    # Glass enclosure + thin gold corner mullions
    add_box("GlassCube", (0.78, 0.78, 0.72), (0, 0, 1.42), glass, bevel=0.005)
    for sx in (-0.39, 0.39):
        for sy in (-0.39, 0.39):
            add_box(f"Mullion_{sx}_{sy}", (0.025, 0.025, 0.74), (sx, sy, 1.43), gold, bevel=0.003)
    add_box("TopCap", (0.82, 0.82, 0.04), (0, 0, 1.80), gold, bevel=0.006)
    export_glb("display_pedestal_glass.glb")


# ── 9. SAFEHOUSE OPS PLANNING WORKBENCH ───────────────────────────────────────
def build_tactical_workbench():
    clear_scene()
    steel = make_mat("FrameSteel", (0.12, 0.14, 0.18), roughness=0.40, metallic=0.82)
    wood = make_mat("ButcherBlock", (0.48, 0.33, 0.19), roughness=0.45)
    blueprint = make_mat("CityMap", (0.06, 0.28, 0.56), roughness=0.55, emission=(0.06, 0.36, 0.65), emission_strength=0.9)
    screen = make_mat("OpsScreen", (0.10, 0.92, 0.78), roughness=0.12, emission=(0.10, 0.92, 0.78), emission_strength=2.2)
    case_mat = make_mat("GearCase", (0.16, 0.18, 0.15), roughness=0.52, metallic=0.25)

    # Heavy steel workbench legs & frame
    for sx in (-0.98, 0.98):
        for sy in (-0.42, 0.42):
            add_box(f"Leg_{sx}_{sy}", (0.07, 0.07, 0.86), (sx, sy, 0.43), steel, bevel=0.006)
    add_box("LowerShelf", (1.92, 0.82, 0.04), (0, 0, 0.24), steel, bevel=0.006)
    add_box("TopSlab", (2.12, 0.98, 0.07), (0, 0, 0.89), wood, bevel=0.01)
    # Glowing blueprint map spread across center
    add_box("Blueprint", (1.02, 0.66, 0.012), (-0.12, 0.02, 0.932), blueprint, rot=(0, 0, 0.04), bevel=0.002)
    # Dual curved ops monitors mounted on rear riser
    add_box("Stand", (0.12, 0.12, 0.34), (0.64, -0.32, 1.09), steel, bevel=0.005)
    add_box("MonL", (0.56, 0.04, 0.34), (0.42, -0.28, 1.24), steel, rot=(0, 0, -0.18), bevel=0.006)
    add_box("ScrL", (0.50, 0.02, 0.28), (0.42, -0.255, 1.24), screen, rot=(0, 0, -0.18), bevel=0.003)
    add_box("MonR", (0.56, 0.04, 0.34), (0.88, -0.24, 1.24), steel, rot=(0, 0, 0.22), bevel=0.006)
    add_box("ScrR", (0.50, 0.02, 0.28), (0.88, -0.215, 1.24), screen, rot=(0, 0, 0.22), bevel=0.003)
    # Gear cases stowed on lower shelf
    add_box("Case1", (0.62, 0.44, 0.24), (-0.52, 0, 0.38), case_mat, bevel=0.012)
    add_box("Case2", (0.54, 0.42, 0.22), (0.34, 0, 0.37), case_mat, rot=(0, 0, 0.14), bevel=0.012)
    export_glb("tactical_workbench.glb")


# ── 10. MARINA CHARTER HELM & COMPASS CONSOLE ─────────────────────────────────
def build_boat_helm_console():
    clear_scene()
    teak = make_mat("TeakWood", (0.45, 0.26, 0.12), roughness=0.34, coat=0.45)
    white = make_mat("MarineWhite", (0.94, 0.96, 0.98), roughness=0.22, coat=0.6)
    brass = make_mat("MarineBrass", (0.88, 0.70, 0.26), roughness=0.20, metallic=0.94)
    radar = make_mat("RadarGlow", (0.10, 0.88, 0.96), roughness=0.12, emission=(0.10, 0.88, 0.96), emission_strength=2.0)

    add_box("Pedestal", (1.68, 0.82, 1.06), (0, 0, 0.53), white, bevel=0.02)
    add_box("TeakTop", (1.76, 0.88, 0.07), (0, 0, 1.09), teak, bevel=0.012)
    # Slanted marine navigation dash
    add_box("Dash", (1.42, 0.38, 0.26), (0, -0.14, 1.24), teak, rot=(-0.38, 0, 0), bevel=0.012)
    add_box("ChartPlotter", (0.56, 0.04, 0.28), (-0.28, -0.02, 1.28), radar, rot=(-0.38, 0, 0), bevel=0.005)
    # Brass ship's wheel mounted on front-right
    add_torus("HelmRim", 0.24, 0.022, (0.34, 0.20, 1.22), brass, rot=(0.95, 0, 0), maj_seg=24, min_seg=10)
    add_cyl("HelmHub", 0.06, 0.14, (0.34, 0.14, 1.18), brass, rot=(0.95, 0, 0), verts=14, bevel=0.004)
    # Brass binnacle compass dome
    add_sphere("Compass", 0.11, (0.34, -0.14, 1.38), brass)
    export_glb("boat_helm_console.glb")


# ── 11. VINYL RECORD TURNTABLE & LP CRATE RACK ────────────────────────────────
def build_record_turntable_rack():
    clear_scene()
    walnut = make_mat("Walnut", (0.30, 0.17, 0.09), roughness=0.36, coat=0.35)
    silver = make_mat("TurntableAlum", (0.82, 0.85, 0.90), roughness=0.22, metallic=0.92)
    vinyl = make_mat("VinylBlack", (0.04, 0.04, 0.05), roughness=0.18, coat=0.6)
    warm_glow = make_mat("TubeAmber", (1.0, 0.62, 0.18), roughness=0.2, emission=(1.0, 0.62, 0.18), emission_strength=2.5)
    sleeve_cols = [
        make_mat("LP1", (0.95, 0.28, 0.52), roughness=0.5),
        make_mat("LP2", (0.14, 0.82, 0.90), roughness=0.5),
        make_mat("LP3", (0.96, 0.76, 0.22), roughness=0.5),
    ]

    # Credenza body & legs
    for sx in (-0.82, 0.82):
        for sy in (-0.24, 0.24):
            add_cyl(f"Leg_{sx}_{sy}", 0.028, 0.22, (sx, sy, 0.11), walnut, bevel=0.004)
    add_box("Cabinet", (1.84, 0.58, 0.68), (0, 0, 0.56), walnut, bevel=0.014)
    # LP record sleeves lined up in front bays
    for i in range(12):
        lx = -0.74 + i * 0.134
        add_box(f"LP_{i}", (0.045, 0.36, 0.34), (lx, 0.12, 0.56), sleeve_cols[i % len(sleeve_cols)], bevel=0.003)
    # Dual turntables + center tube amp on top
    for sx in (-0.54, 0.54):
        add_box(f"Deck_{sx}", (0.50, 0.42, 0.07), (sx, 0, 0.935), silver, bevel=0.008)
        add_cyl(f"Platter_{sx}", 0.16, 0.025, (sx - 0.04, 0, 0.98), vinyl, verts=24, bevel=0.003)
        add_cyl(f"Label_{sx}", 0.055, 0.028, (sx - 0.04, 0, 0.982), warm_glow, verts=16, bevel=0.002)
    add_box("Amp", (0.36, 0.32, 0.12), (0, -0.02, 0.96), vinyl, bevel=0.008)
    for tx in (-0.08, 0.0, 0.08):
        add_cyl(f"Tube_{tx}", 0.022, 0.08, (tx, -0.02, 1.05), warm_glow, verts=12, bevel=0.004)
    export_glb("record_turntable_rack.glb")


# ── 12. RETRO PASTEL DINER BOOTH SET ──────────────────────────────────────────
def build_diner_booth():
    clear_scene()
    teal = make_mat("DinerTeal", (0.10, 0.74, 0.72), roughness=0.38, coat=0.35)
    cream = make_mat("DinerCream", (0.96, 0.93, 0.86), roughness=0.32, coat=0.3)
    chrome = make_mat("Chrome", (0.88, 0.90, 0.94), roughness=0.14, metallic=0.96)

    # Twin facing cushioned diner benches
    for sy in (-0.78, 0.78):
        add_box(f"Seat_{sy}", (1.36, 0.52, 0.44), (0, sy, 0.22), teal, bevel=0.03)
        add_box(f"Back_{sy}", (1.36, 0.16, 0.66), (0, sy + (0.22 if sy > 0 else -0.22), 0.74), teal, bevel=0.03)
        add_box(f"Stripe_{sy}", (1.32, 0.18, 0.10), (0, sy + (0.21 if sy > 0 else -0.21), 0.86), cream, bevel=0.015)
    # Center chrome pedestal Formica table
    add_cyl("TableBase", 0.24, 0.04, (0, 0, 0.02), chrome, bevel=0.005)
    add_cyl("TablePost", 0.055, 0.72, (0, 0, 0.38), chrome, bevel=0.004)
    add_box("TableTop", (1.28, 0.74, 0.055), (0, 0, 0.75), cream, bevel=0.012)
    add_box("TableEdge", (1.31, 0.77, 0.035), (0, 0, 0.75), chrome, bevel=0.006)
    export_glb("diner_booth.glb")


# ── 13. URBAN STEEL STUNT JUMP RAMP ───────────────────────────────────────────
def build_stunt_ramp_steel():
    clear_scene()
    steel = make_mat("RampDeck", (0.16, 0.19, 0.24), roughness=0.52, metallic=0.68)
    yellow = make_mat("RampYellow", (0.98, 0.74, 0.08), roughness=0.32, emission=(0.98, 0.68, 0.05), emission_strength=0.45)
    cyan = make_mat("RampGlow", (0.10, 0.94, 1.0), roughness=0.2, emission=(0.10, 0.94, 1.0), emission_strength=2.6)

    # Sculpted wedge mesh: width 5.6m (X), length 11.0m (Y: -5.5 entry -> +5.5 launch lip), height 2.15m (Z)
    mesh = bpy.data.meshes.new("RampWedge")
    bm = bmesh.new()
    hw = 2.8
    hl = 5.5
    h = 2.15
    v0 = bm.verts.new((-hw, -hl, 0.0))
    v1 = bm.verts.new((hw, -hl, 0.0))
    v2 = bm.verts.new((hw, hl, 0.0))
    v3 = bm.verts.new((-hw, hl, 0.0))
    v4 = bm.verts.new((hw, hl, h))
    v5 = bm.verts.new((-hw, hl, h))
    v6 = bm.verts.new((hw, -hl, 0.08))
    v7 = bm.verts.new((-hw, -hl, 0.08))
    bm.faces.new((v0, v1, v2, v3))  # bottom
    bm.faces.new((v7, v6, v4, v5))  # sloped deck
    bm.faces.new((v3, v2, v4, v5))  # rear vertical wall
    bm.faces.new((v0, v3, v5, v7))  # left side
    bm.faces.new((v1, v6, v4, v2))  # right side
    bm.faces.new((v0, v7, v6, v1))  # entry lip
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("RampWedge", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(steel)
    add_bevel_smooth(obj, 0.025, 2)

    # Glowing side safety rails + yellow chevron guide bars along the slope
    slope_ang = math.atan2(h - 0.08, hl * 2)
    hyp = math.hypot(hl * 2, h - 0.08)
    for sx in (-2.72, 2.72):
        add_box(f"Rail_{sx}", (0.16, hyp, 0.16), (sx, 0, h * 0.5 + 0.12), yellow, rot=(slope_ang, 0, 0), bevel=0.01)
        add_box(f"Neon_{sx}", (0.06, hyp * 0.96, 0.06), (sx, 0, h * 0.5 + 0.22), cyan, rot=(slope_ang, 0, 0), bevel=0.005)
    for ci in range(4):
        t = 0.20 + ci * 0.20
        cy = -hl + t * (hl * 2)
        cz = 0.08 + t * (h - 0.08) + 0.03
        add_box(f"Chevron_{ci}", (3.4, 0.36, 0.04), (0, cy, cz), yellow, rot=(slope_ang, 0, 0), bevel=0.004)
    export_glb("stunt_ramp_steel.glb")


# ── 14. GLOWING HIGH-VALUE CASH BRIEFCASE ─────────────────────────────────────
def build_cash_stash_briefcase():
    clear_scene()
    alu = make_mat("BrushedAlum", (0.78, 0.82, 0.88), roughness=0.22, metallic=0.94)
    dark = make_mat("CornerGuard", (0.10, 0.12, 0.16), roughness=0.45, metallic=0.72)
    gold = make_mat("GlowLatch", (1.0, 0.82, 0.22), roughness=0.18, metallic=0.85, emission=(1.0, 0.78, 0.18), emission_strength=3.2)
    mint = make_mat("CashStrip", (0.20, 0.98, 0.65), roughness=0.2, emission=(0.20, 0.98, 0.65), emission_strength=3.0)

    add_box("CaseBody", (0.64, 0.22, 0.44), (0, 0, 0.24), alu, bevel=0.018)
    add_box("SeamGlow", (0.65, 0.03, 0.45), (0, 0, 0.24), mint, bevel=0.004)
    for sx in (-0.28, 0.28):
        for sz in (0.06, 0.42):
            add_box(f"Corner_{sx}_{sz}", (0.10, 0.24, 0.10), (sx, 0, sz), dark, bevel=0.008)
        add_box(f"Latch_{sx}", (0.07, 0.25, 0.05), (sx * 0.65, 0, 0.46), gold, bevel=0.004)
    # Top carrying handle
    add_box("HandleBar", (0.20, 0.05, 0.04), (0, 0, 0.54), dark, bevel=0.008)
    for sx in (-0.09, 0.09):
        add_box(f"HandlePost_{sx}", (0.03, 0.04, 0.09), (sx, 0, 0.49), dark, bevel=0.004)
    export_glb("cash_stash_briefcase.glb")


if __name__ == "__main__":
    build_garage_car_lift()
    build_garage_toolbox()
    build_garage_tire_rack()
    build_arcade_cabinet()
    build_pool_table()
    build_bank_vault_door()
    build_atm_terminal()
    build_display_pedestal_glass()
    build_tactical_workbench()
    build_boat_helm_console()
    build_record_turntable_rack()
    build_diner_booth()
    build_stunt_ramp_steel()
    build_cash_stash_briefcase()
    print("All 14 new Blender 5.2 GLB assets generated successfully!")
