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
import bmesh
from mathutils import Vector

OUT_DIR = os.path.abspath("public/assets/props")
os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_lin(c):
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def make_mat(name, color, roughness=0.45, metallic=0.0, alpha=1.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*srgb_to_lin(color), 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*srgb_to_lin(emission), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_curve_tube(name, pts, radius, mat, res=8):
    curve_data = bpy.data.curves.new(name=f"{name}_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = 3
    curve_data.use_fill_caps = True
    spline = curve_data.splines.new("NURBS")
    spline.points.add(len(pts) - 1)
    for idx, p in enumerate(pts):
        spline.points[idx].co = (p[0], p[1], p[2], 1.0)
    spline.use_endpoint_u = True
    spline.resolution_u = res
    obj = bpy.data.objects.new(name, curve_data)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    mesh_obj = bpy.context.active_object
    mesh_obj.data.materials.append(mat)
    for poly in mesh_obj.data.polygons:
        poly.use_smooth = True
    return mesh_obj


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
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            obj.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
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
    Sleek modern folding airport travel stroller facing +Y in Blender (-> -Z forward in Three.js!).
    Handlebar sits at rear (-Y, Z=0.98m) with curved canopy, quilted seat, 5-point harness & swivel casters.
    """
    reset_scene()
    m_frame = make_mat("StrollerFrame", (0.72, 0.76, 0.82), roughness=0.24, metallic=0.88)
    m_grip = make_mat("StrollerGrip", (0.12, 0.09, 0.08), roughness=0.62, metallic=0.05)
    m_wheel = make_mat("StrollerWheel", (0.07, 0.07, 0.08), roughness=0.86, metallic=0.02)
    m_brake = make_mat("StrollerBrake", (0.78, 0.14, 0.14), roughness=0.40)
    m_fabric = make_mat("StrollerFabric", (0.10, 0.22, 0.42), roughness=0.82, metallic=0.0)
    m_canopy = make_mat("StrollerCanopy", (0.14, 0.30, 0.56), roughness=0.76, metallic=0.0)
    m_pad = make_mat("StrollerQuilt", (0.86, 0.84, 0.78), roughness=0.84, metallic=0.0)
    m_strap = make_mat("HarnessStrap", (0.12, 0.13, 0.15), roughness=0.72)
    m_bag = make_mat("DiaperBag", (0.50, 0.18, 0.22), roughness=0.68, metallic=0.0)
    m_brass = make_mat("HardwareBrass", (0.78, 0.62, 0.24), roughness=0.30, metallic=0.82)

    # 4 spoked wheels with swivel forks / rear suspension shocks
    for sx in (-0.23, 0.23):
        # Front swivel wheels + caster forks (y = +0.34)
        add_cyl(f"TireF_{sx}", 0.072, 0.042, (sx, 0.34, 0.072), m_wheel, rot=(0, math.pi * 0.5, 0), segs=18)
        add_cyl(f"HubF_{sx}", 0.042, 0.046, (sx, 0.34, 0.072), m_frame, rot=(0, math.pi * 0.5, 0), segs=14)
        add_box(f"ForkF_{sx}", (0.056, 0.036, 0.11), (sx, 0.33, 0.12), m_grip, rot=(math.radians(-12), 0, 0), bevel=0.008)
        add_cyl(f"SwivelCol_{sx}", 0.018, 0.06, (sx, 0.32, 0.19), m_frame, segs=10)
        # Rear larger wheels + spring collar (y = -0.30)
        add_cyl(f"TireR_{sx}", 0.095, 0.050, (sx, -0.30, 0.095), m_wheel, rot=(0, math.pi * 0.5, 0), segs=20)
        add_cyl(f"HubR_{sx}", 0.054, 0.054, (sx, -0.30, 0.095), m_frame, rot=(0, math.pi * 0.5, 0), segs=14)
        # Swept X-frame chassis tubes
        add_curve_tube(
            f"ChassisArc_{sx}",
            [(sx, 0.32, 0.20), (sx, 0.18, 0.44), (sx, -0.08, 0.52), (sx, -0.30, 0.16)],
            0.015,
            m_frame,
        )
        add_curve_tube(
            f"SeatRail_{sx}",
            [(sx, 0.30, 0.46), (sx, 0.02, 0.48), (sx, -0.22, 0.56)],
            0.013,
            m_frame,
        )

    # Rear axle + link-brake red pedal + continuous curved tubular push handlebar
    add_cyl("RearAxle", 0.012, 0.48, (0, -0.30, 0.105), m_frame, rot=(0, math.pi * 0.5, 0), segs=10)
    add_box("BrakePedal", (0.10, 0.05, 0.025), (0.12, -0.32, 0.105), m_brake, bevel=0.005)
    add_curve_tube(
        "PushHandleBar",
        [(-0.22, -0.14, 0.52), (-0.23, -0.36, 0.78), (-0.23, -0.46, 0.96), (0.0, -0.47, 0.98), (0.23, -0.46, 0.96), (0.23, -0.36, 0.78), (0.22, -0.14, 0.52)],
        0.016,
        m_frame,
    )
    add_curve_tube(
        "HandleGripWrap",
        [(-0.21, -0.46, 0.965), (0.0, -0.472, 0.982), (0.21, -0.46, 0.965)],
        0.022,
        m_grip,
    )
    # Pivoting stitch-leather child bumper bar in front of seat
    add_curve_tube(
        "BumperBar",
        [(-0.22, 0.14, 0.55), (-0.20, 0.28, 0.58), (0.0, 0.31, 0.59), (0.20, 0.28, 0.58), (0.22, 0.14, 0.55)],
        0.017,
        m_grip,
    )

    # Under-seat storage basket + structured weekender diaper bag with twin handles & brass clasp
    add_box("BasketBase", (0.38, 0.44, 0.03), (0, 0.01, 0.18), m_fabric, bevel=0.008)
    for side in (-1, 1):
        add_box(f"BasketWallX_{side}", (0.022, 0.44, 0.12), (side * 0.19, 0.01, 0.24), m_fabric, bevel=0.005)
    add_box("BasketWallF", (0.38, 0.022, 0.11), (0, 0.22, 0.23), m_fabric, bevel=0.005)
    add_box("BasketWallR", (0.38, 0.022, 0.11), (0, -0.20, 0.23), m_fabric, bevel=0.005)
    add_box("DiaperBagBody", (0.28, 0.24, 0.17), (0.01, -0.01, 0.28), m_bag, rot=(0, 0, 0.10), bevel=0.026)
    add_box("DiaperBagPocket", (0.22, 0.04, 0.11), (0.0, 0.115, 0.265), m_bag, rot=(0, 0, 0.10), bevel=0.012)
    add_box("DiaperBagTrim", (0.04, 0.015, 0.03), (0.0, 0.138, 0.295), m_brass, rot=(0, 0, 0.10), bevel=0.003)

    # Contoured quilted travel seat + bolster wings + legrest + 5-point harness straps
    add_box("SeatBase", (0.40, 0.36, 0.07), (0, 0.08, 0.45), m_fabric, bevel=0.022)
    add_box("SeatQuilt", (0.34, 0.32, 0.03), (0, 0.08, 0.495), m_pad, bevel=0.012)
    add_box("SeatBack", (0.40, 0.08, 0.46), (0, -0.14, 0.68), m_fabric, rot=(math.radians(-22), 0, 0), bevel=0.022)
    add_box("BackQuilt", (0.32, 0.04, 0.40), (0, -0.11, 0.69), m_pad, rot=(math.radians(-22), 0, 0), bevel=0.014)
    for side in (-1, 1):
        add_box(f"SideBolster_{side}", (0.04, 0.18, 0.38), (side * 0.19, -0.07, 0.68), m_fabric, rot=(math.radians(-20), 0, 0), bevel=0.014)
        add_box(f"HarnessStrap_{side}", (0.032, 0.02, 0.30), (side * 0.075, -0.06, 0.69), m_strap, rot=(math.radians(-22), 0, side * -0.12), bevel=0.004)
    add_box("HarnessBuckle", (0.055, 0.028, 0.055), (0, 0.04, 0.54), m_brass, bevel=0.008)
    add_box("FootRest", (0.36, 0.17, 0.05), (0, 0.30, 0.36), m_grip, rot=(math.radians(38), 0, 0), bevel=0.012)

    # Smooth arched 3-rib lofted sun canopy hood matching aluminum ribs cleanly (zero flat boards!)
    rib_specs = [(-0.20, 0.89, -22), (-0.06, 1.00, 4), (0.09, 0.98, 28)]
    loft_rings = []
    for ri, (ry, rz, tilt) in enumerate(rib_specs):
        arc_r = 0.225
        pts = []
        tr = math.radians(tilt)
        for si in range(9):
            ang = math.radians(170 - si * 20)
            ax = math.cos(ang) * arc_r
            az_loc = math.sin(ang) * 0.14
            py = ry - az_loc * math.sin(tr)
            pz = rz + az_loc * math.cos(tr)
            pts.append((ax, py, pz))
        add_curve_tube(f"CanopyRib_{ri}", pts, 0.009, m_frame, res=6)
        loft_rings.append(pts)

    # Solidify arched canopy loft between the 3 ribs with slight thickness
    bm_c = bmesh.new()
    outer_r = []
    inner_r = []
    for ring in loft_rings:
        outer_r.append([bm_c.verts.new((x, y, z + 0.008)) for x, y, z in ring])
        inner_r.append([bm_c.verts.new((x * 0.97, y, z - 0.008)) for x, y, z in ring])
    for r in range(len(loft_rings) - 1):
        for i in range(len(loft_rings[0]) - 1):
            bm_c.faces.new((outer_r[r][i], outer_r[r][i + 1], outer_r[r + 1][i + 1], outer_r[r + 1][i]))
            bm_c.faces.new((inner_r[r][i], inner_r[r + 1][i], inner_r[r + 1][i + 1], inner_r[r][i + 1]))
    # Stitch front & rear arch edges closed
    for i in range(len(loft_rings[0]) - 1):
        bm_c.faces.new((inner_r[0][i], inner_r[0][i + 1], outer_r[0][i + 1], outer_r[0][i]))
        bm_c.faces.new((outer_r[-1][i], outer_r[-1][i + 1], inner_r[-1][i + 1], inner_r[-1][i]))
    for r in range(len(loft_rings) - 1):
        bm_c.faces.new((outer_r[r][0], outer_r[r + 1][0], inner_r[r + 1][0], inner_r[r][0]))
        bm_c.faces.new((inner_r[r][-1], inner_r[r + 1][-1], outer_r[r + 1][-1], outer_r[r][-1]))
    bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
    cmesh = bpy.data.meshes.new("CanopyShellMesh")
    bm_c.to_mesh(cmesh)
    bm_c.free()
    cobj = bpy.data.objects.new("CanopyHoodShell", cmesh)
    bpy.context.collection.objects.link(cobj)
    cobj.data.materials.append(m_canopy)
    for poly in cobj.data.polygons:
        poly.use_smooth = True

    ground_and_export("airport_baby_stroller.glb")


def build_luggage_pile():
    """Realistic family pile of ribbed hard-shell spinners, canvas duffel barrel, backpack, tote & U-pillow."""
    reset_scene()
    m_navy = make_mat("SuitcaseNavy", (0.09, 0.18, 0.34), roughness=0.30, metallic=0.18)
    m_burg = make_mat("SuitcaseBurgundy", (0.46, 0.10, 0.15), roughness=0.32, metallic=0.16)
    m_teal = make_mat("SuitcaseTeal", (0.10, 0.42, 0.45), roughness=0.28, metallic=0.20)
    m_duffel = make_mat("DuffelOlive", (0.24, 0.30, 0.19), roughness=0.80, metallic=0.0)
    m_leather = make_mat("DuffelLeather", (0.34, 0.18, 0.10), roughness=0.52, metallic=0.05)
    m_pack = make_mat("KidsBackpack", (0.86, 0.46, 0.10), roughness=0.72, metallic=0.0)
    m_tote = make_mat("DutyFreeTote", (0.93, 0.91, 0.85), roughness=0.58, metallic=0.0)
    m_tote_band = make_mat("ToteLogoBand", (0.10, 0.20, 0.38), roughness=0.45)
    m_trim = make_mat("LuggageTrim", (0.10, 0.11, 0.13), roughness=0.45, metallic=0.45)
    m_alu = make_mat("HandleAlum", (0.76, 0.79, 0.84), roughness=0.22, metallic=0.88)
    m_pillow = make_mat("NeckPillow", (0.20, 0.54, 0.82), roughness=0.82, metallic=0.0)

    # 1. Base large checked navy trunk (flat on floor, ribbed shell + corner bumpers + zip seam)
    yaw1 = 0.12
    c1, s1 = math.cos(yaw1), math.sin(yaw1)
    add_box("BaseCase1", (0.74, 0.48, 0.28), (-0.18, 0.04, 0.15), m_navy, rot=(0, 0, yaw1), bevel=0.032)
    add_box("BaseZip1", (0.752, 0.492, 0.03), (-0.18, 0.04, 0.15), m_trim, rot=(0, 0, yaw1), bevel=0.006)
    for ry in (-0.15, -0.05, 0.05, 0.15):
        wx = -0.18 - ry * s1
        wy = 0.04 + ry * c1
        add_box(f"BaseRib_{ry}", (0.64, 0.025, 0.302), (wx, wy, 0.15), m_navy, rot=(0, 0, yaw1), bevel=0.008)
    add_box("BaseGrabSide", (0.04, 0.16, 0.04), (-0.18 + 0.38 * c1, 0.04 + 0.38 * s1, 0.16), m_leather, rot=(0, 0, yaw1), bevel=0.01)

    # 2. Upright burgundy spinner beside it (spinner casters, vertical shell channels, telescoping handle)
    yaw2 = -0.24
    c2, s2 = math.cos(yaw2), math.sin(yaw2)
    add_box("UprightCase2", (0.44, 0.27, 0.64), (0.34, -0.06, 0.38), m_burg, rot=(0, 0, yaw2), bevel=0.028)
    add_box("UprightZip2", (0.452, 0.03, 0.652), (0.34, -0.06, 0.38), m_trim, rot=(0, 0, yaw2), bevel=0.006)
    for rx in (-0.13, -0.04, 0.04, 0.13):
        wx = 0.34 + rx * c2
        wy = -0.06 + rx * s2
        add_box(f"UpRib_{rx}", (0.022, 0.284, 0.56), (wx, wy, 0.38), m_burg, rot=(0, 0, yaw2), bevel=0.007)
    for dx in (-0.17, 0.17):
        for dy in (-0.09, 0.09):
            wx = 0.34 + dx * c2 - dy * s2
            wy = -0.06 + dx * s2 + dy * c2
            add_cyl(f"SpinnerWheel_{dx}_{dy}", 0.026, 0.032, (wx, wy, 0.028), m_trim, rot=(0, math.pi * 0.5, yaw2), segs=10)
    add_cyl("HandleL", 0.010, 0.32, (0.34 - 0.065 * c2, -0.06 - 0.065 * s2, 0.85), m_alu, segs=10)
    add_cyl("HandleR", 0.010, 0.32, (0.34 + 0.065 * c2, -0.06 + 0.065 * s2, 0.85), m_alu, segs=10)
    add_box("HandleGrip", (0.17, 0.032, 0.032), (0.34, -0.06, 1.01), m_trim, rot=(0, 0, yaw2), bevel=0.010)

    # 3. Mid-size teal carry-on stacked on navy base
    yaw3 = -0.18
    add_box("MidCase3", (0.54, 0.35, 0.22), (-0.16, 0.02, 0.41), m_teal, rot=(0, 0, yaw3), bevel=0.026)
    add_box("MidZip3", (0.552, 0.362, 0.025), (-0.16, 0.02, 0.41), m_trim, rot=(0, 0, yaw3), bevel=0.005)

    # 4. Cylindrical canvas weekender duffel with tan leather straps & handles (NO oval egg!)
    duf_loc = (-0.17, 0.02, 0.65)
    duf = add_cyl("DuffelBarrel", 0.135, 0.44, duf_loc, m_duffel, rot=(0, math.pi * 0.5, 0.14), segs=20)
    duf.scale = (1.0, 1.15, 0.88)
    bpy.ops.object.transform_apply(scale=True)
    for sx in (-0.12, 0.12):
        add_cyl(
            f"DuffelStrap_{sx}",
            0.138,
            0.032,
            (-0.17 + sx * math.cos(0.14), 0.02 + sx * math.sin(0.14), 0.65),
            m_leather,
            rot=(0, math.pi * 0.5, 0.14),
            segs=18,
        )
    add_curve_tube(
        "DuffelHandleF",
        [(-0.29, 0.06, 0.72), (-0.17, 0.09, 0.86), (-0.05, 0.12, 0.72)],
        0.011,
        m_leather,
    )
    add_box("DuffelSidePocket", (0.24, 0.03, 0.13), (-0.17, 0.155, 0.64), m_duffel, rot=(0, 0, 0.14), bevel=0.012)

    # 5. Rounded bright kids backpack leaning against front-left with zip pouch & shoulder straps
    add_box("KidsBackpackBody", (0.28, 0.16, 0.34), (-0.48, 0.25, 0.18), m_pack, rot=(math.radians(-14), 0, 0.35), bevel=0.042)
    add_box("BackpackPocket", (0.21, 0.05, 0.16), (-0.43, 0.32, 0.13), m_pack, rot=(math.radians(-14), 0, 0.35), bevel=0.020)
    add_box("BackpackTrim", (0.22, 0.015, 0.022), (-0.42, 0.345, 0.20), m_trim, rot=(math.radians(-14), 0, 0.35), bevel=0.004)

    # 6. Structured luxury duty-free shopping bag with twisted cord handles
    add_box("DutyFreeTote", (0.27, 0.13, 0.33), (0.16, 0.27, 0.165), m_tote, rot=(0, 0, 0.18), bevel=0.008)
    add_box("ToteNavyBand", (0.274, 0.134, 0.08), (0.16, 0.27, 0.22), m_tote_band, rot=(0, 0, 0.18), bevel=0.004)
    for dy in (-0.052, 0.052):
        wx = 0.16 - dy * math.sin(0.18)
        wy = 0.27 + dy * math.cos(0.18)
        add_curve_tube(
            f"ToteCord_{dy}",
            [(wx - 0.06, wy, 0.325), (wx, wy, 0.425), (wx + 0.06, wy, 0.325)],
            0.006,
            m_tote_band,
        )

    # 7. Open 260-degree U-shaped ergonomic travel neck pillow resting on upright case
    u_pts = []
    for si in range(11):
        ang = math.radians(-125 + si * 25.0)
        ux = 0.34 + math.cos(ang) * 0.105
        uy = -0.06 + math.sin(ang) * 0.105
        u_pts.append((ux, uy, 0.745))
    add_curve_tube("NeckPillowU", u_pts, 0.044, m_pillow, res=8)
    add_box("PillowSnapTab", (0.04, 0.08, 0.018), (0.26, -0.06, 0.745), m_trim, rot=(0, 0, yaw2), bevel=0.004)

    ground_and_export("airport_luggage_pile.glb")


def build_passport_booth():
    """
    Glass-enclosed CBP / Passport Control & Border Inspection Officer Booth.
    Includes standoff glass clamps, pass-through tray, exterior crest, officer chair & consoles.
    """
    reset_scene()
    m_navy = make_mat("BoothNavy", (0.07, 0.14, 0.26), roughness=0.38, metallic=0.22)
    m_steel = make_mat("BoothSteel", (0.72, 0.76, 0.81), roughness=0.24, metallic=0.86)
    m_top = make_mat("CounterTop", (0.16, 0.18, 0.22), roughness=0.32, metallic=0.22)
    m_glass = make_mat("BoothGlass", (0.72, 0.88, 0.96), roughness=0.08, metallic=0.06, alpha=0.30)
    m_gold = make_mat("BoothGold", (0.90, 0.72, 0.22), roughness=0.26, metallic=0.72, emission=(0.90, 0.72, 0.22), emission_strength=0.35)
    m_screen = make_mat("BoothScreen", (0.14, 0.78, 0.96), roughness=0.18, metallic=0.10, emission=(0.14, 0.80, 1.0), emission_strength=1.1)
    m_dark = make_mat("ScannerDark", (0.09, 0.10, 0.12), roughness=0.44, metallic=0.38)
    m_chair = make_mat("ChairMesh", (0.14, 0.16, 0.20), roughness=0.72)

    # Raised stepped base, armored lower booth housing & overhanging stone counter slab
    add_box("BoothTrim", (1.76, 1.28, 0.10), (0, 0, 0.05), m_steel, bevel=0.012)
    add_box("BoothBase", (1.70, 1.22, 0.94), (0, 0, 0.57), m_navy, bevel=0.022)
    add_box("BoothFrontReveal", (1.52, 0.03, 0.72), (0, 0.615, 0.57), m_steel, bevel=0.008)
    add_box("CounterSlab", (1.84, 1.38, 0.065), (0, 0.04, 1.07), m_top, bevel=0.015)
    # Recessed brushed-steel document pass-through dish under center window
    add_box("PassThroughTray", (0.52, 0.24, 0.016), (0, 0.58, 1.106), m_steel, bevel=0.004)

    # Brushed steel corner framing mullions + side & front glazing with spider standoff clamps
    for sx in (-0.82, 0.82):
        add_box(f"PostF_{sx}", (0.065, 0.065, 1.46), (sx, 0.62, 1.82), m_steel, bevel=0.010)
        add_box(f"PostR_{sx}", (0.065, 0.065, 1.46), (sx, -0.58, 1.82), m_steel, bevel=0.010)
        add_box(f"GlassSide_{sx}", (0.024, 1.12, 1.20), (sx, 0.02, 1.72), m_glass, bevel=0.0)
        for cy in (-0.40, 0.44):
            for cz in (1.30, 2.15):
                add_cyl(f"ClampSide_{sx}_{cy}_{cz}", 0.024, 0.042, (sx, cy, cz), m_steel, rot=(0, math.pi * 0.5, 0), segs=10)

    # Front glazing flanking pass-through opening (x = -0.25..+0.25 open up to z = 1.66)
    add_box("GlassFrontL", (0.54, 0.024, 1.20), (-0.52, 0.62, 1.72), m_glass, bevel=0.0)
    add_box("GlassFrontR", (0.54, 0.024, 1.20), (0.52, 0.62, 1.72), m_glass, bevel=0.0)
    add_box("GlassFrontTop", (0.56, 0.024, 0.58), (0.0, 0.62, 2.02), m_glass, bevel=0.0)
    add_box("WindowMullionL", (0.036, 0.042, 1.28), (-0.25, 0.62, 1.74), m_steel, bevel=0.006)
    add_box("WindowMullionR", (0.036, 0.042, 1.28), (0.25, 0.62, 1.74), m_steel, bevel=0.006)
    add_box("SpeakGrill", (0.24, 0.022, 0.06), (0.0, 0.62, 1.72), m_steel, bevel=0.005)

    # Overhead illuminated PASSPORT CONTROL canopy + CBP circular emblem crest
    add_box("HeaderBox", (1.86, 1.32, 0.34), (0, 0.02, 2.58), m_navy, bevel=0.022)
    add_box("HeaderGoldBar", (1.82, 0.04, 0.045), (0, 0.68, 2.45), m_gold, bevel=0.005)
    add_box("HeaderScreenF", (1.58, 0.025, 0.16), (0, 0.68, 2.61), m_screen, bevel=0.004)
    add_cyl("HeaderSeal", 0.11, 0.04, (0, 0.635, 0.80), m_gold, rot=(math.pi * 0.5, 0, 0), segs=18)

    # Interior inspection deck equipment (passport scanner, dual tilted displays, biometric cam & chair)
    add_box("PassportScanner", (0.26, 0.24, 0.11), (-0.20, 0.40, 1.15), m_dark, rot=(math.radians(-10), 0, 0), bevel=0.012)
    add_box("ScannerSlot", (0.18, 0.02, 0.04), (-0.20, 0.51, 1.15), m_screen, bevel=0.004)
    add_box("MonitorFrameL", (0.44, 0.045, 0.29), (0.36, 0.14, 1.36), m_dark, rot=(0, 0, -0.28), bevel=0.008)
    add_box("MonitorGlowL", (0.40, 0.016, 0.24), (0.35, 0.11, 1.36), m_screen, rot=(0, 0, -0.28), bevel=0.0)
    add_cyl("BioCamPost", 0.020, 0.50, (0.64, 0.48, 1.35), m_steel, segs=10)
    add_box("BioCamHead", (0.10, 0.12, 0.12), (0.64, 0.52, 1.62), m_dark, bevel=0.014)
    add_cyl("CamLens", 0.032, 0.03, (0.64, 0.585, 1.62), m_steel, rot=(math.pi * 0.5, 0, 0), segs=12)

    # Interior officer swivel task chair behind the desk
    add_cyl("ChairColumn", 0.03, 0.44, (0.0, -0.32, 0.28), m_steel, segs=10)
    for ci in range(5):
        ang = ci * (2 * math.pi / 5)
        add_box(f"ChairLeg_{ci}", (0.26, 0.04, 0.03), (math.cos(ang) * 0.13, -0.32 + math.sin(ang) * 0.13, 0.06), m_steel, rot=(0, 0, ang), bevel=0.006)
    add_box("ChairSeat", (0.44, 0.42, 0.07), (0.0, -0.30, 0.52), m_chair, bevel=0.020)
    add_box("ChairBack", (0.40, 0.06, 0.42), (0.0, -0.50, 0.78), m_chair, rot=(math.radians(8), 0, 0), bevel=0.018)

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
