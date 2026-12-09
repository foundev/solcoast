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
  const idleClip = findByPattern(/^idle$/i) ?? findByPattern(/^(?!.*combat).*idle/i);
  const combatIdleClip = findByPattern(/^combatidle$/i) ?? findByPattern(/combat.*idle/i);
  const walkClip =
    (preferredWalkClip ? clips.find((c) => c.name === preferredWalkClip) : null) ??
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
    to.reset();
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
                : 0.18;
          transitionTo(desired, fade, false, desired === 'walk' || desired === 'run');
        }
      }

      if (walkAction && activeMode === 'walk') {
        walkAction.timeScale = clamp(speed / 2.9, 0.72, 1.55);
      } else if (runAction && activeMode === 'run') {
        runAction.timeScale = clamp(speed / 7.4, 0.85, 1.45);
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

/**
 * Two-handed reach/lift pose for loading a suitcase into a car trunk or lifting a bag off a baggage carousel!
 */
export function applyLuggageLiftPose(avatarRoot: THREE.Object3D, weight = 0.9): void {
  if (weight <= 0.01) return;
  const personRoot = avatarRoot.parent ?? avatarRoot;
  const bones = getAvatarBoneCache(avatarRoot);
  personRoot.updateMatrixWorld(true);
  personRoot.getWorldQuaternion(_lugRefQ);

  const { spine2, lArm, lFore, lHand, rArm, rFore, rHand } = bones;
  if (spine2 && bones.neck) {
    aimBoneInAvatarSpace(_lugRefQ, spine2, bones.neck, _lugDir.set(0, 0.90, -0.42), weight * 0.55);
  }
  if (lArm && lFore && lHand) {
    aimBoneInAvatarSpace(_lugRefQ, lArm, lFore, _lugDir.set(-0.14, -0.45, -0.88), weight);
    aimBoneInAvatarSpace(_lugRefQ, lFore, lHand, _lugDir.set(0.12, -0.22, -0.96), weight);
  }
  if (rArm && rFore && rHand) {
    aimBoneInAvatarSpace(_lugRefQ, rArm, rFore, _lugDir.set(0.14, -0.45, -0.88), weight);
    aimBoneInAvatarSpace(_lugRefQ, rFore, rHand, _lugDir.set(-0.12, -0.22, -0.96), weight);
  }
}
