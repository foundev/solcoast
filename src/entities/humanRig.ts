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

      if (oneShotMode === null) {
        let desired: HumanLocomotionMode;
        if (ragdollFrozen && jumpAction) {
          desired = 'jump';
        } else if (!grounded && jumpAction) {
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

      if (ragdollFrozen && jumpAction) {
        // Hold limbs slightly splayed while tumbled/downed instead of walking horizontally on the pavement!
        jumpAction.timeScale = 0.12;
      } else if (walkAction && activeMode === 'walk') {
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
