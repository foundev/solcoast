import type { PlayerState } from '../entities/player';
import type { TrafficCarState } from '../entities/traffic';
import type { VehicleState } from '../entities/vehicle';
import {
  AIRFIELD_BOUNDS,
  AIRFIELD_LAYOUT,
  CAUSEWAY,
  EMERALD_CAUSEWAY,
  EMERALD_CAY_BOUNDS,
  ISLAND_LINK_BRIDGE,
  JUNK_YARD,
  KEY_SOL_BOUNDS,
  MAINLAND_BOUNDS,
  NORTH_CAUSEWAY,
  PELICAN_CAUSEWAY,
  PELICAN_CAY_BOUNDS,
  PELICAN_EMERALD_BRIDGE,
  PORT_SOL_BOUNDS,
  SOUTH_PIER,
  STARLIGHT_KEY_BOUNDS,
} from '../world/cityData';
import {
  INTERIORS,
  getFloorFromPlayerY,
  getInteriorFloorLabel,
  type InteriorDef,
} from '../world/interiors';
import { CAR_PARKS, GARAGE, PLAZA, TRUCK_YARD } from '../world/arenaSite';
import type { CityBlueprint } from '../world/types';
import type { MinimapMode } from '../systems/graphicsSettings';
import { MISSIONS, type MissionManager } from '../systems/missions';
import type {
  PoliceOfficer,
  PursuitCruiser,
  PursuitHelicopter,
  PursuitPhase,
} from '../systems/pursuit';
import { CASH_STASHES, RESPRAY_BAYS } from '../systems/worldActivities';

const WORLD_MIN_X = -1140;
const WORLD_MAX_X = 650;
const WORLD_MIN_Z = -1450;
const WORLD_MAX_Z = 340;
const CACHE_SCALE = 0.45; // pixels per meter on pre-rendered static map

export class MinimapRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly size: number;
  private staticMapCanvas: HTMLCanvasElement | null = null;
  private frameSkip = 0;
  private mode: MinimapMode = 'live';

  constructor(canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.size = canvas.width;
  }

  public setMode(mode: MinimapMode): void {
    this.mode = mode;
  }

  private ensureStaticMap(blueprint: CityBlueprint): HTMLCanvasElement {
    if (this.staticMapCanvas) return this.staticMapCanvas;
    const w = Math.ceil((WORLD_MAX_X - WORLD_MIN_X) * CACHE_SCALE);
    const h = Math.ceil((WORLD_MAX_Z - WORLD_MIN_Z) * CACHE_SCALE);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    const px = (wx: number) => (wx - WORLD_MIN_X) * CACHE_SCALE;
    const pz = (wz: number) => (wz - WORLD_MIN_Z) * CACHE_SCALE;

    ctx.fillStyle = '#092438';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#1b263b';
    ctx.fillRect(
      px(MAINLAND_BOUNDS.minX),
      pz(MAINLAND_BOUNDS.minZ),
      (MAINLAND_BOUNDS.maxX - MAINLAND_BOUNDS.minX) * CACHE_SCALE,
      (MAINLAND_BOUNDS.maxZ - MAINLAND_BOUNDS.minZ) * CACHE_SCALE,
    );

    // Port Sol Cargo Terminal Peninsula
    ctx.fillStyle = '#2d3748';
    ctx.fillRect(
      px(PORT_SOL_BOUNDS.minX),
      pz(PORT_SOL_BOUNDS.minZ),
      (PORT_SOL_BOUNDS.maxX - PORT_SOL_BOUNDS.minX) * CACHE_SCALE,
      (PORT_SOL_BOUNDS.maxZ - PORT_SOL_BOUNDS.minZ) * CACHE_SCALE,
    );

    // Sol Coast International Airport (KSLC) — Coastal Turf, Apron, Parallel Taxiway Alpha, 5 Connectors, Runway 18R/36L & Commercial Gates
    ctx.fillStyle = '#254234';
    ctx.fillRect(
      px(AIRFIELD_BOUNDS.minX),
      pz(AIRFIELD_BOUNDS.minZ),
      (AIRFIELD_BOUNDS.maxX - AIRFIELD_BOUNDS.minX) * CACHE_SCALE,
      (AIRFIELD_BOUNDS.maxZ - AIRFIELD_BOUNDS.minZ) * CACHE_SCALE,
    );
    const ap = AIRFIELD_LAYOUT.apron;
    ctx.fillStyle = '#525d6d';
    ctx.fillRect(
      px(ap.minX),
      pz(ap.minZ),
      (AIRFIELD_BOUNDS.maxX - ap.minX) * CACHE_SCALE,
      (ap.maxZ - ap.minZ) * CACHE_SCALE,
    );
    const tw = AIRFIELD_LAYOUT.taxiwayAlpha;
    const rw = AIRFIELD_LAYOUT.runway;
    ctx.fillStyle = '#333b48';
    ctx.fillRect(
      px(tw.centerX - tw.width * 0.5),
      pz(tw.startZ),
      tw.width * CACHE_SCALE,
      (tw.endZ - tw.startZ) * CACHE_SCALE,
    );
    const connMinX = rw.centerX + rw.width * 0.5;
    for (const cz of AIRFIELD_LAYOUT.connectorZs) {
      ctx.fillRect(px(connMinX), pz(cz - 8.5), (ap.minX - connMinX + 4) * CACHE_SCALE, 17 * CACHE_SCALE);
    }
    ctx.fillStyle = '#1c212b';
    ctx.fillRect(
      px(rw.centerX - rw.width * 0.5),
      pz(rw.startZ - rw.blastPadLen),
      rw.width * CACHE_SCALE,
      (rw.endZ - rw.startZ + rw.blastPadLen * 2) * CACHE_SCALE,
    );
    // Highlight Grand International Terminal footprint on minimap
    const term = AIRFIELD_LAYOUT.terminal;
    ctx.fillStyle = 'rgba(195, 220, 245, 0.52)';
    ctx.fillRect(
      px(term.minX),
      pz(term.minZ),
      (term.maxX - term.minX) * CACHE_SCALE,
      (term.maxZ - term.minZ) * CACHE_SCALE,
    );
    ctx.save();
    ctx.strokeStyle = 'rgba(235, 240, 248, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(px(rw.centerX), pz(rw.startZ + 12));
    ctx.lineTo(px(rw.centerX), pz(rw.endZ - 12));
    ctx.stroke();
    ctx.setLineDash([]);
    // Commercial jetbridge indicators
    ctx.strokeStyle = '#72efdd';
    ctx.lineWidth = 2;
    for (const g of AIRFIELD_LAYOUT.commercialGates) {
      ctx.beginPath();
      ctx.moveTo(px(g.jetbridgeX), pz(g.jetbridgeZ));
      ctx.lineTo(px(g.jetbridgeX - 22), pz(g.jetbridgeZ));
      ctx.stroke();
    }
    ctx.strokeStyle = '#f2c138';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(px(AIRFIELD_LAYOUT.helipad.x), pz(AIRFIELD_LAYOUT.helipad.z), AIRFIELD_LAYOUT.helipad.radius * CACHE_SCALE, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#a98e62';
    ctx.fillRect(px(165), pz(-184), 46 * CACHE_SCALE, 376 * CACHE_SCALE);

    ctx.fillStyle = '#244b3c';
    ctx.fillRect(
      px(KEY_SOL_BOUNDS.minX),
      pz(KEY_SOL_BOUNDS.minZ),
      (KEY_SOL_BOUNDS.maxX - KEY_SOL_BOUNDS.minX) * CACHE_SCALE,
      (KEY_SOL_BOUNDS.maxZ - KEY_SOL_BOUNDS.minZ) * CACHE_SCALE,
    );
    // Starlight Key Resort Island
    ctx.fillRect(
      px(STARLIGHT_KEY_BOUNDS.minX),
      pz(STARLIGHT_KEY_BOUNDS.minZ),
      (STARLIGHT_KEY_BOUNDS.maxX - STARLIGHT_KEY_BOUNDS.minX) * CACHE_SCALE,
      (STARLIGHT_KEY_BOUNDS.maxZ - STARLIGHT_KEY_BOUNDS.minZ) * CACHE_SCALE,
    );
    // Emerald Cay Casino Resort Island
    ctx.fillRect(
      px(EMERALD_CAY_BOUNDS.minX),
      pz(EMERALD_CAY_BOUNDS.minZ),
      (EMERALD_CAY_BOUNDS.maxX - EMERALD_CAY_BOUNDS.minX) * CACHE_SCALE,
      (EMERALD_CAY_BOUNDS.maxZ - EMERALD_CAY_BOUNDS.minZ) * CACHE_SCALE,
    );
    // Pelican Reef Lighthouse Island
    ctx.fillRect(
      px(PELICAN_CAY_BOUNDS.minX),
      pz(PELICAN_CAY_BOUNDS.minZ),
      (PELICAN_CAY_BOUNDS.maxX - PELICAN_CAY_BOUNDS.minX) * CACHE_SCALE,
      (PELICAN_CAY_BOUNDS.maxZ - PELICAN_CAY_BOUNDS.minZ) * CACHE_SCALE,
    );

    // Palm Plaza, Coral Park, Grove Botanical Park, Bayview Observatory Park green squares
    ctx.fillStyle = '#235e45';
    ctx.fillRect(px(-8), pz(-8), 66 * CACHE_SCALE, 66 * CACHE_SCALE);
    ctx.fillRect(px(-368), pz(-8), 66 * CACHE_SCALE, 66 * CACHE_SCALE);
    ctx.fillRect(px(-548), pz(-98), 66 * CACHE_SCALE, 66 * CACHE_SCALE);
    ctx.fillRect(px(-188), pz(-728), 66 * CACHE_SCALE, 66 * CACHE_SCALE);
    // The arena's car parks, plaza and garage
    for (const [area, color] of [...CAR_PARKS.map((p) => [p, '#2c3445'] as const), [TRUCK_YARD, '#2c3445'], [PLAZA, '#5b5a66'], [GARAGE, '#3f6f8f']] as const) {
      ctx.fillStyle = color;
      ctx.fillRect(px(area.minX), pz(area.minZ), (area.maxX - area.minX) * CACHE_SCALE, (area.maxZ - area.minZ) * CACHE_SCALE);
    }
    // Everglade Stunt Plaza
    ctx.fillStyle = '#2c3445';
    ctx.fillRect(px(-728), pz(-278), 66 * CACHE_SCALE, 66 * CACHE_SCALE);

    ctx.fillStyle = '#8b6546';
    ctx.fillRect(
      px(SOUTH_PIER.startX),
      pz(SOUTH_PIER.centerZ - SOUTH_PIER.halfWidth),
      (SOUTH_PIER.endX - SOUTH_PIER.startX) * CACHE_SCALE,
      SOUTH_PIER.halfWidth * 2 * CACHE_SCALE,
    );

    ctx.strokeStyle = '#47556f';
    ctx.lineCap = 'square';
    for (const r of blueprint.roads) {
      ctx.lineWidth = Math.max(2, r.width * CACHE_SCALE);
      ctx.beginPath();
      ctx.moveTo(px(r.x1), pz(r.z1));
      ctx.lineTo(px(r.x2), pz(r.z2));
      ctx.stroke();
    }

    // Twin Neon Causeways & Island Link Bridge
    ctx.strokeStyle = '#53c8df';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(px(CAUSEWAY.startX), pz(CAUSEWAY.centerZ));
    ctx.lineTo(px(CAUSEWAY.endX), pz(CAUSEWAY.centerZ));
    ctx.stroke();

    ctx.strokeStyle = '#ffcf5c';
    ctx.beginPath();
    ctx.moveTo(px(NORTH_CAUSEWAY.startX), pz(NORTH_CAUSEWAY.centerZ));
    ctx.lineTo(px(NORTH_CAUSEWAY.endX), pz(NORTH_CAUSEWAY.centerZ));
    ctx.stroke();

    ctx.strokeStyle = '#ff6da3';
    ctx.beginPath();
    ctx.moveTo(px(ISLAND_LINK_BRIDGE.centerX), pz(ISLAND_LINK_BRIDGE.startZ));
    ctx.lineTo(px(ISLAND_LINK_BRIDGE.centerX), pz(ISLAND_LINK_BRIDGE.endZ));
    ctx.stroke();

    ctx.strokeStyle = '#46f7b4';
    ctx.beginPath();
    ctx.moveTo(px(EMERALD_CAUSEWAY.startX), pz(EMERALD_CAUSEWAY.centerZ));
    ctx.lineTo(px(EMERALD_CAUSEWAY.endX), pz(EMERALD_CAUSEWAY.centerZ));
    ctx.stroke();

    ctx.strokeStyle = '#ff9f43';
    ctx.beginPath();
    ctx.moveTo(px(PELICAN_CAUSEWAY.startX), pz(PELICAN_CAUSEWAY.centerZ));
    ctx.lineTo(px(PELICAN_CAUSEWAY.endX), pz(PELICAN_CAUSEWAY.centerZ));
    ctx.stroke();

    ctx.strokeStyle = '#ffcf5c';
    ctx.beginPath();
    ctx.moveTo(px(PELICAN_EMERALD_BRIDGE.centerX), pz(PELICAN_EMERALD_BRIDGE.startZ));
    ctx.lineTo(px(PELICAN_EMERALD_BRIDGE.centerX), pz(PELICAN_EMERALD_BRIDGE.endZ));
    ctx.stroke();

    ctx.fillStyle = 'rgba(130, 155, 195, 0.36)';
    for (const b of blueprint.buildings) {
      ctx.fillRect(
        px(b.x - b.width * 0.5),
        pz(b.z - b.depth * 0.5),
        b.width * CACHE_SCALE,
        b.depth * CACHE_SCALE,
      );
    }

    this.staticMapCanvas = c;
    return c;
  }

  public render(
    blueprint: CityBlueprint,
    player: PlayerState,
    vehicles: VehicleState[],
    traffic: TrafficCarState[],
    missions: MissionManager,
    activeInterior?: InteriorDef | null,
    openDoorIds?: ReadonlySet<string>,
    ownedKeycards?: ReadonlySet<string>,
    collectedStashes?: ReadonlySet<string>,
    pursuitCruisers?: readonly PursuitCruiser[],
    patrolCruisers?: readonly PursuitCruiser[],
    policeOfficers?: readonly PoliceOfficer[],
    activeTrafficCount?: number,
    pursuitMeta?: {
      heatLevel: number;
      phase: PursuitPhase;
      hasLastKnown: boolean;
      lastKnownX: number;
      lastKnownZ: number;
      helicopter?: PursuitHelicopter;
    },
    towTruckPos?: { x: number; z: number; active: boolean } | null,
  ): void {
    if (this.mode === 'off') return;
    // Throttle 2D minimap redraws (live = every 2nd frame ~30Hz, throttled = every 5th frame ~12Hz)
    const skipMod = this.mode === 'throttled' ? 5 : 2;
    this.frameSkip = (this.frameSkip + 1) % skipMod;
    if (this.frameSkip !== 0 && (this.staticMapCanvas || activeInterior)) return;

    const ctx = this.ctx;
    const s = this.size;
    const half = s * 0.5;

    // Dedicated crisp Multi-Room & Multi-Floor Interior Floorplan Minimap when inside a building!
    if (activeInterior) {
      ctx.fillStyle = '#0c101b';
      ctx.fillRect(0, 0, s, s);

      const floor = getFloorFromPlayerY(player.y, activeInterior);
      const floorRooms = activeInterior.rooms.filter((r) => (r.floor ?? 0) === floor);
      const roomsToDraw = floorRooms.length > 0 ? floorRooms : activeInterior.rooms;
      const minX = Math.min(...roomsToDraw.map((r) => r.minX));
      const maxX = Math.max(...roomsToDraw.map((r) => r.maxX));
      const minZ = Math.min(...roomsToDraw.map((r) => r.minZ));
      const maxZ = Math.max(...roomsToDraw.map((r) => r.maxZ));

      const spanX = Math.max(4, maxX - minX);
      const spanZ = Math.max(4, maxZ - minZ);
      const midX = (minX + maxX) * 0.5;
      const midZ = (minZ + maxZ) * 0.5;
      const roomScale = (s - 34) / Math.max(spanX, spanZ);
      const ix = (wx: number) => half + (wx - midX) * roomScale;
      const iz = (wz: number) => half + 7 + (wz - midZ) * roomScale;

      // 1. Each connected room on this floor shaded with its own distinct tint
      for (const room of roomsToDraw) {
        ctx.fillStyle = room.floorMapTint;
        ctx.fillRect(
          ix(room.minX),
          iz(room.minZ),
          (room.maxX - room.minX) * roomScale,
          (room.maxZ - room.minZ) * roomScale,
        );
      }

      // 2. Built-in counters & individual rotated 3D furniture OBBs on this floor
      ctx.fillStyle = 'rgba(200, 214, 238, 0.34)';
      for (const box of activeInterior.colliders) {
        if ((box.floor ?? 0) !== floor) continue;
        ctx.fillRect(
          ix(box.minX),
          iz(box.minZ),
          (box.maxX - box.minX) * roomScale,
          (box.maxZ - box.minZ) * roomScale,
        );
      }
      ctx.fillStyle = 'rgba(210, 224, 245, 0.28)';
      for (const obb of activeInterior.propColliders) {
        if ((obb.floor ?? 0) !== floor) continue;
        ctx.save();
        ctx.translate(ix(obb.cx), iz(obb.cz));
        ctx.rotate(-obb.rotY);
        ctx.fillRect(
          -obb.halfW * roomScale,
          -obb.halfD * roomScale,
          obb.halfW * 2 * roomScale,
          obb.halfD * 2 * roomScale,
        );
        ctx.restore();
      }

      // 3. Solid perimeter & interior partition walls on this floor (leaves open doorways visible!)
      ctx.fillStyle = '#7cd0ff';
      for (const wall of activeInterior.walls) {
        if ((wall.floor ?? 0) !== floor) continue;
        const wPx = Math.max(1.8, (wall.maxX - wall.minX) * roomScale);
        const hPx = Math.max(1.8, (wall.maxZ - wall.minZ) * roomScale);
        ctx.fillRect(ix(wall.minX), iz(wall.minZ), wPx, hPx);
      }

      // 3b. Interactive Hinged Room Doors (green = open, amber = unlocked/closed, crimson = locked!)
      for (const door of activeInterior.doors ?? []) {
        if ((door.floor ?? 0) !== floor) continue;
        const isOpen = openDoorIds?.has(door.id) ?? false;
        const isLocked = Boolean(
          door.occupied || (door.requiredKeycard && !ownedKeycards?.has(door.requiredKeycard)),
        );
        ctx.fillStyle = isOpen ? '#46f7b4' : isLocked ? '#ff5470' : '#ffcf5c';
        if (door.axis === 'x') {
          ctx.fillRect(ix(door.coord) - 1.5, iz(door.min), 3.0, Math.max(3, (door.max - door.min) * roomScale));
        } else {
          ctx.fillRect(ix(door.min), iz(door.coord) - 1.5, Math.max(3, (door.max - door.min) * roomScale), 3.0);
        }
      }

      // 4. Subtle room labels
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.font = 'bold 7px system-ui';
      ctx.textAlign = 'center';
      for (const room of roomsToDraw) {
        const rcx = ix((room.minX + room.maxX) * 0.5);
        const rcz = iz((room.minZ + room.maxZ) * 0.5);
        // A room too small for its label goes without, so labels never run into each other.
        if ((room.maxX - room.minX) * roomScale < ctx.measureText(room.shortLabel).width || (room.maxZ - room.minZ) * roomScale < 7) continue;
        ctx.fillText(room.shortLabel, rcx, rcz + 2);
      }

      // 5. Exit door marker (mint green, Ground Floor only)
      if (floor === 0) {
        ctx.fillStyle = '#46f7b4';
        ctx.fillRect(ix(activeInterior.exitX) - 7, iz(activeInterior.exitZ) - 3, 14, 6);
      }

      // 5b. Elevator markers on this floor (bright cyan EL badge)
      for (const elev of activeInterior.elevators ?? []) {
        if (elev.floor !== floor) continue;
        const ex = ix(elev.x);
        const ez = iz(elev.z);
        ctx.fillStyle = '#2cf3ff';
        ctx.fillRect(ex - 7, ez - 5, 14, 10);
        ctx.fillStyle = '#08121e';
        ctx.font = 'bold 7px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('EL', ex, ez + 2.5);
      }

      // 6. Indoor NPCs on this floor (gold dots)
      ctx.fillStyle = '#ffd166';
      for (const npc of activeInterior.npcs) {
        if ((npc.floor ?? 0) !== floor || npc.away) continue;
        ctx.beginPath();
        ctx.arc(ix(npc.x), iz(npc.z), 3.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6b. Active indoor mission objective target (pulsing bright amber ring!)
      const indoorTarget = missions.getCurrentTarget(activeInterior.id);
      if (indoorTarget?.isIndoorTarget && floor === 0) {
        ctx.strokeStyle = '#ffcf5c';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(ix(indoorTarget.x), iz(indoorTarget.z), 6.2, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 7. Player directional arrow
      ctx.save();
      ctx.translate(ix(player.x), iz(player.z));
      ctx.rotate(player.yaw);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.2, 4.2);
      ctx.lineTo(0, 1.8);
      ctx.lineTo(-4.2, 4.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      const floorLabel = getInteriorFloorLabel(activeInterior, floor);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = 'bold 8.5px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(
        floorLabel ? `${activeInterior.name.toUpperCase()} · ${floorLabel.toUpperCase()}` : activeInterior.name.toUpperCase(),
        half,
        12,
      );
      return;
    }

    const scale = s / 420;
    const staticCanvas = this.ensureStaticMap(blueprint);
    const px0 = player.x;
    const pz0 = player.z;
    const clipLo = -10;
    const clipHi = s + 10;

    ctx.fillStyle = '#092438';
    ctx.fillRect(0, 0, s, s);

    // Blit pre-rendered static city map in ONE fast GPU-accelerated drawImage call
    const ratio = scale / CACHE_SCALE;
    const destX = half + (WORLD_MIN_X - px0) * scale;
    const destY = half + (WORLD_MIN_Z - pz0) * scale;
    ctx.drawImage(staticCanvas, destX, destY, staticCanvas.width * ratio, staticCanvas.height * ratio);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    const trafficLim =
      activeTrafficCount !== undefined
        ? Math.min(traffic.length, Math.max(0, activeTrafficCount))
        : traffic.length;
    for (let i = 0; i < trafficLim; i++) {
      const t = traffic[i];
      const mx = half + (t.x - px0) * scale;
      const my = half + (t.z - pz0) * scale;
      if (mx < clipLo || mx > clipHi || my < clipLo || my > clipHi) continue;
      ctx.fillRect(mx - 1.5, my - 1.5, 3, 3);
    }

    for (const v of vehicles) {
      const mx = half + (v.x - px0) * scale;
      const my = half + (v.z - pz0) * scale;
      if (mx < clipLo || mx > clipHi || my < clipLo || my > clipHi) continue;
      ctx.fillStyle = v.id === player.vehicleId ? '#ffffff' : '#ff5e8e';
      ctx.beginPath();
      ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!missions.active) {
      ctx.font = '900 8px system-ui';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#090e1c';
      ctx.lineWidth = 1.2;
      for (const m of MISSIONS) {
        const mx = half + (m.startX - px0) * scale;
        const my = half + (m.startZ - pz0) * scale;
        if (mx < clipLo || mx > clipHi || my < clipLo || my > clipHi) continue;
        const done = missions.completedIds.has(m.id);
        ctx.fillStyle = done ? '#46f7b4' : '#ffcf5c';
        ctx.beginPath();
        ctx.arc(mx, my, 5.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#090e1c';
        ctx.fillText('!', mx, my + 2.8);
      }
    }

    // Enterable interior doorway markers (warm amber diamonds on minimap!)
    ctx.fillStyle = '#ffb347';
    for (const venue of INTERIORS) {
      const mx = half + (venue.entranceX - px0) * scale;
      const my = half + (venue.entranceZ - pz0) * scale;
      if (mx < clipLo || mx > clipHi || my < clipLo || my > clipHi) continue;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
      ctx.restore();
    }

    // Drive-in Respray Garages (orange squares at pad centers; nearest off-screen bay gets an edge arrow)
    let nearestBay: (typeof RESPRAY_BAYS)[number] | null = null;
    let nearestDistSq = Infinity;
    for (const bay of RESPRAY_BAYS) {
      const dSq = (bay.x - px0) ** 2 + (bay.z - pz0) ** 2;
      if (dSq < nearestDistSq) {
        nearestDistSq = dSq;
        nearestBay = bay;
      }
    }
    const resprayPulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.006);
    for (const bay of RESPRAY_BAYS) {
      const mx = half + (bay.x - px0) * scale;
      const my = half + (bay.z - pz0) * scale;
      if (mx < clipLo || mx > clipHi || my < clipLo || my > clipHi) continue;
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 + resprayPulse * 0.35})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(mx - 4.5, my - 4.5, 9, 9);
      ctx.fillStyle = '#ff8a3d';
      ctx.fillRect(mx - 3.2, my - 3.2, 6.4, 6.4);
      ctx.strokeStyle = `rgba(255, 138, 61, ${0.35 + resprayPulse * 0.4})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(mx, my, 7 + resprayPulse * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (nearestBay) {
      const nmx = half + (nearestBay.x - px0) * scale;
      const nmy = half + (nearestBay.z - pz0) * scale;
      if (nmx < clipLo || nmx > clipHi || nmy < clipLo || nmy > clipHi) {
        const ex = Math.max(10, Math.min(s - 10, nmx));
        const ey = Math.max(10, Math.min(s - 10, nmy));
        const ang = Math.atan2(nmy - half, nmx - half);
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(ang);
        ctx.fillStyle = '#ff8a3d';
        ctx.strokeStyle = '#090e1c';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(-4, -4.5);
        ctx.lineTo(-4, 4.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Everglade Junkyard marker (rust square) + live tow-truck dot while it works a job
    {
      const jx = (JUNK_YARD.fenceMinX + JUNK_YARD.fenceMaxX) * 0.5;
      const jz = (JUNK_YARD.fenceMinZ + JUNK_YARD.fenceMaxZ) * 0.5;
      const mx = half + (jx - px0) * scale;
      const my = half + (jz - pz0) * scale;
      if (mx >= clipLo && mx <= clipHi && my >= clipLo && my <= clipHi) {
        ctx.fillStyle = '#b06a35';
        ctx.fillRect(mx - 4, my - 4, 8, 8);
        ctx.strokeStyle = '#ffd9a8';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(mx - 4, my - 4, 8, 8);
      }
      if (towTruckPos && towTruckPos.active) {
        const tx = half + (towTruckPos.x - px0) * scale;
        const ty = half + (towTruckPos.z - pz0) * scale;
        if (tx >= clipLo && tx <= clipHi && ty >= clipLo && ty <= clipHi) {
          ctx.fillStyle = '#ffb020';
          ctx.beginPath();
          ctx.arc(tx, ty, 3.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#090e1c';
          ctx.stroke();
        }
      }
    }

    // Uncollected Cash Stashes (small mint green pips)
    ctx.fillStyle = '#46f7b4';
    for (const stash of CASH_STASHES) {
      if (collectedStashes?.has(stash.id)) continue;
      const mx = half + (stash.x - px0) * scale;
      const my = half + (stash.z - pz0) * scale;
      if (mx < clipLo || mx > clipHi || my < clipLo || my > clipHi) continue;
      ctx.beginPath();
      ctx.arc(mx, my, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    const wantedActive = (pursuitMeta?.heatLevel ?? 0) > 0;
    const isSearching = pursuitMeta?.phase === 'searching';
    const flash = Math.floor(performance.now() / 150) % 2 === 0;

    // Helper to draw a directional police vision cone on the radar
    const drawVisionCone = (
      mx: number,
      my: number,
      yaw: number,
      rangeMeters: number,
      halfAngle: number,
      spotted: boolean,
    ) => {
      const rPx = Math.min(rangeMeters * scale, half * 0.92);
      const centerAng = yaw - Math.PI * 0.5;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.arc(mx, my, rPx, centerAng - halfAngle, centerAng + halfAngle);
      ctx.closePath();
      ctx.fillStyle = spotted
        ? flash
          ? 'rgba(255, 42, 85, 0.24)'
          : 'rgba(44, 243, 255, 0.22)'
        : isSearching
          ? 'rgba(255, 200, 72, 0.16)'
          : 'rgba(64, 186, 255, 0.15)';
      ctx.fill();
      ctx.strokeStyle = spotted
        ? 'rgba(255, 72, 108, 0.55)'
        : isSearching
          ? 'rgba(255, 204, 82, 0.42)'
          : 'rgba(82, 199, 255, 0.34)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    };

    // Last Known Position (LKP) / 911 Crime Scene perimeter marker when police are searching or en route!
    if (
      wantedActive &&
      (isSearching || pursuitMeta?.phase === 'dispatched') &&
      pursuitMeta?.hasLastKnown
    ) {
      const lmx = half + (pursuitMeta.lastKnownX - px0) * scale;
      const lmy = half + (pursuitMeta.lastKnownZ - pz0) * scale;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.006);
      ctx.save();
      ctx.strokeStyle =
        pursuitMeta.phase === 'dispatched'
          ? `rgba(255, 168, 56, ${0.36 + pulse * 0.32})`
          : `rgba(255, 207, 92, ${0.32 + pulse * 0.28})`;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(lmx, lmy, 18 + pulse * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#ffcf5c';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(lmx - 4, lmy);
      ctx.lineTo(lmx + 4, lmy);
      ctx.moveTo(lmx, lmy - 4);
      ctx.lineTo(lmx, lmy + 4);
      ctx.stroke();
      ctx.restore();
    }

    // Ambient Beat Patrol Cruisers (cool police-blue pips + vision cone when Wanted!)
    if (patrolCruisers) {
      for (const pc of patrolCruisers) {
        if (!pc.active) continue;
        const mx = half + (pc.x - px0) * scale;
        const my = half + (pc.z - pz0) * scale;
        if (mx < -40 || mx > s + 40 || my < -40 || my > s + 40) continue;
        if (wantedActive) {
          drawVisionCone(mx, my, pc.yaw, pc.visionRange, pc.visionHalfAngle, pc.hasVisual);
        }
        ctx.fillStyle = pc.hasVisual ? (flash ? '#ff2a55' : '#2cf3ff') : '#38b6ff';
        ctx.fillRect(mx - 3, my - 3, 6, 6);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(mx - 3, my - 3, 6, 6);
      }
    }

    // Uniformed Sol Coast Police Officers on Foot (white-rimmed blue dots + vision cone when Wanted!)
    if (policeOfficers) {
      for (const off of policeOfficers) {
        if (!off.active || off.downedTimer > 0) continue;
        const mx = half + (off.x - px0) * scale;
        const my = half + (off.z - pz0) * scale;
        if (mx < -30 || mx > s + 30 || my < -30 || my > s + 30) continue;
        if (wantedActive) {
          drawVisionCone(mx, my, off.yaw, off.visionRange, off.visionHalfAngle, off.hasVisual);
        }
        ctx.fillStyle = off.hasVisual ? (flash ? '#ff2a55' : '#2cf3ff') : '#52c7ff';
        ctx.beginPath();
        ctx.arc(mx, my, 3.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#081224';
        ctx.lineWidth = 1.0;
        ctx.stroke();
      }
    }

    // Active Patrol Pursuit Cruisers (directional vision cones + flashing crimson / cyan dots!)
    if (pursuitCruisers) {
      for (const c of pursuitCruisers) {
        if (!c.active) continue;
        const mx = half + (c.x - px0) * scale;
        const my = half + (c.z - pz0) * scale;
        if (mx < -40 || mx > s + 40 || my < -40 || my > s + 40) continue;
        if (wantedActive) {
          drawVisionCone(mx, my, c.yaw, c.visionRange, c.visionHalfAngle, c.hasVisual);
        }
        ctx.strokeStyle = isSearching
          ? 'rgba(255, 207, 92, 0.45)'
          : flash
            ? 'rgba(255, 42, 85, 0.4)'
            : 'rgba(44, 243, 255, 0.4)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(mx, my, 7.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = isSearching
          ? flash
            ? '#ffcf5c'
            : '#2cf3ff'
          : flash
            ? '#ff2a55'
            : '#2cf3ff';
        ctx.beginPath();
        ctx.arc(mx, my, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5-Star SCPD Air-1 Police Helicopter (glowing searchlight pool + rotating chopper icon!)
    const heli = pursuitMeta?.helicopter;
    if (wantedActive && heli?.active) {
      const smx = half + (heli.spotX - px0) * scale;
      const smy = half + (heli.spotZ - pz0) * scale;
      const spotR = Math.max(6, heli.spotRadius * scale);
      ctx.save();
      ctx.fillStyle = heli.hasVisual ? 'rgba(255, 76, 98, 0.24)' : 'rgba(255, 244, 182, 0.20)';
      ctx.strokeStyle = heli.hasVisual ? 'rgba(255, 76, 98, 0.72)' : 'rgba(255, 236, 152, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(smx, smy, spotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const hmx = half + (heli.x - px0) * scale;
      const hmy = half + (heli.z - pz0) * scale;
      ctx.translate(hmx, hmy);
      ctx.rotate(heli.rotorAngle * 0.7);
      ctx.strokeStyle = flash ? '#ff3a66' : '#3bf4ff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-7.5, 0);
      ctx.lineTo(7.5, 0);
      ctx.moveTo(0, -7.5);
      ctx.lineTo(0, 7.5);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const target = missions.getCurrentTarget();
    if (target) {
      const tmx = half + (target.x - px0) * scale;
      const tmy = half + (target.z - pz0) * scale;
      const dx = tmx - half;
      const dy = tmy - half;
      const maxR = half - 10;
      const len = Math.hypot(dx, dy);
      const cx = len > maxR ? half + (dx / len) * maxR : tmx;
      const cy = len > maxR ? half + (dy / len) * maxR : tmy;

      ctx.strokeStyle = 'rgba(255, 207, 92, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#ffcf5c';
      ctx.beginPath();
      ctx.arc(cx, cy, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#121520';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(player.yaw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = 'bold 10px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('N', half, 12);
  }
}
