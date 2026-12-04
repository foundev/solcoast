"""
Generates 5 authentic everyday Miami urban streetscape GLB models in Blender 4.0+
and exports them into public/assets/props/:

  1. prop_terrace_patio.glb  — Sidewalk restaurant dining terrace with teak deck, planter rail,
                               2 bistro tables, 4 chairs, coastal parasol, warm candle lanterns & menu board
  2. prop_bike_rack.glb      — Stainless-steel 3-hoop city bike rack with 2 detailed Miami bicycles
  3. prop_bus_shelter.glb    — Modern glass & aluminum Metrobus shelter with bench & illuminated ad panel
  4. prop_parking_meter.glb  — Solar-powered digital Pay-to-Park curbside parking kiosk
  5. prop_trash_bin.glb      — Twin coastal slatted-steel public litter & blue recycling bins

Run:
  blender --background --python scripts/generate-blender-street-v2.py
  node scripts/compress-props.mjs public/assets/props/prop_terrace_patio.glb ...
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


def add_bevel_smooth(obj, width=0.01, segments=2):
    if width > 0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = width
        mod.segments = segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.shade_smooth()
    return obj


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.01):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    return add_bevel_smooth(obj, bevel, 2)


def add_cyl(name, radius, depth, loc, mat, rot=(0, 0, 0), verts=18, bevel=0.005):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return add_bevel_smooth(obj, bevel, 2)


def add_cone(name, r1, r2, depth, loc, mat, rot=(0, 0, 0), verts=16, bevel=0.004):
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return add_bevel_smooth(obj, bevel, 2)


def add_sphere(name, radius, loc, mat, scale=(1, 1, 1), segs=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=8, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return obj


def add_torus(name, major_r, minor_r, loc, mat, rot=(0, 0, 0), maj_seg=22, min_seg=8):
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
    print(f"[street-v2] Exported {filename} ({kb:.1f} KB)")


# ── 1. SIDEWALK RESTAURANT TERRACE PATIO ──────────────────────────────────────
def build_terrace_patio():
    clear_scene()
    teak = make_mat("TerraceTeak", (0.34, 0.21, 0.12), roughness=0.58)
    iron = make_mat("TerraceIron", (0.12, 0.14, 0.17), roughness=0.35, metallic=0.82)
    hedge = make_mat("TerraceHedge", (0.11, 0.36, 0.16), roughness=0.86)
    blossom = make_mat("TerraceBlossom", (0.95, 0.28, 0.56), roughness=0.6)
    linen = make_mat("TerraceLinen", (0.96, 0.94, 0.89), roughness=0.72)
    chair_wood = make_mat("ChairRattan", (0.68, 0.48, 0.28), roughness=0.62)
    canopy = make_mat("TintCanopy", (0.94, 0.36, 0.52), roughness=0.72)
    candle = make_mat("TerraceGlow", (1.0, 0.78, 0.34), roughness=0.15, emission=(1.0, 0.74, 0.26), emission_strength=3.0)
    slate = make_mat("MenuSlate", (0.10, 0.12, 0.15), roughness=0.78)
    chalk = make_mat("MenuChalk", (0.94, 0.92, 0.84), roughness=0.8)

    # Slatted teak patio platform (X: 3.4m wide along street, Y: 1.75m deep)
    add_box("DeckBase", (3.40, 1.72, 0.08), (0, 0, 0.04), teak, bevel=0.01)

    # Perimeter low planter boxes on left/right ends + wrought iron railing on street-facing (+Y) side
    for sx in (-1.56, 1.56):
        add_box(f"Planter_{sx}", (0.28, 1.62, 0.52), (sx, 0, 0.30), teak, bevel=0.012)
        add_box(f"Hedge_{sx}", (0.24, 1.48, 0.34), (sx, 0, 0.68), hedge, bevel=0.04)
        for sy in (-0.52, 0.0, 0.52):
            add_sphere(f"Flwr_{sx}_{sy}", 0.085, (sx, sy, 0.86), blossom)
    # Street-side decorative terrace railing
    add_box("FrontRailTop", (2.96, 0.05, 0.05), (0, 0.82, 0.84), iron, bevel=0.006)
    add_box("FrontRailMid", (2.96, 0.04, 0.04), (0, 0.82, 0.44), iron, bevel=0.006)
    for sx in (-1.38, -0.68, 0.0, 0.68, 1.38):
        add_cyl(f"RailPost_{sx}", 0.025, 0.80, (sx, 0.82, 0.46), iron, verts=10)

    # Two bistro tables with linen cloths, 4 café chairs & warm glowing candle lanterns!
    for tx in (-0.78, 0.78):
        add_cyl(f"TblPed_{tx}", 0.04, 0.72, (tx, -0.05, 0.44), iron, verts=12)
        add_cyl(f"TblFoot_{tx}", 0.24, 0.03, (tx, -0.05, 0.095), iron, verts=14)
        add_cyl(f"TblTop_{tx}", 0.44, 0.05, (tx, -0.05, 0.80), linen, verts=18, bevel=0.01)
        # Warm glowing tabletop candle lantern
        add_cyl(f"Candle_{tx}", 0.045, 0.14, (tx, -0.05, 0.89), candle, verts=12)
        # Paired bistro chairs left & right of each table
        for side in (-1, 1):
            cx = tx + side * 0.54
            add_box(f"Seat_{tx}_{side}", (0.38, 0.38, 0.05), (cx, -0.05, 0.48), chair_wood, bevel=0.01)
            add_box(f"Back_{tx}_{side}", (0.05, 0.36, 0.42), (cx + side * 0.17, -0.05, 0.70), chair_wood, bevel=0.01)
            for lx in (-0.15, 0.15):
                for ly in (-0.15, 0.15):
                    add_cyl(f"CLeg_{tx}_{side}_{lx}_{ly}", 0.015, 0.40, (cx + lx, -0.05 + ly, 0.28), iron, verts=8, bevel=0)

    # Central coastal parasol umbrella shading both tables
    add_cyl("UmbPole", 0.032, 2.48, (0, 0.10, 1.32), iron, verts=12)
    add_cone("UmbCanopy", 1.38, 0.08, 0.48, (0, 0.10, 2.46), canopy, verts=10, bevel=0.01)
    add_sphere("UmbFinial", 0.05, (0, 0.10, 2.72), iron)

    # Classic restaurant A-frame sidewalk menu board on corner
    add_box("MenuFront", (0.48, 0.03, 0.86), (-1.56, 0.96, 0.45), teak, rot=(math.radians(-12), 0, 0.18), bevel=0.008)
    add_box("MenuSlateF", (0.38, 0.035, 0.64), (-1.56, 0.96, 0.50), slate, rot=(math.radians(-12), 0, 0.18), bevel=0.003)
    add_box("MenuText", (0.28, 0.04, 0.05), (-1.56, 0.96, 0.64), chalk, rot=(math.radians(-12), 0, 0.18), bevel=0.002)

    export_glb("prop_terrace_patio.glb")


# ── 2. CITY BIKE RACK WITH PARKED BICYCLES ────────────────────────────────────
def add_bicycle(prefix, loc_x, loc_y, yaw, frame_mat, tire_mat, chrome_mat, seat_mat, basket_mat=None):
    """Builds a crisp Miami city cruiser bicycle centered at (loc_x, loc_y)."""
    cos_y, sin_y = math.cos(yaw), math.sin(yaw)

    def to_world(lx, ly, lz):
        return (loc_x + lx * cos_y - ly * sin_y, loc_y + lx * sin_y + ly * cos_y, lz)

    # Front & rear wheels (radius 0.33m)
    for label, wy in (("Rear", -0.52), ("Front", 0.52)):
        add_torus(f"{prefix}_{label}Tire", 0.31, 0.032, to_world(0, wy, 0.34), tire_mat, rot=(0, math.pi * 0.5, yaw), maj_seg=20, min_seg=8)
        add_torus(f"{prefix}_{label}Rim", 0.28, 0.014, to_world(0, wy, 0.34), chrome_mat, rot=(0, math.pi * 0.5, yaw), maj_seg=18, min_seg=6)
        add_cyl(f"{prefix}_{label}Hub", 0.025, 0.09, to_world(0, wy, 0.34), chrome_mat, rot=(0, math.pi * 0.5, yaw), verts=10, bevel=0)

    # Frame diamond tubes
    add_cyl(f"{prefix}_SeatTube", 0.018, 0.56, to_world(0, -0.14, 0.58), frame_mat, rot=(math.radians(-14), 0, yaw), verts=10, bevel=0)
    add_cyl(f"{prefix}_DownTube", 0.020, 0.64, to_world(0, 0.14, 0.56), frame_mat, rot=(math.radians(46), 0, yaw), verts=10, bevel=0)
    add_cyl(f"{prefix}_TopTube", 0.018, 0.54, to_world(0, 0.08, 0.78), frame_mat, rot=(math.radians(82), 0, yaw), verts=10, bevel=0)
    add_cyl(f"{prefix}_RearStay", 0.014, 0.48, to_world(0, -0.34, 0.50), frame_mat, rot=(math.radians(-42), 0, yaw), verts=8, bevel=0)
    add_cyl(f"{prefix}_Fork", 0.018, 0.58, to_world(0, 0.44, 0.60), frame_mat, rot=(math.radians(-18), 0, yaw), verts=10, bevel=0)
    # Saddle & handlebars
    add_box(f"{prefix}_Saddle", (0.14, 0.24, 0.05), to_world(0, -0.20, 0.90), seat_mat, rot=(0, 0, yaw), bevel=0.015)
    add_cyl(f"{prefix}_Stem", 0.016, 0.22, to_world(0, 0.36, 0.92), chrome_mat, rot=(math.radians(-16), 0, yaw), verts=10, bevel=0)
    add_cyl(f"{prefix}_Handlebar", 0.015, 0.52, to_world(0, 0.34, 1.00), chrome_mat, rot=(0, math.pi * 0.5, yaw), verts=10, bevel=0)
    if basket_mat is not None:
        add_box(f"{prefix}_Basket", (0.28, 0.20, 0.18), to_world(0, 0.50, 0.88), basket_mat, rot=(0, 0, yaw), bevel=0.012)


def build_bike_rack():
    clear_scene()
    steel = make_mat("RackSteel", (0.76, 0.80, 0.84), roughness=0.22, metallic=0.92)
    pad = make_mat("RackPad", (0.48, 0.50, 0.54), roughness=0.82)
    tire = make_mat("BikeTire", (0.08, 0.08, 0.09), roughness=0.84)
    chrome = make_mat("BikeChrome", (0.86, 0.88, 0.92), roughness=0.14, metallic=0.95)
    seat = make_mat("BikeLeather", (0.34, 0.18, 0.10), roughness=0.52)
    bike_teal = make_mat("BikeTeal", (0.08, 0.78, 0.74), roughness=0.20, metallic=0.35, coat=0.75)
    bike_coral = make_mat("BikeCoral", (0.96, 0.34, 0.44), roughness=0.20, metallic=0.35, coat=0.75)
    basket = make_mat("BikeBasket", (0.72, 0.55, 0.34), roughness=0.78)

    # Low anchor base strip
    add_box("BaseRail", (2.10, 0.36, 0.05), (0, 0, 0.025), pad, bevel=0.008)

    # 3 classic inverted-U municipal bike rack hoops
    for sx in (-0.74, 0.0, 0.74):
        for sy in (-0.30, 0.30):
            add_cyl(f"HoopLeg_{sx}_{sy}", 0.024, 0.78, (sx, sy, 0.42), steel, verts=12, bevel=0.003)
        add_cyl(f"HoopTop_{sx}", 0.024, 0.62, (sx, 0, 0.81), steel, rot=(math.pi * 0.5, 0, 0), verts=12, bevel=0.003)

    # 2 parked Miami cruiser bikes locked cleanly to the left & right hoops
    add_bicycle("BikeA", -0.58, 0.04, 0.05, bike_teal, tire, chrome, seat, basket)
    add_bicycle("BikeB", 0.58, -0.04, math.pi - 0.06, bike_coral, tire, chrome, seat, None)

    export_glb("prop_bike_rack.glb")


# ── 3. MODERN MIAMI METROBUS SHELTER ──────────────────────────────────────────
def build_bus_shelter():
    clear_scene()
    alum = make_mat("ShelterAlum", (0.72, 0.76, 0.82), roughness=0.26, metallic=0.88)
    dark = make_mat("ShelterDark", (0.14, 0.17, 0.22), roughness=0.38, metallic=0.76)
    glass = make_mat("ShelterGlass", (0.72, 0.90, 0.96), roughness=0.06, metallic=0.1, alpha=0.28)
    wood = make_mat("ShelterWood", (0.56, 0.36, 0.20), roughness=0.62)
    transit_blue = make_mat("TransitBlue", (0.06, 0.46, 0.84), roughness=0.30, coat=0.5)
    ad_glow = make_mat("ShelterGlow", (0.96, 0.98, 1.0), roughness=0.15, emission=(0.45, 0.86, 1.0), emission_strength=1.8)

    # Cantilevered roof canopy (3.4m wide along street, 1.55m deep)
    add_box("RoofFrame", (3.44, 1.56, 0.10), (0, 0.06, 2.48), dark, bevel=0.014)
    add_box("RoofGlass", (3.22, 1.36, 0.04), (0, 0.06, 2.52), glass, bevel=0.004)
    # Rear structural posts & glass windbreak panels
    for sx in (-1.58, -0.42, 0.74, 1.58):
        add_box(f"Post_{sx}", (0.09, 0.09, 2.46), (sx, -0.58, 1.23), alum, bevel=0.01)
    add_box("BackGlassL", (1.06, 0.03, 1.98), (-1.00, -0.58, 1.28), glass, bevel=0.003)
    add_box("BackGlassC", (1.06, 0.03, 1.98), (0.16, -0.58, 1.28), glass, bevel=0.003)

    # Illuminated city-map / ad vitrine on right end wall (+X)
    add_box("AdBox", (0.18, 1.30, 2.28), (1.58, 0.04, 1.18), dark, bevel=0.014)
    add_box("AdPanel", (0.20, 1.08, 1.72), (1.58, 0.04, 1.24), ad_glow, bevel=0.004)

    # Slatted cedar transit bench inside shelter
    add_box("BenchSeat", (2.18, 0.46, 0.07), (-0.42, -0.24, 0.48), wood, bevel=0.012)
    add_box("BenchBack", (2.18, 0.06, 0.34), (-0.42, -0.46, 0.76), wood, bevel=0.01)
    for sx in (-1.28, -0.42, 0.44):
        add_box(f"BLeg_{sx}", (0.06, 0.40, 0.44), (sx, -0.24, 0.22), dark, bevel=0.006)

    # Coastal Metrobus stop route pole on left corner
    add_cyl("StopPole", 0.032, 2.65, (-1.86, 0.45, 1.325), alum, verts=12)
    add_box("StopSign", (0.36, 0.04, 0.46), (-1.86, 0.45, 2.38), transit_blue, bevel=0.008)

    export_glb("prop_bus_shelter.glb")


# ── 4. SOLAR DIGITAL PARKING PAY STATION / METER ──────────────────────────────
def build_parking_meter():
    clear_scene()
    slate = make_mat("MeterBody", (0.16, 0.20, 0.26), roughness=0.34, metallic=0.72)
    teal = make_mat("MeterAccent", (0.08, 0.56, 0.68), roughness=0.30, coat=0.4)
    solar = make_mat("MeterSolar", (0.06, 0.14, 0.36), roughness=0.14, metallic=0.65, coat=0.8)
    screen = make_mat("MeterGlow", (0.18, 0.92, 1.0), roughness=0.12, emission=(0.14, 0.86, 1.0), emission_strength=2.2)
    chrome = make_mat("MeterChrome", (0.82, 0.85, 0.90), roughness=0.18, metallic=0.92)

    add_box("BaseFlange", (0.40, 0.34, 0.06), (0, 0, 0.03), slate, bevel=0.008)
    add_box("KioskTower", (0.32, 0.26, 1.46), (0, 0, 0.79), slate, bevel=0.018)
    add_box("HeaderBand", (0.33, 0.27, 0.22), (0, 0, 1.40), teal, bevel=0.01)
    add_box("Screen", (0.18, 0.03, 0.14), (0, 0.125, 1.18), screen, bevel=0.004)
    add_box("Keypad", (0.18, 0.03, 0.18), (0, 0.125, 0.96), chrome, bevel=0.004)
    # Angled top solar panel on mast
    add_cyl("SolarPost", 0.028, 0.38, (0, -0.02, 1.68), chrome, verts=12)
    add_box("SolarFrame", (0.38, 0.30, 0.03), (0, -0.02, 1.88), slate, rot=(math.radians(22), 0, 0), bevel=0.006)
    add_box("SolarCells", (0.34, 0.26, 0.035), (0, -0.02, 1.89), solar, rot=(math.radians(22), 0, 0), bevel=0.003)

    export_glb("prop_parking_meter.glb")


# ── 5. TWIN COASTAL TRASH & RECYCLING BINS ────────────────────────────────────
def build_trash_bin():
    clear_scene()
    charcoal = make_mat("BinCharcoal", (0.16, 0.19, 0.23), roughness=0.42, metallic=0.68)
    recycle_blue = make_mat("BinRecycle", (0.08, 0.44, 0.78), roughness=0.34, metallic=0.35, coat=0.4)
    steel = make_mat("BinTrim", (0.74, 0.78, 0.82), roughness=0.25, metallic=0.9)
    pad = make_mat("BinPad", (0.50, 0.52, 0.55), roughness=0.84)

    add_box("ConcretePad", (1.16, 0.62, 0.06), (0, 0, 0.03), pad, bevel=0.008)

    for idx, (sx, body_mat) in enumerate(((-0.28, charcoal), (0.28, recycle_blue))):
        add_box(f"BinBody_{idx}", (0.46, 0.46, 0.78), (sx, 0, 0.45), body_mat, bevel=0.022)
        add_box(f"BinBand_{idx}", (0.48, 0.48, 0.06), (sx, 0, 0.74), steel, bevel=0.006)
        # Hooded rain canopy top with side opening
        add_box(f"BinHood_{idx}", (0.48, 0.48, 0.18), (sx, 0, 0.95), body_mat, bevel=0.028)
        add_box(f"BinSlot_{idx}", (0.28, 0.06, 0.10), (sx, 0.22, 0.88), charcoal, bevel=0.005)

    export_glb("prop_trash_bin.glb")


def main():
    build_terrace_patio()
    build_bike_rack()
    build_bus_shelter()
    build_parking_meter()
    build_trash_bin()
    print("[street-v2] All 5 Miami urban streetscape GLBs generated!")


if __name__ == "__main__":
    main()
