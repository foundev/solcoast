"""
Generates 12 bespoke, beveled, smooth-shaded PBR 3D interior & landmark models
for Sol Coast (Round 3 Expansion — Observatory, Port Exchange, Botanical Conservatory,
Highlands Motorsport/Fight Club, & Pelican Reef Lighthouse) using Blender 4.0+ and
exports them as compact Draco-compressed GLBs into public/assets/props/:

  1.  observatory_telescope.glb    — Equatorial brass & carbon-fiber refractor telescope on marble pier
  2.  watch_vault_showcase.glb     — Armored collectors' watch & jewel display pedestal with LED spots
  3.  cargo_container_stack.glb    — Port Sol steel cargo shipping crate & strapped contraband pallet
  4.  warehouse_forklift.glb       — Compact electric harbor forklift with mast, forks & amber beacon
  5.  smuggler_radio_rig.glb       — Maritime encrypted shortwave & radar transceiver console
  6.  botanical_glass_planter.glb  — Wrought-iron & terracotta tiered tropical orchid conservatory planter
  7.  apothecary_bench.glb         — Teak & brass botanical distillation apothecary table with amber flasks
  8.  tea_ceremony_table.glb       — Carved walnut tea lounge table with ceramic service & paper lantern
  9.  boxing_ring_octagon.glb      — Underground fight-club elevated sparring ring with glowing neon ropes
  10. hypercar_turntable.glb       — Carbon & brushed-aluminum exotic showroom turntable with LED ring
  11. nautical_radar_station.glb   — Maritime phosphor radar & coastal chart pedestal
  12. lighthouse_fresnel_beacon.glb — Brass & prismatic glass Fresnel lighthouse lantern assembly

Run:
  blender --background --python scripts/generate-blender-interiors-v4.py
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


def make_mat(
    name,
    base_color,
    roughness=0.4,
    metallic=0.0,
    emission=None,
    emission_strength=0.0,
    coat=0.0,
    alpha=1.0,
):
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
    if alpha < 0.999 and "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    return mat


def add_bevel_smooth(obj, width=0.012, segments=2):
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


def add_cyl(name, radius, depth, loc, mat, rot=(0, 0, 0), verts=22, bevel=0.006):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return add_bevel_smooth(obj, bevel, 2)


def add_cone(name, r1, r2, depth, loc, mat, rot=(0, 0, 0), verts=22, bevel=0.005):
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return add_bevel_smooth(obj, bevel, 2)


def add_sphere(name, radius, loc, mat, scale=(1, 1, 1), segs=18):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=12, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return obj


def add_torus(name, major_r, minor_r, loc, mat, rot=(0, 0, 0), maj_seg=28, min_seg=10):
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
    print(f"[v4] Exported {filename} ({kb:.1f} KB)")


# ── 1. OBSERVATORY TELESCOPE ──────────────────────────────────────────────────
def build_observatory_telescope():
    clear_scene()
    marble = make_mat("ObsMarble", (0.86, 0.84, 0.80), roughness=0.22, coat=0.5)
    brass = make_mat("ObsBrass", (0.90, 0.72, 0.28), roughness=0.18, metallic=0.95)
    carbon = make_mat("ObsCarbon", (0.09, 0.11, 0.14), roughness=0.28, metallic=0.45, coat=0.4)
    ivory = make_mat("ObsIvory", (0.94, 0.92, 0.88), roughness=0.25, coat=0.4)
    lens = make_mat("ObsLens", (0.12, 0.55, 0.95), roughness=0.05, metallic=0.1, emission=(0.15, 0.65, 1.0), emission_strength=1.4)
    cyan = make_mat("ObsChartGlow", (0.14, 0.90, 1.0), roughness=0.2, emission=(0.14, 0.90, 1.0), emission_strength=2.2)

    # Stepped circular marble pier
    add_cyl("BaseStep1", 0.92, 0.18, (0, 0, 0.09), marble, verts=28, bevel=0.015)
    add_cyl("BaseRing", 0.78, 0.08, (0, 0, 0.22), brass, verts=28, bevel=0.008)
    add_cyl("PierCol", 0.34, 1.38, (0, 0, 0.95), marble, verts=24, bevel=0.012)
    add_cyl("PierCap", 0.42, 0.14, (0, 0, 1.68), brass, verts=24, bevel=0.01)

    # Equatorial yoke & declination gear rings
    add_box("YokeBase", (0.58, 0.26, 0.14), (0, 0, 1.82), carbon, bevel=0.012)
    for sx in (-0.26, 0.26):
        add_box(f"YokeArm_{sx}", (0.09, 0.22, 0.56), (sx, 0, 2.12), carbon, bevel=0.01)
        add_cyl(f"DecHub_{sx}", 0.11, 0.08, (sx * 1.18, 0, 2.34), brass, rot=(0, math.pi * 0.5, 0))
    add_torus("RightAscGear", 0.32, 0.025, (0, 0, 1.84), brass)

    # Tilted optical tube assembly (aimed skyward at 38 deg)
    tilt = math.radians(52)
    add_cyl("MainTube", 0.20, 2.35, (0, 0.12, 2.48), ivory, rot=(tilt, 0, 0), verts=26, bevel=0.008)
    add_cyl("DewShield", 0.225, 0.52, (0, -0.82, 3.22), carbon, rot=(tilt, 0, 0), verts=26, bevel=0.008)
    add_cyl("BrassBand1", 0.215, 0.07, (0, -0.44, 2.92), brass, rot=(tilt, 0, 0))
    add_cyl("BrassBand2", 0.215, 0.07, (0, 0.55, 2.14), brass, rot=(tilt, 0, 0))
    add_cyl("ObjectiveLens", 0.185, 0.04, (0, -0.96, 3.33), lens, rot=(tilt, 0, 0))
    # Eyepiece & finder scope
    add_cyl("Eyepiece", 0.065, 0.34, (0, 1.12, 1.70), brass, rot=(tilt, 0, 0))
    add_cyl("FinderTube", 0.048, 0.95, (0.24, 0.06, 2.66), brass, rot=(tilt, 0, 0))
    # Counterweight shaft & brass weights
    add_cyl("CounterShaft", 0.025, 0.72, (0, 0.22, 2.02), carbon, rot=(math.radians(-38), 0, 0))
    add_cyl("CounterW1", 0.12, 0.12, (0, 0.42, 1.82), brass, rot=(math.radians(-38), 0, 0))

    # Side illuminated star-chart console
    add_box("ChartStand", (0.52, 0.38, 0.96), (0.85, 0.45, 0.48), carbon, bevel=0.014)
    add_box("ChartScreen", (0.46, 0.32, 0.04), (0.85, 0.45, 1.00), cyan, rot=(math.radians(22), 0, 0), bevel=0.005)

    export_glb("observatory_telescope.glb")


# ── 2. WATCH VAULT SHOWCASE ───────────────────────────────────────────────────
def build_watch_vault_showcase():
    clear_scene()
    walnut = make_mat("VaultWalnut", (0.18, 0.10, 0.06), roughness=0.26, coat=0.55)
    brass = make_mat("VaultBrass", (0.92, 0.75, 0.28), roughness=0.16, metallic=0.95)
    velvet = make_mat("VaultVelvet", (0.04, 0.14, 0.22), roughness=0.88)
    glass = make_mat("VaultGlass", (0.78, 0.92, 0.98), roughness=0.04, metallic=0.1, alpha=0.26)
    led = make_mat("VaultLED", (1.0, 0.94, 0.78), roughness=0.1, emission=(1.0, 0.92, 0.72), emission_strength=3.0)
    platinum = make_mat("WatchPlat", (0.88, 0.91, 0.95), roughness=0.12, metallic=0.98)
    dial = make_mat("WatchDial", (0.08, 0.82, 0.88), roughness=0.15, emission=(0.10, 0.75, 0.85), emission_strength=1.2)

    # Pedestal base + brass trim
    add_box("PedBase", (1.16, 0.82, 0.98), (0, 0, 0.49), walnut, bevel=0.018)
    add_box("PedPlinth", (1.22, 0.88, 0.08), (0, 0, 0.04), brass, bevel=0.008)
    add_box("PedTrim", (1.20, 0.86, 0.05), (0, 0, 0.98), brass, bevel=0.006)
    add_box("VelvetDeck", (1.04, 0.70, 0.05), (0, 0, 1.03), velvet, bevel=0.006)

    # 3 luxury tourbillon timepieces on velvet cushions
    for sx in (-0.32, 0.0, 0.32):
        add_box(f"Cushion_{sx}", (0.18, 0.18, 0.09), (sx, 0, 1.10), velvet, rot=(math.radians(16), 0, 0), bevel=0.02)
        add_cyl(f"WatchCase_{sx}", 0.058, 0.026, (sx, 0.01, 1.16), platinum, rot=(math.radians(16), 0, 0))
        add_cyl(f"WatchDial_{sx}", 0.046, 0.030, (sx, 0.01, 1.162), dial, rot=(math.radians(16), 0, 0))

    # Armored glass vitrine + brass corner posts + crown LED bar
    for sx in (-0.54, 0.54):
        for sy in (-0.37, 0.37):
            add_cyl(f"Post_{sx}_{sy}", 0.018, 0.72, (sx, sy, 1.38), brass, verts=12, bevel=0.003)
    add_box("GlassBox", (1.08, 0.74, 0.68), (0, 0, 1.37), glass, bevel=0.004)
    add_box("TopCap", (1.14, 0.80, 0.06), (0, 0, 1.74), walnut, bevel=0.01)
    add_box("LedStrip", (0.94, 0.08, 0.02), (0, 0, 1.70), led, bevel=0.003)

    export_glb("watch_vault_showcase.glb")


# ── 3. CARGO CONTAINER STACK & CONTRABAND PALLET ──────────────────────────────
def build_cargo_container_stack():
    clear_scene()
    steel_blue = make_mat("CargoBlue", (0.12, 0.28, 0.46), roughness=0.48, metallic=0.65)
    steel_orange = make_mat("CargoOrange", (0.78, 0.30, 0.10), roughness=0.45, metallic=0.55)
    wood = make_mat("PalletWood", (0.52, 0.37, 0.22), roughness=0.78)
    strap = make_mat("CargoStrap", (0.95, 0.76, 0.14), roughness=0.42)
    dark = make_mat("CargoTrim", (0.14, 0.16, 0.18), roughness=0.5, metallic=0.7)

    # Timber shipping pallet
    for sy in (-0.58, 0, 0.58):
        add_box(f"PalletRun_{sy}", (1.96, 0.12, 0.11), (0, sy, 0.055), wood, bevel=0.006)
    for sx in (-0.84, -0.42, 0, 0.42, 0.84):
        add_box(f"PalletDeck_{sx}", (0.34, 1.34, 0.04), (sx, 0, 0.13), wood, bevel=0.005)

    # Heavy corrugated steel lower crate
    add_box("LowerCrate", (1.82, 1.22, 0.92), (0, 0, 0.61), steel_blue, bevel=0.018)
    for sx in (-0.65, -0.22, 0.22, 0.65):
        add_box(f"Rib_{sx}", (0.08, 1.26, 0.82), (sx, 0, 0.61), steel_blue, bevel=0.008)
    # Corner twist-lock castings
    for sx in (-0.88, 0.88):
        for sy in (-0.58, 0.58):
            add_box(f"Corner_{sx}_{sy}", (0.12, 0.12, 0.12), (sx, sy, 1.04), dark, bevel=0.008)

    # Upper angled high-value security crate + ratchet straps
    add_box("UpperCrate", (1.26, 0.92, 0.68), (-0.12, 0.04, 1.41), steel_orange, rot=(0, 0, 0.11), bevel=0.016)
    for sx in (-0.42, 0.18):
        add_box(f"Strap_{sx}", (0.06, 0.96, 0.72), (sx, 0.04, 1.41), strap, rot=(0, 0, 0.11), bevel=0.004)
    add_box("SideCase", (0.48, 0.76, 0.42), (0.68, -0.06, 1.28), dark, rot=(0, 0, -0.08), bevel=0.012)

    export_glb("cargo_container_stack.glb")


# ── 4. WAREHOUSE FORKLIFT ─────────────────────────────────────────────────────
def build_warehouse_forklift():
    clear_scene()
    yellow = make_mat("LiftYellow", (0.94, 0.66, 0.08), roughness=0.30, coat=0.45)
    dark = make_mat("LiftSteel", (0.12, 0.14, 0.17), roughness=0.42, metallic=0.78)
    rubber = make_mat("LiftTire", (0.08, 0.08, 0.09), roughness=0.85)
    chrome = make_mat("LiftChrome", (0.86, 0.88, 0.92), roughness=0.14, metallic=0.96)
    seat = make_mat("LiftSeat", (0.14, 0.14, 0.16), roughness=0.65)
    amber = make_mat("LiftBeacon", (1.0, 0.58, 0.05), roughness=0.18, emission=(1.0, 0.55, 0.05), emission_strength=3.2)

    # Main chassis & rounded rear counterweight
    add_box("Chassis", (1.08, 1.62, 0.56), (0, -0.15, 0.44), yellow, bevel=0.04)
    add_cyl("Counterweight", 0.54, 0.56, (0, -0.90, 0.44), yellow, verts=22, bevel=0.03)
    add_box("FootWell", (0.92, 0.68, 0.12), (0, 0.12, 0.72), dark, bevel=0.01)

    # 4 heavy industrial tires
    for sx in (-0.56, 0.56):
        add_cyl(f"FrontTire_{sx}", 0.28, 0.18, (sx, 0.46, 0.28), rubber, rot=(0, math.pi * 0.5, 0), verts=20)
        add_cyl(f"RearTire_{sx}", 0.22, 0.16, (sx, -0.78, 0.22), rubber, rot=(0, math.pi * 0.5, 0), verts=20)
        add_cyl(f"FrontRim_{sx}", 0.14, 0.20, (sx, 0.46, 0.28), dark, rot=(0, math.pi * 0.5, 0), verts=16)

    # Operator seat, steering column & ROPS overhead cage
    add_box("SeatBase", (0.46, 0.44, 0.12), (0, -0.34, 0.92), seat, bevel=0.025)
    add_box("SeatBack", (0.46, 0.12, 0.48), (0, -0.54, 1.18), seat, rot=(math.radians(-10), 0, 0), bevel=0.025)
    add_cyl("SteerCol", 0.035, 0.64, (0, 0.24, 1.05), dark, rot=(math.radians(24), 0, 0))
    add_torus("SteerWheel", 0.16, 0.022, (0, 0.12, 1.34), dark, rot=(math.radians(24), 0, 0))

    for sx in (-0.46, 0.46):
        add_box(f"CageF_{sx}", (0.055, 0.055, 1.28), (sx, 0.42, 1.38), dark, rot=(math.radians(-6), 0, 0), bevel=0.008)
        add_box(f"CageR_{sx}", (0.055, 0.055, 1.30), (sx, -0.82, 1.36), dark, rot=(math.radians(8), 0, 0), bevel=0.008)
        add_box(f"CageTop_{sx}", (0.055, 1.22, 0.055), (sx, -0.20, 2.00), dark, bevel=0.008)
    for sy in (-0.72, -0.38, -0.04, 0.30):
        add_box(f"CageBar_{sy}", (0.94, 0.045, 0.045), (0, sy, 2.00), dark, bevel=0.006)
    add_cyl("Beacon", 0.065, 0.12, (0, -0.72, 2.08), amber, verts=16)

    # Dual vertical steel mast + hydraulic cylinder + twin L-shaped forks
    for sx in (-0.34, 0.34):
        add_box(f"Mast_{sx}", (0.09, 0.12, 2.15), (sx, 0.78, 1.18), dark, bevel=0.01)
    add_cyl("HydRam", 0.055, 1.75, (0, 0.74, 1.08), chrome, verts=16)
    add_box("Carriage", (0.96, 0.10, 0.36), (0, 0.88, 0.34), dark, bevel=0.01)
    for sx in (-0.28, 0.28):
        add_box(f"ForkV_{sx}", (0.11, 0.045, 0.44), (sx, 0.94, 0.32), dark, bevel=0.006)
        add_box(f"ForkH_{sx}", (0.11, 1.05, 0.045), (sx, 1.44, 0.12), dark, bevel=0.006)

    export_glb("warehouse_forklift.glb")


# ── 5. SMUGGLER RADIO & TRANSPONDER RIG ───────────────────────────────────────
def build_smuggler_radio_rig():
    clear_scene()
    steel = make_mat("RadioSteel", (0.16, 0.19, 0.23), roughness=0.42, metallic=0.72)
    desk = make_mat("RadioDesk", (0.24, 0.20, 0.16), roughness=0.52)
    green = make_mat("ScopeGreen", (0.12, 0.95, 0.46), roughness=0.15, emission=(0.12, 0.95, 0.46), emission_strength=2.4)
    amber = make_mat("DialAmber", (1.0, 0.68, 0.14), roughness=0.15, emission=(1.0, 0.68, 0.14), emission_strength=2.2)
    brass = make_mat("RadioKnob", (0.85, 0.70, 0.32), roughness=0.22, metallic=0.9)

    add_box("TableTop", (1.84, 0.82, 0.07), (0, 0, 0.76), desk, bevel=0.012)
    for sx in (-0.84, 0.84):
        add_box(f"Leg_{sx}", (0.08, 0.74, 0.74), (sx, 0, 0.37), steel, bevel=0.008)
    # Transceiver rack housing
    add_box("RackLeft", (0.68, 0.42, 0.44), (-0.46, -0.14, 1.01), steel, bevel=0.012)
    add_box("RackRight", (0.68, 0.42, 0.38), (0.44, -0.14, 0.98), steel, bevel=0.012)
    add_box("ScopeScreen", (0.34, 0.03, 0.22), (-0.54, 0.075, 1.05), green, bevel=0.004)
    add_box("FreqDisplay", (0.42, 0.03, 0.12), (0.44, 0.075, 1.05), amber, bevel=0.004)
    for idx, sx in enumerate((-0.24, -0.16, 0.26, 0.44, 0.62)):
        add_cyl(f"Knob_{idx}", 0.032, 0.04, (sx, 0.085, 0.90), brass, rot=(math.pi * 0.5, 0, 0), verts=14)
    # Antenna coil & gooseneck mic
    add_cyl("AntBase", 0.05, 0.14, (0.72, -0.26, 1.24), steel)
    add_cyl("AntMast", 0.014, 0.95, (0.72, -0.26, 1.72), brass, verts=10)
    add_cyl("MicBase", 0.06, 0.03, (0.0, 0.16, 0.81), steel)
    add_cyl("MicStem", 0.012, 0.26, (0.0, 0.18, 0.94), steel, rot=(math.radians(-22), 0, 0))
    add_sphere("MicHead", 0.032, (0.0, 0.24, 1.06), brass)

    export_glb("smuggler_radio_rig.glb")


# ── 6. BOTANICAL GLASS PLANTER & ORCHID ATRIUM ───────────────────────────────
def build_botanical_glass_planter():
    clear_scene()
    iron = make_mat("BotIron", (0.10, 0.16, 0.14), roughness=0.35, metallic=0.82)
    terra = make_mat("BotTerra", (0.68, 0.32, 0.18), roughness=0.68)
    soil = make_mat("BotSoil", (0.16, 0.11, 0.08), roughness=0.92)
    leaf_a = make_mat("BotLeafDark", (0.08, 0.36, 0.16), roughness=0.45, coat=0.2)
    leaf_b = make_mat("BotLeafLush", (0.16, 0.54, 0.22), roughness=0.42, coat=0.25)
    orchid = make_mat("BotOrchid", (0.98, 0.36, 0.66), roughness=0.32, emission=(0.95, 0.28, 0.58), emission_strength=0.45)
    gold_blossom = make_mat("BotGold", (1.0, 0.80, 0.20), roughness=0.32, emission=(1.0, 0.78, 0.18), emission_strength=0.35)

    # Octagonal terracotta basin + wrought-iron pedestal ribs
    add_cyl("BasinOuter", 0.92, 0.54, (0, 0, 0.27), terra, verts=8, bevel=0.02)
    add_cyl("BasinRim", 0.98, 0.08, (0, 0, 0.54), terra, verts=8, bevel=0.012)
    add_cyl("SoilBed", 0.86, 0.08, (0, 0, 0.48), soil, verts=8, bevel=0.005)
    # Tiered upper bowl
    add_cyl("TierStem", 0.16, 0.62, (0, 0, 0.82), iron, verts=16)
    add_cyl("UpperBowl", 0.52, 0.24, (0, 0, 1.18), terra, verts=12, bevel=0.015)

    # Lush sculpted tropical palm & monstera frond fans + glowing orchids
    for i in range(10):
        ang = i * (2 * math.pi / 10)
        r = 0.46 if i % 2 == 0 else 0.32
        mat_l = leaf_a if i % 2 == 0 else leaf_b
        add_box(
            f"Frond_{i}",
            (0.18, 0.62, 0.025),
            (math.cos(ang) * r, math.sin(ang) * r, 0.76 + (i % 3) * 0.08),
            mat_l,
            rot=(math.radians(28), 0, ang - math.pi * 0.5),
            bevel=0.008,
        )
    for i in range(7):
        ang = i * (2 * math.pi / 7) + 0.3
        add_box(
            f"TopLeaf_{i}",
            (0.14, 0.48, 0.025),
            (math.cos(ang) * 0.24, math.sin(ang) * 0.24, 1.48),
            leaf_b,
            rot=(math.radians(34), 0, ang - math.pi * 0.5),
            bevel=0.008,
        )
    # Blooming orchid clusters
    for i in range(6):
        ang = i * (2 * math.pi / 6)
        r = 0.26 if i % 2 == 0 else 0.52
        z = 1.62 if i % 2 == 0 else 0.92
        add_sphere(f"Orchid_{i}", 0.085, (math.cos(ang) * r, math.sin(ang) * r, z), orchid if i % 2 == 0 else gold_blossom, scale=(1.1, 0.8, 0.7))

    export_glb("botanical_glass_planter.glb")


# ── 7. APOTHECARY DISTILLATION BENCH ─────────────────────────────────────────
def build_apothecary_bench():
    clear_scene()
    teak = make_mat("ApothTeak", (0.32, 0.18, 0.10), roughness=0.36, coat=0.35)
    marble = make_mat("ApothMarble", (0.90, 0.89, 0.86), roughness=0.22, coat=0.45)
    brass = make_mat("ApothBrass", (0.88, 0.70, 0.26), roughness=0.20, metallic=0.92)
    amber_glass = make_mat("ApothAmber", (0.82, 0.44, 0.08), roughness=0.12, coat=0.7, emission=(0.75, 0.36, 0.05), emission_strength=0.45)
    emerald_glass = make_mat("ApothEmerald", (0.10, 0.78, 0.44), roughness=0.12, coat=0.7, emission=(0.08, 0.72, 0.38), emission_strength=0.55)

    # Drawer cabinet & marble worktop
    add_box("CabBody", (1.80, 0.78, 0.84), (0, 0, 0.42), teak, bevel=0.016)
    add_box("MarbleTop", (1.88, 0.86, 0.06), (0, 0, 0.87), marble, bevel=0.01)
    # Drawer pulls
    for sx in (-0.54, 0, 0.54):
        for sz in (0.30, 0.62):
            add_box(f"Pull_{sx}_{sz}", (0.14, 0.03, 0.03), (sx, 0.40, sz), brass, bevel=0.004)
    # Back spice/vial rack
    add_box("BackRack", (1.68, 0.18, 0.56), (0, -0.32, 1.18), teak, bevel=0.01)
    for idx, sx in enumerate((-0.66, -0.44, -0.22, 0.0, 0.22, 0.44, 0.66)):
        mat_f = amber_glass if idx % 2 == 0 else emerald_glass
        add_cyl(f"Vial_{idx}", 0.045, 0.16, (sx, -0.28, 1.24), mat_f, verts=14)
    # Brass alembic condenser + glowing flasks on tabletop
    add_sphere("AlembicBulb", 0.14, (-0.42, 0.06, 1.04), brass)
    add_cone("AlembicNeck", 0.06, 0.025, 0.24, (-0.42, 0.06, 1.24), brass)
    add_cyl("CoilTube", 0.016, 0.42, (-0.22, 0.06, 1.24), brass, rot=(0, math.radians(74), 0))
    add_sphere("FlaskGreen", 0.11, (0.08, 0.08, 1.01), emerald_glass)
    add_cyl("FlaskNeck", 0.035, 0.12, (0.08, 0.08, 1.14), emerald_glass)
    # Stone mortar & pestle
    add_cone("Mortar", 0.08, 0.11, 0.12, (0.56, 0.12, 0.96), marble, verts=16)
    add_cyl("Pestle", 0.022, 0.18, (0.59, 0.12, 1.04), teak, rot=(0, math.radians(28), 0))

    export_glb("apothecary_bench.glb")


# ── 8. TEA CEREMONY TABLE ─────────────────────────────────────────────────────
def build_tea_ceremony_table():
    clear_scene()
    walnut = make_mat("TeaWalnut", (0.24, 0.14, 0.08), roughness=0.30, coat=0.45)
    ceramic = make_mat("TeaCeramic", (0.16, 0.48, 0.42), roughness=0.18, coat=0.7)
    brass = make_mat("TeaBrass", (0.88, 0.72, 0.26), roughness=0.22, metallic=0.92)
    cushion = make_mat("TeaCushion", (0.76, 0.34, 0.24), roughness=0.84)
    lantern = make_mat("TeaLantern", (1.0, 0.84, 0.56), roughness=0.45, emission=(1.0, 0.78, 0.44), emission_strength=2.2)

    # Low sculpted table
    add_box("Top", (1.52, 0.92, 0.07), (0, 0, 0.42), walnut, bevel=0.016)
    for sx in (-0.64, 0.64):
        for sy in (-0.36, 0.36):
            add_box(f"Leg_{sx}_{sy}", (0.08, 0.08, 0.40), (sx, sy, 0.20), walnut, bevel=0.01)
    # Floor seating cushions
    for sy in (-0.74, 0.74):
        for sx in (-0.38, 0.38):
            add_cyl(f"Cush_{sx}_{sy}", 0.24, 0.09, (sx, sy, 0.045), cushion, verts=18, bevel=0.02)
    # Brass tray, teapot, 4 tea cups & glowing centerpiece lantern
    add_cyl("Tray", 0.28, 0.025, (-0.18, 0, 0.47), brass, verts=22)
    add_sphere("Teapot", 0.095, (-0.18, 0, 0.55), ceramic, scale=(1.0, 1.0, 0.82))
    for i in range(4):
        ang = i * (math.pi * 0.5) + 0.4
        add_cyl(f"Cup_{i}", 0.036, 0.055, (-0.18 + math.cos(ang) * 0.17, math.sin(ang) * 0.17, 0.51), ceramic, verts=14)
    add_cyl("LanternBase", 0.10, 0.04, (0.42, 0, 0.48), walnut, verts=16)
    add_cyl("LanternGlow", 0.09, 0.24, (0.42, 0, 0.62), lantern, verts=16)
    add_cyl("LanternCap", 0.11, 0.03, (0.42, 0, 0.75), walnut, verts=16)

    export_glb("tea_ceremony_table.glb")


# ── 9. UNDERGROUND FIGHT-CLUB BOXING RING ────────────────────────────────────
def build_boxing_ring_octagon():
    clear_scene()
    canvas = make_mat("RingCanvas", (0.14, 0.17, 0.24), roughness=0.78)
    apron = make_mat("RingApron", (0.08, 0.09, 0.13), roughness=0.52)
    steel = make_mat("RingSteel", (0.28, 0.32, 0.38), roughness=0.28, metallic=0.88)
    rope_cyan = make_mat("RopeCyan", (0.14, 0.92, 1.0), roughness=0.25, emission=(0.14, 0.92, 1.0), emission_strength=2.1)
    rope_pink = make_mat("RopePink", (1.0, 0.22, 0.56), roughness=0.25, emission=(1.0, 0.22, 0.56), emission_strength=2.1)
    pad_red = make_mat("PadRed", (0.90, 0.14, 0.22), roughness=0.4, coat=0.25)
    pad_blue = make_mat("PadBlue", (0.12, 0.46, 0.94), roughness=0.4, coat=0.25)

    # Raised sparring platform + center emblem ring
    add_box("RingBase", (4.80, 4.80, 0.56), (0, 0, 0.28), apron, bevel=0.025)
    add_box("RingMat", (4.56, 4.56, 0.06), (0, 0, 0.58), canvas, bevel=0.01)
    add_torus("CenterEmblem", 0.85, 0.035, (0, 0, 0.615), rope_pink, maj_seg=32, min_seg=8)

    # 4 corner posts + colored corner pads
    corners = [(-2.22, -2.22, pad_red), (2.22, 2.22, pad_blue), (-2.22, 2.22, steel), (2.22, -2.22, steel)]
    for idx, (cx, cy, pmat) in enumerate(corners):
        add_cyl(f"Post_{idx}", 0.085, 1.48, (cx, cy, 1.32), steel, verts=16)
        add_cyl(f"Pad_{idx}", 0.11, 1.12, (cx * 0.94, cy * 0.94, 1.24), pmat, verts=14)

    # 3 tiers of taut glowing neon ropes around all 4 sides
    for tier, z in enumerate((0.96, 1.32, 1.68)):
        rmat = rope_pink if tier == 1 else rope_cyan
        for sy in (-2.18, 2.18):
            add_cyl(f"RopeX_{tier}_{sy}", 0.022, 4.38, (0, sy, z), rmat, rot=(0, math.pi * 0.5, 0), verts=10)
        for sx in (-2.18, 2.18):
            add_cyl(f"RopeY_{tier}_{sx}", 0.022, 4.38, (sx, 0, z), rmat, rot=(math.pi * 0.5, 0, 0), verts=10)

    # Entry steps on +Y edge
    add_box("Step1", (0.95, 0.34, 0.22), (0, 2.56, 0.11), steel, bevel=0.01)
    add_box("Step2", (0.95, 0.34, 0.42), (0, 2.38, 0.21), steel, bevel=0.01)

    export_glb("boxing_ring_octagon.glb")


# ── 10. EXOTIC HYPERCAR SHOWROOM TURNTABLE ────────────────────────────────────
def build_hypercar_turntable():
    clear_scene()
    carbon = make_mat("TurnCarbon", (0.10, 0.12, 0.15), roughness=0.22, metallic=0.4, coat=0.65)
    alum = make_mat("TurnAlum", (0.78, 0.82, 0.88), roughness=0.20, metallic=0.92)
    cyan = make_mat("TurnCyan", (0.14, 0.92, 1.0), roughness=0.1, emission=(0.14, 0.92, 1.0), emission_strength=2.8)
    red_coat = make_mat("ShowCarRed", (0.86, 0.08, 0.14), roughness=0.12, metallic=0.35, coat=0.95)
    glass = make_mat("ShowCarGlass", (0.06, 0.09, 0.14), roughness=0.06, metallic=0.5, coat=0.9)
    gold = make_mat("ShowRimGold", (0.92, 0.74, 0.24), roughness=0.16, metallic=0.96)
    tire = make_mat("ShowTire", (0.07, 0.07, 0.08), roughness=0.82)

    # Circular rotating showroom plinth + glowing LED ring
    add_cyl("PlinthBase", 2.75, 0.18, (0, 0, 0.09), alum, verts=36, bevel=0.015)
    add_cyl("PlinthDeck", 2.58, 0.06, (0, 0, 0.20), carbon, verts=36, bevel=0.008)
    add_torus("PlinthLED", 2.66, 0.025, (0, 0, 0.21), cyan, maj_seg=44, min_seg=10)

    # Sculpted mid-engine concept hypercar silhouette perched on turntable!
    add_box("CarLower", (1.88, 4.18, 0.42), (0, 0, 0.56), red_coat, bevel=0.08)
    add_box("CarNose", (1.76, 1.25, 0.26), (0, 1.62, 0.48), red_coat, rot=(math.radians(8), 0, 0), bevel=0.07)
    add_box("CarDeck", (1.82, 1.38, 0.34), (0, -1.25, 0.68), red_coat, bevel=0.06)
    add_box("CarCanopy", (1.36, 1.85, 0.44), (0, 0.05, 0.92), glass, bevel=0.14)
    add_box("CarWing", (1.86, 0.26, 0.05), (0, -1.92, 1.04), carbon, bevel=0.01)
    for sx in (-0.64, 0.64):
        add_box(f"WingStrut_{sx}", (0.05, 0.18, 0.24), (sx, -1.86, 0.90), carbon, bevel=0.006)
    for sx in (-0.88, 0.88):
        for sy in (-1.30, 1.30):
            add_cyl(f"Tire_{sx}_{sy}", 0.33, 0.24, (sx, sy, 0.56), tire, rot=(0, math.pi * 0.5, 0), verts=22)
            add_cyl(f"Rim_{sx}_{sy}", 0.21, 0.26, (sx, sy, 0.56), gold, rot=(0, math.pi * 0.5, 0), verts=16)
    # Spec plaque stand at front of turntable
    add_box("PlaquePost", (0.06, 0.06, 0.86), (1.85, 1.95, 0.43), alum, bevel=0.006)
    add_box("PlaqueHead", (0.52, 0.32, 0.03), (1.85, 1.95, 0.90), cyan, rot=(math.radians(36), 0, math.radians(-38)), bevel=0.005)

    export_glb("hypercar_turntable.glb")


# ── 11. NAUTICAL RADAR & CHART STATION ────────────────────────────────────────
def build_nautical_radar_station():
    clear_scene()
    navy = make_mat("NavNavy", (0.10, 0.16, 0.24), roughness=0.38, metallic=0.55)
    brass = make_mat("NavBrass", (0.90, 0.74, 0.28), roughness=0.18, metallic=0.94)
    radar = make_mat("NavRadar", (0.08, 0.96, 0.56), roughness=0.10, emission=(0.08, 0.96, 0.56), emission_strength=2.6)
    chart = make_mat("NavChart", (0.86, 0.84, 0.74), roughness=0.65)
    dark = make_mat("NavDark", (0.08, 0.10, 0.12), roughness=0.45, metallic=0.7)

    # Heavy marine pedestal & brass binnacle hood
    add_cyl("RadarPed", 0.34, 0.92, (-0.52, 0, 0.46), navy, verts=20, bevel=0.014)
    add_cyl("RadarRing", 0.38, 0.08, (-0.52, 0, 0.94), brass, verts=22, bevel=0.008)
    add_cyl("RadarScope", 0.32, 0.05, (-0.52, 0, 0.98), radar, verts=22, bevel=0.004)
    add_box("SweepLine", (0.28, 0.015, 0.015), (-0.42, 0, 1.01), brass, rot=(0, 0, 0.45), bevel=0.002)

    # Illuminated coastal navigation chart desk beside radar
    add_box("ChartCabinet", (1.28, 0.84, 0.88), (0.52, 0, 0.44), navy, bevel=0.016)
    add_box("ChartPaper", (1.12, 0.68, 0.03), (0.52, 0, 0.90), chart, bevel=0.004)
    add_box("ChartRuler", (0.52, 0.06, 0.02), (0.48, 0.12, 0.925), brass, rot=(0, 0, 0.24), bevel=0.003)
    add_box("Hood", (1.26, 0.28, 0.34), (0.52, -0.34, 1.05), dark, bevel=0.012)
    add_box("SonarScreen", (0.98, 0.03, 0.22), (0.52, -0.19, 1.06), radar, bevel=0.004)

    export_glb("nautical_radar_station.glb")


# ── 12. LIGHTHOUSE FRESNEL BEACON ─────────────────────────────────────────────
def build_lighthouse_fresnel_beacon():
    clear_scene()
    brass = make_mat("FresnelBrass", (0.92, 0.74, 0.26), roughness=0.16, metallic=0.96)
    iron = make_mat("FresnelIron", (0.14, 0.16, 0.19), roughness=0.38, metallic=0.82)
    prism = make_mat("FresnelPrism", (0.98, 0.94, 0.82), roughness=0.05, metallic=0.15, alpha=0.55)
    core = make_mat("FresnelCore", (1.0, 0.86, 0.42), roughness=0.08, emission=(1.0, 0.84, 0.36), emission_strength=4.5)

    # Pedestal & clockwork rotation drum
    add_cyl("DrumBase", 0.68, 0.22, (0, 0, 0.11), iron, verts=24, bevel=0.015)
    add_cyl("ClockworkDrum", 0.52, 0.86, (0, 0, 0.65), brass, verts=24, bevel=0.014)
    add_torus("MercuryBath", 0.56, 0.045, (0, 0, 1.08), iron, maj_seg=28)

    # Glowing central lantern lamp
    add_sphere("LampCore", 0.24, (0, 0, 1.72), core, scale=(1, 1, 1.35))

    # Concentric bullseye Fresnel prism rings & brass vertical ribs
    for sz in (1.26, 1.48, 1.72, 1.96, 2.18):
        r = 0.54 - abs(sz - 1.72) * 0.18
        add_torus(f"PrismRing_{sz}", r, 0.052, (0, 0, sz), prism, maj_seg=28, min_seg=10)
    for i in range(6):
        ang = i * (2 * math.pi / 6)
        add_box(
            f"BrassRib_{i}",
            (0.04, 0.05, 1.12),
            (math.cos(ang) * 0.55, math.sin(ang) * 0.55, 1.72),
            brass,
            rot=(0, 0, ang),
            bevel=0.005,
        )
    # Domed brass ventilator crown
    add_cone("VentCrown", 0.56, 0.16, 0.36, (0, 0, 2.46), brass, verts=24, bevel=0.01)
    add_sphere("VentBall", 0.11, (0, 0, 2.72), brass)

    export_glb("lighthouse_fresnel_beacon.glb")


def main():
    build_observatory_telescope()
    build_watch_vault_showcase()
    build_cargo_container_stack()
    build_warehouse_forklift()
    build_smuggler_radio_rig()
    build_botanical_glass_planter()
    build_apothecary_bench()
    build_tea_ceremony_table()
    build_boxing_ring_octagon()
    build_hypercar_turntable()
    build_nautical_radar_station()
    build_lighthouse_fresnel_beacon()
    print("[v4] All 12 Round-3 expansion Blender GLBs generated!")


if __name__ == "__main__":
    main()
