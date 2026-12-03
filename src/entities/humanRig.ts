import * as THREE from 'three';
import { clamp } from '../core/math';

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
