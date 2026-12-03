"""
Generates 12 additional bespoke, beveled, smooth-shaded PBR 3D interior & world models
for Sol Coast (Round 2 Expansion) using Blender 5.2+ and exports them as compact
Draco-compressed GLBs into public/assets/props/:

  1.  casino_roulette_table.glb — Luxury mahogany & emerald roulette table with brass wheel
  2.  casino_slot_machine.glb   — Glowing neon coastal slot machine with 3 reels & lever
  3.  gym_weight_bench.glb      — Olympic barbell press bench with chrome rack & plates
  4.  gym_treadmill.glb         — Digital coastal fitness treadmill with telemetry display
  5.  hospital_exam_bed.glb     — Clinical coastal medical exam bed with side rails & IV pole
  6.  medical_monitor_cart.glb  — Rolling vitals monitor & defibrillator cart with ECG glow
  7.  police_dispatch_desk.glb  — Precinct tactical dispatch console with triple radar displays
  8.  holding_cell_bars.glb     — Brushed-steel precinct holding cell barred partition & bench
  9.  cinema_projector_rig.glb  — Art Deco cinema film projector pedestal with twin reels
  10. recording_mixing_desk.glb — 32-channel studio mixing console with studio monitors
  11. surfboard_rack.glb        — Cedar coastal rack holding 4 colorful Miami surfboards
  12. helicopter_pad_beacon.glb — Illuminated coastal helipad windsock & perimeter beacon

Run:
  blender --background --python scripts/generate-blender-interiors-v3.py
"""
import math
import os
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "props"))
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, base_color, roughness=0.4, metallic=0.0, emission=None, emission_strength=0.0, coat=0.0):
    mat = bpy.data.materials.new(name=name)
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
    return mat


def add_bevel_smooth(obj, width=0.014, segments=2):
    if width > 0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = width
        mod.segments = segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.shade_smooth()
    return obj


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.012):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    return add_bevel_smooth(obj, bevel, 2)


def add_cyl(name, radius, depth, loc, mat, rot=(0, 0, 0), verts=20, bevel=0.006):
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


# ── 1. CASINO ROULETTE TABLE ──────────────────────────────────────────────────
def build_casino_roulette_table():
    clear_scene()
    wood = make_mat("CasinoMahogany", (0.26, 0.10, 0.06), roughness=0.28, coat=0.5)
    felt = make_mat("CasinoEmerald", (0.03, 0.44, 0.28), roughness=0.88)
    brass = make_mat("CasinoBrass", (0.90, 0.72, 0.24), roughness=0.18, metallic=0.95)
    leather = make_mat("RimLeather", (0.12, 0.08, 0.09), roughness=0.45, coat=0.2)
    red_chip = make_mat("ChipRed", (0.92, 0.14, 0.22), roughness=0.35)
    cyan_chip = make_mat("ChipCyan", (0.14, 0.88, 0.96), roughness=0.35)
    gold_chip = make_mat("ChipGold", (0.96, 0.78, 0.18), roughness=0.35)

    # Pedestal legs
    for sx in (-0.75, 0.75):
        add_cyl(f"Ped_{sx}", 0.22, 0.76, (sx, 0, 0.38), wood, verts=18, bevel=0.01)
        add_cyl(f"PedFoot_{sx}", 0.32, 0.06, (sx, 0, 0.03), brass, verts=18, bevel=0.005)
    # Table base & emerald betting layout
    add_box("TableBody", (2.36, 1.24, 0.16), (0, 0, 0.82), wood, bevel=0.02)
    add_box("FeltDeck", (2.10, 0.98, 0.04), (0, 0, 0.91), felt, bevel=0.005)
    # Padded armrest rim
    for sy in (-0.58, 0.58):
        add_box(f"ArmY_{sy}", (2.38, 0.12, 0.09), (0, sy, 0.93), leather, bevel=0.025)
    for sx in (-1.14, 1.14):
        add_box(f"ArmX_{sx}", (0.12, 1.24, 0.09), (sx, 0, 0.93), leather, bevel=0.025)
    # Sculpted roulette bowl & spinning brass turret on left end
    add_cyl("WheelBowl", 0.38, 0.14, (-0.64, 0, 0.96), wood, verts=28, bevel=0.015)
    add_cyl("WheelInner", 0.30, 0.15, (-0.64, 0, 0.97), red_chip, verts=24, bevel=0.006)
    add_cyl("Turret", 0.07, 0.20, (-0.64, 0, 1.04), brass, verts=16, bevel=0.005)
    add_torus("WheelBrass", 0.34, 0.018, (-0.64, 0, 1.03), brass)
    # Chip stacks on betting grid
    for i, (cx, cy, cm) in enumerate([
        (0.20, -0.22, red_chip),
        (0.32, -0.18, cyan_chip),
        (0.58, 0.15, gold_chip),
        (0.72, 0.05, red_chip),
    ]):
        add_cyl(f"ChipStack_{i}", 0.04, 0.08 + (i % 2) * 0.04, (cx, cy, 0.97), cm, verts=14, bevel=0.003)
    export_glb("casino_roulette_table.glb")


# ── 2. NEON CASINO SLOT MACHINE ───────────────────────────────────────────────
def build_casino_slot_machine():
    clear_scene()
    shell = make_mat("SlotShell", (0.10, 0.08, 0.16), roughness=0.25, metallic=0.65, coat=0.4)
    gold = make_mat("SlotGold", (0.92, 0.72, 0.22), roughness=0.18, metallic=0.95)
    pink = make_mat("SlotPink", (1.0, 0.20, 0.60), roughness=0.2, emission=(1.0, 0.20, 0.60), emission_strength=3.0)
    mint = make_mat("SlotMint", (0.14, 0.96, 0.72), roughness=0.2, emission=(0.14, 0.96, 0.72), emission_strength=2.6)
    reel = make_mat("ReelWhite", (0.96, 0.95, 0.92), roughness=0.22, emission=(0.9, 0.88, 0.75), emission_strength=0.6)

    add_box("Pedestal", (0.72, 0.62, 0.82), (0, 0, 0.41), shell, bevel=0.016)
    add_box("Cabinet", (0.72, 0.54, 1.04), (0, -0.04, 1.34), shell, bevel=0.016)
    add_box("TopCrown", (0.64, 0.36, 0.26), (0, -0.04, 1.98), pink, bevel=0.014)
    add_box("Tray", (0.66, 0.22, 0.10), (0, 0.34, 0.84), gold, bevel=0.01)
    # 3 Illuminated Spinning Reels
    for ri, rx in enumerate((-0.17, 0.0, 0.17)):
        add_cyl(f"Reel_{ri}", 0.14, 0.13, (rx, 0.14, 1.28), reel, rot=(0, math.pi / 2, 0), verts=18, bevel=0.004)
    # Glowing trim bars
    for sx in (-0.365, 0.365):
        add_box(f"Trim_{sx}", (0.03, 0.04, 1.72), (sx, 0.23, 1.05), mint, bevel=0.005)
    # Pull lever on right side
    add_cyl("LeverArm", 0.018, 0.42, (0.42, 0.08, 1.24), gold, rot=(-0.25, 0, 0), bevel=0.003)
    add_sphere("LeverBall", 0.048, (0.42, 0.14, 1.44), pink)
    export_glb("casino_slot_machine.glb")


# ── 3. OLYMPIC WEIGHT BENCH & BARBELL RACK ────────────────────────────────────
def build_gym_weight_bench():
    clear_scene()
    frame = make_mat("GymSteel", (0.11, 0.13, 0.17), roughness=0.35, metallic=0.84)
    pad = make_mat("GymLeather", (0.08, 0.09, 0.11), roughness=0.58)
    chrome = make_mat("BarChrome", (0.88, 0.91, 0.95), roughness=0.12, metallic=0.96)
    plate_blue = make_mat("Plate45", (0.10, 0.46, 0.86), roughness=0.45)
    plate_red = make_mat("Plate25", (0.86, 0.16, 0.20), roughness=0.45)

    # Bench base & upholstered back/seat pad
    add_box("FrameRail", (0.14, 1.38, 0.08), (0, 0, 0.34), frame, bevel=0.008)
    for sy in (-0.56, 0.56):
        add_box(f"Foot_{sy}", (0.58, 0.10, 0.07), (0, sy, 0.035), frame, bevel=0.006)
        add_box(f"Post_{sy}", (0.09, 0.09, 0.34), (0, sy, 0.20), frame, bevel=0.006)
    add_box("Pad", (0.34, 1.32, 0.09), (0, 0.06, 0.44), pad, bevel=0.018)
    # Upright barbell J-cup rack posts
    for sx in (-0.58, 0.58):
        add_box(f"Upright_{sx}", (0.08, 0.08, 1.26), (sx, -0.52, 0.63), frame, bevel=0.008)
    add_box("CrossBar", (1.24, 0.08, 0.08), (0, -0.52, 0.22), frame, bevel=0.006)
    # Olympic chrome barbell + rubber bumper plates
    add_cyl("Barbell", 0.022, 2.05, (0, -0.52, 1.12), chrome, rot=(0, math.pi / 2, 0), verts=14, bevel=0.002)
    for side in (-1, 1):
        add_cyl(f"PlateBig_{side}", 0.22, 0.05, (side * 0.78, -0.52, 1.12), plate_blue, rot=(0, math.pi / 2, 0), verts=20, bevel=0.006)
        add_cyl(f"PlateMid_{side}", 0.18, 0.045, (side * 0.85, -0.52, 1.12), plate_red, rot=(0, math.pi / 2, 0), verts=20, bevel=0.006)
    export_glb("gym_weight_bench.glb")


# ── 4. DIGITAL FITNESS TREADMILL ──────────────────────────────────────────────
def build_gym_treadmill():
    clear_scene()
    body = make_mat("TreadBody", (0.14, 0.16, 0.20), roughness=0.35, metallic=0.65)
    belt = make_mat("TreadBelt", (0.05, 0.055, 0.065), roughness=0.85)
    cyan = make_mat("TreadGlow", (0.12, 0.94, 1.0), roughness=0.12, emission=(0.12, 0.94, 1.0), emission_strength=2.2)

    # Running deck & belt
    add_box("Deck", (0.84, 1.88, 0.14), (0, 0, 0.12), body, bevel=0.015)
    add_box("Belt", (0.62, 1.62, 0.03), (0, 0.08, 0.195), belt, bevel=0.004)
    add_box("MotorHood", (0.82, 0.42, 0.22), (0, -0.76, 0.22), body, bevel=0.016)
    # Twin upright arms + console
    for sx in (-0.38, 0.38):
        add_box(f"Mast_{sx}", (0.07, 0.10, 1.18), (sx, -0.68, 0.78), body, rot=(-0.18, 0, 0), bevel=0.008)
        add_box(f"Handle_{sx}", (0.05, 0.44, 0.05), (sx, -0.44, 1.08), body, bevel=0.008)
    add_box("Console", (0.84, 0.34, 0.18), (0, -0.56, 1.34), body, rot=(0.45, 0, 0), bevel=0.014)
    add_box("Screen", (0.52, 0.22, 0.03), (0, -0.53, 1.41), cyan, rot=(0.45, 0, 0), bevel=0.004)
    export_glb("gym_treadmill.glb")


# ── 5. CLINICAL HOSPITAL EXAM BED ─────────────────────────────────────────────
def build_hospital_exam_bed():
    clear_scene()
    white = make_mat("ClinicalWhite", (0.94, 0.96, 0.98), roughness=0.28, coat=0.35)
    teal = make_mat("MedTeal", (0.14, 0.64, 0.68), roughness=0.62)
    chrome = make_mat("MedChrome", (0.86, 0.90, 0.94), roughness=0.14, metallic=0.95)
    dark = make_mat("Caster", (0.10, 0.11, 0.13), roughness=0.75)

    # Rolling chassis + casters
    add_box("Chassis", (0.92, 1.92, 0.12), (0, 0, 0.46), white, bevel=0.015)
    for sx in (-0.38, 0.38):
        for sy in (-0.78, 0.78):
            add_cyl(f"Leg_{sx}_{sy}", 0.03, 0.38, (sx, sy, 0.25), chrome, bevel=0.004)
            add_cyl(f"Wheel_{sx}_{sy}", 0.055, 0.04, (sx, sy, 0.055), dark, rot=(0, math.pi / 2, 0), bevel=0.004)
    # Mattress & raised headrest pillow
    add_box("Mattress", (0.90, 1.94, 0.18), (0, 0, 0.62), white, bevel=0.03)
    add_box("Blanket", (0.91, 1.24, 0.19), (0, 0.32, 0.63), teal, bevel=0.03)
    add_box("Pillow", (0.64, 0.34, 0.12), (0, -0.70, 0.76), white, bevel=0.035)
    # Headboard, footboard & side rails
    add_box("Headboard", (0.96, 0.06, 0.56), (0, -0.98, 0.84), white, bevel=0.015)
    add_box("Footboard", (0.96, 0.06, 0.42), (0, 0.98, 0.77), white, bevel=0.015)
    for sx in (-0.49, 0.49):
        add_box(f"Rail_{sx}", (0.03, 1.06, 0.04), (sx, -0.15, 0.86), chrome, bevel=0.006)
    # IV pole on corner
    add_cyl("IVPole", 0.016, 1.45, (0.52, -0.90, 1.22), chrome, bevel=0.002)
    add_box("IVCross", (0.28, 0.02, 0.02), (0.52, -0.90, 1.92), chrome, bevel=0.002)
    export_glb("hospital_exam_bed.glb")


# ── 6. ROLLING MEDICAL VITALS MONITOR CART ────────────────────────────────────
def build_medical_monitor_cart():
    clear_scene()
    white = make_mat("MedWhite", (0.93, 0.95, 0.98), roughness=0.30, coat=0.3)
    teal = make_mat("MedAccent", (0.10, 0.66, 0.72), roughness=0.35)
    ecg = make_mat("ECGGlow", (0.14, 0.96, 0.62), roughness=0.1, emission=(0.14, 0.96, 0.62), emission_strength=2.5)
    dark = make_mat("Wheel", (0.08, 0.09, 0.11), roughness=0.75)

    add_box("CartBody", (0.68, 0.54, 0.86), (0, 0, 0.52), white, bevel=0.015)
    for i, dz in enumerate((0.28, 0.46, 0.64, 0.82)):
        add_box(f"Drawer_{i}", (0.60, 0.03, 0.14), (0, 0.275, dz), teal if i == 3 else white, bevel=0.005)
    for sx in (-0.26, 0.26):
        for sy in (-0.20, 0.20):
            add_cyl(f"Wheel_{sx}_{sy}", 0.048, 0.035, (sx, sy, 0.048), dark, rot=(0, math.pi / 2, 0), bevel=0.004)
    # Top vital signs monitor with bright green ECG screen
    add_box("MonitorShell", (0.48, 0.16, 0.36), (0, -0.04, 1.15), white, bevel=0.012)
    add_box("ECGScreen", (0.38, 0.03, 0.26), (0, 0.045, 1.16), ecg, bevel=0.004)
    export_glb("medical_monitor_cart.glb")


# ── 7. PRECINCT TACTICAL DISPATCH DESK ────────────────────────────────────────
def build_police_dispatch_desk():
    clear_scene()
    navy = make_mat("PrecinctNavy", (0.10, 0.16, 0.28), roughness=0.38, metallic=0.45)
    steel = make_mat("DeskSteel", (0.20, 0.24, 0.30), roughness=0.35, metallic=0.75)
    cyan = make_mat("RadarCyan", (0.12, 0.90, 1.0), roughness=0.12, emission=(0.12, 0.90, 1.0), emission_strength=2.4)
    amber = make_mat("AlertAmber", (1.0, 0.68, 0.14), roughness=0.12, emission=(1.0, 0.68, 0.14), emission_strength=2.2)

    # Heavy U-front tactical console
    add_box("DeskMain", (2.60, 0.92, 0.82), (0, 0, 0.41), navy, bevel=0.016)
    add_box("DeskTop", (2.68, 0.98, 0.06), (0, 0, 0.85), steel, bevel=0.01)
    add_box("FrontPanel", (2.40, 0.04, 0.12), (0, 0.47, 0.72), cyan, bevel=0.004)
    # Triple angled dispatch radar monitors
    for mx, rot_z, smat in [(-0.78, 0.24, cyan), (0.0, 0.0, amber), (0.78, -0.24, cyan)]:
        add_box(f"Mon_{mx}", (0.68, 0.05, 0.42), (mx, -0.22, 1.24), steel, rot=(0, 0, rot_z), bevel=0.008)
        add_box(f"Scr_{mx}", (0.60, 0.03, 0.34), (mx, -0.19, 1.24), smat, rot=(0, 0, rot_z), bevel=0.004)
        add_cyl(f"Stand_{mx}", 0.03, 0.24, (mx, -0.26, 0.98), steel, bevel=0.003)
    export_glb("police_dispatch_desk.glb")


# ── 8. PRECINCT HOLDING CELL BARS & BENCH ─────────────────────────────────────
def build_holding_cell_bars():
    clear_scene()
    steel = make_mat("CellSteel", (0.48, 0.52, 0.58), roughness=0.28, metallic=0.92)
    dark = make_mat("CellFrame", (0.16, 0.19, 0.24), roughness=0.40, metallic=0.85)

    # Outer heavy perimeter frame (2.8m wide x 2.75m tall)
    add_box("TopBar", (2.84, 0.14, 0.12), (0, 0, 2.72), dark, bevel=0.01)
    add_box("BotBar", (2.84, 0.14, 0.12), (0, 0, 0.06), dark, bevel=0.01)
    add_box("MidBar", (2.80, 0.10, 0.08), (0, 0, 1.38), dark, bevel=0.008)
    for sx in (-1.38, 1.38):
        add_box(f"Post_{sx}", (0.12, 0.14, 2.76), (sx, 0, 1.38), dark, bevel=0.01)
    # 13 vertical brushed steel cell bars
    for i in range(13):
        bx = -1.20 + i * 0.20
        add_cyl(f"Bar_{i}", 0.022, 2.64, (bx, 0, 1.38), steel, verts=12, bevel=0.002)
    # Stainless steel bench behind bars
    add_box("BenchTop", (1.60, 0.44, 0.06), (0, -0.62, 0.46), steel, bevel=0.008)
    for sx in (-0.64, 0.64):
        add_box(f"BenchLeg_{sx}", (0.08, 0.36, 0.44), (sx, -0.62, 0.22), dark, bevel=0.006)
    export_glb("holding_cell_bars.glb")


# ── 9. ART DECO CINEMA PROJECTOR RIG ──────────────────────────────────────────
def build_cinema_projector_rig():
    clear_scene()
    gunmetal = make_mat("ProjMetal", (0.16, 0.18, 0.22), roughness=0.32, metallic=0.85)
    brass = make_mat("ProjBrass", (0.88, 0.70, 0.26), roughness=0.20, metallic=0.95)
    lens = make_mat("ProjLens", (0.28, 0.94, 1.0), roughness=0.08, emission=(0.28, 0.94, 1.0), emission_strength=3.2)

    # Art Deco tapered pedestal
    add_box("PedBase", (0.64, 0.68, 0.12), (0, 0, 0.06), gunmetal, bevel=0.012)
    add_box("PedCol", (0.36, 0.42, 0.98), (0, 0, 0.60), gunmetal, bevel=0.014)
    # Projector lamp house & brass lens barrel
    add_box("LampHouse", (0.42, 0.72, 0.44), (0, 0, 1.32), gunmetal, bevel=0.014)
    add_cyl("LensBarrel", 0.085, 0.36, (0, 0.50, 1.34), brass, rot=(math.pi / 2, 0, 0), verts=18, bevel=0.006)
    add_cyl("LensGlow", 0.068, 0.04, (0, 0.68, 1.34), lens, rot=(math.pi / 2, 0, 0), verts=16, bevel=0.002)
    # Twin upper & lower 35mm film reels
    for rz, ry in [(1.82, -0.14), (1.06, -0.32)]:
        add_cyl(f"Reel_{rz}", 0.26, 0.07, (0.26, ry, rz), brass, rot=(0, math.pi / 2, 0), verts=22, bevel=0.005)
        add_cyl(f"ReelHub_{rz}", 0.09, 0.09, (0.26, ry, rz), gunmetal, rot=(0, math.pi / 2, 0), verts=14, bevel=0.004)
    export_glb("cinema_projector_rig.glb")


# ── 10. 32-CHANNEL STUDIO RECORDING MIXING DESK ───────────────────────────────
def build_recording_mixing_desk():
    clear_scene()
    walnut = make_mat("StudioWalnut", (0.30, 0.16, 0.08), roughness=0.34, coat=0.4)
    chassis = make_mat("ConsoleDark", (0.11, 0.12, 0.15), roughness=0.38, metallic=0.62)
    fader = make_mat("FaderWhite", (0.90, 0.92, 0.95), roughness=0.25)
    vu_mint = make_mat("VUMint", (0.16, 0.98, 0.64), roughness=0.15, emission=(0.16, 0.98, 0.64), emission_strength=2.6)
    vu_pink = make_mat("VUPink", (1.0, 0.24, 0.58), roughness=0.15, emission=(1.0, 0.24, 0.58), emission_strength=2.4)

    # Legs & walnut side cheeks
    for sx in (-1.12, 1.12):
        add_box(f"Cheek_{sx}", (0.10, 0.96, 0.88), (sx, 0, 0.52), walnut, bevel=0.015)
    # Slanted mixing deck + meter bridge
    add_box("Deck", (2.16, 0.88, 0.22), (0, 0.04, 0.78), chassis, rot=(0.24, 0, 0), bevel=0.012)
    add_box("MeterBridge", (2.16, 0.22, 0.28), (0, -0.34, 1.04), chassis, bevel=0.01)
    add_box("VUBar1", (1.96, 0.03, 0.06), (0, -0.22, 1.08), vu_mint, bevel=0.003)
    add_box("VUBar2", (1.96, 0.03, 0.05), (0, -0.22, 0.98), vu_pink, bevel=0.003)
    # 12 motorized fader rows
    for fi in range(12):
        fx = -0.92 + fi * 0.168
        fy = 0.16 + ((fi * 7) % 5) * 0.04 - 0.08
        add_box(f"Fader_{fi}", (0.045, 0.07, 0.035), (fx, fy, 0.90), fader, bevel=0.004)
    # Pair of nearfield studio monitor speakers on bridge wings
    for sx in (-0.98, 0.98):
        add_box(f"Spk_{sx}", (0.28, 0.28, 0.40), (sx, -0.34, 1.36), chassis, rot=(0, 0, -0.22 if sx > 0 else 0.22), bevel=0.01)
        add_cyl(f"Woofer_{sx}", 0.09, 0.04, (sx, -0.19, 1.28), vu_pink, rot=(math.pi / 2, 0, -0.22 if sx > 0 else 0.22), verts=16, bevel=0.003)
    export_glb("recording_mixing_desk.glb")


# ── 11. COASTAL CEDAR SURFBOARD RACK ──────────────────────────────────────────
def build_surfboard_rack():
    clear_scene()
    cedar = make_mat("CedarWood", (0.56, 0.34, 0.18), roughness=0.52)
    board_mats = [
        make_mat("BoardCyan", (0.08, 0.84, 0.92), roughness=0.15, coat=0.8),
        make_mat("BoardCoral", (0.98, 0.32, 0.54), roughness=0.15, coat=0.8),
        make_mat("BoardGold", (0.98, 0.78, 0.18), roughness=0.15, coat=0.8),
        make_mat("BoardMint", (0.18, 0.88, 0.62), roughness=0.15, coat=0.8),
    ]

    # Cedar rack base & slotted back rails
    add_box("Base", (1.68, 0.64, 0.08), (0, 0, 0.04), cedar, bevel=0.008)
    for sx in (-0.78, 0.78):
        add_box(f"Side_{sx}", (0.08, 0.10, 1.18), (sx, -0.24, 0.63), cedar, bevel=0.008)
    add_box("TopRail", (1.66, 0.10, 0.08), (0, -0.24, 1.18), cedar, bevel=0.008)
    # 4 glossy sculpted Miami surfboards leaning upright
    for i in range(4):
        bx = -0.54 + i * 0.36
        add_sphere(f"Board_{i}", 0.26, (bx, 0.04, 1.06), board_mats[i], scale=(0.68, 0.16, 3.85), segs=18)
    export_glb("surfboard_rack.glb")


# ── 12. HELIPAD WINDSOCK & BEACON TOWER ───────────────────────────────────────
def build_helicopter_pad_beacon():
    clear_scene()
    steel = make_mat("BeaconSteel", (0.20, 0.24, 0.30), roughness=0.38, metallic=0.82)
    orange = make_mat("SafetyOrange", (0.98, 0.38, 0.08), roughness=0.55)
    white = make_mat("SafetyWhite", (0.96, 0.96, 0.98), roughness=0.55)
    glow = make_mat("HeliAmber", (1.0, 0.76, 0.16), roughness=0.15, emission=(1.0, 0.76, 0.16), emission_strength=3.2)

    add_cyl("FootPlate", 0.34, 0.10, (0, 0, 0.05), steel, verts=16, bevel=0.008)
    add_cyl("Mast", 0.06, 2.85, (0, 0, 1.48), steel, verts=14, bevel=0.005)
    add_sphere("BeaconLight", 0.14, (0, 0, 2.98), glow)
    # Striped orange & white windsock cone extending horizontally
    for si in range(4):
        add_cyl(
            f"Sock_{si}",
            0.16 - si * 0.022,
            0.28,
            (0.24 + si * 0.26, 0, 2.58 - si * 0.04),
            orange if si % 2 == 0 else white,
            rot=(0, math.pi / 2 + 0.15, 0),
            verts=14,
            bevel=0.004,
        )
    export_glb("helicopter_pad_beacon.glb")


if __name__ == "__main__":
    build_casino_roulette_table()
    build_casino_slot_machine()
    build_gym_weight_bench()
    build_gym_treadmill()
    build_hospital_exam_bed()
    build_medical_monitor_cart()
    build_police_dispatch_desk()
    build_holding_cell_bars()
    build_cinema_projector_rig()
    build_recording_mixing_desk()
    build_surfboard_rack()
    build_helicopter_pad_beacon()
    print("All 12 Round-2 Blender 5.2 GLB assets generated successfully!")
