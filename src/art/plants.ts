import * as THREE from 'three';
import { type Kits, type MeshKit, newKits } from './meshKit';
import { meshesOf, plantSurfaces } from './surfaces';

export type PlantKind = 'palm' | 'royal' | 'shade' | 'cypress' | 'bloom' | 'pine' | 'maple' | 'shrub';
/** Ground a building's rooms take up, in world metres. */
export interface Footprint { minX: number; maxX: number; minZ: number; maxZ: number }
/** Draws one plant at the origin. `far` asks for a simple version, for a distance. */
export type Grow = (k: Kits, id: string, far: boolean) => void;

const VARIANTS = 5;
interface Patch { spots: number[]; near: THREE.InstancedMesh[]; far: THREE.InstancedMesh[]; reach: number }

/**
 * Every tree and shrub outdoors. There are thousands, so each kind has a few shapes that are drawn many times,
 * turned and scaled, with full detail close to the player and a plain outline further off.
 */
export class Planting {
  private readonly patches = new Map<string, { kind: PlantKind; grow: Grow; spots: number[] }>();

  add(kind: PlantKind, id: string, place: THREE.Matrix4 | null, x: number, y: number, z: number, scale: number, grow: Grow): void {
    let h = 7;
    for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0;
    const key = `${kind}${h % VARIANTS}`, p = new THREE.Vector3(x, y, z);
    if (place) { p.applyMatrix4(place); scale *= place.getMaxScaleOnAxis(); }
    let patch = this.patches.get(key);
    if (!patch) this.patches.set(key, (patch = { kind, grow, spots: [] }));
    patch.spots.push(p.x, p.y, p.z, ((h >>> 5) % 628) / 100, scale * (0.88 + ((h >>> 9) % 25) / 100));
  }

  /** Makes the meshes. The returned function picks what to draw from where the player stands. */
  plant(root: THREE.Object3D): (x: number, z: number, near: number, reach: number, palms: boolean, rooms: readonly Footprint[]) => void {
    const at = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), here = new THREE.Vector3(), size = new THREE.Vector3(), all: (Patch & { kind: PlantKind })[] = [];
    for (const [key, { kind, grow, spots }] of this.patches) {
      const make = (far: boolean) => {
        const k = newKits(); grow(k, key, far);
        return meshesOf(k).map((m) => { const i = new THREE.InstancedMesh(m.geometry, !far && m.name in plantSurfaces ? plantSurfaces[m.name as keyof typeof plantSurfaces] : m.material, spots.length / 5); i.name = `plants ${key}`; i.castShadow = !far; i.receiveShadow = true; i.frustumCulled = false; i.count = 0; i.visible = false; root.add(i); return i; });
      };
      all.push({ kind, spots, near: make(false), far: kind === 'shrub' ? [] : make(true), reach: kind === 'shrub' ? 0.2 : 1 });
    }
    this.patches.clear();
    return (x, z, near, reach, palms, rooms) => {
      for (const p of all) {
        const spread = p.kind === 'shrub' ? 0.8 : 3.4;
        let a = 0, b = 0;
        if (palms || (p.kind !== 'palm' && p.kind !== 'royal')) for (let i = 0; i < p.spots.length; i += 5) {
          const d = Math.hypot(p.spots[i] - x, p.spots[i + 2] - z);
          if (d > (p.reach < 1 ? near * 1.3 : reach)) continue;
          // Rooms can be larger than their building looks from the street, so nothing may grow into them.
          if (rooms.some((r) => p.spots[i] > r.minX - spread && p.spots[i] < r.maxX + spread && p.spots[i + 2] > r.minZ - spread && p.spots[i + 2] < r.maxZ + spread)) continue;
          at.compose(here.set(p.spots[i], p.spots[i + 1], p.spots[i + 2]), turn.setFromAxisAngle(up, p.spots[i + 3]), size.setScalar(p.spots[i + 4]));
          if (d < near || p.reach < 1) { for (const m of p.near) m.setMatrixAt(a, at); a++; } else { for (const m of p.far) m.setMatrixAt(b, at); b++; }
        }
        for (const [set, n] of [[p.near, a], [p.far, b]] as const) for (const m of set) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; }
      }
    };
  }
}

let bed: Planting | null = null;
/** While `into` is set, plants go there instead of into the mesh being built. */
export function plantInto(into: Planting | null): void { bed = into; }

export function growOrPlant(k: Kits, kind: PlantKind, id: string, x: number, y: number, z: number, scale: number, grow: Grow): void {
  if (bed) return bed.add(kind, id, k.solid.place, x, y, z, scale, grow);
  const kits = Object.values(k) as MeshKit[], before = kits.map((m) => m.place), here = new THREE.Matrix4().makeTranslation(x, y, z).scale(new THREE.Vector3(scale, scale, scale));
  for (const m of kits) m.place = m.place ? m.place.clone().multiply(here) : here;
  grow(k, id, false);
  kits.forEach((m, i) => { m.place = before[i]; });
}
