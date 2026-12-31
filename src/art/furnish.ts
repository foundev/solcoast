import * as THREE from 'three';
import { STOREFRONT_PROPS } from '../world/cityData';
import type { CityBlueprint } from '../world/types';
import { evaluateSignalPhase } from '../world/trafficSignals';
import { buildYacht } from './boats';
import { type Cells, areaAt, groundAt } from './ground';
import { buildCafeTable } from './garden';
import { type P3, newKits } from './meshKit';
import { type Tone, mix, pose, within } from './props/core';
import { type PropKind, createProp, drawProp } from './props/index';
import { billboard, nameBoard, streetSign } from './props/street';
import { SEA_LEVEL } from './sea';
import { meshesOf, model } from './surfaces';

/** Street things the player can smash. */
export type Breakable = 'hydrant' | 'bollard' | 'lounger' | 'cafe' | 'bench' | 'planter';
const REACH: Record<Breakable, number> = { hydrant: 0.42, bollard: 0.36, lounger: 1.2, cafe: 1.45, bench: 1.25, planter: 0.95 };
const MODEL: Record<Exclude<Breakable, 'cafe'>, PropKind> = { hydrant: 'prop_fire_hydrant', bollard: 'prop_bollard', lounger: 'prop_beach_lounger', bench: 'prop_park_bench', planter: 'prop_bougainvillea_planter' };

export interface StreetLife {
  root: THREE.Group;
  /** Leaves the wreck of something that was just hit; `clear` takes the intact one out of the city. */
  knockOver(kind: Breakable, x: number, y: number, z: number, yaw: number, nx: number, nz: number, clear: (x: number, z: number, r: number) => void): void;
  update(elapsed: number, x: number, z: number): void;
  applyGraphicsOptions(options: { propScale: number; streetProps: boolean; fountainsAndBirds: boolean }): void;
}

/** Takes the neighborhood's colours, with cloth in one of a few that suit it. */
const dressed = (t: Tone, i: number): Tone => ({ ...t, fabric: [t.fabric, t.accent, t.second][i % 3] });

const sit = (y: number, ground: number): number => (Math.abs(y - ground) < 0.8 ? ground : y);

/** Bike lanes and parking bays, painted on the tar. */
function paintRoads(ground: Cells, map: CityBlueprint): void {
  const white = 0xf3efe4;
  for (const l of map.bikeLanes) {
    const along = l.x1 === l.x2, x = Math.min(l.x1, l.x2), z = Math.min(l.z1, l.z2), long = Math.max(Math.abs(l.x2 - l.x1), Math.abs(l.z2 - l.z1)), n = Math.ceil(long / 4), h = l.width / 2, mx = (l.x1 + l.x2) / 2, mz = (l.z1 + l.z2) / 2;
    const k = ground.at(mx, mz).solid, area = areaAt(mx + (along ? 9 : 0), mz + (along ? 0 : 9)), lane = mix(area.street.fabric, area.tar, 0.35);
    k.drape = groundAt; k.size = 9;
    const flat = (a: number, b: number, o0: number, o1: number, y: number, c: number) => { const p = along ? [x + o0, x + o1, z + a, z + b] : [x + a, x + b, z + o0, z + o1]; k.quad([p[0], y, p[3]], [p[1], y, p[3]], [p[1], y, p[2]], [p[0], y, p[2]], c, c, 9); };
    for (let i = 0; i < n; i++) flat((i * long) / n, ((i + 1) * long) / n, -h, h, 0.03, lane);
    for (let a = 5; a < long - 4; a += 24) { for (const s of [-1, 1]) for (let j = 0; j < 8; j++) { const p = (q: number, r: number): [number, number] => [a + s * 0.52 + Math.cos((q / 8) * 6.2832) * r, Math.sin((q / 8) * 6.2832) * r]; const o = p(j, 0.36), e = p(j + 1, 0.36), f = p(j + 1, 0.28), g = p(j, 0.28), at = (v: [number, number]): P3 => (along ? [x + v[1], 0.045, z + v[0]] : [x + v[0], 0.045, z + v[1]]); if (along) k.quad(at(g), at(f), at(e), at(o), white, white, 1); else k.quad(at(o), at(e), at(f), at(g), white, white, 1); } flat(a - 0.52, a + 0.5, -0.04, 0.04, 0.045, white); flat(a - 0.05, a + 0.03, -0.04, 0.5, 0.045, white); }
    k.drape = null; k.size = 0;
  }
  for (const b of map.parkingBays) {
    const k = ground.at(b.x, b.z).solid, along = Math.abs(Math.sin(b.yaw)) < 0.5, h = b.width / 2, l = b.length / 2;
    k.drape = groundAt; k.size = 2;
    const flat = (a0: number, a1: number, o0: number, o1: number) => { const p = along ? [b.x + o0, b.x + o1, b.z + a0, b.z + a1] : [b.x + a0, b.x + a1, b.z + o0, b.z + o1]; k.quad([p[0], 0.045, p[3]], [p[1], 0.045, p[3]], [p[1], 0.045, p[2]], [p[0], 0.045, p[2]], white, white, 2); };
    for (const s of [-l, l]) flat(s - 0.05, s + 0.05, -h, h);
    k.drape = null; k.size = 0;
  }
}

/** Every bench, meter, shelter, sign and table on the map. */
export function furnish(standing: Cells, ground: Cells, map: CityBlueprint): StreetLife {
  const root = new THREE.Group();
  root.name = 'street-life';
  paintRoads(ground, map);
  const put = (kind: PropKind, p: { x: number; y: number; z: number; yaw?: number }, i: number, tone?: Tone, scale = 1) => drawProp(standing.at(p.x, p.z), kind, p.x, sit(p.y, groundAt(p.x, p.z)), p.z, p.yaw ?? 0, scale, tone ?? dressed(areaAt(p.x, p.z).street, i));
  map.benches.forEach((p, i) => put('prop_park_bench', p, i));
  map.planters.forEach((p, i) => put('prop_bougainvillea_planter', p, i));
  map.hydrants.forEach((p, i) => put('prop_fire_hydrant', p, i));
  map.loungers.forEach((p, i) => put('prop_beach_lounger', p, i));
  map.bollards.forEach((p, i) => put('prop_bollard', p, i));
  map.bikeRacks.forEach((p, i) => put('prop_bike_rack', p, i));
  map.busShelters.forEach((p, i) => put('prop_bus_shelter', p, i));
  map.parkingMeters.forEach((p, i) => put('prop_parking_meter', p, i));
  map.trashBins.forEach((p, i) => put('prop_trash_bin', p, i));
  map.terracePatios.forEach((p, i) => put('prop_terrace_patio', p, i));
  map.beachProps.forEach((p, i) => { const t = areaAt(p.x, p.z).street, cloth = [0xff6f61, 0xffc93c, 0x2fb5ac, 0xf7f3ea, 0x5b8def][i % 5]; put(p.kind === 'lifeguard' ? 'prop_lifeguard_tower' : 'prop_beach_umbrella', p, i, { ...t, accent: cloth, fabric: cloth, second: 0xffffff }); });
  map.sidewalkCafes.forEach((p, i) => { const t = areaAt(p.x, p.z).street; buildCafeTable(standing.at(p.x, p.z), p.x, sit(p.y, groundAt(p.x, p.z)), p.z, [t.accent, t.fabric, 0xffc93c][i % 3], 0xfdfbf5, i * 0.7); });
  STOREFRONT_PROPS.forEach((p, i) => {
    const y = groundAt(p.cx, p.cz), t = areaAt(p.cx, p.cz).street, at = { x: p.cx, y, z: p.cz, yaw: p.rotY };
    if (p.halfW === 0.62) buildCafeTable(standing.at(p.cx, p.cz), p.cx, y, p.cz, 0xb7472a, 0xfff3d9, 0.4);
    else if (p.halfW === 0.28) put(i % 4 < 2 ? 'potted_plant_1' : 'potted_plant_2', at, i, t, 1.15);
    else put(p.halfW === 0.4 ? 'chalkboard' : p.halfW === 0.16 ? 'prop_bollard' : p.halfW === 0.95 ? 'prop_park_bench' : 'prop_bike_rack', at, i, t);
  });
  for (const p of map.streetSigns) { const k = standing.at(p.x, p.z), n = areaAt(p.x, p.z); within(k, pose(p.x, groundAt(p.x, p.z), p.z), () => streetSign(k, p.avenueName, p.streetName, mix(n.street.accent, 0x101820, 0.42))); }
  const boards = [[0x2b1b5e, 0xff5ca8], [0x0d3b52, 0x27c4e0], [0x1c4d44, 0xffc145], [0x5b1f33, 0xff8a4c]];
  map.billboards.forEach((p, i) => { const k = standing.at(p.x, p.z); within(k, pose(p.x, groundAt(p.x, p.z), p.z, p.yaw), () => billboard(k, p.headline, p.sub, p.badge, boards[i % 4][0], boards[i % 4][1])); });
  const names = [[0x1f3f5b, 0xffe2b0, 0xff6f61], [0x6a2140, 0xffd1dc, 0xffc93c], [0x155e56, 0xfff3d9, 0xff8a4c], [0xf7f0e2, 0xe4572e, 0x2fb5ac]];
  map.marquees.forEach((p, i) => { const k = standing.at(p.x, p.z), [back, front, trim] = names[i % 4]; within(k, pose(p.x, groundAt(p.x, p.z), p.z, Math.PI / 2), () => nameBoard(k, p.title, p.sub, back, front, trim)); });

  // Traffic lights: the poles are fixed, the lit lenses are swapped as the phases change.
  const lens = new THREE.CircleGeometry(0.135, 14), back = lens.clone().rotateY(Math.PI), hide = new THREE.Matrix4().makeScale(0, 0, 0), arms: { spots: THREE.Matrix4[]; from: number }[] = [];
  const colors = { red: 0xff3b30, yellow: 0xffb300, green: 0x2fe07a }, order = ['red', 'yellow', 'green'] as const, height = [6.1, 5.75, 5.4];
  const lights = order.map((c) => [lens, back].map((g) => { const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(colors[c]).multiplyScalar(1.7) }), map.trafficSignals.length * 2); m.frustumCulled = false; m.name = `signal-${c}`; root.add(m); return m; }));
  map.trafficSignals.forEach((p, i) => {
    const y = groundAt(p.x, p.z);
    [0, -Math.PI / 2].forEach((yaw, a) => {
      drawProp(standing.at(p.x, p.z), 'prop_traffic_signal', p.x, y, p.z, yaw);
      const base = pose(p.x, y, p.z, yaw);
      arms.push({ from: i * 2 + a, spots: height.map((h) => base.clone().multiply(new THREE.Matrix4().makeTranslation(5.4, h, 0))) });
    });
  });
  const shown = new Int8Array(arms.length).fill(-1), out = new THREE.Matrix4();
  const signals = (elapsed: number) => {
    let changed = false;
    map.trafficSignals.forEach((p, i) => {
      const s = evaluateSignalPhase(elapsed, p.phaseOffset);
      [s.nsLight, s.ewLight].forEach((light, a) => {
        const n = i * 2 + a, now = order.indexOf(light);
        if (shown[n] === now) return;
        shown[n] = now; changed = true;
        order.forEach((_, c) => { for (const f of [0, 1]) lights[c][f].setMatrixAt(n, c === now ? out.copy(arms[n].spots[c]).multiply(new THREE.Matrix4().makeTranslation(0, 0, f ? -0.165 : 0.165)) : hide); });
      });
    });
    if (changed) for (const pair of lights) for (const m of pair) m.instanceMatrix.needsUpdate = true;
  };

  const yachts = map.yachts.map((y, i) => { const g = model((k) => buildYacht(k, y.length, [0xff6f61, 0x1f8fb5, 0xffc93c, 0x2fb5ac, 0x23527c][i % 5])); g.position.set(y.x, 0, y.z); g.rotation.y = y.yaw; root.add(g); return { g, low: SEA_LEVEL - (0.9 * y.length) / 14, phase: i * 1.7 }; });

  // Gulls over the beach, the pier and the marina.
  const flocks = [[205, -120, 16], [214, 20, 18], [205, 150, 15], [236, 72, 14], [-20, 224, 17], [-440, 262, 19], [330, 60, 20]], n = 21;
  const part = (make: Parameters<typeof model>[0]) => { const k = newKits(); make(k); const [m] = meshesOf(k), i = new THREE.InstancedMesh(m.geometry, m.material, n); i.frustumCulled = false; root.add(i); return i; };
  const wing = (s: number) => part((k) => {
    const panel = (x0: number, x1: number, y0: number, y1: number, f0: number, b0: number, f1: number, b1: number, color: number, top: number) => k.solid.hexa([[s * x0, y0, f0], [s * x1, y1, f1], [s * x1, y1, b1], [s * x0, y0, b0]], [[s * x0, y0 + 0.025, f0], [s * x1, y1 + 0.015, f1], [s * x1, y1 + 0.015, b1], [s * x0, y0 + 0.025, b0]], color, top);
    panel(0, 0.42, 0, 0, 0.13, -0.15, 0.1, -0.13, 0xf4f1ea, 0xcfd6da);
    panel(0.42, 0.78, 0, -0.03, 0.1, -0.13, 0.12, 0.08, 0xe6e9ea, 0x4a525a);
  });
  const body = part((k) => { k.solid.ball(0, 0, 0, 0.1, 0.09, 0.27, 0xfbf9f4, 8); k.solid.ball(0, 0.03, -0.27, 0.07, 0.07, 0.09, 0xfbf9f4, 8); k.solid.round(0, 0.0, -0.4, 0.02, 0.02, 0.03, 0xf0a52b, 5); k.solid.hexa([[-0.05, -0.01, 0.42], [0.05, -0.01, 0.42], [0.04, -0.01, 0.2], [-0.04, -0.01, 0.2]], [[-0.05, 0.01, 0.42], [0.05, 0.01, 0.42], [0.04, 0.02, 0.2], [-0.04, 0.02, 0.2]], 0xe6e9ea); }), wings = [wing(-1), wing(1)];
  const birds = [body, ...wings], tilt = new THREE.Matrix4();
  const fly = (elapsed: number) => {
    for (let i = 0; i < n; i++) {
      const [cx, cz, high] = flocks[i % flocks.length], r = 9 + ((i * 7) % 5) * 5, w = (0.16 + (i % 4) * 0.03) * (i % 2 ? 1 : -1), a = elapsed * w + i * 2.1, flap = Math.sin(elapsed * 6.5 + i) * (Math.sin(elapsed * 0.4 + i * 1.3) > -0.2 ? 0.5 : 0.08);
      const base = pose(cx + Math.sin(a) * r, high + Math.sin(elapsed * 0.5 + i) * 1.6 + (i % 3) * 2, cz + Math.cos(a) * r, a + (w > 0 ? -Math.PI / 2 : Math.PI / 2), 0, w > 0 ? 0.3 : -0.3, 1.25);
      body.setMatrixAt(i, base);
      wings.forEach((m, s) => m.setMatrixAt(i, out.copy(base).multiply(tilt.makeRotationZ((s ? 1 : -1) * flap))));
    }
    for (const b of birds) b.instanceMatrix.needsUpdate = true;
  };
  signals(0); fly(0);

  let scale = 1, props = true;
  return {
    root,
    applyGraphicsOptions(o) { scale = o.propScale; props = o.streetProps; for (const b of birds) b.visible = o.fountainsAndBirds; },
    update(elapsed, x, z) {
      signals(elapsed);
      if (body.visible) fly(elapsed);
      for (const { g, low, phase } of yachts) {
        g.visible = Math.hypot(g.position.x - x, g.position.z - z) < 620 * scale;
        g.position.y = low + Math.sin(elapsed * 0.9 + phase) * 0.09;
        g.rotation.z = Math.sin(elapsed * 0.7 + phase) * 0.012;
      }
    },
    knockOver(kind, x, y, z, yaw, nx, nz, clear) {
      clear(x, z, REACH[kind]);
      if (!props) return;
      const t = areaAt(x, z).street, l = Math.hypot(nx, nz) || 1, ux = nx / l, uz = nz / l, wreck = new THREE.Group(), lying = kind !== 'hydrant';
      wreck.add(kind === 'cafe' ? model((k) => buildCafeTable(k, 0, 0, 0, t.accent, 0xfdfbf5, 0)) : createProp(MODEL[kind], t));
      wreck.children[0].rotation.y = yaw;
      if (lying) { wreck.position.set(x + ux * 0.45, y + 0.14, z + uz * 0.45); wreck.rotation.set(1.38 * uz, 0, -1.38 * ux); wreck.scale.setScalar(0.94); }
      else { wreck.position.set(x, y, z); wreck.rotation.set(0.22 * uz, 0, -0.22 * ux); wreck.scale.set(0.92, 0.36, 0.92); }
      root.add(wreck);
    },
  };
}
