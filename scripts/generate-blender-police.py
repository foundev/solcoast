"""
Generates 4 modern, high-detail Sol Coast Metro Police (SCPD) GLB models in Blender:
  1. public/assets/models/police_suv.glb         — Two-tone black & white Metro Police Interceptor SUV
                                                   with welded tubular PIT push-bumper, twin A-pillar spotlights,
                                                   flush aerodynamic low-profile LED lightbar, grille wig-wags & antennas.
  2. public/assets/models/police_interceptor.glb — Two-tone black & white Metro Police Pursuit Sportback Sedan
                                                   with flush aerodynamic LED lightbar, lip spoiler, A-pillar spotlight & grille LEDs.
  3. public/assets/models/police_helicopter.glb  — Sculpted Airbus H125 / Bell 407 SCPD Air-1 Police Helicopter
                                                   with panoramic tinted cockpit, FLIR thermal gimbal, searchlight pod,
                                                   landing skids, swept tail fin, and separate MainRotor & TailRotor nodes.
  4. public/assets/models/staff_police_m.glb     — Rigged, mocap-compatible Sol Coast Metro Police Officer
                                                   with tailored navy duty uniform, gold chest shield, shoulder epaulettes,
                                                   tactical leather duty belt & pouches, aviator shades, and peaked 8-point cap.

Run:
  blender --background --python scripts/generate-blender-police.py
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models"))
RAW_MODELS_DIR = os.environ.get("SOLCOAST_RAW_MODELS_DIR", MODELS_DIR)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(
    name,
    color,
    roughness=0.5,
    metallic=0.0,
    coat=0.0,
    coat_roughness=0.06,
    emission=None,
    emission_strength=0.0,
    alpha=1.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat > 0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission is not None and emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.999:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    return mat


def set_smooth(obj):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.object.shade_smooth()


def add_bevel(obj, width=0.012, segments=2):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def add_subsurf(obj, levels=2):
    mod = obj.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def world_bounds_of_scene():
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        mw = obj.matrix_world
        for corner in obj.bound_box:
            p = mw @ Vector(corner)
            mn.x = min(mn.x, p.x)
            mn.y = min(mn.y, p.y)
            mn.z = min(mn.z, p.z)
            mx.x = max(mx.x, p.x)
            mx.y = max(mx.y, p.y)
            mx.z = max(mx.z, p.z)
    return mn, mx


def export_glb(filename, with_skins=False):
    out_path = os.path.join(MODELS_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="JPEG",
        export_image_quality=84,
        export_materials="EXPORT",
        export_skins=with_skins,
    )
    sz = os.path.getsize(out_path) / 1024.0
    print(f"[blender-police] exported {filename} ({sz:.1f} KB)")


def apply_two_tone_police_livery(black_mat, white_mat, gold_mat, door_y_min, door_y_max, roof_z_min, belt_z_min, belt_z_max):
    """
    Applies authentic black-and-white Metro Police two-tone paint directly onto the sculpted car body shell
    faces (ZERO floating side boxes!).
    In Blender space for imported glTF cars:
      +X = right, +Y = front (glTF -Z), +Z = up (glTF +Y).
    """
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        mats = obj.data.materials
        paint_slot = None
        for idx, m in enumerate(mats):
            if m and ("paint" in m.name.lower() or "body" in m.name.lower()):
                paint_slot = idx
                break
        if paint_slot is None:
            continue

        # Replace primary paint slot with gloss clearcoat Obsidian Black, append Pearl White & Gold stripe
        obj.data.materials[paint_slot] = black_mat
        white_idx = len(obj.data.materials)
        obj.data.materials.append(white_mat)
        gold_idx = len(obj.data.materials)
        obj.data.materials.append(gold_mat)

        mw = obj.matrix_world
        me = obj.data
        for poly in me.polygons:
            if poly.material_index != paint_slot:
                continue
            center = mw @ poly.center
            # Center doors (left & right flanks between front & rear wheel arches) + roof panel -> crisp white!
            in_door_band = (door_y_min <= center.y <= door_y_max) and (abs(center.x) >= 0.58)
            in_roof = (center.z >= roof_z_min) and (door_y_min - 0.55 <= center.y <= door_y_max + 0.15)
            in_gold_stripe = (
                in_door_band
                and (belt_z_min <= center.z <= belt_z_max)
            )
            if in_gold_stripe:
                poly.material_index = gold_idx
            elif in_door_band or in_roof:
                poly.material_index = white_idx


def upgrade_car_materials(glass_mat, head_mat, tail_mat, chrome_mat):
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        for idx, m in enumerate(obj.data.materials):
            if not m:
                continue
            nm = m.name.lower()
            if "glass" in nm:
                obj.data.materials[idx] = glass_mat
            elif "clearlens" in nm or "clear lamp" in nm:
                obj.data.materials[idx] = head_mat
            elif "redlens" in nm or "tail lamp" in nm:
                obj.data.materials[idx] = tail_mat
            elif "chrome" in nm:
                obj.data.materials[idx] = chrome_mat


def build_aerodynamic_lightbar(roof_z, roof_y, bar_width, housing_mat, lens_mat, red_mat, blue_mat, white_mat):
    """
    Sculpts a sleek modern low-profile Valor/Whelen-style aerodynamic police LED roof lightbar
    with rubber mounting feet extending slightly into the roof curve so there is ZERO floating gap.
    """
    bar_root = bpy.data.objects.new("PoliceLightbar", None)
    bpy.context.collection.objects.link(bar_root)
    bar_root.location = (0.0, roof_y, roof_z)

    # 1. Left & right angled mounting feet gripping the roof rails
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * (bar_width * 0.41), roof_y, roof_z - 0.015))
        foot = bpy.context.active_object
        foot.name = f"LightbarFoot_{side}"
        foot.scale = (0.075, 0.15, 0.085)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(foot, 0.008, 2)
        foot.data.materials.append(housing_mat)
        foot.parent = bar_root
        foot.matrix_parent_inverse = bar_root.matrix_world.inverted()

    # 2. Chamfered aerodynamic aluminum spine base
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, roof_y, roof_z + 0.03))
    spine = bpy.context.active_object
    spine.name = "LightbarChassis"
    spine.scale = (bar_width, 0.24, 0.032)
    bpy.ops.object.transform_apply(scale=True)
    add_bevel(spine, 0.01, 2)
    set_smooth(spine)
    spine.data.materials.append(housing_mat)
    spine.parent = bar_root
    spine.matrix_parent_inverse = bar_root.matrix_world.inverted()

    # 3. Center takedown housing cap
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, roof_y, roof_z + 0.056))
    cap = bpy.context.active_object
    cap.name = "LightbarCenterCap"
    cap.scale = (0.16, 0.25, 0.064)
    bpy.ops.object.transform_apply(scale=True)
    add_bevel(cap, 0.012, 2)
    set_smooth(cap)
    cap.data.materials.append(housing_mat)
    cap.parent = bar_root
    cap.matrix_parent_inverse = bar_root.matrix_world.inverted()

    # Front white takedown LED strip
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, roof_y + 0.124, roof_z + 0.056))
    td = bpy.context.active_object
    td.name = "LightbarTakedown"
    td.scale = (0.12, 0.016, 0.036)
    bpy.ops.object.transform_apply(scale=True)
    td.data.materials.append(white_mat)
    td.parent = bar_root
    td.matrix_parent_inverse = bar_root.matrix_world.inverted()

    # 4. Left Red & Right Blue emissive LED diode bars + sleek beveled polycarbonate domes
    wing_w = bar_width * 0.40
    wing_x = bar_width * 0.285
    for side, name, mat in ((-1, "LightbarRed", red_mat), (1, "LightbarBlue", blue_mat)):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * wing_x, roof_y, roof_z + 0.058))
        core = bpy.context.active_object
        core.name = name
        core.scale = (wing_w * 0.88, 0.16, 0.044)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(core, 0.008, 2)
        set_smooth(core)
        core.data.materials.append(mat)
        core.parent = bar_root
        core.matrix_parent_inverse = bar_root.matrix_world.inverted()

        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * wing_x, roof_y, roof_z + 0.058))
        dome = bpy.context.active_object
        dome.name = f"{name}_Lens"
        dome.scale = (wing_w, 0.23, 0.062)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(dome, 0.016, 3)
        set_smooth(dome)
        dome.data.materials.append(lens_mat)
        dome.parent = bar_root
        dome.matrix_parent_inverse = bar_root.matrix_world.inverted()

    return bar_root


def add_grille_strobes(front_y, grille_z, red_mat, blue_mat, housing_mat):
    for side, name, mat in ((-1, "GrilleRed", red_mat), (1, "GrilleBlue", blue_mat)):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.24, front_y + 0.015, grille_z))
        pod = bpy.context.active_object
        pod.name = name
        pod.scale = (0.13, 0.025, 0.032)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(pod, 0.004, 2)
        pod.data.materials.append(mat)


def add_pillar_spotlight(side, x, y, z, housing_mat, chrome_mat, white_mat):
    # Angled chrome/black pillar arm + spherical Unity-style police spotlight housing
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.012, depth=0.14, location=(x, y, z), rotation=(0, side * 0.7, 0))
    arm = bpy.context.active_object
    arm.name = f"SpotlightArm_{side}"
    set_smooth(arm)
    arm.data.materials.append(chrome_mat)

    hx = x + side * 0.055
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.068, location=(hx, y + 0.02, z + 0.03))
    lamp = bpy.context.active_object
    lamp.name = f"SpotlightHousing_{side}"
    lamp.scale = (1.0, 0.78, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(lamp)
    lamp.data.materials.append(housing_mat)

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.058, depth=0.018, location=(hx, y + 0.062, z + 0.03), rotation=(math.pi * 0.5, 0, 0))
    lens = bpy.context.active_object
    lens.name = f"SpotlightLens_{side}"
    set_smooth(lens)
    lens.data.materials.append(white_mat)


def add_whip_antenna(x, y, z, length, mat, name="PoliceAntenna"):
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.024, depth=0.028, location=(x, y, z))
    base = bpy.context.active_object
    base.name = f"{name}_Base"
    set_smooth(base)
    base.data.materials.append(mat)

    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.007, radius2=0.0025, depth=length, location=(x, y - 0.03, z + length * 0.5), rotation=(-0.09, 0, 0))
    whip = bpy.context.active_object
    whip.name = name
    set_smooth(whip)
    whip.data.materials.append(mat)


def add_suv_pit_pushbar(front_y, steel_mat, rubber_mat):
    """Sculpted heavy-duty Ford Interceptor PIT push-bumper mounted flush in front of the SUV bumper."""
    y0 = front_y + 0.035
    # Twin vertical heavy steel uprights with rubber push pads
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.36, y0, 0.62))
        up = bpy.context.active_object
        up.name = f"PushBarUpright_{side}"
        up.scale = (0.065, 0.16, 0.46)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(up, 0.01, 2)
        set_smooth(up)
        up.data.materials.append(steel_mat)

        # Vertical rubber impact pad on front edge
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.36, y0 + 0.082, 0.62))
        pad = bpy.context.active_object
        pad.name = f"PushBarPad_{side}"
        pad.scale = (0.048, 0.032, 0.41)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(pad, 0.008, 2)
        pad.data.materials.append(rubber_mat)

        # Upper mounting bracket reaching back into bumper cleanly
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.36, y0 - 0.10, 0.54))
        brk = bpy.context.active_object
        brk.name = f"PushBarBracket_{side}"
        brk.scale = (0.045, 0.18, 0.08)
        bpy.ops.object.transform_apply(scale=True)
        brk.data.materials.append(steel_mat)

    # Dual horizontal tubular crossbars
    for idx, bz in enumerate((0.77, 0.54)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.028, depth=0.98, location=(0.0, y0 + 0.02, bz), rotation=(0, math.pi * 0.5, 0))
        bar = bpy.context.active_object
        bar.name = f"PushBarTube_{idx}"
        set_smooth(bar)
        bar.data.materials.append(steel_mat)

    # Wraparound corner fender guard wings
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=14,
            radius=0.024,
            depth=0.40,
            location=(side * 0.62, y0 - 0.06, 0.72),
            rotation=(0, math.pi * 0.5, -side * 0.42),
        )
        wing = bpy.context.active_object
        wing.name = f"PushBarWing_{side}"
        set_smooth(wing)
        wing.data.materials.append(steel_mat)


# ─── 1. SOL COAST METRO POLICE INTERCEPTOR SUV (police_suv.glb) ───────────────
def build_police_suv():
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(RAW_MODELS_DIR, "car_suv.glb"))
    mn, mx = world_bounds_of_scene()
    print(f"[blender-police] imported car_suv bounds: min={mn} max={mx}")

    black_paint = make_mat("PolicePaintBlack", (0.03, 0.045, 0.075), roughness=0.14, metallic=0.72, coat=1.0, coat_roughness=0.04)
    white_paint = make_mat("PolicePaintWhite", (0.93, 0.95, 0.98), roughness=0.16, metallic=0.12, coat=1.0, coat_roughness=0.05)
    gold_stripe = make_mat("PoliceGoldTrim", (0.95, 0.76, 0.24), roughness=0.22, metallic=0.92, coat=0.6)
    glass_mat = make_mat("PoliceTintGlass", (0.02, 0.035, 0.06), roughness=0.05, metallic=0.25, coat=1.0, coat_roughness=0.03)
    head_mat = make_mat("PoliceHeadlight", (1.0, 0.98, 0.92), roughness=0.08, emission=(1.0, 0.95, 0.82), emission_strength=2.2)
    tail_mat = make_mat("PoliceTaillight", (0.92, 0.06, 0.12), roughness=0.1, emission=(1.0, 0.08, 0.14), emission_strength=1.8)
    chrome_mat = make_mat("PoliceChrome", (0.88, 0.91, 0.96), roughness=0.12, metallic=0.96)
    steel_mat = make_mat("PolicePushSteel", (0.07, 0.085, 0.11), roughness=0.32, metallic=0.86)
    rubber_mat = make_mat("PoliceRubber", (0.04, 0.045, 0.055), roughness=0.88, metallic=0.0)
    lens_mat = make_mat("PoliceLightbarLens", (0.85, 0.90, 0.97), roughness=0.08, metallic=0.05, coat=1.0, alpha=0.42)
    red_led = make_mat("PoliceLightRed", (0.95, 0.08, 0.16), roughness=0.15, emission=(1.0, 0.1, 0.2), emission_strength=3.5)
    blue_led = make_mat("PoliceLightBlue", (0.08, 0.72, 1.0), roughness=0.15, emission=(0.1, 0.78, 1.0), emission_strength=3.5)
    white_led = make_mat("PoliceLightWhite", (0.98, 0.98, 1.0), roughness=0.1, emission=(1.0, 0.98, 0.92), emission_strength=2.4)

    # Apply true mesh-level two-tone Black & White livery (front/rear black, middle doors & roof pearl white!)
    apply_two_tone_police_livery(
        black_paint, white_paint, gold_stripe,
        door_y_min=-0.95, door_y_max=0.95,
        roof_z_min=1.64,
        belt_z_min=0.94, belt_z_max=1.01,
    )
    upgrade_car_materials(glass_mat, head_mat, tail_mat, chrome_mat)

    # Flush roof lightbar at exact SUV roof height (~1.725m)
    build_aerodynamic_lightbar(1.725, -0.06, 1.12, steel_mat, lens_mat, red_led, blue_led, white_led)
    # Welded tubular PIT push-bumper mounted cleanly ahead of SUV front bumper (mx.y ~ 2.375)
    add_suv_pit_pushbar(mx.y, steel_mat, rubber_mat)
    # Front grille red/blue wig-wag strobes
    add_grille_strobes(mx.y, 0.76, red_led, blue_led, steel_mat)
    # Twin A-pillar police searchlights
    add_pillar_spotlight(-1, -0.86, 0.88, 1.24, steel_mat, chrome_mat, white_led)
    add_pillar_spotlight(1, 0.86, 0.88, 1.24, steel_mat, chrome_mat, white_led)
    # Roof comms antenna
    add_whip_antenna(0.0, -1.22, 1.72, 0.44, steel_mat, "SuvRoofAntenna")

    export_glb("police_suv.glb")


# ─── 2. SOL COAST METRO POLICE PURSUIT INTERCEPTOR SEDAN (police_interceptor.glb)
def build_police_interceptor():
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(RAW_MODELS_DIR, "car_ev.glb"))
    mn, mx = world_bounds_of_scene()
    print(f"[blender-police] imported car_ev bounds: min={mn} max={mx}")

    black_paint = make_mat("PolicePaintBlack", (0.025, 0.04, 0.07), roughness=0.13, metallic=0.76, coat=1.0, coat_roughness=0.04)
    white_paint = make_mat("PolicePaintWhite", (0.94, 0.96, 0.99), roughness=0.15, metallic=0.14, coat=1.0, coat_roughness=0.05)
    gold_stripe = make_mat("PoliceGoldTrim", (0.95, 0.76, 0.24), roughness=0.2, metallic=0.92, coat=0.6)
    glass_mat = make_mat("PoliceTintGlass", (0.02, 0.035, 0.06), roughness=0.05, metallic=0.25, coat=1.0, coat_roughness=0.03)
    head_mat = make_mat("PoliceHeadlight", (1.0, 0.98, 0.92), roughness=0.08, emission=(1.0, 0.95, 0.82), emission_strength=2.2)
    tail_mat = make_mat("PoliceTaillight", (0.92, 0.06, 0.12), roughness=0.1, emission=(1.0, 0.08, 0.14), emission_strength=1.8)
    chrome_mat = make_mat("PoliceChrome", (0.88, 0.91, 0.96), roughness=0.12, metallic=0.96)
    steel_mat = make_mat("PoliceHousing", (0.06, 0.075, 0.10), roughness=0.28, metallic=0.82)
    lens_mat = make_mat("PoliceLightbarLens", (0.85, 0.90, 0.97), roughness=0.08, metallic=0.05, coat=1.0, alpha=0.42)
    red_led = make_mat("PoliceLightRed", (0.95, 0.08, 0.16), roughness=0.15, emission=(1.0, 0.1, 0.2), emission_strength=3.5)
    blue_led = make_mat("PoliceLightBlue", (0.08, 0.72, 1.0), roughness=0.15, emission=(0.1, 0.78, 1.0), emission_strength=3.5)
    white_led = make_mat("PoliceLightWhite", (0.98, 0.98, 1.0), roughness=0.1, emission=(1.0, 0.98, 0.92), emission_strength=2.4)

    apply_two_tone_police_livery(
        black_paint, white_paint, gold_stripe,
        door_y_min=-0.88, door_y_max=0.88,
        roof_z_min=1.45,
        belt_z_min=0.80, belt_z_max=0.87,
    )
    upgrade_car_materials(glass_mat, head_mat, tail_mat, chrome_mat)

    # Flush aerodynamic low-profile LED lightbar seated right on sedan roof (z ~ 1.52)
    build_aerodynamic_lightbar(1.515, -0.10, 1.02, steel_mat, lens_mat, red_led, blue_led, white_led)
    # Front grille red/blue wig-wag LEDs
    add_grille_strobes(mx.y, 0.56, red_led, blue_led, steel_mat)
    # Driver A-pillar spotlight
    add_pillar_spotlight(-1, -0.82, 0.78, 1.08, steel_mat, chrome_mat, white_led)
    # Sleek matte-black pursuit deck lip spoiler
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, mn.y + 0.16, 1.04))
    sp = bpy.context.active_object
    sp.name = "InterceptorSpoiler"
    sp.scale = (1.56, 0.14, 0.036)
    bpy.ops.object.transform_apply(scale=True)
    add_bevel(sp, 0.01, 2)
    set_smooth(sp)
    sp.data.materials.append(steel_mat)
    # Rear roof antenna
    add_whip_antenna(0.0, -1.05, 1.51, 0.38, steel_mat, "InterceptorAntenna")

    export_glb("police_interceptor.glb")


# ─── 3. SCPD AIR-1 TACTICAL POLICE HELICOPTER (police_helicopter.glb) ─────────
def build_police_helicopter():
    """
    Sculpts a sleek modern Airbus H125 / Bell 407 Metro Police helicopter in Blender Z-up
    (+Y = nose forward -> exports to glTF -Z forward; +Z = up -> exports to glTF +Y up!).
    Includes separate MainRotor and TailRotor hierarchy nodes for smooth Three.js animation.
    """
    clear_scene()

    black_hull = make_mat("HeliBlackHull", (0.035, 0.05, 0.085), roughness=0.16, metallic=0.68, coat=1.0, coat_roughness=0.05)
    white_hull = make_mat("HeliWhiteHull", (0.93, 0.95, 0.98), roughness=0.18, metallic=0.12, coat=1.0, coat_roughness=0.06)
    gold_trim = make_mat("HeliGoldStripe", (0.96, 0.76, 0.24), roughness=0.22, metallic=0.92, coat=0.5)
    canopy_glass = make_mat("HeliCockpitGlass", (0.03, 0.06, 0.11), roughness=0.04, metallic=0.3, coat=1.0, coat_roughness=0.02)
    titanium = make_mat("HeliTitanium", (0.16, 0.18, 0.22), roughness=0.32, metallic=0.88)
    blade_carbon = make_mat("HeliBladeCarbon", (0.05, 0.055, 0.07), roughness=0.38, metallic=0.25)
    blade_tip = make_mat("HeliBladeTip", (0.96, 0.82, 0.18), roughness=0.25, emission=(0.95, 0.8, 0.15), emission_strength=0.4)
    flir_lens = make_mat("HeliFlirLens", (0.02, 0.08, 0.14), roughness=0.05, metallic=0.6, coat=1.0)
    search_lens = make_mat("HeliSearchlightLens", (1.0, 0.98, 0.90), roughness=0.05, emission=(1.0, 0.96, 0.84), emission_strength=6.0)
    strobe_red = make_mat("HeliStrobeRed", (1.0, 0.08, 0.16), roughness=0.1, emission=(1.0, 0.08, 0.18), emission_strength=5.0)
    strobe_blue = make_mat("HeliStrobeBlue", (0.1, 0.75, 1.0), roughness=0.1, emission=(0.1, 0.8, 1.0), emission_strength=5.0)
    nav_green = make_mat("HeliNavGreen", (0.1, 1.0, 0.35), roughness=0.1, emission=(0.1, 1.0, 0.35), emission_strength=3.5)

    # 1. Sculpted multi-section lofted fuselage (+Y = nose, -Y = tail, Z=0 is bottom of skids)
    # Profile stations: (y, half_width, z_bottom, z_top)
    stations = [
        (3.45, 0.24, 1.18, 1.38),   # Nose tip
        (3.05, 0.64, 0.98, 1.72),   # Lower chin / windshield base
        (2.35, 0.94, 0.86, 2.24),   # Forward cockpit cabin
        (1.30, 1.06, 0.84, 2.48),   # Mid cabin widest section
        (0.10, 1.04, 0.86, 2.50),   # Rear cabin / turbine deck
        (-1.10, 0.84, 0.98, 2.38),  # Aft cabin taper
        (-2.15, 0.52, 1.28, 2.16),  # Tail boom root
        (-3.65, 0.30, 1.50, 1.98),  # Mid tail boom
        (-5.40, 0.18, 1.62, 1.92),  # Aft tail boom
        (-6.25, 0.13, 1.68, 1.90),  # Tail fin root
    ]
    rings = 20
    verts = []
    faces = []
    ring_indices = []
    for y, hw, zb, zt in stations:
        zc = (zb + zt) * 0.5
        hz = (zt - zb) * 0.5
        row = []
        for k in range(rings):
            ang = (k / rings) * math.pi * 2.0
            # Slightly flattened bottom + rounded crown (realistic helicopter fuselage cross-section)
            ca = math.cos(ang)
            sa = math.sin(ang)
            px = ca * hw * (0.94 if sa < -0.3 else 1.0)
            pz = zc + sa * hz * (0.86 if sa < 0 else 1.0)
            row.append(len(verts))
            verts.append((px, y, pz))
        ring_indices.append(row)

    for s in range(len(stations) - 1):
        r0 = ring_indices[s]
        r1 = ring_indices[s + 1]
        for k in range(rings):
            kn = (k + 1) % rings
            faces.append((r0[k], r0[kn], r1[kn], r1[k]))

    # Nose cap & tail cap
    nose_c = len(verts)
    verts.append((0.0, 3.62, 1.28))
    for k in range(rings):
        kn = (k + 1) % rings
        faces.append((nose_c, ring_indices[0][kn], ring_indices[0][k]))

    tail_c = len(verts)
    verts.append((0.0, -6.38, 1.79))
    for k in range(rings):
        kn = (k + 1) % rings
        faces.append((tail_c, ring_indices[-1][k], ring_indices[-1][kn]))

    hull_mesh = bpy.data.meshes.new("HeliFuselage")
    hull_mesh.from_pydata(verts, [], faces)
    hull_mesh.update()
    hull_obj = bpy.data.objects.new("HeliFuselage", hull_mesh)
    bpy.context.collection.objects.link(hull_obj)
    hull_obj.data.materials.append(black_hull)   # 0
    hull_obj.data.materials.append(white_hull)   # 1
    hull_obj.data.materials.append(gold_trim)    # 2
    hull_obj.data.materials.append(canopy_glass) # 3

    add_subsurf(hull_obj, 2)
    set_smooth(hull_obj)

    # Wire-strike protection cable cutters (upper cockpit roof + lower nose chin) & VHF blade antennas
    for name_c, loc_c, rot_c in (
        ("HeliWireCutterTop", (0.0, 1.85, 2.48), (-0.42, 0, 0)),
        ("HeliWireCutterBot", (0.0, 2.25, 0.80), (0.48, 0, 0)),
    ):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc_c, rotation=rot_c)
        wc = bpy.context.active_object
        wc.name = name_c
        wc.scale = (0.03, 0.28, 0.34)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(wc, 0.004, 1)
        wc.data.materials.append(titanium)

    # Windshield center spine & side door frame mullions for crisp realistic cockpit glass structure
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.032, depth=1.12, location=(0.0, 2.42, 1.94), rotation=(0.82, 0, 0))
    mull_c = bpy.context.active_object
    mull_c.name = "HeliWindshieldCenterMullion"
    set_smooth(mull_c)
    mull_c.data.materials.append(titanium)
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.026, depth=1.18, location=(side * 0.72, 2.12, 1.94), rotation=(0.76, side * 0.24, 0))
        mull_s = bpy.context.active_object
        mull_s.name = f"HeliWindshieldPillar_{side}"
        set_smooth(mull_s)
        mull_s.data.materials.append(titanium)
        # Boarding footstep bars along landing skids
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 1.18, 0.95, 0.44))
        step = bpy.context.active_object
        step.name = f"HeliSkidStep_{side}"
        step.scale = (0.14, 1.45, 0.028)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(step, 0.005, 1)
        step.data.materials.append(titanium)

    # Rotor swashplate & twin pitch control linkages above turbine mast
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.26, depth=0.08, location=(0.0, 0.20, 3.04))
    swash = bpy.context.active_object
    swash.name = "HeliSwashplate"
    set_smooth(swash)
    swash.data.materials.append(titanium)
    for k in range(4):
        ka = k * math.pi * 0.5 + 0.4
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.016, depth=0.32, location=(math.cos(ka) * 0.20, 0.20 + math.sin(ka) * 0.20, 3.22))
        link = bpy.context.active_object
        link.name = f"HeliPitchLink_{k}"
        set_smooth(link)
        link.data.materials.append(titanium)

    # Assign sleek SCPD two-tone black/white livery, gold side pinstripe, and panoramic wraparound glass canopy!
    for poly in hull_obj.data.polygons:
        c = poly.center
        if c.y > 1.05 and c.z > 1.44 and c.z < 2.28:
            poly.material_index = 3  # Panoramic cockpit windshield & side glass
        elif -0.95 < c.y <= 1.05 and abs(c.x) > 0.72 and 1.50 < c.z < 2.16:
            poly.material_index = 3  # Side sliding door windows
        elif 1.38 <= c.z <= 1.49 and c.y < 2.8:
            poly.material_index = 2  # Crisp metallic gold side pinstripe running nose to tail
        elif c.z > 1.49 and c.y < 1.2:
            poly.material_index = 1  # Upper cabin & tail boom pearl white
        else:
            poly.material_index = 0  # Lower hull & nose obsidian black

    # 2. Rooftop turbine engine cowling + twin side air intakes + metallic exhaust nozzles
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.25, 2.60))
    cowl = bpy.context.active_object
    cowl.name = "HeliTurbineCowling"
    cowl.scale = (0.94, 2.35, 0.42)
    bpy.ops.object.transform_apply(scale=True)
    add_bevel(cowl, 0.14, 3)
    set_smooth(cowl)
    cowl.data.materials.append(white_hull)

    for side in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.14, depth=0.65, location=(side * 0.28, -1.48, 2.54), rotation=(math.pi * 0.5 + 0.14, 0, side * 0.12))
        exh = bpy.context.active_object
        exh.name = f"HeliExhaust_{side}"
        set_smooth(exh)
        exh.data.materials.append(titanium)

    # 3. Chin-mounted FLIR thermal camera turret & gimbaled nose searchlight pod
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.075, depth=0.22, location=(0.0, 2.75, 0.88))
    flir_mount = bpy.context.active_object
    flir_mount.name = "HeliFlirMount"
    set_smooth(flir_mount)
    flir_mount.data.materials.append(titanium)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.21, location=(0.0, 2.78, 0.68))
    flir_ball = bpy.context.active_object
    flir_ball.name = "HeliFlirGimbal"
    set_smooth(flir_ball)
    flir_ball.data.materials.append(titanium)

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.11, depth=0.12, location=(0.0, 2.94, 0.66), rotation=(math.pi * 0.5 + 0.25, 0, 0))
    flir_opt = bpy.context.active_object
    flir_opt.name = "HeliFlirOptic"
    set_smooth(flir_opt)
    flir_opt.data.materials.append(flir_lens)

    # Side-mounted high-intensity Nightsun searchlight pod (right side of forward skid/chin)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.14, depth=0.38, location=(0.72, 2.15, 0.82), rotation=(math.pi * 0.5 + 0.45, 0, -0.15))
    sl_body = bpy.context.active_object
    sl_body.name = "HeliSearchlightPod"
    set_smooth(sl_body)
    sl_body.data.materials.append(titanium)

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.125, depth=0.04, location=(0.75, 2.31, 0.74), rotation=(math.pi * 0.5 + 0.45, 0, -0.15))
    sl_lens = bpy.context.active_object
    sl_lens.name = "SearchlightLens"
    set_smooth(sl_lens)
    sl_lens.data.materials.append(search_lens)

    # 4. Twin tubular aluminum landing skids + swept aerodynamic struts
    for side in (-1, 1):
        sx = side * 1.18
        bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.052, depth=4.45, location=(sx, 0.72, 0.08), rotation=(math.pi * 0.5, 0, 0))
        skid = bpy.context.active_object
        skid.name = f"HeliSkid_{side}"
        set_smooth(skid)
        skid.data.materials.append(titanium)

        # Upturned front skid toe tip
        bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.05, depth=0.58, location=(sx, 3.12, 0.22), rotation=(math.pi * 0.5 - 0.52, 0, 0))
        toe = bpy.context.active_object
        toe.name = f"HeliSkidTip_{side}"
        set_smooth(toe)
        toe.data.materials.append(titanium)

        # Boarding step bar
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx - side * 0.04, 0.85, 0.44))
        step = bpy.context.active_object
        step.name = f"HeliStep_{side}"
        step.scale = (0.14, 1.45, 0.032)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(step, 0.006, 2)
        step.data.materials.append(titanium)

        # Forward & aft diagonal landing struts connecting skid to fuselage
        for sy in (1.72, -0.35):
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=12,
                radius=0.04,
                depth=1.02,
                location=(side * 0.94, sy, 0.52),
                rotation=(0.0, side * 0.46, 0.0),
            )
            strut = bpy.context.active_object
            strut.name = f"HeliStrut_{side}_{sy:.1f}"
            set_smooth(strut)
            strut.data.materials.append(titanium)

    # 5. Swept vertical tail fin, ventral guard fin, and horizontal stabilizers with endplates
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -5.95, 2.38), rotation=(-0.34, 0, 0))
    vfin = bpy.context.active_object
    vfin.name = "HeliTailFin"
    vfin.scale = (0.14, 0.86, 1.38)
    bpy.ops.object.transform_apply(scale=True)
    add_bevel(vfin, 0.03, 2)
    set_smooth(vfin)
    vfin.data.materials.append(black_hull)

    # Ventral tail bumper fin
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -5.75, 1.38), rotation=(0.24, 0, 0))
    vf_low = bpy.context.active_object
    vf_low.name = "HeliVentralFin"
    vf_low.scale = (0.10, 0.54, 0.62)
    bpy.ops.object.transform_apply(scale=True)
    add_bevel(vf_low, 0.02, 2)
    set_smooth(vf_low)
    vf_low.data.materials.append(gold_trim)

    # Horizontal stabilizer wings + endplates
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -4.35, 1.78))
    hstab = bpy.context.active_object
    hstab.name = "HeliHorizStab"
    hstab.scale = (2.15, 0.48, 0.065)
    bpy.ops.object.transform_apply(scale=True)
    add_bevel(hstab, 0.015, 2)
    set_smooth(hstab)
    hstab.data.materials.append(white_hull)

    for side in (-1, 1):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 1.07, -4.35, 1.82))
        ep = bpy.context.active_object
        ep.name = f"HeliStabEndplate_{side}"
        ep.scale = (0.045, 0.56, 0.46)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(ep, 0.01, 2)
        ep.data.materials.append(black_hull)

    # 6. Aviation nav lights & belly red/blue police strobes
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.055, location=(-1.12, -4.22, 1.82))
    nav_l = bpy.context.active_object
    nav_l.name = "NavRed"
    nav_l.data.materials.append(strobe_red)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.055, location=(1.12, -4.22, 1.82))
    nav_r = bpy.context.active_object
    nav_r.name = "NavGreen"
    nav_r.data.materials.append(nav_green)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.085, location=(-0.32, 0.35, 0.82))
    st_r = bpy.context.active_object
    st_r.name = "StrobeRed"
    st_r.data.materials.append(strobe_red)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.085, location=(0.32, 0.35, 0.82))
    st_b = bpy.context.active_object
    st_b.name = "StrobeBlue"
    st_b.data.materials.append(strobe_blue)

    # 7. MAIN ROTOR MAST & 4-BLADE ANIMATED MAIN ROTOR NODE ('MainRotor')
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.11, depth=0.58, location=(0.0, 0.25, 2.96))
    mast = bpy.context.active_object
    mast.name = "HeliRotorMast"
    set_smooth(mast)
    mast.data.materials.append(titanium)

    main_rotor = bpy.data.objects.new("MainRotor", None)
    bpy.context.collection.objects.link(main_rotor)
    main_rotor.location = (0.0, 0.25, 3.24)

    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.22, depth=0.14, location=(0.0, 0.25, 3.24))
    hub = bpy.context.active_object
    hub.name = "MainRotorHub"
    set_smooth(hub)
    hub.data.materials.append(titanium)
    hub.parent = main_rotor
    hub.matrix_parent_inverse = main_rotor.matrix_world.inverted()

    for b in range(4):
        ang = (b / 4.0) * math.pi * 2.0
        bx = math.cos(ang) * 2.45
        by = 0.25 + math.sin(ang) * 2.45
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(bx, by, 3.24), rotation=(0.06, 0.0, ang))
        blade = bpy.context.active_object
        blade.name = f"MainBlade_{b}"
        blade.scale = (4.65, 0.24, 0.032)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(blade, 0.01, 2)
        set_smooth(blade)
        blade.data.materials.append(blade_carbon)
        blade.parent = main_rotor
        blade.matrix_parent_inverse = main_rotor.matrix_world.inverted()

        # High-vis yellow blade tip cap
        tx = math.cos(ang) * 4.68
        ty = 0.25 + math.sin(ang) * 4.68
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(tx, ty, 3.24), rotation=(0.06, 0.0, ang))
        tip = bpy.context.active_object
        tip.name = f"MainBladeTip_{b}"
        tip.scale = (0.28, 0.242, 0.034)
        bpy.ops.object.transform_apply(scale=True)
        tip.data.materials.append(blade_tip)
        tip.parent = main_rotor
        tip.matrix_parent_inverse = main_rotor.matrix_world.inverted()

    # 8. TAIL ROTOR ANIMATED NODE ('TailRotor') mounted on left side of tail fin
    tail_rotor = bpy.data.objects.new("TailRotor", None)
    bpy.context.collection.objects.link(tail_rotor)
    tail_rotor.location = (-0.22, -6.12, 2.22)

    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.075, depth=0.14, location=(-0.22, -6.12, 2.22), rotation=(0, math.pi * 0.5, 0))
    thub = bpy.context.active_object
    thub.name = "TailRotorHub"
    set_smooth(thub)
    thub.data.materials.append(titanium)
    thub.parent = tail_rotor
    thub.matrix_parent_inverse = tail_rotor.matrix_world.inverted()

    for tb in range(2):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.25, -6.12, 2.22), rotation=(tb * math.pi * 0.5, 0, 0))
        tblade = bpy.context.active_object
        tblade.name = f"TailBlade_{tb}"
        tblade.scale = (0.022, 0.11, 1.38)
        bpy.ops.object.transform_apply(scale=True)
        add_bevel(tblade, 0.006, 2)
        tblade.data.materials.append(blade_carbon)
        tblade.parent = tail_rotor
        tblade.matrix_parent_inverse = tail_rotor.matrix_world.inverted()

    export_glb("police_helicopter.glb")


# ─── 4. RIGGED SOL COAST METRO POLICE OFFICERS (8 distinct variants) ─────────
# One identical cloned officer made every cop in the game look the same. These
# 8 variants span both male bases (avatar_2/avatar_4) and both female bases
# (avatar_1/avatar_3) with different builds, skin tones, hair/beards, headwear
# (peaked cap / SCPD baseball cap / none), aviators, necktie and a hi-vis
# traffic vest. The game picks by spawn variant index (assets.ts
# POLICE_MODEL_FILES), so pursuit cops and airport officers all differ.

def _srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_officer_mat(name, color, roughness=0.5, metallic=0.0, coat=0.0, coat_roughness=0.08):
    return make_mat(
        name,
        tuple(_srgb_to_lin(c) for c in color),
        roughness=roughness,
        metallic=metallic,
        coat=coat,
        coat_roughness=coat_roughness,
    )


def build_curved_aviators(arm, hp, lens_mat, frame_mat):
    """Build sleek curved dual-lens aviator sunglasses with metallic brow bar & temples."""
    bm_l = bmesh.new()
    bm_f = bmesh.new()
    for sx in (-1.0, 1.0):
        # Curved teardrop lens grid per eye wrapped closely across cheekbone/brow
        cx = hp.x + sx * 0.036
        cz = hp.z + 0.072
        grid = []
        nu, nv = 6, 4
        for iu in range(nu + 1):
            u = iu / nu
            lx = cx + sx * (u - 0.45) * 0.052
            bow_y = hp.y - 0.104 + 0.014 * ((u - 0.25) ** 2)
            col = []
            for iv in range(nv + 1):
                v = iv / nv
                # Teardrop vertical profile: narrower toward outer cheek
                h_span = 0.034 - 0.008 * abs(u - 0.4)
                lz = cz + (v - 0.52) * h_span
                col.append(bm_l.verts.new((lx, bow_y, lz)))
            grid.append(col)
        for iu in range(nu):
            for iv in range(nv):
                bm_l.faces.new((grid[iu][iv], grid[iu + 1][iv], grid[iu + 1][iv + 1], grid[iu][iv + 1]))

    bmesh.ops.recalc_face_normals(bm_l, faces=bm_l.faces)
    l_mesh = bpy.data.meshes.new("PoliceAviatorsLensMesh")
    bm_l.to_mesh(l_mesh)
    bm_l.free()
    for p in l_mesh.polygons:
        p.use_smooth = True
    l_obj = bpy.data.objects.new("PoliceAviators", l_mesh)
    l_obj.data.materials.append(lens_mat)
    bpy.context.collection.objects.link(l_obj)
    # Give lenses subtle thickness via solidify
    sol = l_obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.0035
    bpy.context.view_layer.objects.active = l_obj
    bpy.ops.object.modifier_apply(modifier="Solidify")
    # Bind cleanly to Head bone
    vg = l_obj.vertex_groups.new(name="Head")
    vg.add([v.index for v in l_obj.data.vertices], 1.0, "REPLACE")
    l_obj.parent = arm
    mod = l_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm

    # Slim metallic brow bar, nose bridge & ear temples
    def add_seg(a, b, r):
        va, vb = Vector(a), Vector(b)
        d = vb - va
        if d.length < 1e-5:
            return
        z_ax = d.normalized()
        up = Vector((0, 0, 1)) if abs(z_ax.z) < 0.9 else Vector((1, 0, 0))
        x_ax = up.cross(z_ax).normalized()
        y_ax = z_ax.cross(x_ax).normalized()
        r0, r1 = [], []
        for k in range(6):
            th = 2.0 * math.pi * k / 6
            rad = (x_ax * math.cos(th) + y_ax * math.sin(th)) * r
            r0.append(bm_f.verts.new(va + rad))
            r1.append(bm_f.verts.new(vb + rad))
        for k in range(6):
            nk = (k + 1) % 6
            bm_f.faces.new((r0[k], r0[nk], r1[nk], r1[k]))

    # Twin bridge bars + rim outlines + temples to ears
    add_seg((hp.x - 0.062, hp.y - 0.097, hp.z + 0.090), (hp.x + 0.062, hp.y - 0.097, hp.z + 0.090), 0.0022)
    add_seg((hp.x - 0.015, hp.y - 0.104, hp.z + 0.080), (hp.x + 0.015, hp.y - 0.104, hp.z + 0.080), 0.0020)
    for sx in (-1.0, 1.0):
        add_seg((hp.x + sx * 0.060, hp.y - 0.097, hp.z + 0.084), (hp.x + sx * 0.072, hp.y - 0.010, hp.z + 0.078), 0.0020)

    bmesh.ops.recalc_face_normals(bm_f, faces=bm_f.faces)
    f_mesh = bpy.data.meshes.new("PoliceAviatorFrameMesh")
    bm_f.to_mesh(f_mesh)
    bm_f.free()
    f_obj = bpy.data.objects.new("PoliceAviatorFrame", f_mesh)
    f_obj.data.materials.append(frame_mat)
    bpy.context.collection.objects.link(f_obj)
    vgf = f_obj.vertex_groups.new(name="Head")
    vgf.add([v.index for v in f_obj.data.vertices], 1.0, "REPLACE")
    f_obj.parent = arm
    modf = f_obj.modifiers.new("Armature", "ARMATURE")
    modf.object = arm


POLICE_OFFICER_SPECS = [
    # file, base, male, build, skin, hair, hair_rgb, beard, cap, shades, tie, hivis
    ("police_off_01.glb", "avatar_4", True,  "average",  "light_warm", "short_sidepart", (0.16, 0.11, 0.07), "none",       "peaked",   True,  True,  False),
    ("police_off_02.glb", "avatar_4", True,  "broad",    "deep_brown", "fade_buzz",      (0.07, 0.06, 0.06), "full_beard", "peaked",   False, True,  False),
    ("police_off_03.glb", "avatar_1", False, "slim",     "golden_tan", "high_bun",       (0.10, 0.07, 0.05), "none",       "peaked",   True,  True,  False),
    ("police_off_04.glb", "avatar_1", False, "average",  "fair",       "sleek_ponytail", (0.35, 0.20, 0.10), "none",       "none",     False, False, False),
    ("police_off_05.glb", "avatar_4", True,  "athletic", "olive",      "curly_top",      (0.12, 0.09, 0.07), "mustache",   "baseball", True,  False, False),
    ("police_off_06.glb", "avatar_4", True,  "slim",     "warm_brown", "fade_buzz",      (0.62, 0.60, 0.58), "goatee",     "peaked",   False, False, True),
    ("police_off_07.glb", "avatar_1", False, "average",  "deep_brown", "long_wavy",      (0.08, 0.07, 0.07), "none",       "none",     True,  True,  False),
    ("police_off_08.glb", "avatar_1", False, "athletic", "light_warm", "chin_bob",       (0.55, 0.38, 0.20), "none",       "peaked",   False, True,  False),
]


def _load_police_helpers():
    """Staff uniform helpers (sleeves, bone parts) + adult hair/build/skin helpers."""
    sys.path.insert(0, SCRIPT_DIR)
    import importlib.util

    def load(name, fname):
        spec = importlib.util.spec_from_file_location(name, os.path.join(SCRIPT_DIR, fname))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    staff = load("staff_gen", "generate-blender-staff.py")
    adults = load("adult_gen", "generate-blender-adults.py")
    staff.MODELS_DIR = RAW_MODELS_DIR
    return staff, adults


def build_police_officer(spec, staff, adults):
    (filename, base, is_male, build, skin, hair_style, hair_rgb, beard_style,
     cap_kind, shades_on, tie_on, hivis) = spec

    arm = staff.load_base(base)
    adults.apply_build_variation(arm, build)
    # Base hairstyles are replaced by per-officer hair below.
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH" and "hair" in o.name.lower():
            bpy.data.objects.remove(o, do_unlink=True)
    adults.optimize_and_tint_skin(skin)
    adults.clean_face_paint()  # avatar_1 pink makeup (no-op on other bases)

    navy_shirt = make_officer_mat("PoliceNavyShirt", (0.13, 0.21, 0.36), roughness=0.68)
    navy_pants = make_officer_mat("PoliceNavyPants", (0.07, 0.11, 0.19), roughness=0.72)
    black_tie = make_officer_mat("PoliceBlackTie", (0.04, 0.045, 0.06), roughness=0.38)
    leather = make_officer_mat("PoliceLeather", (0.045, 0.048, 0.055), roughness=0.32, coat=0.45)
    gold = make_officer_mat("PoliceGoldShield", (0.94, 0.76, 0.26), roughness=0.18, metallic=0.95)
    silver = make_officer_mat("PoliceSilverBuckle", (0.85, 0.89, 0.94), roughness=0.18, metallic=0.95)
    shades = make_officer_mat("PoliceAviators", (0.04, 0.055, 0.075), roughness=0.08, metallic=0.12, coat=0.9)
    cap_navy = make_officer_mat("PoliceCapNavy", (0.08, 0.13, 0.23), roughness=0.58)
    patent_visor = make_officer_mat("PoliceCapVisor", (0.03, 0.035, 0.045), roughness=0.10, metallic=0.15, coat=1.0)
    hair_mat = make_officer_mat("PoliceHair", hair_rgb, roughness=0.64)

    top_mesh = staff.find_mesh("Wolf3D_Outfit_Top")
    bot_mesh = staff.find_mesh("Wolf3D_Outfit_Bottom")
    shoe_mesh = staff.find_mesh("Wolf3D_Outfit_Footwear")
    if is_male:
        if top_mesh is not None:
            staff.set_mesh_mat(top_mesh, navy_shirt)
        if bot_mesh is not None:
            staff.set_mesh_mat(bot_mesh, navy_pants)
    else:
        # Build tailored tucked patrol shirt & fitted slacks cleanly ending at the belt!
        hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
        neck_z = (arm.matrix_world @ arm.data.bones["Neck"].head_local).z
        ankle_z = (arm.matrix_world @ arm.data.bones["LeftFoot"].head_local).z
        adults.copy_skinned_region(
            arm, "Wolf3D_Body", "PoliceShirt",
            {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm",
             "RightArm", "RightForeArm", "Hips", "Neck", "Head"},
            navy_shirt, inflate=0.019, z_min=hips_z + 0.01, z_max=neck_z - 0.01,
        )
        # Fit real contoured navy patrol slacks (grafted from avatar_4 trousers -> zero thigh gap, zero skirt!)
        adults.graft_fitted_trousers(
            arm, "PoliceTrousers", navy_pants, ankle_z + 0.02, hips_z + 0.04, x_scale=1.02, y_scale=1.02, inflate=0.012,
        )
        # Abdomen shirt ends cleanly at waist belt (hips_z - 0.02, NO skirt!)
        adults.copy_skinned_region(
            arm, "Wolf3D_Outfit_Top", "PoliceShirtBridge",
            {"Spine", "Spine1", "Spine2", "Hips"},
            navy_shirt, inflate=0.008, z_min=hips_z - 0.02, z_max=hips_z + 0.28,
        )
        if top_mesh is not None:
            bpy.data.objects.remove(top_mesh, do_unlink=True)
        if bot_mesh is not None:
            bpy.data.objects.remove(bot_mesh, do_unlink=True)
    if shoe_mesh is not None:
        staff.set_mesh_mat(shoe_mesh, leather)

    # Tailored rigged police uniform sleeves matching navy duty shirt
    staff.create_rigged_sleeves_from_body(arm, navy_shirt, navy_shirt, inflate=0.010)

    if hivis:
        hivis_mat = make_officer_mat("PoliceHiVis", (0.76, 0.90, 0.10), roughness=0.62)
        refl_mat = make_officer_mat("PoliceReflective", (0.86, 0.89, 0.92), roughness=0.22, metallic=0.55)
        hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
        neck_z = (arm.matrix_world @ arm.data.bones["Neck"].head_local).z
        adults.copy_skinned_region(
            arm, "Wolf3D_Outfit_Top", "PoliceHiVisVest",
            {"Spine", "Spine1", "Spine2", "Hips"},
            hivis_mat, inflate=0.022, z_min=hips_z - 0.01, z_max=neck_z - 0.04,
        )
        # Dual horizontal reflective safety chest/waist stripe bands
        adults.copy_skinned_region(
            arm, "Wolf3D_Outfit_Top", "PoliceHiVisStripe",
            {"Spine1", "Spine2"},
            refl_mat, inflate=0.025, z_min=hips_z + 0.14, z_max=hips_z + 0.21,
        )

    # Crisp navy duty collar (+ black police tie on tie variants)
    staff.add_bone_part(arm, "Neck", "PoliceCollar", "cone", (0.078, 0.066, 0.042), (0, -0.006, 0.022), navy_shirt)
    if tie_on:
        staff.add_bone_part(arm, "Spine2", "PoliceTie", "box", (0.028, 0.012, 0.22), (0, -0.125, 0.015), black_tie, bevel=0.003)

    # Left & right shoulder epaulettes with metallic gold buttons (inset on women,
    # whose shoulders sit closer to the Spine2 bone than the male bases).
    ep_x, ep_z, ep_btn_x = (0.125, 0.130, 0.096) if not is_male else (0.145, 0.145, 0.112)
    for side in (-1, 1):
        staff.add_bone_part(
            arm, "Spine2", f"PoliceEpaulette_{side}", "box",
            (0.085, 0.038, 0.010), (side * ep_x, -0.015, ep_z),
            navy_pants, rot=(0, side * -0.18, 0), bevel=0.003,
        )
        staff.add_bone_part(
            arm, "Spine2", f"PoliceEpauletteBtn_{side}", "sphere",
            (0.009,), (side * ep_btn_x, -0.015, ep_z + 0.010), gold,
        )

    # Sculpted gold SCPD chest shield (left chest) + gold nameplate (right chest) + shoulder radio mic
    staff.add_bone_part(arm, "Spine2", "PoliceChestShield", "cyl", (0.026, 0.010), (0.082, -0.132, 0.072), gold, rot=(math.pi * 0.5, 0, 0))
    staff.add_bone_part(arm, "Spine2", "PoliceNameplate", "box", (0.048, 0.009, 0.016), (-0.080, -0.130, 0.068), gold, bevel=0.002)
    staff.add_bone_part(arm, "Spine2", "PoliceRadioMic", "box", (0.028, 0.022, 0.044), (0.115, -0.095, 0.115), leather, bevel=0.004)

    # Tactical leather duty belt hugged tightly around waist + buckle, pouches & holster
    belt_rx = 0.145 if not is_male else 0.156
    staff.add_bone_part(arm, "Hips", "PoliceDutyBelt", "cyl", (belt_rx, 0.044, 0.78), (0, -0.005, 0.022), leather)
    staff.add_bone_part(arm, "Hips", "PoliceBeltBuckle", "box", (0.042, 0.014, 0.040), (0, -belt_rx * 0.78 - 0.005, 0.022), silver, bevel=0.003)
    staff.add_bone_part(arm, "Hips", "PoliceBeltPouchL", "box", (0.038, 0.038, 0.068), (belt_rx + 0.008, -0.035, 0.018), leather, bevel=0.006)
    staff.add_bone_part(arm, "Hips", "PoliceBeltHolster", "box", (0.040, 0.060, 0.115), (-belt_rx - 0.010, -0.015, -0.025), leather, rot=(0.08, 0.08, 0), bevel=0.008)

    hp = arm.matrix_world @ arm.data.bones["Head"].head_local
    if shades_on:
        build_curved_aviators(arm, hp, shades, silver)

    # Per-officer hair & facial hair; clamp crown verts down when wearing a cap so zero hair pokes out
    effective_hair = "fade_buzz" if (cap_kind != "none" and not hair_style in ("high_bun", "chin_bob")) else hair_style
    adults.add_adult_hair_and_beard(arm, effective_hair, beard_style, hair_mat, cap_navy, gold)
    if cap_kind != "none":
        for o in bpy.context.scene.objects:
            if o.type == "MESH" and o.data and o.data.materials and "hair" in o.data.materials[0].name.lower():
                cap_ceil = hp.z + 0.125
                for v in o.data.vertices:
                    wz = (o.matrix_world @ v.co).z
                    if wz > cap_ceil:
                        dx = v.co.x - hp.x
                        dy = v.co.y - hp.y
                        d = math.hypot(dx, dy)
                        if d > 0.088:
                            s_f = 0.088 / d
                            v.co.x = hp.x + dx * s_f
                            v.co.y = hp.y + dy * s_f
                        v.co.z = min(v.co.z, cap_ceil)
                o.data.update()
    if beard_style == "full_beard":
        staff.add_bone_part(arm, "Head", "PoliceBeardChin", "sphere", (0.048,), (0, -0.080, -0.005), hair_mat)

    if cap_kind == "peaked":
        # Sculpted 8-point Metro Police peaked cap sitting snugly down over forehead temple
        staff.add_bone_part(arm, "Head", "PoliceCapBand", "cyl", (0.106, 0.038, 1.12), (0, -0.002, 0.138), cap_navy)
        staff.add_bone_part(arm, "Head", "PoliceCapCrown", "cone", (0.106, 0.128, 0.052), (0, 0.002, 0.178), cap_navy)
        staff.add_bone_part(arm, "Head", "PoliceCapVisor", "box", (0.148, 0.084, 0.012), (0, -0.114, 0.122), patent_visor, rot=(0.22, 0, 0), bevel=0.004)
        staff.add_bone_part(arm, "Head", "PoliceCapGoldCord", "box", (0.136, 0.010, 0.010), (0, -0.112, 0.138), gold, bevel=0.003)
        staff.add_bone_part(arm, "Head", "PoliceCapEmblem", "cyl", (0.018, 0.008), (0, -0.118, 0.168), gold, rot=(math.pi * 0.5, 0, 0))
    elif cap_kind == "baseball":
        adults.add_hair_shell(arm, "PoliceBaseballDome", (hp.x, hp.y + 0.006, hp.z + 0.112), 0.118, (1.03, 1.07, 0.85), cap_navy, front_clip=None, bottom_drop=-0.06)
        staff.add_bone_part(arm, "Head", "PoliceBaseballBrim", "box", (0.144, 0.098, 0.012), (0, -0.110, 0.124), cap_navy, rot=(0.20, 0, 0), bevel=0.005)
        staff.add_bone_part(arm, "Head", "PoliceBaseballEmblem", "cyl", (0.016, 0.008), (0, -0.112, 0.158), gold, rot=(math.pi * 0.5, 0, 0))

    export_glb(filename, with_skins=True)


def build_staff_police_m():
    """Legacy single-officer export (staff_police_m.glb), kept for backwards compat."""
    staff, adults = _load_police_helpers()
    legacy = ("staff_police_m.glb",) + POLICE_OFFICER_SPECS[0][1:]
    build_police_officer(legacy, staff, adults)


def build_police_officers():
    staff, adults = _load_police_helpers()
    for spec in POLICE_OFFICER_SPECS:
        build_police_officer(spec, staff, adults)
    print(f"[blender-police] Built {len(POLICE_OFFICER_SPECS)} distinct police officers")


if __name__ == "__main__":
    _args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if "officers" in _args:
        build_police_officers()
    elif "legacy" in _args:
        build_staff_police_m()
    else:
        build_police_suv()
        build_police_interceptor()
        build_police_helicopter()
        build_staff_police_m()
        build_police_officers()
        print("[blender-police] All Sol Coast Metro Police GLBs generated successfully!")

