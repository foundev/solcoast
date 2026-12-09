/**
 * Real-World Human Pedestrian Queue Physics Engine
 *
 * Models authentic airport serpentine security & passport-control line dynamics:
 *  - True continuous forward traversal along multi-segment zig-zag stanchion polylines (NEVER oscillating backward!)
 *  - Discrete human step-forward bursts ("stand still, wait for a real gap, react, take 2–5 steps, stop cleanly")
 *  - Realistic phone-distracted travelers glued to their screens who fail to notice the line moving for 3–5.5s,
 *    opening up realistic 2–3.8m gaps before glancing up startled and hurrying to catch up!
 *  - Causal annoyance propagation: people stuck behind a phone-distracted traveler lean out & glance past them!
 *  - Moms pushing strollers (extra clearance) & kids tethered beside their parent with organic lateral wander!
 *  - Genuine stop-and-go ripple waves propagating backward through the serpentine rope maze from the TDC/Passport counter!
 */

export interface QueueWaypoint {
  x: number;
  z: number;
}

export interface QueuePath {
  points: readonly QueueWaypoint[];
  cumDist: readonly number[];
  totalLength: number;
}

export interface QueueSample {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  /** Three.js Y-rotation facing along `-Z` forward convention (`Math.atan2(-dirX, -dirZ)`). */
  yaw: number;
}

export type QueueBehaviorKind =
  | 'impatient'
  | 'attentive'
  | 'calm'
  | 'phone_glued'
  | 'family_stroller'
  | 'kid';

export type QueueMotionState =
  | 'waiting'
  | 'noticing'
  | 'stepping'
  | 'phone_distracted'
  | 'catching_up'
  | 'at_counter';

export interface QueueAgentConfig {
  id: number;
  behavior: QueueBehaviorKind;
  /** Optional parent agent ID for kids staying right beside their parent in line. */
  parentId?: number;
  /** Lateral offset inside the rope aisle (-0.32..+0.32m) for natural imperfect human alignment! */
  lateralOffset?: number;
  /** Individual walking speed when taking steps (m/s). */
  walkSpeed?: number;
  /** Counter service time at the TDC / Passport Officer podium (seconds). */
  serviceTimeSec?: number;
  /** Deterministic seed for variation. */
  seed?: number;
}

export interface QueueAgentState {
  id: number;
  behavior: QueueBehaviorKind;
  parentId?: number;
  s: number;
  speed: number;
  state: QueueMotionState;
  personalSpace: number;
  stepTriggerGap: number;
  reactionDelaySec: number;
  reactionTimer: number;
  walkSpeed: number;
  serviceTimeSec: number;
  serviceRemainingSec: number;
  lateralOffset: number;
  /** True when the traveler right in front is distracted on their phone leaving an awkward gap! */
  annoyedAtAhead: boolean;
  /** 0..1 spike when a phone-distracted traveler finally glances up and realizes the line moved! */
  phoneAlertLookUp: number;
  /** True while holding phone up reading screen (lowered briefly during startled catch-up). */
  holdingPhone: boolean;
  /** Live world/local coordinates & facing along the serpentine polyline. */
  x: number;
  z: number;
  yaw: number;
  /** Monotonic counter incremented every time this agent finishes at the front counter & cycles to the back. */
  cyclesCompleted: number;
}

/**
 * Builds a smooth-cornered arc-length parameterized polyline from corner waypoints.
 * Automatically fillets sharp 90° U-turn corners by `cornerRadius` meters so people
 * walk naturally around chrome stanchion posts instead of snapping sideways!
 */
export function buildQueuePath(rawWaypoints: readonly QueueWaypoint[], cornerRadius = 0.55): QueuePath {
  const pts: QueueWaypoint[] = [];
  if (rawWaypoints.length <= 2 || cornerRadius <= 0.02) {
    for (const p of rawWaypoints) pts.push({ x: p.x, z: p.z });
  } else {
    pts.push({ ...rawWaypoints[0] });
    for (let i = 1; i < rawWaypoints.length - 1; i++) {
      const prev = rawWaypoints[i - 1];
      const curr = rawWaypoints[i];
      const next = rawWaypoints[i + 1];
      const v1x = prev.x - curr.x;
      const v1z = prev.z - curr.z;
      const len1 = Math.hypot(v1x, v1z);
      const v2x = next.x - curr.x;
      const v2z = next.z - curr.z;
      const len2 = Math.hypot(v2x, v2z);
      if (len1 < 0.05 || len2 < 0.05) {
        pts.push({ ...curr });
        continue;
      }
      const r = Math.min(cornerRadius, len1 * 0.42, len2 * 0.42);
      const pA = { x: curr.x + (v1x / len1) * r, z: curr.z + (v1z / len1) * r };
      const pB = { x: curr.x + (v2x / len2) * r, z: curr.z + (v2z / len2) * r };
      // 3-point quadratic Bezier fillet around the stanchion corner
      pts.push(pA);
      pts.push({
        x: 0.25 * pA.x + 0.5 * curr.x + 0.25 * pB.x,
        z: 0.25 * pA.z + 0.5 * curr.z + 0.25 * pB.z,
      });
      pts.push(pB);
    }
    pts.push({ ...rawWaypoints[rawWaypoints.length - 1] });
  }

  const cumDist: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    cumDist.push(total);
  }
  return { points: pts, cumDist, totalLength: Math.max(0.01, total) };
}

export function sampleQueuePath(path: QueuePath, rawS: number, lateralOffset = 0): QueueSample {
  const s = Math.max(0, Math.min(path.totalLength, rawS));
  const { points, cumDist } = path;
  let seg = points.length - 2;
  for (let i = 0; i < cumDist.length - 1; i++) {
    if (s <= cumDist[i + 1] + 1e-6) {
      seg = i;
      break;
    }
  }
  const s0 = cumDist[seg];
  const s1 = cumDist[seg + 1];
  const segLen = Math.max(1e-5, s1 - s0);
  const t = Math.max(0, Math.min(1, (s - s0) / segLen));
  const p0 = points[seg];
  const p1 = points[seg + 1];
  const dirX = (p1.x - p0.x) / segLen;
  const dirZ = (p1.z - p0.z) / segLen;
  // Perpendicular right vector in XZ plane
  const rightX = -dirZ;
  const rightZ = dirX;
  return {
    x: p0.x + (p1.x - p0.x) * t + rightX * lateralOffset,
    z: p0.z + (p1.z - p0.z) * t + rightZ * lateralOffset,
    dirX,
    dirZ,
    yaw: Math.atan2(-dirX, -dirZ),
  };
}

function hash01(seed: number): number {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

export class PedestrianQueueSim {
  readonly path: QueuePath;
  readonly agents: QueueAgentState[];

  constructor(path: QueuePath, configs: readonly QueueAgentConfig[]) {
    this.path = path;
    this.agents = [];

    // Separate primary queued travelers (who occupy ordered queue slots) from tethered kids!
    const primaryIndices: number[] = [];
    for (let i = 0; i < configs.length; i++) {
      if (configs[i].parentId === undefined) primaryIndices.push(i);
    }

    // Spread primary travelers organically from the front counter all the way back through the serpentine maze!
    // Intentionally seed phone-glued travelers with a slight realistic initial gap ahead of them so even at t=0
    // the queue immediately exhibits realistic human clumping & phone-distraction gaps (NOT uniform spacing!).
    const primaryCount = primaryIndices.length;
    const avgStep = Math.min(2.35, (path.totalLength - 1.2) / Math.max(1, primaryCount));
    const sByCfgIdx = new Map<number, number>();
    let cursorS = path.totalLength - 0.05;

    for (let rank = 0; rank < primaryCount; rank++) {
      const ci = primaryIndices[rank];
      const cfg = configs[ci];
      const seed = cfg.seed ?? (ci * 37 + 11);
      if (rank === 0) {
        sByCfgIdx.set(ci, cursorS);
      } else {
        // Real human queue clumping: tight spacing behind attentive people, bigger awkward gap ahead of phone-glued people!
        const extraPhoneGap = cfg.behavior === 'phone_glued' ? 1.55 + hash01(seed + 1) * 0.85 : 0;
        const jitter = (hash01(seed + 2) - 0.45) * 0.42;
        const minGap = cfg.behavior === 'family_stroller' ? 1.75 : 1.12;
        const step = Math.max(minGap, avgStep * (cfg.behavior === 'impatient' ? 0.72 : 0.92) + extraPhoneGap + jitter);
        cursorS = Math.max(0.5, cursorS - step);
        sByCfgIdx.set(ci, cursorS);
      }
    }

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const seed = cfg.seed ?? (i * 37 + 11);
      const r1 = hash01(seed + 3);
      const r2 = hash01(seed + 4);

      let personalSpace = 1.12;
      let stepTriggerGap = 0.82;
      let reactionDelaySec = 0.58;
      let walkSpeed = 1.22;
      let serviceTimeSec = 4.2 + r1 * 1.8;

      if (cfg.behavior === 'impatient') {
        personalSpace = 0.92 + r1 * 0.08;
        stepTriggerGap = 0.46 + r2 * 0.16;
        reactionDelaySec = 0.18 + r1 * 0.22;
        walkSpeed = 1.48 + r2 * 0.22;
        serviceTimeSec = 3.2 + r1 * 1.1;
      } else if (cfg.behavior === 'phone_glued') {
        personalSpace = 1.15 + r1 * 0.12;
        // Phone scroller doesn't even notice until the gap is noticeable, and STILL delays 3.2..5.4 seconds!
        stepTriggerGap = 1.05 + r2 * 0.35;
        reactionDelaySec = 3.2 + r1 * 2.2;
        walkSpeed = 1.62 + r2 * 0.22; // Hurries forward embarrassed to catch up!
        serviceTimeSec = 4.5 + r1 * 1.6;
      } else if (cfg.behavior === 'calm') {
        personalSpace = 1.24 + r1 * 0.12;
        stepTriggerGap = 0.92 + r2 * 0.28;
        reactionDelaySec = 0.78 + r1 * 0.55;
        walkSpeed = 1.08 + r2 * 0.16;
        serviceTimeSec = 4.4 + r1 * 1.6;
      } else if (cfg.behavior === 'family_stroller') {
        personalSpace = 1.72 + r1 * 0.14;
        stepTriggerGap = 0.88 + r2 * 0.25;
        reactionDelaySec = 0.75 + r1 * 0.45;
        walkSpeed = 1.04 + r2 * 0.14;
        serviceTimeSec = 5.4 + r1 * 1.8;
      } else if (cfg.behavior === 'kid') {
        personalSpace = 0.72;
        stepTriggerGap = 0.38;
        reactionDelaySec = 0.22;
        walkSpeed = 1.45;
        serviceTimeSec = 3.0;
      } else {
        // attentive
        personalSpace = 1.08 + r1 * 0.12;
        stepTriggerGap = 0.72 + r2 * 0.24;
        reactionDelaySec = 0.42 + r1 * 0.38;
        walkSpeed = 1.24 + r2 * 0.18;
      }

      if (cfg.walkSpeed !== undefined) walkSpeed = cfg.walkSpeed;
      if (cfg.serviceTimeSec !== undefined) serviceTimeSec = cfg.serviceTimeSec;

      const lateralOffset =
        cfg.lateralOffset !== undefined
          ? cfg.lateralOffset
          : cfg.behavior === 'kid'
            ? (i % 2 === 0 ? 0.34 : -0.34)
            : (hash01(seed + 7) - 0.5) * 0.36;

      let initS = sByCfgIdx.get(i) ?? 1.0;
      if (cfg.parentId !== undefined) {
        const parentIdx = configs.findIndex((c) => c.id === cfg.parentId);
        initS = Math.max(0.2, (sByCfgIdx.get(parentIdx) ?? 4.0) - 0.42);
      }

      const isFront = i === primaryIndices[0];
      const sample = sampleQueuePath(path, initS, lateralOffset);
      this.agents.push({
        id: cfg.id,
        behavior: cfg.behavior,
        parentId: cfg.parentId,
        s: initS,
        speed: 0,
        state: isFront ? 'at_counter' : cfg.behavior === 'phone_glued' ? 'phone_distracted' : 'waiting',
        personalSpace,
        stepTriggerGap,
        reactionDelaySec,
        reactionTimer: cfg.behavior === 'phone_glued' ? r1 * 1.8 : 0,
        walkSpeed,
        serviceTimeSec,
        serviceRemainingSec: isFront ? serviceTimeSec * 0.55 : serviceTimeSec,
        lateralOffset,
        annoyedAtAhead: false,
        phoneAlertLookUp: 0,
        holdingPhone: cfg.behavior === 'phone_glued',
        x: sample.x,
        z: sample.z,
        yaw: sample.yaw,
        cyclesCompleted: 0,
      });
    }
  }

  /**
   * Advances real discrete stop-and-go human queue physics by `dt` seconds.
   * Safe to step at variable frame rates (clamped internally to <= 0.05s per sub-step).
   */
  step(dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const totalLen = this.path.totalLength;

    // Sort primary (non-kid) agents strictly front-to-back by arc-length `s` descending!
    const primary: QueueAgentState[] = [];
    for (let i = 0; i < this.agents.length; i++) {
      if (this.agents[i].parentId === undefined) primary.push(this.agents[i]);
    }
    primary.sort((a, b) => b.s - a.s);

    // 1. Update each primary traveler from front (rank 0) to back!
    for (let rank = 0; rank < primary.length; rank++) {
      const a = primary[rank];
      const ahead = rank > 0 ? primary[rank - 1] : null;
      const maxS = ahead ? Math.max(0, ahead.s - a.personalSpace) : totalLen;
      const freeGap = maxS - a.s;

      // Decay startled look-up animation
      if (a.phoneAlertLookUp > 0) {
        a.phoneAlertLookUp = Math.max(0, a.phoneAlertLookUp - safeDt * 1.6);
      }

      // Check if we are stuck behind a phone-distracted traveler who left a huge gap!
      a.annoyedAtAhead = Boolean(
        ahead &&
          ahead.state === 'phone_distracted' &&
          rank >= 2 &&
          primary[rank - 2].s - ahead.s - ahead.personalSpace >= 1.45 &&
          freeGap < 0.45,
      );

      if (rank === 0 && a.s >= totalLen - 0.14) {
        // Front traveler is standing at the TDC / Passport Officer podium!
        a.s = totalLen;
        a.speed = 0;
        a.state = 'at_counter';
        a.holdingPhone = false;
        a.serviceRemainingSec -= safeDt;
        if (a.serviceRemainingSec <= 0) {
          // Cleared the counter! Re-enter cleanly behind the tail of the serpentine queue so the line flows continuously!
          const tail = primary[primary.length - 1];
          const reenterS = Math.max(0.15, Math.min(2.2, (tail ? tail.s : 4.0) - a.personalSpace - 0.45));
          a.s = reenterS;
          a.speed = 0;
          a.state = a.behavior === 'phone_glued' ? 'phone_distracted' : 'waiting';
          a.holdingPhone = a.behavior === 'phone_glued';
          a.reactionTimer = 0;
          a.serviceRemainingSec = a.serviceTimeSec;
          a.cyclesCompleted += 1;
        }
      } else if (a.state === 'stepping' || a.state === 'catching_up') {
        // Currently taking a discrete burst of 2–6 natural steps forward to close the gap!
        const targetSpeed = a.state === 'catching_up' ? a.walkSpeed * 1.15 : a.walkSpeed;
        // Decelerate smoothly over the final 0.35m before coming to a natural planted stop
        const brakeScale = freeGap < 0.35 ? Math.max(0.28, freeGap / 0.35) : 1.0;
        const desired = targetSpeed * brakeScale;
        a.speed += (desired - a.speed) * Math.min(1, safeDt * 10);
        const stepDist = Math.min(freeGap, a.speed * safeDt);
        a.s += Math.max(0, stepDist);
        a.holdingPhone = a.behavior === 'phone_glued' && a.state !== 'catching_up';

        if (freeGap - stepDist <= 0.06) {
          // Arrived behind the next person — come to a crisp, realistic full stop!
          a.speed = 0;
          a.reactionTimer = 0;
          a.state = a.behavior === 'phone_glued' ? 'phone_distracted' : 'waiting';
          a.holdingPhone = a.behavior === 'phone_glued';
        }
      } else {
        // Currently stopped & waiting in line (`waiting`, `noticing`, or `phone_distracted`)
        a.speed = 0;
        if (a.behavior === 'phone_glued') {
          a.holdingPhone = true;
          a.state = 'phone_distracted';
          // Phone-glued person DOES NOT start stepping right away even when a 1.5–3.5m gap opens!
          if (freeGap >= a.stepTriggerGap) {
            a.reactionTimer += safeDt;
            // If someone behind is annoyed & gap is huge (>3.2m), they notice slightly sooner (tap on shoulder / cough!)
            const nudgeAccel = freeGap > 3.1 ? 1.5 : 1.0;
            if (a.reactionTimer * nudgeAccel >= a.reactionDelaySec) {
              // Startled look-up! Lowers phone slightly and hurries forward to close the big gap!
              a.state = 'catching_up';
              a.phoneAlertLookUp = 1.0;
              a.holdingPhone = false;
              a.reactionTimer = 0;
            }
          } else {
            a.reactionTimer = Math.max(0, a.reactionTimer - safeDt * 0.5);
          }
        } else {
          // Attentive / Impatient / Calm / Stroller parent: wait until a real gap opens, react, then take a few steps!
          if (freeGap >= a.stepTriggerGap || (rank === 0 && freeGap >= 0.25)) {
            a.state = 'noticing';
            a.reactionTimer += safeDt;
            if (a.reactionTimer >= a.reactionDelaySec) {
              a.state = 'stepping';
              a.reactionTimer = 0;
            }
          } else {
            a.state = 'waiting';
            a.reactionTimer = 0;
          }
        }
      }

      const sample = sampleQueuePath(this.path, a.s, a.lateralOffset);
      a.x = sample.x;
      a.z = sample.z;
      a.yaw = sample.yaw;
    }

    // 2. Update tethered kids walking right beside their Mom/Dad!
    for (let i = 0; i < this.agents.length; i++) {
      const kid = this.agents[i];
      if (kid.parentId === undefined) continue;
      const parent = this.agents.find((p) => p.id === kid.parentId);
      if (!parent) continue;

      const desiredS = Math.max(0.15, parent.s - 0.35);
      const diffS = desiredS - kid.s;
      if (Math.abs(diffS) > 6.0) {
        // Parent just cycled from counter back to queue entry -> kid stays right beside parent!
        kid.s = desiredS;
        kid.speed = 0;
        kid.state = 'waiting';
      } else if (diffS > 0.28) {
        // Scurry eagerly to keep up with Mom/Dad!
        kid.speed = Math.min(kid.walkSpeed, diffS * 2.8);
        kid.s += Math.min(diffS, kid.speed * safeDt);
        kid.state = 'stepping';
      } else {
        kid.speed = 0;
        kid.state = parent.state === 'at_counter' ? 'at_counter' : 'waiting';
      }
      const sample = sampleQueuePath(this.path, kid.s, kid.lateralOffset);
      kid.x = sample.x;
      kid.z = sample.z;
      kid.yaw = sample.yaw;
    }
  }
}
