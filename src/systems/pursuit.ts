import * as THREE from 'three';
import { clamp, distXZ, forwardFromYaw, lerpAngle, resolveCircleAABB, yawFromDir, type AABB } from '../core/math';
import { forEachNearbyAABB } from '../core/spatialGrid';
import type { CarModelKind } from '../world/assets';
import { getGroundHeight, isDeepWater } from '../world/cityData';
import type { TrafficNode } from '../world/types';

export interface PursuitCruiser {
  id: number;
  active: boolean;
  modelKind: 'suv' | 'gt';
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  maxSpeed: number;
  stuckTimer: number;
}

export interface PursuitUpdateEvent {
  type: 'heat-dropped' | 'evaded' | 'contact';
  heatLevel: number;
  message?: string;
}

const MAX_CRUISERS = 6;
const EVADE_SECONDS = 16;

export class PursuitManager {
  public heatLevel: 0 | 1 | 2 | 3 = 0;
  public evadeProgressSec = 0;
  public readonly cruisers: PursuitCruiser[] = [];
  private contactCooldown = 0;

  constructor() {
    for (let i = 0; i < MAX_CRUISERS; i++) {
      this.cruisers.push({
        id: i,
        active: false,
        modelKind: i % 2 === 0 ? 'suv' : 'gt',
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vz: 0,
        yaw: 0,
        speed: 0,
        maxSpeed: i % 2 === 0 ? 44 : 52,
        stuckTimer: 0,
      });
    }
  }

  public setHeat(level: 0 | 1 | 2 | 3, nodes?: TrafficNode[], playerX = 0, playerZ = 0): void {
    const clamped = clamp(Math.round(level), 0, 3) as 0 | 1 | 2 | 3;
    this.heatLevel = clamped;
    this.evadeProgressSec = 0;
    const targetCount = clamped * 2;
    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (i < targetCount) {
        if (!c.active) {
          this.spawnCruiser(c, nodes ?? [], playerX, playerZ, i);
        }
      } else {
        c.active = false;
        c.speed = 0;
      }
    }
  }

  public raiseHeat(minLevel: 1 | 2 | 3, nodes?: TrafficNode[], playerX = 0, playerZ = 0): void {
    if (minLevel > this.heatLevel) {
      this.setHeat(minLevel, nodes, playerX, playerZ);
    } else {
      this.evadeProgressSec = 0;
    }
  }

  public clearHeat(): void {
    this.setHeat(0);
  }

  private spawnCruiser(
    c: PursuitCruiser,
    nodes: TrafficNode[],
    playerX: number,
    playerZ: number,
    slotIdx: number,
  ): void {
    let best: TrafficNode | null = null;
    let bestScore = Infinity;
    for (const n of nodes) {
      const d = distXZ(n.x, n.z, playerX, playerZ);
      if (d < 75 || d > 195) continue;
      const score = Math.abs(d - (110 + slotIdx * 14));
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    const sx = best ? best.x : playerX - 95;
    const sz = best ? best.z : playerZ - 95;
    c.active = true;
    c.x = sx;
    c.z = sz;
    c.y = getGroundHeight(sx, sz);
    c.yaw = yawFromDir(playerX - sx, playerZ - sz);
    c.speed = 18;
    c.vx = Math.sin(c.yaw) * c.speed;
    c.vz = -Math.cos(c.yaw) * c.speed;
    c.stuckTimer = 0;
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    nodes: TrafficNode[],
    colliders: AABB[],
    inInterior: boolean,
  ): PursuitUpdateEvent | null {
    if (this.heatLevel === 0) return null;
    if (this.contactCooldown > 0) {
      this.contactCooldown = Math.max(0, this.contactCooldown - dt);
    }

    let nearestDist = Infinity;
    let contactEvent = false;

    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (!c.active) continue;

      const dist = distXZ(c.x, c.z, playerX, playerZ);
      if (dist > 260) {
        this.spawnCruiser(c, nodes, playerX, playerZ, i);
        continue;
      }

      if (dist < nearestDist) nearestDist = dist;

      // Steer smoothly toward intercept point near player
      const targetYaw = yawFromDir(playerX - c.x, playerZ - c.z);
      const turnRate = dist < 24 ? 3.2 : 2.3;
      c.yaw = lerpAngle(c.yaw, targetYaw, Math.min(1, dt * turnRate));

      const desiredSpeed = inInterior
        ? 0
        : dist > 45
          ? c.maxSpeed
          : dist > 14
            ? c.maxSpeed * 0.8
            : c.maxSpeed * 0.55;
      c.speed += clamp(desiredSpeed - c.speed, -22 * dt, 18 * dt);

      const fwd = forwardFromYaw(c.yaw);
      const nextX = c.x + fwd.x * c.speed * dt;
      const nextZ = c.z + fwd.z * c.speed * dt;

      if (!isDeepWater(nextX, nextZ)) {
        c.x = nextX;
        c.z = nextZ;
      } else {
        c.yaw += Math.PI * 0.5;
        c.speed *= 0.4;
      }

      let hitWall = false;
      forEachNearbyAABB(colliders, c.x, c.z, 2.5, (box) => {
        const res = resolveCircleAABB(c.x, c.z, 1.9, box);
        if (res.hit) {
          c.x += res.dx;
          c.z += res.dz;
          hitWall = true;
        }
      });

      if (hitWall) {
        c.speed *= 0.55;
        c.stuckTimer += dt;
        if (c.stuckTimer > 2.2) {
          this.spawnCruiser(c, nodes, playerX, playerZ, i);
        }
      } else {
        c.stuckTimer = Math.max(0, c.stuckTimer - dt);
      }

      c.y = getGroundHeight(c.x, c.z);
      c.vx = fwd.x * c.speed;
      c.vz = fwd.z * c.speed;

      if (!inInterior && dist < 4.3 && this.contactCooldown <= 0) {
        this.contactCooldown = 3.0;
        contactEvent = true;
      }
    }

    // Evasion timer: staying > 95m away from every cruiser cools down City Heat!
    if (nearestDist > 95 && !inInterior) {
      this.evadeProgressSec += dt;
      if (this.evadeProgressSec >= EVADE_SECONDS) {
        this.evadeProgressSec = 0;
        const nextLevel = (this.heatLevel - 1) as 0 | 1 | 2;
        this.setHeat(nextLevel, nodes, playerX, playerZ);
        if (nextLevel === 0) {
          return {
            type: 'evaded',
            heatLevel: 0,
            message: 'PURSUIT EVADED! City Heat cleared — streets are quiet again.',
          };
        }
        return {
          type: 'heat-dropped',
          heatLevel: nextLevel,
          message: `Patrol losing visual — City Heat dropped to Level ${nextLevel}!`,
        };
      }
    } else if (!inInterior) {
      this.evadeProgressSec = Math.max(0, this.evadeProgressSec - dt * 0.6);
    }

    if (contactEvent) {
      return {
        type: 'contact',
        heatLevel: this.heatLevel,
        message: 'Patrol interceptor closing in! Hit a Respray Bay or outrun them!',
      };
    }

    return null;
  }
}

export interface PursuitRenderer {
  root: THREE.Group;
  attachGltfCars: (cloneCar: (kind: CarModelKind) => THREE.Group | null) => void;
  sync: (manager: PursuitManager, elapsed: number) => void;
}

export function createPursuitRenderer(scene: THREE.Scene): PursuitRenderer {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0f1726, metalness: 0.72, roughness: 0.25 });
  const redMat = new THREE.MeshBasicMaterial({ color: 0xff2244 });
  const blueMat = new THREE.MeshBasicMaterial({ color: 0x22ccff });

  const handles = Array.from({ length: MAX_CRUISERS }, () => {
    const g = new THREE.Group();
    g.visible = false;

    const fallback = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.35, 4.5), bodyMat);
    fallback.position.y = 0.75;
    g.add(fallback);

    const modelSlot = new THREE.Group();
    g.add(modelSlot);

    // Flashing red/blue LED patrol roof lightbar
    const barGroup = new THREE.Group();
    barGroup.position.set(0, 1.68, 0.05);
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.1, 0.26), bodyMat);
    const redLamp = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.22), redMat.clone());
    redLamp.position.x = -0.28;
    const blueLamp = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.22), blueMat.clone());
    blueLamp.position.x = 0.28;
    barGroup.add(barBase, redLamp, blueLamp);
    g.add(barGroup);

    root.add(g);
    return { group: g, fallback, modelSlot, redLamp, blueLamp, barGroup };
  });

  scene.add(root);

  return {
    root,
    attachGltfCars(cloneCar) {
      handles.forEach((h, i) => {
        const kind: CarModelKind = i % 2 === 0 ? 'suv' : 'gt';
        const model = cloneCar(kind);
        if (!model) return;
        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            if (/body|paint|exterior/i.test(obj.name) || /body|paint/i.test(obj.material.name)) {
              obj.material = bodyMat;
            }
          }
        });
        h.modelSlot.add(model);
        h.fallback.visible = false;
        h.barGroup.position.y = kind === 'suv' ? 1.88 : 1.44;
      });
    },
    sync(manager, elapsed) {
      const flash = Math.sin(elapsed * 16) > 0;
      for (let i = 0; i < handles.length; i++) {
        const c = manager.cruisers[i];
        const h = handles[i];
        h.group.visible = c.active;
        if (!c.active) continue;
        h.group.position.set(c.x, c.y, c.z);
        h.group.rotation.y = -c.yaw;
        (h.redLamp.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0xff2244 : 0x330812);
        (h.blueLamp.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0x081e33 : 0x22ccff);
      }
    },
  };
}
