"""
Procedural Headless Blender Generator for 25 Distinct, Properly-Proportioned,
Mocap-Rigged 3D Child Avatars (`public/assets/models/kid_01.glb` .. `kid_25.glb`).

Covers toddlers (3-4 yr), young kids (5-8 yr), and preteens (9-12 yr) with:
  - Authentic child head-to-body ratios (1:4.8 toddlers -> 1:5.5 kids -> 1:6.2 preteens)
  - 6 natural multi-ethnicity skin tones baked cleanly onto lightweight 256x256 JPEG textures
  - 14 distinct sculpted hairstyles & headwear (caps, pigtails, afro puffs, ponytails,
    top buns, curly mops, bobs, buzz/fades, headphones, beanies, sun hats, bucket hats, braids)
  - 12 distinct skinned outfits (hoodies, sundresses, overalls, basketball/soccer kits,
    varsity jackets, denim jackets, sweaters + skirts, resort shirts, raincoats, jumpers)
  - Varied footwear (sneakers, sandals, rain boots) & accessories (backpacks, plush ear packs,
    crossbody bags, kids' glasses, sunglasses)

Built on the untouched Mixamo/RPM armature scale so Three.js `AnimationMixer` mocap clips
(`Idle`, `Walk`, `Walk2`, `WalkF`, `WalkF2`, `Run`) keep feet 100% floor-locked at y = 0.

Run:
  PYTHONDONTWRITEBYTECODE=1 blender --background --python scripts/generate-blender-kids.py
  node scripts/compress-props.mjs public/assets/models/kid_*.glb
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models"))

# Skin tone transfer presets (RGB multipliers + subtle gamma on avatar_3.glb's warm-light base skin)
SKIN_PRESETS = {
    "fair":       ((1.06, 1.01, 0.99), 0.92),
    "light_warm": ((1.00, 0.97, 0.94), 1.00),
    "olive":      ((0.92, 0.85, 0.74), 1.08),
    "golden_tan": ((0.84, 0.72, 0.58), 1.18),
    "warm_brown": ((0.62, 0.46, 0.34), 1.32),
    "deep_brown": ((0.40, 0.28, 0.21), 1.48),
}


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


def optimize_and_tint_skin(skin_key):
    """
    Removes heavy normal maps on child skin, downscales remaining textures to crisp 256x256
    (128x128 for eyes), and applies natural multi-ethnicity skin tone transfer directly to
    Wolf3D_Skin & Wolf3D_Body diffuse textures so each GLB stays ~65-95 KB!
    """
    mult, gamma = SKIN_PRESETS.get(skin_key, ((1.0, 1.0, 1.0), 1.0))
    skin_images = set()

    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        low = mat.name.lower()
        is_skin_mat = "skin" in low or "body" in low
        # Remove unnecessary normal maps on smooth child skin to save ~150 KB per GLB
        if is_skin_mat:
            for link in list(mat.node_tree.links):
                if link.to_socket.name == "Normal":
                    mat.node_tree.links.remove(link)
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf:
                bsdf.inputs["Roughness"].default_value = 0.62
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image:
                    # Only tint base color images, not normal maps
                    if any(l.to_socket.name == "Base Color" for l in node.outputs[0].links):
                        skin_images.add(node.image)

    bpy.ops.outliner.orphans_purge(do_recursive=True)

    for img in list(bpy.data.images):
        if img.users == 0:
            bpy.data.images.remove(img)
            continue
        w, h = img.size[0], img.size[1]
        if w == 0 or h == 0:
            continue
        is_skin = img in skin_images
        target = 256 if is_skin else 128
        if w > target or h > target:
            img.scale(target, target)
        if is_skin and (mult != (1.0, 1.0, 1.0) or gamma != 1.0):
            px = list(img.pixels[:])
            mr, mg, mb = mult
            for i in range(0, len(px), 4):
                r = max(0.0, min(1.0, px[i]))
                g = max(0.0, min(1.0, px[i + 1]))
                b = max(0.0, min(1.0, px[i + 2]))
                px[i] = max(0.0, min(1.0, (r ** gamma) * mr))
                px[i + 1] = max(0.0, min(1.0, (g ** gamma) * mg))
                px[i + 2] = max(0.0, min(1.0, (b ** gamma) * mb))
            img.pixels[:] = px
            img.update()
        img.pack()


def load_beardless_base(avatar_file="avatar_3.glb"):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    path = os.path.join(MODELS_DIR, avatar_file)
    bpy.ops.import_scene.gltf(filepath=path)
    arm = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"][0]
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            continue
        low = o.name.lower()
        if any(
            k in low
            for k in (
                "hair",
                "glasses",
                "beard",
                "teeth",
                "icosphere",
                "outfit_bottom",
                "outfit_footwear",
            )
        ):
            bpy.data.objects.remove(o, do_unlink=True)
    return arm


def apply_child_proportions(arm, head_scale=1.30, chubbiness=0.0):
    head_bone = arm.data.bones.get("Head")
    neck_bone = arm.data.bones.get("Neck")
    if not head_bone or not neck_bone:
        return
    pivot = arm.matrix_world @ neck_bone.head_local
    head_center = arm.matrix_world @ head_bone.head_local

    for o in bpy.context.scene.objects:
        if o.type != "MESH":
            continue
        low = o.name.lower()
        if any(k in low for k in ("head", "eye")):
            inv_m = o.matrix_world.inverted()
            for v in o.data.vertices:
                wp = o.matrix_world @ v.co
                rel = wp - pivot
                rel.x *= head_scale * (1.03 + chubbiness * 0.04)
                rel.y *= head_scale * (1.02 + chubbiness * 0.03)
                rel.z *= head_scale * 0.96
                new_wp = pivot + rel
                if "head" in low and new_wp.z < head_center.z + 0.02 and new_wp.z > pivot.z + 0.02:
                    dx = new_wp.x - head_center.x
                    if 0.025 < abs(dx) < 0.088 and new_wp.y < head_center.y:
                        new_wp.x += math.copysign(0.005 + chubbiness * 0.004, dx)
                v.co = inv_m @ new_wp
            o.data.update()

    body = find_mesh("Wolf3D_Body")
    if body:
        hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
        neck_z = pivot.z
        inv_m = body.matrix_world.inverted()
        for v in body.data.vertices:
            wp = body.matrix_world @ v.co
            if wp.z > neck_z - 0.04:
                t = max(0.0, min(1.0, (wp.z - (neck_z - 0.04)) / 0.06))
                rel = wp - pivot
                s = 1.0 + (head_scale - 1.0) * 0.65 * t
                wp = pivot + Vector((rel.x * s, rel.y * s, rel.z))
            elif hips_z - 0.08 < wp.z < neck_z - 0.04:
                if abs(wp.x) < 0.16 and wp.y < -0.075 and hips_z + 0.24 < wp.z < hips_z + 0.48:
                    wp.y = -0.075 + (wp.y + 0.075) * 0.45
                if wp.z < hips_z + 0.10 and abs(wp.x) < 0.22:
                    wp.x *= 0.90 + chubbiness * 0.06
            v.co = inv_m @ wp
        body.data.update()


def copy_body_region(arm, name, keep_groups, mat, inflate=0.014, z_min=None, z_max=None, src_name="Wolf3D_Body"):
    body = find_mesh(src_name)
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
        if w >= 0.25:
            keep_v.add(v.index)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    # BMVert objects are stable across deletions (raw .index gets renumbered!)
    keep_bm = {bm.verts[i] for i in keep_v if i < len(bm.verts)}

    # Clean-cut the region boundaries first: delete verts outside the Z range so
    # hems/collars end in a clean zigzag instead of spiky partial faces.
    if z_min is not None or z_max is not None:
        mw = obj.matrix_world
        out_verts = [
            v for v in bm.verts
            if (z_min is not None and (mw @ v.co).z < z_min)
            or (z_max is not None and (mw @ v.co).z > z_max)
        ]
        if out_verts:
            bmesh.ops.delete(bm, geom=out_verts, context="VERTS")
            bm.verts.ensure_lookup_table()
            bm.faces.ensure_lookup_table()

    # Majority-kept faces only: all-verts deletion erodes panels into holes.
    del_faces = [
        f for f in bm.faces
        if sum(1 for v in f.verts if v in keep_bm) * 2 < len(f.verts)
    ]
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


def add_rigid_sphere(arm, bone_name, name, r, loc, mat, scale=(1, 1, 1), rot=(0, 0, 0), segs=14):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=10, radius=r, location=loc, rotation=rot)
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


def add_rigid_cone(arm, bone_name, name, r1, r2, depth, loc, mat, rot=(0, 0, 0), segs=20):
    bpy.ops.mesh.primitive_cone_add(vertices=segs, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bind_rigid_to_bone(arm, obj, bone_name)
    return obj


def add_footwear(arm, style, shoe_mat, sole_mat, sock_mat):
    for side, foot_bone, leg_bone in (("L", "LeftFoot", "LeftLeg"), ("R", "RightFoot", "RightLeg")):
        fb = arm.data.bones.get(foot_bone)
        if not fb:
            continue
        fp = arm.matrix_world @ fb.head_local
        if style == "boots":
            add_rigid_cyl(arm, leg_bone, f"KidBootShaft_{side}", 0.068, 0.24, (fp.x, fp.y + 0.005, fp.z + 0.12), shoe_mat)
            add_rigid_box(arm, foot_bone, f"KidBootFoot_{side}", (0.112, 0.255, 0.095), (fp.x, fp.y - 0.055, 0.06), shoe_mat, bevel=0.025)
            add_rigid_box(arm, foot_bone, f"KidBootSole_{side}", (0.118, 0.265, 0.032), (fp.x, fp.y - 0.055, 0.016), sole_mat, bevel=0.008)
        elif style == "sandals":
            add_rigid_box(arm, foot_bone, f"KidSandalSole_{side}", (0.106, 0.248, 0.026), (fp.x, fp.y - 0.052, 0.013), sole_mat, bevel=0.008)
            add_rigid_box(arm, foot_bone, f"KidSandalStrapF_{side}", (0.108, 0.055, 0.038), (fp.x, fp.y - 0.115, 0.044), shoe_mat, bevel=0.008)
            add_rigid_box(arm, foot_bone, f"KidSandalStrapB_{side}", (0.105, 0.042, 0.036), (fp.x, fp.y - 0.015, 0.058), shoe_mat, bevel=0.008)
        elif style == "high_socks":
            add_rigid_cyl(arm, leg_bone, f"KidHighSock_{side}", 0.056, 0.22, (fp.x, fp.y + 0.01, fp.z + 0.105), sock_mat)
            add_rigid_box(arm, foot_bone, f"KidShoeUpper_{side}", (0.106, 0.248, 0.088), (fp.x, fp.y - 0.055, 0.058), shoe_mat, bevel=0.024)
            add_rigid_box(arm, foot_bone, f"KidShoeSole_{side}", (0.112, 0.258, 0.032), (fp.x, fp.y - 0.055, 0.016), sole_mat, bevel=0.008)
        else:
            add_rigid_cyl(arm, leg_bone, f"KidSock_{side}", 0.052, 0.09, (fp.x, fp.y + 0.01, fp.z + 0.045), sock_mat)
            add_rigid_box(arm, foot_bone, f"KidShoeUpper_{side}", (0.105, 0.245, 0.088), (fp.x, fp.y - 0.055, 0.058), shoe_mat, bevel=0.024)
            add_rigid_box(arm, foot_bone, f"KidShoeSole_{side}", (0.112, 0.258, 0.032), (fp.x, fp.y - 0.055, 0.016), sole_mat, bevel=0.008)


def add_accessory(arm, kind, acc_mat, trim_mat, strap_mat, head_scale):
    sp2 = arm.data.bones.get("Spine2")
    head_b = arm.data.bones.get("Head")
    if kind in ("backpack", "plush_pack") and sp2:
        p = arm.matrix_world @ sp2.head_local
        add_rigid_box(arm, "Spine2", "KidPackBody", (0.27, 0.135, 0.33), (p.x, p.y + 0.172, p.z + 0.02), acc_mat, bevel=0.042)
        add_rigid_box(arm, "Spine2", "KidPackPocket", (0.21, 0.052, 0.155), (p.x, p.y + 0.242, p.z - 0.05), trim_mat, bevel=0.022)
        add_rigid_cyl(arm, "Spine2", "KidPackHandle", 0.012, 0.085, (p.x, p.y + 0.16, p.z + 0.195), strap_mat, rot=(0, math.pi * 0.5, 0))
        for sx in (-0.102, 0.102):
            add_rigid_box(arm, "Spine2", f"KidStrap_{sx}", (0.04, 0.185, 0.03), (p.x + sx, p.y + 0.05, p.z + 0.18), strap_mat, bevel=0.008)
            add_rigid_box(arm, "Spine2", f"KidStrapF_{sx}", (0.04, 0.03, 0.27), (p.x + sx, p.y - 0.055, p.z + 0.05), strap_mat, bevel=0.008)
        if kind == "plush_pack":
            # Cute bunny/bear ears sticking up from backpack!
            for sx in (-0.075, 0.075):
                add_rigid_sphere(arm, "Spine2", f"KidPackEar_{sx}", 0.048, (p.x + sx, p.y + 0.175, p.z + 0.245), acc_mat, scale=(0.65, 0.45, 1.85))
    elif kind == "crossbody" and sp2:
        p = arm.matrix_world @ sp2.head_local
        hips_p = arm.matrix_world @ arm.data.bones["Hips"].head_local
        add_rigid_box(arm, "Spine1", "KidCrossStrap", (0.035, 0.24, 0.54), (p.x, p.y, p.z - 0.05), strap_mat, rot=(0, math.radians(34), 0), bevel=0.008)
        add_rigid_box(arm, "Hips", "KidCrossBag", (0.09, 0.17, 0.18), (hips_p.x + 0.185, hips_p.y + 0.02, hips_p.z - 0.04), acc_mat, bevel=0.024)
    elif kind == "glasses" and head_b:
        hp = arm.matrix_world @ head_b.head_local
        s = head_scale / 1.30
        m_frame = make_mat("KidGlassesFrame", (0.12, 0.14, 0.18), roughness=0.35, metallic=0.2)
        m_lens = make_mat("KidGlassesLens", (0.78, 0.88, 0.94), roughness=0.08, metallic=0.1)
        for sx in (-0.046 * s, 0.046 * s):
            add_rigid_box(arm, "Head", f"KidGlassRim_{sx}", (0.068 * s, 0.016 * s, 0.048 * s), (hp.x + sx, hp.y - 0.132 * s, hp.z + 0.042 * s), m_frame, bevel=0.006)
            add_rigid_box(arm, "Head", f"KidGlassLens_{sx}", (0.056 * s, 0.018 * s, 0.036 * s), (hp.x + sx, hp.y - 0.133 * s, hp.z + 0.042 * s), m_lens, bevel=0.004)
        add_rigid_box(arm, "Head", "KidGlassBridge", (0.032 * s, 0.014 * s, 0.012 * s), (hp.x, hp.y - 0.132 * s, hp.z + 0.048 * s), m_frame, bevel=0.003)
    elif kind == "sunglasses" and head_b:
        hp = arm.matrix_world @ head_b.head_local
        s = head_scale / 1.30
        m_dark = make_mat("KidSunLens", (0.06, 0.07, 0.10), roughness=0.12, metallic=0.35)
        for sx in (-0.048 * s, 0.048 * s):
            add_rigid_box(arm, "Head", f"KidSunRim_{sx}", (0.074 * s, 0.016 * s, 0.046 * s), (hp.x + sx, hp.y - 0.134 * s, hp.z + 0.042 * s), acc_mat, bevel=0.007)
            add_rigid_box(arm, "Head", f"KidSunGlass_{sx}", (0.062 * s, 0.019 * s, 0.034 * s), (hp.x + sx, hp.y - 0.136 * s, hp.z + 0.042 * s), m_dark, bevel=0.005)


def add_hair_and_headwear(arm, style, hair_mat, accent_mat, accent2_mat, head_scale):
    hp = arm.matrix_world @ arm.data.bones["Head"].head_local
    s = head_scale / 1.30

    if style == "cap_forward":
        add_rigid_sphere(arm, "Head", "KidHairBack", 0.130 * s, (hp.x, hp.y + 0.025 * s, hp.z + 0.095 * s), hair_mat, scale=(1.04, 1.06, 0.86))
        add_rigid_sphere(arm, "Head", "KidHairBangs", 0.088 * s, (hp.x, hp.y - 0.072 * s, hp.z + 0.128 * s), hair_mat, scale=(1.32, 0.52, 0.44))
        add_rigid_sphere(arm, "Head", "KidCapDome", 0.134 * s, (hp.x, hp.y + 0.008 * s, hp.z + 0.136 * s), accent_mat, scale=(1.04, 1.08, 0.78))
        add_rigid_box(arm, "Head", "KidCapBrim", (0.195 * s, 0.145 * s, 0.018 * s), (hp.x, hp.y - 0.142 * s, hp.z + 0.118 * s), accent2_mat, rot=(math.radians(8), 0, 0), bevel=0.008)
    elif style == "cap_backward":
        add_rigid_sphere(arm, "Head", "KidHairBase", 0.132 * s, (hp.x, hp.y + 0.018 * s, hp.z + 0.102 * s), hair_mat, scale=(1.04, 1.06, 0.88))
        add_rigid_sphere(arm, "Head", "KidHairFrontTuft", 0.075 * s, (hp.x, hp.y - 0.085 * s, hp.z + 0.125 * s), hair_mat, scale=(1.35, 0.55, 0.52))
        add_rigid_sphere(arm, "Head", "KidCapBackDome", 0.135 * s, (hp.x, hp.y + 0.012 * s, hp.z + 0.140 * s), accent_mat, scale=(1.04, 1.08, 0.76))
        add_rigid_box(arm, "Head", "KidCapBackBrim", (0.185 * s, 0.135 * s, 0.018 * s), (hp.x, hp.y + 0.145 * s, hp.z + 0.115 * s), accent2_mat, rot=(math.radians(-10), 0, 0), bevel=0.008)
    elif style == "pigtails_bows":
        add_rigid_sphere(arm, "Head", "KidHairCap", 0.135 * s, (hp.x, hp.y + 0.02 * s, hp.z + 0.112 * s), hair_mat, scale=(1.04, 1.06, 0.90))
        add_rigid_sphere(arm, "Head", "KidHairBangs", 0.090 * s, (hp.x, hp.y - 0.068 * s, hp.z + 0.134 * s), hair_mat, scale=(1.36, 0.58, 0.52))
        for sx in (-1.0, 1.0):
            add_rigid_sphere(arm, "Head", f"KidPigtail_{sx}", 0.072 * s, (hp.x + sx * 0.168 * s, hp.y + 0.045 * s, hp.z + 0.085 * s), hair_mat, scale=(0.82, 0.88, 1.72), rot=(0, sx * math.radians(16), 0))
            add_rigid_box(arm, "Head", f"KidBow_{sx}", (0.068 * s, 0.028 * s, 0.036 * s), (hp.x + sx * 0.145 * s, hp.y + 0.015 * s, hp.z + 0.165 * s), accent_mat, rot=(0, sx * math.radians(22), 0), bevel=0.01)
    elif style == "afro_puffs":
        add_rigid_sphere(arm, "Head", "KidAfroBase", 0.138 * s, (hp.x, hp.y + 0.018 * s, hp.z + 0.112 * s), hair_mat, scale=(1.06, 1.08, 0.92))
        for sx in (-1.0, 1.0):
            add_rigid_sphere(arm, "Head", f"KidPuff_{sx}", 0.095 * s, (hp.x + sx * 0.135 * s, hp.y + 0.022 * s, hp.z + 0.215 * s), hair_mat, scale=(1.05, 1.05, 1.02))
        add_rigid_cyl(arm, "Head", "KidHeadband", 0.138 * s, 0.026 * s, (hp.x, hp.y + 0.008 * s, hp.z + 0.132 * s), accent_mat, rot=(math.radians(18), 0, 0))
    elif style == "high_ponytail":
        add_rigid_sphere(arm, "Head", "KidPonyBase", 0.132 * s, (hp.x, hp.y + 0.022 * s, hp.z + 0.112 * s), hair_mat, scale=(1.04, 1.06, 0.90))
        add_rigid_sphere(arm, "Head", "KidPonyScrunchie", 0.034 * s, (hp.x, hp.y + 0.128 * s, hp.z + 0.172 * s), accent_mat)
        add_rigid_sphere(arm, "Head", "KidPonyTail", 0.072 * s, (hp.x, hp.y + 0.182 * s, hp.z + 0.068 * s), hair_mat, scale=(0.76, 0.85, 2.08), rot=(math.radians(-16), 0, 0))
    elif style == "top_bun_bow":
        add_rigid_sphere(arm, "Head", "KidBunBase", 0.136 * s, (hp.x, hp.y + 0.020 * s, hp.z + 0.114 * s), hair_mat, scale=(1.05, 1.06, 0.90))
        add_rigid_sphere(arm, "Head", "KidTopBun", 0.070 * s, (hp.x, hp.y + 0.028 * s, hp.z + 0.238 * s), hair_mat)
        add_rigid_box(arm, "Head", "KidBunBow", (0.105 * s, 0.032 * s, 0.044 * s), (hp.x, hp.y - 0.040 * s, hp.z + 0.222 * s), accent_mat, bevel=0.012)
    elif style == "curly_mop":
        add_rigid_sphere(arm, "Head", "KidCurlyBase", 0.138 * s, (hp.x, hp.y + 0.016 * s, hp.z + 0.118 * s), hair_mat, scale=(1.06, 1.08, 0.94))
        for cx, cy, cz, r in (
            (-0.075, -0.055, 0.185, 0.062),
            (0.0, -0.072, 0.198, 0.066),
            (0.075, -0.055, 0.185, 0.062),
            (-0.105, 0.03, 0.165, 0.064),
            (0.105, 0.03, 0.165, 0.064),
            (0.0, 0.095, 0.195, 0.072),
            (-0.05, 0.11, 0.135, 0.062),
            (0.05, 0.11, 0.135, 0.062),
        ):
            add_rigid_sphere(arm, "Head", f"KidCurl_{cx}_{cy}", r * s, (hp.x + cx * s, hp.y + cy * s, hp.z + cz * s), hair_mat, segs=10)
    elif style == "bob_cut":
        add_rigid_sphere(arm, "Head", "KidBobCrown", 0.138 * s, (hp.x, hp.y + 0.018 * s, hp.z + 0.115 * s), hair_mat, scale=(1.06, 1.08, 0.92))
        add_rigid_sphere(arm, "Head", "KidBobBangs", 0.092 * s, (hp.x, hp.y - 0.070 * s, hp.z + 0.135 * s), hair_mat, scale=(1.38, 0.56, 0.48))
        for sx in (-1.0, 1.0):
            add_rigid_sphere(arm, "Head", f"KidBobSide_{sx}", 0.066 * s, (hp.x + sx * 0.120 * s, hp.y + 0.025 * s, hp.z + 0.042 * s), hair_mat, scale=(0.68, 1.15, 1.65))
        add_rigid_sphere(arm, "Head", "KidBobBack", 0.118 * s, (hp.x, hp.y + 0.078 * s, hp.z + 0.032 * s), hair_mat, scale=(1.12, 0.72, 1.18))
    elif style == "buzz_fade":
        add_rigid_sphere(arm, "Head", "KidBuzz", 0.128 * s, (hp.x, hp.y + 0.018 * s, hp.z + 0.112 * s), hair_mat, scale=(1.02, 1.04, 0.88))
        add_rigid_sphere(arm, "Head", "KidBuzzTop", 0.108 * s, (hp.x, hp.y - 0.010 * s, hp.z + 0.165 * s), hair_mat, scale=(1.04, 1.08, 0.52))
    elif style == "skater_headphones":
        add_rigid_sphere(arm, "Head", "KidSkaterHair", 0.136 * s, (hp.x, hp.y + 0.015 * s, hp.z + 0.114 * s), hair_mat, scale=(1.08, 1.10, 0.90))
        add_rigid_sphere(arm, "Head", "KidSkaterFringe", 0.092 * s, (hp.x + 0.025 * s, hp.y - 0.076 * s, hp.z + 0.138 * s), hair_mat, scale=(1.38, 0.62, 0.52), rot=(0, 0, math.radians(-14)))
        for sx in (-1.0, 1.0):
            add_rigid_cyl(arm, "Head", f"KidHpCup_{sx}", 0.048 * s, 0.036 * s, (hp.x + sx * 0.138 * s, hp.y + 0.005 * s, hp.z + 0.048 * s), accent_mat, rot=(0, math.pi * 0.5, 0))
            add_rigid_box(arm, "Head", f"KidHpArm_{sx}", (0.020 * s, 0.030 * s, 0.165 * s), (hp.x + sx * 0.135 * s, hp.y + 0.005 * s, hp.z + 0.140 * s), accent2_mat, bevel=0.005)
        add_rigid_box(arm, "Head", "KidHpBand", (0.275 * s, 0.034 * s, 0.024 * s), (hp.x, hp.y + 0.005 * s, hp.z + 0.228 * s), accent_mat, bevel=0.008)
    elif style == "beanie":
        add_rigid_sphere(arm, "Head", "KidBeanieHair", 0.130 * s, (hp.x, hp.y + 0.024 * s, hp.z + 0.088 * s), hair_mat, scale=(1.04, 1.06, 0.82))
        add_rigid_sphere(arm, "Head", "KidBeanieDome", 0.140 * s, (hp.x, hp.y + 0.010 * s, hp.z + 0.145 * s), accent_mat, scale=(1.04, 1.06, 0.92))
        add_rigid_cyl(arm, "Head", "KidBeanieCuff", 0.142 * s, 0.048 * s, (hp.x, hp.y + 0.008 * s, hp.z + 0.125 * s), accent2_mat, rot=(math.radians(8), 0, 0))
        add_rigid_sphere(arm, "Head", "KidBeaniePom", 0.044 * s, (hp.x, hp.y + 0.022 * s, hp.z + 0.268 * s), accent2_mat)
    elif style == "sun_hat":
        add_rigid_sphere(arm, "Head", "KidSunHair", 0.132 * s, (hp.x, hp.y + 0.026 * s, hp.z + 0.082 * s), hair_mat, scale=(1.05, 1.06, 0.88))
        add_rigid_cyl(arm, "Head", "KidSunBrim", 0.245 * s, 0.016 * s, (hp.x, hp.y + 0.005 * s, hp.z + 0.142 * s), accent_mat, rot=(math.radians(6), 0, 0), segs=22)
        add_rigid_cyl(arm, "Head", "KidSunCrown", 0.134 * s, 0.105 * s, (hp.x, hp.y + 0.008 * s, hp.z + 0.195 * s), accent_mat, rot=(math.radians(6), 0, 0), segs=18)
        add_rigid_cyl(arm, "Head", "KidSunRibbon", 0.138 * s, 0.028 * s, (hp.x, hp.y + 0.008 * s, hp.z + 0.160 * s), accent2_mat, rot=(math.radians(6), 0, 0), segs=18)
    elif style == "bucket_hat":
        add_rigid_sphere(arm, "Head", "KidBucketHair", 0.130 * s, (hp.x, hp.y + 0.022 * s, hp.z + 0.092 * s), hair_mat, scale=(1.04, 1.06, 0.84))
        add_rigid_cone(arm, "Head", "KidBucketBrim", 0.195 * s, 0.138 * s, 0.055 * s, (hp.x, hp.y + 0.006 * s, hp.z + 0.132 * s), accent_mat, rot=(math.radians(6), 0, 0))
        add_rigid_cyl(arm, "Head", "KidBucketCrown", 0.136 * s, 0.092 * s, (hp.x, hp.y + 0.010 * s, hp.z + 0.190 * s), accent_mat, rot=(math.radians(6), 0, 0))
    elif style == "twin_braids":
        add_rigid_sphere(arm, "Head", "KidBraidCrown", 0.134 * s, (hp.x, hp.y + 0.018 * s, hp.z + 0.114 * s), hair_mat, scale=(1.05, 1.07, 0.90))
        for sx in (-1.0, 1.0):
            for bi in range(4):
                bz = 0.068 - bi * 0.048
                add_rigid_sphere(arm, "Head", f"KidBraid_{sx}_{bi}", (0.036 - bi * 0.003) * s, (hp.x + sx * 0.128 * s, hp.y + (0.04 - bi * 0.012) * s, hp.z + bz * s), hair_mat, segs=10)
            add_rigid_sphere(arm, "Head", f"KidBraidTie_{sx}", 0.024 * s, (hp.x + sx * 0.128 * s, hp.y - 0.005 * s, hp.z - 0.118 * s), accent_mat, segs=10)


def build_outfit(arm, outfit, m_top, m_bot, m_acc, m_white):
    hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
    knee_z = (arm.matrix_world @ arm.data.bones["LeftLeg"].head_local).z
    ankle_z = (arm.matrix_world @ arm.data.bones["LeftFoot"].head_local).z
    neck_z = (arm.matrix_world @ arm.data.bones["Neck"].head_local).z
    sp2 = arm.matrix_world @ arm.data.bones["Spine2"].head_local
    sp1 = arm.matrix_world @ arm.data.bones["Spine1"].head_local

    # Waist overlap groups (Hips in tops, Spine in bottoms) prevent bare-midriff gaps!
    upper_full = {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "Hips"}
    upper_short = {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "RightArm", "Hips"}
    upper_sleeveless = {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "Hips"}
    torso_only = {"Spine", "Spine1", "Spine2", "Hips"}
    arms_only = {"LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm"}
    legs_full = {"Hips", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "Spine"}
    legs_shorts = {"Hips", "LeftUpLeg", "RightUpLeg", "Spine"}

    if outfit == "hoodie_shorts":
        copy_body_region(arm, "KidHoodie", upper_full, m_top, inflate=0.022, z_min=hips_z - 0.10, z_max=neck_z - 0.01)
        add_rigid_sphere(arm, "Spine2", "KidHoodBack", 0.125, (sp2.x, sp2.y + 0.105, neck_z - 0.04), m_top, scale=(1.15, 0.78, 0.85))
        copy_body_region(arm, "KidShorts", legs_shorts, m_bot, inflate=0.018, z_min=knee_z + 0.06, z_max=hips_z + 0.09)
    elif outfit == "sweater_skirt_leggings":
        copy_body_region(arm, "KidSweater", upper_full, m_top, inflate=0.020, z_min=hips_z + 0.01, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidLeggings", legs_full, m_acc, inflate=0.012, z_min=ankle_z + 0.03, z_max=hips_z + 0.09)
        add_rigid_cone(arm, "Hips", "KidSkirt", 0.245, 0.145, 0.30, (0, 0.01, hips_z - 0.11), m_bot)
    elif outfit == "overalls_tee":
        copy_body_region(arm, "KidTee", upper_short, m_top, inflate=0.016, z_min=hips_z + 0.02, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidOveralls", legs_full | {"Spine", "Spine1"}, m_bot, inflate=0.022, z_min=ankle_z + 0.04, z_max=hips_z + 0.09)
        for sx in (-0.075, 0.075):
            add_rigid_box(arm, "Spine2", f"KidBibStrap_{sx}", (0.036, 0.20, 0.026), (sp2.x + sx, sp2.y + 0.01, neck_z - 0.055), m_bot, bevel=0.008)
        add_rigid_box(arm, "Spine1", "KidBibPocket", (0.11, 0.035, 0.09), (sp1.x, sp1.y - 0.125, sp1.z + 0.04), m_acc, bevel=0.01)
    elif outfit == "sundress_bare":
        copy_body_region(arm, "KidSundressTop", upper_sleeveless | {"Hips"}, m_top, inflate=0.020, z_min=hips_z - 0.03, z_max=neck_z - 0.02)
        add_rigid_cone(arm, "Hips", "KidSundressSkirt", 0.275, 0.150, 0.40, (0, 0.01, hips_z - 0.16), m_top)
        add_rigid_cyl(arm, "Spine", "KidWaistSash", 0.148, 0.045, (0, 0.005, hips_z + 0.06), m_bot)
    elif outfit == "basketball_kit":
        copy_body_region(arm, "KidJersey", upper_sleeveless, m_top, inflate=0.020, z_min=hips_z - 0.03, z_max=neck_z - 0.02)
        add_rigid_box(arm, "Spine1", "KidJerseyStripe", (0.20, 0.028, 0.065), (sp1.x, sp1.y - 0.118, sp1.z + 0.05), m_acc, bevel=0.006)
        copy_body_region(arm, "KidSportShorts", legs_shorts, m_bot, inflate=0.022, z_min=knee_z + 0.04, z_max=hips_z + 0.09)
    elif outfit == "soccer_kit":
        copy_body_region(arm, "KidSoccerTop", upper_short, m_top, inflate=0.018, z_min=hips_z - 0.01, z_max=neck_z - 0.01)
        add_rigid_box(arm, "Spine1", "KidSoccerStripe", (0.065, 0.028, 0.30), (sp1.x, sp1.y - 0.116, sp1.z + 0.04), m_acc, bevel=0.006)
        copy_body_region(arm, "KidSoccerShorts", legs_shorts, m_bot, inflate=0.020, z_min=knee_z + 0.08, z_max=hips_z + 0.09)
    elif outfit == "varsity_jeans":
        copy_body_region(arm, "KidVarsityBody", torso_only, m_top, inflate=0.024, z_min=hips_z + 0.01, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidVarsitySleeves", arms_only, m_white, inflate=0.021, z_min=hips_z + 0.04, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidJeans", legs_full, m_bot, inflate=0.018, z_min=ankle_z + 0.03, z_max=hips_z + 0.09)
    elif outfit == "denim_jacket_pants":
        copy_body_region(arm, "KidJacket", upper_full, m_top, inflate=0.023, z_min=hips_z + 0.02, z_max=neck_z - 0.01)
        add_rigid_box(arm, "Spine1", "KidInnerTee", (0.105, 0.030, 0.30), (sp1.x, sp1.y - 0.116, sp1.z + 0.05), m_acc, bevel=0.008)
        copy_body_region(arm, "KidPants", legs_full, m_bot, inflate=0.017, z_min=ankle_z + 0.03, z_max=hips_z + 0.09)
    elif outfit == "jumper_tights":
        copy_body_region(arm, "KidJumperTop", upper_full | {"Hips"}, m_top, inflate=0.021, z_min=hips_z - 0.10, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidTights", legs_full, m_white, inflate=0.012, z_min=ankle_z + 0.03, z_max=hips_z + 0.09)
        add_rigid_cone(arm, "Hips", "KidJumperSkirt", 0.255, 0.145, 0.35, (0, 0.01, hips_z - 0.14), m_top)
    elif outfit == "tourist_hawaiian":
        copy_body_region(arm, "KidResortShirt", upper_short, m_top, inflate=0.019, z_min=hips_z - 0.10, z_max=neck_z - 0.01)
        add_rigid_box(arm, "Spine2", "KidResortCollar", (0.16, 0.14, 0.036), (sp2.x, sp2.y + 0.01, neck_z - 0.025), m_acc, bevel=0.008)
        copy_body_region(arm, "KidSwimShorts", legs_shorts, m_bot, inflate=0.019, z_min=knee_z + 0.07, z_max=hips_z + 0.09)
    elif outfit == "zip_hoodie_joggers":
        copy_body_region(arm, "KidTrackTop", upper_full, m_top, inflate=0.022, z_min=hips_z + 0.01, z_max=neck_z - 0.01)
        add_rigid_box(arm, "Spine1", "KidZipper", (0.022, 0.024, 0.34), (sp1.x, sp1.y - 0.120, sp1.z + 0.05), m_white, bevel=0.005)
        copy_body_region(arm, "KidJoggers", legs_full, m_bot, inflate=0.018, z_min=ankle_z + 0.04, z_max=hips_z + 0.09)
    elif outfit == "raincoat_boots":
        copy_body_region(arm, "KidRaincoat", upper_full | {"Hips"}, m_top, inflate=0.028, z_min=hips_z - 0.10, z_max=neck_z - 0.005)
        add_rigid_cone(arm, "Hips", "KidRainFlare", 0.25, 0.16, 0.28, (0, 0.01, hips_z - 0.10), m_top)
        add_rigid_sphere(arm, "Spine2", "KidRainHood", 0.132, (sp2.x, sp2.y + 0.11, neck_z - 0.035), m_top, scale=(1.18, 0.82, 0.86))
        copy_body_region(arm, "KidRainPants", legs_full, m_bot, inflate=0.016, z_min=ankle_z + 0.04, z_max=hips_z + 0.09)


# 25 hand-curated distinct child archetypes!
# (filename, head_scale, chubbiness, skin, hair_style, hair_rgb, outfit, top_rgb, bot_rgb, acc_rgb, shoe_style, shoe_rgb, accessory)
KID_SPECS = [
    # --- 5 Toddlers (3-4 yr, head_scale 1.40-1.44) ---
    ("kid_01.glb", 1.42, 0.6, "light_warm", "curly_mop",     (0.32, 0.18, 0.09), "overalls_tee",         (0.98, 0.78, 0.16), (0.18, 0.42, 0.72), (0.92, 0.28, 0.26), "sneakers",   (0.20, 0.72, 0.38), "plush_pack"),
    ("kid_02.glb", 1.43, 0.5, "warm_brown", "top_bun_bow",   (0.10, 0.07, 0.06), "jumper_tights",        (0.70, 0.48, 0.92), (0.95, 0.94, 0.96), (0.98, 0.44, 0.64), "sneakers",   (0.94, 0.36, 0.54), "plush_pack"),
    ("kid_03.glb", 1.40, 0.5, "fair",       "beanie",        (0.76, 0.56, 0.28), "raincoat_boots",       (0.98, 0.78, 0.12), (0.20, 0.34, 0.54), (0.90, 0.26, 0.22), "boots",      (0.94, 0.74, 0.10), "none"),
    ("kid_04.glb", 1.42, 0.4, "olive",      "afro_puffs",    (0.14, 0.10, 0.08), "sundress_bare",        (0.98, 0.50, 0.62), (0.98, 0.84, 0.30), (0.26, 0.80, 0.76), "sandals",    (0.96, 0.58, 0.70), "plush_pack"),
    ("kid_05.glb", 1.41, 0.5, "golden_tan", "cap_forward",   (0.18, 0.12, 0.08), "tourist_hawaiian",     (0.18, 0.74, 0.80), (0.94, 0.46, 0.22), (0.98, 0.84, 0.24), "sandals",    (0.16, 0.50, 0.82), "backpack"),

    # --- 12 Young Kids (5-8 yr, head_scale 1.28-1.33) ---
    ("kid_06.glb", 1.31, 0.2, "light_warm", "cap_forward",   (0.24, 0.14, 0.08), "hoodie_shorts",        (0.12, 0.44, 0.78), (0.72, 0.62, 0.46), (0.86, 0.16, 0.20), "sneakers",   (0.84, 0.18, 0.22), "backpack"),
    ("kid_07.glb", 1.32, 0.1, "fair",       "pigtails_bows", (0.20, 0.11, 0.07), "sweater_skirt_leggings",(0.94, 0.42, 0.50), (0.24, 0.36, 0.58), (0.14, 0.18, 0.30), "sneakers",   (0.22, 0.76, 0.66), "backpack"),
    ("kid_08.glb", 1.30, 0.1, "deep_brown", "afro_puffs",    (0.08, 0.06, 0.06), "sundress_bare",        (0.98, 0.72, 0.18), (0.92, 0.26, 0.42), (0.98, 0.36, 0.56), "sandals",    (0.95, 0.70, 0.20), "crossbody"),
    ("kid_09.glb", 1.29, 0.1, "warm_brown", "buzz_fade",     (0.09, 0.07, 0.06), "basketball_kit",       (0.86, 0.16, 0.20), (0.14, 0.16, 0.24), (0.96, 0.80, 0.18), "high_socks", (0.90, 0.20, 0.22), "backpack"),
    ("kid_10.glb", 1.31, 0.2, "olive",      "bob_cut",       (0.16, 0.10, 0.07), "overalls_tee",         (0.96, 0.46, 0.64), (0.22, 0.40, 0.64), (0.24, 0.78, 0.72), "sneakers",   (0.96, 0.54, 0.68), "glasses"),
    ("kid_11.glb", 1.30, 0.1, "golden_tan", "cap_backward",  (0.16, 0.10, 0.07), "soccer_kit",           (0.14, 0.68, 0.40), (0.14, 0.18, 0.26), (0.98, 0.88, 0.24), "high_socks", (0.18, 0.72, 0.44), "backpack"),
    ("kid_12.glb", 1.32, 0.2, "fair",       "sun_hat",       (0.80, 0.62, 0.30), "sundress_bare",        (0.32, 0.76, 0.88), (0.96, 0.44, 0.56), (0.92, 0.80, 0.54), "sandals",    (0.96, 0.48, 0.58), "sunglasses"),
    ("kid_13.glb", 1.29, 0.1, "light_warm", "curly_mop",     (0.68, 0.28, 0.12), "varsity_jeans",        (0.16, 0.52, 0.32), (0.22, 0.32, 0.50), (0.96, 0.78, 0.18), "sneakers",   (0.18, 0.56, 0.36), "glasses"),
    ("kid_14.glb", 1.31, 0.1, "deep_brown", "twin_braids",   (0.08, 0.06, 0.06), "sweater_skirt_leggings",(0.54, 0.32, 0.82), (0.88, 0.28, 0.44), (0.18, 0.18, 0.24), "sneakers",   (0.60, 0.36, 0.86), "backpack"),
    ("kid_15.glb", 1.30, 0.1, "olive",      "bucket_hat",    (0.20, 0.12, 0.08), "tourist_hawaiian",     (0.96, 0.44, 0.24), (0.18, 0.44, 0.68), (0.96, 0.82, 0.22), "sandals",    (0.94, 0.48, 0.28), "sunglasses"),
    ("kid_16.glb", 1.30, 0.1, "warm_brown", "high_ponytail", (0.12, 0.08, 0.06), "jumper_tights",        (0.18, 0.68, 0.62), (0.95, 0.94, 0.95), (0.98, 0.74, 0.22), "sneakers",   (0.20, 0.70, 0.64), "crossbody"),
    ("kid_17.glb", 1.28, 0.2, "golden_tan", "beanie",        (0.15, 0.10, 0.07), "zip_hoodie_joggers",   (0.88, 0.34, 0.18), (0.20, 0.24, 0.30), (0.20, 0.68, 0.84), "sneakers",   (0.90, 0.38, 0.22), "backpack"),

    # --- 8 Preteens (9-12 yr, head_scale 1.16-1.20) ---
    ("kid_18.glb", 1.18, 0.0, "light_warm", "skater_headphones",(0.22, 0.14, 0.08),"zip_hoodie_joggers",  (0.16, 0.68, 0.56), (0.20, 0.24, 0.32), (0.96, 0.42, 0.16), "sneakers",   (0.24, 0.56, 0.92), "backpack"),
    ("kid_19.glb", 1.19, 0.0, "olive",      "high_ponytail", (0.28, 0.16, 0.09), "denim_jacket_pants",   (0.26, 0.44, 0.72), (0.18, 0.20, 0.26), (0.96, 0.46, 0.58), "sneakers",   (0.92, 0.92, 0.94), "backpack"),
    ("kid_20.glb", 1.17, 0.0, "deep_brown", "buzz_fade",     (0.08, 0.06, 0.06), "varsity_jeans",        (0.78, 0.16, 0.24), (0.18, 0.26, 0.40), (0.96, 0.82, 0.24), "sneakers",   (0.82, 0.18, 0.26), "backpack"),
    ("kid_21.glb", 1.18, 0.0, "fair",       "bob_cut",       (0.74, 0.54, 0.26), "sweater_skirt_leggings",(0.22, 0.54, 0.86), (0.20, 0.24, 0.34), (0.16, 0.18, 0.24), "sneakers",   (0.92, 0.90, 0.94), "crossbody"),
    ("kid_22.glb", 1.17, 0.0, "golden_tan", "cap_backward",  (0.14, 0.09, 0.06), "hoodie_shorts",        (0.56, 0.30, 0.84), (0.22, 0.24, 0.28), (0.98, 0.72, 0.18), "sneakers",   (0.60, 0.34, 0.88), "sunglasses"),
    ("kid_23.glb", 1.19, 0.0, "warm_brown", "twin_braids",   (0.10, 0.07, 0.06), "denim_jacket_pants",   (0.22, 0.36, 0.62), (0.76, 0.64, 0.48), (0.98, 0.76, 0.20), "sneakers",   (0.94, 0.50, 0.32), "glasses"),
    ("kid_24.glb", 1.18, 0.0, "light_warm", "skater_headphones",(0.64, 0.26, 0.12),"basketball_kit",      (0.16, 0.40, 0.82), (0.16, 0.20, 0.30), (0.98, 0.56, 0.16), "high_socks", (0.20, 0.46, 0.86), "backpack"),
    ("kid_25.glb", 1.18, 0.0, "olive",      "bucket_hat",    (0.18, 0.12, 0.08), "hoodie_shorts",        (0.90, 0.36, 0.48), (0.24, 0.34, 0.50), (0.22, 0.78, 0.72), "sneakers",   (0.92, 0.40, 0.52), "crossbody"),
]


def export_glb(filename):
    out_path = os.path.join(MODELS_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_apply=True,
        export_image_format="JPEG",
        export_jpeg_quality=76,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_normals=True,
        export_materials="EXPORT",
    )
    kb = os.path.getsize(out_path) / 1024.0
    print(f"[kid-gen] Wrote {filename} ({kb:.1f} KB)")


def build_kid(spec):
    filename, head_scale, chub, skin, hair_style, hair_rgb, outfit, top_rgb, bot_rgb, acc_rgb, shoe_style, shoe_rgb, accessory = spec
    arm = load_beardless_base("avatar_3.glb")
    apply_child_proportions(arm, head_scale=head_scale, chubbiness=chub)

    m_top = make_mat("KidTop", top_rgb, roughness=0.76)
    m_bot = make_mat("KidBot", bot_rgb, roughness=0.78)
    # Double-sided garments: residual panel gaps render inside instead of see-through.
    m_top.use_backface_culling = False
    m_bot.use_backface_culling = False
    m_acc = make_mat("KidAcc", acc_rgb, roughness=0.62)
    m_shoe = make_mat("KidShoe", shoe_rgb, roughness=0.55)
    m_white = make_mat("KidWhite", (0.95, 0.95, 0.96), roughness=0.58)
    m_hair = make_mat("KidHair", hair_rgb, roughness=0.66)
    m_strap = make_mat("KidStrap", (0.16, 0.22, 0.34), roughness=0.72)

    build_outfit(arm, outfit, m_top, m_bot, m_acc, m_white)
    add_footwear(arm, shoe_style, m_shoe, m_white, m_white)
    add_hair_and_headwear(arm, hair_style, m_hair, m_acc, m_top, head_scale)
    add_accessory(arm, accessory, m_acc, m_top, m_strap, head_scale)

    # Female RPM body has a vertex-free abdomen gap (~0.99-1.17m) that only
    # Outfit_Top covers — bridge the waist so tops/bottoms always meet!
    orig_top = find_mesh("Wolf3D_Outfit_Top")
    if orig_top is not None:
        hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
        waist_groups = {"Spine", "Spine1", "Spine2", "Hips", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg"}
        copy_body_region(arm, "KidTopBridge", waist_groups, m_top, inflate=0.004, z_min=hips_z - 0.24, z_max=hips_z + 0.30, src_name="Wolf3D_Outfit_Top")
        if outfit not in ("sundress_bare", "jumper_tights"):
            copy_body_region(arm, "KidBotBridge", waist_groups, m_bot, inflate=0.012, z_min=hips_z - 0.24, z_max=hips_z + 0.16, src_name="Wolf3D_Outfit_Top")
        bpy.data.objects.remove(orig_top, do_unlink=True)

    optimize_and_tint_skin(skin)
    export_glb(filename)


if __name__ == "__main__":
    only = set(sys.argv[sys.argv.index("--") + 1 :]) if "--" in sys.argv else None
    for spec in KID_SPECS:
        if only and spec[0] not in only:
            continue
        build_kid(spec)
    print(f"[kid-gen] Done generating {len(KID_SPECS)} child models!")
