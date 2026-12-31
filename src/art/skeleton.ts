import * as THREE from 'three';
import type { P3 } from './meshKit';

/** How each bone points at rest: along +Y of its own frame. */
type Aim = 'up' | 'down' | 'left' | 'right' | 'foot';

/** Joints of a standing figure with arms held out, facing +Z with its left hand toward +X. */
const HALF: readonly (readonly [name: string, parent: string, x: number, y: number, z: number, aim: Aim])[] = [
  ['Shoulder', 'Spine2', 0.05, 1.425, -0.01, 'left'], ['Arm', 'Shoulder', 0.18, 1.42, -0.01, 'left'], ['ForeArm', 'Arm', 0.465, 1.42, -0.01, 'left'], ['Hand', 'ForeArm', 0.717, 1.42, -0.01, 'left'],
  ['HandMiddle1', 'Hand', 0.8, 1.418, -0.01, 'left'], ['HandMiddle2', 'HandMiddle1', 0.84, 1.417, -0.01, 'left'], ['HandMiddle3', 'HandMiddle2', 0.87, 1.416, -0.01, 'left'], ['HandThumb1', 'Hand', 0.745, 1.413, 0.025, 'left'],
  ['UpLeg', 'Hips', 0.095, 0.99, 0, 'down'], ['Leg', 'UpLeg', 0.095, 0.532, 0, 'down'], ['Foot', 'Leg', 0.095, 0.088, -0.005, 'foot'], ['ToeBase', 'Foot', 0.095, 0.03, 0.115, 'foot'],
];
const JOINTS: readonly (readonly [string, string | null, number, number, number, Aim])[] = [
  ['Hips', null, 0, 1.02, 0, 'up'], ['Spine', 'Hips', 0, 1.11, -0.005, 'up'], ['Spine1', 'Spine', 0, 1.21, -0.01, 'up'], ['Spine2', 'Spine1', 0, 1.33, -0.01, 'up'], ['Neck', 'Spine2', 0, 1.505, -0.01, 'up'], ['Head', 'Neck', 0, 1.6, 0, 'up'],
  ...(['Left', 'Right'] as const).flatMap((side) => HALF.map(([n, p, x, y, z, aim]) => [side + n, p === 'Spine2' || p === 'Hips' ? p : side + p, side === 'Left' ? x : -x, y, z, side === 'Right' && aim === 'left' ? 'right' : aim] as const)),
];
const TOE: P3 = [0, -0.42, 0.907];
const axes = (x: P3, y: P3, z: P3) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z)));
const FRAME: Record<Aim, THREE.Quaternion> = {
  up: new THREE.Quaternion(), down: axes([-1, 0, 0], [0, -1, 0], [0, 0, 1]),
  left: axes([0, 0, -1], [1, 0, 0], [0, -1, 0]), right: axes([0, 0, 1], [-1, 0, 0], [0, -1, 0]),
  foot: axes([-1, 0, 0], TOE, [0, -TOE[2], TOE[1]]).normalize(),
};

export const BONES = JOINTS.map((j) => j[0]);
export const boneIndex = new Map(BONES.map((n, i) => [n, i]));
export const joint = new Map<string, P3>(JOINTS.map(([n, , x, y, z]) => [n, [x, y, z]]));
const parentOf = new Map(JOINTS.map((j) => [j[0], j[1]])), rest = new Map(JOINTS.map((j) => [j[0], FRAME[j[5]]]));

export function createBones(): THREE.Bone[] {
  const made = new Map<string, THREE.Bone>();
  for (const [name, parent, x, y, z] of JOINTS) {
    const b = new THREE.Bone(), at = new THREE.Vector3(x, y, z);
    b.name = name;
    made.set(name, b);
    if (parent) {
      const p = joint.get(parent)!, turn = rest.get(parent)!.clone().invert();
      b.position.copy(at.sub(new THREE.Vector3(...p)).applyQuaternion(turn));
      b.quaternion.copy(turn.multiply(rest.get(name)!));
      made.get(parent)!.add(b);
    } else b.position.copy(at);
  }
  return [...made.values()];
}

/** One arm or leg: angles in degrees. */
export interface Limb { /** Forward swing. */ swing: number; /** Away from the body. */ out: number; /** Elbow or knee. */ bend: number; /** Hand turn, or toes lifted. */ end: number; /** Forearm turned in across the body. */ inward?: number }
export interface Pose {
  /** Height above the ground while no foot touches it. */
  air: number;
  /** How far the fingers are curled. */
  grip?: number;
  hips: P3; spine: P3; head: P3;
  arms: readonly [Limb, Limb]; legs: readonly [Limb, Limb];
}

const RAD = Math.PI / 180, X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const about = (axis: THREE.Vector3, degrees: number) => new THREE.Quaternion().setFromAxisAngle(axis, degrees * RAD);
const euler = (p: P3, share = 1) => new THREE.Quaternion().setFromEuler(new THREE.Euler(p[0] * RAD * share, p[1] * RAD * share, p[2] * RAD * share, 'YXZ'));

/** Turns a pose into bone rotations and the hip height that keeps the lower foot on the ground. */
function solve(p: Pose): { turns: Map<string, THREE.Quaternion>; hips: number } {
  const bend = new Map<string, THREE.Quaternion>([['Hips', euler(p.hips)], ['Spine', euler(p.spine, 0.3)], ['Spine1', euler(p.spine, 0.35)], ['Spine2', euler(p.spine, 0.35)], ['Neck', euler(p.head, 0.4)], ['Head', euler(p.head, 0.6)]]);
  (['Left', 'Right'] as const).forEach((side, i) => {
    const s = i === 0 ? 1 : -1, arm = p.arms[i], leg = p.legs[i];
    bend.set(`${side}Arm`, about(X, -arm.swing).multiply(about(Z, -s * (90 - arm.out))).multiply(about(X, -s * (arm.inward ?? 0))));
    bend.set(`${side}ForeArm`, about(Y, -s * arm.bend));
    bend.set(`${side}Hand`, about(X, s * arm.end));
    if (p.grip) for (const n of [1, 2]) bend.set(`${side}HandMiddle${n}`, about(Z, -s * p.grip));
    bend.set(`${side}UpLeg`, about(X, -leg.swing).multiply(about(Z, s * leg.out)));
    bend.set(`${side}Leg`, about(X, leg.bend));
    bend.set(`${side}Foot`, about(X, -leg.end));
  });
  const turned = new Map<string, THREE.Quaternion>(), at = new Map<string, THREE.Vector3>(), turns = new Map<string, THREE.Quaternion>();
  let low = Infinity;
  for (const name of BONES) {
    const parent = parentOf.get(name), up = parent ? turned.get(parent)! : new THREE.Quaternion(), own = bend.get(name), now = own ? up.clone().multiply(own) : up.clone(), here = new THREE.Vector3(...joint.get(name)!);
    turned.set(name, now);
    at.set(name, parent ? here.sub(new THREE.Vector3(...joint.get(parent)!)).applyQuaternion(up).add(at.get(parent)!) : here);
    turns.set(name, up.clone().multiply(parent ? rest.get(parent)! : new THREE.Quaternion()).invert().multiply(now.clone().multiply(rest.get(name)!)));
    if (name.endsWith('Foot')) for (const [y, z] of [[-0.088, -0.06], [-0.088, 0.17]]) low = Math.min(low, new THREE.Vector3(0, y, z).applyQuaternion(now).add(at.get(name)!).y);
  }
  return { turns, hips: 1.02 - low + p.air };
}

function record(name: string, seconds: number, pose: (t: number) => Pose, frames = 24, fingers = false): THREE.AnimationClip {
  const times = Array.from({ length: frames + 1 }, (_, i) => (i / frames) * seconds), solved = times.map((t) => solve(pose(t / seconds)));
  const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack('Hips.position', times, solved.flatMap((s) => [0, s.hips, 0]))];
  for (const bone of BONES) {
    if (/Middle3|Thumb|Shoulder|Toe/.test(bone) || (!fingers && bone.includes('Middle'))) continue;
    let last: THREE.Quaternion | null = null;
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, solved.flatMap((s) => { const q = s.turns.get(bone)!; if (last && last.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); last = q; return [q.x, q.y, q.z, q.w]; })));
  }
  return new THREE.AnimationClip(name, seconds, tracks);
}

const wave = (t: number, shift = 0) => Math.sin((t + shift) * Math.PI * 2);
const limb = (swing: number, out: number, bend: number, end = 0): Limb => ({ swing, out, bend, end });
/** Blends between key moments listed as [time 0-1, value]. */
const keys = (t: number, k: readonly (readonly [number, number])[]) => { let i = 0; while (i < k.length - 2 && t > k[i + 1][0]) i++; const u = Math.min(1, Math.max(0, (t - k[i][0]) / (k[i + 1][0] - k[i][0]))); return k[i][1] + (k[i + 1][1] - k[i][1]) * u * u * (3 - 2 * u); };

interface Gait { reach: number; back: number; lift: number; arms: number; elbow: number; sway: number; lean: number; out: number }
/** One leg through a walking stride: planted from t = 0 (heel down in front) to 0.6, then swung forward. */
function stride(t: number, g: Gait): Limb {
  const u = ((t % 1) + 1) % 1;
  return limb(keys(u, [[0, g.reach], [0.56, -g.back], [0.86, g.reach * 1.06], [1, g.reach]]), 1.5, keys(u, [[0, 4], [0.14, 14], [0.4, 5], [0.56, 30], [0.72, g.lift], [0.94, 5], [1, 4]]), keys(u, [[0, 10], [0.12, 0], [0.45, 9], [0.6, -20], [0.78, 2], [1, 10]]));
}
function gait(name: string, seconds: number, g: Gait): THREE.AnimationClip {
  return record(name, seconds, (t) => {
    const swing = (s: number) => limb(g.arms * wave(t, s - 0.035), g.out, g.elbow + 12 * Math.max(0, wave(t, s - 0.035)), 0), turn = wave(t, 0.25);
    return { air: 0, hips: [g.lean * 0.4, -5 * turn, g.sway * wave(t, 0.1)], spine: [g.lean, 11 * turn, -g.sway * wave(t, 0.1)], head: [-g.lean * 0.9, -5 * turn, 0], arms: [swing(0.75), swing(0.25)], legs: [stride(t, g), stride(t + 0.5, g)] };
  });
}

type Curve = readonly (readonly [at: number, value: number])[];
/** Smooth curve through points of a repeating movement, never stopping at a point as `keys` does. */
function cycle(t: number, k: Curve): number {
  const n = k.length, u = ((t % 1) + 1) % 1, p = (i: number) => { const w = Math.floor(i / n); return [k[i - w * n][0] + w, k[i - w * n][1]] as const; };
  let i = n - 1;
  while (i >= 0 && k[i][0] > u) i--;
  const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)], h = c[0] - b[0], x = (u - b[0]) / h, m = ((c[1] - a[1]) / (c[0] - a[0])) * h, q = ((d[1] - b[1]) / (d[0] - b[0])) * h, x2 = x * x, x3 = x2 * x;
  return b[1] * (2 * x3 - 3 * x2 + 1) + m * (x3 - 2 * x2 + x) + c[1] * (3 * x2 - 2 * x3) + q * (x3 - x2);
}

interface Run {
  /** Thigh forward of straight down, knee bend and toes up from level, through one stride from the foot landing. */
  thigh: Curve; knee: Curve; foot: Curve;
  /** Part of the stride each foot is on the ground, and the height of the leap between. */
  down: number; leap: number;
  /** Forward lean, hip and shoulder twist. */
  lean: number; hips: number; shoulders: number;
  /** Upper arm at its furthest forward and back, and the elbow there. */
  arm: readonly [number, number]; elbow: readonly [number, number];
}
function run(name: string, seconds: number, g: Run): THREE.AnimationClip {
  const tilt = g.lean * 0.38;
  const leg = (t: number): Limb => { const thigh = cycle(t, g.thigh), knee = cycle(t, g.knee); return limb(thigh + tilt, -2.5, knee, cycle(t, g.foot) - thigh + knee); };
  // An arm is furthest forward just after the foot on its own side pushes off.
  const arm = (t: number): Limb => { const f = 0.5 + 0.5 * Math.cos((t - 0.37) * Math.PI * 2), of = (r: readonly [number, number]) => r[1] + (r[0] - r[1]) * f; return { swing: of(g.arm), out: 22 - 12 * f, bend: of(g.elbow), end: 0, inward: 8 + 22 * f }; };
  const pose = (t: number, air = 0): Pose => {
    const twist = Math.cos((t - 0.37) * Math.PI * 2), drop = 3 * Math.sin((t + 0.09) * Math.PI * 2);
    return { air, grip: 58, hips: [tilt, g.hips * twist, -drop], spine: [g.lean - tilt, -(g.hips + g.shoulders) * twist, drop * 1.6], head: [-g.lean * 0.8, g.shoulders * twist, -drop * 0.6], arms: [arm(t), arm(t + 0.5)], legs: [leg(t), leg(t + 0.5)] };
  };
  // Between push-off and landing the body flies in an arc instead of following the lower foot.
  const off = solve(pose(g.down)).hips, land = solve(pose(0.5)).hips;
  return record(name, seconds, (t) => {
    const step = t % 0.5, fly = (step - g.down) / (0.5 - g.down);
    return fly <= 0 ? pose(t) : pose(t, Math.max(0, off + (land - off) * fly + g.leap * 4 * fly * (1 - fly) - solve(pose(t)).hips));
  }, 24, true);
}

const stand = (over: Partial<Pose> = {}): Pose => ({ air: 0, hips: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], arms: [limb(3, 6, 14), limb(3, 6, 14)], legs: [limb(1, 3, 3, 0), limb(1, 3, 3, 0)], ...over });
const mix = (a: Limb, b: Limb, t: number): Limb => limb(a.swing + (b.swing - a.swing) * t, a.out + (b.out - a.out) * t, a.bend + (b.bend - a.bend) * t, a.end + (b.end - a.end) * t);
const GUARD: readonly [Limb, Limb] = [limb(48, 14, 112), limb(34, 16, 122)], FEET: readonly [Limb, Limb] = [limb(22, 6, 22, 2), limb(-14, 9, 20, 28)];

let clips: THREE.AnimationClip[] | null = null;
/** Every movement a person can make, drawn from joint angles. */
export function personClips(): THREE.AnimationClip[] {
  return (clips ??= [
    record('Idle', 4, (t) => stand({ hips: [0, 2 * wave(t), 1.6 * wave(t)], spine: [1.2 * wave(t * 2), -1.5 * wave(t), -1.6 * wave(t)], head: [2 * wave(t, 0.2), 7 * wave(t, 0.1), 0], arms: [limb(3 + 1.5 * wave(t * 2), 8, 16), limb(3 - 1.5 * wave(t * 2), 8, 16)] })),
    record('Sit', 5, (t) => stand({ spine: [7 + wave(t), 2 * wave(t), 0], head: [-2 + 2 * wave(t, 0.2), 9 * wave(t, 0.1), 0], arms: [limb(26, 7, 52), limb(28, 7, 50)], legs: [limb(86, 5, 84, 0), limb(84, 6, 80, 0)] })),
    gait('Walk', 1.02, { reach: 25, back: 21, lift: 58, arms: 22, elbow: 14, sway: 2, lean: 2, out: 8 }),
    gait('Walk2', 1.12, { reach: 24, back: 20, lift: 52, arms: 15, elbow: 22, sway: 3, lean: 1, out: 11 }),
    gait('WalkF', 1.0, { reach: 25, back: 22, lift: 60, arms: 24, elbow: 10, sway: 4.5, lean: 1, out: 6 }),
    gait('WalkF2', 1.08, { reach: 23, back: 21, lift: 55, arms: 17, elbow: 28, sway: 5, lean: 0, out: 9 }),
    run('Jog', 0.7, {
      thigh: [[0, 27], [0.12, 14], [0.24, -5], [0.36, -21], [0.44, -20], [0.56, 2], [0.7, 34], [0.8, 43], [0.9, 37]],
      knee: [[0, 17], [0.13, 36], [0.25, 28], [0.36, 17], [0.46, 42], [0.6, 96], [0.7, 98], [0.82, 60], [0.93, 20]],
      foot: [[0, 6], [0.1, 0], [0.22, -5], [0.36, -44], [0.5, -84], [0.64, -84], [0.78, -26], [0.9, 6]],
      down: 0.36, leap: 0.035, lean: 13, hips: 8, shoulders: 13, arm: [36, -34], elbow: [98, 80],
    }),
    run('Run', 0.6, {
      thigh: [[0, 36], [0.11, 21], [0.22, -5], [0.32, -28], [0.4, -29], [0.5, -10], [0.62, 32], [0.73, 62], [0.82, 63], [0.92, 47]],
      knee: [[0, 24], [0.11, 44], [0.22, 36], [0.32, 20], [0.4, 42], [0.52, 98], [0.62, 128], [0.72, 116], [0.83, 74], [0.93, 28]],
      foot: [[0, 4], [0.09, 0], [0.2, -9], [0.32, -56], [0.44, -100], [0.56, -132], [0.66, -112], [0.8, -40], [0.91, 2]],
      down: 0.32, leap: 0.045, lean: 24, hips: 12, shoulders: 20, arm: [58, -50], elbow: [104, 78],
    }),
    record('Jump', 0.9, (t) => stand({ air: 0, spine: [keys(t, [[0, 18], [0.25, 4], [0.7, 8], [1, 16]]), 0, 0], arms: [limb(keys(t, [[0, -30], [0.25, 95], [0.7, 60], [1, 20]]), 24, 38), limb(keys(t, [[0, -30], [0.25, 80], [0.7, 50], [1, 20]]), 26, 42)], legs: [limb(keys(t, [[0, 34], [0.25, 10], [0.6, 42], [1, 26]]), 4, keys(t, [[0, 60], [0.25, 14], [0.6, 62], [1, 44]]), -10), limb(keys(t, [[0, 34], [0.25, -12], [0.6, 6], [1, 26]]), 4, keys(t, [[0, 60], [0.25, 20], [0.6, 58], [1, 44]]), -16)] })),
    record('CombatIdle', 1.3, (t) => stand({ hips: [4, -22, 0], spine: [8, -8, 0], head: [-6, 26, 0], arms: [mix(GUARD[0], limb(53, 14, 106), 0.5 + 0.5 * wave(t)), mix(GUARD[1], limb(38, 16, 116), 0.5 - 0.5 * wave(t))], legs: [mix(FEET[0], limb(25, 6, 30, 5), 0.5 + 0.5 * wave(t * 2)), mix(FEET[1], limb(-11, 9, 28, 32), 0.5 + 0.5 * wave(t * 2))] })),
    record('Block', 1.1, (t) => stand({ hips: [6, -18, 0], spine: [14 + 2 * wave(t), -4, 0], head: [8, 18, 0], arms: [limb(74, -6, 122), limb(70, -6, 126)], legs: FEET })),
    record('PunchLeft', 0.42, (t) => { const k = keys(t, [[0, 0], [0.18, -0.15], [0.42, 1], [0.6, 0.9], [1, 0]]); return stand({ hips: [4, -22 - 16 * k, 0], spine: [8, -8 - 26 * k, 0], head: [-6, 28 + 34 * k, 0], arms: [mix(GUARD[0], limb(88, 2, 4), k), GUARD[1]], legs: [mix(FEET[0], limb(30, 6, 30, 0), k), FEET[1]] }); }, 16),
    record('PunchRight', 0.48, (t) => { const k = keys(t, [[0, 0], [0.2, -0.2], [0.45, 1], [0.62, 0.9], [1, 0]]); return stand({ hips: [4, -22 + 40 * k, 0], spine: [8 + 4 * k, -8 + 44 * k, 0], head: [-6, 26 - 74 * k, 0], arms: [GUARD[0], mix(GUARD[1], limb(90, 0, 4), k)], legs: [mix(FEET[0], limb(32, 6, 34, 0), k), mix(FEET[1], limb(-22, 9, 14, 10), k)] }); }, 16),
    record('Kick', 0.62, (t) => { const k = keys(t, [[0, 0], [0.26, 0.55], [0.46, 1], [0.6, 0.92], [1, 0]]), x = keys(t, [[0, 0], [0.26, 0], [0.46, 1], [0.6, 0.85], [0.78, 0], [1, 0]]); return stand({ hips: [-10 * k, -22 + 26 * k, 0], spine: [8 - 14 * k, -8, 0], head: [-6 + 10 * k, 26 - 24 * k, 0], arms: [mix(GUARD[0], limb(30, 30, 90), k), mix(GUARD[1], limb(10, 36, 84), k)], legs: [mix(FEET[0], limb(4, 5, 10, 0), k), limb(-14 + 112 * k, 9 - 6 * k, 20 + 74 * Math.min(1, k * 1.8) * (1 - x), 28 - 20 * k)] }); }, 18),
    record('HitReact', 0.5, (t) => { const k = keys(t, [[0, 0], [0.22, 1], [0.5, 0.6], [1, 0]]); return stand({ hips: [-6 * k, 12 * k, 0], spine: [-18 * k, 20 * k, 6 * k], head: [-16 * k, 22 * k, 0], arms: [mix(limb(3, 8, 14), limb(28, 34, 52), k), mix(limb(3, 8, 14), limb(36, 30, 60), k)], legs: [mix(limb(1, 3, 3), limb(-16, 5, 18, 10), k), mix(limb(1, 3, 3), limb(16, 5, 26, 6), k)] }); }, 16),
  ]);
}
