"""
Procedural Headless Blender Generator for 40 Additional Distinct, Mocap-Rigged
3D Adult Civilian Avatars (`public/assets/models/adult_01.glb` .. `adult_40.glb`).

Spans 20 diverse women (based on `avatar_3.glb` & `avatar_1.glb`) and 20 diverse men
(based on `avatar_4.glb` & `avatar_2.glb`) with:
  - 6 natural multi-ethnicity skin tones baked cleanly onto lightweight 256x256 JPEG textures
  - Varied body builds (slim, average, athletic, broad) & ages (young adult -> middle-aged -> senior)
  - 16 distinct sculpted hairstyles & headwear + 5 facial hair styles (beard, goatee, mustache)
  - 14 tailored 3D outfit silhouettes (business suits, blazers & pencil skirts, trench coats,
    Miami resort shirts, sundresses, maxi dresses, denim/leather jackets, puffer vests,
    cardigans, hoodies, polos, sweaters, athleisure trackwear)
  - Varied footwear (dress oxfords, heels, boots, sneakers, sandals) & accessories
    (sunglasses, eyeglasses, travel backpacks, messenger/crossbody bags, headphones, scarves)

Built on the exact untouched Mixamo/RPM armature scale so Three.js `AnimationMixer` mocap clips
(`Idle`, `Walk`, `Walk2`, `WalkF`, `WalkF2`, `Run`, `Jump`) keep feet 100% floor-locked.

Run:
  PYTHONDONTWRITEBYTECODE=1 blender --background --python scripts/generate-blender-adults.py
  node scripts/compress-props.mjs public/assets/models/adult_*.glb
"""
import math
import os
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models"))

SKIN_PRESETS = {
    "fair":       ((1.07, 1.01, 0.99), 0.91),
    "light_warm": ((1.00, 0.97, 0.94), 1.00),
    "olive":      ((0.92, 0.85, 0.74), 1.08),
    "golden_tan": ((0.83, 0.71, 0.56), 1.19),
    "warm_brown": ((0.61, 0.45, 0.33), 1.33),
    "deep_brown": ((0.39, 0.27, 0.20), 1.49),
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
    """Downscale textures to 256x256 JPEG (128x128 eyes), strip skin normal maps, & tint skin naturally."""
    mult, gamma = SKIN_PRESETS.get(skin_key, ((1.0, 1.0, 1.0), 1.0))
    skin_images = set()

    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        low = mat.name.lower()
        is_skin_mat = "skin" in low or "body" in low
        if is_skin_mat:
            for link in list(mat.node_tree.links):
                if link.to_socket.name == "Normal":
                    mat.node_tree.links.remove(link)
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf:
                bsdf.inputs["Roughness"].default_value = 0.64
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image:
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


def bind_rigid_to_bone(arm, obj, bone_name):
    obj.parent = arm
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    for p in obj.data.polygons:
        p.use_smooth = True


def add_rigid_box(arm, bone_name, name, size, loc, mat, rot=(0, 0, 0), bevel=0.014):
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
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()
    bind_rigid_to_bone(arm, obj, bone_name)
    return obj


def add_rigid_cone(arm, bone_name, name, r1, r2, depth, loc, mat, rot=(0, 0, 0), segs=22):
    bpy.ops.mesh.primitive_cone_add(vertices=segs, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bind_rigid_to_bone(arm, obj, bone_name)
    return obj



def clean_face_paint():
    """Inpaint saturated pink face paint baked into the avatar_1 head texture
    (hot-pink flame eye makeup, blush and lips) by neighbour diffusion, so the
    face reads as skin instead of clown paint. No-op on clean textures."""
    head = bpy.data.objects.get("Wolf3D_Head")
    if head is None:
        return
    done = set()
    for mat in head.data.materials:
        if not mat or not mat.use_nodes:
            continue
        for node in mat.node_tree.nodes:
            if node.type != "TEX_IMAGE" or not node.image or node.image.name in done:
                continue
            done.add(node.image.name)
            img = node.image
            w, h = img.size
            if w == 0 or h == 0:
                continue
            arr = np.empty(w * h * 4, dtype=np.float32)
            img.pixels.foreach_get(arr)
            a = arr.reshape(h, w, 4)
            rgb = a[:, :, :3].astype(np.float32)
            r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
            flag = (r > 0.35) & ((r - g) > 0.10) & ((b - g) > 0.04)
            if int(flag.sum()) < 50:
                continue
            work = rgb.copy()
            known = ~flag
            for _ in range(90):
                acc = np.zeros_like(work)
                cnt = np.zeros((h, w, 1), dtype=np.float32)
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    acc += np.roll(work, (dy, dx), axis=(0, 1)) * np.roll(known, (dy, dx), axis=(0, 1))[:, :, None]
                    cnt += np.roll(known, (dy, dx), axis=(0, 1))[:, :, None]
                upd = flag & (cnt[:, :, 0] > 0)
                if not upd.any():
                    break
                work[upd] = acc[upd] / cnt[upd]
                known |= upd
                if known.all():
                    break
            a[:, :, :3] = work
            flat = a.ravel()
            try:
                img.pixels.foreach_set(flat)
            except TypeError:
                img.pixels.foreach_set(flat.tolist())
            img.update()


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


def load_adult_base(avatar_file):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    path = os.path.join(MODELS_DIR, avatar_file)
    bpy.ops.import_scene.gltf(filepath=path)
    arm = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"][0]
    clean_face_paint()

    # Male RPM bodies (avatar_2/avatar_4) contain ONLY arms+shins: torso lives in
    # Wolf3D_Outfit_Top and THIGHS live in Wolf3D_Outfit_Bottom. Keep both garment
    # meshes as copy sources until the outfit is built (removed afterwards)!
    has_neck_gap = avatar_file in ("avatar_2.glb", "avatar_4.glb", "avatar_6.glb")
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
                "outfit_footwear",
            )
        ):
            bpy.data.objects.remove(o, do_unlink=True)
        elif "outfit_bottom" in low and not has_neck_gap:
            bpy.data.objects.remove(o, do_unlink=True)
        # NOTE: Wolf3D_Outfit_Top is kept for ALL bases now — female bodies have a
        # vertex-free abdomen gap (0.82-1.17m) that only Outfit_Top covers (bridges).

    # Bridge male avatar neck cleanly with a skin-matched neck cylinder so collarless tops never show gaps!
    if has_neck_gap:
        body = find_mesh("Wolf3D_Body")
        neck_b = arm.data.bones.get("Neck")
        head_b = arm.data.bones.get("Head")
        if body and neck_b and head_b:
            neck_p = arm.matrix_world @ neck_b.head_local
            head_p = arm.matrix_world @ head_b.head_local
            skin_mat = body.data.materials[0] if body.data.materials else make_mat("NeckSkinFallback", (0.76, 0.56, 0.44))
            add_rigid_cyl(
                arm,
                "Neck",
                "AdultNeckBridge",
                0.064,
                max(0.16, (head_p.z - neck_p.z) + 0.14),
                (neck_p.x, neck_p.y + 0.004, (neck_p.z + head_p.z) * 0.5 - 0.02),
                skin_mat,
                segs=14,
            )
    return arm


def apply_build_variation(arm, build):
    """Subtle silhouette build morphing (slim, average, athletic, broad) without shifting joint pivots."""
    if build == "average":
        return
    sx = 0.93 if build == "slim" else (1.07 if build == "broad" else 1.04)
    sy = 0.94 if build == "slim" else (1.09 if build == "broad" else 1.03)
    hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
    neck_z = (arm.matrix_world @ arm.data.bones["Neck"].head_local).z
    for o in bpy.context.scene.objects:
        if o.type != "MESH":
            continue
        low = o.name.lower()
        if "body" not in low and "outfit_top" not in low:
            continue
        inv_m = o.matrix_world.inverted()
        for v in o.data.vertices:
            wp = o.matrix_world @ v.co
            if hips_z - 0.18 < wp.z < neck_z - 0.04:
                # Taper morph cleanly near waist/chest
                wp.x *= sx
                wp.y *= sy
                v.co = inv_m @ wp
        o.data.update()


def graft_fitted_trousers(arm, name, mat, z_min, z_max, x_scale=0.92, y_scale=0.92, inflate=0.002):
    """Import avatar_4's fitted bifurcated trousers mesh & rebind onto target female/kid armature.

    Female RPM bases (avatar_1/avatar_3) omit pelvis/upper-thigh skin under the dress mesh,
    which otherwise leaves a bare hollow thigh gap when wearing non-skirt pants/shorts.
    """
    before_objs = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "avatar_4.glb"))
    imported = [o for o in bpy.data.objects if o not in before_objs]
    arm4 = next((o for o in imported if o.type == "ARMATURE"), None)
    bot4 = next((o for o in imported if o.type == "MESH" and "outfit_bottom" in o.name.lower()), None)
    if bot4 is None or arm4 is None:
        for o in imported:
            bpy.data.objects.remove(o, do_unlink=True)
        return None

    dst_hips = arm.matrix_world @ arm.data.bones["Hips"].head_local
    dst_knee = arm.matrix_world @ arm.data.bones["LeftLeg"].head_local
    src_hips = arm4.matrix_world @ arm4.data.bones["Hips"].head_local
    src_knee = arm4.matrix_world @ arm4.data.bones["LeftLeg"].head_local

    # Copy clean mesh into main collection & re-target Armature modifier
    bot4.name = name
    bot4.parent = arm
    bot4.matrix_parent_inverse.identity()
    for mod in list(bot4.modifiers):
        if mod.type == "ARMATURE":
            mod.object = arm
    bot4.data.materials.clear()
    bot4.data.materials.append(mat)
    if hasattr(mat, "use_backface_culling"):
        mat.use_backface_culling = False

    for o in imported:
        if o is not bot4:
            bpy.data.objects.remove(o, do_unlink=True)

    # Align leg height & hip fore-aft offset cleanly + slice shorts/pants hem
    bm = bmesh.new()
    bm.from_mesh(bot4.data)
    bm.verts.ensure_lookup_table()
    z_span_src = max(1e-4, src_hips.z - src_knee.z)
    z_span_dst = max(1e-4, dst_hips.z - dst_knee.z)
    dy_hip = dst_hips.y - src_hips.y
    del_verts = []
    for v in bm.verts:
        t = (v.co.z - src_knee.z) / z_span_src
        v.co.z = dst_knee.z + t * z_span_dst
        # Blend hip fore-aft offset smoothly from waist (t=1) to knee/ankle (t=0); keep leg centerline X aligned!
        blend = max(0.0, min(1.0, t))
        v.co.y = (v.co.y - src_hips.y * blend) * y_scale + dst_hips.y * blend + dy_hip * 0.15 * (1.0 - blend)
        v.co.x *= x_scale
        if v.co.z < z_min - 0.04 or v.co.z > z_max + 0.03:
            del_verts.append(v)
        elif v.co.z < z_min:
            v.co.z = z_min
        elif v.co.z > z_max:
            v.co.z = z_max
    if del_verts:
        bmesh.ops.delete(bm, geom=del_verts, context="VERTS")
        orphan = [v for v in bm.verts if not v.link_faces]
        if orphan:
            bmesh.ops.delete(bm, geom=orphan, context="VERTS")
    bm.normal_update()
    if abs(inflate) > 1e-5:
        for v in bm.verts:
            v.co += v.normal * inflate
    bm.to_mesh(bot4.data)
    bm.free()
    for p in bot4.data.polygons:
        p.use_smooth = True
    bot4.data.update()
    # Hide concealed underlying Wolf3D_Body leg skin inside fitted trousers range so calves/thighs never poke through!
    body_obj = find_mesh("Wolf3D_Body")
    if body_obj is not None and z_min < dst_knee.z + 0.15:
        bm_b = bmesh.new()
        bm_b.from_mesh(body_obj.data)
        bm_b.verts.ensure_lookup_table()
        b_mw = body_obj.matrix_world
        leg_g = {g.index for g in body_obj.vertex_groups if g.name in ("LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg")}
        cull_verts = []
        for idx_v, bv in enumerate(body_obj.data.vertices):
            wz = (b_mw @ bv.co).z
            if (z_min + 0.04) < wz < (dst_hips.z - 0.04):
                if any(gr.group in leg_g and gr.weight > 0.2 for gr in bv.groups):
                    cull_verts.append(bm_b.verts[idx_v])
        if cull_verts:
            bmesh.ops.delete(bm_b, geom=cull_verts, context="VERTS")
            bm_b.to_mesh(body_obj.data)
            body_obj.data.update()
        bm_b.free()
    return bot4


def copy_skinned_region(arm, source_substr, name, keep_groups, mat, inflate=0.015, z_min=None, z_max=None, flare=0.0):
    # The RPM torso top is a few huge triangles spanning chest->jaw; cutting at the
    # nominal neckline kills them and leaves a bare band. Extend the cap 11cm so
    # those triangles survive clamped as a high collar instead of a hole.
    if z_max is not None:
        z_max = z_max + 0.11
    src = find_mesh(source_substr)
    if not src:
        return None
    obj = src.copy()
    obj.data = src.data.copy()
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

    # Keep faces whose majority of verts are kept: deleting any face touching an
    # excluded vert erodes garment panels (back holes, missing waistbands).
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
        # Skinned skirt flare: widen radially toward the hem so the garment flows
        # around striding legs instead of a rigid cone they poke through.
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


def add_limb_sleeve(arm, bone_name, next_bone, name, r_prox, r_dist, mat):
    """Rigid tapered sleeve cone spanning from bone_name head to next_bone head."""
    a = arm.matrix_world @ arm.data.bones[bone_name].head_local
    b = arm.matrix_world @ arm.data.bones[next_bone].head_local
    mid = (a + b) * 0.5
    direction = (b - a)
    length = direction.length + 0.07
    if length < 0.05:
        return
    direction.normalize()
    bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=r_dist, radius2=r_prox, depth=length, location=mid)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_mode = "QUATERNION"
    # Cone local +Z (radius2/proximal end after flip below) should point back toward proximal bone:
    # map +Z onto -(direction) so radius2 end sits at the proximal joint.
    obj.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(-direction)
    bpy.ops.object.transform_apply(rotation=True)
    obj.data.materials.append(mat)
    bind_rigid_to_bone(arm, obj, bone_name)


def build_adult_outfit(arm, is_male, outfit, m_top, m_bot, m_acc, m_white, m_dark, base_avatar="avatar_3.glb"):
    hips_z = (arm.matrix_world @ arm.data.bones["Hips"].head_local).z
    knee_z = (arm.matrix_world @ arm.data.bones["LeftLeg"].head_local).z
    ankle_z = (arm.matrix_world @ arm.data.bones["LeftFoot"].head_local).z
    neck_z = (arm.matrix_world @ arm.data.bones["Neck"].head_local).z
    sp2 = arm.matrix_world @ arm.data.bones["Spine2"].head_local
    sp1 = arm.matrix_world @ arm.data.bones["Spine1"].head_local

    # On male bases (avatar_2/4), Wolf3D_Outfit_Top gives full unbroken torso+shoulder coverage!
    orig_top = find_mesh("Wolf3D_Outfit_Top")
    top_src = "Wolf3D_Outfit_Top" if (is_male and orig_top is not None) else "Wolf3D_Body"
    top_inf = 0.008 if top_src == "Wolf3D_Outfit_Top" else 0.019

    # CRITICAL: male Wolf3D_Body has NO thighs (0 UpLeg verts) — pants/shorts MUST be
    # copied from Wolf3D_Outfit_Bottom for men. Female bodies include thighs+torso.
    orig_bottom = find_mesh("Wolf3D_Outfit_Bottom")
    if is_male and orig_bottom is not None:
        pants_src, pants_inf = "Wolf3D_Outfit_Bottom", 0.007
    else:
        pants_src, pants_inf = "Wolf3D_Body", 0.018

    # Waist overlap groups: abdomen verts are Hips-weighted and waistband verts are
    # Spine-weighted, so tops must include Hips and bottoms must include Spine or
    # the midsection band (0.82-1.17m) ends up in NEITHER garment (bare midriff gap)!
    upper_full = {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "Hips", "Neck", "Head"}
    upper_short = {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "LeftArm", "RightArm", "Hips", "Neck", "Head"}
    upper_sleeveless = {"Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "Hips", "Neck", "Head"}
    torso_only = {"Spine", "Spine1", "Spine2", "Hips", "Neck", "Head"}
    arms_only = {"LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm"}
    legs_full = {"Hips", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "Spine", "LeftFoot", "RightFoot"}
    legs_shorts = {"Hips", "LeftUpLeg", "RightUpLeg", "Spine"}

    if outfit == "business_suit":
        copy_skinned_region(arm, top_src, "AdultSuitJacket", upper_full | {"Hips"}, m_top, inflate=top_inf + 0.006, z_min=hips_z - 0.12, z_max=neck_z - 0.01)
        # Shirt V-front + necktie + lapels
        add_rigid_box(arm, "Spine1", "AdultNecktie", (0.038, 0.018, 0.28), (sp1.x, sp1.y - 0.128, sp1.z + 0.07), m_acc, bevel=0.005)
        for sx in (-0.068, 0.068):
            add_rigid_box(arm, "Spine2", f"AdultLapel_{sx}", (0.040, 0.022, 0.24), (sp2.x + sx, sp2.y - 0.120, sp2.z - 0.02), m_top, rot=(0, 0, -sx * 2.2), bevel=0.006)
        copy_skinned_region(arm, pants_src, "AdultSuitSlacks", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.02, z_max=hips_z + 0.10)
    elif outfit == "womens_blazer_skirt":
        copy_skinned_region(arm, top_src, "AdultBlazer", upper_full, m_top, inflate=top_inf + 0.005, z_min=hips_z - 0.04, z_max=neck_z - 0.01)
        add_skinned_skirt(arm, "AdultPencilSkirt", m_bot, hips_z + 0.04, knee_z + 0.08, (0.158, 0.122), (0.210, 0.172))
    elif outfit == "trench_coat":
        copy_skinned_region(arm, top_src, "AdultTrenchTop", upper_full | {"Hips"}, m_top, inflate=top_inf + 0.008, z_min=hips_z - 0.08, z_max=neck_z - 0.01)
        add_skinned_skirt(arm, "AdultTrenchSkirt", m_top, hips_z + 0.05, knee_z + 0.02, (0.165, 0.128), (0.235, 0.195))
        copy_skinned_region(arm, pants_src, "AdultTrenchPants", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.03, z_max=hips_z + 0.08)
    elif outfit == "miami_resort_shirt":
        copy_skinned_region(arm, top_src, "AdultResortShirt", upper_short, m_top, inflate=top_inf + 0.004, z_min=hips_z - 0.04, z_max=neck_z - 0.01)
        copy_skinned_region(arm, pants_src, "AdultChinoShorts", legs_full, m_bot, inflate=pants_inf, z_min=(ankle_z + 0.12 if is_male else knee_z - 0.09), z_max=hips_z + 0.08)
    elif outfit == "summer_sundress":
        copy_skinned_region(arm, "Wolf3D_Body", "AdultSundressTop", upper_sleeveless | {"Hips"}, m_top, inflate=0.018, z_min=hips_z - 0.02, z_max=neck_z - 0.03)
        add_skinned_skirt(arm, "AdultSundressSkirt", m_top, hips_z + 0.04, knee_z + 0.05, (0.155, 0.120), (0.245, 0.205))
    elif outfit == "maxi_dress":
        copy_skinned_region(arm, "Wolf3D_Body", "AdultMaxiTop", upper_short | {"Hips"}, m_top, inflate=0.017, z_min=hips_z - 0.02, z_max=neck_z - 0.02)
        add_skinned_skirt(arm, "AdultMaxiSkirt", m_top, hips_z + 0.05, ankle_z + 0.12, (0.155, 0.120), (0.265, 0.225))
    elif outfit == "hoodie_jeans":
        copy_skinned_region(arm, top_src, "AdultHoodie", upper_full, m_top, inflate=top_inf + 0.008, z_min=hips_z - 0.12, z_max=neck_z - 0.01)
        add_rigid_sphere(arm, "Spine2", "AdultHoodBack", 0.112, (sp2.x, sp2.y + 0.088, neck_z - 0.05), m_top, scale=(1.15, 0.72, 0.80))
        copy_skinned_region(arm, pants_src, "AdultJeans", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.02, z_max=hips_z + 0.10)
    elif outfit == "denim_jacket_tee":
        copy_skinned_region(arm, top_src, "AdultDenimJacket", upper_full, m_top, inflate=top_inf + 0.008, z_min=hips_z - 0.12, z_max=neck_z - 0.01)
        copy_skinned_region(arm, pants_src, "AdultDenimPants", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.02, z_max=hips_z + 0.10)
    elif outfit == "leather_jacket":
        m_leather = make_mat("AdultLeather", m_top.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value[:3], roughness=0.36, metallic=0.08)
        copy_skinned_region(arm, top_src, "AdultLeatherJacket", upper_full, m_leather, inflate=top_inf + 0.009, z_min=hips_z - 0.12, z_max=neck_z - 0.01)
        copy_skinned_region(arm, pants_src, "AdultMotoJeans", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.02, z_max=hips_z + 0.10)
    elif outfit == "cardigan_slacks":
        copy_skinned_region(arm, top_src, "AdultCardigan", upper_full | {"Hips"}, m_top, inflate=top_inf + 0.008, z_min=hips_z - 0.12, z_max=neck_z - 0.01)
        copy_skinned_region(arm, pants_src, "AdultCardiganSlacks", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.02, z_max=hips_z + 0.10)
    elif outfit == "polo_chinos":
        copy_skinned_region(arm, top_src, "AdultPolo", upper_short, m_top, inflate=top_inf + 0.004, z_min=hips_z - 0.08, z_max=neck_z - 0.01)
        add_rigid_cyl(arm, "Spine2", "AdultPoloCollar", 0.088, 0.042, (sp2.x, sp2.y + 0.006, neck_z - 0.022), m_acc)
        copy_skinned_region(arm, pants_src, "AdultChinos", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.02, z_max=hips_z + 0.10)
    elif outfit == "athleisure_track":
        copy_skinned_region(arm, top_src, "AdultTrackTop", upper_full, m_top, inflate=top_inf + 0.005, z_min=hips_z - 0.08, z_max=neck_z - 0.01)
        copy_skinned_region(arm, pants_src, "AdultJoggers", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.03, z_max=hips_z + 0.10)
    elif outfit == "puffer_vest_shirt":
        # Miami breathable coastal gilet + shirt (zero marshmallow winter coat)
        copy_skinned_region(arm, top_src, "AdultBaseShirt", upper_short, m_acc, inflate=top_inf + 0.003, z_min=hips_z - 0.03, z_max=neck_z - 0.01)
        copy_skinned_region(arm, top_src, "AdultVestGilet", torso_only, m_top, inflate=top_inf + 0.010, z_min=hips_z - 0.04, z_max=neck_z - 0.02)
        copy_skinned_region(arm, pants_src, "AdultVestJeans", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.02, z_max=hips_z + 0.08)
    elif outfit == "sweater_jeans":
        copy_skinned_region(arm, top_src, "AdultSweater", upper_full, m_top, inflate=top_inf + 0.007, z_min=hips_z - 0.04, z_max=neck_z - 0.005)
        copy_skinned_region(arm, pants_src, "AdultSweaterJeans", legs_full, m_bot, inflate=pants_inf, z_min=ankle_z + 0.02, z_max=hips_z + 0.08)

    if not is_male:
        overlay_groups = (
            upper_sleeveless if outfit == "summer_sundress"
            else upper_short if outfit in ("miami_resort_shirt", "polo_chinos", "athleisure_track", "maxi_dress", "puffer_vest_shirt")
            else upper_full
        )
        copy_skinned_region(arm, top_src, "AdultTopOverlay", overlay_groups, m_top,
                            inflate=0.022, z_min=hips_z + 0.18, z_max=neck_z + 0.04)
        if outfit != "summer_sundress":
            shoulder_z = (arm.matrix_world @ arm.data.bones["LeftShoulder"].head_local).z
            copy_skinned_region(arm, "Wolf3D_Body", "AdultShoulderCaps",
                                {b.name for b in arm.data.bones},
                                m_top, inflate=0.024, z_min=shoulder_z - 0.16, z_max=neck_z + 0.02)
    if not is_male and orig_top is not None:
        waist_groups = {"Spine", "Spine1", "Spine2", "Hips", "LeftUpLeg", "RightUpLeg"}
        # End tops cleanly at waist belt line so trousers never get covered by flared skirt
        copy_skinned_region(arm, "Wolf3D_Outfit_Top", "AdultTopBridge", waist_groups, m_top,
                            inflate=0.006, z_min=hips_z - 0.02, z_max=hips_z + 0.28)
        if outfit not in ("womens_blazer_skirt", "summer_sundress", "maxi_dress", "trench_coat"):
            # Graft fitted trousers covering full thigh+waist without gaps or flared dresses!
            pants_min = (knee_z - 0.09) if outfit == "miami_resort_shirt" else (ankle_z + 0.02)
            graft_fitted_trousers(arm, "AdultGraftedTrousers", m_bot, pants_min, hips_z + 0.04, x_scale=1.02, y_scale=1.02, inflate=0.012)
            # Remove exposed body-leg pants duplicates on pants outfits when full length
            if outfit != "miami_resort_shirt":
                for leg_o in list(bpy.context.scene.objects):
                    if leg_o.type == "MESH" and any(k in leg_o.name for k in ("AdultJeans", "AdultDenimPants", "AdultMotoJeans", "AdultCardiganSlacks", "AdultChinos", "AdultJoggers", "AdultVestJeans", "AdultSweaterJeans")):
                        bpy.data.objects.remove(leg_o, do_unlink=True)

    # Avatar_4's Outfit_Top is a short-sleeve tee: add tapered rigid sleeve cones so
    # long-sleeve outfits (suit, trench, hoodie, sweater...) actually reach the wrists!
    long_sleeve_outfits = {
        "business_suit", "trench_coat", "hoodie_jeans", "denim_jacket_tee",
        "leather_jacket", "cardigan_slacks", "sweater_jeans", "athleisure_track",
    }
    if is_male and base_avatar == "avatar_4.glb" and outfit in long_sleeve_outfits:
        # Skinned sleeves copied from the body's own arms (they bend at the elbow with
        # the wearer) — far more natural than rigid cones strapped to the arm bones.
        sleeve_mat = m_leather if outfit == "leather_jacket" else m_top
        hand_z = (arm.matrix_world @ arm.data.bones["LeftHand"].head_local).z - 0.04
        copy_skinned_region(arm, "Wolf3D_Body", "AdultSleeves",
                            {"LeftShoulder", "RightShoulder", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm"},
                            sleeve_mat, inflate=0.022, z_min=hand_z, z_max=neck_z - 0.02)
        # Shoulder cap: bridges the armpit-front blend zone (Spine2-weighted verts the
        # sleeve copy drops) so deltoids never show bare skin beside the torso copy.
        shoulder_z = (arm.matrix_world @ arm.data.bones["LeftShoulder"].head_local).z
        copy_skinned_region(arm, "Wolf3D_Body", "AdultShoulderCaps",
                            {b.name for b in arm.data.bones},
                            sleeve_mat, inflate=0.034, z_min=shoulder_z - 0.22, z_max=neck_z + 0.02)

    # Male bases (avatar_2/4/6) have a vertex-free neck gap bridged by a thin skin
    # cylinder; low garment necklines leave it exposed as a long bare neck. A short
    # collar cylinder in the top garment colour covers the lower neck (the sweater
    # turtleneck already does this, so skip it there).
    if is_male and outfit != "sweater_jeans":
        neck_p = arm.matrix_world @ arm.data.bones["Neck"].head_local
        add_rigid_cyl(arm, "Neck", "AdultCollar", 0.098, 0.100, (neck_p.x, neck_p.y + 0.004, neck_z + 0.030), m_top)

    # Remove temporary source garment meshes on male bases so originals don't double-render!
    if orig_top is not None:
        bpy.data.objects.remove(orig_top, do_unlink=True)
    if orig_bottom is not None:
        bpy.data.objects.remove(orig_bottom, do_unlink=True)


def add_adult_footwear(arm, style, shoe_mat, sole_mat):
    for side, foot_bone, leg_bone in (("L", "LeftFoot", "LeftLeg"), ("R", "RightFoot", "RightLeg")):
        fb = arm.data.bones.get(foot_bone)
        if not fb:
            continue
        fp = arm.matrix_world @ fb.head_local
        if style == "boots":
            add_rigid_cyl(arm, leg_bone, f"AdultBootShaft_{side}", 0.068, 0.26, (fp.x, fp.y + 0.008, fp.z + 0.13), shoe_mat)
            add_rigid_box(arm, foot_bone, f"AdultBootFoot_{side}", (0.112, 0.270, 0.095), (fp.x, fp.y - 0.062, 0.06), shoe_mat, bevel=0.024)
            add_rigid_box(arm, foot_bone, f"AdultBootSole_{side}", (0.116, 0.278, 0.030), (fp.x, fp.y - 0.062, 0.015), sole_mat, bevel=0.008)
        elif style == "heels":
            add_rigid_box(arm, foot_bone, f"AdultHeelUpper_{side}", (0.096, 0.245, 0.068), (fp.x, fp.y - 0.058, 0.048), shoe_mat, bevel=0.020)
            add_rigid_cyl(arm, foot_bone, f"AdultHeelPost_{side}", 0.016, 0.065, (fp.x, fp.y + 0.032, 0.032), shoe_mat)
        elif style == "sandals":
            add_rigid_box(arm, foot_bone, f"AdultSandalSole_{side}", (0.104, 0.255, 0.022), (fp.x, fp.y - 0.058, 0.011), sole_mat, bevel=0.007)
            add_rigid_box(arm, foot_bone, f"AdultSandalStrap_{side}", (0.106, 0.055, 0.032), (fp.x, fp.y - 0.120, 0.038), shoe_mat, bevel=0.007)
        elif style == "loafers":
            add_rigid_box(arm, foot_bone, f"AdultLoafer_{side}", (0.106, 0.265, 0.082), (fp.x, fp.y - 0.060, 0.052), shoe_mat, bevel=0.022)
            add_rigid_box(arm, foot_bone, f"AdultLoaferSole_{side}", (0.110, 0.272, 0.024), (fp.x, fp.y - 0.060, 0.012), sole_mat, bevel=0.006)
        else:  # sneakers
            add_rigid_box(arm, foot_bone, f"AdultSneaker_{side}", (0.108, 0.262, 0.088), (fp.x, fp.y - 0.058, 0.056), shoe_mat, bevel=0.024)
            add_rigid_box(arm, foot_bone, f"AdultSneakerSole_{side}", (0.114, 0.272, 0.030), (fp.x, fp.y - 0.058, 0.015), sole_mat, bevel=0.008)


def add_hair_shell(arm, name, centre, r, scale_vec, mat, front_clip=-0.10, bottom_drop=0.40, front_z=0.50):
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


def add_adult_hair_and_beard(arm, hair_style, beard_style, hair_mat, hat_mat, hat2_mat):
    hp = arm.matrix_world @ arm.data.bones["Head"].head_local

    if hair_style == "long_wavy":
        add_hair_shell(arm, "AdultHairCrown", (hp.x, hp.y + 0.016, hp.z + 0.104), 0.127, (1.03, 1.07, 1.02), hair_mat, front_clip=-0.20, bottom_drop=0.35, front_z=0.36)
        add_rigid_sphere(arm, "Head", "AdultHairBackLong", 0.105, (hp.x, hp.y + 0.068, hp.z - 0.030), hair_mat, scale=(1.12, 0.62, 1.85))
        for sx in (-1.0, 1.0):
            add_rigid_sphere(arm, "Head", f"AdultHairSideL_{sx}", 0.050, (hp.x + sx * 0.100, hp.y + 0.015, hp.z - 0.030), hair_mat, scale=(0.60, 0.90, 2.0))
    elif hair_style == "chin_bob":
        add_hair_shell(arm, "AdultBobCrown", (hp.x, hp.y + 0.004, hp.z + 0.118), 0.134, (1.06, 1.14, 1.16), hair_mat, front_clip=-0.15, bottom_drop=0.55, front_z=0.24)
        add_rigid_sphere(arm, "Head", "AdultBobBack", 0.100, (hp.x, hp.y + 0.058, hp.z + 0.010), hair_mat, scale=(1.10, 0.66, 1.25))
    elif hair_style == "high_bun":
        add_hair_shell(arm, "AdultBunCrown", (hp.x, hp.y + 0.014, hp.z + 0.102), 0.124, (1.02, 1.05, 1.00), hair_mat, front_clip=-0.20, bottom_drop=0.40, front_z=0.39)
        add_rigid_sphere(arm, "Head", "AdultTopBun", 0.058, (hp.x, hp.y + 0.032, hp.z + 0.198), hair_mat)
    elif hair_style == "sleek_ponytail":
        add_hair_shell(arm, "AdultPonyCrown", (hp.x, hp.y + 0.014, hp.z + 0.102), 0.124, (1.02, 1.05, 1.00), hair_mat, front_clip=-0.20, bottom_drop=0.40, front_z=0.39)
        add_rigid_sphere(arm, "Head", "AdultPonyBand", 0.026, (hp.x, hp.y + 0.102, hp.z + 0.132), hat_mat)
        add_rigid_sphere(arm, "Head", "AdultPonyTail", 0.055, (hp.x, hp.y + 0.122, hp.z + 0.055), hair_mat, scale=(0.78, 0.80, 1.70), rot=(math.radians(-12), 0, 0))
        add_rigid_sphere(arm, "Head", "AdultPonyTip", 0.040, (hp.x, hp.y + 0.142, hp.z - 0.055), hair_mat, scale=(0.70, 0.75, 1.50), rot=(math.radians(-12), 0, 0))
    elif hair_style == "afro_natural":
        # Halo shell with the whole face quadrant cut away — afro silhouette, visible face.
        add_hair_shell(arm, "AdultAfro", (hp.x, hp.y + 0.034, hp.z + 0.122), 0.138, (1.05, 1.05, 1.02), hair_mat, front_clip=0.10, bottom_drop=0.22, front_z=0.28)
    elif hair_style == "pixie_short":
        add_hair_shell(arm, "AdultPixie", (hp.x, hp.y + 0.010, hp.z + 0.124), 0.130, (1.04, 1.08, 1.13), hair_mat, front_clip=-0.20, bottom_drop=0.32, front_z=0.20)
    elif hair_style == "sun_hat_resort":
        add_hair_shell(arm, "AdultSunHair", (hp.x, hp.y + 0.024, hp.z + 0.072), 0.116, (1.04, 1.06, 0.90), hair_mat, bottom_drop=0.55)
        add_rigid_sphere(arm, "Head", "AdultSunHairBack", 0.096, (hp.x, hp.y + 0.062, hp.z - 0.030), hair_mat, scale=(1.08, 0.62, 1.55))
        add_rigid_cyl(arm, "Head", "AdultSunBrim", 0.235, 0.012, (hp.x, hp.y + 0.006, hp.z + 0.128), hat_mat, rot=(math.radians(6), 0, 0), segs=22)
        add_rigid_cyl(arm, "Head", "AdultSunCrown", 0.112, 0.085, (hp.x, hp.y + 0.008, hp.z + 0.168), hat_mat, rot=(math.radians(6), 0, 0), segs=18)
        add_rigid_cyl(arm, "Head", "AdultSunRibbon", 0.116, 0.022, (hp.x, hp.y + 0.008, hp.z + 0.138), hat2_mat, rot=(math.radians(6), 0, 0), segs=18)
    elif hair_style == "short_sidepart":
        add_hair_shell(arm, "AdultMaleHair", (hp.x, hp.y - 0.006, hp.z + 0.124), 0.130, (1.04, 1.08, 1.15), hair_mat, front_clip=-0.25, bottom_drop=0.30, front_z=0.24)
    elif hair_style == "fade_buzz":
        # Very short shell ending high on the skull (clean fade hairline).
        add_hair_shell(arm, "AdultFade", (hp.x, hp.y + 0.010, hp.z + 0.124), 0.126, (1.02, 1.06, 1.11), hair_mat, front_clip=-0.25, bottom_drop=0.02, front_z=0.26)
    elif hair_style == "curly_top":
        add_hair_shell(arm, "AdultCurlBase", (hp.x, hp.y + 0.010, hp.z + 0.122), 0.128, (1.04, 1.08, 1.13), hair_mat, front_clip=-0.25, bottom_drop=0.35, front_z=0.26)
        for cx, cy, cz, r in ((-0.052, -0.040, 0.160, 0.044), (0.0, -0.052, 0.170, 0.048), (0.052, -0.040, 0.160, 0.044), (-0.068, 0.022, 0.150, 0.046), (0.068, 0.022, 0.150, 0.046)):
            add_rigid_sphere(arm, "Head", f"AdultCurl_{cx}_{cy}", r, (hp.x + cx, hp.y + cy, hp.z + cz), hair_mat, segs=10)
    elif hair_style == "swept_back":
        add_hair_shell(arm, "AdultSwept", (hp.x, hp.y + 0.016, hp.z + 0.124), 0.130, (1.04, 1.10, 1.15), hair_mat, front_clip=-0.10, bottom_drop=0.32, front_z=0.24)
        add_rigid_sphere(arm, "Head", "AdultSweptRidge", 0.086, (hp.x, hp.y + 0.042, hp.z + 0.152), hair_mat, scale=(1.05, 0.95, 0.46))
    elif hair_style == "fedora_hat":
        add_hair_shell(arm, "AdultFedHair", (hp.x, hp.y + 0.018, hp.z + 0.082), 0.111, (1.02, 1.05, 0.78), hair_mat, bottom_drop=0.45)
        add_rigid_cyl(arm, "Head", "AdultFedBrim", 0.172, 0.012, (hp.x, hp.y + 0.002, hp.z + 0.128), hat_mat, rot=(math.radians(8), 0, 0), segs=20)
        add_rigid_cone(arm, "Head", "AdultFedCrown", 0.110, 0.092, 0.100, (hp.x, hp.y + 0.004, hp.z + 0.176), hat_mat, rot=(math.radians(8), 0, 0))
        add_rigid_cyl(arm, "Head", "AdultFedBand", 0.111, 0.024, (hp.x, hp.y + 0.004, hp.z + 0.144), hat2_mat, rot=(math.radians(8), 0, 0))
    elif hair_style == "baseball_cap":
        add_hair_shell(arm, "AdultCapHair", (hp.x, hp.y + 0.020, hp.z + 0.082), 0.111, (1.02, 1.05, 0.80), hair_mat, bottom_drop=0.50)
        add_hair_shell(arm, "AdultCapDome", (hp.x, hp.y + 0.008, hp.z + 0.108), 0.119, (1.04, 1.08, 0.82), hat_mat, front_clip=None, bottom_drop=-0.08)
        add_rigid_box(arm, "Head", "AdultCapBrim", (0.155, 0.100, 0.014), (hp.x, hp.y - 0.055, hp.z + 0.115), hat_mat, rot=(math.radians(18), 0, 0), bevel=0.006)
    elif hair_style == "beanie_casual":
        add_hair_shell(arm, "AdultBeanieHair", (hp.x, hp.y + 0.020, hp.z + 0.080), 0.111, (1.02, 1.05, 0.80), hair_mat, bottom_drop=0.50)
        add_hair_shell(arm, "AdultBeanieDome", (hp.x, hp.y + 0.010, hp.z + 0.122), 0.121, (1.04, 1.08, 0.96), hat_mat, front_clip=None, bottom_drop=-0.08)
        add_rigid_cyl(arm, "Head", "AdultBeanieCuff", 0.122, 0.042, (hp.x, hp.y + 0.010, hp.z + 0.112), hat2_mat, rot=(math.radians(4), 0, 0))
    # bald_clean: intentionally clean head!

    # Facial hair deeply embedded so only a natural jaw/chin shell emerges from the skin.
    if beard_style == "full_beard":
        add_rigid_sphere(arm, "Head", "AdultBeardJaw", 0.070, (hp.x, hp.y - 0.038, hp.z + 0.004), hair_mat, scale=(1.02, 0.80, 0.88))
        add_rigid_box(arm, "Head", "AdultBeardStache", (0.052, 0.020, 0.015), (hp.x, hp.y - 0.104, hp.z + 0.014), hair_mat, bevel=0.005)
    elif beard_style == "goatee":
        add_rigid_sphere(arm, "Head", "AdultGoatee", 0.033, (hp.x, hp.y - 0.060, hp.z - 0.024), hair_mat, scale=(0.92, 0.75, 0.98))
        add_rigid_box(arm, "Head", "AdultGoateeStache", (0.048, 0.018, 0.013), (hp.x, hp.y - 0.104, hp.z + 0.014), hair_mat, bevel=0.004)
    elif beard_style == "mustache":
        add_rigid_box(arm, "Head", "AdultMustache", (0.050, 0.016, 0.012), (hp.x, hp.y - 0.098, hp.z + 0.014), hair_mat, bevel=0.004)


def add_adult_accessory(arm, accessory, acc_mat, dark_mat):
    hp = arm.matrix_world @ arm.data.bones["Head"].head_local
    sp2 = arm.matrix_world @ arm.data.bones["Spine2"].head_local
    hips_p = arm.matrix_world @ arm.data.bones["Hips"].head_local

    if accessory == "sunglasses":
        shade_mat = make_mat("AdultShades", (0.04, 0.05, 0.065), roughness=0.09, metallic=0.14)
        for sx in (-1.0, 1.0):
            add_rigid_box(arm, "Head", f"AdultShade_{sx}", (0.046, 0.008, 0.025), (hp.x + sx * 0.035, hp.y - 0.104, hp.z + 0.072), shade_mat, rot=(0, 0, sx * -0.10), bevel=0.003)
            add_rigid_box(arm, "Head", f"AdultTemple_{sx}", (0.006, 0.095, 0.007), (hp.x + sx * 0.060, hp.y - 0.052, hp.z + 0.076), dark_mat, bevel=0.002)
        add_rigid_box(arm, "Head", "AdultShadeBridge", (0.020, 0.008, 0.006), (hp.x, hp.y - 0.106, hp.z + 0.078), dark_mat, bevel=0.002)
    elif accessory == "backpack":
        add_rigid_box(arm, "Spine2", "AdultPackBody", (0.21, 0.085, 0.26), (sp2.x, sp2.y + 0.130, sp2.z - 0.03), acc_mat, bevel=0.030)
        add_rigid_box(arm, "Spine2", "AdultPackPocket", (0.15, 0.035, 0.11), (sp2.x, sp2.y + 0.172, sp2.z - 0.08), dark_mat, bevel=0.014)
        for sx in (-0.075, 0.075):
            add_rigid_box(arm, "Spine2", f"AdultPackStrap_{sx}", (0.022, 0.095, 0.014), (sp2.x + sx, sp2.y + 0.055, sp2.z + 0.112), dark_mat, bevel=0.004)
    elif accessory == "messenger":
        add_rigid_box(arm, "Hips", "AdultMsgBag", (0.070, 0.18, 0.16), (hips_p.x + 0.170, hips_p.y + 0.02, hips_p.z - 0.03), acc_mat, bevel=0.024)
    elif accessory == "tote":
        add_rigid_box(arm, "Hips", "AdultToteBag", (0.068, 0.17, 0.17), (hips_p.x - 0.168, hips_p.y + 0.02, hips_p.z - 0.04), acc_mat, bevel=0.022)
    elif accessory == "headphones":
        for sx in (-1.0, 1.0):
            add_rigid_cyl(arm, "Head", f"AdultHpCup_{sx}", 0.025, 0.015, (hp.x + sx * 0.106, hp.y + 0.004, hp.z + 0.052), acc_mat, rot=(0, math.pi * 0.5, 0))
            add_rigid_box(arm, "Head", f"AdultHpArm_{sx}", (0.010, 0.013, 0.102), (hp.x + sx * 0.105, hp.y + 0.004, hp.z + 0.112), dark_mat, bevel=0.003)
        add_rigid_box(arm, "Head", "AdultHpBand", (0.210, 0.015, 0.012), (hp.x, hp.y + 0.004, hp.z + 0.160), acc_mat, bevel=0.004)


# 40 Hand-Curated Distinct Adult Archetypes (20 Women + 20 Men)
# (filename, base_avatar, is_male, build, skin, hair_style, hair_rgb, beard, outfit, top_rgb, bot_rgb, acc_rgb, shoe_style, shoe_rgb, accessory)
ADULT_SPECS = [
    # --- 20 Diverse Women (adult_01..adult_20) ---
    ("adult_01.glb", "avatar_3.glb", False, "slim",     "light_warm", "high_bun",       (0.18, 0.11, 0.07), "none", "womens_blazer_skirt", (0.14, 0.22, 0.38), (0.14, 0.20, 0.34), (0.94, 0.90, 0.86), "heels",    (0.14, 0.14, 0.18), "tote"),
    ("adult_02.glb", "avatar_1.glb", False, "average",  "warm_brown", "afro_natural",   (0.08, 0.06, 0.06), "none", "summer_sundress",     (0.95, 0.62, 0.16), (0.95, 0.62, 0.16), (0.20, 0.64, 0.58), "sandals",  (0.68, 0.42, 0.22), "sunglasses"),
    ("adult_03.glb", "avatar_3.glb", False, "average",  "olive",      "long_wavy",      (0.16, 0.10, 0.07), "none", "trench_coat",         (0.76, 0.64, 0.48), (0.16, 0.18, 0.24), (0.68, 0.18, 0.24), "boots",    (0.28, 0.16, 0.12), "scarf"),
    ("adult_04.glb", "avatar_1.glb", False, "slim",     "fair",       "sun_hat_resort", (0.76, 0.58, 0.30), "none", "maxi_dress",          (0.18, 0.66, 0.78), (0.18, 0.66, 0.78), (0.94, 0.82, 0.52), "sandals",  (0.84, 0.72, 0.52), "sunglasses"),
    ("adult_05.glb", "avatar_3.glb", False, "athletic", "golden_tan", "sleek_ponytail", (0.14, 0.09, 0.06), "none", "athleisure_track",    (0.86, 0.28, 0.46), (0.16, 0.18, 0.24), (0.96, 0.94, 0.96), "sneakers", (0.94, 0.34, 0.52), "headphones"),
    ("adult_06.glb", "avatar_1.glb", False, "average",  "fair",       "chin_bob",       (0.78, 0.78, 0.82), "none", "cardigan_slacks",     (0.56, 0.46, 0.72), (0.26, 0.28, 0.34), (0.92, 0.88, 0.84), "loafers",  (0.32, 0.26, 0.24), "eyeglasses"), # Senior woman!
    ("adult_07.glb", "avatar_3.glb", False, "average",  "deep_brown", "sleek_ponytail", (0.07, 0.06, 0.06), "none", "business_suit",       (0.46, 0.14, 0.24), (0.42, 0.12, 0.22), (0.94, 0.78, 0.28), "heels",    (0.16, 0.14, 0.16), "tote"),
    ("adult_08.glb", "avatar_1.glb", False, "slim",     "light_warm", "long_wavy",      (0.66, 0.26, 0.12), "none", "denim_jacket_tee",    (0.24, 0.42, 0.68), (0.18, 0.20, 0.24), (0.96, 0.92, 0.84), "sneakers", (0.94, 0.94, 0.96), "backpack"),
    ("adult_09.glb", "avatar_3.glb", False, "broad",    "olive",      "high_bun",       (0.22, 0.14, 0.08), "none", "sweater_jeans",       (0.20, 0.54, 0.46), (0.20, 0.30, 0.48), (0.86, 0.68, 0.36), "boots",    (0.36, 0.22, 0.14), "messenger"),
    ("adult_10.glb", "avatar_1.glb", False, "average",  "warm_brown", "chin_bob",       (0.10, 0.07, 0.06), "none", "leather_jacket",      (0.14, 0.14, 0.16), (0.22, 0.34, 0.56), (0.88, 0.24, 0.30), "boots",    (0.14, 0.14, 0.16), "sunglasses"),
    ("adult_11.glb", "avatar_3.glb", False, "slim",     "golden_tan", "long_wavy",      (0.16, 0.10, 0.07), "none", "summer_sundress",     (0.92, 0.34, 0.44), (0.92, 0.34, 0.44), (0.96, 0.88, 0.72), "sandals",  (0.76, 0.56, 0.38), "tote"),
    ("adult_12.glb", "avatar_1.glb", False, "athletic", "fair",       "baseball_cap",   (0.58, 0.38, 0.18), "none", "hoodie_jeans",        (0.28, 0.56, 0.84), (0.20, 0.24, 0.34), (0.96, 0.48, 0.26), "sneakers", (0.92, 0.92, 0.95), "backpack"),
    ("adult_13.glb", "avatar_3.glb", False, "average",  "deep_brown", "pixie_short",    (0.08, 0.06, 0.06), "none", "womens_blazer_skirt", (0.22, 0.52, 0.46), (0.18, 0.20, 0.24), (0.96, 0.84, 0.32), "heels",    (0.22, 0.18, 0.16), "eyeglasses"),
    ("adult_14.glb", "avatar_1.glb", False, "average",  "olive",      "beanie_casual",  (0.24, 0.14, 0.08), "none", "puffer_vest_shirt",   (0.78, 0.24, 0.28), (0.22, 0.30, 0.44), (0.92, 0.90, 0.86), "boots",    (0.42, 0.28, 0.18), "backpack"),
    ("adult_15.glb", "avatar_3.glb", False, "slim",     "light_warm", "chin_bob",       (0.14, 0.10, 0.08), "none", "polo_chinos",         (0.96, 0.74, 0.22), (0.76, 0.68, 0.54), (0.16, 0.34, 0.62), "loafers",  (0.54, 0.36, 0.22), "sunglasses"),
    ("adult_16.glb", "avatar_1.glb", False, "broad",    "warm_brown", "sun_hat_resort", (0.10, 0.07, 0.06), "none", "miami_resort_shirt",  (0.22, 0.72, 0.62), (0.94, 0.90, 0.82), (0.94, 0.78, 0.44), "sandals",  (0.64, 0.44, 0.26), "tote"),
    ("adult_17.glb", "avatar_3.glb", False, "average",  "fair",       "sleek_ponytail", (0.72, 0.54, 0.26), "none", "sweater_jeans",       (0.88, 0.48, 0.56), (0.18, 0.22, 0.32), (0.24, 0.64, 0.74), "sneakers", (0.94, 0.94, 0.96), "scarf"),
    ("adult_18.glb", "avatar_1.glb", False, "average",  "golden_tan", "afro_natural",   (0.12, 0.08, 0.06), "none", "trench_coat",         (0.26, 0.34, 0.26), (0.18, 0.18, 0.22), (0.86, 0.64, 0.28), "boots",    (0.20, 0.16, 0.14), "messenger"),
    ("adult_19.glb", "avatar_3.glb", False, "slim",     "deep_brown", "high_bun",       (0.76, 0.76, 0.80), "none", "cardigan_slacks",     (0.20, 0.48, 0.66), (0.74, 0.68, 0.58), (0.94, 0.86, 0.40), "loafers",  (0.36, 0.24, 0.18), "eyeglasses"), # Senior woman!
    ("adult_20.glb", "avatar_1.glb", False, "athletic", "olive",      "pixie_short",    (0.32, 0.18, 0.10), "none", "maxi_dress",          (0.62, 0.26, 0.68), (0.62, 0.26, 0.68), (0.96, 0.76, 0.24), "sandals",  (0.42, 0.28, 0.18), "sunglasses"),

    # --- 20 Diverse Men (adult_21..adult_40) ---
    ("adult_21.glb", "avatar_4.glb", True, "average",  "light_warm", "short_sidepart", (0.20, 0.13, 0.08), "none",       "business_suit",      (0.14, 0.18, 0.30), (0.14, 0.18, 0.30), (0.78, 0.16, 0.20), "loafers",  (0.22, 0.14, 0.10), "messenger"),
    ("adult_22.glb", "avatar_4.glb", True, "broad",    "warm_brown", "fade_buzz",      (0.08, 0.06, 0.06), "full_beard", "miami_resort_shirt", (0.16, 0.66, 0.74), (0.78, 0.70, 0.54), (0.96, 0.48, 0.24), "sandals",  (0.48, 0.32, 0.20), "sunglasses"),
    ("adult_23.glb", "avatar_4.glb", True, "athletic", "golden_tan", "curly_top",      (0.14, 0.09, 0.06), "goatee",     "athleisure_track",   (0.18, 0.42, 0.78), (0.16, 0.18, 0.24), (0.96, 0.74, 0.16), "sneakers", (0.92, 0.92, 0.96), "headphones"),
    ("adult_24.glb", "avatar_4.glb", True, "average",  "fair",       "short_sidepart", (0.78, 0.78, 0.82), "mustache",   "cardigan_slacks",    (0.32, 0.46, 0.38), (0.68, 0.62, 0.50), (0.86, 0.76, 0.56), "loafers",  (0.34, 0.22, 0.14), "eyeglasses"), # Senior man!
    ("adult_25.glb", "avatar_4.glb", True, "average",  "deep_brown", "bald_clean",     (0.08, 0.06, 0.06), "full_beard", "business_suit",      (0.28, 0.30, 0.34), (0.26, 0.28, 0.32), (0.18, 0.54, 0.74), "loafers",  (0.14, 0.14, 0.16), "sunglasses"),
    ("adult_26.glb", "avatar_4.glb", True, "slim",     "olive",      "swept_back",     (0.18, 0.11, 0.07), "none",       "leather_jacket",     (0.28, 0.16, 0.12), (0.18, 0.24, 0.38), (0.92, 0.90, 0.86), "boots",    (0.24, 0.14, 0.10), "sunglasses"),
    ("adult_27.glb", "avatar_4.glb", True, "broad",    "light_warm", "baseball_cap",   (0.34, 0.22, 0.12), "goatee",     "hoodie_jeans",       (0.76, 0.22, 0.24), (0.20, 0.30, 0.48), (0.16, 0.24, 0.42), "sneakers", (0.92, 0.92, 0.95), "backpack"),
    ("adult_28.glb", "avatar_4.glb", True, "average",  "golden_tan", "fedora_hat",     (0.14, 0.10, 0.07), "mustache",   "miami_resort_shirt", (0.94, 0.44, 0.36), (0.92, 0.88, 0.78), (0.86, 0.76, 0.56), "loafers",  (0.62, 0.44, 0.26), "sunglasses"),
    ("adult_29.glb", "avatar_4.glb", True, "slim",     "fair",       "beanie_casual",  (0.68, 0.30, 0.12), "full_beard", "denim_jacket_tee",   (0.24, 0.40, 0.64), (0.22, 0.22, 0.26), (0.94, 0.66, 0.18), "boots",    (0.44, 0.28, 0.16), "backpack"),
    ("adult_30.glb", "avatar_4.glb", True, "athletic", "deep_brown", "fade_buzz",      (0.07, 0.06, 0.06), "none",       "polo_chinos",        (0.96, 0.76, 0.18), (0.18, 0.24, 0.36), (0.14, 0.18, 0.28), "sneakers", (0.94, 0.94, 0.96), "backpack"),
    ("adult_31.glb", "avatar_4.glb", True, "average",  "olive",      "short_sidepart", (0.16, 0.10, 0.07), "none",       "trench_coat",        (0.22, 0.24, 0.28), (0.18, 0.20, 0.24), (0.76, 0.20, 0.24), "loafers",  (0.14, 0.14, 0.16), "scarf"),
    ("adult_32.glb", "avatar_4.glb", True, "broad",    "warm_brown", "curly_top",      (0.10, 0.07, 0.06), "full_beard", "puffer_vest_shirt",  (0.16, 0.48, 0.36), (0.20, 0.28, 0.44), (0.86, 0.36, 0.20), "boots",    (0.32, 0.20, 0.14), "backpack"),
    ("adult_33.glb", "avatar_4.glb", True, "average",  "light_warm", "swept_back",     (0.64, 0.48, 0.24), "none",       "polo_chinos",        (0.20, 0.56, 0.78), (0.74, 0.66, 0.52), (0.94, 0.92, 0.88), "loafers",  (0.48, 0.32, 0.20), "sunglasses"),
    ("adult_34.glb", "avatar_4.glb", True, "slim",     "fair",       "curly_top",      (0.28, 0.18, 0.10), "none",       "sweater_jeans",      (0.54, 0.22, 0.28), (0.18, 0.24, 0.36), (0.92, 0.88, 0.80), "sneakers", (0.88, 0.88, 0.90), "eyeglasses"),
    ("adult_35.glb", "avatar_4.glb", True, "athletic", "warm_brown", "baseball_cap",   (0.09, 0.07, 0.06), "goatee",     "athleisure_track",   (0.22, 0.68, 0.52), (0.16, 0.18, 0.22), (0.98, 0.82, 0.22), "sneakers", (0.22, 0.68, 0.52), "backpack"),
    ("adult_36.glb", "avatar_4.glb", True, "average",  "olive",      "bald_clean",     (0.76, 0.76, 0.80), "mustache",   "cardigan_slacks",    (0.22, 0.32, 0.54), (0.30, 0.32, 0.36), (0.84, 0.66, 0.30), "loafers",  (0.26, 0.18, 0.14), "eyeglasses"), # Senior man!
    ("adult_37.glb", "avatar_4.glb", True, "broad",    "golden_tan", "fade_buzz",      (0.14, 0.09, 0.06), "full_beard", "hoodie_jeans",       (0.22, 0.24, 0.30), (0.26, 0.38, 0.58), (0.96, 0.52, 0.18), "sneakers", (0.94, 0.52, 0.20), "headphones"),
    ("adult_38.glb", "avatar_4.glb", True, "average",  "deep_brown", "fedora_hat",     (0.08, 0.06, 0.06), "goatee",     "business_suit",      (0.68, 0.62, 0.52), (0.64, 0.58, 0.48), (0.18, 0.44, 0.56), "loafers",  (0.42, 0.26, 0.16), "messenger"),
    ("adult_39.glb", "avatar_4.glb", True, "slim",     "light_warm", "short_sidepart", (0.24, 0.14, 0.08), "none",       "denim_jacket_tee",   (0.18, 0.28, 0.44), (0.72, 0.62, 0.46), (0.22, 0.70, 0.62), "sneakers", (0.92, 0.92, 0.94), "messenger"),
    ("adult_40.glb", "avatar_4.glb", True, "athletic", "fair",       "swept_back",     (0.76, 0.76, 0.80), "full_beard", "sweater_jeans",      (0.24, 0.36, 0.52), (0.20, 0.22, 0.28), (0.82, 0.34, 0.22), "boots",    (0.36, 0.24, 0.16), "scarf"), # Distinguished silver-haired traveler!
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
    print(f"[adult-gen] Wrote {filename} ({kb:.1f} KB)")


def build_adult(spec):
    (
        filename,
        base_avatar,
        is_male,
        build,
        skin,
        hair_style,
        hair_rgb,
        beard_style,
        outfit,
        top_rgb,
        bot_rgb,
        acc_rgb,
        shoe_style,
        shoe_rgb,
        accessory,
    ) = spec

    arm = load_adult_base(base_avatar)
    apply_build_variation(arm, build)

    m_top = make_mat("AdultTop", top_rgb, roughness=0.74)
    m_bot = make_mat("AdultBot", bot_rgb, roughness=0.78)
    m_acc = make_mat("AdultAcc", acc_rgb, roughness=0.62)
    m_shoe = make_mat("AdultShoe", shoe_rgb, roughness=0.52)
    m_white = make_mat("AdultWhite", (0.95, 0.95, 0.96), roughness=0.58)
    m_dark = make_mat("AdultDark", (0.14, 0.15, 0.18), roughness=0.55)
    m_hair = make_mat("AdultHair", hair_rgb, roughness=0.64)

    # Double-sided garments: any residual panel gap renders the far inside instead of seeing through!
    m_top.use_backface_culling = False
    m_bot.use_backface_culling = False
    build_adult_outfit(arm, is_male, outfit, m_top, m_bot, m_acc, m_white, m_dark, base_avatar)
    add_adult_footwear(arm, shoe_style, m_shoe, m_white if shoe_style == "sneakers" else m_dark)
    add_adult_hair_and_beard(arm, hair_style, beard_style, m_hair, m_acc, m_top)
    add_adult_accessory(arm, accessory, m_acc, m_dark)

    optimize_and_tint_skin(skin)
    export_glb(filename)


if __name__ == "__main__":
    only = set(sys.argv[sys.argv.index("--") + 1 :]) if "--" in sys.argv else None
    for spec in ADULT_SPECS:
        if only and spec[0] not in only:
            continue
        build_adult(spec)
    print(f"[adult-gen] Done generating {len(ADULT_SPECS)} additional adult models!")
