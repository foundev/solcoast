import * as THREE from 'three';
import type { OceanQuality, ReflectionsQuality, ShadowQuality } from '../systems/graphicsSettings';
import { AIRFIELD_LAYOUT, PORT_YARD_BLOCK_RECTS } from '../world/cityData';
import { INTERIORS, INTERIOR_ORIGIN_Y, interiorLocalToWorld } from '../world/interiors';
import type { BuildingSpec, CityBlueprint } from '../world/types';
import type { Plot } from './facade';
import { buildShrub } from './garden';
import { type AlarmState, raiseEstates } from './estates';
import { type Breakable, furnish } from './furnish';
import { Cells, areaAt, groundAt, layGround } from './ground';
import { raiseDocks } from './docks';
import { raiseOutposts } from './outposts';
import { raiseAirfield } from './airfield';
import { createAirfieldLife } from './airfieldLife';
import { plantParks } from './parks';
import { paveSquares } from './squares';
import { type Footprint, Planting, plantInto } from './plants';
import { type Billing, buildArenaHall, createMarquee, raiseArenaGrounds } from './arenaOutside';
import { buildAnnex, buildControlTower, buildFuelFarm, buildLighthouse, buildVenue, venueWalls } from './landmarks';
import { createParkedCars } from './parkedCars';
import { streetLamp } from './lampPool';
import type { Kits } from './meshKit';
import type { RoomLight } from './rooms';
import { buildTree } from './neighborhoods';
import { createSea } from './sea';
import { buildLamp } from './street';
import { meshesOf } from './surfaces';

export interface CityGraphicsOptions {
  oceanQuality: OceanQuality;
  shadows: ShadowQuality;
  reflections: ReflectionsQuality;
  buildingScale: number;
  buildingDetailDist: number;
  propScale: number;
  palmTrees: boolean;
  streetProps: boolean;
  fountainsAndBirds: boolean;
}

export interface CityScene {
  root: THREE.Group;
  streetLamps: readonly RoomLight[];
  applyGraphicsOptions(options: CityGraphicsOptions): void;
  /** Picks how much of each square to draw from where the player is. */
  update(elapsed: number, x: number, z: number, y?: number): void;
  /** Fills or empties the arena's car parks and changes the big screens. */
  setArenaNight(full: boolean, billing: Billing): void;
  /** Swaps an intact street prop for its wreck. */
  markPropBroken(kind: Breakable, index: number, x: number, y: number, z: number, yaw: number, nx?: number, nz?: number): void;
  setPrecinctGateOpen(open: boolean): void;
  setEstateDoorOpen(id: string, open: boolean): void;
  setEstateLootVisible(id: string, visible: boolean): void;
  setEstateAlarmState(lot: number, state: AlarmState): void;
  /** Takes away the outside of the venue the player is in; null puts it back. */
  setActiveInteriorBuilding(venueId: string | null): void;
}

/** Takes away whatever small thing stands inside the circle, by folding up its triangles. */
function clearSpot(meshes: readonly THREE.Mesh[], x: number, z: number, r: number): void {
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position') as THREE.BufferAttribute, px = (x - m.position.x) / m.scale.x, pz = (z - m.position.z) / m.scale.z, rr = (r / m.scale.x) ** 2, a = p.array, s = p.itemSize;
    let hit = false;
    for (let i = 0; i < p.count; i += 3) {
      let inside = true;
      for (let v = i; v < i + 3 && inside; v++) inside = (a[v * s] - px) ** 2 + (a[v * s + 2] - pz) ** 2 < rr;
      if (!inside) continue;
      hit = true;
      for (let v = i + 1; v < i + 3; v++) for (let c = 0; c < 3; c++) a[v * s + c] = a[i * s + c];
    }
    if (hit) p.needsUpdate = true;
  }
}

interface Square { group: THREE.Group; x: number; z: number; meshes: THREE.Mesh[]; venue: string | null }

/** The side of a building that faces the closest road. */
function frontOf(b: BuildingSpec, map: CityBlueprint): number {
  let side = 0, best = Infinity;
  for (const r of map.roads) {
    const flat = r.z1 === r.z2, lo = Math.min(flat ? r.x1 : r.z1, flat ? r.x2 : r.z2), hi = Math.max(flat ? r.x1 : r.z1, flat ? r.x2 : r.z2), at = flat ? b.x : b.z;
    if (at < lo - 6 || at > hi + 6) continue;
    const away = (flat ? r.z1 - b.z : r.x1 - b.x), gap = Math.abs(away) - (flat ? b.depth : b.width) / 2;
    if (gap > 0 && gap < best) { best = gap; side = flat ? (away > 0 ? 0 : 2) : away > 0 ? 1 : 3; }
  }
  return side;
}

/** Everything that stands on the ground, building by building. */
function* raise(cells: Cells, map: CityBlueprint, venues: Map<string, Cells>): Generator<number> {
  const used = new Map<object, number>(), venueOf = new Map<BuildingSpec, (typeof INTERIORS)[number]>();
  for (const v of INTERIORS) {
    const gap = (b: BuildingSpec) => Math.max(Math.abs(v.entranceX - b.x) - b.width / 2, Math.abs(v.entranceZ - b.z) - b.depth / 2);
    venueOf.set(map.buildings.reduce((a, b) => (gap(b) < gap(a) ? b : a)), v);
  }
  let done = 0;
  for (const b of map.buildings) {
    const venue = venueOf.get(b), own = venue ? new Cells() : cells, k = own.at(b.x, b.z), n = areaAt(b.x, b.z), y = groundAt(b.x, b.z);
    const plot: Plot = { id: `${b.id}@${Math.round(b.x)}`, x: b.x, z: b.z, y, width: b.width, depth: b.depth, height: b.height, front: 0, name: '' };
    if (b.style === 'stadium') {
      if (venue) venues.set(venue.id, own);
      buildArenaHall(k);
    } else if (venue) {
      venues.set(venue.id, own);
      const dx = venue.entranceX - b.x, dz = venue.entranceZ - b.z;
      plot.front = Math.abs(dx) - b.width / 2 > Math.abs(dz) - b.depth / 2 ? (dx > 0 ? 1 : 3) : dz > 0 ? 0 : 2;
      if (venue.id === 'airport-terminal') { plot.x = -808; plot.width = 44; plot.z = AIRFIELD_LAYOUT.terminal.centerZ; }
      buildVenue(k, venue.id, plot);
      const [wall, trim, frame] = venueWalls(venue.id);
      map.colliders.forEach((c, i) => {
        const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2, w = c.maxX - c.minX, d = c.maxZ - c.minZ;
        if (venue.id === 'airport-terminal' || Math.hypot(x - b.x, z - b.z) > 32 || w < 5.5 || d < 5.5 || w > 30 || d > 30 || (c.maxY ?? 9) < 4.9 || (c.maxY ?? 9) > 16.5) return;
        if (map.buildings.some((o) => Math.abs(o.x - x) < 1.5 && Math.abs(o.z - z) < 1.5 && Math.abs(o.width - w) < 2) || PORT_YARD_BLOCK_RECTS.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ)) return;
        buildAnnex(k, `${venue.id}${i}`, c, y, wall, trim, frame);
      });
    } else {
      plot.front = frontOf(b, map);
      const i = used.get(n) ?? 0;
      used.set(n, i + 1);
      plot.name = n.names[i % n.names.length];
      if (b.id === 'airfield-atc-tower') buildControlTower(k, plot);
      else if (b.id === 'airfield-fuel-farm') buildFuelFarm(k, plot);
      else if (b.id === 'south-pier-lighthouse') buildLighthouse(k, b.x, y, b.z, 13, 2.9, 0xf08a6b);
      else if (b.id === 'pelican-282') buildLighthouse(k, b.x, y, b.z, 23, 4.2, 0x2e5a6b);
      else {
        n.build(k, plot);
        // Footings, where the ground drops away below the floor.
        const low = Math.min(...[-1, 1].flatMap((u) => [-1, 1].map((v) => groundAt(b.x + (u * b.width) / 2, b.z + (v * b.depth) / 2))));
        if (low < y - 0.05) k.solid.box(b.x - b.width / 2 + 0.05, low - 0.5, b.z - b.depth / 2 + 0.05, b.x + b.width / 2 - 0.05, y + 0.02, b.z + b.depth / 2 - 0.05, 0xcdc3b0);
      }
    }
    if (++done % 12 === 0) yield done / map.buildings.length;
  }
}

function plant(cells: Cells, ground: Cells, map: CityBlueprint): void {
  map.palms.forEach((p, i) => { const kind = areaAt(p.x, p.z).tree.kind; buildTree(cells.at(p.x, p.z), kind === 'none' ? 'palm' : kind, `palm${i}`, p.x, groundAt(p.x, p.z), p.z); });
  map.landscape.trees.forEach((t, i) => { const kind = areaAt(t.x, t.z).tree.kind; buildTree(cells.at(t.x, t.z), kind === 'none' || (kind === 'royal' && i % 2) ? 'palm' : kind, `tree${i}`, t.x, groundAt(t.x, t.z), t.z); });
  map.landscape.shrubs.forEach((s, i) => {
    const k = cells.at(s.x, s.z), y = groundAt(s.x, s.z);
    if (s.species === 'hedge') k.solid.turned(s.x, y, s.z, 1.12, 0.8 * s.scale, 0.8, Math.abs(Math.sin(s.yaw)) < 0.5 ? 0 : 1.5708, i % 2 ? 0x4b8a4a : 0x427d44, i % 3 ? 0x67a857 : 0x5b9b50);
    else buildShrub(k, `shrub${i}`, s.x, y, s.z, 0.62 * s.scale);
  });
  for (const l of map.landscape.lawns) {
    const y0 = groundAt(l.minX, l.minZ), step = [[l.maxX, l.minZ], [l.minX, l.maxZ], [l.maxX, l.maxZ]].some(([x, z]) => Math.abs(groundAt(x, z) - y0) > 0.02) ? 1.6 : 3;
    const nx = Math.max(1, Math.round((l.maxX - l.minX) / step)), nz = Math.max(1, Math.round((l.maxZ - l.minZ) / step)), k = ground.at((l.minX + l.maxX) / 2, (l.minZ + l.maxZ) / 2).solid, n = areaAt((l.minX + l.maxX) / 2, (l.minZ + l.maxZ) / 2), px = (l.maxX - l.minX) / nx, pz = (l.maxZ - l.minZ) / nz;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = l.minX + i * px, z = l.minZ + j * pz, at = (u: number, v: number) => [u, groundAt(u, v) + 0.035, v] as const;
      k.quad(at(x, z + pz), at(x + px, z + pz), at(x + px, z), at(x, z), n.lawn, n.lawn, 9);
    }
  }
}

export async function createCity(scene: THREE.Scene, map: CityBlueprint, progress: (share: number) => Promise<void>, extra: (standing: Cells, ground: Cells) => void = () => {}): Promise<CityScene> {
  const root = new THREE.Group(), ground = new Cells(), standing = new Cells(), venues = new Map<string, Cells>(), squares: Square[] = [];
  root.name = 'city';
  const plants = new Planting();
  plantInto(plants);
  layGround(ground, map);
  await progress(0.2);
  for (const share of raise(standing, map, venues)) await progress(0.2 + share * 0.5);
  plant(standing, ground, map);
  await progress(0.75);
  const streetLamps = map.streetLights.map((l) => {
    const y = groundAt(l.x, l.z), dx = -Math.sin(l.yaw) * 1.4, dz = -Math.cos(l.yaw) * 1.4, { lamp } = areaAt(l.x, l.z);
    buildLamp(standing.at(l.x, l.z), l.x, y, l.z, dx, dz, lamp);
    return streetLamp(l.x, y, l.z, dx, dz, lamp);
  });
  const life = furnish(standing, ground, map), estates = raiseEstates(standing), outposts = raiseOutposts(standing), docks = raiseDocks(standing), parked = createParkedCars(), marquee = createMarquee(), live = [life, estates, outposts, docks, createAirfieldLife(), parked];
  plantParks(standing);
  paveSquares(ground, standing);
  raiseAirfield(ground, standing);
  raiseArenaGrounds(ground, standing);
  marquee.show({ title: 'SOL COAST ARENA', small: 'DOORS OPEN AT SIX', color: 0x1f9fb0 });
  extra(standing, ground);
  plantInto(null);
  const showPlants = plants.plant(root);
  await progress(0.85);
  const shut = (cells: Cells, casts: boolean, venue: string | null = null) => {
    for (const [key, c] of cells.all) {
      const meshes = meshesOf(c.kits as Kits, false, [c.x, c.z]), group = new THREE.Group();
      for (const m of meshes) { if (!casts) m.castShadow = false; m.updateMatrix(); m.matrixAutoUpdate = false; }
      group.name = `${casts ? 'square' : 'ground'} ${key}`;
      if (meshes.length) group.add(...meshes);
      group.matrixAutoUpdate = false;
      root.add(group);
      squares.push({ group, x: c.x, z: c.z, meshes, venue });
    }
    cells.all.clear();
  };
  shut(ground, false);
  await progress(0.92);
  shut(standing, true);
  for (const [id, cells] of venues) shut(cells, true, id);
  root.add(createSea(), marquee.root, ...live.map((l) => l.root));
  scene.add(root);

  let near = 150, scale = 1, palms = true, inside: string | null = null, rooms: Footprint[] = [], lastX = Infinity, lastZ = Infinity;
  const refresh = (x: number, z: number) => {
    lastX = x; lastZ = z;
    if (Number.isFinite(x)) showPlants(x, z, near, 1100 * scale, palms, rooms);
    for (const s of squares) {
      const d = Math.hypot(s.x - x, s.z - z), tier = d < near ? 2 : d < near * 2.2 ? 1 : 0;
      s.group.visible = d < 1250 * scale + 64 && (s.venue === null || s.venue !== inside);
      for (const m of s.meshes) {
        m.geometry.setDrawRange(0, (m.geometry.userData.tiers as number[])[tier]);
        if (m.name === 'solid' || m.name === 'leaf') m.castShadow = d < 190 && s.group.name[0] === 's';
        // Panes and lamp light are too faint to notice from afar.
        if (m.name === 'pool' || m.name === 'clear') m.visible = d < (m.name === 'pool' ? 420 : 260) * scale;
      }
    }
  };
  return {
    root,
    streetLamps,
    applyGraphicsOptions(options) {
      near = 64 + options.buildingDetailDist * 0.62;
      scale = options.buildingScale;
      palms = options.palmTrees;
      life.applyGraphicsOptions(options);
      refresh(lastX, lastZ);
    },
    update(elapsed, x, z, y = 0) {
      parked.focus(y);
      if (Math.hypot(x - lastX, z - lastZ) > 8) refresh(x, z);
      for (const l of live) l.update(elapsed, x, z);
    },
    setActiveInteriorBuilding(venueId) {
      const def = INTERIORS.find((d) => d.id === venueId);
      inside = venueId;
      rooms = (def?.rooms ?? []).map((r) => {
        const a = interiorLocalToWorld(def!, r.minX, INTERIOR_ORIGIN_Y, r.minZ, 0), b = interiorLocalToWorld(def!, r.maxX, INTERIOR_ORIGIN_Y, r.maxZ, 0);
        return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
      });
      refresh(lastX, lastZ);
    },
    setArenaNight(full, billing) { parked.setEvent(full); marquee.show(billing); },
    setPrecinctGateOpen: outposts.setGateOpen,
    setEstateDoorOpen: estates.setDoorOpen,
    setEstateLootVisible: estates.setLootVisible,
    setEstateAlarmState: estates.setAlarm,
    markPropBroken(kind, _index, x, y, z, yaw, nx = 0, nz = 1) {
      life.knockOver(kind, x, y, z, yaw, nx, nz, (cx, cz, r) => { const [ox, oz] = Cells.centre(cx, cz); for (const s of squares) if (s.x === ox && s.z === oz && s.group.name[0] === 's') clearSpot(s.meshes, cx, cz, r); });
    },
  };
}
