import * as THREE from 'three';
import { GARAGE, PARKED_CARS, spaceTaken, garageLevel, inGarage } from '../world/arenaSite';
import { CAR_PLANS, buildCarBody, buildWheel } from './carBody';
import { MeshKit, newKits } from './meshKit';
import { INK, STEEL } from './props/core';
import { surfaces } from './surfaces';
import { type CarKind, carPaint } from './vehicles';

const KINDS: readonly CarKind[] = ['coupe', 'ev', 'suv', 'suv', 'jdm', 'ev'];
const PAINTS = [0xf4f1ea, 0xd9dcdc, 0x8f979c, 0x2b3036, 0x1f3f66, 0x9c2f34, 0x2f6b5a, 0xc98a3a, 0x5a8fae, 0xf4f1ea, 0x3a4149, 0xb9a88c, 0xe0683c, 0x6a4a7a];
const kindOf = (look: number) => KINDS[look % KINDS.length], paintOf = (look: number) => PAINTS[Math.floor(look / 7) % PAINTS.length];

/** A car as seen from across a car park. White is tinted with its colour. */
function farBody(kind: CarKind): THREE.BufferGeometry {
  const p = CAR_PLANS[kind], m = new MeshKit(), w = p.width / 2, tall = p.roof, belt = tall * 0.6, rear = -p.rear, W = 0xffffff, G = 0x26333a;
  m.size = 9;
  m.hexa([[-w, 0.24, rear], [w, 0.24, rear], [w, 0.24, -p.front], [-w, 0.24, -p.front]], [[-w * 0.96, belt, rear * 0.98], [w * 0.96, belt, rear * 0.98], [w * 0.94, belt * 0.88, -p.front * 0.97], [-w * 0.94, belt * 0.88, -p.front * 0.97]], W);
  const back = kind === 'suv' ? rear * 0.92 : rear * 0.72, b = [[-w * 0.88, belt, back], [w * 0.88, belt, back], [w * 0.88, belt * 0.95, -p.front * 0.42], [-w * 0.88, belt * 0.95, -p.front * 0.42]] as const, t = [[-w * 0.7, tall - 0.04, back * 0.62], [w * 0.7, tall - 0.04, back * 0.62], [w * 0.7, tall - 0.04, -p.front * 0.05], [-w * 0.7, tall - 0.04, -p.front * 0.05]] as const;
  m.hexa(b, t, G); m.quad([t[0][0], tall, t[0][2]], [t[1][0], tall, t[1][2]], [t[2][0], tall, t[2][2]], [t[3][0], tall, t[3][2]], W);
  for (const x of [-w + 0.02, w - 0.02]) for (const z of [-p.axleFront, -p.axleRear]) { m.rod([x - 0.02 * Math.sign(x), p.wheel, z], [x + 0.03 * Math.sign(x), p.wheel, z], p.wheel, INK, 10); m.rod([x + 0.02 * Math.sign(x), p.wheel, z], [x + 0.04 * Math.sign(x), p.wheel, z], p.wheel * 0.55, STEEL, 8); }
  for (const x of [-w * 0.7, w * 0.7]) { m.box(x - 0.2, belt * 0.72, -p.front - 0.01, x + 0.2, belt * 0.86, -p.front * 0.98, 0xfff6dc); m.box(x - 0.22, belt * 0.72, rear * 0.98, x + 0.22, belt * 0.88, rear + 0.01, 0xb01824); }
  return m.build();
}

/** How many cars get their full bodywork, and how near they must be. */
const CLOSE = 14, REACH = 30;

/** The cars standing round the arena: simple ones by the hundred, detailed ones beside the player. */
export function createParkedCars(): { root: THREE.Group; setEvent(on: boolean): void; update(elapsed: number, x: number, z: number): void; focus(y: number): void } {
  const root = new THREE.Group(), put = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), size = new THREE.Vector3(1, 1, 1), spot = new THREE.Vector3(), tint = new THREE.Color();
  const place = (i: number) => { const c = PARKED_CARS[i]; return put.compose(spot.set(c.x, c.y + 0.03, c.z), turn.setFromAxisAngle(up, -c.yaw), size); };
  const chunks = new Map<string, { kind: CarKind; event: boolean; ids: number[] }>(), shapes = new Map<CarKind, THREE.BufferGeometry>();
  PARKED_CARS.forEach((c, i) => {
    const kind = kindOf(c.look), key = `${kind}${c.event}${inGarage(c.x, c.z) ? garageLevel(c.y) : 'o'}${Math.floor(c.x / 60)},${Math.floor(c.z / 75)}`;
    let k = chunks.get(key);
    if (!k) chunks.set(key, (k = { kind, event: c.event, ids: [] }));
    k.ids.push(i);
  });
  interface Block { mesh: THREE.InstancedMesh; event: boolean; x: number; z: number }
  const blocks: Block[] = [], home = new Map<number, { mesh: THREE.InstancedMesh; slot: number }>();
  for (const { kind, event, ids } of chunks.values()) {
    let g = shapes.get(kind);
    if (!g) shapes.set(kind, (g = farBody(kind)));
    const mesh = new THREE.InstancedMesh(g, surfaces.solid, ids.length);
    let x = 0, z = 0;
    ids.forEach((id, slot) => {
      const c = PARKED_CARS[id];
      mesh.setMatrixAt(slot, place(id)); home.set(id, { mesh, slot });
      // The material squares vertex colours, so the tint goes in as a square root.
      tint.setHex(paintOf(c.look)); mesh.setColorAt(slot, tint.setRGB(Math.sqrt(tint.r), Math.sqrt(tint.g), Math.sqrt(tint.b)));
      x += c.x / ids.length; z += c.z / ids.length;
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    mesh.visible = !event;
    root.add(mesh);
    blocks.push({ mesh, event, x, z });
  }

  // Detailed bodies, made when somebody first walks up to a car.
  const near = new Map<CarKind, THREE.InstancedMesh[]>(), shown = new Set<number>(), paint = carPaint(0xffffff);
  const detail = (kind: CarKind): THREE.InstancedMesh[] => {
    let set = near.get(kind);
    if (set) return set;
    const plan = CAR_PLANS[kind], b = buildCarBody(plan, false), k = newKits(), wheel = buildWheel(plan.wheel, 0.25, plan.rims).solid, x = plan.width / 2 - 0.135;
    k.solid.append(b.trim.solid); k.solid.append(b.head, 0xf4f1e6); k.solid.append(b.tail, 0xb01824);
    for (const s of [-1, 1]) for (const z of [-plan.axleFront, -plan.axleRear]) { k.solid.place = new THREE.Matrix4().makeRotationY(s < 0 ? Math.PI : 0).setPosition(s * x, plan.wheel, z); k.solid.append(wheel); }
    k.solid.place = null;
    set = ([[b.paint, paint], [k.solid, surfaces.solid], [b.trim.glass, surfaces.glass]] as const).map(([m, mat]) => { const o = new THREE.InstancedMesh(m.build(undefined, true), mat, CLOSE); o.count = 0; o.frustumCulled = false; o.castShadow = mat !== surfaces.glass; o.receiveShadow = true; root.add(o); return o; });
    near.set(kind, set);
    return set;
  };

  let full = false, height = 0, lastX = Infinity, lastZ = Infinity, lastY = 0;
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const swap = (x: number, z: number): void => {
    const pick = PARKED_CARS.map((c, i) => ({ i, d: (c.event && (!full || spaceTaken(i))) || Math.abs(c.y - height) > 2.4 ? Infinity : Math.hypot(c.x - x, c.z - z) })).filter((p) => p.d < REACH).sort((a, b) => a.d - b.d).slice(0, CLOSE).map((p) => p.i), next = new Set(pick), dirty = new Set<THREE.InstancedMesh>();
    for (const i of shown) if (!next.has(i)) { const h = home.get(i)!; h.mesh.setMatrixAt(h.slot, place(i)); dirty.add(h.mesh); }
    for (const i of next) if (!shown.has(i)) { const h = home.get(i)!; h.mesh.setMatrixAt(h.slot, hidden); dirty.add(h.mesh); }
    for (const m of dirty) m.instanceMatrix.needsUpdate = true;
    shown.clear();
    for (const s of near.values()) for (const m of s) m.count = 0;
    for (const i of pick) {
      shown.add(i);
      const set = detail(kindOf(PARKED_CARS[i].look)), n = set[0].count;
      for (const m of set) { m.setMatrixAt(n, place(i)); m.count = n + 1; m.instanceMatrix.needsUpdate = true; }
      set[0].setColorAt(n, tint.setHex(paintOf(PARKED_CARS[i].look)));
      if (set[0].instanceColor) set[0].instanceColor.needsUpdate = true;
    }
  };
  return {
    root,
    setEvent(on) {
      if (on === full) return;
      full = on; lastX = Infinity;
      if (on) PARKED_CARS.forEach((c, i) => { if (!c.event || shown.has(i)) return; const h = home.get(i)!; h.mesh.setMatrixAt(h.slot, spaceTaken(i) ? hidden : place(i)); h.mesh.instanceMatrix.needsUpdate = true; });
    },
    focus(y) { height = y; },
    update(_elapsed, x, z) {
      const about = Math.max(GARAGE.minX - x, x - GARAGE.maxX, 0) + Math.max(-900 - z, z + 760, 0);
      root.visible = about < 900;
      if (!root.visible) return;
      if (Math.hypot(x - lastX, z - lastZ) < 2 && Math.abs(height - lastY) < 1) return;
      lastX = x; lastZ = z; lastY = height;
      for (const b of blocks) { const d = Math.hypot(b.x - x, b.z - z); b.mesh.visible = (full || !b.event) && d < 520; b.mesh.castShadow = d < 90; }
      swap(x, z);
    },
  };
}
