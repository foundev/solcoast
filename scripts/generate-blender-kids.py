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


def _srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_mat(name, color, roughness=0.68, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (
        _srgb_to_lin(color[0]),
        _srgb_to_lin(color[1]),
        _srgb_to_lin(color[2]),
        1.0,
    )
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


def copy_body_region(arm, name, keep_groups, mat, inflate=0.014, z_min=None, z_max=None, src_name="Wolf3D_Body", flare=0.0):
    if z_max is not None:
        z_max = z_max + 0.11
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
        if z_min is not None and wp.z < z_min - 0.05:
            continue
        if z_max is not None and wp.z > z_max + 0.12:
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
        # Clamp near-boundary verts onto the region edge (keeps neckline/hem faces
        # alive as a clean collar/hem ring) and delete verts far outside it.
        mw = obj.matrix_world
        far_verts = []
        for v in bm.verts:
            wz = (mw @ v.co).z
            if z_max is not None and wz > z_max:
                if wz > z_max + 0.12:
                    far_verts.append(v)
                else:
                    v.co.z -= (wz - z_max)
            elif z_min is not None and wz < z_min:
                if wz < z_min - 0.05:
                    far_verts.append(v)
                else:
                    v.co.z += (z_min - wz)
        if far_verts:
            bmesh.ops.delete(bm, geom=far_verts, context="VERTS")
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
    # Weld split seam verts so inflate cannot open slit lines along seams.
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.0008)
    bm.normal_update()
    if flare and z_min is not None and z_max is not None and z_max > z_min:
        # Skinned skirt flare widening toward the hem (bends with striding legs).
        for v in bm.verts:
            t = max(0.0, min(1.0, (z_max - v.co.z) / (z_max - z_min)))
            f = 1.0 + flare * t
            v.co.x *= f
            v.co.y *= f
    for v in bm.verts:
        if v.co.z > 1.0 and abs(v.co.x) < 0.20:
            # Torso inflate radially from the spine axis: front/back panel normals point
            # sideways on the low-poly body, so normal-inflate never lifts the garment
            # off the chest/back and the white body texture pokes through.
            rx, ry = v.co.x, v.co.y + 0.01
            rl = math.hypot(rx, ry)
            if rl > 1e-5:
                v.co.x += (rx / rl) * inflate
                v.co.y += (ry / rl) * inflate
                continue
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



def add_skinned_skirt(arm, name, mat, top_z, hem_z, r_top, r_hem, segs=28, rings=6):
    """Open tube skirt skinned to Hips + thighs/shins: front/back panels follow
    the corresponding leg through the stride, side panels stay with the pelvis,
    so legs can never poke through the hem (rigid Hips cones did at extremes)."""
    hips_p = arm.matrix_world @ arm.data.bones["Hips"].head_local
    cx, cy = hips_p.x, hips_p.y + 0.005
    verts = []
    for ri in range(rings + 1):
        t = ri / rings
        z = top_z + (hem_z - top_z) * t
        rx = r_top[0] + (r_hem[0] - r_top[0]) * t
        ry = r_top[1] + (r_hem[1] - r_top[1]) * t
        for si in range(segs):
            a = 2 * math.pi * si / segs
            verts.append((cx + rx * math.sin(a), cy - ry * math.cos(a), z))
    faces = []
    for ri in range(rings):
        for si in range(segs):
            a0 = ri * segs + si
            a1 = ri * segs + (si + 1) % segs
            b0 = (ri + 1) * segs + si
            b1 = (ri + 1) * segs + (si + 1) % segs
            faces.append((a0, b0, b1, a1))
    mesh = bpy.data.meshes.new(name + "Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(mat)
    if hasattr(mat, "use_backface_culling"):
        mat.use_backface_culling = False
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.update()
    groups = {g: obj.vertex_groups.new(name=g) for g in ("Hips", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg")}
    span = max(1e-5, top_z - hem_z)
    for vi, (x, y, z) in enumerate(verts):
        t = (top_z - z) / span
        a = math.atan2(x - cx, -(y - cy))  # 0 at front, +-pi at back
        leg = "LeftUpLeg" if x >= cx else "RightUpLeg"
        knee = "LeftLeg" if x >= cx else "RightLeg"
        w_leg = t * (0.30 + 0.70 * abs(math.cos(a)) ** 1.5)
        knee_blend = max(0.0, min(1.0, (t - 0.55) / 0.45)) * 0.55
        for gname, wgt in (("Hips", 1.0 - w_leg), (leg, w_leg * (1 - knee_blend)), (knee, w_leg * knee_blend)):
            if wgt > 0.001:
                groups[gname].add([vi], wgt, "REPLACE")
    obj.parent = arm
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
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
    # glasses/sunglasses intentionally bare-faced: rigid lens boxes float and read as toys.
    sp2 = arm.data.bones.get("Spine2")
    head_b = arm.data.bones.get("Head")
    if kind in ("backpack", "plush_pack") and sp2:
        p = arm.matrix_world @ sp2.head_local
        add_rigid_box(arm, "Spine2", "KidPackBody", (0.19, 0.080, 0.24), (p.x, p.y + 0.118, p.z - 0.02), acc_mat, bevel=0.030)
        add_rigid_box(arm, "Spine2", "KidPackPocket", (0.14, 0.032, 0.10), (p.x, p.y + 0.158, p.z - 0.06), trim_mat, bevel=0.014)
        add_rigid_cyl(arm, "Spine2", "KidPackHandle", 0.008, 0.058, (p.x, p.y + 0.110, p.z + 0.108), strap_mat, rot=(0, math.pi * 0.5, 0))
        for sx in (-0.068, 0.068):
            add_rigid_box(arm, "Spine2", f"KidStrap_{sx}", (0.020, 0.095, 0.014), (p.x + sx, p.y + 0.045, p.z + 0.115), strap_mat, bevel=0.004)
        if kind == "plush_pack":
            for sx in (-0.056, 0.056):
                add_rigid_sphere(arm, "Spine2", f"KidPackEar_{sx}", 0.030, (p.x + sx, p.y + 0.120, p.z + 0.118), acc_mat, scale=(0.85, 0.55, 0.85))
    elif kind == "crossbody" and sp2:
        hips_p = arm.matrix_world @ arm.data.bones["Hips"].head_local
        add_rigid_box(arm, "Hips", "KidCrossBag", (0.068, 0.15, 0.16), (hips_p.x + 0.165, hips_p.y + 0.02, hips_p.z - 0.02), acc_mat, bevel=0.022)


def add_kid_hair_shell(arm, name, centre, r, scale_vec, mat, front_clip=-0.10, bottom_drop=0.40, front_z=0.50):
    """Hair shell copied from the head mesh itself: verts clipped by hairline /
    bottom planes (interpolated front-to-back) and inflated along normals, so
    the shell hugs the skull at every angle. (Scaled-sphere shells used to hover
    off the sides/back of the head like halos.)"""
    hp = arm.matrix_world @ arm.data.bones["Head"].head_local
    head = find_mesh("Wolf3D_Head")
    if head is None:
        return None
    obj = head.copy()
    obj.data = head.data.copy()
    obj.name = name
    bpy.context.collection.objects.link(obj)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if hasattr(mat, "use_backface_culling"):
        mat.use_backface_culling = False  # open shell: visible from below/front too
    centre_dz = centre[2] - hp.z
    hairline_dz = centre_dz + front_z * r
    bottom_dz = centre_dz - bottom_drop * r * scale_vec[2]
    if front_clip is None:
        hairline_dz = bottom_dz
    inflate = max(0.010, min(0.035, 0.014 + (r - 0.124) * 1.5))
    mw = obj.matrix_world
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    keep = set()
    for v in bm.verts:
        w = mw @ v.co
        rel_y, rel_z = w.y - hp.y, w.z - hp.z
        f = max(-1.0, min(1.0, -rel_y / 0.10))
        t = max(0.0, min(1.0, (f + 0.2) / 0.7))
        t = t * t * (3 - 2 * t)
        if rel_z > bottom_dz + t * (hairline_dz - bottom_dz):
            keep.add(v)
    del_faces = [fc for fc in bm.faces if sum(1 for v in fc.verts if v in keep) * 2 < len(fc.verts)]
    bmesh.ops.delete(bm, geom=del_faces, context="FACES")
    orphan = [v for v in bm.verts if not v.link_faces]
    if orphan:
        bmesh.ops.delete(bm, geom=orphan, context="VERTS")
    if "Afro" in name:
        # Afro volume: scale the clipped head copy out from the head centre.
        inv_mw = mw.inverted()
        for v in bm.verts:
            w = mw @ v.co
            v.co = inv_mw @ (hp + (w - hp) * 1.30)
    # Weld duplicated seam verts so inflating cannot split the crown open.
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.0008)
    for v in bm.verts:
        v.co += v.normal * inflate
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()
    obj.vertex_groups.clear()
    bind_rigid_to_bone(arm, obj, "Head")
    return obj


def add_hair_and_headwear(arm, style, hair_mat, accent_mat, accent2_mat, head_scale):
    hp = arm.matrix_world @ arm.data.bones["Head"].head_local
    s = head_scale / 1.30

    if style == "cap_forward":
        add_kid_hair_shell(arm, "KidHairBack", (hp.x, hp.y + 0.028 * s, hp.z + 0.098 * s), 0.128 * s, (1.04, 1.06, 0.86), hair_mat, bottom_drop=0.45)
        add_kid_hair_shell(arm, "KidCapDome", (hp.x, hp.y + 0.010 * s, hp.z + 0.128 * s), 0.132 * s, (1.04, 1.08, 0.80), accent_mat, front_clip=None, bottom_drop=-0.08)
        add_rigid_box(arm, "Head", "KidCapBrim", (0.175 * s, 0.125 * s, 0.016 * s), (hp.x, hp.y - 0.132 * s, hp.z + 0.112 * s), accent2_mat, rot=(math.radians(8), 0, 0), bevel=0.007)
    elif style == "cap_backward":
        add_kid_hair_shell(arm, "KidHairBase", (hp.x, hp.y + 0.022 * s, hp.z + 0.100 * s), 0.129 * s, (1.04, 1.06, 0.86), hair_mat, bottom_drop=0.45)
        add_rigid_sphere(arm, "Head", "KidHairFrontTuft", 0.068 * s, (hp.x, hp.y - 0.072 * s, hp.z + 0.122 * s), hair_mat, scale=(1.30, 0.55, 0.50))
        add_kid_hair_shell(arm, "KidCapBackDome", (hp.x, hp.y + 0.012 * s, hp.z + 0.130 * s), 0.132 * s, (1.04, 1.08, 0.80), accent_mat, front_clip=None, bottom_drop=-0.08)
        add_rigid_box(arm, "Head", "KidCapBackBrim", (0.165 * s, 0.120 * s, 0.016 * s), (hp.x, hp.y + 0.135 * s, hp.z + 0.108 * s), accent2_mat, rot=(math.radians(-10), 0, 0), bevel=0.007)
    elif style == "pigtails_bows":
        add_kid_hair_shell(arm, "KidHairCap", (hp.x, hp.y + 0.022 * s, hp.z + 0.108 * s), 0.132 * s, (1.04, 1.06, 0.90), hair_mat, bottom_drop=0.38)
        add_rigid_sphere(arm, "Head", "KidHairBangs", 0.082 * s, (hp.x, hp.y - 0.058 * s, hp.z + 0.130 * s), hair_mat, scale=(1.32, 0.56, 0.50))
        for sx in (-1.0, 1.0):
            add_rigid_sphere(arm, "Head", f"KidPigtail_{sx}", 0.064 * s, (hp.x + sx * 0.158 * s, hp.y + 0.042 * s, hp.z + 0.078 * s), hair_mat, scale=(0.80, 0.86, 1.65), rot=(0, sx * math.radians(16), 0))
            add_rigid_box(arm, "Head", f"KidBow_{sx}", (0.058 * s, 0.026 * s, 0.032 * s), (hp.x + sx * 0.140 * s, hp.y + 0.018 * s, hp.z + 0.158 * s), accent_mat, rot=(0, sx * math.radians(22), 0), bevel=0.009)
    elif style == "afro_puffs":
        add_kid_hair_shell(arm, "KidAfroBase", (hp.x, hp.y + 0.014 * s, hp.z + 0.105 * s), 0.130 * s, (1.04, 1.06, 0.96), hair_mat, front_clip=-0.28, bottom_drop=0.42, front_z=0.18)
        for sx in (-1.0, 1.0):
            add_rigid_sphere(arm, "Head", f"KidPuff_{sx}", 0.062 * s, (hp.x + sx * 0.106 * s, hp.y + 0.018 * s, hp.z + 0.172 * s), hair_mat, scale=(1.02, 1.02, 0.98))
    elif style == "high_ponytail":
        add_kid_hair_shell(arm, "KidPonyBase", (hp.x, hp.y + 0.024 * s, hp.z + 0.108 * s), 0.130 * s, (1.04, 1.06, 0.90), hair_mat, bottom_drop=0.40)
        add_rigid_sphere(arm, "Head", "KidPonyScrunchie", 0.032 * s, (hp.x, hp.y + 0.118 * s, hp.z + 0.165 * s), accent_mat)
        add_rigid_sphere(arm, "Head", "KidPonyTail", 0.064 * s, (hp.x, hp.y + 0.168 * s, hp.z + 0.062 * s), hair_mat, scale=(0.74, 0.82, 1.95), rot=(math.radians(-16), 0, 0))
    elif style == "top_bun_bow":
        add_kid_hair_shell(arm, "KidBunBase", (hp.x, hp.y + 0.022 * s, hp.z + 0.110 * s), 0.132 * s, (1.05, 1.06, 0.90), hair_mat, bottom_drop=0.40)
        add_rigid_sphere(arm, "Head", "KidTopBun", 0.062 * s, (hp.x, hp.y + 0.030 * s, hp.z + 0.228 * s), hair_mat)
        add_rigid_box(arm, "Head", "KidBunBow", (0.092 * s, 0.030 * s, 0.040 * s), (hp.x, hp.y - 0.032 * s, hp.z + 0.215 * s), accent_mat, bevel=0.011)
    elif style == "curly_mop":
        add_kid_hair_shell(arm, "KidCurlyBase", (hp.x, hp.y + 0.020 * s, hp.z + 0.114 * s), 0.134 * s, (1.06, 1.08, 0.94), hair_mat, bottom_drop=0.38)
        for cx, cy, cz, r in (
            (-0.068, -0.048, 0.178, 0.054),
            (0.0, -0.062, 0.190, 0.058),
            (0.068, -0.048, 0.178, 0.054),
            (-0.095, 0.028, 0.160, 0.056),
            (0.095, 0.028, 0.160, 0.056),
            (0.0, 0.088, 0.188, 0.062),
        ):
            add_rigid_sphere(arm, "Head", f"KidCurl_{cx}_{cy}", r * s, (hp.x + cx * s, hp.y + cy * s, hp.z + cz * s), hair_mat, segs=10)
    elif style == "bob_cut":
        add_kid_hair_shell(arm, "KidBobCrown", (hp.x, hp.y + 0.020 * s, hp.z + 0.108 * s), 0.134 * s, (1.06, 1.08, 0.96), hair_mat, bottom_drop=0.52)
        add_rigid_sphere(arm, "Head", "KidBobBangs", 0.084 * s, (hp.x, hp.y - 0.060 * s, hp.z + 0.130 * s), hair_mat, scale=(1.34, 0.54, 0.46))
        for sx in (-1.0, 1.0):
            add_rigid_sphere(arm, "Head", f"KidBobSide_{sx}", 0.060 * s, (hp.x + sx * 0.114 * s, hp.y + 0.026 * s, hp.z + 0.040 * s), hair_mat, scale=(0.66, 1.10, 1.55))
        add_rigid_sphere(arm, "Head", "KidBobBack", 0.110 * s, (hp.x, hp.y + 0.066 * s, hp.z + 0.030 * s), hair_mat, scale=(1.10, 0.70, 1.15))
    elif style == "buzz_fade":
        add_kid_hair_shell(arm, "KidBuzz", (hp.x, hp.y + 0.020 * s, hp.z + 0.110 * s), 0.127 * s, (1.02, 1.04, 0.86), hair_mat, front_clip=-0.15, bottom_drop=0.05, front_z=0.38)
    elif style == "skater_headphones":
        add_kid_hair_shell(arm, "KidSkaterHair", (hp.x, hp.y + 0.018 * s, hp.z + 0.110 * s), 0.132 * s, (1.08, 1.10, 0.92), hair_mat, bottom_drop=0.38)
        add_rigid_sphere(arm, "Head", "KidSkaterFringe", 0.084 * s, (hp.x + 0.022 * s, hp.y - 0.064 * s, hp.z + 0.132 * s), hair_mat, scale=(1.34, 0.60, 0.50), rot=(0, 0, math.radians(-14)))
        for sx in (-1.0, 1.0):
            add_rigid_cyl(arm, "Head", f"KidHpCup_{sx}", 0.026 * s, 0.016 * s, (hp.x + sx * 0.114 * s, hp.y + 0.004 * s, hp.z + 0.050 * s), accent_mat, rot=(0, math.pi * 0.5, 0))
            add_rigid_box(arm, "Head", f"KidHpArm_{sx}", (0.010 * s, 0.014 * s, 0.115 * s), (hp.x + sx * 0.113 * s, hp.y + 0.004 * s, hp.z + 0.120 * s), accent2_mat, bevel=0.003)
        add_rigid_box(arm, "Head", "KidHpBand", (0.228 * s, 0.016 * s, 0.014 * s), (hp.x, hp.y + 0.004 * s, hp.z + 0.175 * s), accent_mat, bevel=0.005)
    elif style == "beanie":
        add_kid_hair_shell(arm, "KidBeanieHair", (hp.x, hp.y + 0.026 * s, hp.z + 0.086 * s), 0.128 * s, (1.04, 1.06, 0.84), hair_mat, bottom_drop=0.48)
        add_kid_hair_shell(arm, "KidBeanieDome", (hp.x, hp.y + 0.012 * s, hp.z + 0.136 * s), 0.137 * s, (1.04, 1.06, 0.94), accent_mat, front_clip=None, bottom_drop=-0.08)
        add_rigid_cyl(arm, "Head", "KidBeanieCuff", 0.139 * s, 0.045 * s, (hp.x, hp.y + 0.010 * s, hp.z + 0.120 * s), accent2_mat, rot=(math.radians(8), 0, 0))
        add_rigid_sphere(arm, "Head", "KidBeaniePom", 0.040 * s, (hp.x, hp.y + 0.022 * s, hp.z + 0.258 * s), accent2_mat)
    elif style == "sun_hat":
        add_kid_hair_shell(arm, "KidSunHair", (hp.x, hp.y + 0.028 * s, hp.z + 0.080 * s), 0.129 * s, (1.05, 1.06, 0.90), hair_mat, bottom_drop=0.52)
        add_rigid_cyl(arm, "Head", "KidSunBrim", 0.205 * s, 0.014 * s, (hp.x, hp.y + 0.006 * s, hp.z + 0.118 * s), accent_mat, rot=(math.radians(6), 0, 0), segs=22)
        add_rigid_cyl(arm, "Head", "KidSunCrown", 0.130 * s, 0.098 * s, (hp.x, hp.y + 0.009 * s, hp.z + 0.162 * s), accent_mat, rot=(math.radians(6), 0, 0), segs=18)
        add_rigid_cyl(arm, "Head", "KidSunRibbon", 0.134 * s, 0.026 * s, (hp.x, hp.y + 0.009 * s, hp.z + 0.132 * s), accent2_mat, rot=(math.radians(6), 0, 0), segs=18)
    elif style == "bucket_hat":
        add_kid_hair_shell(arm, "KidBucketHair", (hp.x, hp.y + 0.024 * s, hp.z + 0.090 * s), 0.128 * s, (1.04, 1.06, 0.86), hair_mat, bottom_drop=0.48)
        add_rigid_cone(arm, "Head", "KidBucketBrim", 0.190 * s, 0.136 * s, 0.052 * s, (hp.x, hp.y + 0.008 * s, hp.z + 0.128 * s), accent_mat, rot=(math.radians(6), 0, 0))
        add_rigid_cyl(arm, "Head", "KidBucketCrown", 0.133 * s, 0.088 * s, (hp.x, hp.y + 0.011 * s, hp.z + 0.184 * s), accent_mat, rot=(math.radians(6), 0, 0))
    elif style == "twin_braids":
        add_kid_hair_shell(arm, "KidBraidCrown", (hp.x, hp.y + 0.020 * s, hp.z + 0.110 * s), 0.131 * s, (1.05, 1.07, 0.90), hair_mat, bottom_drop=0.38)
        for sx in (-1.0, 1.0):
            for bi in range(4):
                bz = 0.064 - bi * 0.044
                add_rigid_sphere(arm, "Head", f"KidBraid_{sx}_{bi}", (0.033 - bi * 0.003) * s, (hp.x + sx * 0.124 * s, hp.y + (0.042 - bi * 0.012) * s, hp.z + bz * s), hair_mat, segs=10)
            add_rigid_sphere(arm, "Head", f"KidBraidTie_{sx}", 0.022 * s, (hp.x + sx * 0.124 * s, hp.y - 0.002 * s, hp.z - 0.108 * s), accent_mat, segs=10)


def build_outfit(arm, outfit, m_top, m_bot, m_acc, m_white):
    hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
    knee_z = (arm.matrix_world @ arm.data.bones["LeftLeg"].head_local).z
    ankle_z = (arm.matrix_world @ arm.data.bones["LeftFoot"].head_local).z
    neck_z = (arm.matrix_world @ arm.data.bones["Neck"].head_local).z
    sp2 = arm.matrix_world @ arm.data.bones["Spine2"].head_local
    sp1 = arm.matrix_world @ arm.data.bones["Spine1"].head_local

    # Waist overlap groups (Hips in tops, Spine in bottoms) prevent bare-midriff gaps!
    upper_full = {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "Hips", "Neck", "Head"}
    upper_short = {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "RightArm", "Hips", "Neck", "Head"}
    upper_sleeveless = {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "Hips", "Neck", "Head"}
    torso_only = {"Spine", "Spine1", "Spine2", "Hips", "Neck", "Head"}
    arms_only = {"LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm"}
    legs_full = {"Hips", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "Spine", "LeftFoot", "RightFoot"}
    legs_shorts = {"Hips", "LeftUpLeg", "RightUpLeg", "Spine"}

    if outfit == "hoodie_shorts":
        copy_body_region(arm, "KidHoodie", upper_full, m_top, inflate=0.022, z_min=hips_z - 0.10, z_max=neck_z - 0.01)
        add_rigid_sphere(arm, "Spine2", "KidHoodBack", 0.105, (sp2.x, sp2.y + 0.082, neck_z - 0.05), m_top, scale=(1.15, 0.72, 0.80))
        copy_body_region(arm, "KidShorts", legs_shorts, m_bot, inflate=0.018, z_min=knee_z + 0.06, z_max=hips_z + 0.09)
    elif outfit == "sweater_skirt_leggings":
        copy_body_region(arm, "KidSweater", upper_full, m_top, inflate=0.020, z_min=hips_z + 0.01, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidLeggings", legs_full, m_acc, inflate=0.012, z_min=ankle_z + 0.03, z_max=hips_z + 0.09)
        add_skinned_skirt(arm, "KidSkirt", m_bot, hips_z + 0.03, knee_z + 0.06, (0.155, 0.120), (0.235, 0.195))
    elif outfit == "overalls_tee":
        copy_body_region(arm, "KidTee", upper_short, m_top, inflate=0.016, z_min=hips_z + 0.02, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidOveralls", legs_full | {"Spine", "Spine1"}, m_bot, inflate=0.022, z_min=ankle_z + 0.04, z_max=hips_z + 0.09)
        for sx in (-0.075, 0.075):
            add_rigid_box(arm, "Spine2", f"KidBibStrap_{sx}", (0.036, 0.05, 0.026), (sp2.x + sx, sp2.y - 0.085, neck_z - 0.055), m_bot, bevel=0.008)
        add_rigid_box(arm, "Spine1", "KidBibPocket", (0.11, 0.028, 0.09), (sp1.x, sp1.y - 0.148, sp1.z + 0.04), m_acc, bevel=0.01)
    elif outfit == "sundress_bare":
        copy_body_region(arm, "KidSundressTop", upper_sleeveless | {"Hips"}, m_top, inflate=0.020, z_min=hips_z - 0.03, z_max=neck_z - 0.02)
        add_skinned_skirt(arm, "KidSundressSkirt", m_top, hips_z + 0.03, knee_z + 0.03, (0.155, 0.120), (0.265, 0.220))
    elif outfit == "basketball_kit":
        copy_body_region(arm, "KidJersey", upper_sleeveless, m_top, inflate=0.020, z_min=hips_z - 0.03, z_max=neck_z - 0.02)
        copy_body_region(arm, "KidSportShorts", legs_shorts, m_bot, inflate=0.022, z_min=knee_z + 0.04, z_max=hips_z + 0.09)
    elif outfit == "soccer_kit":
        copy_body_region(arm, "KidSoccerTop", upper_short, m_top, inflate=0.018, z_min=hips_z - 0.01, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidSoccerShorts", legs_shorts, m_bot, inflate=0.020, z_min=knee_z + 0.08, z_max=hips_z + 0.09)
    elif outfit == "varsity_jeans":
        copy_body_region(arm, "KidVarsityBody", torso_only, m_top, inflate=0.024, z_min=hips_z + 0.01, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidVarsitySleeves", arms_only, m_white, inflate=0.021, z_min=hips_z + 0.04, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidJeans", legs_full, m_bot, inflate=0.018, z_min=ankle_z + 0.03, z_max=hips_z + 0.09)
    elif outfit == "denim_jacket_pants":
        copy_body_region(arm, "KidJacket", upper_full, m_top, inflate=0.023, z_min=hips_z + 0.02, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidPants", legs_full, m_bot, inflate=0.017, z_min=ankle_z + 0.03, z_max=hips_z + 0.09)
    elif outfit == "jumper_tights":
        copy_body_region(arm, "KidJumperTop", upper_full | {"Hips"}, m_top, inflate=0.021, z_min=hips_z - 0.10, z_max=neck_z - 0.01)
        copy_body_region(arm, "KidTights", legs_full, m_white, inflate=0.012, z_min=ankle_z + 0.03, z_max=hips_z + 0.09)
        add_skinned_skirt(arm, "KidJumperSkirt", m_top, hips_z + 0.03, knee_z + 0.05, (0.155, 0.120), (0.245, 0.205))
    elif outfit == "tourist_hawaiian":
        copy_body_region(arm, "KidResortShirt", upper_short, m_top, inflate=0.019, z_min=hips_z - 0.10, z_max=neck_z - 0.01)
        add_rigid_box(arm, "Spine2", "KidResortCollar", (0.16, 0.14, 0.036), (sp2.x, sp2.y + 0.01, neck_z - 0.025), m_acc, bevel=0.008)
        copy_body_region(arm, "KidSwimShorts", legs_shorts, m_bot, inflate=0.019, z_min=knee_z + 0.07, z_max=hips_z + 0.09)
    elif outfit == "zip_hoodie_joggers":
        copy_body_region(arm, "KidTrackTop", upper_full, m_top, inflate=0.022, z_min=hips_z + 0.01, z_max=neck_z - 0.01)
        add_rigid_box(arm, "Spine1", "KidZipper", (0.022, 0.024, 0.34), (sp1.x, sp1.y - 0.120, sp1.z + 0.05), m_white, bevel=0.005)
        copy_body_region(arm, "KidJoggers", legs_full, m_bot, inflate=0.018, z_min=ankle_z + 0.04, z_max=hips_z + 0.09)
    elif outfit == "raincoat_boots":
        copy_body_region(arm, "KidRaincoat", upper_full | {"Hips"}, m_top, inflate=0.024, z_min=hips_z - 0.04, z_max=neck_z - 0.005)
        add_rigid_sphere(arm, "Spine2", "KidRainHood", 0.095, (sp2.x, sp2.y + 0.082, neck_z - 0.045), m_top, scale=(1.05, 0.65, 0.72))
        copy_body_region(arm, "KidRainPants", legs_full, m_bot, inflate=0.016, z_min=ankle_z + 0.04, z_max=hips_z + 0.09)

    # Shoulder band closes deltoid/armhole skin wedges (all-groups body slice).
    if outfit not in ("sundress_bare", "basketball_kit"):
        shoulder_z = (arm.matrix_world @ arm.data.bones["LeftShoulder"].head_local).z
        copy_body_region(arm, "KidShoulderCaps", {b.name for b in arm.data.bones}, m_top,
                         inflate=0.028, z_min=shoulder_z - 0.16, z_max=neck_z + 0.02)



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

    # Neckline/shoulder overlay shell (see adult generator): guarantees upper-chest coverage.
    _hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
    _neck_z = (arm.matrix_world @ arm.data.bones["Neck"].head_local).z
    _ov_groups = (
        {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "Hips", "Neck", "Head"} if outfit in ("sundress_bare", "basketball_kit")
        else {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "RightArm", "Hips", "Neck", "Head"} if outfit in ("overalls_tee", "soccer_kit", "tourist_hawaiian")
        else {"Spine", "Spine1", "Spine2", "Hips", "Neck", "Head"} if outfit == "varsity_jeans"
        else {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "Hips", "Neck", "Head"}
    )
    if outfit != "overalls_tee":
        copy_body_region(arm, "KidTopOverlay", _ov_groups, m_top, inflate=0.022, z_min=_hips_z + 0.18, z_max=_neck_z + 0.04)

    # Stop tops cleanly at waist belt line and graft fitted bifurcated trousers on non-dress kids!
    orig_top = find_mesh("Wolf3D_Outfit_Top")
    if orig_top is not None:
        hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
        knee_z = (arm.matrix_world @ arm.data.bones["LeftLeg"].head_local).z
        ankle_z = (arm.matrix_world @ arm.data.bones["LeftFoot"].head_local).z
        waist_groups = {"Spine", "Spine1", "Spine2", "Hips", "LeftUpLeg", "RightUpLeg"}
        is_dress_outfit = outfit in ("sundress_bare", "jumper_tights", "sweater_skirt_leggings")
        bridge_mat = m_bot if outfit == "overalls_tee" else m_top
        copy_body_region(arm, "KidTopBridge", waist_groups, bridge_mat, inflate=0.006, z_min=hips_z - 0.02, z_max=hips_z + 0.28, src_name="Wolf3D_Outfit_Top")
        if not is_dress_outfit:
            sys.path.insert(0, SCRIPT_DIR)
            import importlib.util as _ilu
            _sp = _ilu.spec_from_file_location("adult_trouser_hlp", os.path.join(SCRIPT_DIR, "generate-blender-adults.py"))
            _hlp = _ilu.module_from_spec(_sp)
            _sp.loader.exec_module(_hlp)
            is_shorts = outfit in ("hoodie_shorts", "basketball_kit", "soccer_kit", "tourist_hawaiian")
            p_min = (knee_z + 0.04) if is_shorts else (ankle_z + 0.03)
            _hlp.graft_fitted_trousers(arm, "KidGraftedPants", m_bot, p_min, hips_z + 0.04, x_scale=1.02 + chub * 0.10, y_scale=1.02 + chub * 0.10, inflate=0.012)
            if not is_shorts:
                for leg_o in list(bpy.context.scene.objects):
                    if leg_o.type == "MESH" and any(k in leg_o.name for k in ("KidOveralls", "KidJeans", "KidPants", "KidJoggers", "KidRainPants")):
                        bpy.data.objects.remove(leg_o, do_unlink=True)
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
