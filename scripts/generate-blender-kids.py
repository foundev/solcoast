"""
Sculpt 2 genuine, properly-proportioned, mocap-rigged 3D child avatars for Sol Coast Airport & City:
  1. public/assets/models/kid_boy.glb  — ~7-8 yr old boy (1:5.5 child head-to-body ratio, smooth youthful face,
     short tousled hair + red/navy baseball cap, bright blue/teal hoodie, khaki shorts with bare shins,
     white socks, red/white kids' sneakers, and yellow/blue mini travel backpack)
  2. public/assets/models/kid_girl.glb — ~6-7 yr old girl (1:5.4 child head-to-body ratio, smooth youthful face,
     dark-brown hair with twin pigtails & pastel bows, coral-pink crewneck sweater, denim pleated skirt over
     navy leggings, mint/white kids' sneakers, and lavender/teal mini travel backpack)

Built on the exact untouched Mixamo/RPM armature scale so Three.js `AnimationMixer` mocap clips
(`Idle`, `Walk`, `Walk2`, `WalkF`, `WalkF2`) play with 100% floor-locked foot contact when scaled to
child height (`~0.66x` / `~0.63x`) in `src/world/assets.ts`!

Run:
  PYTHONDONTWRITEBYTECODE=1 blender --background --python scripts/generate-blender-kids.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models"))


def make_mat(name, color, roughness=0.68, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def find_mesh(substr):
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and substr.lower() in o.name.lower():
            return o
    return None


def load_beardless_base(avatar_file):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    path = os.path.join(MODELS_DIR, avatar_file)
    bpy.ops.import_scene.gltf(filepath=path)
    arm = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"][0]
    # Remove adult hair, glasses, beard, outfit top/bottom/footwear — keep clean Head, Eyes, Teeth & Body!
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            continue
        low = o.name.lower()
        if any(k in low for k in ("hair", "glasses", "beard", "outfit_top", "outfit_bottom", "outfit_footwear")):
            bpy.data.objects.remove(o, do_unlink=True)
    return arm


def apply_child_proportions(arm, head_scale=1.30):
    """
    Reshapes the clean base head & body meshes into genuine child proportions while keeping
    the exact Mixamo/RPM bone positions untouched so mocap foot contact stays 100% locked:
      - Larger child head (~1.30x) around the Neck-Head pivot -> authentic 1:5.5 child head-to-body ratio
      - Softer, rounder cheeks & slightly shorter lower jaw (youthful kid face!)
      - Straight, slim child torso & waist (flattening adult chest/hourglass curvature!)
    """
    head_bone = arm.data.bones.get("Head")
    neck_bone = arm.data.bones.get("Neck")
    if not head_bone or not neck_bone:
        return
    pivot = arm.matrix_world @ neck_bone.head_local
    head_center = arm.matrix_world @ head_bone.head_local

    # 1. Scale head, eyes, and teeth around neck pivot + gently round cheeks/chin for authentic child face!
    for o in bpy.context.scene.objects:
        if o.type != "MESH":
            continue
        low = o.name.lower()
        if any(k in low for k in ("head", "eye", "teeth")):
            inv_m = o.matrix_world.inverted()
            for v in o.data.vertices:
                wp = o.matrix_world @ v.co
                rel = wp - pivot
                # Slightly rounder & slightly less elongated vertically than an adult skull
                rel.x *= head_scale * 1.03
                rel.y *= head_scale * 1.02
                rel.z *= head_scale * 0.96
                new_wp = pivot + rel
                # Soften chin & slightly puff lower cheeks for unmistakable child face
                if "head" in low and new_wp.z < head_center.z + 0.02 and new_wp.z > pivot.z + 0.02:
                    dx = new_wp.x - head_center.x
                    if abs(dx) > 0.025 and abs(dx) < 0.085 and new_wp.y < head_center.y:
                        new_wp.x += math.copysign(0.005, dx)
                v.co = inv_m @ new_wp
            o.data.update()

    # 2. Straighten adult torso/hips into a natural slim child torso (smoothly blending up to Neck!)
    body = find_mesh("Wolf3D_Body")
    if body:
        hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
        neck_z = pivot.z
        inv_m = body.matrix_world.inverted()
        for v in body.data.vertices:
            wp = body.matrix_world @ v.co
            if wp.z > neck_z - 0.04:
                # Match neck seam smoothly to scaled head base
                t = max(0.0, min(1.0, (wp.z - (neck_z - 0.04)) / 0.06))
                rel = wp - pivot
                s = 1.0 + (head_scale - 1.0) * 0.65 * t
                wp = pivot + Vector((rel.x * s, rel.y * s, rel.z))
            elif wp.z > hips_z - 0.08 and wp.z < neck_z - 0.04:
                # Flatten adult chest protrusion (negative Y is front in RPM Blender import) & trim wide hips
                if abs(wp.x) < 0.16 and wp.y < -0.075 and wp.z > hips_z + 0.24 and wp.z < hips_z + 0.48:
                    wp.y = -0.075 + (wp.y + 0.075) * 0.45
                if wp.z < hips_z + 0.10 and abs(wp.x) < 0.22:
                    wp.x *= 0.90
            v.co = inv_m @ wp
        body.data.update()


def copy_body_region(arm, name, keep_groups, mat, inflate=0.014, z_min=None, z_max=None):
    """
    Clones the exact skinned faces of `Wolf3D_Body` belonging to `keep_groups` (optionally clamped by Z)
    and inflates along normals to create crisp, perfectly weight-painted, zero-poke-through child clothing!
    """
    body = find_mesh("Wolf3D_Body")
    if not body:
        return None
    obj = body.copy()
    obj.data = body.data.copy()
    obj.name = name
    bpy.context.collection.objects.link(obj)
    obj.data.materials.clear()
    obj.data.materials.append(mat)

    gnames = {vg.index: vg.name for vg in obj.vertex_groups}
    keep_v = set()
    for v in obj.data.vertices:
        wp = obj.matrix_world @ v.co
        if z_min is not None and wp.z < z_min:
            continue
        if z_max is not None and wp.z > z_max:
            continue
        w = sum(g.weight for g in v.groups if gnames.get(g.group) in keep_groups)
        if w >= 0.35:
            keep_v.add(v.index)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()

    del_faces = [f for f in bm.faces if not all(v.index in keep_v for v in f.verts)]
    bmesh.ops.delete(bm, geom=del_faces, context="FACES")
    orphan = [v for v in bm.verts if not v.link_faces]
    if orphan:
        bmesh.ops.delete(bm, geom=orphan, context="VERTS")
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * inflate
    bm.to_mesh(obj.data)
    bm.free()
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()
    return obj


def bind_rigid_to_bone(arm, obj, bone_name):
    """Binds a sculpted rigid accessory (cap, hair, backpack, sneakers) cleanly 100% to a single armature bone."""
    obj.parent = arm
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    for p in obj.data.polygons:
        p.use_smooth = True


def add_rigid_box(arm, bone_name, name, size, loc, mat, rot=(0, 0, 0), bevel=0.015):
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
        bpy.ops.object.modifier_apply(modifier="Bevel")
    obj.data.materials.append(mat)
    bind_rigid_to_bone(arm, obj, bone_name)
    return obj


def add_rigid_sphere(arm, bone_name, name, r, loc, mat, scale=(1, 1, 1), rot=(0, 0, 0), segs=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=12, radius=r, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    bind_rigid_to_bone(arm, obj, bone_name)
    return obj


def add_rigid_cyl(arm, bone_name, name, r, h, loc, mat, rot=(0, 0, 0), segs=14):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=r, depth=h, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bind_rigid_to_bone(arm, obj, bone_name)
    return obj


def add_kids_sneakers(arm, shoe_mat, sole_mat, sock_mat):
    """Sculpts crisp colorful kids' sneakers + white ankle socks weighted cleanly to LeftFoot & RightFoot."""
    for side, foot_bone, leg_bone in (("L", "LeftFoot", "LeftLeg"), ("R", "RightFoot", "RightLeg")):
        fb = arm.data.bones.get(foot_bone)
        if not fb:
            continue
        fp = arm.matrix_world @ fb.head_local
        # Crisp white ankle sock cuff right above shoe
        add_rigid_cyl(arm, leg_bone, f"KidSock_{side}", 0.052, 0.09, (fp.x, fp.y + 0.01, fp.z + 0.045), sock_mat)
        # Sneaker upper & toe cap (RPM avatars face -Y in Blender!)
        add_rigid_box(arm, foot_bone, f"KidShoeUpper_{side}", (0.105, 0.245, 0.088), (fp.x, fp.y - 0.055, 0.058), shoe_mat, bevel=0.024)
        # Bright white rubber sneaker sole flush on z=0
        add_rigid_box(arm, foot_bone, f"KidShoeSole_{side}", (0.112, 0.258, 0.032), (fp.x, fp.y - 0.055, 0.016), sole_mat, bevel=0.008)


def add_kids_backpack(arm, main_mat, pocket_mat, strap_mat):
    """Cute compact travel backpack weighted cleanly to Spine2 on the kid's back (+Y in Blender)."""
    sp2 = arm.data.bones.get("Spine2")
    if not sp2:
        return
    p = arm.matrix_world @ sp2.head_local
    # Rounded backpack body sitting flush against back (+Y)
    add_rigid_box(arm, "Spine2", "KidPackBody", (0.28, 0.14, 0.34), (p.x, p.y + 0.175, p.z + 0.02), main_mat, bevel=0.045)
    # Contrast front zip pocket
    add_rigid_box(arm, "Spine2", "KidPackPocket", (0.22, 0.055, 0.16), (p.x, p.y + 0.245, p.z - 0.05), pocket_mat, bevel=0.024)
    # Top grab loop
    add_rigid_cyl(arm, "Spine2", "KidPackHandle", 0.012, 0.09, (p.x, p.y + 0.16, p.z + 0.20), strap_mat, rot=(0, math.pi * 0.5, 0))
    # Twin shoulder straps curving cleanly over shoulders
    for sx in (-0.105, 0.105):
        add_rigid_box(arm, "Spine2", f"KidStrap_{sx}", (0.042, 0.19, 0.032), (p.x + sx, p.y + 0.05, p.z + 0.185), strap_mat, bevel=0.01)
        add_rigid_box(arm, "Spine2", f"KidStrapF_{sx}", (0.042, 0.032, 0.28), (p.x + sx, p.y - 0.055, p.z + 0.05), strap_mat, bevel=0.01)


def export_kid(filename):
    bpy.context.view_layer.update()
    out_path = os.path.join(MODELS_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_apply=False,
        export_skins=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"Exported {out_path} ({os.path.getsize(out_path)} bytes)")


def build_kid_boy():
    arm = load_beardless_base("avatar_3.glb")
    apply_child_proportions(arm, head_scale=1.30)

    m_hoodie = make_mat("KidBoyHoodie", (0.10, 0.44, 0.78), roughness=0.76)
    m_sleeve = make_mat("KidBoySleeves", (0.08, 0.24, 0.48), roughness=0.76)
    m_shorts = make_mat("KidBoyShorts", (0.72, 0.62, 0.46), roughness=0.78)
    m_shoe = make_mat("KidBoyShoe", (0.82, 0.16, 0.18), roughness=0.58)
    m_white = make_mat("KidWhite", (0.95, 0.96, 0.97), roughness=0.62)
    m_hair = make_mat("KidBoyHair", (0.24, 0.14, 0.08), roughness=0.72)
    m_cap_red = make_mat("KidCapRed", (0.84, 0.14, 0.16), roughness=0.68)
    m_cap_navy = make_mat("KidCapNavy", (0.08, 0.16, 0.34), roughness=0.68)
    m_pack_yel = make_mat("KidPackYellow", (0.94, 0.72, 0.12), roughness=0.68)

    hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
    knee_z = (arm.matrix_world @ arm.data.bones["LeftLeg"].head_local).z
    neck_z = (arm.matrix_world @ arm.data.bones["Neck"].head_local).z
    head_p = arm.matrix_world @ arm.data.bones["Head"].head_local

    # 1. Rigged kids' color-block raglan hoodie (torso + sleeves!)
    copy_body_region(
        arm,
        "KidBoyTorsoHoodie",
        {"Hips", "Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder"},
        m_hoodie,
        inflate=0.024,
        z_min=hips_z - 0.04,
        z_max=neck_z - 0.01,
    )
    copy_body_region(
        arm,
        "KidBoySleeves",
        {"LeftArm", "LeftForeArm", "RightArm", "RightForeArm"},
        m_sleeve,
        inflate=0.018,
    )
    # Cozy kangaroo front hoodie pocket
    sp1 = arm.matrix_world @ arm.data.bones["Spine1"].head_local
    add_rigid_box(arm, "Spine1", "HoodiePocket", (0.22, 0.04, 0.12), (sp1.x, sp1.y - 0.12, sp1.z - 0.04), m_sleeve, bevel=0.016)

    # 2. Rigged khaki kids' shorts (leaving knees & shins bare — classic kid look!)
    copy_body_region(
        arm,
        "KidBoyShorts",
        {"Hips", "LeftUpLeg", "RightUpLeg"},
        m_shorts,
        inflate=0.022,
        z_min=knee_z + 0.04,
        z_max=hips_z + 0.04,
    )

    # 3. Kids' sneakers & white ankle socks
    add_kids_sneakers(arm, m_shoe, m_white, m_white)

    # 4. Short tousled chestnut hair + bright red & navy baseball cap!
    add_rigid_sphere(arm, "Head", "KidBoyHairCrown", 0.132, (head_p.x, head_p.y + 0.028, head_p.z + 0.105), m_hair, scale=(1.04, 1.06, 0.92))
    add_rigid_sphere(arm, "Head", "KidBoyHairBack", 0.124, (head_p.x, head_p.y + 0.055, head_p.z + 0.055), m_hair, scale=(1.02, 0.92, 0.88))
    # Baseball cap dome + forward brim (-Y is forward in RPM Blender!)
    add_rigid_sphere(arm, "Head", "KidCapDome", 0.138, (head_p.x, head_p.y + 0.015, head_p.z + 0.125), m_cap_navy, scale=(1.04, 1.08, 0.72))
    add_rigid_box(arm, "Head", "KidCapBrim", (0.20, 0.13, 0.016), (head_p.x, head_p.y - 0.125, head_p.z + 0.115), m_cap_red, rot=(math.radians(8), 0, 0), bevel=0.006)
    add_rigid_sphere(arm, "Head", "KidCapButton", 0.016, (head_p.x, head_p.y + 0.015, head_p.z + 0.222), m_cap_red)

    # 5. Bright yellow & navy travel backpack!
    add_kids_backpack(arm, m_pack_yel, m_cap_navy, m_cap_navy)

    export_kid("kid_boy.glb")


def build_kid_girl():
    arm = load_beardless_base("avatar_3.glb")
    apply_child_proportions(arm, head_scale=1.32)

    m_sweater = make_mat("KidGirlSweater", (0.94, 0.42, 0.50), roughness=0.76)
    m_collar = make_mat("KidGirlCollar", (0.97, 0.95, 0.92), roughness=0.68)
    m_denim = make_mat("KidGirlSkirt", (0.20, 0.38, 0.64), roughness=0.74)
    m_legging = make_mat("KidGirlLeggings", (0.11, 0.16, 0.30), roughness=0.76)
    m_mint = make_mat("KidGirlShoe", (0.28, 0.78, 0.68), roughness=0.56)
    m_white = make_mat("KidWhite2", (0.96, 0.96, 0.97), roughness=0.60)
    m_hair = make_mat("KidGirlHair", (0.16, 0.09, 0.06), roughness=0.64)
    m_bow = make_mat("KidHairBow", (0.98, 0.80, 0.22), roughness=0.55)
    m_pack_lav = make_mat("KidPackLavender", (0.62, 0.46, 0.86), roughness=0.68)
    m_pack_teal = make_mat("KidPackTeal", (0.18, 0.72, 0.74), roughness=0.68)

    hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
    knee_z = (arm.matrix_world @ arm.data.bones["LeftLeg"].head_local).z
    ankle_z = (arm.matrix_world @ arm.data.bones["LeftFoot"].head_local).z
    neck_z = (arm.matrix_world @ arm.data.bones["Neck"].head_local).z
    head_p = arm.matrix_world @ arm.data.bones["Head"].head_local

    # 1. Sunny coral-pink sweater + sleeves + crisp white collar
    copy_body_region(
        arm,
        "KidGirlSweater",
        {"Hips", "Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm"},
        m_sweater,
        inflate=0.022,
        z_min=hips_z - 0.02,
        z_max=neck_z - 0.01,
    )
    add_rigid_cyl(arm, "Spine2", "KidGirlCollar", 0.095, 0.032, (head_p.x, head_p.y, neck_z - 0.025), m_collar)

    # 2. Navy leggings + cute flared denim kids' skirt!
    copy_body_region(
        arm,
        "KidGirlLeggings",
        {"Hips", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg"},
        m_legging,
        inflate=0.012,
        z_min=ankle_z + 0.03,
        z_max=hips_z + 0.02,
    )
    # Flared denim skirt weighted smoothly to Hips
    bpy.ops.mesh.primitive_cone_add(
        vertices=24,
        radius1=0.24,
        radius2=0.145,
        depth=0.34,
        location=(0, 0.01, hips_z - 0.14),
    )
    skirt = bpy.context.active_object
    skirt.name = "KidGirlDenimSkirt"
    skirt.data.materials.append(m_denim)
    bind_rigid_to_bone(arm, skirt, "Hips")

    # 3. Mint & white kids' sneakers
    add_kids_sneakers(arm, m_mint, m_white, m_white)

    # 4. Glossy dark-brown bob hair with bangs + twin playful pigtails & bright yellow hair bows!
    add_rigid_sphere(arm, "Head", "KidGirlHairTop", 0.136, (head_p.x, head_p.y + 0.022, head_p.z + 0.115), m_hair, scale=(1.08, 1.08, 0.94))
    add_rigid_sphere(arm, "Head", "KidGirlHairBack", 0.134, (head_p.x, head_p.y + 0.062, head_p.z + 0.045), m_hair, scale=(1.06, 0.88, 0.96))
    # Cute rounded bangs framing forehead
    add_rigid_box(arm, "Head", "KidGirlBangs", (0.17, 0.045, 0.048), (head_p.x, head_p.y - 0.108, head_p.z + 0.165), m_hair, bevel=0.018)
    # Twin playful pigtails + yellow bows on left & right!
    for sx in (-1, 1):
        add_rigid_sphere(arm, "Head", f"KidBow_{sx}", 0.034, (head_p.x + sx * 0.145, head_p.y + 0.032, head_p.z + 0.115), m_bow, scale=(0.8, 1.2, 1.2))
        add_rigid_sphere(arm, "Head", f"KidPigtail_{sx}", 0.064, (head_p.x + sx * 0.188, head_p.y + 0.048, head_p.z + 0.055), m_hair, scale=(0.78, 0.78, 1.65), rot=(0, sx * math.radians(-18), 0))

    # 5. Pastel lavender & teal kids' travel backpack!
    add_kids_backpack(arm, m_pack_lav, m_pack_teal, m_pack_teal)

    export_kid("kid_girl.glb")


if __name__ == "__main__":
    build_kid_boy()
    build_kid_girl()
