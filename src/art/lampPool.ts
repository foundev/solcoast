import * as THREE from 'three';
import type { Neighborhood } from './neighborhoods';
import type { RoomLight } from './rooms';

/**
 * A handful of real lights, moved between the many lamps of a room or a street so the closest ones shine.
 * Each fades out before it moves, so nothing jumps.
 */
export class LampPool {
  private readonly slots = Array.from({ length: 8 }, () => ({ light: new THREE.PointLight(0xffffff, 0, 20, 1.35), lamp: null as RoomLight | null, level: 0 }));
  private near: RoomLight[] = [];
  private lastX = Infinity;
  private lastZ = Infinity;
  budget: 2 | 4 | 8 = 8;

  constructor(scene: THREE.Scene) {
    for (const s of this.slots) { s.light.visible = false; scene.add(s.light); }
  }

  /** Switches every light off altogether, which makes everything cheaper to draw. */
  off(): void {
    for (const s of this.slots) { s.light.visible = false; s.lamp = null; s.level = 0; }
    this.lastX = Infinity;
  }

  /** Shows every light in use, dark, so the drawing code for them can be prepared ahead of time. */
  rehearse(): void {
    this.slots.forEach((s, i) => { s.light.visible = i < this.budget; s.light.intensity = 0; });
  }

  /** `place` puts the lamps in the world; `jump` moves the lights at once, for when the player has been moved. */
  shine(all: readonly RoomLight[], floor: number, place: THREE.Matrix4 | null, x: number, z: number, dt: number, strength: number, jump = false): void {
    const moved = Math.hypot(x - this.lastX, z - this.lastZ), leap = jump || moved > 12;
    if (leap || moved > 1) {
      const far = (l: RoomLight) => Math.hypot(l.x - x, l.z - z);
      this.near = all.filter((l) => l.floor === floor && Math.abs(l.x - x) < 70 && Math.abs(l.z - z) < 70).sort((a, b) => far(a) - far(b)).slice(0, this.budget);
      this.lastX = x; this.lastZ = z;
    }
    const spare = this.near.filter((l) => !this.slots.some((s) => s.lamp === l));
    this.slots.forEach((s, i) => {
      s.light.visible = i < this.budget;
      if (!s.light.visible) { s.lamp = null; s.level = 0; return; }
      const stays = s.lamp !== null && this.near.includes(s.lamp);
      s.level = THREE.MathUtils.clamp(s.level + (stays ? dt : -dt) * 3.5, 0, 1);
      if (!stays && (s.level === 0 || leap)) { s.lamp = spare.shift() ?? null; s.level = leap && s.lamp ? 1 : 0; }
      if (s.lamp) {
        s.light.position.set(s.lamp.x, s.lamp.y, s.lamp.z);
        if (place) s.light.position.applyMatrix4(place);
        s.light.color.setHex(s.lamp.color);
        s.light.distance = s.lamp.reach;
      }
      s.light.intensity = s.lamp ? s.lamp.power * s.level * strength : 0;
    });
  }
}

/** The light a street lamp gives, just under its head. */
export function streetLamp(x: number, y: number, z: number, dx: number, dz: number, { style }: Neighborhood['lamp']): RoomLight {
  const l = Math.hypot(dx, dz) || 1, [out, high, power, reach, color] = ({ arm: [1.4, 5.4, 68, 34, 0xffb770], globe: [0.3, 3.7, 34, 26, 0xffd096], mast: [2, 7.8, 95, 40, 0xffdcb4], string: [9, 5, 50, 30, 0xffae58] } as const)[style];
  return { floor: 0, x: x + (dx / l) * out, y: y + high, z: z + (dz / l) * out, color, power, reach };
}
