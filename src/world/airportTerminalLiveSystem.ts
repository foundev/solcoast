import * as THREE from 'three';
import type { ClonedPerson, InteriorPropKind, NpcUniformKind } from './assets';
import {
  applyLuggagePullPose,
  applyPersonMannerismPose,
  createHumanRigController,
  createPersonPersonality,
  type HumanRigController,
  type PersonPersonalityProfile,
} from '../entities/humanRig';
import {
  evaluateAirportSimulation,
  type FidsBoardEntry,
  type FidsStatusAccent,
  type GatePodiumDisplayState,
  type GateRuntimeState,
} from './airportSimulation';
import { createVariedLuggageMesh } from './luggageVariety';
import { createContactShadowTexture } from './textures';

interface FidsPlacement {
  floor: 0 | 1;
  x: number;
  z: number;
  rotY: number;
  scale: number;
  frontKind: 'departures' | 'arrivals';
  backKind: 'departures' | 'arrivals';
}

/**
 * Matches every `airport_fids_board` prop inside `airportTerminalInterior.ts` across Floors 0 & 1!
 * Both front (+Z) and back (-Z) faces of each cabinet receive crisp live 1024×440 FIDS monitors.
 */
const FIDS_PLACEMENTS: readonly FidsPlacement[] = [
  // Floor 0 — Ticketing Hall (South = Departures, North = Arrivals) + Baggage Claim Hall (Arrivals)
  { floor: 0, x: -17.5, z: 7.2,   rotY: 0,               scale: 1.05, frontKind: 'departures', backKind: 'departures' },
  { floor: 0, x:  18.5, z: 7.2,   rotY: 0,               scale: 1.05, frontKind: 'arrivals',   backKind: 'arrivals' },
  { floor: 0, x:  35.0, z: -9.0,  rotY: Math.PI,         scale: 1.00, frontKind: 'arrivals',   backKind: 'arrivals' },
  // Floor 1 — TSA West/East + Central Grand Food Court (Dual-Sided!) + North Pier A1/A2 + South Pier B1
  { floor: 1, x: -33.2, z:  2.0,  rotY:  Math.PI * 0.5,  scale: 1.00, frontKind: 'departures', backKind: 'departures' },
  { floor: 1, x:  33.2, z:  2.0,  rotY: -Math.PI * 0.5,  scale: 1.00, frontKind: 'arrivals',   backKind: 'departures' },
  { floor: 1, x:   0.0, z: -11.5, rotY:  Math.PI,        scale: 1.15, frontKind: 'departures', backKind: 'arrivals' },
  { floor: 1, x:  32.0, z: -40.5, rotY:  Math.PI * 0.5,  scale: 1.00, frontKind: 'departures', backKind: 'arrivals' },
  { floor: 1, x: -32.0, z: -36.5, rotY: -Math.PI * 0.5,  scale: 1.00, frontKind: 'departures', backKind: 'arrivals' },
];

interface GateZoneSpec {
  gateIdx: number;
  gateLabel: string;
  podiumX: number;
  podiumZ: number;
  podiumScale: number;
  /** Jetbridge rotunda doorway along the West Gate Window Wall (z = -48). */
  jetwayX: number;
  jetwayZ: number;
  /** Concourse exit/approach zone connecting to the Food Court & Elevators. */
  concourseX: number;
  concourseZ: number;
  /** Waiting lounge scatter bounds for messy "gate lice" & pre-boarding milling. */
  loungeMinX: number;
  loungeMaxX: number;
  loungeMinZ: number;
  loungeMaxZ: number;
}

const GATE_ZONES: readonly GateZoneSpec[] = [
  {
    // Gate A1 (North Pier far north)
    gateIdx: 0,
    gateLabel: 'A1',
    podiumX: 45.0,
    podiumZ: -43.5,
    podiumScale: 1.05,
    jetwayX: 48.0,
    jetwayZ: -47.4,
    concourseX: 35.0,
    concourseZ: -25.5,
    loungeMinX: 41.5,
    loungeMaxX: 53.5,
    loungeMinZ: -41.5,
    loungeMaxZ: -33.8,
  },
  {
    // Gate A2 (North Pier south)
    gateIdx: 1,
    gateLabel: 'A2',
    podiumX: 7.5,
    podiumZ: -43.5,
    podiumScale: 1.05,
    jetwayX: 4.2,
    jetwayZ: -47.4,
    concourseX: 14.0,
    concourseZ: -25.5,
    loungeMinX: 1.5,
    loungeMaxX: 13.5,
    loungeMinZ: -41.5,
    loungeMaxZ: -33.8,
  },
  {
    // Gate B1 (South Pier)
    gateIdx: 2,
    gateLabel: 'B1',
    podiumX: -41.0,
    podiumZ: -43.5,
    podiumScale: 1.05,
    jetwayX: -44.2,
    jetwayZ: -47.4,
    concourseX: -34.0,
    concourseZ: -25.5,
    loungeMinX: -50.5,
    loungeMaxX: -36.5,
    loungeMinZ: -41.5,
    loungeMaxZ: -33.8,
  },
];

interface CanvasBoard {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  lastKey: string;
}

function makeCanvasBoard(w: number, h: number): CanvasBoard {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, texture, lastKey: '' };
}

function accentHex(accent: FidsStatusAccent): { bg: string; fg: string } {
  switch (accent) {
    case 'green':
      return { bg: '#114d31', fg: '#34f595' };
    case 'cyan':
      return { bg: '#0f3f58', fg: '#4be8ff' };
    case 'amber':
      return { bg: '#4e370a', fg: '#ffcf48' };
    case 'red':
      return { bg: '#5a161b', fg: '#ff6b72' };
    default:
      return { bg: '#1c2635', fg: '#9aa8bc' };
  }
}

/**
 * Renders a crisp real-airport Flight Information Display System (FIDS) table (1024×440):
 *  - Header bar with DEPARTURES (amber) or ARRIVALS (cyan) + live KSLC clock
 *  - 8 live rows with airline badge, time, flight code, origin/destination, gate, belt, and status pill!
 */
function renderFidsBoard(
  board: CanvasBoard,
  kind: 'departures' | 'arrivals',
  clockStr: string,
  rows: readonly FidsBoardEntry[],
  blinkOn: boolean,
): void {
  let anyBlinking = false;
  let rowKey = '';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.blinking) anyBlinking = true;
    rowKey += `${r.time}:${r.flightCode}:${r.gate}:${r.status};`;
  }
  const key = `${kind}|${clockStr}|${anyBlinking && blinkOn ? '1' : '0'}|${rowKey}`;
  if (key === board.lastKey) return;
  board.lastKey = key;

  const { ctx, canvas } = board;
  const W = canvas.width;
  const H = canvas.height;
  const isDep = kind === 'departures';

  // Deep matte FIDS LCD background
  ctx.fillStyle = '#09111d';
  ctx.fillRect(0, 0, W, H);

  // Header band
  ctx.fillStyle = isDep ? '#d99b18' : '#1289b8';
  ctx.fillRect(0, 0, W, 58);

  ctx.fillStyle = isDep ? '#0b121c' : '#ffffff';
  ctx.font = '900 32px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(isDep ? 'DEPARTURES  ·  SOL COAST INTL (KSLC)' : 'ARRIVALS  ·  SOL COAST INTL (KSLC)', 22, 30);

  // Live airport local clock on top right
  ctx.textAlign = 'right';
  ctx.font = '900 28px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`LOCAL ${clockStr}`, W - 22, 30);

  // Column labels strip
  ctx.fillStyle = '#121f32';
  ctx.fillRect(0, 58, W, 32);
  ctx.fillStyle = '#8da4c2';
  ctx.font = '800 17px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('TIME', 22, 75);
  ctx.fillText('FLIGHT', 124, 75);
  ctx.fillText(isDep ? 'DESTINATION' : 'ORIGIN', 274, 75);
  ctx.fillText('GATE', 596, 75);
  if (!isDep) ctx.fillText('BELT', 686, 75);
  ctx.fillText('STATUS', isDep ? 706 : 782, 75);

  // 8 live flight rows
  const rowH = 42;
  const startY = 92;
  for (let i = 0; i < Math.min(8, rows.length); i++) {
    const r = rows[i];
    const y = startY + i * rowH;
    ctx.fillStyle = i % 2 === 0 ? '#0d1726' : '#111d2f';
    ctx.fillRect(0, y, W, rowH - 2);

    // Subtle left highlight bar for live active terminal gates (A1, A2, B1)
    if (r.isLiveGate) {
      ctx.fillStyle = isDep ? '#f5b82e' : '#32d4ff';
      ctx.fillRect(0, y, 5, rowH - 2);
    }

    const midY = y + rowH * 0.5;
    // Scheduled Time
    ctx.fillStyle = '#eef4fc';
    ctx.font = '800 22px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(r.time, 22, midY);

    // Airline Color Badge + Flight Code
    ctx.fillStyle = r.airlineColor;
    ctx.fillRect(116, y + 8, 42, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(r.airlineCode, 137, midY);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 22px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(r.flightCode, 166, midY);

    // City
    ctx.fillStyle = '#dce8f8';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(r.city, 274, midY, 306);

    // Gate Badge
    ctx.fillStyle = '#f8d25a';
    ctx.font = '900 23px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(r.gate, 596, midY);

    // Belt (on Arrivals board)
    if (!isDep) {
      ctx.fillStyle = r.belt.startsWith('BELT') ? '#56e3ff' : '#7b8fa8';
      ctx.font = '800 18px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(r.belt, 682, midY);
    }

    // Live Status Pill (with subtle blink pulse on active boarding / deplaning / final call!)
    const pillX = isDep ? 700 : 778;
    const pillW = W - pillX - 16;
    const colors = accentHex(r.accent);
    const dimBlink = r.blinking && !blinkOn;
    ctx.fillStyle = dimBlink ? '#141e2c' : colors.bg;
    ctx.fillRect(pillX, y + 6, pillW, 28);
    ctx.fillStyle = dimBlink ? '#dce6f4' : colors.fg;
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(r.status, pillX + pillW * 0.5, midY, pillW - 12);
  }

  board.texture.needsUpdate = true;
}

/**
 * Renders a crisp Airline Gate Podium Display (512×320) mounted directly on Gates A1, A2 & B1!
 */
function renderGatePodiumDisplay(
  board: CanvasBoard,
  disp: GatePodiumDisplayState,
  clockStr: string,
  blinkOn: boolean,
): void {
  const key = `${disp.gateLabel}|${disp.flightCode}|${disp.statusLabel}|${disp.zoneLabel}|${clockStr}|${disp.blinking && blinkOn ? 1 : 0}`;
  if (key === board.lastKey) return;
  board.lastKey = key;

  const { ctx, canvas } = board;
  const W = canvas.width;
  const H = canvas.height;
  const colors = accentHex(disp.accent);

  ctx.fillStyle = '#091526';
  ctx.fillRect(0, 0, W, H);

  // Top header with Gate number & local time
  ctx.fillStyle = '#102642';
  ctx.fillRect(0, 0, W, 74);
  ctx.fillStyle = disp.airlineColor;
  ctx.fillRect(0, 0, 14, 74);

  ctx.fillStyle = '#ffcf48';
  ctx.font = '900 42px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(disp.gateLabel, 28, 39);

  ctx.fillStyle = '#b9cce4';
  ctx.font = '800 24px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(clockStr, W - 20, 39);

  // Flight number + Destination/Origin
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(disp.flightCode, 26, 120);

  ctx.fillStyle = '#8fa9c8';
  ctx.font = '800 24px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`SCHED ${disp.schedTime}`, W - 20, 120);

  ctx.fillStyle = '#e5f0ff';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(disp.city, 26, 166, W - 46);

  // Big High-Visibility Status Banner (NOW BOARDING / FINAL CALL / DEPLANING / STANDBY)
  const dimBlink = disp.blinking && !blinkOn;
  ctx.fillStyle = dimBlink ? '#162436' : colors.bg;
  ctx.fillRect(20, 198, W - 40, 62);
  ctx.strokeStyle = colors.fg;
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 198, W - 40, 62);

  ctx.fillStyle = dimBlink ? '#ffffff' : colors.fg;
  ctx.font = '900 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(disp.statusLabel, W * 0.5, 230, W - 56);

  // Boarding Zone / Baggage Belt sub-line
  ctx.fillStyle = '#c8d8ec';
  ctx.font = '800 21px system-ui, sans-serif';
  ctx.fillText(disp.zoneLabel, W * 0.5, 288, W - 36);

  board.texture.needsUpdate = true;
}

type PassengerRole =
  | 'deplaner_brisk'
  | 'deplaner_linger'
  | 'deplaner_couple'
  | 'gate_lice'
  | 'boarder_queue'
  | 'late_sprinter';

interface LiveGatePassenger {
  gateIdx: number;
  slotIdx: number;
  role: PassengerRole;
  root: THREE.Group;
  avatarRoot: THREE.Object3D;
  rig: HumanRigController;
  personality: PersonPersonalityProfile;
  bag: THREE.Group | null;
  /** Individual deterministic personality/jitter parameters for genuinely messy real-life motion! */
  speedMul: number;
  lateralJitter: number;
  phaseOffset: number;
  loungeX: number;
  loungeZ: number;
  coupleOffsetX: number;
  /** Time pause in front of the optical scanner / stopping to check phone right out of the jetway. */
  lingerBias: number;
}

export interface AirportTerminalLiveSystem {
  floor0Group: THREE.Group;
  floor1Group: THREE.Group;
  attachProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  attachNpcs: (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  update: (elapsed: number, dt: number, showFloor0: boolean, showFloor1: boolean) => void;
  getDynamicSolidCircles: () => readonly { x: number; z: number; radius: number }[];
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Real-Time Terminal Flight Information Screens (8 FIDS Banks + 3 Gate Podium Monitors)
 * AND Messy, Real-Life Level 2 Passenger Deplaning & Boarding Crowds synced 1:1 with `airportSimulation.ts`!
 */
export function createAirportTerminalLiveSystem(floor1Y: number): AirportTerminalLiveSystem {
  const floor0Group = new THREE.Group();
  const floor1Group = new THREE.Group();

  // Shared live FIDS CanvasTextures (1 for Departures, 1 for Arrivals — automatically updates all 8 FIDS banks!)
  const depBoard = makeCanvasBoard(1024, 440);
  const arrBoard = makeCanvasBoard(1024, 440);
  const depMat = new THREE.MeshBasicMaterial({ map: depBoard.texture });
  const arrMat = new THREE.MeshBasicMaterial({ map: arrBoard.texture });

  // Mount crisp dual-sided FIDS screens directly over every `airport_fids_board` cabinet on Floors 0 & 1!
  const fidsScreenGeo = new THREE.PlaneGeometry(4.12, 1.66);
  for (const fp of FIDS_PLACEMENTS) {
    const holder = new THREE.Group();
    const baseY = fp.floor === 1 ? floor1Y : 0;
    holder.position.set(fp.x, baseY, fp.z);
    holder.rotation.y = fp.rotY;
    holder.scale.setScalar(fp.scale);

    const frontMesh = new THREE.Mesh(fidsScreenGeo, fp.frontKind === 'departures' ? depMat : arrMat);
    frontMesh.position.set(0, 2.05, 0.185);
    const backMesh = new THREE.Mesh(fidsScreenGeo, fp.backKind === 'departures' ? depMat : arrMat);
    backMesh.position.set(0, 2.05, -0.185);
    backMesh.rotation.y = Math.PI;
    holder.add(frontMesh, backMesh);

    if (fp.floor === 0) floor0Group.add(holder);
    else floor1Group.add(holder);
  }

  // Mount 3 Dual-Sided Live Gate Podium Boarding Monitors directly onto Gates A1, A2 & B1 (`airport_gate_podium.glb`)!
  // Note: `GateTotem` sits at Three.js local Z = +0.38 (thickness 0.18 -> faces at +0.47 & +0.29),
  // so mounting at +0.485 (facing +Z lounge) and +0.265 (facing -Z jetbridge) makes the live screen
  // clearly visible from EVERY approach angle!
  const podiumBoards: CanvasBoard[] = [];
  const podiumGeo = new THREE.PlaneGeometry(1.54, 0.96);
  for (const gz of GATE_ZONES) {
    const pb = makeCanvasBoard(512, 320);
    podiumBoards.push(pb);
    const holder = new THREE.Group();
    holder.position.set(gz.podiumX, floor1Y, gz.podiumZ);
    holder.scale.setScalar(gz.podiumScale);
    const mat = new THREE.MeshBasicMaterial({ map: pb.texture });
    const screenLounge = new THREE.Mesh(podiumGeo, mat);
    screenLounge.position.set(0, 2.15, 0.485);
    const screenJetway = new THREE.Mesh(podiumGeo, mat);
    screenJetway.position.set(0, 2.15, 0.265);
    screenJetway.rotation.y = Math.PI;
    holder.add(screenLounge, screenJetway);
    floor1Group.add(holder);
  }

  // Pool of 36 messy real-life Level 2 Gate Passengers (12 per gate: A1, A2, B1!)
  const passengers: LiveGatePassenger[] = [];
  const solidCircles: { x: number; z: number; radius: number }[] = [];
  let loadedPropsMap: Map<InteriorPropKind, THREE.Group> | null = null;

  const attachProps = (propsMap: Map<InteriorPropKind, THREE.Group>) => {
    loadedPropsMap = propsMap;
    // Attach varied rolling carry-ons to any already-spawned passengers
    for (const p of passengers) {
      if (p.bag) continue;
      if (p.slotIdx % 5 === 4) continue; // ~20% travel light without a rolling suitcase (realistic!)
      const bag = createVariedLuggageMesh(propsMap, `gate-${p.gateIdx}-pax-${p.slotIdx}`, true);
      if (bag) {
        p.root.add(bag);
        p.bag = bag;
      }
    }
  };

  const roleSchedule: readonly PassengerRole[] = [
    'deplaner_brisk',
    'deplaner_couple',
    'deplaner_couple',
    'deplaner_linger',
    'deplaner_brisk',
    'gate_lice',
    'gate_lice',
    'boarder_queue',
    'boarder_queue',
    'boarder_queue',
    'late_sprinter',
    'late_sprinter',
  ];

  const attachNpcs = (
    clonePedestrian: (variantIndex: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => {
    const contactShadowGeo = new THREE.PlaneGeometry(0.92, 0.92);
    contactShadowGeo.rotateX(-Math.PI * 0.5);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (let gi = 0; gi < GATE_ZONES.length; gi++) {
      const gz = GATE_ZONES[gi];
      for (let si = 0; si < roleSchedule.length; si++) {
        // 2 real kids per gate (6 across Gates A1/A2/B1!): one traveling beside parent (`si===2`) & one boarding (`si===8`)!
        const isKid = si === 2 || si === 8;
        const kidKind: NpcUniformKind | undefined = isKid ? 'kid' : undefined;
        const variant = isKid ? gi * 13 + si * 5 : gi * 17 + si * 7 + 1;
        const cloned = clonePedestrian(variant, kidKind);
        if (!cloned) continue;
        cloned.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
          }
        });
        const seed = gi * 31 + si * 7 + 3;
        const role = roleSchedule[si];
        const baseP = createPersonPersonality(seed + 101);
        const personality: PersonPersonalityProfile = isKid
          ? { ...baseP, kind: 'curious_tourist', heightScale: 1.0 }
          : baseP;

        const pRoot = new THREE.Group();
        if (!isKid) {
          cloned.scene.scale.setScalar(personality.heightScale);
        }
        pRoot.add(cloned.scene);
        const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
        contactShadow.position.y = 0.014;
        pRoot.add(contactShadow);
        pRoot.visible = false;

        let bag: THREE.Group | null = null;
        if (loadedPropsMap && !isKid && si % 5 !== 4) {
          bag = createVariedLuggageMesh(loadedPropsMap, `gate-${gi}-pax-${si}`, true);
          if (bag) pRoot.add(bag);
        }

        const rig = createHumanRigController(cloned.scene, cloned.animations, personality.walkClip);
        rig.update(0.016, 0, false, true, (gi * 12 + si) * 0.73);
        floor1Group.add(pRoot);

        // Clumpy, organic scatter coordinates in the gate lounge (NOT a neat grid!)
        const rx = hash01(seed + 1);
        const rz = hash01(seed + 2);
        const loungeX = gz.loungeMinX + rx * (gz.loungeMaxX - gz.loungeMinX);
        const loungeZ = gz.loungeMinZ + rz * (gz.loungeMaxZ - gz.loungeMinZ);

        passengers.push({
          gateIdx: gi,
          slotIdx: si,
          role,
          root: pRoot,
          avatarRoot: cloned.scene,
          rig,
          personality,
          bag,
          speedMul: personality.speedMul,
          lateralJitter: (hash01(seed + 4) - 0.5) * 1.45,
          phaseOffset: hash01(seed + 5),
          loungeX,
          loungeZ,
          coupleOffsetX: role === 'deplaner_couple' ? (si % 2 === 0 ? -0.46 : 0.46) : 0,
          lingerBias: hash01(seed + 6),
        });
      }
    }
    update(0, 0.016, true, true);
  };

  const faceDir = (dx: number, dz: number) => Math.atan2(-dx, -dz);

  const updateGatePassenger = (
    p: LiveGatePassenger,
    gz: GateZoneSpec,
    gate: GateRuntimeState,
    elapsed: number,
    safeDt: number,
  ) => {
    const seed = p.gateIdx * 17 + p.slotIdx;
    const isDeplaning = gate.phase === 'ARRIVAL_DEPLANING';
    const isBoarding = gate.phase === 'DEPARTURE_BOARDING' && gate.boardingSubPhase !== 'GATE_CLOSED';
    const isFinalCall = gate.boardingSubPhase === 'FINAL_CALL';
    const isGathering = gate.boardingSubPhase === 'GATHERING' || gate.phase === 'CAROUSEL_WIND_DOWN';

    // ── 1. MESSY DEPLANING WAVE (Plane just docked — passengers pouring OUT of jetbridge!) ──
    if (isDeplaning) {
      if (p.role === 'late_sprinter') {
        // Not boarding yet; hidden during deplaning
        p.root.visible = false;
        return;
      }
      if (p.role === 'gate_lice' && p.slotIdx % 2 === 0) {
        // A couple of early waiting passengers already lingering near seating watching deplaners pour out!
        p.root.visible = true;
        p.root.position.set(p.loungeX, floor1Y, p.loungeZ);
        p.root.rotation.y = faceDir(gz.jetwayX - p.loungeX, gz.jetwayZ - p.loungeZ) + Math.sin(elapsed * 0.9 + seed) * 0.25;
        p.rig.update(safeDt, 0, false, true, elapsed + seed);
        applyPersonMannerismPose(p.avatarRoot, p.personality, false, elapsed + seed, Boolean(p.bag));
        if (p.bag) applyLuggagePullPose(p.avatarRoot, p.bag, false, elapsed + seed, false);
        return;
      }

      // Clumpy uneven deplaning bursts from Jetbridge Door (z=-47.4) -> weaving past podium -> Concourse/Food Court!
      // Couples share nearly the same wave phase so they walk side-by-side out of the jetway!
      const baseOff = p.role === 'deplaner_couple' ? 0.16 : p.phaseOffset;
      const cycleDur = 19.0 / p.speedMul;
      const raw = ((elapsed / cycleDur) + baseOff) % 1.0;

      // Waypoints: Jetbridge mouth -> messy bottleneck outside podium -> concourse corridor!
      const startX = gz.jetwayX + p.coupleOffsetX + (p.role === 'deplaner_couple' ? 0 : p.lateralJitter * 0.25);
      const startZ = gz.jetwayZ;
      const midX = gz.jetwayX + p.coupleOffsetX + p.lateralJitter * 1.15;
      const midZ = -40.2 + p.lingerBias * 2.4;
      const endX = gz.concourseX + p.lateralJitter * 2.6 + p.coupleOffsetX;
      const endZ = gz.concourseZ;

      // Phone-checker lingers/stalls right outside the jetbridge doorway holding up traffic just like real life!
      let px: number;
      let pz: number;
      let dx = 0;
      let dz = 1;
      let walking = true;

      if (p.role === 'deplaner_linger' && raw > 0.24 && raw < 0.44) {
        px = midX;
        pz = midZ;
        walking = false;
        p.root.visible = true;
        p.root.position.set(px, floor1Y, pz);
        p.root.rotation.y = Math.sin(elapsed * 1.2 + seed) * 0.55; // Looking around at gate signs & phone!
        p.rig.update(safeDt, 0, false, true, elapsed + seed);
        applyPersonMannerismPose(p.avatarRoot, p.personality, false, elapsed + seed, Boolean(p.bag));
        if (p.bag) applyLuggagePullPose(p.avatarRoot, p.bag, false, elapsed + seed, false);
        return;
      }

      const effRaw =
        p.role === 'deplaner_linger'
          ? raw <= 0.24
            ? (raw / 0.24) * 0.35
            : 0.35 + ((raw - 0.44) / 0.56) * 0.65
          : raw;

      if (effRaw < 0.35) {
        const u = effRaw / 0.35;
        px = startX + (midX - startX) * u;
        pz = startZ + (midZ - startZ) * u;
        dx = midX - startX;
        dz = midZ - startZ;
      } else {
        const u = (effRaw - 0.35) / 0.65;
        const weave = Math.sin(u * Math.PI * 2 + seed) * 0.55;
        px = midX + (endX - midX) * u + weave;
        pz = midZ + (endZ - midZ) * u;
        dx = endX - midX + Math.cos(u * Math.PI * 2 + seed) * 0.4;
        dz = endZ - midZ;
      }

      p.root.visible = true;
      p.root.position.set(px, floor1Y, pz);
      p.root.rotation.y = faceDir(dx, dz);
      p.rig.update(safeDt, walking ? 1.85 * p.speedMul : 0, false, true, elapsed + seed);
      applyPersonMannerismPose(p.avatarRoot, p.personality, walking, elapsed + seed, Boolean(p.bag));
      if (p.bag) applyLuggagePullPose(p.avatarRoot, p.bag, walking, elapsed + seed, false);
      return;
    }

    // ── 2. MESSY REAL BOARDING QUEUE + GATE LICE + FRANTIC FINAL-CALL SPRINTERS! ──
    if (isBoarding) {
      if (p.role === 'late_sprinter') {
        // Late sprinters dash frantically from the Food Court / Coffee Bar straight to the gate during MAIN_CABIN & FINAL_CALL!
        if (!isFinalCall && gate.boardingSubPhase !== 'MAIN_CABIN') {
          p.root.visible = false;
          return;
        }
        const sprintCycle = 11.5;
        const sp = ((elapsed / sprintCycle) + p.phaseOffset) % 1.0;
        const sStartX = gz.concourseX + (p.slotIdx % 2 === 0 ? -4.0 : 4.0);
        const sStartZ = -21.5;
        const scanX = gz.podiumX + 1.55;
        const scanZ = gz.podiumZ + 1.1;
        let px: number;
        let pz: number;
        let dx: number;
        let dz: number;
        let spd = 4.4;
        let running = true;

        if (sp < 0.68) {
          // Full jog/sprint weaving around stanchions toward the Gate Podium!
          const u = sp / 0.68;
          const dodge = Math.sin(u * Math.PI * 3 + seed) * 0.75;
          px = sStartX + (scanX - sStartX) * u + dodge;
          pz = sStartZ + (scanZ - sStartZ) * u;
          dx = scanX - sStartX;
          dz = scanZ - sStartZ;
        } else if (sp < 0.78) {
          // Quick breathless boarding-pass scan at the podium!
          px = scanX;
          pz = scanZ;
          dx = gz.podiumX - scanX;
          dz = gz.podiumZ - scanZ;
          spd = 0;
          running = false;
        } else {
          // Hustle straight through the Jetbridge doorway!
          const u = (sp - 0.78) / 0.22;
          px = scanX + (gz.jetwayX - scanX) * u;
          pz = scanZ + (gz.jetwayZ - scanZ) * u;
          dx = gz.jetwayX - scanX;
          dz = gz.jetwayZ - scanZ;
          spd = 3.2;
        }
        p.root.visible = true;
        p.root.position.set(px, floor1Y, pz);
        p.root.rotation.y = faceDir(dx, dz);
        p.rig.update(safeDt, spd, running && spd > 3.6, true, elapsed + seed);
        if (p.bag) applyLuggagePullPose(p.avatarRoot, p.bag, spd > 0.2, elapsed + seed, false);
        return;
      }

      if (p.role === 'gate_lice' && !isFinalCall) {
        // Passengers still clustering loosely around the stanchions waiting for their zone to be called!
        const swayX = Math.sin(elapsed * 0.55 + seed) * 0.22;
        const swayZ = Math.cos(elapsed * 0.45 + seed * 1.3) * 0.18;
        const gx = gz.podiumX + (p.slotIdx % 2 === 0 ? -2.8 : 3.2) + p.lateralJitter * 1.1 + swayX;
        const gzPos = gz.podiumZ + 4.4 + p.lingerBias * 2.6 + swayZ;
        p.root.visible = true;
        p.root.position.set(gx, floor1Y, gzPos);
        p.root.rotation.y = faceDir(gz.podiumX - gx, gz.podiumZ - gzPos) + Math.sin(elapsed * 0.9 + seed) * 0.22;
        p.rig.update(safeDt, 0, false, true, elapsed + seed);
        applyPersonMannerismPose(p.avatarRoot, p.personality, false, elapsed + seed, Boolean(p.bag));
        if (p.bag) applyLuggagePullPose(p.avatarRoot, p.bag, false, elapsed + seed, false);
        return;
      }

      // Messy staggered boarding queue funneling past the Gate Podium optical scanner -> Jetbridge doorway!
      const qCycle = 22.0 / (0.88 + p.lingerBias * 0.24);
      const q = ((elapsed / qCycle) + p.phaseOffset) % 1.0;

      // Start scattered in the lounge/queue -> jagged line behind podium -> pause to scan pass -> walk down jetway!
      const qBackX = gz.podiumX + 2.2 + p.lateralJitter * 1.4;
      const qBackZ = gz.podiumZ + 7.6 + p.lingerBias * 2.2;
      const scanX = gz.podiumX + 1.42 + p.coupleOffsetX * 0.4;
      const scanZ = gz.podiumZ + 0.85;

      let px: number;
      let pz: number;
      let dx = 0;
      let dz = -1;
      let speed = 1.45;

      if (q < 0.58) {
        // Shuffle forward through the messy staggered boarding queue (brief stop-and-go steps like a real line!)
        const u = q / 0.58;
        const stopGo = Math.sin(u * Math.PI * 6 + seed);
        const shuffleU = Math.max(0, Math.min(1, u + stopGo * 0.015));
        const jaggedX = Math.sin(u * Math.PI * 3 + seed * 2) * 0.36;
        px = qBackX + (scanX - qBackX) * shuffleU + jaggedX;
        pz = qBackZ + (scanZ - qBackZ) * shuffleU;
        dx = scanX - qBackX;
        dz = scanZ - qBackZ;
        speed = stopGo > -0.35 ? 1.25 : 0; // Realistic stop-and-go queue rhythm!
      } else if (q < 0.72) {
        // Pause at the podium scanner scanning boarding pass with gate agent!
        px = scanX;
        pz = scanZ;
        dx = gz.podiumX - scanX;
        dz = gz.podiumZ - scanZ;
        speed = 0;
      } else {
        // Walk past podium into the Jetbridge rotunda doorway (z = -47.4)!
        const u = (q - 0.72) / 0.28;
        px = scanX + (gz.jetwayX - scanX) * u;
        pz = scanZ + (gz.jetwayZ - scanZ) * u;
        dx = gz.jetwayX - scanX;
        dz = gz.jetwayZ - scanZ;
        speed = 2.05 * p.speedMul;
      }

      p.root.visible = true;
      p.root.position.set(px, floor1Y, pz);
      p.root.rotation.y = faceDir(dx, dz);
      p.rig.update(safeDt, speed, false, true, elapsed + seed);
      applyPersonMannerismPose(p.avatarRoot, p.personality, speed > 0.2, elapsed + seed, Boolean(p.bag));
      if (p.bag) applyLuggagePullPose(p.avatarRoot, p.bag, speed > 0.2, elapsed + seed, false);
      return;
    }

    // ── 3. PRE-BOARDING "GATE LICE" GATHERING & TURNAROUND MILLING ──
    if (isGathering || (gate.phase === 'CAROUSEL_DELIVERY' && p.slotIdx < 6)) {
      if (p.role === 'late_sprinter') {
        p.root.visible = false;
        return;
      }
      // Show ~5–9 passengers milling around the gate area checking the podium display & phones before boarding!
      const showCount = isGathering ? 9 : 4;
      if (p.slotIdx >= showCount) {
        p.root.visible = false;
        return;
      }
      const wanderX = Math.sin(elapsed * 0.35 + seed) * 0.35;
      const wanderZ = Math.cos(elapsed * 0.28 + seed * 1.5) * 0.30;
      const px = p.loungeX + wanderX;
      const pz = p.loungeZ + wanderZ;
      p.root.visible = true;
      p.root.position.set(px, floor1Y, pz);
      p.root.rotation.y = faceDir(gz.podiumX - px, gz.podiumZ - pz) + Math.sin(elapsed * 0.7 + seed) * 0.35;
      p.rig.update(safeDt, 0, false, true, elapsed + seed);
      applyPersonMannerismPose(p.avatarRoot, p.personality, false, elapsed + seed, Boolean(p.bag));
      if (p.bag) applyLuggagePullPose(p.avatarRoot, p.bag, false, elapsed + seed, false);
      return;
    }

    // ── 4. QUIET STANDBY / POST-DEPARTURE LULL (Only 1-2 calm early travelers in lounge!) ──
    if (p.slotIdx < 2 && gate.phase !== 'QUIET_STANDBY') {
      p.root.visible = true;
      p.root.position.set(p.loungeX, floor1Y, p.loungeZ);
      p.root.rotation.y = faceDir(gz.podiumX - p.loungeX, gz.podiumZ - p.loungeZ);
      p.rig.update(safeDt, 0, false, true, elapsed + seed);
      applyPersonMannerismPose(p.avatarRoot, p.personality, false, elapsed + seed, Boolean(p.bag));
      if (p.bag) applyLuggagePullPose(p.avatarRoot, p.bag, false, elapsed + seed, false);
    } else {
      p.root.visible = false;
    }
  };

  const update = (elapsed: number, dt: number, showFloor0: boolean, showFloor1: boolean) => {
    floor0Group.visible = showFloor0;
    floor1Group.visible = showFloor1;
    solidCircles.length = 0;
    if (!showFloor0 && !showFloor1) return;

    const safeDt = Math.min(0.05, Math.max(0.004, dt));
    const sim = evaluateAirportSimulation(elapsed);
    const blinkOn = Math.floor(elapsed * 1.4) % 2 === 0;

    // 1. Redraw shared Live Departures & Arrivals FIDS Screens (only when state/minute/blink changes!)
    renderFidsBoard(depBoard, 'departures', sim.simClockStr, sim.departuresBoard, blinkOn);
    renderFidsBoard(arrBoard, 'arrivals', sim.simClockStr, sim.arrivalsBoard, blinkOn);

    // 2. Redraw Floor 1 Gate Podium Boarding Monitors & animate messy live Gate Crowds!
    if (showFloor1) {
      for (let gi = 0; gi < GATE_ZONES.length; gi++) {
        const gateSim = sim.gates[gi];
        if (!gateSim) continue;
        renderGatePodiumDisplay(podiumBoards[gi], gateSim.podiumDisplay, sim.simClockStr, blinkOn);
      }
      for (let i = 0; i < passengers.length; i++) {
        const p = passengers[i];
        const gz = GATE_ZONES[p.gateIdx];
        const gateSim = sim.gates[p.gateIdx];
        if (!gz || !gateSim) continue;
        updateGatePassenger(p, gz, gateSim, elapsed, safeDt);
        if (p.root.visible) {
          solidCircles.push({ x: p.root.position.x, z: p.root.position.z, radius: 0.34 });
        }
      }
    }
  };

  return { floor0Group, floor1Group, attachProps, attachNpcs, update, getDynamicSolidCircles: () => solidCircles };
}
