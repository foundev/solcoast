import * as THREE from 'three';
import type { HumanAttackKind } from '../core/health';
import { clamp, lerp } from '../core/math';

export type HumanLocomotionMode =
  | 'idle'
  | 'combatIdle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'block'
  | 'punchLeft'
  | 'punchRight'
  | 'kick'
  | 'hitReact';

export type CombatActionKind = 'punchLeft' | 'punchRight' | 'kick' | 'hitReact';

export interface MocapClipSet {
  idle: THREE.AnimationClip | null;
  walk: THREE.AnimationClip | null;
  run: THREE.AnimationClip | null;
  jump: THREE.AnimationClip | null;
  combatIdle?: THREE.AnimationClip | null;
  punchLeft?: THREE.AnimationClip | null;
  punchRight?: THREE.AnimationClip | null;
  kick?: THREE.AnimationClip | null;
  block?: THREE.AnimationClip | null;
  hitReact?: THREE.AnimationClip | null;
}

const inPlaceClipCache = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();

/**
 * Converts a root-motion optical mocap AnimationClip into a clean in-place game clip
 * by removing horizontal (X, Z) translation drift from the Hips position track while
 * preserving natural vertical hip bounce (Y) and all bone rotation tracks untouched.
 * Cached per source clip so 200+ avatars share clips instead of cloning hundreds of times!
 */
export function makeInPlaceClip(clip: THREE.AnimationClip): THREE.AnimationClip {
  const cached = inPlaceClipCache.get(clip);
  if (cached) return cached;
  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    if (/hips\.position$/i.test(track.name)) {
      const vals = track.values;
      for (let i = 0; i < vals.length; i += 3) {
        vals[i] = 0; // remove lateral X drift
        vals[i + 2] = 0; // remove forward Z root-motion travel
      }
    }
  }
  inPlaceClipCache.set(clip, cloned);
  return cloned;
}

export interface HumanRigCombatOptions {
  combatStance?: boolean;
  blocking?: boolean;
}

export interface HumanRigController {
  mixer: THREE.AnimationMixer;
  playCombatAction: (action: CombatActionKind, timeScale?: number) => boolean;
  getActiveMode: () => HumanLocomotionMode;
  update: (
    dt: number,
    speed: number,
    sprinting: boolean,
    grounded: boolean,
    elapsed: number,
    ragdollFrozen?: boolean,
    combatOpts?: HumanRigCombatOptions,
  ) => void;
}

/**
 * Studio optical motion-capture + Blender 5.2 skeletal combat animation controller for
 * Ready Player Me full-body humanoid avatars (`Idle`, `CombatIdle`, `Walk`, `Run`, `Jump`,
 * `PunchLeft`, `PunchRight`, `Kick`, `Block`, `HitReact`) with snappy crossfades and
 * velocity-matched playback speed.
 */
export function createHumanRigController(
  model: THREE.Object3D,
  clips: THREE.AnimationClip[],
  preferredWalkClip?: string,
): HumanRigController {
  const mixer = new THREE.AnimationMixer(model);

  const findByPattern = (re: RegExp) => clips.find((c) => re.test(c.name)) ?? null;
  const normKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const idleClip = findByPattern(/^idle$/i) ?? findByPattern(/^(?!.*combat).*idle/i);
  const combatIdleClip = findByPattern(/^combatidle$/i) ?? findByPattern(/combat.*idle/i);
  const walkClip =
    (preferredWalkClip
      ? clips.find((c) => normKey(c.name) === normKey(preferredWalkClip))
      : null) ??
    findByPattern(/^walk$/i) ??
    findByPattern(/walk(?!.*jump)/i);
  const runClip = findByPattern(/^run$/i) ?? findByPattern(/run|jog/i);
  const jumpClip = findByPattern(/^jump$/i) ?? findByPattern(/jump/i);
  const blockClip = findByPattern(/^block$/i) ?? findByPattern(/block|guard/i);
  const punchLeftClip = findByPattern(/^punchleft$/i) ?? findByPattern(/punch_?l/i);
  const punchRightClip = findByPattern(/^punchright$/i) ?? findByPattern(/punch_?r/i);
  const kickClip = findByPattern(/^kick$/i) ?? findByPattern(/kick/i);
  const hitReactClip = findByPattern(/^hitreact$/i) ?? findByPattern(/hit_?react/i);

  const makeAction = (clip: THREE.AnimationClip | null, oneShot = false) => {
    if (!clip) return null;
    const action = mixer.clipAction(makeInPlaceClip(clip));
    if (oneShot) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    return action;
  };

  const idleAction = makeAction(idleClip);
  const combatIdleAction = makeAction(combatIdleClip);
  const walkAction = makeAction(walkClip);
  const runAction = makeAction(runClip);
  const jumpAction = makeAction(jumpClip, true);
  const blockAction = makeAction(blockClip);
  const punchLeftAction = makeAction(punchLeftClip, true);
  const punchRightAction = makeAction(punchRightClip, true);
  const kickAction = makeAction(kickClip, true);
  const hitReactAction = makeAction(hitReactClip, true);

  let activeMode: HumanLocomotionMode = 'idle';
  let oneShotMode: CombatActionKind | null = null;
  let oneShotRemaining = 0;

  if (idleAction) {
    idleAction.reset().play();
  }

  const getAction = (mode: HumanLocomotionMode): THREE.AnimationAction | null => {
    switch (mode) {
      case 'idle':
        return idleAction;
      case 'combatIdle':
        return combatIdleAction ?? idleAction;
      case 'walk':
        return walkAction ?? idleAction;
      case 'run':
        return runAction ?? walkAction ?? idleAction;
      case 'jump':
        return jumpAction ?? runAction ?? idleAction;
      case 'block':
        return blockAction ?? combatIdleAction ?? idleAction;
      case 'punchLeft':
        return punchLeftAction;
      case 'punchRight':
        return punchRightAction;
      case 'kick':
        return kickAction;
      case 'hitReact':
        return hitReactAction;
    }
  };

  const allActions = [
    idleAction,
    combatIdleAction,
    walkAction,
    runAction,
    jumpAction,
    blockAction,
    punchLeftAction,
    punchRightAction,
    kickAction,
    hitReactAction,
  ].filter((a): a is THREE.AnimationAction => a !== null);

  const transitionTo = (
    target: HumanLocomotionMode,
    fadeSec: number,
    forceRestart = false,
    warp = false,
    timeScale = 1.0,
  ) => {
    const to = getAction(target);
    if (!to) return false;
    const from = getAction(activeMode);
    if (from === to && !forceRestart) {
      activeMode = target;
      return true;
    }
    // Stop any stale third action left fading from rapid combo chaining so weights stay 100% clean
    for (const act of allActions) {
      if (act !== to && act !== from) {
        act.stop();
      }
    }
    to.enabled = true;
    // Only reset one-shot combat clips or actions that haven't started playing yet —
    // preserving walk/idle stride phase eliminates stiff lockstep restarts in stop-and-go lines!
    if (forceRestart || !to.isRunning()) {
      to.reset();
    }
    to.setEffectiveTimeScale(timeScale);
    to.setEffectiveWeight(1);
    to.play();
    if (from && from !== to) {
      from.crossFadeTo(to, fadeSec, warp);
    }
    activeMode = target;
    return true;
  };

  return {
    mixer,
    getActiveMode: () => activeMode,
    playCombatAction(action: CombatActionKind, timeScale = 1.0): boolean {
      const act = getAction(action);
      if (!act) return false;
      const safeScale = clamp(timeScale, 0.5, 2.0);
      const duration = Math.max(0.18, act.getClip().duration / safeScale);
      oneShotMode = action;
      oneShotRemaining = duration;
      transitionTo(action, 0.055, true, false, safeScale);
      return true;
    },
    update(
      dt: number,
      speed: number,
      sprinting: boolean,
      grounded: boolean,
      _elapsed: number,
      ragdollFrozen = false,
      combatOpts?: HumanRigCombatOptions,
    ) {
      if (oneShotMode !== null) {
        oneShotRemaining -= dt;
        if (oneShotRemaining <= 0 || ragdollFrozen) {
          oneShotMode = null;
          oneShotRemaining = 0;
        }
      }

      if (ragdollFrozen) {
        // Never play mid-air Jump animation while lying on the ground!
        // Grounded/downed poses are driven cleanly by applyGroundedPose or Rapier3D ragdoll.
        return;
      }

      if (oneShotMode === null) {
        let desired: HumanLocomotionMode;
        if (!grounded && jumpAction) {
          desired = 'jump';
        } else if (combatOpts?.blocking && blockAction) {
          desired = 'block';
        } else if (speed < 0.35) {
          desired = combatOpts?.combatStance && combatIdleAction ? 'combatIdle' : 'idle';
        } else if (sprinting || speed > 7.5) {
          desired = 'run';
        } else {
          desired = 'walk';
        }

        if (desired !== activeMode) {
          const fade =
            desired === 'jump' || desired === 'block'
              ? 0.09
              : activeMode === 'punchLeft' ||
                  activeMode === 'punchRight' ||
                  activeMode === 'kick' ||
                  activeMode === 'hitReact'
                ? 0.12
                : desired === 'run'
                  ? 0.18
                  : 0.22;
          transitionTo(desired, fade, false, desired === 'walk' || desired === 'run');
        }
      }

      if (walkAction && activeMode === 'walk') {
        // Calibrated to optical mocap walk stride (~1.65 m/s at 1.0x) so feet stay planted with zero moonwalk glide!
        walkAction.timeScale = clamp(speed / 1.72, 0.56, 1.48);
      } else if (runAction && activeMode === 'run') {
        runAction.timeScale = clamp(speed / 7.2, 0.85, 1.45);
      } else if (jumpAction && activeMode === 'jump') {
        jumpAction.timeScale = 1.0;
      } else if (combatIdleAction && activeMode === 'combatIdle') {
        combatIdleAction.timeScale = 1.0;
      } else if (blockAction && activeMode === 'block') {
        blockAction.timeScale = 1.0;
      }

      mixer.update(dt);
    },
  };
}

export const AVATAR_POSE_BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
] as const;

export interface AvatarBoneCache {
  all: { name: string; bone: THREE.Object3D }[];
  hips?: THREE.Object3D;
  spine?: THREE.Object3D;
  spine1?: THREE.Object3D;
  spine2?: THREE.Object3D;
  neck?: THREE.Object3D;
  head?: THREE.Object3D;
  lUpLeg?: THREE.Object3D;
  lLeg?: THREE.Object3D;
  lFoot?: THREE.Object3D;
  rUpLeg?: THREE.Object3D;
  rLeg?: THREE.Object3D;
  rFoot?: THREE.Object3D;
  lArm?: THREE.Object3D;
  lFore?: THREE.Object3D;
  lHand?: THREE.Object3D;
  rArm?: THREE.Object3D;
  rFore?: THREE.Object3D;
  rHand?: THREE.Object3D;
}

const avatarBoneCache = new WeakMap<THREE.Object3D, AvatarBoneCache>();

export function getAvatarBoneCache(avatarRoot: THREE.Object3D): AvatarBoneCache {
  let cache = avatarBoneCache.get(avatarRoot);
  if (cache) return cache;
  const all: { name: string; bone: THREE.Object3D }[] = [];
  for (const name of AVATAR_POSE_BONES) {
    const bone = avatarRoot.getObjectByName(name);
    if (bone) all.push({ name, bone });
  }
  cache = {
    all,
    hips: avatarRoot.getObjectByName('Hips') ?? undefined,
    spine: avatarRoot.getObjectByName('Spine') ?? undefined,
    spine1: avatarRoot.getObjectByName('Spine1') ?? undefined,
    spine2: avatarRoot.getObjectByName('Spine2') ?? undefined,
    neck: avatarRoot.getObjectByName('Neck') ?? undefined,
    head: avatarRoot.getObjectByName('Head') ?? undefined,
    lUpLeg: avatarRoot.getObjectByName('LeftUpLeg') ?? undefined,
    lLeg: avatarRoot.getObjectByName('LeftLeg') ?? undefined,
    lFoot: avatarRoot.getObjectByName('LeftFoot') ?? undefined,
    rUpLeg: avatarRoot.getObjectByName('RightUpLeg') ?? undefined,
    rLeg: avatarRoot.getObjectByName('RightLeg') ?? undefined,
    rFoot: avatarRoot.getObjectByName('RightFoot') ?? undefined,
    lArm: avatarRoot.getObjectByName('LeftArm') ?? undefined,
    lFore: avatarRoot.getObjectByName('LeftForeArm') ?? undefined,
    lHand: avatarRoot.getObjectByName('LeftHand') ?? undefined,
    rArm: avatarRoot.getObjectByName('RightArm') ?? undefined,
    rFore: avatarRoot.getObjectByName('RightForeArm') ?? undefined,
    rHand: avatarRoot.getObjectByName('RightHand') ?? undefined,
  };
  avatarBoneCache.set(avatarRoot, cache);
  return cache;
}

const _aimP0 = new THREE.Vector3();
const _aimP1 = new THREE.Vector3();
const _aimCurDir = new THREE.Vector3();
const _aimDesDir = new THREE.Vector3();
const _aimDelta = new THREE.Quaternion();
const _aimWorldQ = new THREE.Quaternion();
const _aimParentQ = new THREE.Quaternion();
const _origBoneQ = new THREE.Quaternion();
const _combatRefWorldQ = new THREE.Quaternion();
const _combatDir = new THREE.Vector3();
const _combatTwistQ = new THREE.Quaternion();
const _combatUpAxis = new THREE.Vector3(0, 1, 0);

export function aimBoneInAvatarSpace(
  refWorldQuat: THREE.Quaternion,
  bone: THREE.Object3D,
  child: THREE.Object3D,
  targetDirLocalToRoot: THREE.Vector3,
  blendWeight = 1.0,
): void {
  if (!bone.parent || blendWeight <= 0.001) return;
  if (blendWeight < 0.999) {
    _origBoneQ.copy(bone.quaternion);
  }
  bone.getWorldPosition(_aimP0);
  child.getWorldPosition(_aimP1);
  _aimCurDir.subVectors(_aimP1, _aimP0);
  if (_aimCurDir.lengthSq() < 1e-8) return;
  _aimCurDir.normalize();

  _aimDesDir.copy(targetDirLocalToRoot).normalize().applyQuaternion(refWorldQuat);

  _aimDelta.setFromUnitVectors(_aimCurDir, _aimDesDir);
  bone.getWorldQuaternion(_aimWorldQ);
  _aimWorldQ.premultiply(_aimDelta);
  bone.parent.getWorldQuaternion(_aimParentQ);
  bone.quaternion.copy(_aimParentQ).invert().multiply(_aimWorldQ);
  if (blendWeight < 0.999) {
    _origBoneQ.slerp(bone.quaternion, blendWeight);
    bone.quaternion.copy(_origBoneQ);
  }
  bone.updateMatrixWorld(true);
}

export interface AvatarRestPose {
  quats: Map<string, THREE.Quaternion>;
  hipsPos: THREE.Vector3;
}

/**
 * Captures the untouched glTF bind/rest pose ONCE on avatar clone BEFORE any AnimationMixer runs,
 * so ragdoll limits, grounded poses, and get-up recovery never corrupt against a mid-stride frame!
 */
export function captureAvatarRestPose(avatarRoot: THREE.Object3D): AvatarRestPose {
  const existing = avatarRoot.userData?.restPose as AvatarRestPose | undefined;
  if (existing) return existing;
  const quats = new Map<string, THREE.Quaternion>();
  for (const name of AVATAR_POSE_BONES) {
    const bone = avatarRoot.getObjectByName(name);
    if (bone) quats.set(name, bone.quaternion.clone());
  }
  const hips = avatarRoot.getObjectByName('Hips');
  const hipsPos = hips ? hips.position.clone() : new THREE.Vector3(0, 1.02, 0);
  const rest: AvatarRestPose = { quats, hipsPos };
  avatarRoot.userData.restPose = rest;
  return rest;
}

export function getAvatarRestPose(avatarRoot: THREE.Object3D): AvatarRestPose {
  return (avatarRoot.userData?.restPose as AvatarRestPose | undefined) ?? captureAvatarRestPose(avatarRoot);
}

const _groundRefQ = new THREE.Quaternion();
const _groundDir = new THREE.Vector3();
const _groundEul = new THREE.Euler(0, 0, 0, 'XYZ');
const _groundQ = new THREE.Quaternion();
const _getUpRefQ = new THREE.Quaternion();
const _getUpDir = new THREE.Vector3();
const _getUpEul = new THREE.Euler(0, 0, 0, 'XYZ');
const _getUpQ = new THREE.Quaternion();

/**
 * Poses a downed / knocked-out / airborne character naturally from their clean bind rest pose
 * using vector-aimed limbs (never stiff tipped-over standing mannequins or mid-air jump poses!).
 * Respects prone (`fallPitch < 0`, chest toward ground) vs supine (`fallPitch >= 0`, back on ground).
 */
export function applyGroundedPose(
  avatarRoot: THREE.Object3D,
  fallPitch: number,
  fallRoll: number,
  mode: 'airborne' | 'downed' | 'recovering' | 'stumble' | 'normal',
  seed = 0,
): void {
  const flatAmount = clamp(
    Math.max(Math.abs(Math.sin(fallPitch)), Math.abs(Math.sin(fallRoll))),
    0,
    1,
  );
  const weight =
    mode === 'downed'
      ? Math.max(0.85, smoothstep01(flatAmount))
      : mode === 'airborne'
        ? Math.max(0.55, smoothstep01(flatAmount))
        : smoothstep01((flatAmount - 0.12) / 0.72);
  if (weight <= 0.01) return;

  const rest = getAvatarRestPose(avatarRoot);
  const bones = getAvatarBoneCache(avatarRoot);

  // Reset from clean bind rest pose before aiming limbs so prior walk/jump frames never twist joints
  for (let i = 0; i < bones.all.length; i++) {
    const entry = bones.all[i];
    const rq = rest.quats.get(entry.name);
    if (rq) entry.bone.quaternion.slerp(rq, weight);
  }
  if (bones.hips) {
    bones.hips.position.lerp(rest.hipsPos, weight);
  }

  const prone = fallPitch < 0;
  const sideSign = Math.sin(seed * 3.7 + 0.5) >= 0 ? 1 : -1;

  // Natural head turn so cheek rests flush on pavement in prone or turns softly to side in supine
  if (bones.head) {
    _groundEul.set(prone ? -0.10 : 0.06, sideSign * (prone ? 0.95 : 0.48), sideSign * 0.08);
    _groundQ.setFromEuler(_groundEul);
    const rq = rest.quats.get('Head');
    if (rq) _groundQ.premultiply(rq);
    bones.head.quaternion.slerp(_groundQ, weight);
  }

  avatarRoot.updateWorldMatrix(true, true);
  const refObj = avatarRoot.parent ?? avatarRoot;
  refObj.getWorldQuaternion(_groundRefQ);

  const { lUpLeg, lLeg, lFoot, rUpLeg, rLeg, rFoot, lArm, lFore, lHand, rArm, rFore, rHand } = bones;

  if (prone) {
    // Lying FACE DOWN (fallPitch = -PI/2 -> -Z is DOWN toward ground, +Z is UP toward sky!):
    // Keep all limbs flush along the pavement plane (Z near 0 / slightly -Z) — ZERO floating banana feet or buried arms!
    // Mirror arm pose by sideSign so multiple knocked-out people lie naturally in varied poses.
    const upArm = sideSign >= 0 ? [lArm, lFore, lHand, -1] : [rArm, rFore, rHand, 1];
    const dnArm = sideSign >= 0 ? [rArm, rFore, rHand, 1] : [lArm, lFore, lHand, -1];
    if (upArm[0] && upArm[1] && upArm[2]) {
      const s = upArm[3] as number;
      aimBoneInAvatarSpace(_groundRefQ, upArm[0] as THREE.Object3D, upArm[1] as THREE.Object3D, _groundDir.set(s * 0.78, 0.40, -0.04), weight);
      aimBoneInAvatarSpace(_groundRefQ, upArm[1] as THREE.Object3D, upArm[2] as THREE.Object3D, _groundDir.set(s * 0.22, 0.97, -0.02), weight);
    }
    if (dnArm[0] && dnArm[1] && dnArm[2]) {
      const s = dnArm[3] as number;
      aimBoneInAvatarSpace(_groundRefQ, dnArm[0] as THREE.Object3D, dnArm[1] as THREE.Object3D, _groundDir.set(s * 0.42, -0.90, -0.03), weight);
      aimBoneInAvatarSpace(_groundRefQ, dnArm[1] as THREE.Object3D, dnArm[2] as THREE.Object3D, _groundDir.set(s * 0.28, -0.96, -0.02), weight);
    }
    // Both legs resting straight & flat on pavement, slightly splayed naturally (zero sky-floating heels!)
    if (lUpLeg && lLeg && lFoot) {
      aimBoneInAvatarSpace(_groundRefQ, lUpLeg, lLeg, _groundDir.set(-0.14, -0.99, -0.03), weight);
      aimBoneInAvatarSpace(_groundRefQ, lLeg, lFoot, _groundDir.set(-0.12, -0.99, -0.02), weight);
    }
    if (rUpLeg && rLeg && rFoot) {
      aimBoneInAvatarSpace(_groundRefQ, rUpLeg, rLeg, _groundDir.set(0.18, -0.98, -0.03), weight);
      aimBoneInAvatarSpace(_groundRefQ, rLeg, rFoot, _groundDir.set(0.16, -0.98, -0.02), weight);
    }
  } else {
    // Lying FACE UP / SUPINE (fallPitch = +PI/2 -> +Z is DOWN toward ground, -Z is UP toward sky!):
    // Arms relaxed out beside torso flush with pavement; one leg straight flat, one knee softly bent with HEEL grounded!
    if (lArm && lFore && lHand) {
      aimBoneInAvatarSpace(_groundRefQ, lArm, lFore, _groundDir.set(-0.56, -0.82, 0.06), weight);
      aimBoneInAvatarSpace(_groundRefQ, lFore, lHand, _groundDir.set(-0.32, -0.95, 0.03), weight);
    }
    if (rArm && rFore && rHand) {
      aimBoneInAvatarSpace(_groundRefQ, rArm, rFore, _groundDir.set(0.72, -0.69, 0.06), weight);
      aimBoneInAvatarSpace(_groundRefQ, rFore, rHand, _groundDir.set(0.46, -0.89, 0.02), weight);
    }
    if (lUpLeg && lLeg && lFoot) {
      if (sideSign < 0) {
        aimBoneInAvatarSpace(_groundRefQ, lUpLeg, lLeg, _groundDir.set(-0.18, -0.94, -0.26), weight);
        aimBoneInAvatarSpace(_groundRefQ, lLeg, lFoot, _groundDir.set(-0.16, -0.88, 0.44), weight);
      } else {
        aimBoneInAvatarSpace(_groundRefQ, lUpLeg, lLeg, _groundDir.set(-0.14, -0.99, 0.05), weight);
        aimBoneInAvatarSpace(_groundRefQ, lLeg, lFoot, _groundDir.set(-0.16, -0.99, 0.04), weight);
      }
    }
    if (rUpLeg && rLeg && rFoot) {
      if (sideSign >= 0) {
        // Right knee gently bent upward (-Z) while right shin slopes DOWN (+Z) so heel sits flush on the asphalt!
        aimBoneInAvatarSpace(_groundRefQ, rUpLeg, rLeg, _groundDir.set(0.18, -0.94, -0.26), weight);
        aimBoneInAvatarSpace(_groundRefQ, rLeg, rFoot, _groundDir.set(0.16, -0.88, 0.44), weight);
      } else {
        aimBoneInAvatarSpace(_groundRefQ, rUpLeg, rLeg, _groundDir.set(0.14, -0.99, 0.05), weight);
        aimBoneInAvatarSpace(_groundRefQ, rLeg, rFoot, _groundDir.set(0.16, -0.99, 0.04), weight);
      }
    }
  }
}

/**
 * Computes anatomically accurate, 100% left/right symmetric bone rotations for the 3-stage
 * physical get-up ('kneel' -> 'crouch' -> 'stand') using vector-aiming in character space
 * (eliminating mirrored Euler arm-twist bugs and buried shins on Ready Player Me rigs!).
 */
export function buildGetUpStageQuats(
  avatarRoot: THREE.Object3D,
  restQuats: Map<string, THREE.Quaternion>,
  stage: 'kneel' | 'crouch' | 'stand',
): Map<string, THREE.Quaternion> {
  const out = new Map<string, THREE.Quaternion>();
  const bones = getAvatarBoneCache(avatarRoot);

  // Temporarily save live bone rotations so building target stage poses never disturbs current frame
  const saved = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const entry of bones.all) {
    saved.set(entry.bone, entry.bone.quaternion.clone());
    const rq = restQuats.get(entry.name);
    if (rq) entry.bone.quaternion.copy(rq);
  }

  if (stage !== 'stand') {
    const { hips, spine2, head, lUpLeg, lLeg, lFoot, rUpLeg, rLeg, rFoot, lArm, lFore, lHand, rArm, rFore, rHand } =
      bones;
    const spine = avatarRoot.getObjectByName('Spine');

    if (stage === 'kneel') {
      // Stage 1: True all-fours hands-and-knees push-up (torso horizontal, hands planted on ground, shins horizontal behind knees!)
      if (hips) {
        _getUpEul.set(1.36, 0, 0);
        _getUpQ.setFromEuler(_getUpEul);
        hips.quaternion.multiply(_getUpQ);
      }
      if (spine) {
        _getUpEul.set(-0.14, 0, 0);
        _getUpQ.setFromEuler(_getUpEul);
        spine.quaternion.multiply(_getUpQ);
      }
      if (spine2) {
        _getUpEul.set(-0.16, 0, 0);
        _getUpQ.setFromEuler(_getUpEul);
        spine2.quaternion.multiply(_getUpQ);
      }
      if (head) {
        _getUpEul.set(-0.68, 0, 0);
        _getUpQ.setFromEuler(_getUpEul);
        head.quaternion.multiply(_getUpQ);
      }
      avatarRoot.updateWorldMatrix(true, true);
      const refObj = avatarRoot.parent ?? avatarRoot;
      refObj.getWorldQuaternion(_getUpRefQ);

      // Thighs straight down to knees on ground; shins horizontal backward so feet rest ON TOP of pavement!
      if (lUpLeg && lLeg && lFoot) {
        aimBoneInAvatarSpace(_getUpRefQ, lUpLeg, lLeg, _getUpDir.set(-0.12, -0.97, -0.20));
        aimBoneInAvatarSpace(_getUpRefQ, lLeg, lFoot, _getUpDir.set(-0.10, 0.04, 0.99));
      }
      if (rUpLeg && rLeg && rFoot) {
        aimBoneInAvatarSpace(_getUpRefQ, rUpLeg, rLeg, _getUpDir.set(0.12, -0.97, -0.20));
        aimBoneInAvatarSpace(_getUpRefQ, rLeg, rFoot, _getUpDir.set(0.10, 0.04, 0.99));
      }
      // Both arms straight down from shoulders so hands plant squarely on the pavement!
      if (lArm && lFore && lHand) {
        aimBoneInAvatarSpace(_getUpRefQ, lArm, lFore, _getUpDir.set(-0.14, -0.97, -0.20));
        aimBoneInAvatarSpace(_getUpRefQ, lFore, lHand, _getUpDir.set(-0.08, -0.99, -0.06));
      }
      if (rArm && rFore && rHand) {
        aimBoneInAvatarSpace(_getUpRefQ, rArm, rFore, _getUpDir.set(0.14, -0.97, -0.20));
        aimBoneInAvatarSpace(_getUpRefQ, rFore, rHand, _getUpDir.set(0.08, -0.99, -0.06));
      }
    } else if (stage === 'crouch') {
      // Stage 2: Athletic low rising squat (BOTH feet planted at equal ground height — zero floating flamingo leg!)
      if (hips) {
        _getUpEul.set(0.42, 0.04, 0);
        _getUpQ.setFromEuler(_getUpEul);
        hips.quaternion.multiply(_getUpQ);
      }
      if (spine) {
        _getUpEul.set(0.12, 0, 0);
        _getUpQ.setFromEuler(_getUpEul);
        spine.quaternion.multiply(_getUpQ);
      }
      if (head) {
        _getUpEul.set(-0.34, 0, 0);
        _getUpQ.setFromEuler(_getUpEul);
        head.quaternion.multiply(_getUpQ);
      }
      avatarRoot.updateWorldMatrix(true, true);
      const refObj = avatarRoot.parent ?? avatarRoot;
      refObj.getWorldQuaternion(_getUpRefQ);

      // Matched vertical leg drop (~0.63m each) so both lead and trailing feet stay firmly planted on the pavement
      if (lUpLeg && lLeg && lFoot) {
        aimBoneInAvatarSpace(_getUpRefQ, lUpLeg, lLeg, _getUpDir.set(-0.14, -0.48, -0.87));
        aimBoneInAvatarSpace(_getUpRefQ, lLeg, lFoot, _getUpDir.set(-0.08, -0.95, 0.30));
      }
      if (rUpLeg && rLeg && rFoot) {
        aimBoneInAvatarSpace(_getUpRefQ, rUpLeg, rLeg, _getUpDir.set(0.14, -0.78, 0.61));
        aimBoneInAvatarSpace(_getUpRefQ, rLeg, rFoot, _getUpDir.set(0.10, -0.65, 0.75));
      }
      // Left hand bracing down onto lead thigh/knee, right arm balancing cleanly
      if (lArm && lFore && lHand) {
        aimBoneInAvatarSpace(_getUpRefQ, lArm, lFore, _getUpDir.set(-0.18, -0.78, -0.60));
        aimBoneInAvatarSpace(_getUpRefQ, lFore, lHand, _getUpDir.set(0.06, -0.68, -0.73));
      }
      if (rArm && rFore && rHand) {
        aimBoneInAvatarSpace(_getUpRefQ, rArm, rFore, _getUpDir.set(0.32, -0.86, -0.38));
        aimBoneInAvatarSpace(_getUpRefQ, rFore, rHand, _getUpDir.set(0.16, -0.88, -0.44));
      }
    }
  }

  for (const entry of bones.all) {
    out.set(entry.name, entry.bone.quaternion.clone());
  }
  // Restore live bone rotations untouched
  for (const [bone, q] of saved) {
    bone.quaternion.copy(q);
  }
  avatarRoot.updateWorldMatrix(true, true);
  return out;
}

export interface HumanCombatPoseState {
  attackKind: HumanAttackKind;
  attackTimer: number;
  attackDuration: number;
  blocking?: boolean;
  hitFlinchTimer?: number;
}

function smoothstep01(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * Blends upper-body boxing guard, 3-hit punch combo, heavy kick, and hit-flinch poses
 * cleanly on top of live optical mocap Idle/Walk/Run playback.
 */
export function applyCombatPoseOverlay(
  avatarRoot: THREE.Object3D,
  state: HumanCombatPoseState,
): void {
  const attacking =
    state.attackKind !== 'none' && state.attackDuration > 0 && state.attackTimer > 0;
  const blocking = Boolean(state.blocking) && !attacking;
  const flinch = state.hitFlinchTimer ?? 0;

  if (!attacking && !blocking && flinch <= 0.005) return;

  const bones = getAvatarBoneCache(avatarRoot);
  avatarRoot.updateWorldMatrix(true, true);
  const refObj = avatarRoot.parent ?? avatarRoot;
  refObj.getWorldQuaternion(_combatRefWorldQ);

  const {
    spine2,
    neck,
    head,
    lArm,
    lFore,
    lHand,
    rArm,
    rFore,
    rHand,
    rUpLeg,
    rLeg,
    rFoot,
  } = bones;

  if (blocking) {
    if (lArm && lFore && lHand) {
      aimBoneInAvatarSpace(_combatRefWorldQ, lArm, lFore, _combatDir.set(-0.22, -0.52, -0.82), 0.92);
      aimBoneInAvatarSpace(_combatRefWorldQ, lFore, lHand, _combatDir.set(0.24, 0.86, -0.44), 0.92);
    }
    if (rArm && rFore && rHand) {
      aimBoneInAvatarSpace(_combatRefWorldQ, rArm, rFore, _combatDir.set(0.22, -0.52, -0.82), 0.92);
      aimBoneInAvatarSpace(_combatRefWorldQ, rFore, rHand, _combatDir.set(-0.24, 0.86, -0.44), 0.92);
    }
    return;
  }

  if (attacking) {
    const u = clamp(1 - state.attackTimer / state.attackDuration, 0, 1);
    const overallWeight =
      u < 0.2
        ? smoothstep01(u / 0.2)
        : u > 0.68
          ? 1 - smoothstep01((u - 0.68) / 0.32)
          : 1.0;
    const strikeT =
      u < 0.22
        ? 0
        : u < 0.48
          ? smoothstep01((u - 0.22) / 0.26)
          : u < 0.68
            ? 1
            : 1 - smoothstep01((u - 0.68) / 0.32);

    if (spine2) {
      const twistSign =
        state.attackKind === 'jab'
          ? -0.34
          : state.attackKind === 'cross'
            ? 0.38
            : state.attackKind === 'hook'
              ? -0.52
              : 0.22;
      _combatTwistQ.setFromAxisAngle(_combatUpAxis, twistSign * strikeT * overallWeight);
      spine2.quaternion.multiply(_combatTwistQ);
      spine2.updateMatrixWorld(true);
    }

    if (state.attackKind === 'jab' || state.attackKind === 'hook') {
      if (lArm && lFore && lHand) {
        if (state.attackKind === 'jab') {
          _combatDir.set(
            lerp(-0.26, -0.04, strikeT),
            lerp(-0.28, 0.08, strikeT),
            lerp(-0.68, -0.996, strikeT),
          );
          aimBoneInAvatarSpace(_combatRefWorldQ, lArm, lFore, _combatDir, overallWeight);
          _combatDir.set(
            lerp(0.22, 0.04, strikeT),
            lerp(0.74, 0.06, strikeT),
            lerp(-0.64, -0.997, strikeT),
          );
          aimBoneInAvatarSpace(_combatRefWorldQ, lFore, lHand, _combatDir, overallWeight);
        } else {
          // Wide arcing left hook across front
          _combatDir.set(
            lerp(-0.88, -0.16, strikeT),
            lerp(-0.08, 0.14, strikeT),
            lerp(-0.46, -0.97, strikeT),
          );
          aimBoneInAvatarSpace(_combatRefWorldQ, lArm, lFore, _combatDir, overallWeight);
          _combatDir.set(
            lerp(0.45, 0.82, strikeT),
            lerp(0.22, 0.14, strikeT),
            lerp(-0.86, -0.54, strikeT),
          );
          aimBoneInAvatarSpace(_combatRefWorldQ, lFore, lHand, _combatDir, overallWeight);
        }
      }
      if (rArm && rFore && rHand) {
        aimBoneInAvatarSpace(_combatRefWorldQ, rArm, rFore, _combatDir.set(0.22, -0.5, -0.84), overallWeight * 0.9);
        aimBoneInAvatarSpace(_combatRefWorldQ, rFore, rHand, _combatDir.set(-0.24, 0.86, -0.44), overallWeight * 0.9);
      }
    } else if (state.attackKind === 'cross') {
      if (rArm && rFore && rHand) {
        _combatDir.set(
          lerp(0.26, 0.04, strikeT),
          lerp(-0.28, 0.09, strikeT),
          lerp(-0.68, -0.995, strikeT),
        );
        aimBoneInAvatarSpace(_combatRefWorldQ, rArm, rFore, _combatDir, overallWeight);
        _combatDir.set(
          lerp(-0.22, -0.04, strikeT),
          lerp(0.74, 0.06, strikeT),
          lerp(-0.64, -0.997, strikeT),
        );
        aimBoneInAvatarSpace(_combatRefWorldQ, rFore, rHand, _combatDir, overallWeight);
      }
      if (lArm && lFore && lHand) {
        aimBoneInAvatarSpace(_combatRefWorldQ, lArm, lFore, _combatDir.set(-0.22, -0.5, -0.84), overallWeight * 0.9);
        aimBoneInAvatarSpace(_combatRefWorldQ, lFore, lHand, _combatDir.set(0.24, 0.86, -0.44), overallWeight * 0.9);
      }
    } else if (state.attackKind === 'heavy') {
      // High-impact front/roundhouse kick + fighter guard
      if (rUpLeg && rLeg && rFoot) {
        _combatDir.set(
          lerp(0.08, 0.06, strikeT),
          lerp(-0.45, 0.34, strikeT),
          lerp(-0.88, -0.93, strikeT),
        );
        aimBoneInAvatarSpace(_combatRefWorldQ, rUpLeg, rLeg, _combatDir, overallWeight);
        _combatDir.set(
          lerp(0.04, 0.03, strikeT),
          lerp(-0.82, 0.22, strikeT),
          lerp(-0.56, -0.97, strikeT),
        );
        aimBoneInAvatarSpace(_combatRefWorldQ, rLeg, rFoot, _combatDir, overallWeight);
      }
      if (lArm && lFore && lHand) {
        aimBoneInAvatarSpace(_combatRefWorldQ, lArm, lFore, _combatDir.set(-0.24, -0.46, -0.85), overallWeight * 0.88);
        aimBoneInAvatarSpace(_combatRefWorldQ, lFore, lHand, _combatDir.set(0.24, 0.86, -0.44), overallWeight * 0.88);
      }
      if (rArm && rFore && rHand) {
        aimBoneInAvatarSpace(_combatRefWorldQ, rArm, rFore, _combatDir.set(0.32, -0.55, -0.77), overallWeight * 0.85);
        aimBoneInAvatarSpace(_combatRefWorldQ, rFore, rHand, _combatDir.set(-0.2, 0.82, -0.52), overallWeight * 0.85);
      }
    }
    return;
  }

  // Hit-flinch recoil
  const flinchW = clamp(flinch / 0.22, 0, 1) * 0.65;
  if (spine2 && neck) {
    aimBoneInAvatarSpace(_combatRefWorldQ, spine2, neck, _combatDir.set(0, 0.92, 0.38), flinchW);
  }
  if (neck && head) {
    aimBoneInAvatarSpace(_combatRefWorldQ, neck, head, _combatDir.set(0, 0.86, 0.48), flinchW);
  }
}

const _lugRefQ = new THREE.Quaternion();
const _lugDir = new THREE.Vector3();
const _lugHandWorld = new THREE.Vector3();
const _lugHandLocal = new THREE.Vector3();
const _lugParentInv = new THREE.Matrix4();

/**
 * Biomechanically poses a traveler's right arm to grip & pull a rolling suitcase behind them
 * (eliminating arm swing through the bag) and solves the exact right-triangle tilt angle so:
 *   1. The suitcase's rolling wheels stay 100% planted on the floor (y = 0, zero floating!)
 *   2. The suitcase tilts naturally back at ~22°–34° while being pulled (or stands upright when idle)
 *   3. The telescoping handle grip sits directly inside the avatar's actual 3D RightHand palm!
 */
export function applyLuggagePullPose(
  avatarRoot: THREE.Object3D,
  bagRoot: THREE.Object3D | null | undefined,
  walking: boolean,
  elapsed = 0,
  bagIsSibling = false,
): void {
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);

  const { rArm, rFore, rHand } = bones;
  if (rArm && rFore && rHand) {
    if (walking) {
      // Right arm reaches comfortably down, slightly out (+X), and BACK (+Z) pulling the tilted suitcase behind the hip!
      const bob = Math.sin(elapsed * 6.8) * 0.03;
      aimBoneInAvatarSpace(_lugRefQ, rArm, rFore, _lugDir.set(0.22, -0.82 + bob, 0.52), 0.96);
      aimBoneInAvatarSpace(_lugRefQ, rFore, rHand, _lugDir.set(0.10, -0.85, 0.51), 0.96);
    } else {
      // Standing in line: right arm rests naturally down beside hip with hand resting on the upright suitcase handle!
      aimBoneInAvatarSpace(_lugRefQ, rArm, rFore, _lugDir.set(0.20, -0.96, 0.14), 0.88);
      aimBoneInAvatarSpace(_lugRefQ, rFore, rHand, _lugDir.set(0.10, -0.98, 0.12), 0.88);
    }
  }

  if (!bagRoot) return;

  // Read exact 3D position of the RightHand palm in personRoot local coordinates!
  personRoot.updateMatrixWorld(true);
  if (rHand) {
    rHand.getWorldPosition(_lugHandWorld);
    _lugParentInv.copy(personRoot.matrixWorld).invert();
    _lugHandLocal.copy(_lugHandWorld).applyMatrix4(_lugParentInv);
    // Offset slightly down/out from wrist joint to the actual closed palm grip center
    _lugHandLocal.y -= 0.055;
    _lugHandLocal.x += 0.025;
  } else {
    _lugHandLocal.set(0.27, walking ? 0.82 : 0.90, walking ? 0.28 : 0.08);
  }

  const handleH = typeof bagRoot.userData?.handleH === 'number' ? bagRoot.userData.handleH : 0.98;
  const wheelHalfD = typeof bagRoot.userData?.wheelHalfD === 'number' ? bagRoot.userData.wheelHalfD : 0.085;
  const L = Math.max(0.72, handleH - 0.035);
  const railZ = 0.045; // Telescoping handle rails sit ~4.5cm toward -Z on luggage GLBs

  // Exact kinematic angle so handle top lands directly inside the RightHand palm while wheels rest at y = 0!
  const minTilt = walking ? 0.34 : 0.04; // At least ~20° pull tilt when rolling, nearly upright when standing!
  const maxTilt = walking ? 0.66 : 0.36;
  const cosRaw = clamp(_lugHandLocal.y / L, Math.cos(maxTilt), Math.cos(minTilt));
  const theta = Math.acos(cosRaw);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);

  // Keep front/pivot wheel tangent to y = 0.000m (zero floating, zero floor penetration!)
  const bagLocalY = wheelHalfD * sinT;
  const bagLocalX = _lugHandLocal.x;
  const bagLocalZ = _lugHandLocal.z + L * sinT + railZ * cosT;
  const swayRoll = walking ? Math.sin(elapsed * 6.8) * 0.035 : 0;

  if (!bagIsSibling) {
    bagRoot.position.set(bagLocalX, bagLocalY, bagLocalZ);
    bagRoot.rotation.set(-theta, 0, swayRoll, 'YXZ');
  } else {
    // Convert personRoot-local bag transform into shared parent space (used by BaggageClaimSystem!)
    const ry = personRoot.rotation.y;
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const wx = personRoot.position.x + bagLocalX * c + bagLocalZ * s;
    const wz = personRoot.position.z - bagLocalX * s + bagLocalZ * c;
    bagRoot.position.set(wx, personRoot.position.y + bagLocalY, wz);
    bagRoot.rotation.set(-theta, ry, swayRoll, 'YXZ');
  }
}

const _ikS = new THREE.Vector3();
const _ikF = new THREE.Vector3();
const _ikH = new THREE.Vector3();
const _ikV = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikElbow = new THREE.Vector3();
const _ikAimUpper = new THREE.Vector3();
const _ikAimFore = new THREE.Vector3();
const _ikLeftTgt = new THREE.Vector3();
const _ikRightTgt = new THREE.Vector3();
const _ikHandL = new THREE.Vector3();
const _ikHandR = new THREE.Vector3();
const _ikMidLocal = new THREE.Vector3();
const _ikBagLocal = new THREE.Vector3();
const _ikBagWorld = new THREE.Vector3();
const _ikFromLocal = new THREE.Vector3();
const _ikToLocal = new THREE.Vector3();
const _ikParentMat = new THREE.Matrix4();
const _ikParentInv = new THREE.Matrix4();

/**
 * Exact 2-bone analytical Law-of-Cosines arm IK solver in `personRoot` local space
 * (`-Z` forward, `+Y` up, `+X` right). Places the wrist/hand cleanly onto `targetLocal`
 * while bending the elbow naturally along `poleLocal` (outward, downward, slightly back).
 */
function solveTwoBoneArmIK(
  personRoot: THREE.Object3D,
  refWorldQuat: THREE.Quaternion,
  invPersonMat: THREE.Matrix4,
  arm: THREE.Object3D,
  fore: THREE.Object3D,
  hand: THREE.Object3D,
  targetLocal: THREE.Vector3,
  poleLocal: THREE.Vector3,
  weight: number,
): void {
  if (weight <= 0.005) return;
  personRoot.updateMatrixWorld(true);
  arm.getWorldPosition(_ikS).applyMatrix4(invPersonMat);
  fore.getWorldPosition(_ikF).applyMatrix4(invPersonMat);
  hand.getWorldPosition(_ikH).applyMatrix4(invPersonMat);

  const l1 = Math.max(0.16, _ikS.distanceTo(_ikF));
  const l2 = Math.max(0.16, _ikF.distanceTo(_ikH));

  _ikV.subVectors(targetLocal, _ikS);
  const rawDist = _ikV.length();
  if (rawDist < 1e-4) return;
  _ikDir.copy(_ikV).multiplyScalar(1 / rawDist);

  const minD = Math.abs(l1 - l2) + 0.03;
  const maxD = l1 + l2 - 0.012;
  const d = clamp(rawDist, minD, maxD);

  const cosAlpha = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Orthogonalize pole hint against shoulder->target axis so elbow never flips
  _ikPole.copy(poleLocal).addScaledVector(_ikDir, -poleLocal.dot(_ikDir));
  if (_ikPole.lengthSq() < 1e-5) {
    _ikPole.set(poleLocal.x >= 0 ? 1 : -1, -1, 0.3).addScaledVector(_ikDir, -0.1);
  }
  _ikPole.normalize();

  _ikElbow
    .copy(_ikS)
    .addScaledVector(_ikDir, l1 * cosAlpha)
    .addScaledVector(_ikPole, l1 * sinAlpha);

  _ikAimUpper.subVectors(_ikElbow, _ikS).normalize();
  aimBoneInAvatarSpace(refWorldQuat, arm, fore, _ikAimUpper, weight);

  // Re-evaluate forearm direction directly from updated elbow -> target for crisp palm contact!
  fore.getWorldPosition(_ikF).applyMatrix4(invPersonMat);
  _ikAimFore.subVectors(targetLocal, _ikF);
  if (_ikAimFore.lengthSq() > 1e-6) {
    _ikAimFore.normalize();
    aimBoneInAvatarSpace(refWorldQuat, fore, hand, _ikAimFore, weight);
  }
}

export interface LuggageTransferOptions {
  /** Normalized progress across the full pick-up -> carry -> set-down -> release cycle (0..1). */
  progress: number;
  /** World/parent-space coordinates where the suitcase starts resting (e.g. cart deck, belt, curb). */
  fromPos: THREE.Vector3;
  /** World/parent-space coordinates where the suitcase is set down (e.g. conveyor belt, marble floor, car trunk). */
  toPos: THREE.Vector3;
  /** Starting X-pitch of suitcase (e.g. Math.PI * 0.5 if lying flat on belt/cart, 0 if upright on curb). */
  fromPitch: number;
  /** Ending X-pitch of suitcase (e.g. Math.PI * 0.5 when placed flat on belt/trunk, 0 when planted upright on floor). */
  toPitch: number;
  /** Starting yaw of suitcase in shared parent space. */
  fromYaw: number;
  /** Ending yaw of suitcase in shared parent space. */
  toYaw: number;
  /** Half-width between left & right hand grips on the suitcase (default 0.22m). */
  gripHalfWidth?: number;
  /** Vertical carry height of the suitcase center above the person's feet while held close to core (default 0.80m). */
  carryHeight?: number;
  /** Forward distance from person centerline while carrying the suitcase close to the body (default 0.34m). */
  carryForward?: number;
  /** Optional vertical lift clearance boost during transfer (default 0.08m). */
  liftClearance?: number;
  /** If true, hides suitcase right after release (e.g. stowed inside car trunk). */
  hideAfterRelease?: boolean;
  /** If true, hides suitcase before grip (e.g. pulling out of car trunk). */
  hideBeforeGrip?: boolean;
}

/**
 * Full-body biomechanical two-handed suitcase Pick-Up, Carry & Set-Down controller:
 *   - 0.00..0.24 (REACH & GRIP): Knees bend, hips drop, spine hinges smoothly forward, head looks down,
 *     and 2-bone analytical IK drives BOTH hands onto the left/right edges of the resting suitcase!
 *   - 0.24..0.44 (HEAVE TO CORE): Legs straighten, elbows tuck the heavy suitcase close to waist/core!
 *   - 0.44..0.62 (CARRY / PIVOT): Both hands physically support the suitcase in front of the torso while
 *     the person steps or smoothly rotates toward the drop surface (zero snapping, zero torso clipping!).
 *   - 0.62..0.80 (LOWER & SET DOWN): Knees & spine bend again as both hands lower the suitcase flush onto
 *     the destination surface (belt, floor, or car trunk)!
 *   - 0.80..1.00 (RELEASE & RECOVER): Suitcase rests solidly on the destination while hands pull back and
 *     the person stands back up cleanly!
 */
export function applyLuggageTransferPose(
  avatarRoot: THREE.Object3D,
  bagRoot: THREE.Object3D | null | undefined,
  opts: LuggageTransferOptions,
): void {
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  const rest = getAvatarRestPose(avatarRoot);
  const p = clamp(opts.progress, 0, 1);

  const T_GRIP = 0.24;
  const T_HEAVE = 0.44;
  const T_CARRY_END = 0.62;
  const T_SET = 0.80;

  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);
  _ikParentMat.copy(personRoot.matrixWorld);
  _ikParentInv.copy(_ikParentMat).invert();

  // Convert start & end bag positions from shared parent space -> personRoot local space!
  // Use updateWorldMatrix(true, false) so we update only sharedParent & its ancestors,
  // NOT recursively all ~6,000 sibling nodes inside airportSecurity.group / baggageClaim.group!
  const sharedParent = personRoot.parent;
  if (sharedParent) {
    sharedParent.updateWorldMatrix(true, false);
    _ikFromLocal.copy(opts.fromPos).applyMatrix4(sharedParent.matrixWorld).applyMatrix4(_ikParentInv);
    _ikToLocal.copy(opts.toPos).applyMatrix4(sharedParent.matrixWorld).applyMatrix4(_ikParentInv);
  } else {
    _ikFromLocal.copy(opts.fromPos).applyMatrix4(_ikParentInv);
    _ikToLocal.copy(opts.toPos).applyMatrix4(_ikParentInv);
  }

  const gripHalfW = opts.gripHalfWidth ?? 0.22;
  const carryY = opts.carryHeight ?? 0.86;
  const carryFwd = opts.carryForward ?? 0.36;
  const liftClear = opts.liftClearance ?? 0.08;

  // Every luggage GLB's origin is at its bottom wheels (y = 0):
  //  - Upright (pitch = 0): body/handle grip center sits ~0.34m above bag.position.y
  //  - Laid flat (pitch = PI/2): suitcase thickness center sits ~0.12m above bag.position.y
  const fromGripOffY = lerp(0.34, 0.12, Math.sin(Math.min(Math.PI * 0.5, Math.abs(opts.fromPitch))));
  const toGripOffY = lerp(0.34, 0.12, Math.sin(Math.min(Math.PI * 0.5, Math.abs(opts.toPitch))));

  // Height-dependent squat & spine-hinge depths: floor (y~0) requires deep knee bend, belt/cart (y~0.6) medium hinge!
  const pickHeight = Math.max(0, opts.fromPos.y - personRoot.position.y);
  const dropHeight = Math.max(0, opts.toPos.y - personRoot.position.y);
  const pickSquatMax = clamp(0.88 - pickHeight * 0.72, 0.26, 0.88);
  const dropSquatMax = clamp(0.88 - dropHeight * 0.72, 0.26, 0.88);
  const pickLeanMax = clamp(0.95 - pickHeight * 0.42, 0.45, 0.95);
  const dropLeanMax = clamp(0.95 - dropHeight * 0.42, 0.45, 0.95);

  let armWeight = 0;
  let squat = 0;
  let lean = 0;
  let lookDown = 0;
  let bagGripped = false;
  let gripBlend = 0; // 0 = locked to surface, 1 = driven directly by post-IK hand midpoint!

  // Compute desired palm-grip height in personRoot local space (`_ikBagLocal`) + body posture weights
  if (p < T_GRIP) {
    // 1. REACH & GRIP: person crouches/leans toward resting suitcase at `fromPos`
    const u = smoothstep01(p / T_GRIP);
    armWeight = u;
    squat = u * pickSquatMax;
    lean = u * pickLeanMax;
    lookDown = u * 0.88;
    _ikBagLocal.copy(_ikFromLocal);
    _ikBagLocal.y = Math.max(0.28, _ikFromLocal.y + fromGripOffY);
    _ikBagLocal.z = clamp(_ikFromLocal.z, -0.72, -0.24);
  } else if (p < T_HEAVE) {
    // 2. HEAVE TO CORE: lift suitcase off surface A and tuck close to body!
    const u = smoothstep01((p - T_GRIP) / (T_HEAVE - T_GRIP));
    armWeight = 1.0;
    squat = lerp(pickSquatMax, 0.10, u);
    lean = lerp(pickLeanMax, 0.16, u);
    lookDown = lerp(0.88, 0.35, u);
    bagGripped = true;
    gripBlend = smoothstep01((p - T_GRIP) / 0.06);
    _ikBagLocal.set(
      lerp(_ikFromLocal.x, 0, u),
      lerp(Math.max(0.28, _ikFromLocal.y + fromGripOffY), carryY, u) + Math.sin(u * Math.PI) * liftClear,
      lerp(clamp(_ikFromLocal.z, -0.72, -0.24), -carryFwd, u),
    );
  } else if (p < T_CARRY_END) {
    // 3. CARRY / PIVOT: steady load-bearing posture carrying suitcase close to core!
    const u = smoothstep01((p - T_HEAVE) / (T_CARRY_END - T_HEAVE));
    armWeight = 1.0;
    squat = 0.10 + Math.sin(u * Math.PI) * 0.04;
    lean = 0.16;
    lookDown = 0.32;
    bagGripped = true;
    gripBlend = 1.0;
    _ikBagLocal.set(0, carryY + Math.sin(u * Math.PI) * 0.03, -carryFwd);
  } else if (p < T_SET) {
    // 4. LOWER & SET DOWN: bend knees/spine and lower suitcase smoothly onto surface B!
    const u = smoothstep01((p - T_CARRY_END) / (T_SET - T_CARRY_END));
    armWeight = 1.0;
    squat = lerp(0.10, dropSquatMax, u);
    lean = lerp(0.16, dropLeanMax, u);
    lookDown = lerp(0.32, 0.88, u);
    bagGripped = true;
    gripBlend = 1.0 - smoothstep01((p - (T_SET - 0.06)) / 0.06);
    _ikBagLocal.set(
      lerp(0, _ikToLocal.x, u),
      lerp(carryY, Math.max(0.28, _ikToLocal.y + toGripOffY), u) + Math.sin(u * Math.PI) * (liftClear * 0.6),
      lerp(-carryFwd, clamp(_ikToLocal.z, -0.72, -0.24), u),
    );
  } else {
    // 5. RELEASE & RECOVER: suitcase stays planted on surface B while hands retract & person stands upright!
    const u = smoothstep01((p - T_SET) / (1 - T_SET));
    armWeight = 1.0 - u;
    squat = lerp(dropSquatMax, 0, u);
    lean = lerp(dropLeanMax, 0, u);
    lookDown = lerp(0.88, 0, u);
    _ikBagLocal.copy(_ikToLocal);
    _ikBagLocal.y = Math.max(0.28, _ikToLocal.y + toGripOffY);
    _ikBagLocal.z = clamp(_ikToLocal.z, -0.72, -0.24);
  }

  // ── A. FULL-BODY BIOMECHANICS: HIPS SQUAT + KNEE FLEX + MULTI-BONE SPINE HINGE + HEAD TRACKING ──
  const { hips, spine, spine1, spine2, neck, head, lUpLeg, lLeg, lFoot, rUpLeg, rLeg, rFoot, lArm, lFore, lHand, rArm, rFore, rHand } = bones;

  if (hips && squat > 0.005) {
    // Scale-invariant vertical hip drop (works in both meter and centimeter glTF rigs!)
    const baseHipY = Math.abs(rest.hipsPos.y) > 0.05 ? rest.hipsPos.y : 1.0;
    hips.position.y -= baseHipY * (squat * 0.22);
    hips.updateMatrixWorld(true);
  }

  if (squat > 0.01) {
    const legW = clamp(squat * 0.95, 0, 0.92);
    if (lUpLeg && lLeg) {
      aimBoneInAvatarSpace(
        _lugRefQ,
        lUpLeg,
        lLeg,
        _lugDir.set(-0.08, -0.94 + squat * 0.34, -0.08 - squat * 0.56),
        legW,
      );
    }
    if (lLeg && lFoot) {
      aimBoneInAvatarSpace(
        _lugRefQ,
        lLeg,
        lFoot,
        _lugDir.set(-0.03, -0.98, 0.12 + squat * 0.32),
        legW,
      );
    }
    if (rUpLeg && rLeg) {
      aimBoneInAvatarSpace(
        _lugRefQ,
        rUpLeg,
        rLeg,
        _lugDir.set(0.08, -0.94 + squat * 0.34, -0.08 - squat * 0.56),
        legW,
      );
    }
    if (rLeg && rFoot) {
      aimBoneInAvatarSpace(
        _lugRefQ,
        rLeg,
        rFoot,
        _lugDir.set(0.03, -0.98, 0.12 + squat * 0.32),
        legW,
      );
    }
  }

  // Distribute torso forward bend organically across Spine -> Spine1 -> Spine2 -> Neck -> Head!
  if (lean > 0.01) {
    if (spine && spine1) {
      aimBoneInAvatarSpace(_lugRefQ, spine, spine1, _lugDir.set(0, 0.94 - lean * 0.18, -lean * 0.42), lean * 0.72);
    }
    if (spine1 && spine2) {
      aimBoneInAvatarSpace(_lugRefQ, spine1, spine2, _lugDir.set(0, 0.90 - lean * 0.24, -lean * 0.56), lean * 0.78);
    }
    if (spine2 && neck) {
      aimBoneInAvatarSpace(_lugRefQ, spine2, neck, _lugDir.set(0, 0.86 - lean * 0.28, -lean * 0.66), lean * 0.82);
    }
  }
  if (neck && head && lookDown > 0.01) {
    aimBoneInAvatarSpace(_lugRefQ, neck, head, _lugDir.set(0, 0.82 - lookDown * 0.34, -0.35 - lookDown * 0.45), lookDown * 0.82);
  }

  // ── B. 2-BONE ANALYTICAL ARM IK FOR BOTH HANDS ONTO SUITCASE LEFT & RIGHT HANDHOLDS ──
  _ikLeftTgt.set(_ikBagLocal.x - gripHalfW, _ikBagLocal.y, _ikBagLocal.z);
  _ikRightTgt.set(_ikBagLocal.x + gripHalfW, _ikBagLocal.y, _ikBagLocal.z);

  if (lArm && lFore && lHand) {
    solveTwoBoneArmIK(
      personRoot,
      _lugRefQ,
      _ikParentInv,
      lArm,
      lFore,
      lHand,
      _ikLeftTgt,
      _lugDir.set(-0.68, -0.52, 0.42),
      armWeight,
    );
  }
  if (rArm && rFore && rHand) {
    solveTwoBoneArmIK(
      personRoot,
      _lugRefQ,
      _ikParentInv,
      rArm,
      rFore,
      rHand,
      _ikRightTgt,
      _lugDir.set(0.68, -0.52, 0.42),
      armWeight,
    );
  }

  // ── C. DRIVE THE PHYSICAL SUITCASE DIRECTLY FROM THE TWO PALMS WHILE GRIPPED (ZERO FLOATING!) ──
  if (!bagRoot) return;

  if (opts.hideBeforeGrip && p < T_GRIP * 0.65) {
    bagRoot.visible = false;
    return;
  }
  if (opts.hideAfterRelease && p > T_SET + 0.06) {
    bagRoot.visible = false;
    return;
  }
  bagRoot.visible = true;

  if (!bagGripped) {
    // Suitcase sits 100% motionless & grounded on its origin or destination surface before grip / after release!
    const restPos = p < T_GRIP ? opts.fromPos : opts.toPos;
    const restPitch = p < T_GRIP ? opts.fromPitch : opts.toPitch;
    const restYaw = p < T_GRIP ? opts.fromYaw : opts.toYaw;
    bagRoot.position.copy(restPos);
    bagRoot.rotation.set(restPitch, restYaw, 0, 'YXZ');
    return;
  }

  // Smoothly rotate suitcase pitch & yaw from origin orientation -> body-aligned carry -> destination orientation!
  const carryU = smoothstep01((p - T_GRIP) / (T_SET - T_GRIP));
  const pitch = lerp(opts.fromPitch, opts.toPitch, carryU);
  const activeGripOffY = lerp(0.34, 0.12, Math.sin(Math.min(Math.PI * 0.5, Math.abs(pitch))));

  // Compute exact 3D midpoint of LeftHand + RightHand palms in shared parent space!
  personRoot.updateMatrixWorld(true);
  if (lHand && rHand) {
    lHand.getWorldPosition(_ikHandL).applyMatrix4(_ikParentInv);
    rHand.getWorldPosition(_ikHandR).applyMatrix4(_ikParentInv);
    _ikMidLocal.addVectors(_ikHandL, _ikHandR).multiplyScalar(0.5);
    // Subtract suitcase wheel-origin -> hand-grip height so the two palms stay locked squarely on the bag's sides!
    _ikMidLocal.y -= activeGripOffY;
  } else {
    _ikMidLocal.copy(_ikBagLocal);
    _ikMidLocal.y -= activeGripOffY;
  }

  // Convert hand-driven midpoint back into shared parent space
  _ikBagWorld.copy(_ikMidLocal).applyMatrix4(_ikParentMat);
  if (sharedParent) {
    _ikParentInv.copy(sharedParent.matrixWorld).invert();
    _ikBagWorld.applyMatrix4(_ikParentInv);
  }

  // Smoothly blend at the exact surface contact frames (t = T_GRIP and t = T_SET) so there is zero pop!
  const surfaceAnchor = p < 0.5 ? opts.fromPos : opts.toPos;
  bagRoot.position.lerpVectors(surfaceAnchor, _ikBagWorld, gripBlend);

  // Short-angle yaw interpolation
  let dYaw = opts.toYaw - opts.fromYaw;
  while (dYaw > Math.PI) dYaw -= Math.PI * 2;
  while (dYaw < -Math.PI) dYaw += Math.PI * 2;
  const yaw = opts.fromYaw + dYaw * carryU;
  bagRoot.rotation.set(pitch, yaw, 0, 'YXZ');
}

/**
 * Backwards-compatible two-handed reach/lift pose helper (for callers without an explicit transfer target).
 */
export function applyLuggageLiftPose(avatarRoot: THREE.Object3D, weight = 0.9): void {
  if (weight <= 0.01) return;
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);

  const { spine1, spine2, neck, lArm, lFore, lHand, rArm, rFore, rHand } = bones;
  if (spine1 && spine2) {
    aimBoneInAvatarSpace(_lugRefQ, spine1, spine2, _lugDir.set(0, 0.92, -0.38), weight * 0.55);
  }
  if (spine2 && neck) {
    aimBoneInAvatarSpace(_lugRefQ, spine2, neck, _lugDir.set(0, 0.88, -0.46), weight * 0.65);
  }
  if (lArm && lFore && lHand) {
    aimBoneInAvatarSpace(_lugRefQ, lArm, lFore, _lugDir.set(-0.22, -0.58, -0.78), weight);
    aimBoneInAvatarSpace(_lugRefQ, lFore, lHand, _lugDir.set(0.18, -0.18, -0.96), weight);
  }
  if (rArm && rFore && rHand) {
    aimBoneInAvatarSpace(_lugRefQ, rArm, rFore, _lugDir.set(0.22, -0.58, -0.78), weight);
    aimBoneInAvatarSpace(_lugRefQ, rFore, rHand, _lugDir.set(-0.18, -0.18, -0.96), weight);
  }
}

export type PersonPersonalityKind =
  | 'impatient'
  | 'calm'
  | 'phone_scroll'
  | 'tired'
  | 'curious_tourist'
  | 'brisk_business';

export interface PersonPersonalityProfile {
  kind: PersonPersonalityKind;
  /** Which of the 4 optical mocap walk clips this individual uses (`Walk`, `Walk2`, `WalkF`, `WalkF2`). */
  walkClip: 'Walk' | 'Walk2' | 'WalkF' | 'WalkF2';
  /** Individual natural walking cadence multiplier (0.78 = leisurely stroller .. 1.28 = brisk commuter). */
  speedMul: number;
  /** Subtle organic stature variation (0.94 .. 1.05). */
  heightScale: number;
  /** Unique deterministic phase offset so nobody's fidgets or head turns ever synchronize! */
  phase: number;
  /** Individual head-scan tempo. */
  lookFreq: number;
  /** Individual posture lean bias (-0.08 upright .. +0.16 slouched/hurried). */
  leanBias: number;
  /** Subtle shoulder roll / stride swagger factor. */
  swayMul: number;
}

const PERSONALITY_KINDS: readonly PersonPersonalityKind[] = [
  'impatient',
  'calm',
  'phone_scroll',
  'tired',
  'curious_tourist',
  'brisk_business',
];

const MOCAP_WALK_CLIPS: readonly ('Walk' | 'Walk2' | 'WalkF' | 'WalkF2')[] = [
  'Walk',
  'Walk2',
  'WalkF',
  'WalkF2',
];

function pHash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates a deterministic, individual gait & temperament profile so every passenger in the airport
 * moves with distinct speed, walk clip, posture, head-scanning habits, and waiting mannerisms!
 */
export function createPersonPersonality(seed: number): PersonPersonalityProfile {
  const h0 = pHash01(seed + 1);
  const h1 = pHash01(seed + 7);
  const h2 = pHash01(seed + 13);
  const h3 = pHash01(seed + 29);
  const h4 = pHash01(seed + 43);

  const kind = PERSONALITY_KINDS[Math.floor(h0 * PERSONALITY_KINDS.length) % PERSONALITY_KINDS.length];
  const walkClip = MOCAP_WALK_CLIPS[Math.floor(h1 * MOCAP_WALK_CLIPS.length) % MOCAP_WALK_CLIPS.length];

  let baseSpeed = 1.0;
  let leanBias = 0.0;
  let swayMul = 1.0;
  switch (kind) {
    case 'impatient':
      baseSpeed = 1.20 + h2 * 0.12;
      leanBias = 0.12;
      swayMul = 1.25;
      break;
    case 'calm':
      baseSpeed = 0.86 + h2 * 0.10;
      leanBias = -0.04;
      swayMul = 0.72;
      break;
    case 'phone_scroll':
      baseSpeed = 0.80 + h2 * 0.10;
      leanBias = 0.08;
      swayMul = 0.85;
      break;
    case 'tired':
      baseSpeed = 0.78 + h2 * 0.10;
      leanBias = 0.16;
      swayMul = 1.15;
      break;
    case 'curious_tourist':
      baseSpeed = 0.90 + h2 * 0.12;
      leanBias = -0.03;
      swayMul = 1.05;
      break;
    case 'brisk_business':
      baseSpeed = 1.14 + h2 * 0.14;
      leanBias = -0.02;
      swayMul = 0.90;
      break;
  }

  return {
    kind,
    walkClip,
    speedMul: baseSpeed,
    heightScale: 0.94 + h3 * 0.11,
    phase: h4 * Math.PI * 2 * 5,
    lookFreq: 0.55 + h2 * 0.75,
    leanBias,
    swayMul,
  };
}

const _deltaEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _deltaQuat = new THREE.Quaternion();
const _posePoleL = new THREE.Vector3();
const _posePoleR = new THREE.Vector3();

/**
 * Applies a clean anatomical local-axis delta rotation (`pitchX` nod down/up, `yawY` turn left/right,
 * `rollZ` subtle tilt) on top of the active optical mocap bone quaternion — NEVER breaking neck/spine
 * axes into sideways ear-to-shoulder zombie tilts!
 */
function applyLocalBoneDelta(bone: THREE.Object3D | undefined, pitchX: number, yawY: number, rollZ = 0): void {
  if (!bone) return;
  _deltaEuler.set(pitchX, yawY, rollZ, 'YXZ');
  _deltaQuat.setFromEuler(_deltaEuler);
  bone.quaternion.multiply(_deltaQuat);
}

/**
 * Applies natural, anatomically true upper-body posture, head-turning (true Y-axis yaw!),
 * phone glances, watch-checking (2-bone arm IK), and temperament overlays cleanly on top of
 * the optical mocap walk/idle clips without ever breaking neck or spine alignment!
 */
export function applyPersonMannerismPose(
  avatarRoot: THREE.Object3D,
  profile: PersonPersonalityProfile,
  isWalking: boolean,
  elapsed: number,
  rightHandBusy = false,
): void {
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);
  _ikParentInv.copy(personRoot.matrixWorld).invert();

  const t = elapsed + profile.phase;
  const scY = avatarRoot.scale.y || 1.0;
  const { spine1, spine2, neck, head, lArm, lFore, lHand, rArm, rFore, rHand } = bones;

  if (profile.kind === 'impatient') {
    const scanYaw = Math.sin(t * 1.15) * (isWalking ? 0.14 : 0.34);
    const watchWindow = Math.sin(t * 0.58);
    const watchW = !isWalking && watchWindow > 0.48 ? clamp((watchWindow - 0.48) / 0.24, 0, 1) * 0.90 : 0;

    applyLocalBoneDelta(spine2, isWalking ? 0.06 : 0.04, scanYaw * 0.22, 0);
    applyLocalBoneDelta(neck, watchW > 0.2 ? 0.18 * watchW : 0.02, scanYaw * 0.45, 0);
    applyLocalBoneDelta(head, watchW > 0.2 ? 0.22 * watchW : 0.0, scanYaw * 0.55, 0);

    if (watchW > 0.05 && lArm && lFore && lHand) {
      // Natural bent-elbow wristwatch glance via 2-bone IK!
      _ikLeftTgt.set(-0.06 * scY, 1.18 * scY, -0.28 * scY);
      _posePoleL.set(-0.52, -0.78, 0.32);
      solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, lArm, lFore, lHand, _ikLeftTgt, _posePoleL, watchW);
    }
  } else if (profile.kind === 'phone_scroll') {
    const glanceUp = Math.sin(t * 0.46) > 0.74;
    const phoneW = isWalking ? 0.65 : 0.92;
    applyLocalBoneDelta(spine2, 0.05, 0, 0);
    applyLocalBoneDelta(neck, glanceUp ? 0.02 : 0.16, Math.sin(t * 0.55) * 0.06, 0);
    applyLocalBoneDelta(head, glanceUp ? 0.0 : 0.22, Math.sin(t * 0.55) * 0.08, 0);

    if (lArm && lFore && lHand) {
      _ikLeftTgt.set(-0.07 * scY, 1.14 * scY, -0.29 * scY);
      _posePoleL.set(-0.48, -0.82, 0.30);
      solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, lArm, lFore, lHand, _ikLeftTgt, _posePoleL, phoneW);
    }
  } else if (profile.kind === 'tired') {
    const breath = Math.sin(t * 0.85) * 0.015;
    applyLocalBoneDelta(spine1, 0.05 + breath, 0, 0);
    applyLocalBoneDelta(spine2, 0.06 + breath, 0, 0);
    applyLocalBoneDelta(neck, 0.08, Math.sin(t * 0.35) * 0.12, 0);
    applyLocalBoneDelta(head, 0.09, Math.sin(t * 0.35) * 0.14, 0);
  } else if (profile.kind === 'curious_tourist') {
    // True Y-axis head turning left & right + gentle upward gaze at terminal signs & planes!
    const panYaw = Math.sin(t * profile.lookFreq) * (isWalking ? 0.24 : 0.46);
    const gazeUp = -(0.08 + 0.09 * Math.sin(t * 0.42 + 1.1));
    applyLocalBoneDelta(spine2, -0.02, panYaw * 0.22, 0);
    applyLocalBoneDelta(neck, gazeUp * 0.45, panYaw * 0.45, 0);
    applyLocalBoneDelta(head, gazeUp * 0.55, panYaw * 0.55, 0);
  } else if (profile.kind === 'calm') {
    const calmYaw = Math.sin(t * 0.38) * 0.18;
    applyLocalBoneDelta(spine2, -0.02, calmYaw * 0.15, 0);
    applyLocalBoneDelta(neck, 0, calmYaw * 0.45, 0);
    applyLocalBoneDelta(head, 0, calmYaw * 0.55, 0);
    if (!isWalking && !rightHandBusy && lArm && lFore && lHand && rArm && rFore && rHand) {
      // Relaxed clasped hands resting naturally in front of lower waist via IK
      _ikLeftTgt.set(-0.07 * scY, 0.88 * scY, -0.18 * scY);
      _posePoleL.set(-0.65, -0.72, 0.25);
      _ikRightTgt.set(0.07 * scY, 0.88 * scY, -0.18 * scY);
      _posePoleR.set(0.65, -0.72, 0.25);
      solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, lArm, lFore, lHand, _ikLeftTgt, _posePoleL, 0.65);
      solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, rArm, rFore, rHand, _ikRightTgt, _posePoleR, 0.65);
    }
  } else {
    // brisk_business: crisp erect posture & sharp natural horizontal glances
    const sharpYaw = Math.tanh(Math.sin(t * 0.68) * 2.2) * (isWalking ? 0.16 : 0.30);
    applyLocalBoneDelta(spine2, isWalking ? 0.03 : -0.02, sharpYaw * 0.18, 0);
    applyLocalBoneDelta(neck, 0, sharpYaw * 0.45, 0);
    applyLocalBoneDelta(head, 0, sharpYaw * 0.55, 0);
  }
}

/**
 * Iconic Millimeter-Wave AIT Full-Body Airport Scanner stance:
 * feet planted wide on the yellow footprint pads, torso tall, BOTH arms raised overhead in an inverted-V!
 */
export function applyBodyScannerPose(avatarRoot: THREE.Object3D, weight = 1.0): void {
  if (weight <= 0.01) return;
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);

  const { spine2, neck, head, lUpLeg, lLeg, rUpLeg, rLeg, lArm, lFore, lHand, rArm, rFore, rHand } = bones;
  if (spine2 && neck) {
    aimBoneInAvatarSpace(_lugRefQ, spine2, neck, _lugDir.set(0, 0.995, 0.03), weight * 0.8);
  }
  if (neck && head) {
    aimBoneInAvatarSpace(_lugRefQ, neck, head, _lugDir.set(0, 0.99, -0.04), weight * 0.8);
  }
  // Wide planted shoulder-width stance matching the yellow footprints
  if (lUpLeg && lLeg) {
    aimBoneInAvatarSpace(_lugRefQ, lUpLeg, lLeg, _lugDir.set(-0.22, -0.97, 0.02), weight * 0.85);
  }
  if (rUpLeg && rLeg) {
    aimBoneInAvatarSpace(_lugRefQ, rUpLeg, rLeg, _lugDir.set(0.22, -0.97, 0.02), weight * 0.85);
  }
  // Both hands raised high overhead forming the unmistakable AIT diamond/inverted-V silhouette!
  if (lArm && lFore && lHand) {
    aimBoneInAvatarSpace(_lugRefQ, lArm, lFore, _lugDir.set(-0.68, 0.72, -0.08), weight);
    aimBoneInAvatarSpace(_lugRefQ, lFore, lHand, _lugDir.set(0.46, 0.88, -0.10), weight);
  }
  if (rArm && rFore && rHand) {
    aimBoneInAvatarSpace(_lugRefQ, rArm, rFore, _lugDir.set(0.68, 0.72, -0.08), weight);
    aimBoneInAvatarSpace(_lugRefQ, rFore, rHand, _lugDir.set(-0.46, 0.88, -0.10), weight);
  }
}

/**
 * Security checkpoint officer & traveler gestures:
 *  - 'present_id': Traveler holds left hand out over TDC podium showing ID/boarding pass
 *  - 'officer_wave': Officer waves traveler forward through the screening lane
 *  - 'wand_sweep': Officer sweeps handheld metal-detector wand up & down beside a secondary-screened traveler
 */
export function applySecurityGesturePose(
  avatarRoot: THREE.Object3D,
  mode: 'present_id' | 'officer_wave' | 'wand_sweep',
  elapsed: number,
  weight = 0.92,
): void {
  if (weight <= 0.01) return;
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);

  const { lArm, lFore, lHand, rArm, rFore, rHand, neck, head } = bones;
  if (mode === 'present_id') {
    if (lArm && lFore && lHand) {
      aimBoneInAvatarSpace(_lugRefQ, lArm, lFore, _lugDir.set(-0.16, -0.52, -0.84), weight);
      aimBoneInAvatarSpace(_lugRefQ, lFore, lHand, _lugDir.set(0.22, 0.14, -0.96), weight);
    }
    if (neck && head) {
      aimBoneInAvatarSpace(_lugRefQ, neck, head, _lugDir.set(0, 0.92, -0.36), weight * 0.65);
    }
  } else if (mode === 'officer_wave') {
    const wave = Math.sin(elapsed * 4.2);
    if (rArm && rFore && rHand) {
      aimBoneInAvatarSpace(_lugRefQ, rArm, rFore, _lugDir.set(0.32, -0.12 + wave * 0.18, -0.90), weight);
      aimBoneInAvatarSpace(_lugRefQ, rFore, rHand, _lugDir.set(-0.18 + wave * 0.25, 0.56, -0.78), weight);
    }
  } else {
    // Handheld security wand sweeping smoothly up and down along the passenger's torso & legs
    const sweep = Math.sin(elapsed * 3.8);
    if (rArm && rFore && rHand) {
      aimBoneInAvatarSpace(_lugRefQ, rArm, rFore, _lugDir.set(0.18, -0.25 + sweep * 0.35, -0.88), weight);
      aimBoneInAvatarSpace(_lugRefQ, rFore, rHand, _lugDir.set(-0.12 + Math.cos(elapsed * 3.8) * 0.18, sweep * 0.45, -0.86), weight);
    }
    if (neck && head) {
      aimBoneInAvatarSpace(_lugRefQ, neck, head, _lugDir.set(0, 0.88 + sweep * 0.12, -0.45), weight * 0.6);
    }
  }
}

/**
 * Two-handed baby stroller pushing pose driven by exact 2-bone analytical arm IK —
 * locks BOTH palms directly onto the foam stroller handlebar (`y = 0.96m, z = -0.33m, x = ±0.19m`)
 * with relaxed bent elbows and natural glances down at the baby!
 */
export function applyStrollerPushPose(
  avatarRoot: THREE.Object3D,
  isWalking: boolean,
  elapsed: number,
): void {
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);
  _ikParentInv.copy(personRoot.matrixWorld).invert();

  const { lArm, lFore, lHand, rArm, rFore, rHand, neck, head, spine2 } = bones;
  const bob = isWalking ? Math.sin(elapsed * 5.8) * 0.015 : 0;
  const checkBaby = Math.sin(elapsed * 0.72) > 0.58;
  applyLocalBoneDelta(spine2, isWalking ? 0.06 : 0.03, 0, 0);
  applyLocalBoneDelta(neck, checkBaby ? 0.14 : 0.03, Math.sin(elapsed * 0.45) * 0.10, 0);
  applyLocalBoneDelta(head, checkBaby ? 0.18 : 0.03, Math.sin(elapsed * 0.45) * 0.12, 0);

  // Exact 2-bone IK onto the stroller's real foam push handlebar (y=0.96, z=-0.33, x=±0.19)!
  if (lArm && lFore && lHand) {
    _ikLeftTgt.set(-0.19, 0.96 + bob, -0.33);
    _posePoleL.set(-0.46, -0.78, 0.42);
    solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, lArm, lFore, lHand, _ikLeftTgt, _posePoleL, 0.98);
  }
  if (rArm && rFore && rHand) {
    _ikRightTgt.set(0.19, 0.96 - bob, -0.33);
    _posePoleR.set(0.46, -0.78, 0.42);
    solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, rArm, rFore, rHand, _ikRightTgt, _posePoleR, 0.98);
  }
}

/**
 * Authoritative Airport Police / Security "HALT / STOP!" posture:
 * Right arm thrust straight forward with raised stop palm while left arm rests sternly at waist.
 */
export function applyPoliceStopPose(avatarRoot: THREE.Object3D, weight = 1.0): void {
  if (weight <= 0.01) return;
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);
  _ikParentInv.copy(personRoot.matrixWorld).invert();

  const { lArm, lFore, lHand, rArm, rFore, rHand, spine2 } = bones;
  applyLocalBoneDelta(spine2, -0.03 * weight, 0, 0);
  if (rArm && rFore && rHand) {
    _ikRightTgt.set(0.22, 1.38, -0.56);
    _posePoleR.set(0.55, -0.65, 0.35);
    solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, rArm, rFore, rHand, _ikRightTgt, _posePoleR, weight);
  }
  if (lArm && lFore && lHand) {
    _ikLeftTgt.set(-0.22, 0.94, -0.06);
    _posePoleL.set(-0.85, -0.42, 0.25);
    solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, lArm, lFore, lHand, _ikLeftTgt, _posePoleL, weight * 0.85);
  }
}

/**
 * Oblivious smartphone-scroller in a queue using exact 2-bone arm IK + clean X-axis head pitch:
 *  - Glued to screen (`startledLookUp ~ 0`): elbows tucked comfortably at sides, phone held naturally
 *    in front of sternum while head looks cleanly down at the glowing screen.
 *  - Startled catch-up (`startledLookUp -> 1`): head snaps upright, phone drops slightly as they hurry!
 */
export function applyPhoneDistractedPose(
  avatarRoot: THREE.Object3D,
  elapsed: number,
  startledLookUp: number,
  isWalking: boolean,
  rightHandBusy: boolean,
): void {
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);
  _ikParentInv.copy(personRoot.matrixWorld).invert();

  const scY = avatarRoot.scale.y || 1.0;
  const { spine2, neck, head, lArm, lFore, lHand, rArm, rFore, rHand } = bones;
  const lookUp = clamp(startledLookUp, 0, 1);
  const tap = Math.sin(elapsed * 4.8) * 0.014;

  applyLocalBoneDelta(spine2, (1 - lookUp) * 0.06, 0, 0);
  applyLocalBoneDelta(neck, (1 - lookUp) * 0.16, Math.sin(elapsed * 0.6) * 0.04, 0);
  applyLocalBoneDelta(head, (1 - lookUp) * 0.24, Math.sin(elapsed * 0.6) * 0.05, 0);

  if (lArm && lFore && lHand) {
    const w = 0.95 * (1 - lookUp * 0.55);
    _ikLeftTgt.set(-0.06 * scY, (1.16 - lookUp * 0.14) * scY, -0.29 * scY);
    _posePoleL.set(-0.48, -0.82, 0.34);
    solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, lArm, lFore, lHand, _ikLeftTgt, _posePoleL, w);
  }
  if (!rightHandBusy && !isWalking && lookUp < 0.25 && rArm && rFore && rHand) {
    _ikRightTgt.set((0.02 + tap) * scY, (1.14 + tap * 0.5) * scY, -0.27 * scY);
    _posePoleR.set(0.48, -0.82, 0.34);
    solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, rArm, rFore, rHand, _ikRightTgt, _posePoleR, 0.80);
  }
}

/**
 * Impatient traveler stuck right behind an oblivious phone-scroller who left a big gap:
 * turns head left/right peeking past them (clean Y-axis yaw!) and glances sharply at wristwatch!
 */
export function applyAnnoyedBehindPose(
  avatarRoot: THREE.Object3D,
  elapsed: number,
  rightHandBusy: boolean,
): void {
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);
  _ikParentInv.copy(personRoot.matrixWorld).invert();

  const scY = avatarRoot.scale.y || 1.0;
  const { spine2, neck, head, lArm, lFore, lHand, rArm, rFore, rHand } = bones;
  const peekYaw = Math.sin(elapsed * 1.1) * 0.38;

  applyLocalBoneDelta(spine2, 0.05, peekYaw * 0.28, 0);
  applyLocalBoneDelta(neck, 0.04, peekYaw * 0.45, 0);
  applyLocalBoneDelta(head, 0.05, peekYaw * 0.55, 0);

  if (lArm && lFore && lHand) {
    _ikLeftTgt.set(-0.06 * scY, 1.18 * scY, -0.28 * scY);
    _posePoleL.set(-0.50, -0.80, 0.34);
    solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, lArm, lFore, lHand, _ikLeftTgt, _posePoleL, 0.88);
  }
  if (!rightHandBusy && rArm && rFore && rHand) {
    _ikRightTgt.set(0.22 * scY, 0.94 * scY, -0.05 * scY);
    _posePoleR.set(0.85, -0.40, 0.25);
    solveTwoBoneArmIK(personRoot, _lugRefQ, _ikParentInv, rArm, rFore, rHand, _ikRightTgt, _posePoleR, 0.80);
  }
}
