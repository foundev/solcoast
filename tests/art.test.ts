import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createCity } from '../src/art/city';
import { groundAt } from '../src/art/ground';
import { newKits } from '../src/art/meshKit';
import { neighborhoodOf } from '../src/art/neighborhoods';
import { civilianLook, createPerson } from '../src/art/people';
import { VENUE_LOOKS } from '../src/art/roomLooks';
import { buildVenueRooms } from '../src/art/rooms';
import { meshesOf } from '../src/art/surfaces';
import { createCityBlueprint, getDistrictAt } from '../src/world/cityData';
import { INTERIORS, getVisualFloorBaseY } from '../src/world/interiors';
import type { DistrictId } from '../src/world/types';

const map = createCityBlueprint();
const plotAt = (x: number, z: number, width: number, depth: number, height: number, id: string) => ({ id, x, z, y: 0, width, depth, height, front: 0, name: 'SOL' });

/** Every corner of every triangle, in world space. */
function* corners(root: THREE.Object3D): Generator<THREE.Vector3> {
  const v = new THREE.Vector3(), found: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o instanceof THREE.Mesh) found.push(o); });
  for (const m of found) {
    const p = m.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) yield v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
  }
}

describe('Neighborhoods, buildings and rooms', () => {
  it('gives every part of town its own buildings, paving and trees', () => {
    const ids: DistrictId[] = ['ocean-drive', 'downtown-biscayne', 'midtown-medical', 'neon-strip', 'coral-heights', 'wynwood-arts', 'coconut-grove', 'north-beach', 'sunset-hills', 'everglade-edge', 'north-highlands', 'bayview-heights', 'starlight-key', 'emerald-cay', 'pelican-cay', 'port-sol'];
    const areas = ids.map(neighborhoodOf);
    expect(new Set(areas.map((n) => n.build)).size, 'one kind of building each').toBe(ids.length);
    expect(new Set(areas.map((n) => n.paving.colors.join())).size, 'one paving each').toBe(ids.length);
    expect(new Set(areas.map((n) => n.ground)).size, 'one yard colour each').toBeGreaterThanOrEqual(ids.length - 1);
    expect(new Set(areas.map((n) => n.tree.kind)).size, 'kinds of street tree').toBeGreaterThanOrEqual(6);
  });

  it('never puts up the same building twice in a neighborhood', () => {
    const seen = new Map<string, string>(), copies: string[] = [], drawn = new Map<object, number>();
    for (const b of map.buildings) {
      const n = neighborhoodOf(getDistrictAt(b.x, b.z).id), many = drawn.get(n) ?? 0;
      // Landmarks and enterable venues have designs of their own.
      if (b.style === 'stadium' || /lighthouse|atc-tower|fuel-farm|pelican-282/.test(b.id) || INTERIORS.some((v) => Math.abs(v.entranceX - b.x) < b.width / 2 + 3 && Math.abs(v.entranceZ - b.z) < b.depth / 2 + 3) || many >= 10) continue;
      drawn.set(n, many + 1);
      // Same plot every time, so only the design can differ.
      const k = newKits();
      n.build(k, plotAt(0, 0, 24, 20, b.height > 20 ? 60 : 12, `${b.id}@${Math.round(b.x)}`));
      let mark = 0;
      const group = new THREE.Group();
      group.add(...meshesOf(k));
      for (const p of corners(group)) {
        mark = (Math.imul(mark, 31) + Math.round(p.x * 50) * 7 + Math.round(p.y * 50) * 13 + Math.round(p.z * 50)) | 0;
      }
      const color = meshesOf(k)[0].geometry.getAttribute('color').array;
      for (let i = 0; i < color.length; i += 97) mark = (Math.imul(mark, 31) + Math.round(color[i] * 255)) | 0;
      const key = `${n.names[0]}:${mark}`, twin = seen.get(key);
      if (twin) copies.push(`${b.id} = ${twin}`);
      else seen.set(key, b.id);
    }
    expect(seen.size + copies.length).toBeGreaterThan(90);
    expect(copies).toEqual([]);
  });

  it('builds the whole city with every building standing on its lot and nothing floating or broken', async () => {
    const scene = new THREE.Scene();
    const city = await createCity(scene, map, async () => {});
    // Tallest thing above each building's middle.
    const S = 4, top = new Map<string, number>(), key = (x: number, z: number) => `${Math.floor(x / S)},${Math.floor(z / S)}`;
    let count = 0, broken = 0;
    for (const p of corners(city.root)) {
      count++;
      if (!Number.isFinite(p.x + p.y + p.z)) { broken++; continue; }
      const k = key(p.x, p.z);
      if (p.y > (top.get(k) ?? -Infinity)) top.set(k, p.y);
    }
    expect(broken).toBe(0);
    // A corner that faces nowhere turns pixels black, and the glow around lights spreads them over the screen.
    let faceless = 0;
    city.root.traverse((o) => {
      const n = o instanceof THREE.Mesh ? (o.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined) : undefined;
      if (n) for (let i = 0; i < n.count; i++) if (Math.abs(n.getX(i)) + Math.abs(n.getY(i)) + Math.abs(n.getZ(i)) < 0.5) faceless++;
    });
    expect(faceless).toBe(0);
    expect(count).toBeGreaterThan(1_000_000);
    const missing: string[] = [];
    for (const b of map.buildings) {
      let high = -Infinity;
      for (let x = b.x - b.width / 2; x <= b.x + b.width / 2; x += S) for (let z = b.z - b.depth / 2; z <= b.z + b.depth / 2; z += S) high = Math.max(high, top.get(key(x, z)) ?? -Infinity);
      if (high < groundAt(b.x, b.z) + Math.min(3, b.height * 0.5)) missing.push(`${b.id} at ${b.x.toFixed(0)},${b.z.toFixed(0)}`);
    }
    expect(missing, 'lots with a collision box but nothing built on them').toEqual([]);
    // Stepping inside takes the outside away; stepping out puts it back.
    const shown = () => { let n = 0; city.root.traverse((o) => { if (o.visible && o.name.startsWith('square')) n++; }); return n; };
    const hotel = INTERIORS.find((v) => v.id === 'hotel-solaire')!;
    city.update(0, hotel.entranceX, hotel.entranceZ);
    const before = shown();
    city.setActiveInteriorBuilding('hotel-solaire');
    expect(shown()).toBeLessThan(before);
    city.setActiveInteriorBuilding(null);
    expect(shown()).toBe(before);
  }, 60_000);

  it('furnishes each venue in its own colours, with a floor under every room', () => {
    const looks = Object.values(VENUE_LOOKS).map((l) => JSON.stringify(l));
    expect(new Set(looks).size).toBe(INTERIORS.length);
    const down = new THREE.Raycaster();
    for (const venue of INTERIORS) {
      const rooms = buildVenueRooms(venue);
      rooms.root.updateMatrixWorld(true);
      expect(rooms.lights.length, `${venue.id} has lamps`).toBeGreaterThan(0);
      for (const room of venue.rooms) {
        const floor = room.floor ?? 0, y = getVisualFloorBaseY(floor), group = rooms.floors.get(floor);
        expect(group, `${venue.id} storey ${floor}`).toBeDefined();
        // A corner spot, clear of rugs and most furniture.
        const spot = new THREE.Vector3(room.minX + 0.35, y + 0.6, room.minZ + 0.35).applyMatrix4(rooms.root.matrixWorld);
        down.set(spot, new THREE.Vector3(0, -1, 0));
        expect(down.intersectObject(group!, true).some((h) => h.distance < 0.75), `${venue.id} ${room.id} has a floor`).toBe(true);
      }
    }
  }, 30_000);

  it('dresses 48 locals differently and gives them all working joints', () => {
    const looks = new Set(Array.from({ length: 48 }, (_, i) => JSON.stringify(civilianLook(i))));
    expect(looks.size).toBeGreaterThanOrEqual(46);
    for (let i = 0; i < 48; i += 5) {
      const { scene, animations } = createPerson(i);
      const names = new Set(animations.map((a) => a.name));
      for (const clip of ['Idle', 'Walk', 'Run', 'Jump', 'PunchLeft', 'PunchRight', 'Kick', 'Block']) expect(names.has(clip), `local ${i} ${clip}`).toBe(true);
      for (const bone of ['Hips', 'Spine2', 'Head', 'LeftForeArm', 'RightHand', 'LeftUpLeg', 'RightLeg']) expect(scene.getObjectByName(bone), `local ${i} ${bone}`).toBeDefined();
    }
  });
});
