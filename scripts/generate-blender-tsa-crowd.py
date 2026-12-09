"""
Generate 4 bespoke Draco-ready Airport Security, Passport Control & Family Bustle 3D GLBs:
  1. public/assets/props/airport_baby_stroller.glb   — Modern folding travel stroller with sun canopy, baby bundle & diaper bag
  2. public/assets/props/airport_luggage_pile.glb    — Overloaded family pile of mixed suitcases, duffel, backpack & tote
  3. public/assets/props/airport_passport_booth.glb  — Glass-enclosed CBP / Passport Control & Border Inspection Officer Booth
  4. public/assets/props/airport_queue_barrier.glb   — 3.2m continuous 3-post chrome stanchion barrier with dual taut security belts

Run:
  PYTHONDONTWRITEBYTECODE=1 blender --background --python scripts/generate-blender-tsa-crowd.py
  node scripts/compress-props.mjs public/assets/props/airport_baby_stroller.glb public/assets/props/airport_luggage_pile.glb public/assets/props/airport_passport_booth.glb public/assets/props/airport_queue_barrier.glb
"""
import math
import os
import bpy
from mathutils import Vector

OUT_DIR = os.path.abspath("public/assets/props")
os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.45, metallic=0.0, alpha=1.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.012):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.angle_limit = math.radians(32)
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def add_cyl(name, r, h, loc, mat, rot=(0, 0, 0), segs=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=r, depth=h, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def add_sphere(name, r, loc, mat, scale=(1, 1, 1), segs=14):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=10, radius=r, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def ground_and_export(filename):
    bpy.context.view_layer.update()
    min_z = 1e9
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        for corner in obj.bound_box:
            wz = (obj.matrix_world @ Vector(corner)).z
            min_z = min(min_z, wz)
    if min_z < 1e8 and abs(min_z) > 1e-4:
        for obj in bpy.context.scene.objects:
            if obj.type == "MESH":
                obj.location.z -= min_z
    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"Exported {out_path} ({os.path.getsize(out_path)} bytes)")


def build_baby_stroller():
    """
    Modern folding airport travel baby stroller facing +Y in Blender (-> -Z forward in Three.js!).
    Handlebar sits at rear (-Y, Z=0.96m) so a parent walking behind grips it naturally!
    """
    reset_scene()
    m_frame = make_mat("StrollerFrame", (0.76, 0.79, 0.84), roughness=0.28, metallic=0.85)
    m_grip = make_mat("StrollerGrip", (0.10, 0.11, 0.13), roughness=0.78, metallic=0.05)
    m_wheel = make_mat("StrollerWheel", (0.08, 0.09, 0.10), roughness=0.82, metallic=0.05)
    m_fabric = make_mat("StrollerFabric", (0.12, 0.28, 0.50), roughness=0.78, metallic=0.0)
    m_canopy = make_mat("StrollerCanopy", (0.16, 0.36, 0.62), roughness=0.72, metallic=0.0)
    m_blanket = make_mat("BabyBlanket", (0.94, 0.85, 0.64), roughness=0.85, metallic=0.0)
    m_skin = make_mat("BabySkin", (0.85, 0.66, 0.54), roughness=0.62, metallic=0.0)
    m_cap = make_mat("BabyCap", (0.92, 0.45, 0.52), roughness=0.78, metallic=0.0)
    m_bag = make_mat("DiaperBag", (0.58, 0.24, 0.28), roughness=0.70, metallic=0.0)

    # 4 swivel wheels (front at y=+0.34, rear at y=-0.30, width x=±0.24)
    for sx in (-0.24, 0.24):
        add_cyl(f"WheelF_{sx}", 0.075, 0.045, (sx, 0.34, 0.075), m_wheel, rot=(0, math.pi * 0.5, 0))
        add_cyl(f"WheelR_{sx}", 0.095, 0.052, (sx, -0.30, 0.095), m_wheel, rot=(0, math.pi * 0.5, 0))
        # Diagonal aluminum side chassis struts
        add_cyl(f"StrutFront_{sx}", 0.016, 0.62, (sx, 0.18, 0.32), m_frame, rot=(math.radians(-28), 0, 0), segs=10)
        add_cyl(f"StrutRear_{sx}", 0.016, 0.96, (sx, -0.32, 0.54), m_frame, rot=(math.radians(16), 0, 0), segs=10)
        add_cyl(f"SideRail_{sx}", 0.015, 0.68, (sx, 0.02, 0.48), m_frame, rot=(math.pi * 0.5, 0, 0), segs=10)

    # Rear axle + curved foam push handlebar (y=-0.46, z=0.96)
    add_cyl("RearAxle", 0.014, 0.50, (0, -0.30, 0.12), m_frame, rot=(0, math.pi * 0.5, 0), segs=10)
    add_cyl("PushHandle", 0.020, 0.52, (0, -0.45, 0.96), m_grip, rot=(0, math.pi * 0.5, 0), segs=12)
    add_cyl("BumperBar", 0.016, 0.48, (0, 0.30, 0.56), m_grip, rot=(0, math.pi * 0.5, 0), segs=10)

    # Under-seat storage basket + diaper bag
    add_box("UnderBasket", (0.40, 0.48, 0.14), (0, 0.02, 0.22), m_fabric, bevel=0.018)
    add_box("DiaperBag", (0.30, 0.26, 0.18), (0.02, -0.02, 0.29), m_bag, rot=(0, 0, 0.14), bevel=0.025)

    # Reclined padded stroller seat & backrest
    add_box("SeatBase", (0.42, 0.38, 0.09), (0, 0.08, 0.46), m_fabric, bevel=0.02)
    add_box("SeatBack", (0.42, 0.10, 0.46), (0, -0.14, 0.68), m_fabric, rot=(math.radians(-24), 0, 0), bevel=0.02)
    add_box("FootRest", (0.38, 0.18, 0.06), (0, 0.32, 0.36), m_grip, rot=(math.radians(36), 0, 0), bevel=0.01)

    # Arched sun canopy hood
    add_box("CanopyTop", (0.45, 0.34, 0.05), (0, -0.02, 0.98), m_canopy, rot=(math.radians(12), 0, 0), bevel=0.018)
    add_box("CanopyRear", (0.45, 0.06, 0.26), (0, -0.20, 0.86), m_canopy, rot=(math.radians(-18), 0, 0), bevel=0.015)

    # Cozy baby / toddler bundle tucked inside the stroller
    add_sphere("BabyBlanketBody", 0.14, (0, 0.05, 0.56), m_blanket, scale=(1.05, 1.35, 0.82))
    add_sphere("BabyHead", 0.095, (0, -0.04, 0.72), m_skin)
    add_sphere("BabyCap", 0.098, (0, -0.06, 0.75), m_cap, scale=(1.02, 1.05, 0.82))

    ground_and_export("airport_baby_stroller.glb")


def build_luggage_pile():
    """Realistic family pile of suitcases, duffel bag, backpack, duty-free tote & neck pillow."""
    reset_scene()
    m_navy = make_mat("SuitcaseNavy", (0.10, 0.20, 0.36), roughness=0.32, metallic=0.15)
    m_burg = make_mat("SuitcaseBurgundy", (0.48, 0.11, 0.16), roughness=0.35, metallic=0.12)
    m_teal = make_mat("SuitcaseTeal", (0.12, 0.46, 0.48), roughness=0.30, metallic=0.18)
    m_duffel = make_mat("DuffelOlive", (0.28, 0.34, 0.22), roughness=0.78, metallic=0.0)
    m_pack = make_mat("KidsBackpack", (0.90, 0.52, 0.10), roughness=0.72, metallic=0.0)
    m_tote = make_mat("DutyFreeTote", (0.94, 0.92, 0.86), roughness=0.60, metallic=0.0)
    m_trim = make_mat("LuggageTrim", (0.11, 0.12, 0.14), roughness=0.55, metallic=0.4)
    m_pillow = make_mat("NeckPillow", (0.24, 0.58, 0.86), roughness=0.82, metallic=0.0)

    # Large flat checked navy hardshell suitcase at base
    add_box("BaseCase1", (0.76, 0.50, 0.30), (-0.18, 0.04, 0.16), m_navy, rot=(0, 0, 0.12), bevel=0.032)
    # Upright burgundy spinner beside it
    add_box("UprightCase2", (0.46, 0.28, 0.68), (0.34, -0.06, 0.36), m_burg, rot=(0, 0, -0.24), bevel=0.028)
    add_cyl("HandleL", 0.011, 0.34, (0.28, -0.08, 0.84), m_trim, segs=8)
    add_cyl("HandleR", 0.011, 0.34, (0.40, -0.04, 0.84), m_trim, segs=8)
    add_box("HandleGrip", (0.16, 0.03, 0.03), (0.34, -0.06, 1.01), m_trim, rot=(0, 0, -0.24), bevel=0.008)

    # Mid-size teal carry-on stacked on top of the navy base
    add_box("MidCase3", (0.56, 0.36, 0.24), (-0.16, 0.02, 0.43), m_teal, rot=(0, 0, -0.18), bevel=0.028)
    # Olive weekender duffel slumped across top
    add_sphere("DuffelTop", 0.22, (-0.18, 0.02, 0.66), m_duffel, scale=(1.25, 0.82, 0.68))
    # Bright kids backpack leaning against front-left
    add_box("KidsBackpack", (0.30, 0.18, 0.38), (-0.48, 0.26, 0.19), m_pack, rot=(math.radians(-14), 0, 0.35), bevel=0.035)
    # Duty-free paper shopping tote
    add_box("DutyFreeTote", (0.28, 0.14, 0.34), (0.16, 0.28, 0.17), m_tote, rot=(0, 0, 0.18), bevel=0.01)
    # Travel neck pillow resting on the carry-on
    bpy.ops.mesh.primitive_torus_add(major_radius=0.11, minor_radius=0.045, location=(0.34, -0.06, 0.74))
    pil = bpy.context.active_object
    pil.name = "NeckPillow"
    pil.data.materials.append(m_pillow)

    ground_and_export("airport_luggage_pile.glb")


def build_passport_booth():
    """
    Glass-enclosed CBP / Passport Control & Border Inspection Officer Booth.
    Front counter faces +Y in Blender (-> -Z or +Z depending on rotY; default faces traveler).
    """
    reset_scene()
    m_navy = make_mat("BoothNavy", (0.07, 0.14, 0.25), roughness=0.40, metallic=0.22)
    m_steel = make_mat("BoothSteel", (0.72, 0.76, 0.81), roughness=0.26, metallic=0.84)
    m_top = make_mat("CounterTop", (0.16, 0.19, 0.24), roughness=0.34, metallic=0.25)
    m_glass = make_mat("BoothGlass", (0.68, 0.85, 0.95), roughness=0.10, metallic=0.08, alpha=0.34)
    m_gold = make_mat("BoothGold", (0.94, 0.76, 0.22), roughness=0.30, metallic=0.65, emission=(0.95, 0.78, 0.25), emission_strength=0.45)
    m_screen = make_mat("BoothScreen", (0.12, 0.78, 0.96), roughness=0.18, metallic=0.10, emission=(0.14, 0.80, 1.0), emission_strength=1.1)
    m_dark = make_mat("ScannerDark", (0.09, 0.10, 0.12), roughness=0.42, metallic=0.45)

    # Main raised inspection counter housing (width 1.72m, depth 1.24m, desk height 1.06m)
    add_box("BoothBase", (1.72, 1.24, 1.04), (0, 0, 0.52), m_navy, bevel=0.02)
    add_box("BoothTrim", (1.76, 1.28, 0.10), (0, 0, 0.05), m_steel, bevel=0.01)
    add_box("CounterSlab", (1.84, 1.38, 0.07), (0, 0.04, 1.07), m_top, bevel=0.015)

    # Glass security shield enclosure on front & sides (with open document pass-through window!)
    for sx in (-0.82, 0.82):
        add_box(f"PostF_{sx}", (0.07, 0.07, 1.48), (sx, 0.62, 1.82), m_steel, bevel=0.008)
        add_box(f"PostR_{sx}", (0.07, 0.07, 1.48), (sx, -0.58, 1.82), m_steel, bevel=0.008)
        add_box(f"GlassSide_{sx}", (0.03, 1.14, 1.18), (sx, 0.02, 1.72), m_glass, bevel=0.0)
    # Front security glass panels flanking a central document pass-through window
    add_box("GlassFrontL", (0.56, 0.03, 1.18), (-0.52, 0.62, 1.72), m_glass, bevel=0.0)
    add_box("GlassFrontR", (0.56, 0.03, 1.18), (0.52, 0.62, 1.72), m_glass, bevel=0.0)
    add_box("GlassFrontTop", (0.60, 0.03, 0.56), (0.0, 0.62, 2.02), m_glass, bevel=0.0)

    # Overhead backlit "PASSPORT CONTROL" header canopy box + gold accent bar
    add_box("HeaderBox", (1.86, 1.32, 0.34), (0, 0.02, 2.58), m_navy, bevel=0.02)
    add_box("HeaderGoldBar", (1.82, 0.05, 0.06), (0, 0.68, 2.46), m_gold, bevel=0.005)
    add_box("HeaderScreenF", (1.64, 0.03, 0.18), (0, 0.68, 2.61), m_screen, bevel=0.004)

    # Optical passport reader, biometric camera pole & dual officer monitors
    add_box("PassportScanner", (0.28, 0.26, 0.10), (-0.18, 0.44, 1.15), m_dark, bevel=0.01)
    add_box("MonitorFrame", (0.48, 0.06, 0.32), (0.36, 0.12, 1.38), m_dark, rot=(0, 0, -0.25), bevel=0.008)
    add_box("MonitorGlow", (0.44, 0.02, 0.27), (0.35, 0.08, 1.38), m_screen, rot=(0, 0, -0.25), bevel=0.0)
    add_cyl("BioCamPost", 0.022, 0.52, (0.66, 0.50, 1.36), m_steel, segs=10)
    add_box("BioCamHead", (0.11, 0.11, 0.14), (0.66, 0.54, 1.64), m_dark, bevel=0.012)

    ground_and_export("airport_passport_booth.glb")


def build_queue_barrier():
    """
    Continuous 3.2m 3-post chrome Tensabarrier stanchion run with dual taut navy/gold retractable belts.
    Spans X = -1.6m .. +1.6m so chaining multiple units builds rock-solid serpentine security corrals!
    """
    reset_scene()
    m_chrome = make_mat("BarrierChrome", (0.80, 0.84, 0.88), roughness=0.22, metallic=0.88)
    m_base = make_mat("BarrierBase", (0.14, 0.16, 0.19), roughness=0.42, metallic=0.55)
    m_belt_top = make_mat("BeltNavy", (0.08, 0.19, 0.42), roughness=0.72, metallic=0.0)
    m_belt_low = make_mat("BeltGold", (0.82, 0.64, 0.16), roughness=0.68, metallic=0.10)

    for px in (-1.56, 0.0, 1.56):
        add_cyl(f"Base_{px}", 0.17, 0.036, (px, 0, 0.018), m_base, segs=16)
        add_cyl(f"BaseCap_{px}", 0.14, 0.032, (px, 0, 0.044), m_chrome, segs=16)
        add_cyl(f"Post_{px}", 0.032, 0.94, (px, 0, 0.52), m_chrome, segs=12)
        add_cyl(f"ReelTop_{px}", 0.044, 0.10, (px, 0, 0.94), m_base, segs=12)

    # Dual continuous taut retractable security belts (top navy @ 0.90m, lower gold warning @ 0.48m)
    add_box("TopBelt", (3.12, 0.018, 0.068), (0, 0, 0.90), m_belt_top, bevel=0.002)
    add_box("LowBelt", (3.12, 0.018, 0.056), (0, 0, 0.48), m_belt_low, bevel=0.002)

    ground_and_export("airport_queue_barrier.glb")


if __name__ == "__main__":
    build_baby_stroller()
    build_luggage_pile()
    build_passport_booth()
    build_queue_barrier()
