import * as THREE from 'three';
import { BOAT_MAX_HP_TABLE } from '../core/health';
import { clamp, lerpAngle, yawFromDir } from '../core/math';
import type { BoatModelKind } from '../world/assets';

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
  attachGltfBoats: (cloneBoat: (kind: BoatModelKind) => THREE.Group | null) => void;
  applyGraphicsOptions: (opts: { enabled: boolean; renderDist: number }) => void;
  update: (elapsed: number, dt: number, nightFactor: number, focusX?: number, focusZ?: number) => void;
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

export function createCoastalBoatMeshes(
  boats: BoatState[],
  scene: THREE.Scene,
  onReadyHideFallback?: () => void,
): BoatFleetRenderer {
  const container = new THREE.Group();
  scene.add(container);

  const wakeGeo = new THREE.PlaneGeometry(2.6, 16);
  wakeGeo.rotateX(-Math.PI * 0.5);
  const wakeMat = new THREE.MeshBasicMaterial({
    color: 0xdff8ff,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });

  const handles: {
    state: BoatState;
    root: THREE.Group;
    wake: THREE.Mesh | null;
    emissiveMats: THREE.MeshStandardMaterial[];
  }[] = [];

  for (const b of boats) {
    const root = new THREE.Group();
    root.position.set(b.x, b.baseY, b.z);
    root.rotation.y = -b.yaw;
    root.visible = false; // Shown cleanly once real 3D GLB loads
    container.add(root);

    let wake: THREE.Mesh | null = null;
    if (!b.moored && b.speed > 3) {
      wake = new THREE.Mesh(wakeGeo, wakeMat);
      const wakeLenScale = b.kind === 'cruiseship' ? 5.0 : clamp(b.speed / 7, 0.7, 1.8);
      const wakeWidthScale = b.kind === 'cruiseship' ? 6.5 : b.scale * 0.9;
      wake.scale.set(wakeWidthScale, 1, wakeLenScale);
      wake.position.set(0, -b.baseY - 0.36, b.kind === 'cruiseship' ? 115 : 8.5 * b.scale);
      root.add(wake);
    }

    handles.push({ state: b, root, wake, emissiveMats: [] });
  }

  let gfxEnabled = true;
  let gfxRenderDistSq = 1100 * 1100;
  let hasAttached = false;
  let lastNight = -999;

  return {
    root: container,
    applyGraphicsOptions(opts: { enabled: boolean; renderDist: number }) {
      gfxEnabled = opts.enabled;
      gfxRenderDistSq = opts.renderDist * opts.renderDist;
      container.visible = opts.enabled;
    },
    attachGltfBoats(cloneBoat) {
      let attachedAny = false;
      for (const h of handles) {
        const model = cloneBoat(h.state.kind);
        if (!model) continue;
        attachedAny = true;
        model.scale.setScalar(h.state.scale);
        model.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          // Keep water shadows lightweight for high FPS
          obj.castShadow = h.state.moored && h.state.kind !== 'cruiseship';
          obj.receiveShadow = false;
          if (obj.material instanceof THREE.MeshStandardMaterial) {
            const mName = (obj.material.name ?? '').toLowerCase();
            if (/window|cabin|bridge|balcony|glazing/i.test(mName) && h.state.kind === 'cruiseship') {
              const glowMat = obj.material.clone();
              glowMat.emissive.setHex(0xffe1a0);
              glowMat.emissiveIntensity = 0.2;
              obj.material = glowMat;
              h.emissiveMats.push(glowMat);
            }
          }
        });
        h.root.add(model);
        h.root.visible = true;
      }
      if (attachedAny) {
        hasAttached = true;
        if (onReadyHideFallback) onReadyHideFallback();
      }
    },

    update(elapsed: number, dt: number, nightFactor: number, focusX?: number, focusZ?: number) {
      if (!gfxEnabled || !hasAttached) return;
      stepBoats(boats, dt);
      const nightChanged = Math.abs(nightFactor - lastNight) > 0.004;
      if (nightChanged) lastNight = nightFactor;
      for (const h of handles) {
        const b = h.state;
        if (focusX !== undefined && focusZ !== undefined) {
          const dx = b.x - focusX;
          const dz = b.z - focusZ;
          const maxSq =
            b.kind === 'cruiseship' || b.kind === 'containership'
              ? Math.max(gfxRenderDistSq, 850 * 850)
              : gfxRenderDistSq;
          const vis = dx * dx + dz * dz <= maxSq;
          h.root.visible = vis;
          if (!vis) continue;
        }
        const bobAmp = b.kind === 'cruiseship' ? 0.08 : b.kind === 'containership' ? 0.05 : 0.14;
        const rollAmp =
          b.kind === 'containership'
            ? 0.008
            : b.kind === 'cruiseship'
              ? 0.006
              : b.kind === 'sailboat'
                ? 0.045
                : 0.028;
        const sinkY = b.wrecked ? -0.55 : 0;
        const listRoll = b.wrecked ? 0.32 : 0;
        h.root.position.set(b.x, b.baseY + sinkY + Math.sin(elapsed * 1.25 + b.phase) * bobAmp, b.z);
        // Container ship model bow is +Z (export axis flip): rotate PI to match
        // the fleet's -Z bow convention so it sails bow-first.
        h.root.rotation.y = -b.yaw + (b.kind === 'containership' ? Math.PI : 0);
        h.root.rotation.z = listRoll + Math.sin(elapsed * 0.9 + b.phase) * rollAmp;
        h.root.rotation.x = Math.cos(elapsed * 1.1 + b.phase) * (rollAmp * 0.45);
        if (nightChanged) {
          for (const em of h.emissiveMats) {
            em.emissiveIntensity = 0.08 + nightFactor * 1.45;
          }
        }
      }
    },
  };
}
