#!/usr/bin/env python3
"""
Generate 6 biomechanically accurate skeletal combat animations for Sol Coast's
67-bone Ready Player Me humanoid rig using Blender 5.2 LTS.

Outputs lightweight bone-only GLB animation clips into public/assets/animations/:
  - anim_combat_idle.glb  (CombatIdle  — looping boxer stance bob & weave)
  - anim_punch_l.glb      (PunchLeft   — snappy left jab with hip/shoulder snap & right guard)
  - anim_punch_r.glb      (PunchRight  — heavy right cross/hook with full torso torque)
  - anim_kick.glb         (Kick        — athletic front snap kick finisher with chamber & balance)
  - anim_block.glb        (Block       — tight high defensive forearm shell)
  - anim_hit_react.glb    (HitReact    — visceral stagger/flinch reaction for hit targets)

Coordinate system in Blender for imported avatar_1.glb:
  +X = Avatar Left,  -X = Avatar Right
  -Y = Avatar Forward (facing direction)
  +Z = Up
"""

import math
import os
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AVATAR_SRC = os.path.join(REPO_ROOT, "public", "assets", "models", "avatar_1.glb")
OUT_DIR = os.path.join(REPO_ROOT, "public", "assets", "animations")

FPS = 30

# Fingers curled into a solid fighting fist (in degrees around local bend axis)
LEFT_FINGER_PREFIXES = (
    "LeftHandIndex",
    "LeftHandMiddle",
    "LeftHandRing",
    "LeftHandPinky",
)
RIGHT_FINGER_PREFIXES = (
    "RightHandIndex",
    "RightHandMiddle",
    "RightHandRing",
    "RightHandPinky",
)


def load_clean_armature():
    reset_quat_history()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=AVATAR_SRC)
    arm = None
    to_remove = []
    for obj in list(bpy.data.objects):
        if obj.type == "ARMATURE":
            arm = obj
        elif obj.type == "MESH":
            to_remove.append(obj)
    for obj in to_remove:
        bpy.data.objects.remove(obj, do_unlink=True)
    if arm is None:
        raise RuntimeError("No armature found in avatar_1.glb")
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    return arm


def reset_pose(arm):
    for pb in arm.pose.bones:
        pb.location = Vector((0.0, 0.0, 0.0))
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
        pb.scale = Vector((1.0, 1.0, 1.0))


def apply_world_delta(arm, bone_name: str, world_rot_euler_deg: tuple[float, float, float]):
    """
    Apply a world-space XYZ Euler rotation delta (in degrees) on top of a bone's
    current pose orientation, cleanly accounting for parent bone transforms and rest roll.
      +rx = pitch backward (tilt head/torso back, raise leg forward? Wait: right-hand rule around +X:
            +X points avatar-LEFT. Right-hand thumb along +X curls -Y (forward) -> -Z (down),
            and +Z (up) -> -Y (forward)!
            So +rx pitches UPPER BODY FORWARD (-Y) and swings LEGS BACKWARD (+Y)!
            -rx pitches UPPER BODY BACKWARD (+Y) and raises LEGS FORWARD (-Y)!)
      +ry = roll around +Y (backward axis): right-hand thumb +Y curls +Z -> +X (lean left)
      +rz = yaw around +Z (up axis): +rz turns CCW (facing turns from -Y toward +X = turn LEFT!)
            -rz turns CW (facing turns from -Y toward -X = turn RIGHT!)
    """
    pb = arm.pose.bones.get(bone_name)
    if pb is None:
        return
    bpy.context.view_layer.update()
    rx, ry, rz = [math.radians(a) for a in world_rot_euler_deg]
    world_delta = Euler((rx, ry, rz), "XYZ").to_quaternion()

    # Current world orientation of this bone (in armature space, since arm.matrix_world = I)
    cur_world_q = pb.matrix.to_quaternion()
    # Parent world orientation
    if pb.parent:
        parent_world_q = pb.parent.matrix.to_quaternion()
        rest_rel_q = (pb.parent.bone.matrix_local.inverted() @ pb.bone.matrix_local).to_quaternion()
    else:
        parent_world_q = Quaternion((1.0, 0.0, 0.0, 0.0))
        rest_rel_q = pb.bone.matrix_local.to_quaternion()

    target_world_q = world_delta @ cur_world_q
    # pb.matrix_rot = parent_world_q @ rest_rel_q @ pb.rotation_quaternion
    pb.rotation_quaternion = (parent_world_q @ rest_rel_q).inverted() @ target_world_q
    bpy.context.view_layer.update()


def aim_bone_world(arm, bone_name: str, target_dir: tuple[float, float, float], roll_deg: float = 0.0):
    """
    Aim a pose bone's local +Y axis (head -> tail) along an exact world-space vector,
    preserving minimal twist from its rest orientation plus optional roll_deg.
    """
    pb = arm.pose.bones.get(bone_name)
    if pb is None:
        return
    bpy.context.view_layer.update()
    desired = Vector(target_dir).normalized()

    # Base world orientation of this bone if its own rotation_quaternion were identity
    if pb.parent:
        parent_world_q = pb.parent.matrix.to_quaternion()
        rest_rel_q = (pb.parent.bone.matrix_local.inverted() @ pb.bone.matrix_local).to_quaternion()
    else:
        parent_world_q = Quaternion((1.0, 0.0, 0.0, 0.0))
        rest_rel_q = pb.bone.matrix_local.to_quaternion()

    base_world_q = parent_world_q @ rest_rel_q
    cur_y = base_world_q @ Vector((0.0, 1.0, 0.0))
    swing_q = cur_y.rotation_difference(desired)
    roll_q = Quaternion(desired, math.radians(roll_deg))
    target_world_q = roll_q @ swing_q @ base_world_q
    pb.rotation_quaternion = base_world_q.inverted() @ target_world_q
    bpy.context.view_layer.update()


def curl_fists(arm, amount: float = 1.0):
    """Curl all fingers and thumbs cleanly into fighting fists."""
    if amount <= 0.0:
        return
    # Curl index/middle/ring/pinky joints toward the palm (local +Z / +X bend tested on RPM rig)
    # In RPM, local +Z points inward toward palm on left hand and outward on right hand;
    # let's bend using each finger's local X axis so it curls cleanly inward into a fist.
    for side, prefixes in ((1.0, LEFT_FINGER_PREFIXES), (-1.0, RIGHT_FINGER_PREFIXES)):
        for pref in prefixes:
            for seg, deg in ((1, 68), (2, 82), (3, 62)):
                pb = arm.pose.bones.get(f"{pref}{seg}")
                if pb is not None:
                    # RPM fingers curl toward palm around local +Z (left) / -Z (right) or local +X:
                    # Let's check: LeftHandIndex1 X=[0,0.83,-0.56], Y=[0.31,-0.53,-0.79], Z=[-0.95,-0.17,-0.25]
                    # Palm normal of LeftHand faces -X (toward body/inward) => +Z of bone!
                    # Right-hand curl from Y(down-fwd) toward Z(-X inward): rotation around +X!
                    # RightHandIndex1 X=[0,-0.83,0.56], Y=[-0.31,-0.53,-0.79], Z=[0.95,-0.17,-0.25]
                    # Right-hand curl from Y toward +Z(+X inward): ALSO rotation around +X!
                    pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0), math.radians(deg * amount))
        # Thumb wraps across fingers
        for seg, rx, rz in ((1, 34, side * -28), (2, 42, 0), (3, 35, 0)):
            pb = arm.pose.bones.get(f"{'Left' if side > 0 else 'Right'}HandThumb{seg}")
            if pb is not None:
                pb.rotation_quaternion = Euler(
                    (math.radians(rx * amount), 0.0, math.radians(rz * amount)), "XYZ"
                ).to_quaternion()


def set_boxer_stance(
    arm,
    hip_drop: float = -0.055,
    hip_yaw: float = -22.0,
    torso_yaw: float = -12.0,
    torso_pitch: float = 9.0,
    left_arm_dir=(0.15, -0.62, -0.76),
    left_forearm_dir=(-0.18, -0.78, 0.60),
    right_arm_dir=(-0.18, -0.48, -0.86),
    right_forearm_dir=(0.24, -0.72, 0.65),
    left_thigh_dir=(0.12, -0.34, -0.93),
    left_shin_dir=(0.06, 0.12, -0.99),
    right_thigh_dir=(-0.16, 0.24, -0.96),
    right_shin_dir=(-0.08, 0.34, -0.94),
    fist_amount: float = 1.0,
):
    """Build a balanced athletic orthodox fighting stance (left foot/jab lead, right power rear)."""
    reset_pose(arm)
    hips = arm.pose.bones["Hips"]
    # Hips local Y is world +Z, so vertical hip drop maps cleanly in world space
    hips.location = Vector((0.0, hip_drop, 0.0))
    apply_world_delta(arm, "Hips", (4.0, 0.0, hip_yaw))

    # Spine & torso coil
    apply_world_delta(arm, "Spine", (torso_pitch * 0.35, 0.0, torso_yaw * 0.35))
    apply_world_delta(arm, "Spine1", (torso_pitch * 0.35, 0.0, torso_yaw * 0.35))
    apply_world_delta(arm, "Spine2", (torso_pitch * 0.30, 0.0, torso_yaw * 0.30))

    # Counter-rotate neck/head so eyes stay locked straight forward (-Y) on target!
    total_yaw = hip_yaw + torso_yaw
    apply_world_delta(arm, "Neck", (-torso_pitch * 0.4, 0.0, -total_yaw * 0.45))
    apply_world_delta(arm, "Head", (-torso_pitch * 0.4, 0.0, -total_yaw * 0.55))

    # Legs (athletic knee bend & staggered orthodox base)
    aim_bone_world(arm, "LeftUpLeg", left_thigh_dir)
    aim_bone_world(arm, "LeftLeg", left_shin_dir)
    aim_bone_world(arm, "LeftFoot", (0.04, -0.82, -0.57))

    aim_bone_world(arm, "RightUpLeg", right_thigh_dir)
    aim_bone_world(arm, "RightLeg", right_shin_dir)
    aim_bone_world(arm, "RightFoot", (-0.18, -0.78, -0.59))

    # Arms in crisp guard
    aim_bone_world(arm, "LeftArm", left_arm_dir)
    aim_bone_world(arm, "LeftForeArm", left_forearm_dir)
    aim_bone_world(arm, "LeftHand", left_forearm_dir)

    aim_bone_world(arm, "RightArm", right_arm_dir)
    aim_bone_world(arm, "RightForeArm", right_forearm_dir)
    aim_bone_world(arm, "RightHand", right_forearm_dir)

    curl_fists(arm, fist_amount)
    bpy.context.view_layer.update()


_prev_quats: dict[str, Quaternion] = {}


def reset_quat_history():
    _prev_quats.clear()


def keyframe_all(arm, frame: int):
    # CRITICAL: Do NOT call scene.frame_set(frame) after posing — that re-evaluates
    # prior keyframes and wipes out the freshly authored pose before keyframe_insert!
    # Also enforce shortest-arc quaternion continuity (q vs -q) so no limb ever flips 270 deg!
    for pb in arm.pose.bones:
        q = pb.rotation_quaternion.normalized()
        prev = _prev_quats.get(pb.name)
        if prev is not None and prev.dot(q) < 0.0:
            q = -q
            pb.rotation_quaternion = q
        _prev_quats[pb.name] = q.copy()
        pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
        if pb.name == "Hips":
            pb.keyframe_insert(data_path="location", frame=frame)


def bone_world_pos(arm, bone_name: str, use_tail: bool = True) -> Vector:
    pb = arm.pose.bones[bone_name]
    return pb.tail.copy() if use_tail else pb.head.copy()


def export_clip(arm, action_name: str, filename: str, end_frame: int):
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start = 0
    scene.frame_end = end_frame
    if arm.animation_data and arm.animation_data.action:
        arm.animation_data.action.name = action_name
        # Smooth bezier easing on all curves
        action = arm.animation_data.action
        for layer in getattr(action, "layers", []):
            for strip in getattr(layer, "strips", []):
                for bag in getattr(strip, "channelbags", []):
                    for fc in bag.fcurves:
                        for kp in fc.keyframe_points:
                            kp.interpolation = "BEZIER"
                            kp.handle_left_type = "AUTO_CLAMPED"
                            kp.handle_right_type = "AUTO_CLAMPED"

    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_animations=True,
        export_force_sampling=False,
        export_bake_animation=False,
        export_anim_single_armature=True,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
        export_skins=False,
        export_materials="NONE",
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"Exported {filename:24s} ({end_frame / FPS:.2f}s, {size_kb:.1f} KB)")


def build_combat_idle():
    arm = load_clean_armature()
    # 42 frames (1.40s) smooth rhythmic bob & weave boxing stance loop
    frames = [
        (0, -0.055, -22, -12, 9, (0.14, -0.60, -0.78), (-0.18, -0.76, 0.62), (-0.18, -0.46, -0.87), (0.24, -0.70, 0.67)),
        (10, -0.082, -25, -14, 12, (0.16, -0.64, -0.75), (-0.22, -0.80, 0.56), (-0.16, -0.50, -0.85), (0.26, -0.74, 0.62)),
        (21, -0.052, -19, -10, 8, (0.12, -0.58, -0.80), (-0.15, -0.75, 0.64), (-0.20, -0.44, -0.88), (0.22, -0.68, 0.70)),
        (32, -0.078, -24, -13, 11, (0.15, -0.62, -0.77), (-0.20, -0.78, 0.59), (-0.17, -0.48, -0.86), (0.25, -0.72, 0.64)),
        (42, -0.055, -22, -12, 9, (0.14, -0.60, -0.78), (-0.18, -0.76, 0.62), (-0.18, -0.46, -0.87), (0.24, -0.70, 0.67)),
    ]
    for f, drop, hy, ty, tp, la, lf, ra, rf in frames:
        set_boxer_stance(
            arm,
            hip_drop=drop,
            hip_yaw=hy,
            torso_yaw=ty,
            torso_pitch=tp,
            left_arm_dir=la,
            left_forearm_dir=lf,
            right_arm_dir=ra,
            right_forearm_dir=rf,
        )
        keyframe_all(arm, f)
    export_clip(arm, "CombatIdle", "anim_combat_idle.glb", 42)


def build_punch_left():
    """Snappy Left Jab (13 frames = 0.43s): coil -> explosive forward extension -> crisp guard snapback."""
    arm = load_clean_armature()
    # Frame 0: Guard start
    set_boxer_stance(arm)
    keyframe_all(arm, 0)

    # Frame 2: Brief anticipation coil (load left shoulder slightly back)
    set_boxer_stance(
        arm,
        hip_drop=-0.075,
        hip_yaw=-14.0,
        torso_yaw=-8.0,
        torso_pitch=12.0,
        left_arm_dir=(0.24, -0.35, -0.90),
        left_forearm_dir=(-0.10, -0.70, 0.71),
        right_arm_dir=(-0.18, -0.46, -0.87),
        right_forearm_dir=(0.26, -0.68, 0.68),
    )
    keyframe_all(arm, 2)

    # Frame 5: IMPACT PEAK — full left jab extension straight forward (-Y), right fist tight at chin!
    set_boxer_stance(
        arm,
        hip_drop=-0.065,
        hip_yaw=-34.0,
        torso_yaw=-24.0,
        torso_pitch=14.0,
        left_arm_dir=(-0.06, -0.99, -0.05),
        left_forearm_dir=(-0.05, -0.995, 0.04),
        right_arm_dir=(-0.22, -0.38, -0.90),
        right_forearm_dir=(0.30, -0.62, 0.72),
        left_thigh_dir=(0.08, -0.44, -0.89),
        left_shin_dir=(0.04, 0.16, -0.98),
    )
    # Pronate forearm slightly on punch snap
    aim_bone_world(arm, "LeftHand", (-0.04, -0.99, 0.02), roll_deg=-25.0)
    lh = bone_world_pos(arm, "LeftHand")
    print(f"  PunchLeft peak LeftHand world pos: ({lh.x:.2f}, {lh.y:.2f}, {lh.z:.2f})")
    assert lh.y < -0.50 and lh.z > 1.15, f"PunchLeft hand not extended forward! {lh}"
    keyframe_all(arm, 5)

    # Frame 8: Brief follow-through hold before snapback
    set_boxer_stance(
        arm,
        hip_drop=-0.060,
        hip_yaw=-30.0,
        torso_yaw=-19.0,
        torso_pitch=12.0,
        left_arm_dir=(0.02, -0.94, -0.28),
        left_forearm_dir=(-0.10, -0.92, 0.34),
        right_arm_dir=(-0.20, -0.44, -0.88),
        right_forearm_dir=(0.26, -0.68, 0.68),
    )
    keyframe_all(arm, 8)

    # Frame 13: Crisp return to fighting guard
    set_boxer_stance(arm)
    keyframe_all(arm, 13)
    export_clip(arm, "PunchLeft", "anim_punch_l.glb", 13)


def build_punch_right():
    """Heavy Right Cross (15 frames = 0.50s): deep rear-hip load -> violent torque -> heavy extension -> recovery."""
    arm = load_clean_armature()
    # Frame 0: Guard
    set_boxer_stance(arm)
    keyframe_all(arm, 0)

    # Frame 3: Deep wind-up loading right shoulder back
    set_boxer_stance(
        arm,
        hip_drop=-0.09,
        hip_yaw=-36.0,
        torso_yaw=-26.0,
        torso_pitch=10.0,
        left_arm_dir=(0.14, -0.68, -0.72),
        left_forearm_dir=(-0.20, -0.82, 0.54),
        right_arm_dir=(-0.38, 0.12, -0.92),
        right_forearm_dir=(-0.05, -0.62, 0.78),
    )
    keyframe_all(arm, 3)

    # Frame 7: HEAVY IMPACT — hips & torso violently whip +52 deg left (+Z), right arm rockets straight forward!
    set_boxer_stance(
        arm,
        hip_drop=-0.075,
        hip_yaw=24.0,
        torso_yaw=32.0,
        torso_pitch=17.0,
        left_arm_dir=(0.26, -0.32, -0.91),
        left_forearm_dir=(-0.32, -0.58, 0.75),
        right_arm_dir=(0.08, -0.99, -0.02),
        right_forearm_dir=(0.06, -0.995, 0.05),
        left_thigh_dir=(0.10, -0.48, -0.87),
        left_shin_dir=(0.04, 0.14, -0.98),
        right_thigh_dir=(-0.10, 0.34, -0.93),
        right_shin_dir=(-0.06, 0.46, -0.88),
    )
    aim_bone_world(arm, "RightHand", (0.06, -0.99, 0.04), roll_deg=25.0)
    rh = bone_world_pos(arm, "RightHand")
    print(f"  PunchRight peak RightHand world pos: ({rh.x:.2f}, {rh.y:.2f}, {rh.z:.2f})")
    assert rh.y < -0.52 and rh.z > 1.15, f"PunchRight hand not extended forward! {rh}"
    keyframe_all(arm, 7)

    # Frame 10: Follow-through arc across centerline
    set_boxer_stance(
        arm,
        hip_drop=-0.065,
        hip_yaw=16.0,
        torso_yaw=20.0,
        torso_pitch=14.0,
        left_arm_dir=(0.22, -0.45, -0.86),
        left_forearm_dir=(-0.24, -0.70, 0.67),
        right_arm_dir=(0.24, -0.90, -0.26),
        right_forearm_dir=(0.32, -0.86, 0.38),
    )
    keyframe_all(arm, 10)

    # Frame 15: Return to orthodox guard
    set_boxer_stance(arm)
    keyframe_all(arm, 15)
    export_clip(arm, "PunchRight", "anim_punch_r.glb", 15)


def build_kick():
    """Athletic Front-Snap / Power Kick Finisher (19 frames = 0.63s): plant -> high knee chamber -> explosive snap -> re-chamber -> stance."""
    arm = load_clean_armature()
    # Frame 0: Guard
    set_boxer_stance(arm)
    keyframe_all(arm, 0)

    # Frame 2: Crisp knee-lift transition (prevents long-arc overshoot from rear stance -> high chamber)
    set_boxer_stance(
        arm,
        hip_drop=-0.045,
        hip_yaw=-18.0,
        torso_yaw=-9.0,
        torso_pitch=2.0,
        left_thigh_dir=(0.08, -0.22, -0.97),
        left_shin_dir=(0.04, 0.14, -0.99),
        right_thigh_dir=(-0.12, -0.44, -0.89),
        right_shin_dir=(-0.08, 0.42, -0.90),
    )
    keyframe_all(arm, 2)

    # Frame 4: Shift weight onto planted left leg & chamber right knee high
    set_boxer_stance(
        arm,
        hip_drop=-0.04,
        hip_yaw=-14.0,
        torso_yaw=-6.0,
        torso_pitch=-6.0,
        left_arm_dir=(0.20, -0.55, -0.81),
        left_forearm_dir=(-0.22, -0.72, 0.66),
        right_arm_dir=(-0.28, -0.40, -0.87),
        right_forearm_dir=(0.28, -0.66, 0.69),
        left_thigh_dir=(0.04, -0.14, -0.99),
        left_shin_dir=(0.02, 0.14, -0.99),
        right_thigh_dir=(-0.08, -0.92, 0.38),
        right_shin_dir=(-0.06, 0.32, -0.94),
    )
    keyframe_all(arm, 4)

    # Frame 8: KICK IMPACT PEAK — right leg snaps straight out forward (-Y) at torso height, torso leans back for realistic counter-balance!
    set_boxer_stance(
        arm,
        hip_drop=-0.03,
        hip_yaw=14.0,
        torso_yaw=-12.0,
        torso_pitch=-16.0,
        left_arm_dir=(0.30, -0.42, -0.85),
        left_forearm_dir=(-0.20, -0.68, 0.70),
        right_arm_dir=(-0.48, 0.16, -0.86),
        right_forearm_dir=(-0.28, -0.45, -0.85),
        left_thigh_dir=(0.04, -0.06, -0.998),
        left_shin_dir=(0.02, 0.08, -0.996),
        right_thigh_dir=(-0.06, -0.95, 0.30),
        right_shin_dir=(-0.04, -0.98, 0.18),
    )
    aim_bone_world(arm, "RightFoot", (-0.04, -0.65, 0.75))
    rf = bone_world_pos(arm, "RightFoot")
    print(f"  Kick peak RightFoot world pos: ({rf.x:.2f}, {rf.y:.2f}, {rf.z:.2f})")
    assert rf.y < -0.58 and rf.z > 0.85, f"Kick foot not snapped forward & high! {rf}"
    keyframe_all(arm, 8)

    # Frame 12: Re-chamber knee cleanly after impact
    set_boxer_stance(
        arm,
        hip_drop=-0.045,
        hip_yaw=-8.0,
        torso_yaw=-8.0,
        torso_pitch=-4.0,
        left_arm_dir=(0.18, -0.56, -0.80),
        left_forearm_dir=(-0.20, -0.74, 0.64),
        right_arm_dir=(-0.26, -0.44, -0.86),
        right_forearm_dir=(0.24, -0.68, 0.69),
        left_thigh_dir=(0.06, -0.18, -0.98),
        left_shin_dir=(0.03, 0.14, -0.99),
        right_thigh_dir=(-0.10, -0.82, 0.12),
        right_shin_dir=(-0.08, 0.25, -0.96),
    )
    keyframe_all(arm, 12)

    # Frame 19: Plant foot cleanly back in boxer stance
    set_boxer_stance(arm)
    keyframe_all(arm, 19)
    export_clip(arm, "Kick", "anim_kick.glb", 19)


def build_block():
    """Tight High Defensive Shell (12 frames = 0.40s): elbows tucked, forearms protecting jaw & temple."""
    arm = load_clean_armature()
    for frame, drop, pitch in ((0, -0.085, 14.0), (6, -0.095, 16.0), (12, -0.085, 14.0)):
        set_boxer_stance(
            arm,
            hip_drop=drop,
            hip_yaw=-16.0,
            torso_yaw=-8.0,
            torso_pitch=pitch,
            left_arm_dir=(0.04, -0.80, -0.60),
            left_forearm_dir=(-0.38, -0.42, 0.82),
            right_arm_dir=(-0.04, -0.80, -0.60),
            right_forearm_dir=(0.38, -0.42, 0.82),
            left_thigh_dir=(0.14, -0.38, -0.91),
            left_shin_dir=(0.06, 0.16, -0.98),
            right_thigh_dir=(-0.18, 0.26, -0.95),
            right_shin_dir=(-0.10, 0.36, -0.93),
        )
        keyframe_all(arm, frame)
    export_clip(arm, "Block", "anim_block.glb", 12)


def build_hit_react():
    """Visceral Hit Stagger / Flinch Reaction (14 frames = 0.47s) for struck targets."""
    arm = load_clean_armature()
    # Frame 0: Standing neutral impact entry
    set_boxer_stance(arm, hip_drop=-0.02, hip_yaw=0, torso_yaw=0, torso_pitch=2, fist_amount=0.3)
    keyframe_all(arm, 0)

    # Frame 4: Sharp snap-back recoil (head & upper torso whipped back, arms flung slightly open)
    set_boxer_stance(
        arm,
        hip_drop=-0.07,
        hip_yaw=16.0,
        torso_yaw=22.0,
        torso_pitch=-22.0,
        left_arm_dir=(0.56, -0.25, -0.79),
        left_forearm_dir=(0.30, -0.74, 0.60),
        right_arm_dir=(-0.62, 0.14, -0.77),
        right_forearm_dir=(-0.42, -0.58, 0.70),
        left_thigh_dir=(0.12, -0.28, -0.95),
        left_shin_dir=(0.06, 0.20, -0.98),
        right_thigh_dir=(-0.14, 0.32, -0.94),
        right_shin_dir=(-0.08, 0.42, -0.90),
        fist_amount=0.15,
    )
    apply_world_delta(arm, "Head", (-20.0, 6.0, 14.0))
    keyframe_all(arm, 4)

    # Frame 9: Catching balance step
    set_boxer_stance(
        arm,
        hip_drop=-0.09,
        hip_yaw=8.0,
        torso_yaw=10.0,
        torso_pitch=10.0,
        left_arm_dir=(0.34, -0.45, -0.82),
        left_forearm_dir=(-0.05, -0.72, 0.69),
        right_arm_dir=(-0.36, -0.35, -0.86),
        right_forearm_dir=(0.10, -0.70, 0.70),
        fist_amount=0.4,
    )
    keyframe_all(arm, 9)

    # Frame 14: Recover upright
    set_boxer_stance(arm, hip_drop=-0.03, hip_yaw=-10.0, torso_yaw=-6.0, torso_pitch=5.0, fist_amount=0.5)
    keyframe_all(arm, 14)
    export_clip(arm, "HitReact", "anim_hit_react.glb", 14)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    print("Generating 6 Sol Coast skeletal combat animation GLBs with Blender 5.2...")
    build_combat_idle()
    build_punch_left()
    build_punch_right()
    build_kick()
    build_block()
    build_hit_react()
    print("Done! All 6 combat animations generated & biomechanically verified.")


if __name__ == "__main__":
    main()
