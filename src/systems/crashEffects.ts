import * as THREE from 'three';

interface CrashSpark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  colorHex: number;
}

interface PuffParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  size0: number;
  size1: number;
  age: number;
  maxAge: number;
  colorHex: number;
}

interface HydrantGeyser {
  x: number;
  y: number;
  z: number;
  remaining: number;
  emitAccum: number;
}

export type HitBurstKind = 'flesh' | 'metal' | 'wood' | 'block';

const MAX_SPARKS = 90;
const MAX_PUFFS = 240;
const MAX_GEYSERS = 8;

function pushPooledParticle<T extends object>(pool: T[], limit: number, next: T): void {
  if (pool.length >= limit) {
    const reused = pool.shift()!;
    Object.assign(reused, next);
    pool.push(reused);
  } else {
    pool.push(next);
  }
}

/**
 * Pooled instanced crash-sparks and combat/damage/geyser particle VFX system.
 */
export class CrashEffectsSystem {
  private readonly sparks: CrashSpark[] = [];
  private readonly puffs: PuffParticle[] = [];
  private readonly geysers: HydrantGeyser[] = [];
  private readonly inst: THREE.InstancedMesh;
  private readonly puffInst: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.34);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.inst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.inst.count = 0;
    this.inst.frustumCulled = false;
    this.inst.visible = false;
    scene.add(this.inst);

    const puffGeo = new THREE.IcosahedronGeometry(0.32, 0);
    const puffMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.puffInst = new THREE.InstancedMesh(puffGeo, puffMat, MAX_PUFFS);
    this.puffInst.count = 0;
    this.puffInst.frustumCulled = false;
    this.puffInst.visible = false;
    scene.add(this.puffInst);
  }

  public spawnSparks(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    intensity: number,
  ): void {
    const count = Math.min(18, Math.max(5, Math.round(intensity * 1.1)));
    for (let i = 0; i < count; i++) {
      const hot = i % 3 === 0 ? 0xfff5c2 : i % 3 === 1 ? 0xffb336 : 0xff621a;
      const speed = 4 + Math.random() * Math.min(14, intensity * 0.85);
      const spreadX = nx + (Math.random() - 0.5) * 1.4;
      const spreadZ = nz + (Math.random() - 0.5) * 1.4;
      const sLen = Math.hypot(spreadX, spreadZ) || 1;
      pushPooledParticle(this.sparks, MAX_SPARKS, {
        x: x + (Math.random() - 0.5) * 0.35,
        y: y + 0.45 + Math.random() * 0.4,
        z: z + (Math.random() - 0.5) * 0.35,
        vx: (spreadX / sLen) * speed,
        vy: 2.2 + Math.random() * 4.8,
        vz: (spreadZ / sLen) * speed,
        age: 0,
        maxAge: 0.24 + Math.random() * 0.28,
        colorHex: hot,
      });
    }
  }

  public spawnHitBurst(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    kind: HitBurstKind,
  ): void {
    if (kind === 'metal') {
      this.spawnSparks(x, y, z, nx, nz, 5);
    } else if (kind === 'block') {
      this.spawnSparks(x, y, z, nx, nz, 3);
    }

    const palette =
      kind === 'wood'
        ? [0xc59a6b, 0x9b7148, 0xe2c799]
        : kind === 'metal'
          ? [0xd6dde6, 0x8d99a8, 0xffd07a]
          : kind === 'block'
            ? [0xa6ecff, 0xffffff, 0x52c8ff]
            : [0xfff0df, 0xe8b59a, 0xd8d0c8];
    const count = kind === 'flesh' ? 5 : 7;
    for (let i = 0; i < count; i++) {
      const spreadX = nx * 0.9 + (Math.random() - 0.5) * 1.6;
      const spreadZ = nz * 0.9 + (Math.random() - 0.5) * 1.6;
      const speed = 1.6 + Math.random() * 2.8;
      pushPooledParticle(this.puffs, MAX_PUFFS, {
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + (Math.random() - 0.5) * 0.2,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: spreadX * speed,
        vy: 1.0 + Math.random() * 2.4,
        vz: spreadZ * speed,
        gravity: kind === 'wood' ? 11 : 4.5,
        drag: 3.0,
        size0: kind === 'wood' ? 0.24 : 0.28,
        size1: kind === 'flesh' ? 0.55 : 0.68,
        age: 0,
        maxAge: 0.26 + Math.random() * 0.18,
        colorHex: palette[i % palette.length],
      });
    }
  }

  public spawnExplosion(x: number, y: number, z: number): void {
    this.spawnSparks(x, y + 0.3, z, 0, 1, 18);
    this.spawnSparks(x, y + 0.5, z, 1, 0, 16);

    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 2.5 + Math.random() * 7.5;
      const isFire = i < 13;
      const colorHex = isFire
        ? i % 3 === 0
          ? 0xfff0a0
          : i % 3 === 1
            ? 0xff8c1a
            : 0xff3d00
        : i % 2 === 0
          ? 0x30343b
          : 0x4d525c;
      pushPooledParticle(this.puffs, MAX_PUFFS, {
        x: x + Math.cos(ang) * 0.5,
        y: y + 0.35 + Math.random() * 0.6,
        z: z + Math.sin(ang) * 0.5,
        vx: Math.cos(ang) * speed,
        vy: (isFire ? 3.5 : 4.8) + Math.random() * 5.2,
        vz: Math.sin(ang) * speed,
        gravity: isFire ? -1.2 : -1.8,
        drag: isFire ? 2.4 : 1.6,
        size0: isFire ? 0.85 : 1.1,
        size1: isFire ? 2.3 : 3.4,
        age: 0,
        maxAge: isFire ? 0.42 + Math.random() * 0.28 : 0.9 + Math.random() * 0.65,
        colorHex,
      });
    }
  }

  public spawnHydrantGeyser(x: number, y: number, z: number): void {
    if (this.geysers.length >= MAX_GEYSERS) {
      this.geysers.shift();
    }
    this.geysers.push({ x, y, z, remaining: 16.0, emitAccum: 0 });
    this.emitWaterSpray(x, y, z, 14);
  }

  public spawnTrafficSmoke(x: number, y: number, z: number, critical: boolean): void {
    const count = critical ? 2 : 1;
    for (let i = 0; i < count; i++) {
      pushPooledParticle(this.puffs, MAX_PUFFS, {
        x: x + (Math.random() - 0.5) * 0.4,
        y: y + Math.random() * 0.25,
        z: z + (Math.random() - 0.5) * 0.4,
        vx: (Math.random() - 0.5) * 0.9,
        vy: 1.8 + Math.random() * 1.4,
        vz: (Math.random() - 0.5) * 0.9,
        gravity: -0.9,
        drag: 1.0,
        size0: critical ? 0.42 : 0.32,
        size1: critical ? 1.45 : 1.05,
        age: 0,
        maxAge: critical ? 0.95 : 0.72,
        colorHex: critical ? (i === 0 ? 0x262930 : 0xff7b29) : 0x6f7885,
      });
    }
  }

  private emitWaterSpray(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spread = 0.6 + Math.random() * 2.2;
      pushPooledParticle(this.puffs, MAX_PUFFS, {
        x: x + (Math.random() - 0.5) * 0.14,
        y: y + 0.15,
        z: z + (Math.random() - 0.5) * 0.14,
        vx: Math.cos(ang) * spread,
        vy: 8.6 + Math.random() * 4.4,
        vz: Math.sin(ang) * spread,
        gravity: 20,
        drag: 0.4,
        size0: 0.26,
        size1: 0.62,
        age: 0,
        maxAge: 0.55 + Math.random() * 0.28,
        colorHex: i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xb5f3ff : 0x66dbff,
      });
    }
  }

  public update(dt: number): void {
    const stepDt = Math.min(dt, 0.1);
    for (let i = this.geysers.length - 1; i >= 0; i--) {
      const g = this.geysers[i];
      g.remaining -= stepDt;
      if (g.remaining <= 0) {
        this.geysers.splice(i, 1);
        continue;
      }
      g.emitAccum += stepDt;
      while (g.emitAccum >= 0.045) {
        g.emitAccum -= 0.045;
        this.emitWaterSpray(g.x, g.y, g.z, 3);
      }
    }

    this.updateSparks(stepDt);
    this.updatePuffs(stepDt);
  }

  private updateSparks(dt: number): void {
    if (this.sparks.length === 0) {
      if (this.inst.visible) {
        this.inst.count = 0;
        this.inst.visible = false;
      }
      return;
    }

    const dummy = this.dummy;
    const tmpColor = this.tmpColor;
    let outIdx = 0;

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy -= 18 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const fade = 1 - s.age / s.maxAge;
      dummy.position.set(s.x, s.y, s.z);
      dummy.lookAt(s.x + s.vx, s.y + s.vy, s.z + s.vz);
      dummy.scale.set(fade, fade, 0.45 + fade * 0.55);
      dummy.updateMatrix();
      this.inst.setMatrixAt(outIdx, dummy.matrix);
      tmpColor.setHex(s.colorHex).multiplyScalar(fade);
      this.inst.setColorAt(outIdx, tmpColor);
      outIdx++;
    }

    this.inst.count = outIdx;
    this.inst.visible = outIdx > 0;
    if (outIdx > 0) {
      this.inst.instanceMatrix.needsUpdate = true;
      if (this.inst.instanceColor) this.inst.instanceColor.needsUpdate = true;
    }
  }

  private updatePuffs(dt: number): void {
    if (this.puffs.length === 0) {
      if (this.puffInst.visible) {
        this.puffInst.count = 0;
        this.puffInst.visible = false;
      }
      return;
    }

    const dummy = this.dummy;
    const tmpColor = this.tmpColor;
    let outIdx = 0;

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.puffs.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.08, p.y + p.vy * dt);
      p.z += p.vz * dt;

      const t = p.age / p.maxAge;
      const scale = p.size0 + (p.size1 - p.size0) * t;
      const fade = 1 - t * t;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(t * 2.1, t * 1.4, 0);
      dummy.scale.setScalar(Math.max(0.05, scale * (0.35 + fade * 0.65)));
      dummy.updateMatrix();
      this.puffInst.setMatrixAt(outIdx, dummy.matrix);
      tmpColor.setHex(p.colorHex).multiplyScalar(0.35 + fade * 0.65);
      this.puffInst.setColorAt(outIdx, tmpColor);
      outIdx++;
    }

    this.puffInst.count = outIdx;
    this.puffInst.visible = outIdx > 0;
    if (outIdx > 0) {
      this.puffInst.instanceMatrix.needsUpdate = true;
      if (this.puffInst.instanceColor) this.puffInst.instanceColor.needsUpdate = true;
    }
  }
}
