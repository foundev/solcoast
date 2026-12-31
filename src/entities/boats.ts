import * as THREE from 'three';
import { createBoat } from '../art/boats';
import { BOAT_MAX_HP_TABLE } from '../core/health';
import { clamp, lerpAngle, yawFromDir } from '../core/math';
import type { BoatKind as BoatModelKind } from '../art/boats';

export interface BoatState {
  id: string;
  kind: BoatModelKind;
  x: number;
  z: number;
  yaw: number;
  baseY: number;
  phase: number;
  speed: number;
  scale: number;
  moored: boolean;
  waypoints?: { x: number; z: number; hold?: number }[];
  wpIndex: number;
  /** Seconds remaining in a scheduled dwell (container ship loading at berth). */
  holdTimer?: number;
  hp: number;
  maxHp: number;
  wrecked: boolean;
}

export interface BoatFleetRenderer {
  root: THREE.Group;
  applyGraphicsOptions: (opts: { enabled: boolean; renderDist: number }) => void;
  update: (elapsed: number, dt: number, focusX?: number, focusZ?: number) => void;
}

/** True while a container ship is berthed at Port Sol loading/unloading.
 * City cranes animate only while this is set (live ESM binding). */
export let containershipBerthed = false;

export function createCoastalBoatFleet(): BoatState[] {
  // Scheduled container-ship loop: berth at Port Sol under the STS cranes
  // (hold = loading dwell), depart south, transit offshore east, loop back
  // west along the southern sea lane and re-berth. ~11 min cycle per ship;
  // two ships staggered a half-cycle apart, so the terminal sees regular
  // arrivals/departures through the day without one always being present.
  const containershipRoute = [
    { x: -470, z: 302.5, hold: 150 },
    { x: -490, z: 445 },
    { x: -230, z: 565 },
    { x: 260, z: 565 },
    { x: 530, z: 430 },
    { x: 545, z: 190 },
    { x: 330, z: 600 },
    { x: -260, z: 620 },
    { x: -720, z: 540 },
    { x: -780, z: 380 },
    { x: -640, z: 330 },
  ];
  const specs: Array<Omit<BoatState, 'hp' | 'maxHp' | 'wrecked'>> = [
    // 6 Moored Marina Cove boats right beside the wooden slips
    {
      id: 'marina-cruiser-1',
      kind: 'cruiser',
      x: -88,
      z: 214,
      yaw: 0,
      baseY: -0.78,
      phase: 0.2,
      speed: 0,
      scale: 1.0,
      moored: true,
      wpIndex: 0,
    },
    {
      id: 'marina-speedboat-1',
      kind: 'speedboat',
      x: -61,
      z: 221,
      yaw: Math.PI,
      baseY: -0.72,
      phase: 1.4,
      speed: 0,
      scale: 1.05,
      moored: true,
      wpIndex: 0,
    },
    {
      id: 'marina-sailboat-1',
      kind: 'sailboat',
      x: -29,
      z: 217,
      yaw: 0,
      baseY: -0.75,
      phase: 2.5,
      speed: 0,
      scale: 1.05,
      moored: true,
      wpIndex: 0,
    },
    {
      id: 'marina-motorboat-1',
      kind: 'motorboat',
      x: -2,
      z: 224,
      yaw: Math.PI,
      baseY: -0.68,
      phase: 3.7,
      speed: 0,
      scale: 1.1,
      moored: true,
      wpIndex: 0,
    },
    {
      id: 'marina-watertaxi-1',
      kind: 'watertaxi',
      x: 31,
      z: 216,
      yaw: 0,
      baseY: -0.76,
      phase: 4.9,
      speed: 0,
      scale: 1.0,
      moored: true,
      wpIndex: 0,
    },
    {
      id: 'marina-cruiser-2',
      kind: 'cruiser',
      x: 59,
      z: 222,
      yaw: Math.PI,
      baseY: -0.78,
      phase: 5.8,
      speed: 0,
      scale: 1.12,
      moored: true,
      wpIndex: 0,
    },

    // 6 Actively cruising offshore watercraft along Sol Beach, South Bay & Key Sol
    {
      id: 'cruise-speedboat-1',
      kind: 'speedboat',
      x: 268,
      z: -35,
      yaw: Math.PI,
      baseY: -0.7,
      phase: 0.6,
      speed: 11.5,
      scale: 1.15,
      moored: false,
      waypoints: [
        { x: 268, z: -75 },
        { x: 282, z: 85 },
        { x: 350, z: 120 },
        { x: 365, z: -85 },
      ],
      wpIndex: 1,
    },
    {
      id: 'cruise-sailboat-1',
      kind: 'sailboat',
      x: 330,
      z: 55,
      yaw: 0,
      baseY: -0.75,
      phase: 1.9,
      speed: 4.2,
      scale: 1.18,
      moored: false,
      waypoints: [
        { x: 330, z: 100 },
        { x: 390, z: -40 },
        { x: 430, z: -180 },
        { x: 360, z: -90 },
      ],
      wpIndex: 1,
    },
    {
      id: 'cruise-cruiser-1',
      kind: 'cruiser',
      x: 220,
      z: 268,
      yaw: -Math.PI * 0.5,
      baseY: -0.78,
      phase: 3.1,
      speed: 6.8,
      scale: 1.25,
      moored: false,
      waypoints: [
        { x: 260, z: 268 },
        { x: -130, z: 278 },
        { x: -160, z: 330 },
        { x: 280, z: 325 },
      ],
      wpIndex: 1,
    },
    {
      id: 'cruise-watertaxi-1',
      kind: 'watertaxi',
      x: -40,
      z: 256,
      yaw: Math.PI * 0.5,
      baseY: -0.76,
      phase: 4.2,
      speed: 6.2,
      scale: 1.05,
      moored: false,
      waypoints: [
        { x: -120, z: 256 },
        { x: 145, z: 256 },
        { x: 185, z: 295 },
        { x: -95, z: 295 },
      ],
      wpIndex: 1,
    },
    {
      id: 'cruise-motorboat-1',
      kind: 'motorboat',
      x: 245,
      z: 50,
      yaw: 0,
      baseY: -0.68,
      phase: 2.2,
      speed: 9.2,
      scale: 1.1,
      moored: false,
      waypoints: [
        { x: 245, z: 115 },
        { x: 248, z: -70 },
        { x: 305, z: -95 },
        { x: 312, z: 105 },
      ],
      wpIndex: 1,
    },
    {
      id: 'cruise-sailboat-2',
      kind: 'sailboat',
      x: 110,
      z: 315,
      yaw: -Math.PI * 0.5,
      baseY: -0.75,
      phase: 5.1,
      speed: 3.8,
      scale: 1.12,
      moored: false,
      waypoints: [
        { x: 195, z: 315 },
        { x: -155, z: 315 },
        { x: -180, z: 365 },
        { x: 225, z: 365 },
      ],
      wpIndex: 1,
    },

    // Monumental 185m Atlantic Cruise Liner gliding along the PortMiami horizon!
    {
      id: 'atlantic-cruise-liner',
      kind: 'cruiseship',
      x: 610,
      z: 180,
      yaw: 0,
      baseY: -2.2,
      phase: 0,
      speed: 2.8,
      scale: 1.0,
      moored: false,
      waypoints: [
        { x: 610, z: 480 },
        { x: 610, z: -480 },
        { x: 760, z: -480 },
        { x: 760, z: 480 },
      ],
      wpIndex: 1,
    },
    {
      // Berthed at Port Sol on load-in (long first dwell so the terminal
      // opens with a ship being worked), then runs the scheduled loop.
      id: 'port-containership-1',
      kind: 'containership',
      x: -470,
      z: 302.5,
      yaw: Math.PI / 2,
      baseY: -4.75,
      phase: 0.7,
      speed: 5.5,
      scale: 0.8,
      moored: false,
      waypoints: containershipRoute,
      wpIndex: 0,
      holdTimer: 1800,
    },
    {
      id: 'port-containership-2',
      kind: 'containership',
      x: 530,
      z: 430,
      yaw: 0.06,
      baseY: -4.75,
      phase: 3.1,
      speed: 5.5,
      scale: 0.8,
      moored: false,
      waypoints: containershipRoute,
      wpIndex: 5,
    },
  ];
  return specs.map((b) => {
    const maxHp = BOAT_MAX_HP_TABLE[b.kind];
    return { ...b, hp: maxHp, maxHp, wrecked: false };
  });
}

export function stepBoats(boats: BoatState[], dt: number): void {
  const safeDt = clamp(dt, 0.001, 0.05);
  for (const b of boats) {
    // Container ships dwell at berth while loading/unloading (holdTimer).
    if (b.kind === 'containership' && (b.holdTimer ?? 0) > 0) {
      b.holdTimer = (b.holdTimer ?? 0) - safeDt;
      continue;
    }
    if (b.wrecked || b.moored || !b.waypoints || b.waypoints.length === 0 || b.speed <= 0) continue;
    const wp = b.waypoints[b.wpIndex];
    const dx = wp.x - b.x;
    const dz = wp.z - b.z;
    const dist = Math.hypot(dx, dz);
    if (dist < (b.kind === 'containership' ? 45 : b.kind === 'cruiseship' ? 32 : 12)) {
      const arrived = b.waypoints[b.wpIndex];
      if (arrived.hold) b.holdTimer = arrived.hold;
      b.wpIndex = (b.wpIndex + 1) % b.waypoints.length;
    }
    if (dist > 0.5) {
      const targetYaw = yawFromDir(dx, dz);
      b.yaw = lerpAngle(b.yaw, targetYaw, clamp(safeDt * (b.kind === 'cruiseship' ? 0.35 : b.kind === 'containership' ? 0.3 : 1.4), 0, 1));
      b.x += Math.sin(b.yaw) * b.speed * safeDt;
      b.z += -Math.cos(b.yaw) * b.speed * safeDt;
        }
  }
  containershipBerthed = boats.some(
    (b) => b.kind === 'containership' && (b.holdTimer ?? 0) > 0,
  );
}

const wakeFoam = new THREE.MeshBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0.4, depthWrite: false });
/** Foam spreading in a V from the stern, narrow streaks that widen and thin out. */
function wakeShape(): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {
    const at = (t: number, w: number) => [s * (0.25 + t * 1.3 + w), 0, t * 16], w = 0.22 * (1 - i / 8), a = at(i / 7, 0), b = at(i / 7, w), c = at((i + 0.7) / 7, 0), d = at((i + 0.7) / 7, w * 0.6);
    pos.push(...(s > 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c]).flat());
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
}

/** Draws the boats. */
export function createCoastalBoatMeshes(boats: BoatState[], scene: THREE.Scene): BoatFleetRenderer {
  const root = new THREE.Group(), wake = wakeShape();
  scene.add(root);
  const views = boats.map((b) => {
    const group = new THREE.Group(), model = createBoat(b.kind), ship = b.kind === 'cruiseship' || b.kind === 'containership';
    model.scale.setScalar(b.scale);
    group.add(model);
    if (!b.moored && b.speed > 3) {
      const foam = new THREE.Mesh(wake, wakeFoam), size = b.kind === 'cruiseship' ? 6.5 : b.scale * 0.9;
      foam.scale.set(size, 1, b.kind === 'cruiseship' ? 5 : clamp(b.speed / 7, 0.7, 1.8));
      foam.position.set(0, -b.baseY - 0.36, b.kind === 'cruiseship' ? 75 : 2 * b.scale);
      group.add(foam);
    }
    group.traverse((o) => { o.castShadow = o.castShadow && b.moored && !ship; });
    root.add(group);
    return { b, group, ship };
  });

  let enabled = true, renderDist = 1100;
  return {
    root,
    applyGraphicsOptions(opts) {
      enabled = root.visible = opts.enabled;
      renderDist = opts.renderDist;
    },
    update(elapsed, dt, focusX, focusZ) {
      if (!enabled) return;
      stepBoats(boats, dt);
      for (const { b, group, ship } of views) {
        group.visible = focusX === undefined || focusZ === undefined || Math.hypot(b.x - focusX, b.z - focusZ) <= (ship ? Math.max(renderDist, 850) : renderDist);
        if (!group.visible) continue;
        const bob = b.kind === 'cruiseship' ? 0.08 : b.kind === 'containership' ? 0.05 : 0.14, roll = ship ? 0.007 : b.kind === 'sailboat' ? 0.045 : 0.028;
        group.position.set(b.x, b.baseY + (b.wrecked ? -0.55 : 0) + Math.sin(elapsed * 1.25 + b.phase) * bob, b.z);
        group.rotation.set(Math.cos(elapsed * 1.1 + b.phase) * roll * 0.45, -b.yaw, (b.wrecked ? 0.32 : 0) + Math.sin(elapsed * 0.9 + b.phase) * roll);
      }
    },
  };
}
