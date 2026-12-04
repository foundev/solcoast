"""
Builds the modern Sol Coast protagonist GLB (`public/assets/models/player_protagonist.glb`)
rigged to the exact 67-bone Ready Player Me skeleton (`avatar_4.glb` base + modern layered
hair grafted from `avatar_2.glb`) for 100% compatibility with all locomotion mocap clips,
67-bone melee combat animations, seated driving poses, and Rapier3D ragdoll physics.

Design — Modern Miami Coastal Luxury-Streetwear:
  - Realistic athletic protagonist head (`avatar_4.glb`: warm coastal complexion, sharp
    trimmed jaw beard, natural eyes) paired with dark espresso modern layered crop hair
  - Tailored open-front midnight-navy coastal bomber/overshirt jacket cloned directly from
    the native rigged torso topology (zero spikes, seamless shoulder drape) with ribbed
    bomber collar & hem, brushed-titanium zippers, slanted welt pockets, rear collar bar,
    and 3/4 rolled-cuff sleeves showing athletic forearms
  - Crisp alabaster heavyweight crewneck tee visible down the open jacket front
  - Sleek brushed-titanium chronograph watch on left wrist
  - Subtle fine brushed-silver chain resting cleanly against the tee collar
  - Tailored slim dark-charcoal chinos with matte-black leather belt & titanium buckle
  - Crisp white leather low-top sneakers with architectural stone midsole & teal heel tab
  - Sculpted curved modern wayfarer sunglasses with polarized dark lenses

Run:
  blender --background --python scripts/generate-blender-protagonist.py
  node scripts/compress-props.mjs public/assets/models/player_protagonist.glb
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models"))


def srgb(r, g, b):
    """Converts sRGB 0..1 color to Blender Principled BSDF linear RGB."""
    def ch(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (ch(r), ch(g), ch(b))


def make_mat(name, srgb_color, roughness=0.62, metallic=0.0, coat=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*srgb(*srgb_color), 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat > 0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.06
    return mat


def find_mesh(substr):
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and substr.lower() in o.name.lower():
            return o
    return None


def set_mesh_mat(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def mesh_bvh(objs):
    """Builds a watertight BVHTree over intact meshes (never leaves ray holes!)."""
    bm = bmesh.new()
    for obj in objs:
        if obj is None or obj.type != "MESH":
            continue
        tmp = bmesh.new()
        tmp.from_mesh(obj.data)
        tmp.transform(obj.matrix_world)
        verts_map = [bm.verts.new(v.co) for v in tmp.verts]
        for f in tmp.faces:
            try:
                bm.faces.new([verts_map[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp.free()
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    return tree


def bind_like(obj, arm, weight_src=None, rigid_bone=None):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    if weight_src is not None:
        mod = obj.modifiers.new("WeightXfer", "DATA_TRANSFER")
        mod.object = weight_src
        mod.use_vert_data = True
        mod.data_types_verts = {"VGROUP_WEIGHTS"}
        mod.vert_mapping = "POLYINTERP_NEAREST"
        mod.layers_vgroup_select_src = "ALL"
        mod.layers_vgroup_select_dst = "NAME"
        bpy.ops.object.datalayout_transfer(modifier=mod.name)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    elif rigid_bone is not None:
        vg = obj.vertex_groups.new(name=rigid_bone)
        vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    obj.parent = arm
    obj.matrix_parent_inverse = arm.matrix_world.inverted()
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm


def projected_sheet(
    name,
    nu,
    nv,
    ray_fn,
    bvh,
    mat,
    offset=0.008,
    extra_fn=None,
    thickness=0.004,
    closed_u=False,
    z_clamp=None,
):
    verts = []
    grid = []
    for j in range(nv + 1):
        row = []
        v = j / nv
        for i in range(nu + (0 if closed_u else 1)):
            u = i / nu
            origin, direction = ray_fn(u, v)
            origin = Vector(origin)
            direction = Vector(direction).normalized()
            hit, normal, _idx, _dist = bvh.ray_cast(origin, direction)
            if hit is None:
                near_pt = origin + direction * 0.35
                hit, normal, _idx, _dist = bvh.find_nearest(near_pt)
            if hit is None:
                hit = origin + direction * 0.35
                normal = -direction
            elif normal.dot(direction) > 0:
                normal = -normal
            if z_clamp is not None:
                hit = Vector((hit.x, hit.y, max(z_clamp[0], min(z_clamp[1], hit.z))))
            off = offset + (extra_fn(u, v) if extra_fn else 0.0)
            row.append(len(verts))
            verts.append(hit + normal * off)
        grid.append(row)
    faces = []
    for j in range(nv):
        for i in range(nu):
            i2 = (i + 1) % len(grid[j]) if closed_u else i + 1
            faces.append((grid[j][i], grid[j][i2], grid[j + 1][i2], grid[j + 1][i]))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in verts], [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.object.shade_smooth()
    if thickness > 0:
        mod = obj.modifiers.new("Solidify", "SOLIDIFY")
        mod.thickness = thickness
        mod.offset = 0.0
        mod.use_even_offset = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def add_bone_part(arm, bone_name, name, primitive, size, world_loc, mat, rot=(0, 0, 0), bevel=0.0):
    if primitive == "box":
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=world_loc, rotation=rot)
        obj = bpy.context.active_object
        obj.scale = size
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        if bevel > 0:
            mod = obj.modifiers.new("Bevel", "BEVEL")
            mod.width = bevel
            mod.segments = 2
            bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.ops.object.shade_smooth()
    elif primitive == "cyl":
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=size[0], depth=size[1], location=world_loc, rotation=rot)
        obj = bpy.context.active_object
        if len(size) >= 3 and size[2] != 1.0:
            obj.scale.y = size[2]
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        bpy.ops.object.shade_smooth()
    elif primitive == "torus":
        bpy.ops.mesh.primitive_torus_add(
            major_radius=size[0],
            minor_radius=size[1],
            major_segments=24,
            minor_segments=10,
            location=world_loc,
            rotation=rot,
        )
        obj = bpy.context.active_object
        bpy.ops.object.shade_smooth()
    else:
        return None

    obj.name = name
    obj.data.materials.append(mat)
    bind_like(obj, arm, rigid_bone=bone_name)
    return obj


def graft_modern_hair(arm, hair_mat):
    """Imports modern layered textured crop hair from avatar_2.glb and binds cleanly to Head bone."""
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "avatar_2.glb"))
    imported = [o for o in bpy.context.scene.objects if o not in before]
    hair_src = next((o for o in imported if o.type == "MESH" and "hair" in o.name.lower()), None)
    if hair_src:
        hair_src.parent = None
        for m in list(hair_src.modifiers):
            hair_src.modifiers.remove(m)
        hair_src.vertex_groups.clear()
        hair_src.location = (0.0, 0.004, -0.008)
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = hair_src
        hair_src.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        hair_src.name = "Protagonist_ModernHair"
        set_mesh_mat(hair_src, hair_mat)
        bpy.ops.object.shade_smooth()
        bind_like(hair_src, arm, rigid_bone="Head")
    for o in imported:
        if o is not hair_src:
            bpy.data.objects.remove(o, do_unlink=True)


def create_tailored_open_jacket(arm, top_mesh, jacket_mat, rib_mat):
    """
    Clones the native smooth rigged Wolf3D_Outfit_Top mesh directly, inflates it cleanly along
    vertex normals, cuts a razor-crisp vertical open front revealing the alabaster tee underneath,
    and styles the bomber waist hem & collar trim — 100% zero spikes, zero ray artifacts, seamless
    shoulder fit, and native Ready Player Me weight painting!
    """
    jacket = top_mesh.copy()
    jacket.data = top_mesh.data.copy()
    jacket.name = "Protagonist_BomberJacket"
    bpy.context.collection.objects.link(jacket)

    mw = jacket.matrix_world
    mwi = mw.inverted()
    bm = bmesh.new()
    bm.from_mesh(jacket.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # Use bisect planes at x = -0.062 and x = +0.062 on the front half (y < -0.01) for a crisp straight vertical front opening!
    front_geom = [f for f in bm.faces if (mw @ f.calc_center_median()).y < -0.005]
    front_edges = list({e for f in front_geom for e in f.edges})
    front_verts = list({v for f in front_geom for v in f.verts})
    target_geom = front_geom + front_edges + front_verts

    for cut_x in (-0.062, 0.062):
        res = bmesh.ops.bisect_plane(
            bm,
            geom=target_geom,
            plane_co=mwi @ Vector((cut_x, 0.0, 1.3)),
            plane_no=(mwi.to_3x3() @ Vector((1.0, 0.0, 0.0))).normalized(),
            clear_inner=False,
            clear_outer=False,
        )
        target_geom = list(set(target_geom) | set(res.get("geom", [])))

    # Delete front-center opening faces (|x| < 0.0615 and y < -0.005)
    open_faces = []
    for f in bm.faces:
        c = mw @ f.calc_center_median()
        if c.y < -0.005 and abs(c.x) < 0.0615:
            open_faces.append(f)
    bmesh.ops.delete(bm, geom=open_faces, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")

    # Smooth outward normal inflation (slightly fuller at hem & shoulders for structured jacket silhouette!)
    bm.normal_update()
    for v in bm.verts:
        wp = mw @ v.co
        # Extra crispness at waist hem & upper collar
        hem_extra = 0.003 if wp.z < 1.055 else 0.0
        v.co += v.normal * (0.0105 + hem_extra)

    jacket.data.materials.clear()
    jacket.data.materials.append(jacket_mat)
    jacket.data.materials.append(rib_mat)

    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        c = mw @ f.calc_center_median()
        # Matte dark ribbed bomber hem band at waist (z < 1.052) and collar band at neck (z > 1.535, |x| < 0.115)
        is_rib = c.z < 1.052 or (c.z > 1.535 and abs(c.x) < 0.115)
        f.material_index = 1 if is_rib else 0

    bm.to_mesh(jacket.data)
    bm.free()

    bpy.context.view_layer.objects.active = jacket
    bpy.ops.object.select_all(action="DESELECT")
    jacket.select_set(True)
    bpy.ops.object.shade_smooth()

    # Give the jacket real tailored fabric thickness along the open front edges & cuffs
    smod = jacket.modifiers.new("Solidify", "SOLIDIFY")
    smod.thickness = 0.0042
    smod.offset = -1.0
    smod.use_even_offset = True
    bpy.ops.object.modifier_apply(modifier=smod.name)
    return jacket


def create_rolled_jacket_sleeves(arm, jacket_mat, cuff_mat):
    """
    Extends the jacket's shoulders seamlessly down to 3/4 rolled-cuff sleeves just below the elbows,
    leaving athletic bare forearms & wrists cleanly visible.
    """
    body = find_mesh("Wolf3D_Body")
    l_arm = arm.matrix_world @ arm.data.bones["LeftArm"].head_local
    l_fore = arm.matrix_world @ arm.data.bones["LeftForeArm"].head_local
    l_hand = arm.matrix_world @ arm.data.bones["LeftHand"].head_local
    r_arm = arm.matrix_world @ arm.data.bones["RightArm"].head_local
    r_fore = arm.matrix_world @ arm.data.bones["RightForeArm"].head_local
    r_hand = arm.matrix_world @ arm.data.bones["RightHand"].head_local

    def arm_progress(p):
        if p.x >= 0:
            v_up = l_fore - l_arm
            v_lo = l_hand - l_fore
            t_up = (p - l_arm).dot(v_up) / max(1e-6, v_up.length_squared)
            t_lo = (p - l_fore).dot(v_lo) / max(1e-6, v_lo.length_squared)
        else:
            v_up = r_fore - r_arm
            v_lo = r_hand - r_fore
            t_up = (p - r_arm).dot(v_up) / max(1e-6, v_up.length_squared)
            t_lo = (p - r_fore).dot(v_lo) / max(1e-6, v_lo.length_squared)
        return (1.0 + t_lo) if t_lo > 0.0 else t_up

    sleeve_obj = body.copy()
    sleeve_obj.data = body.data.copy()
    sleeve_obj.name = "Protagonist_JacketSleeves"
    bpy.context.collection.objects.link(sleeve_obj)

    arm_groups = {"LeftShoulder", "LeftArm", "LeftForeArm", "RightShoulder", "RightArm", "RightForeArm"}
    gnames = {vg.index: vg.name for vg in sleeve_obj.vertex_groups}
    mw = sleeve_obj.matrix_world

    keep_verts = set()
    for v in sleeve_obj.data.vertices:
        arm_w = sum(g.weight for g in v.groups if gnames.get(g.group, "") in arm_groups)
        prog = arm_progress(mw @ v.co)
        if arm_w >= 0.42 and 0.10 <= prog <= 1.38:
            keep_verts.add(v.index)

    bm = bmesh.new()
    bm.from_mesh(sleeve_obj.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(v.index in keep_verts for v in f.verts)], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.normal_update()

    for v in bm.verts:
        prog = arm_progress(mw @ v.co)
        cuff_bump = 0.006 * math.sin(min(1.0, max(0.0, (prog - 1.20) / 0.18)) * math.pi) if prog > 1.20 else 0.0
        v.co += v.normal * (0.0145 + cuff_bump)

    sleeve_obj.data.materials.clear()
    sleeve_obj.data.materials.append(jacket_mat)
    sleeve_obj.data.materials.append(cuff_mat)

    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        c = mw @ f.calc_center_median()
        f.material_index = 1 if arm_progress(c) > 1.22 else 0

    bm.to_mesh(sleeve_obj.data)
    bm.free()
    bpy.context.view_layer.objects.active = sleeve_obj
    bpy.ops.object.select_all(action="DESELECT")
    sleeve_obj.select_set(True)
    bpy.ops.object.shade_smooth()
    smod = sleeve_obj.modifiers.new("Solidify", "SOLIDIFY")
    smod.thickness = 0.0035
    smod.offset = -1.0
    bpy.ops.object.modifier_apply(modifier=smod.name)


def build_curved_lens_and_rim(arm, name_prefix, cx, front_y, eye_z, sx, frame_mat, lens_mat):
    """Builds a smooth rounded wayfarer curved lens + sleek acetate bezel ring."""
    n_seg = 24
    ring_in = []
    ring_out = []
    yaw = sx * -0.17
    cy_cos, cy_sin = math.cos(yaw), math.sin(yaw)

    def local_to_world(lx, ly, lz):
        curve_y = ly + (lx * lx) * 1.4
        rx = lx * cy_cos - curve_y * cy_sin
        ry = lx * cy_sin + curve_y * cy_cos
        return Vector((cx + rx, front_y + ry, eye_z + lz))

    for i in range(n_seg):
        th = (i / n_seg) * 2.0 * math.pi
        ct, st = math.cos(th), math.sin(th)
        rx = 0.0255 * (1.0 if st >= 0 else 0.92)
        rz = 0.0165 if st >= 0 else 0.0185
        sq = 0.82
        px = math.copysign(abs(ct) ** sq, ct) * rx
        pz = math.copysign(abs(st) ** sq, st) * rz
        ring_in.append((px, pz))
        ring_out.append((px * 1.15, pz * 1.19 + (0.0012 if st > 0 else 0.0)))

    bm_l = bmesh.new()
    center_v = bm_l.verts.new(local_to_world(0.0, -0.002, 0.0))
    l_verts = [bm_l.verts.new(local_to_world(px, 0.0, pz)) for (px, pz) in ring_in]
    for i in range(n_seg):
        bm_l.faces.new((center_v, l_verts[i], l_verts[(i + 1) % n_seg]))
    me_l = bpy.data.meshes.new(f"{name_prefix}_Lens")
    bm_l.to_mesh(me_l)
    bm_l.free()
    obj_l = bpy.data.objects.new(f"{name_prefix}_Lens", me_l)
    bpy.context.collection.objects.link(obj_l)
    obj_l.data.materials.append(lens_mat)
    bpy.context.view_layer.objects.active = obj_l
    bpy.ops.object.select_all(action="DESELECT")
    obj_l.select_set(True)
    bpy.ops.object.shade_smooth()
    smod = obj_l.modifiers.new("Solidify", "SOLIDIFY")
    smod.thickness = 0.0032
    smod.offset = 0.0
    bpy.ops.object.modifier_apply(modifier=smod.name)
    bind_like(obj_l, arm, rigid_bone="Head")

    bm_r = bmesh.new()
    vi = [bm_r.verts.new(local_to_world(px, 0.0, pz)) for (px, pz) in ring_in]
    vo = [bm_r.verts.new(local_to_world(px, 0.001, pz)) for (px, pz) in ring_out]
    for i in range(n_seg):
        i2 = (i + 1) % n_seg
        bm_r.faces.new((vi[i], vo[i], vo[i2], vi[i2]))
    me_r = bpy.data.meshes.new(f"{name_prefix}_Rim")
    bm_r.to_mesh(me_r)
    bm_r.free()
    obj_r = bpy.data.objects.new(f"{name_prefix}_Rim", me_r)
    bpy.context.collection.objects.link(obj_r)
    obj_r.data.materials.append(frame_mat)
    bpy.context.view_layer.objects.active = obj_r
    bpy.ops.object.select_all(action="DESELECT")
    obj_r.select_set(True)
    bpy.ops.object.shade_smooth()
    smod = obj_r.modifiers.new("Solidify", "SOLIDIFY")
    smod.thickness = 0.0068
    smod.offset = 0.0
    bpy.ops.object.modifier_apply(modifier=smod.name)
    bind_like(obj_r, arm, rigid_bone="Head")


def build_modern_sunglasses(arm, frame_mat, lens_mat, metal_mat):
    eye_l = find_mesh("EyeLeft")
    eye_r = find_mesh("EyeRight")
    l_verts = [eye_l.matrix_world @ v.co for v in eye_l.data.vertices]
    r_verts = [eye_r.matrix_world @ v.co for v in eye_r.data.vertices]
    lc = sum(l_verts, Vector()) / len(l_verts)
    rc = sum(r_verts, Vector()) / len(r_verts)

    eye_z = (lc.z + rc.z) * 0.5 - 0.002
    front_y = min(min(p.y for p in l_verts), min(p.y for p in r_verts)) - 0.010
    eye_sep = abs(lc.x - rc.x) * 0.5

    for side_name, sx in (("L", 1), ("R", -1)):
        cx = sx * (eye_sep + 0.002)
        build_curved_lens_and_rim(arm, f"Shades_{side_name}", cx, front_y, eye_z, sx, frame_mat, lens_mat)
        add_bone_part(
            arm,
            "Head",
            f"Shades_Pin_{side_name}",
            "box",
            (0.004, 0.010, 0.005),
            (sx * 0.062, front_y + 0.012, eye_z + 0.010),
            metal_mat,
            bevel=0.001,
        )
        add_bone_part(
            arm,
            "Head",
            f"Shades_Temple_{side_name}",
            "box",
            (0.0042, 0.106, 0.0055),
            (sx * 0.067, front_y + 0.063, eye_z + 0.007),
            frame_mat,
            rot=(-0.05, 0.0, sx * 0.06),
            bevel=0.0012,
        )

    add_bone_part(
        arm,
        "Head",
        "Shades_Bridge",
        "box",
        (0.020, 0.006, 0.005),
        (0.0, front_y - 0.001, eye_z + 0.008),
        frame_mat,
        bevel=0.0015,
    )


def build_wristwatch(arm, metal_mat, dial_mat, strap_mat):
    l_fore = arm.matrix_world @ arm.data.bones["LeftForeArm"].head_local
    l_hand = arm.matrix_world @ arm.data.bones["LeftHand"].head_local
    axis = (l_hand - l_fore).normalized()
    wrist_pos = l_hand - axis * 0.032

    rot_e = Vector((0, 0, 1)).rotation_difference(axis).to_euler()
    add_bone_part(arm, "LeftForeArm", "Watch_Band", "torus", (0.0335, 0.006), wrist_pos, strap_mat, rot=rot_e)

    up_dir = Vector((0.0, 0.35, 1.0)).normalized()
    out_dir = (up_dir - axis * up_dir.dot(axis)).normalized()
    dial_e = Vector((0, 0, 1)).rotation_difference(out_dir).to_euler()
    case_pos = wrist_pos + out_dir * 0.034
    add_bone_part(arm, "LeftForeArm", "Watch_Case", "cyl", (0.018, 0.007), case_pos, metal_mat, rot=dial_e)
    add_bone_part(
        arm,
        "LeftForeArm",
        "Watch_Dial",
        "cyl",
        (0.0145, 0.008),
        case_pos + out_dir * 0.001,
        dial_mat,
        rot=dial_e,
    )


def style_modern_sneakers(footwear, upper_mat, sole_mat, heel_accent_mat):
    footwear.data.materials.clear()
    footwear.data.materials.append(upper_mat)
    footwear.data.materials.append(sole_mat)
    footwear.data.materials.append(heel_accent_mat)
    mw = footwear.matrix_world
    for poly in footwear.data.polygons:
        c = mw @ poly.center
        if c.z < 0.038:
            poly.material_index = 1
        elif c.y > 0.068 and c.z > 0.072:
            poly.material_index = 2
        else:
            poly.material_index = 0


def build_protagonist():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    base_path = os.path.join(MODELS_DIR, "avatar_4.glb")
    bpy.ops.import_scene.gltf(filepath=base_path)
    arm = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"][0]

    ico = find_mesh("Icosphere")
    if ico:
        bpy.data.objects.remove(ico, do_unlink=True)

    # ── True sRGB-calibrated Modern Luxury-Streetwear Materials ──
    hair_espresso = make_mat("Protag_HairEspresso", (0.085, 0.072, 0.064), roughness=0.68)
    tee_white = make_mat("Protag_AlabasterTee", (0.92, 0.92, 0.90), roughness=0.80)
    jacket_navy = make_mat("Protag_MidnightSlateJacket", (0.11, 0.17, 0.24), roughness=0.56)
    jacket_rib = make_mat("Protag_RibTrim", (0.065, 0.095, 0.135), roughness=0.72)
    jacket_seam = make_mat("Protag_TailorSeam", (0.082, 0.132, 0.192), roughness=0.50)
    pants_charcoal = make_mat("Protag_CharcoalChinos", (0.13, 0.14, 0.165), roughness=0.74)
    belt_leather = make_mat("Protag_BeltLeather", (0.055, 0.055, 0.062), roughness=0.36, coat=0.3)
    titanium = make_mat("Protag_BrushedTitanium", (0.82, 0.85, 0.89), roughness=0.22, metallic=0.94)
    watch_dial = make_mat("Protag_WatchDial", (0.04, 0.13, 0.19), roughness=0.06, metallic=0.3, coat=1.0)
    sneaker_white = make_mat("Protag_SneakerWhite", (0.94, 0.95, 0.96), roughness=0.34, coat=0.25)
    sneaker_sole = make_mat("Protag_SneakerSole", (0.82, 0.80, 0.76), roughness=0.68)
    sneaker_teal = make_mat("Protag_SneakerTealTab", (0.12, 0.58, 0.64), roughness=0.40)
    shades_frame = make_mat("Protag_ShadesFrame", (0.05, 0.052, 0.06), roughness=0.18, coat=0.75)
    shades_lens = make_mat("Protag_ShadesLens", (0.03, 0.045, 0.065), roughness=0.04, metallic=0.35, coat=1.0)

    # 1. Graft modern dark espresso layered crop hair onto avatar_4's clean tanned head
    graft_modern_hair(arm, hair_espresso)

    top_mesh = find_mesh("Wolf3D_Outfit_Top")
    bot_mesh = find_mesh("Wolf3D_Outfit_Bottom")
    shoe_mesh = find_mesh("Wolf3D_Outfit_Footwear")

    set_mesh_mat(top_mesh, tee_white)
    set_mesh_mat(bot_mesh, pants_charcoal)
    style_modern_sneakers(shoe_mesh, sneaker_white, sneaker_sole, sneaker_teal)

    # 2. Tailored open-front bomber jacket cloned directly from native smooth rigged torso mesh (ZERO spikes!)
    jacket_mesh = create_tailored_open_jacket(arm, top_mesh, jacket_navy, jacket_rib)

    # 3. Seamless 3/4 rolled-cuff sleeves
    create_rolled_jacket_sleeves(arm, jacket_navy, jacket_rib)

    # 4. Watertight BVH over intact top_mesh & bot_mesh for clean architectural accents (zippers, pockets, rear seams, chain, belt)
    intact_bvh = mesh_bvh([top_mesh, bot_mesh])
    sp2 = arm.matrix_world @ arm.data.bones["Spine2"].head_local
    hips = arm.matrix_world @ arm.data.bones["Hips"].head_local
    neck_pos = arm.matrix_world @ arm.data.bones["Neck"].head_local
    cx, cy = sp2.x, sp2.y

    # Brushed-titanium front zipper tracks right along the crisp x = +/-0.062 vertical open edges!
    for side_name, sx in (("L", 1), ("R", -1)):
        def zip_ray(u, v, sx=sx):
            x = cx + sx * (0.063 + 0.005 * u)
            z = 1.520 - 0.495 * v
            return (x, cy - 0.40, z), (0, 1, 0)

        zip_obj = projected_sheet(
            f"Protagonist_Zipper_{side_name}",
            2,
            22,
            zip_ray,
            intact_bvh,
            titanium,
            offset=0.0135,
            thickness=0.0026,
        )
        bind_like(zip_obj, arm, weight_src=top_mesh)

    # Slanted front hand-warmer welt pockets
    for side_name, sx in (("L", 1), ("R", -1)):
        def pkt_ray(u, v, sx=sx):
            x = cx + sx * (0.088 + 0.056 * u)
            z = 1.195 - 0.082 * u - 0.015 * v
            return (x, cy - 0.40, z), (0, 1, 0)

        pkt = projected_sheet(
            f"Protagonist_PocketWelt_{side_name}",
            8,
            2,
            pkt_ray,
            intact_bvh,
            jacket_seam,
            offset=0.0135,
            thickness=0.0038,
        )
        bind_like(pkt, arm, weight_src=top_mesh)

    # Clean rear upper-back yoke accent strip & twin vertical tailoring seams (sharp 3rd-person back view!)
    def back_yoke_ray(u, v):
        x = cx + (u - 0.5) * 0.25
        z = 1.435 - 0.014 * v
        return (x, cy + 0.40, z), (0, -1, 0)

    back_yoke = projected_sheet(
        "Protagonist_BackYokeSeam",
        16,
        2,
        back_yoke_ray,
        intact_bvh,
        jacket_seam,
        offset=0.0125,
        thickness=0.003,
    )
    bind_like(back_yoke, arm, weight_src=top_mesh)

    for side_name, sx in (("L", 1), ("R", -1)):
        def rear_seam_ray(u, v, sx=sx):
            x = cx + sx * (0.072 + 0.009 * u)
            z = 1.425 - 0.365 * v
            return (x, cy + 0.40, z), (0, -1, 0)

        rseam = projected_sheet(
            f"Protagonist_BackSeam_{side_name}",
            2,
            16,
            rear_seam_ray,
            intact_bvh,
            jacket_seam,
            offset=0.0122,
            thickness=0.0026,
        )
        bind_like(rseam, arm, weight_src=top_mesh)

    # Subtle brushed-titanium collar bar at nape of back neck
    def back_tag_ray(u, v):
        x = neck_pos.x + (u - 0.5) * 0.036
        z = 1.522 - 0.008 * v
        return (x, neck_pos.y + 0.38, z), (0, -1, 0)

    back_tag = projected_sheet(
        "Protagonist_BackCollarBar",
        6,
        2,
        back_tag_ray,
        intact_bvh,
        titanium,
        offset=0.014,
        thickness=0.0028,
    )
    bind_like(back_tag, arm, weight_src=top_mesh)

    # Subtle fine brushed-silver necklace chain resting naturally on the crisp white tee collar
    def chain_ray(u, v):
        s = (u - 0.5) * 2.0
        x = cx + s * 0.048
        z_curve = 1.392 + 0.105 * (s * s)
        z = z_curve - 0.004 * v
        return (x, cy - 0.40, z), (0, 1, 0)

    chain_obj = projected_sheet(
        "Protagonist_FineChain",
        24,
        2,
        chain_ray,
        intact_bvh,
        titanium,
        offset=0.0045,
        thickness=0.0026,
    )
    bind_like(chain_obj, arm, weight_src=top_mesh)

    # Matte-black leather belt + brushed-titanium buckle cleanly at waist (visible in open jacket front)
    def belt_ray(u, v):
        x = hips.x + (u - 0.5) * 0.13
        z = 1.032 - 0.030 * v
        return (x, hips.y - 0.40, z), (0, 1, 0)

    belt_obj = projected_sheet(
        "Protagonist_Belt",
        12,
        2,
        belt_ray,
        intact_bvh,
        belt_leather,
        offset=0.0065,
        thickness=0.0038,
    )
    bind_like(belt_obj, arm, weight_src=bot_mesh)

    def buckle_ray(u, v):
        x = hips.x + (u - 0.5) * 0.042
        z = 1.034 - 0.034 * v
        return (x, hips.y - 0.40, z), (0, 1, 0)

    buckle_obj = projected_sheet(
        "Protagonist_BeltBuckle",
        4,
        2,
        buckle_ray,
        intact_bvh,
        titanium,
        offset=0.010,
        thickness=0.0042,
    )
    bind_like(buckle_obj, arm, weight_src=bot_mesh)

    # Sculpted modern curved sunglasses & left-wrist chronograph watch
    build_modern_sunglasses(arm, shades_frame, shades_lens, titanium)
    build_wristwatch(arm, titanium, watch_dial, titanium)

    out_path = os.path.join(MODELS_DIR, "player_protagonist.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="JPEG",
        export_image_quality=84,
        export_materials="EXPORT",
        export_skins=True,
    )
    sz = os.path.getsize(out_path) / 1024.0
    print(f"[blender-protagonist] Exported {out_path} ({sz:.1f} KB)")


if __name__ == "__main__":
    build_protagonist()
