"""
Sol Coast International Airport (KSLC) — Realistic TSA Security Checkpoint 3D Props (Blender 4.0+)
Generates 4 high-detail airport security GLBs for the multi-stage Level 2 TSA Screening Plaza:
  1. airport_body_scanner.glb   — Translucent cylindrical Millimeter-Wave AIT Full-Body Scanner
  2. airport_tsa_tdc_podium.glb — TSA Travel Document Checker (ID & Boarding Pass) Podium with CAT-2 scanner
  3. airport_tsa_tray.glb       — Molded gray TSA security bin with laptop & travel accessories inside
  4. airport_tsa_bench.glb      — Brushed-steel & leather security recomposition / shoe-tying bench + bin cart

Run headless:
  PYTHONDONTWRITEBYTECODE=1 blender --background --python scripts/generate-blender-tsa.py
Then Draco-compress:
  node scripts/compress-props.mjs public/assets/props/airport_body_scanner.glb \
    public/assets/props/airport_tsa_tdc_podium.glb \
    public/assets/props/airport_tsa_tray.glb \
    public/assets/props/airport_tsa_bench.glb
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector

OUT_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "public", "assets", "props")
)
os.makedirs(OUT_DIR, exist_ok=True)


def srgb_to_lin(c):
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.40, metallic=0.0, emission=None, emission_strength=1.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*srgb_to_lin(color), 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*srgb_to_lin(emission), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    return mat


def add_box(name, loc, dim, mat, rot=(0, 0, 0), bevel=0.014):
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


def ground_and_export(filename):
    bpy.context.view_layer.update()
    min_z = 1e9
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        for v in obj.bound_box:
            wz = (obj.matrix_world @ Vector(v)).z
            if wz < min_z:
                min_z = wz
    if min_z < 1e8 and abs(min_z) > 1e-4:
        for obj in bpy.data.objects:
            if obj.type == "MESH" and obj.parent is None:
                obj.location.z -= min_z
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.data.objects:
        if obj.type == "MESH" and obj.parent is None:
            obj.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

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


# 1. Millimeter-Wave AIT Cylindrical Full-Body Scanner (`airport_body_scanner.glb`)
#    Open walk-through portals along +/-Y so travelers enter from +Y (south/east queue) and exit -Y (airside)!
def build_body_scanner():
    clear_scene()
    shell_w = make_mat("AIT_ShellWhite", (0.86, 0.89, 0.93), roughness=0.28, metallic=0.12)
    navy = make_mat("AIT_Navy", (0.10, 0.22, 0.42), roughness=0.36, metallic=0.25)
    steel = make_mat("AIT_Steel", (0.68, 0.72, 0.78), roughness=0.28, metallic=0.82)
    deck = make_mat("AIT_Deck", (0.20, 0.23, 0.28), roughness=0.72)
    foot_yel = make_mat("AIT_FootYellow", (0.96, 0.78, 0.12), roughness=0.38)
    # Crisp translucent blue acrylic cylinder walls (zero KHR_materials_transmission -> fast WebGL!)
    glass = make_mat("AIT_BlueGlass", (0.48, 0.78, 0.96), roughness=0.14, metallic=0.08, alpha=0.32)
    led_cyan = make_mat("AIT_CyanLED", (0.18, 0.88, 1.0), roughness=0.2, emission=(0.18, 0.88, 1.0), emission_strength=1.5)
    screen = make_mat("AIT_Screen", (0.14, 0.74, 0.94), roughness=0.18, emission=(0.14, 0.74, 0.94), emission_strength=1.4)

    # Low circular step-in platform (R = 0.88m, H = 0.08m) + subtle entry/exit bevel ramps
    add_cyl("BasePlatform", (0, 0, 0.04), 0.88, 0.08, deck, verts=28)
    add_cyl("BaseRim", (0, 0, 0.03), 0.92, 0.06, steel, verts=28)
    # Iconic Yellow "STAND HERE" Footprint Stance Pads inside the chamber!
    for sx in (-0.18, 0.18):
        add_box(f"FootPad_{sx}", (sx, 0.0, 0.085), (0.13, 0.30, 0.012), foot_yel, rot=(0, 0, sx * 0.45), bevel=0.004)

    # Heavy Structural Canopy Ring at Top (Z = 2.28..2.52m) + glowing LED ring accent
    add_cyl("CanopyTop", (0, 0, 2.40), 0.92, 0.22, shell_w, verts=28)
    add_cyl("CanopyTrim", (0, 0, 2.27), 0.94, 0.05, navy, verts=28)
    add_cyl("CanopyLED", (0, 0, 2.23), 0.86, 0.028, led_cyan, verts=28)

    # Twin Side Millimeter-Wave Antenna Towers (at X = -0.84 and +0.84, leaving Y open 1.05m wide to walk through!)
    for sx in (-1, 1):
        add_box(f"TowerBody_{sx}", (sx * 0.84, 0, 1.18), (0.26, 0.62, 2.22), shell_w, bevel=0.035)
        add_box(f"TowerAccent_{sx}", (sx * 0.84, 0, 1.18), (0.28, 0.18, 2.16), navy, bevel=0.015)
        # Internal sleek silver vertical scanning antenna bar
        add_cyl(f"ScanMast_{sx}", (sx * 0.68, 0, 1.18), 0.035, 2.08, steel, verts=12)

        # Curved Translucent Blue Glass Cylindrical Wall Arcs flanking the side towers (covering angles ±38° around X-axis)
        for ai in range(-2, 3):
            ang = (0.0 if sx > 0 else math.pi) + ai * math.radians(15)
            gx = math.cos(ang) * 0.82
            gy = math.sin(ang) * 0.82
            add_box(f"GlassArc_{sx}_{ai}", (gx, gy, 1.18), (0.025, 0.23, 2.08), glass, rot=(0, 0, ang), bevel=0.004)

    # External TSA Officer Touchscreen Console mounted on the right (+X) tower
    add_box("ConsoleArm", (1.06, -0.18, 1.24), (0.24, 0.08, 0.08), steel, bevel=0.01)
    add_box("ConsoleHousing", (1.20, -0.18, 1.32), (0.08, 0.42, 0.34), navy, rot=(0, 0, -0.25), bevel=0.015)
    add_box("ConsoleScreen", (1.24, -0.17, 1.32), (0.02, 0.36, 0.26), screen, rot=(0, 0, -0.25), bevel=0.004)

    ground_and_export("airport_body_scanner.glb")


# 2. TSA Travel Document Checker (TDC) ID & Boarding Pass Podium (`airport_tsa_tdc_podium.glb`)
def build_tsa_tdc_podium():
    clear_scene()
    navy = make_mat("TDC_Navy", (0.07, 0.14, 0.28), roughness=0.38, metallic=0.25)
    steel = make_mat("TDC_Steel", (0.72, 0.76, 0.81), roughness=0.24, metallic=0.86)
    dark = make_mat("TDC_Dark", (0.12, 0.14, 0.18), roughness=0.44, metallic=0.35)
    gold = make_mat("TDC_Gold", (0.88, 0.68, 0.20), roughness=0.26, metallic=0.78)
    cyan = make_mat("TDC_Cyan", (0.16, 0.86, 0.98), roughness=0.18, emission=(0.16, 0.86, 0.98), emission_strength=1.5)
    platen = make_mat("TDC_Platen", (0.04, 0.08, 0.12), roughness=0.08, metallic=0.2)
    glass = make_mat("TDC_Glass", (0.74, 0.88, 0.96), roughness=0.10, alpha=0.28)

    # Compact weighted podium body with steel kickplate, navy front shroud & overhanging ledge
    add_box("BasePlinth", (0, 0, 0.05), (1.00, 0.74, 0.10), dark, bevel=0.015)
    add_box("KickTrim", (0, 0, 0.115), (0.94, 0.68, 0.03), steel, bevel=0.006)
    add_box("Pedestal", (0, 0, 0.58), (0.88, 0.62, 0.92), navy, bevel=0.028)
    add_box("FrontAccentPanel", (0, 0.305, 0.58), (0.74, 0.03, 0.72), dark, bevel=0.012)
    add_box("GoldStripe", (0, 0.324, 0.80), (0.76, 0.018, 0.065), gold, bevel=0.005)
    add_box("CounterTop", (0, 0.02, 1.07), (1.02, 0.76, 0.07), steel, bevel=0.018)
    # Recessed back compartment lip for officer supplies
    add_box("OfficerRearShelf", (0, -0.24, 0.66), (0.68, 0.22, 0.03), steel, bevel=0.006)

    # CAT-2 Biometric ID / Passport Optical Scanner with angled smoked-glass platen & alignment bar
    add_box("CatScannerBase", (-0.22, 0.16, 1.18), (0.28, 0.26, 0.14), dark, bevel=0.016)
    add_box("CatScannerHood", (-0.22, 0.14, 1.27), (0.26, 0.20, 0.06), navy, rot=(math.radians(18), 0, 0), bevel=0.012)
    add_box("CatGlassPlaten", (-0.22, 0.16, 1.24), (0.19, 0.14, 0.015), platen, rot=(math.radians(18), 0, 0), bevel=0.003)
    add_box("CatScanGlow", (-0.22, 0.28, 1.20), (0.18, 0.016, 0.028), cyan, bevel=0.004)
    # Articulated rear TSA Agent Touchscreen
    add_cyl("MonitorArm", (0.22, 0.02, 1.18), 0.022, 0.16, steel, rot=(math.radians(24), 0, 0), verts=10)
    add_box("CatDisplay", (0.22, -0.02, 1.31), (0.34, 0.045, 0.23), dark, rot=(-0.28, 0, 0), bevel=0.012)
    add_box("CatScreen", (0.22, -0.046, 1.31), (0.30, 0.014, 0.185), cyan, rot=(-0.28, 0, 0), bevel=0.003)

    # Framed Acrylic Officer Safety Shield with stainless spider standoff clamps + dual-sided status sign
    for sx in (-0.46, 0.46):
        add_cyl(f"ShieldPost_{sx}", (sx, 0.28, 1.50), 0.022, 0.84, steel, verts=12)
        for sz in (1.30, 1.72):
            add_cyl(f"ShieldClamp_{sx}_{sz}", (sx, 0.28, sz), 0.024, 0.044, steel, rot=(math.pi * 0.5, 0, 0), verts=10)
    add_cyl("ShieldTopRail", (0, 0.28, 1.88), 0.018, 0.94, steel, rot=(0, math.pi * 0.5, 0), verts=10)
    add_box("AcrylicGuard", (0, 0.28, 1.54), (0.88, 0.022, 0.66), glass, bevel=0.006)
    add_box("SignHeader", (0, 0.28, 1.94), (0.98, 0.075, 0.12), navy, bevel=0.014)
    for sy in (0.32, 0.24):
        add_box(f"SignLED_{sy}", (0, sy, 1.94), (0.82, 0.016, 0.05), cyan, bevel=0.004)

    ground_and_export("airport_tsa_tdc_podium.glb")


# 3. Packed Molded Gray TSA Security Bin / Tray (`airport_tsa_tray.glb`)
def build_tsa_tray():
    clear_scene()
    tray_grey = make_mat("Tray_Plastic", (0.40, 0.45, 0.52), roughness=0.50)
    tray_rim = make_mat("Tray_Rim", (0.28, 0.33, 0.40), roughness=0.46)
    laptop_al = make_mat("Tray_Laptop", (0.76, 0.79, 0.84), roughness=0.22, metallic=0.88)
    laptop_dk = make_mat("Tray_LaptopDark", (0.10, 0.11, 0.13), roughness=0.45)
    fabric = make_mat("Tray_Jacket", (0.12, 0.20, 0.34), roughness=0.84)
    leather = make_mat("Tray_Wallet", (0.26, 0.14, 0.09), roughness=0.58)
    paper = make_mat("Tray_Ticket", (0.92, 0.92, 0.88), roughness=0.65)
    pouch = make_mat("Tray_ClearBag", (0.78, 0.88, 0.94), roughness=0.25, alpha=0.48)

    # Molded tapered hollow polypropylene TSA bin via bmesh (clean inside + outside, zero overlap)
    bm = bmesh.new()
    # Bottom outer & inner rings + top flare rim outer & inner
    b_out = [bm.verts.new(p) for p in [(-0.23, -0.16, 0.0), (0.23, -0.16, 0.0), (0.23, 0.16, 0.0), (-0.23, 0.16, 0.0)]]
    t_out = [bm.verts.new(p) for p in [(-0.27, -0.195, 0.12), (0.27, -0.195, 0.12), (0.27, 0.195, 0.12), (-0.27, 0.195, 0.12)]]
    t_in = [bm.verts.new(p) for p in [(-0.252, -0.178, 0.12), (0.252, -0.178, 0.12), (0.252, 0.178, 0.12), (-0.252, 0.178, 0.12)]]
    b_in = [bm.verts.new(p) for p in [(-0.215, -0.145, 0.018), (0.215, -0.145, 0.018), (0.215, 0.145, 0.018), (-0.215, 0.145, 0.018)]]
    bm.faces.new(list(reversed(b_out)))
    bm.faces.new(b_in)
    for i in range(4):
        ni = (i + 1) % 4
        bm.faces.new([b_out[i], b_out[ni], t_out[ni], t_out[i]])
        bm.faces.new([t_out[i], t_out[ni], t_in[ni], t_in[i]])
        bm.faces.new([t_in[i], t_in[ni], b_in[ni], b_in[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("TrayBodyMesh")
    bm.to_mesh(mesh)
    bm.free()
    tray_obj = bpy.data.objects.new("TrayShell", mesh)
    bpy.context.collection.objects.link(tray_obj)
    tray_obj.data.materials.append(tray_grey)
    add_box("TrayGrabF", (0, 0.194, 0.114), (0.24, 0.026, 0.014), tray_rim, bevel=0.004)
    add_box("TrayGrabB", (0, -0.194, 0.114), (0.24, 0.026, 0.014), tray_rim, bevel=0.004)

    # Machined silver laptop with hinge bevel & rubber feet
    add_box("LaptopBase", (-0.07, -0.02, 0.028), (0.30, 0.21, 0.014), laptop_al, rot=(0, 0, 0.06), bevel=0.004)
    add_box("LaptopHinge", (-0.075, -0.115, 0.035), (0.24, 0.018, 0.010), laptop_dk, rot=(0, 0, 0.06), bevel=0.002)

    # Folded jacket with collar layer & travel passport wallet + boarding pass
    add_box("FoldedJacket", (0.15, 0.03, 0.056), (0.15, 0.22, 0.068), fabric, rot=(0, 0, -0.12), bevel=0.020)
    add_box("JacketCollar", (0.145, 0.08, 0.095), (0.12, 0.11, 0.024), fabric, rot=(0, 0, -0.12), bevel=0.008)
    add_box("PassportWallet", (-0.12, 0.10, 0.044), (0.135, 0.085, 0.024), leather, rot=(0, 0, 0.22), bevel=0.006)
    add_box("BoardingPass", (-0.11, 0.11, 0.057), (0.12, 0.045, 0.004), paper, rot=(0, 0, 0.16), bevel=0.001)
    add_box("LiquidBag311", (-0.01, 0.07, 0.050), (0.11, 0.08, 0.040), pouch, rot=(0, 0, -0.08), bevel=0.010)

    ground_and_export("airport_tsa_tray.glb")


# 4. Security Recomposition / Shoe-Tying Bench & Empty Bin Return Rack (`airport_tsa_bench.glb`)
def build_tsa_bench():
    clear_scene()
    steel = make_mat("Bench_Steel", (0.74, 0.78, 0.83), roughness=0.26, metallic=0.84)
    dark = make_mat("Bench_Dark", (0.16, 0.19, 0.24), roughness=0.45)
    leather = make_mat("Bench_Leather", (0.18, 0.22, 0.28), roughness=0.58)
    tray_grey = make_mat("Bench_Tray", (0.46, 0.51, 0.58), roughness=0.52)

    # 2.3m wide cushioned leather recomposition bench (seated height Z = 0.46m) + stainless repacking shelf
    add_box("BenchBeam", (-0.25, 0, 0.36), (2.10, 0.44, 0.08), dark, bevel=0.012)
    for lx in (-1.15, -0.25, 0.65):
        add_box(f"BenchLeg_{lx}", (lx, 0, 0.18), (0.08, 0.50, 0.36), steel, bevel=0.01)
    for ci, cx in enumerate((-0.90, -0.25, 0.40)):
        add_box(f"Cushion_{ci}", (cx, 0, 0.44), (0.62, 0.54, 0.09), leather, bevel=0.025)

    # Stainless steel empty TSA bin-return cart & stack of 5 empty gray bins at the +X end!
    add_box("BinCartBase", (1.16, 0, 0.14), (0.64, 0.48, 0.06), steel, bevel=0.01)
    for cx in (0.90, 1.42):
        for cy in (-0.18, 0.18):
            add_cyl(f"BinWheel_{cx}_{cy}", (cx, cy, 0.05), 0.05, 0.04, dark, rot=(0, math.pi * 0.5, 0), verts=10)
    add_cyl("BinHandleL", (1.44, -0.20, 0.56), 0.020, 0.82, steel, verts=8)
    add_cyl("BinHandleR", (1.44,  0.20, 0.56), 0.020, 0.82, steel, verts=8)
    add_cyl("BinHandleTop", (1.44, 0.0, 0.96), 0.020, 0.44, steel, rot=(math.pi * 0.5, 0, 0), verts=8)
    for bi in range(5):
        add_box(f"StackBin_{bi}", (1.14, 0, 0.24 + bi * 0.095), (0.54, 0.40, 0.11), tray_grey, bevel=0.014)

    ground_and_export("airport_tsa_bench.glb")


if __name__ == "__main__":
    build_body_scanner()
    build_tsa_tdc_podium()
    build_tsa_tray()
    build_tsa_bench()
    print("All 4 TSA security checkpoint GLBs generated!")
