import * as THREE from 'three';
import { type CarKits, type CarPlan, CAR_PLANS, buildCarBody, buildWheel } from './carBody';
import { type Kits, MeshKit, type P3, newKits } from './meshKit';
import { surfaces, vivid } from './surfaces';

export type CarKind = 'ferrari' | 'spyder' | 'gt' | 'ev' | 'suv' | 'taxi' | 'coupe' | 'jdm';
export type BikeKind = 'bike_cruiser' | 'bike_road' | 'bike_beach';
export type VehicleKind = CarKind | BikeKind | 'yardtruck';
export type PoliceKind = 'suv' | 'interceptor';

/** Materials the game changes while a vehicle is driven, braked or wrecked. */
export interface VehicleMaterials { paint: THREE.Material; head: THREE.Material; tail: THREE.Material; glass?: THREE.Material }

export interface VehicleModel {
  root: THREE.Group;
  /** Meshes in body colour. */
  paint: THREE.Mesh[];
  /** Parts that roll: turn them about X. */
  wheels: THREE.Object3D[];
  /** Parts that steer: turn them about Y. */
  steer: THREE.Object3D[];
  /** The driver's steering wheel: turn it about Z. */
  helm: THREE.Object3D | null;
  /** Seats and other parts that only matter close up. */
  close: THREE.Object3D[];
}

export const carPaint = (color: number) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, metalness: 0.12, clearcoat: 0.85, clearcoatRoughness: 0.07, envMapIntensity: 1.1 });
export const headLamp = () => new THREE.MeshStandardMaterial({ color: 0xf4f1e6, emissive: 0xfff0cf, emissiveIntensity: 0.4, roughness: 0.2 });
export const tailLamp = () => new THREE.MeshStandardMaterial({ color: 0xb01824, emissive: 0xff1c2c, emissiveIntensity: 0.3, roughness: 0.25 });
/** Clear enough to see the driver through. */
export const clearGlass = () => new THREE.MeshStandardMaterial({ color: 0x20343c, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.42, envMapIntensity: 1.5, depthWrite: false });

const made = new Map<string, THREE.BufferGeometry>();
/** Finished geometry, made once and shared by every copy. */
function shape(key: string, make: () => MeshKit): THREE.BufferGeometry {
  let g = made.get(key);
  if (!g) { g = make().build(undefined, true); made.set(key, g); }
  return g;
}
function mesh(g: THREE.BufferGeometry, m: THREE.Material, name: string, shadow = true): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.name = name; o.castShadow = shadow; o.receiveShadow = true;
  return o;
}
/** Every used surface of a set of kits, as meshes. */
function parts(key: string, kits: Kits, into: THREE.Object3D, glass?: THREE.Material): void {
  for (const s of ['solid', 'glass', 'glow'] as const) if (!kits[s].empty) into.add(mesh(shape(`${key}/${s}`, () => kits[s]), s === 'glass' && glass ? glass : surfaces[s], s, s === 'solid'));
}

const bodies = new Map<string, CarKits>();
function wheelSet(m: VehicleModel, key: string, r: number, w: number, rims: CarPlan['rims'], spots: readonly P3[]): void {
  const g = shape(`wheel/${key}`, () => buildWheel(r, w, rims).solid);
  spots.forEach(([x, y, z], i) => {
    const hub = new THREE.Group(), roll = mesh(g, surfaces.solid, 'wheel', false);
    hub.position.set(x, y, z);
    if (x < 0) roll.scale.x = -1;
    hub.add(roll);
    m.root.add(hub);
    m.wheels.push(roll);
    if (i < 2) m.steer.push(hub);
  });
}

const blank = (): VehicleModel => ({ root: new THREE.Group(), paint: [], wheels: [], steer: [], helm: null, close: [] });

/** A car. `cabin` adds seats, dashboard and see-through glass. */
export function createCar(kind: CarKind, mats: VehicleMaterials, cabin = false): VehicleModel {
  const plan: CarPlan = CAR_PLANS[kind], key = `${kind}${cabin ? '+' : ''}`, m = blank();
  let kits = bodies.get(key);
  if (!kits) { kits = buildCarBody(plan, cabin || !!plan.open); if (kind === 'taxi') dressTaxi(kits, plan); bodies.set(key, kits); }
  const k = kits;
  const paint = mesh(shape(`${key}/paint`, () => k.paint), mats.paint, 'paint');
  m.paint.push(paint);
  m.root.add(paint, mesh(shape(`${key}/head`, () => k.head), mats.head, 'head', false), mesh(shape(`${key}/tail`, () => k.tail), mats.tail, 'tail', false));
  parts(key, k.trim, m.root, mats.glass);
  const x = plan.width / 2 - 0.135;
  wheelSet(m, kind, plan.wheel, 0.25, plan.rims, [[-x, plan.wheel, -plan.axleFront], [x, plan.wheel, -plan.axleFront], [-x, plan.wheel, -plan.axleRear], [x, plan.wheel, -plan.axleRear]]);
  if (cabin) {
    const [sx, sy, sz] = plan.seat, helm = mesh(shape('helm', () => { const h = newKits().solid; h.add(new THREE.TorusGeometry(0.165, 0.016, 8, 28), 0x24272b); h.box(-0.16, -0.016, -0.008, 0.16, 0.016, 0.008, 0x3b4046); h.box(-0.016, -0.16, -0.008, 0.016, 0, 0.008, 0x3b4046); h.ball(0, 0, 0, 0.045, 0.045, 0.02, 0x24272b, 10); return h; }), surfaces.solid, 'helm', false), post = new THREE.Group();
    post.position.set(sx, sy + 0.37, sz - 0.5);
    post.rotation.x = -0.38;
    post.add(helm);
    m.root.add(post);
    m.helm = helm;
    m.close.push(post);
  }
  return m;
}

function dressTaxi(k: CarKits, c: CarPlan): void {
  const y = c.roof - 0.01;
  k.trim.solid.box(-0.36, y, -0.16, 0.36, y + 0.035, 0.12, 0x1d2125);
  k.trim.glow.box(-0.33, y + 0.035, -0.12, 0.33, y + 0.19, 0.08, 0xfff1b8);
  // Chequered band along the doors.
  for (const side of [-1, 1]) for (let i = 0; i < 20; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) {
    const x = side * (c.width / 2 + 0.004), z = -0.98 + i * 0.1, y0 = 0.62 + j * 0.07;
    k.trim.solid.box(Math.min(x, x - side * 0.02), y0, z, Math.max(x, x - side * 0.02), y0 + 0.07, z + 0.1, 0x1d2125);
  }
}

/** Police colours: navy body with white doors, light bar and push bar. `red` and `blue` are the flashing lamps. */
export function createPoliceCar(kind: PoliceKind, mats: VehicleMaterials & { red: THREE.Material; blue: THREE.Material }): VehicleModel {
  const base = kind === 'suv' ? 'suv' : 'ev', plan: CarPlan = CAR_PLANS[base], m = createCar(base, mats), key = `police/${kind}`, k = newKits(), red = new MeshKit(), blue = new MeshKit();
  const w = plan.width / 2, roof = plan.roof, a = plan.axleFront - plan.wheel - 0.12, b = plan.axleRear + plan.wheel + 0.12;
  for (const side of [-1, 1]) {
    const x = side * (w + 0.006);
    k.solid.box(Math.min(x, x - side * 0.03), plan.sill + 0.1, -a, Math.max(x, x - side * 0.03), plan.belt[2][1] - 0.13, -b, 0xf3f2ec);
    k.solid.box(Math.min(x, x + side * 0.004), plan.sill + 0.34, -a, Math.max(x, x + side * 0.004), plan.sill + 0.41, -b, 0xe2a93b);
    const lens = side < 0 ? red : blue;
    lens.box(side < 0 ? -0.62 : 0.1, roof + 0.05, -0.1, side < 0 ? -0.1 : 0.62, roof + 0.16, 0.14, 0xffffff);
    lens.box(side < 0 ? -0.3 : 0.16, plan.sill + 0.3, -plan.front - 0.1, side < 0 ? -0.16 : 0.3, plan.sill + 0.34, -plan.front, 0xffffff);
    k.solid.box(side * 0.42 - 0.04, roof - 0.03, -0.06, side * 0.42 + 0.04, roof + 0.05, 0.1, 0x24282d);
  }
  k.solid.box(-0.64, roof + 0.03, -0.12, 0.64, roof + 0.055, 0.16, 0x24282d);
  k.solid.box(-0.1, roof + 0.05, -0.1, 0.1, roof + 0.15, 0.14, 0x24282d);
  k.solid.rod([-0.5, roof - 0.02, 0.95], [-0.5, roof + 0.62, 1.1], 0.008, 0x24282d, 5);
  if (kind === 'suv') { const z = -plan.front - 0.17; for (const x of [-0.36, 0.36]) k.solid.box(x - 0.035, 0.34, z - 0.02, x + 0.035, 0.98, z + 0.12, 0x24282d); for (const y of [0.42, 0.68, 0.92]) k.solid.rod([-0.58, y, z], [0.58, y, z], 0.032, 0x24282d, 8); }
  parts(key, k, m.root);
  m.root.add(mesh(shape(`${key}/red`, () => red), mats.red, 'red', false), mesh(shape(`${key}/blue`, () => blue), mats.blue, 'blue', false));
  return m;
}

const BIKES = {
  bike_cruiser: { frame: 0xe8644f, tyre: 0xf0e4cc, wide: 0.05, seat: 0.92, seatZ: 0.24, crank: [0.3, -0.06], head: [0.94, -0.4], tilt: 0.349, grip: [0.27, 1.02, -0.2], step: true, basket: true, guards: true },
  bike_road: { frame: 0x2f9fb8, tyre: 0x1e2023, wide: 0.028, seat: 0.93, seatZ: 0.2, crank: [0.29, -0.07], head: [0.9, -0.42], tilt: 0.279, grip: [0.19, 0.94, -0.4], step: false, basket: false, guards: false },
  bike_beach: { frame: 0x5cc0a4, tyre: 0xf2e7d2, wide: 0.075, seat: 0.88, seatZ: 0.28, crank: [0.3, -0.02], head: [1.0, -0.36], tilt: 0.419, grip: [0.29, 1.08, -0.22], step: true, basket: false, guards: true },
} as const;

/** A bicycle whose crank, fork and wheels move. Named nodes: WheelFront, WheelRear, Steer, Crank, Kickstand. */
export function createBike(kind: BikeKind): VehicleModel & { crank: THREE.Object3D; stand: THREE.Object3D; fork: THREE.Object3D } {
  const b = BIKES[kind], m = blank(), R = 0.335, zr = 0.53, [cy, cz] = b.crank, [hy, hz] = b.head, up: P3 = [0, Math.cos(b.tilt), Math.sin(b.tilt)], STEEL = 0xcfd4d6, DARK = 0x24272a;
  const down = (d: number): P3 => [0, hy - up[1] * d, hz - up[2] * d], foot = down((hy - R) / up[1] - 0.0), zf = foot[2] - 0.05;
  const solid = (key: string, make: (k: MeshKit) => void) => mesh(shape(`${kind}/${key}`, () => { const k = new MeshKit(); make(k); return k; }), surfaces.solid, key);
  const wheel = (name: string) => {
    const w = solid('wheel', (k) => {
      const ring = (x: number, r: number): P3[] => Array.from({ length: 33 }, (_, i) => [x, r * Math.cos((i / 32) * Math.PI * 2), r * Math.sin((i / 32) * Math.PI * 2)]), t = b.wide / 2;
      k.sheet([ring(t, R - 0.045), ring(t, R - 0.015), ring(0, R), ring(-t, R - 0.015), ring(-t, R - 0.045), ring(0, R - 0.06), ring(t, R - 0.045)], b.tyre, true);
      k.sheet([ring(t * 0.7, R - 0.045), ring(-t * 0.7, R - 0.045), ring(-t * 0.5, R - 0.075), ring(t * 0.5, R - 0.075), ring(t * 0.7, R - 0.045)], STEEL, true);
      for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; k.rod([(i % 2 ? 1 : -1) * 0.03, 0.02 * Math.cos(a), 0.02 * Math.sin(a)], [0, (R - 0.06) * Math.cos(a), (R - 0.06) * Math.sin(a)], 0.0022, STEEL, 3); }
      k.rod([-0.05, 0, 0], [0.05, 0, 0], 0.024, STEEL, 10);
    });
    w.name = name; w.castShadow = true;
    return w;
  };
  const steer = new THREE.Group();
  steer.name = 'Steer';
  steer.position.set(0, hy, hz);
  const local = (p: P3): P3 => [p[0], p[1] - hy, p[2] - hz], [gx, gy, gz] = b.grip;
  steer.add(solid('fork', (k) => {
    const crown = down((hy - R) * 0.42);
    k.rod([0, 0.05 * up[1], 0.05 * up[2]], local(crown), 0.017, b.frame, 8);
    for (const s of [-1, 1]) { k.rod(local([s * 0.045, crown[1], crown[2]]), local([s * 0.05, R, zf]), 0.012, b.frame, 8, 0.009); }
    k.rod(local([-0.05, crown[1], crown[2]]), local([0.05, crown[1], crown[2]]), 0.016, b.frame, 8);
    const stem: P3 = [0, 0.075 * up[1], 0.075 * up[2]];
    k.rod(stem, local([0, Math.min(gy, hy + 0.1), gz * 0.55 + hz * 0.45]), 0.014, STEEL, 8);
    const mid = local([0, Math.min(gy, hy + 0.1), gz * 0.55 + hz * 0.45]);
    for (const s of [-1, 1]) {
      const e = local([s * gx, gy, gz]);
      if (kind === 'bike_road') { k.rod(mid, [s * gx, mid[1], mid[2]], 0.012, STEEL, 8); k.rod([s * gx, mid[1], mid[2]], [s * gx, e[1], e[2] - 0.06], 0.013, DARK, 8); k.rod([s * gx, e[1], e[2] - 0.06], [s * gx, e[1] - 0.13, e[2] - 0.02], 0.013, DARK, 8); }
      else { k.rod(mid, [s * gx * 0.8, e[1] + 0.02, e[2] - 0.1], 0.012, STEEL, 8); k.rod([s * gx * 0.8, e[1] + 0.02, e[2] - 0.1], [s * (gx + 0.01), e[1], e[2] + 0.06], 0.017, DARK, 8); }
    }
    if (b.guards) for (let i = 0; i < 7; i++) { const a = -0.5 + i * 0.28, c = local([0, R, zf]), at = (t: number): P3 => [0, c[1] + (R + 0.035) * Math.cos(t), c[2] - (R + 0.035) * Math.sin(-t)]; k.rod(at(a), at(a + 0.28), b.wide * 0.55, b.frame, 6); }
    if (b.basket) { const y = 0.06, z = -0.27; for (const s of [-1, 1]) { k.box(s * 0.16 - 0.006, y - 0.16, z - 0.12, s * 0.16 + 0.006, y + 0.06, z + 0.12, 0xb98a54); } for (const dz of [-0.12, 0.12]) k.box(-0.16, y - 0.16, z + dz - 0.006, 0.16, y + 0.06, z + dz + 0.006, 0xb98a54); k.box(-0.16, y - 0.17, z - 0.12, 0.16, y - 0.155, z + 0.12, 0xa57a49); k.box(-0.175, y + 0.05, z - 0.135, 0.175, y + 0.07, z + 0.135, 0xc99a62); }
    k.ball(0, -0.05, -0.05, 0.035, 0.035, 0.03, 0xf4f1e2, 10);
  }));
  const wf = wheel('WheelFront');
  wf.position.set(0, R - hy, zf - hz);
  steer.add(wf);
  const wr = wheel('WheelRear');
  wr.position.set(0, R, zr);
  const frame = solid('frame', (k) => {
    const seat: P3 = [0, b.seat - 0.12, b.seatZ - 0.02], low = down(0.16), top = down(0.02), bb: P3 = [0, cy, cz], f = b.frame;
    k.rod(down(0.18), [0, hy + 0.03 * up[1], hz + 0.03 * up[2]], 0.021, f, 10);
    if (b.step) { const mid: P3 = [0, cy + 0.2, cz - 0.16]; k.rod(low, mid, 0.018, f, 8); k.rod(mid, bb, 0.018, f, 8); k.rod([0, top[1] - 0.05, top[2]], [0, cy + 0.32, cz - 0.02], 0.016, f, 8); k.rod([0, cy + 0.32, cz - 0.02], [0, seat[1] - 0.2, seat[2] - 0.04], 0.016, f, 8); }
    else { k.rod(low, bb, 0.019, f, 8); k.rod([0, top[1] - 0.03, top[2]], [0, seat[1] - 0.05, seat[2] - 0.01], 0.016, f, 8); }
    k.rod(bb, seat, 0.017, f, 8); k.rod(seat, [0, b.seat - 0.03, b.seatZ], 0.013, STEEL, 8);
    for (const s of [-1, 1]) { k.rod([s * 0.03, cy, cz + 0.03], [s * 0.05, R, zr], 0.01, f, 6); k.rod([s * 0.025, seat[1] - 0.04, seat[2]], [s * 0.05, R, zr], 0.009, f, 6); }
    k.ball(0, b.seat, b.seatZ + 0.05, 0.1, 0.035, 0.1, 0x3a2a20, 12); k.ball(0, b.seat, b.seatZ - 0.07, 0.045, 0.03, 0.12, 0x3a2a20, 10);
    k.rod([-0.045, cy, cz], [0.045, cy, cz], 0.026, STEEL, 10);
    k.box(0.05, cy + 0.075, cz, 0.058, cy + 0.085, zr, DARK); k.box(0.05, cy - 0.085, cz, 0.058, cy - 0.075, zr, DARK);
    if (b.guards) { for (let i = 0; i < 8; i++) { const a = -1.5 + i * 0.28, at = (t: number): P3 => [0, R + (R + 0.035) * Math.cos(t), zr + (R + 0.035) * Math.sin(t)]; k.rod(at(a), at(a + 0.28), b.wide * 0.55, f, 6); } k.box(-0.055, b.seat - 0.2, b.seatZ + 0.16, 0.055, b.seat - 0.185, zr + 0.2, STEEL); }
    k.box(-0.02, b.seat - 0.16, b.seatZ + 0.12, 0.02, b.seat - 0.12, b.seatZ + 0.14, 0xd1202c);
  });
  const crank = solid('crank', (k) => {
    k.rod([0.048, 0, 0], [0.056, 0, 0], 0.085, STEEL, 20);
    for (const [s, y] of [[1, -1], [-1, 1]] as const) { k.rod([s * 0.075, 0, 0], [s * 0.085, 0, y * 0.17], 0.011, STEEL, 6); k.box(s * 0.155 - 0.05, -0.012, y * 0.17 - 0.035, s * 0.155 + 0.05, 0.012, y * 0.17 + 0.035, DARK); }
  });
  crank.name = 'Crank';
  crank.position.set(0, cy, cz);
  const stand = solid('stand', (k) => { k.rod([0, 0, 0], [-0.13, -0.27, 0.05], 0.009, STEEL, 6); });
  stand.name = 'Kickstand';
  stand.position.set(-0.04, cy - 0.01, cz + 0.1);
  m.root.add(frame, crank, stand, steer, wr);
  m.wheels.push(wf, wr);
  return { ...m, crank, stand, fork: steer };
}

/** Port tractor: tall one-seat cab on a short chassis. */
export function createYardTruck(mats: VehicleMaterials): VehicleModel {
  const m = blank(), D = 0x24282c, W = 0xffffff, paint = new MeshKit(), head = new MeshKit(), tail = new MeshKit(), k = newKits();
  k.solid.box(-0.55, 0.5, -2.6, 0.55, 0.82, 2.75, D);
  paint.box(-1.25, 0.72, -2.9, 1.25, 1.18, -0.75, W);
  k.solid.box(-1.28, 0.45, -2.95, 1.28, 0.74, -2.72, D);
  // Cab set to the left, with the engine box beside it.
  const x0 = -1.2, x1 = 0.34, z0 = -2.72, z1 = -1.02, floor = 1.18, top = 3.02;
  for (const [x, z] of [[x0, z0], [x1 - 0.08, z0], [x0, z1 - 0.08], [x1 - 0.08, z1 - 0.08]]) paint.box(x, floor, z, x + 0.08, top, z + 0.08, W);
  paint.box(x0, floor, z0, x1, floor + 0.42, z0 + 0.05, W); paint.box(x0, floor, z1 - 0.05, x1, floor + 0.62, z1, W); paint.box(x0, floor, z0, x0 + 0.05, floor + 0.42, z1, W); paint.box(x1 - 0.05, floor, z0, x1, floor + 0.42, z1, W);
  paint.box(x0 - 0.06, top, z0 - 0.12, x1 + 0.06, top + 0.1, z1 + 0.06, W);
  const g = k.glass; g.box(x0 + 0.08, floor + 0.42, z0 + 0.015, x1 - 0.08, top, z0 + 0.03, 0x2b434c); g.box(x0 + 0.08, floor + 0.62, z1 - 0.03, x1 - 0.08, top, z1 - 0.015, 0x2b434c); g.box(x0 + 0.015, floor + 0.42, z0 + 0.08, x0 + 0.03, top, z1 - 0.08, 0x2b434c); g.box(x1 - 0.03, floor + 0.42, z0 + 0.08, x1 - 0.015, top, z1 - 0.08, 0x2b434c);
  k.solid.box(x0 + 0.06, floor, z0 + 0.05, x1 - 0.06, floor + 0.04, z1 - 0.05, 0x3a3f44); k.solid.box(-0.62, floor + 0.04, -1.98, -0.14, floor + 0.32, -1.5, 0x3f4a55); k.solid.box(-0.62, floor + 0.32, -1.52, -0.14, floor + 1.0, -1.4, 0x3f4a55); k.solid.box(x0 + 0.06, floor + 0.35, z0 + 0.05, x1 - 0.06, floor + 0.55, z0 + 0.35, 0x2c3035);
  paint.box(0.44, 1.18, -2.6, 1.2, 1.95, -1.05, W); for (let i = 0; i < 6; i++) k.solid.box(0.54, 1.3 + i * 0.09, -2.62, 1.1, 1.345 + i * 0.09, -2.59, D);
  k.solid.rod([0.95, 1.9, -1.2], [0.95, 3.0, -1.2], 0.06, 0xb9bfc2, 10);
  k.solid.round(0, 0.82, 1.35, 0.52, 0.5, 0.14, 0x3b4046, 24); k.solid.hexa([[-0.5, 0.82, 2.5], [0.5, 0.82, 2.5], [0.5, 0.82, 1.7], [-0.5, 0.82, 1.7]], [[-0.4, 0.86, 2.5], [0.4, 0.86, 2.5], [0.4, 0.96, 1.7], [-0.4, 0.96, 1.7]], 0x3b4046);
  for (const s of [-1, 1]) { k.solid.box(s * 0.98 - 0.36, 1.0, 0.72, s * 0.98 + 0.3, 1.05, 2.1, D); k.solid.box(s * 1.05 - 0.12, 0.72, -2.985, s * 1.05 + 0.12, 0.9, -2.93, 0xe0a42e); head.box(s * 0.9 - 0.16, 0.84, -2.94, s * 0.9 + 0.16, 1.02, -2.89, W); tail.box(s * 0.48 - 0.1, 0.58, 2.74, s * 0.48 + 0.1, 0.72, 2.79, W); k.solid.box(s * 0.95 - 0.35, 0.4, -0.62, s * 0.95 + 0.25, 0.78, 0.35, 0x8c9498); }
  k.glow.round(-0.4, top + 0.1, -1.9, 0.1, 0.07, 0.15, 0xffa62b, 12);
  const pm = mesh(shape('yard/paint', () => paint), mats.paint, 'paint');
  m.paint.push(pm);
  m.root.add(pm, mesh(shape('yard/head', () => head), mats.head, 'head', false), mesh(shape('yard/tail', () => tail), mats.tail, 'tail', false));
  parts('yard', k, m.root, mats.glass);
  wheelSet(m, 'yard', 0.5, 0.34, 'steel', [[-1.02, 0.5, -1.95], [1.02, 0.5, -1.95], [-0.98, 0.5, 1.4], [0.98, 0.5, 1.4]]);
  return m;
}

/** Flatbed recovery truck. The deck is 1 m up and centred 1.2 m behind the middle. */
export function createTowTruck(beacon: THREE.Material): VehicleModel {
  const m = blank(), k = newKits(), lamp = new MeshKit(), D = 0x24282c, BODY = 0xf4a62a, CREAM = 0xf8f1e0;
  k.solid.box(-0.6, 0.5, -3.8, 0.6, 0.82, 4.1, D);
  k.solid.box(-1.28, 0.86, -0.95, 1.28, 1.0, 4.25, 0x8d969b); for (let i = 0; i < 9; i++) k.solid.box(-1.2, 1.0, -0.8 + i * 0.56, 1.2, 1.012, -0.7 + i * 0.56, 0x5c656b);
  for (const s of [-1, 1]) { k.solid.box(s * 1.28 - 0.06, 0.8, -0.95, s * 1.28 + 0.06, 1.16, 4.25, BODY); k.solid.box(s * 1.35 - 0.012, 0.9, -0.9, s * 1.35 + 0.012, 1.05, 4.2, CREAM); k.solid.box(s * 0.95 - 0.28, 0.42, -0.7, s * 0.95 + 0.28, 0.8, 0.7, 0x59626a); }
  // Cab: sloped windscreen, short bonnet.
  const side = (x: number): P3[] => [[x, 0.72, -1.25], [x, 0.72, -4.0], [x, 1.42, -4.02], [x, 1.56, -3.3], [x, 2.4, -2.72], [x, 2.5, -2.5], [x, 2.5, -1.25]];
  const L = side(-1.14), R = side(1.14), lens = [BODY, CREAM, BODY, BODY, BODY, BODY];
  k.solid.poly([...L], BODY); k.solid.poly([...R].reverse(), BODY);
  for (let i = 1; i < L.length; i++) { const j = (i + 1) % L.length; k.solid.quad(R[i], L[i], L[j], R[j], lens[i - 1] ?? BODY); }
  k.glass.quad([-1.0, 1.66, -3.25], [-1.0, 2.34, -2.785], [1.0, 2.34, -2.785], [1.0, 1.66, -3.25], 0x243640);
  for (const s of [-1, 1]) { const x = s * 1.15, w: P3[] = [[x, 1.6, -3.1], [x, 2.34, -2.62], [x, 2.34, -1.55], [x, 1.6, -1.55]]; if (s > 0) w.reverse(); k.glass.poly(w.reverse(), 0x243640); k.solid.box(x - 0.01, 1.38, -2.0, x + 0.01, 1.42, -1.75, D); k.solid.box(Math.min(x, x + s * 0.16), 1.7, -3.02, Math.max(x, x + s * 0.16), 2.05, -2.94, D); k.glow.box(s * 0.82 - 0.17, 1.02, -4.05, s * 0.82 + 0.17, 1.24, -4.0, 0xfff1cf); k.glow.box(s * 1.05 - 0.12, 0.62, 4.25, s * 1.05 + 0.12, 0.76, 4.29, 0xe0202c); k.solid.box(s * 1.16 - 0.012, 1.05, -3.2, s * 1.16 + 0.012, 1.24, -1.3, CREAM); }
  k.solid.box(-0.56, 0.95, -4.06, 0.56, 1.32, -4.0, D); for (let i = 0; i < 4; i++) k.solid.box(-0.52, 1.0 + i * 0.08, -4.08, 0.52, 1.035 + i * 0.08, -4.04, 0xcdd2d4);
  k.solid.box(-1.2, 0.5, -4.12, 1.2, 0.76, -3.9, 0xcdd2d4);
  k.solid.box(-0.5, 2.5, -2.2, 0.5, 2.54, -1.95, D); lamp.box(-0.48, 2.54, -2.18, -0.06, 2.68, -1.97, 0xffffff); lamp.box(0.06, 2.54, -2.18, 0.48, 2.68, -1.97, 0xffffff);
  // Winch frame behind the cab and the folded wheel lift at the back.
  for (const s of [-1, 1]) k.solid.rod([s * 0.95, 1.0, -0.75], [s * 0.95, 2.2, -0.9], 0.06, D, 8);
  k.solid.rod([-0.95, 2.2, -0.9], [0.95, 2.2, -0.9], 0.06, D, 8); k.solid.rod([-0.35, 1.25, -0.6], [0.35, 1.25, -0.6], 0.17, 0x59626a, 14); k.solid.box(-0.5, 0.36, 4.1, 0.5, 0.46, 4.6, D);
  parts('tow', k, m.root);
  m.root.add(mesh(shape('tow/lamp', () => lamp), beacon, 'beacon', false));
  wheelSet(m, 'tow', 0.46, 0.32, 'steel', [[-1.0, 0.46, -3.05], [1.0, 0.46, -3.05], [-1.0, 0.46, 2.35], [1.0, 0.46, 2.35]]);
  return m;
}

/** Police helicopter hovering around y = 1.6. Rotors turn about Y (main) and X (tail). */
export function createHelicopter(red: THREE.Material, blue: THREE.Material): { root: THREE.Group; main: THREE.Object3D; tail: THREE.Object3D } {
  const root = new THREE.Group(), k = newKits(), NAVY = 0x1d3557, WHITE = 0xf3f2ec, GOLD = 0xe2a93b, D = 0x24282c, paint = new MeshKit(), nose = new MeshKit();
  // Body: rings from nose to tail boom.
  const rings: [number, number, number, number][] = [[-2.75, 0.02, 0.02, 1.35], [-2.62, 0.34, 0.3, 1.36], [-2.2, 0.68, 0.58, 1.44], [-1.5, 0.88, 0.8, 1.6], [-0.6, 0.94, 0.88, 1.68], [0.4, 0.9, 0.84, 1.72], [1.2, 0.68, 0.62, 1.86], [1.9, 0.36, 0.36, 2.02], [3.2, 0.22, 0.24, 2.14], [5.0, 0.15, 0.18, 2.24], [6.1, 0.1, 0.14, 2.3], [6.2, 0.01, 0.01, 2.3]];
  const ring = ([z, w, h, y]: readonly number[]): P3[] => Array.from({ length: 21 }, (_, i) => { const a = (i / 20) * Math.PI * 2; return [w * Math.sin(a), y - h * Math.cos(a), z]; });
  const body = rings.map(ring);
  // Glass front: upper part of the first rings; the rest navy above and white below.
  for (let i = 0; i + 1 < body.length; i++) for (const [a, b, glazed, c] of [[0, 5, false, WHITE], [5, 15, i < 4 && i > 0, NAVY], [15, 20, false, WHITE]] as const) (glazed ? nose : paint).sheet([body[i].slice(a, b + 1), body[i + 1].slice(a, b + 1)], glazed ? 0x1c313b : c, true);
  for (const s of [-1, 1]) {
    k.solid.rod([s * 0.95, 0.12, -2.0], [s * 0.95, 0.12, 1.5], 0.05, D, 8); k.solid.rod([s * 0.95, 0.12, -2.0], [s * 0.95, 0.3, -2.35], 0.05, D, 8);
    for (const z of [-1.1, 0.7]) k.solid.rod([s * 0.5, 0.95, z], [s * 0.95, 0.12, z], 0.04, D, 8);
    k.solid.box(s * 0.93 - 0.02, 1.3, -0.55, s * 0.93 + 0.02, 1.36, 0.5, GOLD);
    k.solid.box(Math.min(0, s * 1.0), 2.26, 5.0, Math.max(0, s * 1.0), 2.3, 5.4, NAVY); k.solid.box(s * 1.0 - 0.02, 2.05, 4.95, s * 1.0 + 0.02, 2.6, 5.45, WHITE);
    k.solid.box(s * 0.945 - 0.01, 1.45, -0.62, s * 0.945 + 0.01, 2.2, -0.6, D);
    k.glass.box(s * 0.93 - 0.02, 1.7, -0.5, s * 0.93 + 0.015, 2.15, 0.35, 0x1c313b);
  }
  k.solid.box(-0.34, 2.45, -0.75, 0.34, 2.82, 1.15, NAVY); k.solid.rod([0, 2.8, 0], [0, 3.25, 0], 0.07, D, 10); k.solid.box(-0.03, 2.3, 5.75, 0.03, 3.38, 6.3, NAVY); k.solid.box(-0.032, 1.7, 5.8, 0.032, 2.3, 6.2, NAVY); k.solid.rod([0, 2.62, 6.05], [0.22, 2.62, 6.05], 0.04, D, 8);
  // Searchlight pod under the chin.
  k.solid.rod([0.75, 0.74, -2.0], [0.75, 0.74, -2.3], 0.17, D, 16); k.solid.rod([0.6, 1.0, -1.9], [0.75, 0.86, -2.1], 0.04, D, 6); k.glow.rod([0.75, 0.74, -2.29], [0.75, 0.74, -2.315], 0.14, 0xeaf6ff, 16);
  const shell = mesh(shape('heli/shell', () => paint), surfaces.paint, 'shell'), glass = mesh(shape('heli/nose', () => nose), surfaces.glass, 'glass', false);
  root.add(shell, glass);
  const lampR = new MeshKit(), lampB = new MeshKit();
  lampR.box(-0.42, 0.78, -0.45, -0.22, 0.88, -0.25, 0xffffff); lampB.box(0.22, 0.78, -0.45, 0.42, 0.88, -0.25, 0xffffff);
  root.add(mesh(shape('heli/red', () => lampR), red, 'red', false), mesh(shape('heli/blue', () => lampB), blue, 'blue', false));
  const extra = newKits(); extra.solid = k.solid; extra.glass = k.glass; extra.glow = k.glow;
  parts('heli', extra, root);
  const main = mesh(shape('heli/main', () => { const r = new MeshKit(); for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; r.turned(Math.sin(a) * 2.5, -0.01, Math.cos(a) * 2.5, 0.2, 0.03, 4.6, a, 0x33383d); r.turned(Math.sin(a) * 4.7, -0.012, Math.cos(a) * 4.7, 0.205, 0.034, 0.24, a, GOLD); } r.round(0, -0.08, 0, 0.18, 0.12, 0.2, D, 12); return r; }), surfaces.solid, 'MainRotor');
  main.position.set(0, 3.26, 0);
  const tail = mesh(shape('heli/tail', () => { const r = new MeshKit(); for (const a of [0, Math.PI / 2]) r.add(new THREE.BoxGeometry(0.02, 1.7, 0.11), 0x33383d, new THREE.Matrix4().makeRotationX(a)); r.rod([-0.04, 0, 0], [0.05, 0, 0], 0.07, D, 10); return r; }), surfaces.solid, 'TailRotor', false);
  tail.position.set(0.24, 2.62, 6.05);
  root.add(main, tail);
  return { root, main, tail };
}

/** Soft dark patch under a vehicle or person. */
export function groundShade(w: number, l: number, strength = 0.5): THREE.Mesh {
  const g = new THREE.BufferGeometry(), n = 28, pos: number[] = [], col: number[] = [], at = (r: number, a: number): P3 => { const c = Math.cos(a), s = Math.sin(a), k = Math.pow(Math.pow(Math.abs(c), 3) + Math.pow(Math.abs(s), 3), -1 / 3); return [c * k * r * w / 2, 0, s * k * r * l / 2]; };
  for (let i = 0; i < n; i++) for (const [r0, r1] of [[0, 0.62], [0.62, 1]]) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2, d0 = 1 - strength, d1 = r1 === 1 ? 1 : 1 - strength * 0.8, e0 = r0 === 0 ? d0 : 1 - strength * 0.8;
    for (const [r, t, d] of [[r0, a, e0], [r1, b, d1], [r1, a, d1], [r0, a, e0], [r0, b, e0], [r1, b, d1]] as const) { pos.push(...at(r, t)); col.push(d, d, d); }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, vivid.shade);
  m.position.y = 0.035;
  m.renderOrder = -1;
  return m;
}
