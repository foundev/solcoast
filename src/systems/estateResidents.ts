import * as THREE from 'three';
import { createHumanRigController, type HumanRigController } from '../entities/humanRig';
import { clamp, distXZ, lerpAngle, yawFromDir, type AABB } from '../core/math';
import { forEachNearbyAABB } from '../core/spatialGrid';
import {
  ESTATE_HOUSES,
  ESTATE_LOTS,
  estateLocalToWorld,
  getGroundHeight,
} from '../world/cityData';
import {
  buildResidentGraph,
  estateOccupancyFor,
  findResidentPath,
  residentGraphNode,
  type EstateHouseSecurity,
  type ResidentGraph,
} from './estateSecurity';
import type { ClonedPerson } from '../world/assets';

export type ResidentMode = 'wander' | 'toPanel' | 'downed' | 'hiding';

interface ResidentInstance {
  lotIndex: number;
  root: THREE.Group;
  holder: THREE.Group;
  rig: HumanRigController | null;
  graph: ResidentGraph;
  currentNodeId: string;
  prevNodeId: string | null;
  pathIds: string[];
  x: number;
  z: number;
  currentYaw: number;
  pauseLeftSec: number;
  mode: ResidentMode;
  panelReachedFlag: boolean;
  downedBlend: number;
}

const WANDER_SPEED = 1.5;
const PANEL_SPEED = 5.2;
const HIDE_SPEED = 3.4;
const SEE_RANGE = 13;
const SEE_HALF_ANGLE = (62 * Math.PI) / 180;

/**
 * The residents of Palmetto Estates mansions: cloned figures who wander
 * their own house through the real door gaps, sprint for the foyer alarm
 * panel when they spot an intruder, hide in the wing suite after tripping
 * it, or lie knocked out after a silent takedown.
 */
export class EstateResidents {
  private readonly residents = new Map<number, ResidentInstance>();
  private readonly colliders: readonly AABB[];

  constructor(scene: THREE.Scene, colliders: readonly AABB[]) {
    this.colliders = colliders;
    const root = new THREE.Group();
    root.name = 'estate-residents';
    scene.add(root);
    const shadowGeo = new THREE.CircleGeometry(0.55, 18);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false,
    });
    ESTATE_LOTS.forEach((lot, lotIndex) => {
      const tier = ESTATE_HOUSES[lotIndex].tier;
      if (!estateOccupancyFor(lotIndex, tier).occupied) return;
      const graph = buildResidentGraph(lotIndex);
      const startNode = residentGraphNode(graph, graph.startId);
      const start = estateLocalToWorld(lot, startNode.x, startNode.z);
      const g = new THREE.Group();
      g.position.set(start.x, getGroundHeight(start.x, start.z), start.z);
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.04;
      g.add(shadow);
      const holder = new THREE.Group();
      g.add(holder);
      root.add(g);
      this.residents.set(lotIndex, {
        lotIndex,
        root: g,
        holder,
        rig: null,
        graph,
        currentNodeId: graph.startId,
        prevNodeId: null,
        pathIds: [],
        x: start.x,
        z: start.z,
        currentYaw: lot.facing > 0 ? 0 : Math.PI,
        pauseLeftSec: 1 + (lotIndex % 4),
        mode: 'wander',
        panelReachedFlag: false,
        downedBlend: 0,
      });
    });
  }

  attachGltfPeople(clonePerson: (idx: number) => ClonedPerson | null): void {
    for (const inst of this.residents.values()) {
      const cloned = clonePerson(inst.lotIndex * 2 + 7);
      if (!cloned) continue;
      cloned.scene.position.y = 0;
      cloned.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      inst.holder.add(cloned.scene);
      const rig = createHumanRigController(cloned.scene, cloned.animations, cloned.preferredWalkClip);
      rig.update(0.016, 0, false, true, inst.lotIndex * 0.7);
      inst.rig = rig;
    }
  }

  setMode(lotIndex: number, mode: ResidentMode): void {
    const inst = this.residents.get(lotIndex);
    if (!inst || inst.mode === mode) return;
    inst.mode = mode;
    inst.pauseLeftSec = 0;
    inst.panelReachedFlag = false;
    if (mode === 'toPanel') {
      inst.pathIds = findResidentPath(inst.graph, inst.currentNodeId, inst.graph.foyerId);
    } else if (mode === 'hiding' && inst.graph.wingId) {
      inst.pathIds = findResidentPath(inst.graph, inst.currentNodeId, inst.graph.wingId);
    } else {
      inst.pathIds = [];
    }
  }

  /** Consumed by main: true once (then resets) when a fleeing resident arrives at the panel. */
  consumePanelReached(lotIndex: number): boolean {
    const inst = this.residents.get(lotIndex);
    if (!inst?.panelReachedFlag) return false;
    inst.panelReachedFlag = false;
    return true;
  }

  getPos(lotIndex: number): { x: number; z: number } | null {
    const inst = this.residents.get(lotIndex);
    return inst ? { x: inst.x, z: inst.z } : null;
  }

  hasResident(lotIndex: number): boolean {
    return this.residents.has(lotIndex);
  }

  /** Line-of-sight + facing-cone check against the blueprint colliders. */
  seesPlayer(lotIndex: number, playerX: number, playerZ: number): boolean {
    const inst = this.residents.get(lotIndex);
    if (!inst || inst.mode === 'downed') return false;
    const d = distXZ(inst.x, inst.z, playerX, playerZ);
    if (d > SEE_RANGE) return false;
    if (d > 2.6) {
      const fx = Math.sin(inst.currentYaw);
      const fz = -Math.cos(inst.currentYaw);
      const dx = (playerX - inst.x) / (d || 1);
      const dz = (playerZ - inst.z) / (d || 1);
      const dot = fx * dx + fz * dz;
      if (dot < Math.cos(SEE_HALF_ANGLE)) return false;
    }
    // Sample the sight line: walls/furniture between you block the view (O(1) spatial grid lookup)
    const steps = Math.max(2, Math.ceil(d / 0.8));
    let blocked = false;
    const midX = (inst.x + playerX) * 0.5;
    const midZ = (inst.z + playerZ) * 0.5;
    const queryRadius = d * 0.5 + 0.5;
    forEachNearbyAABB(this.colliders, midX, midZ, queryRadius, (box) => {
      if (blocked) return;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const sx = inst.x + (playerX - inst.x) * t;
        const sz = inst.z + (playerZ - inst.z) * t;
        if (sx > box.minX - 0.15 && sx < box.maxX + 0.15 && sz > box.minZ - 0.15 && sz < box.maxZ + 0.15) {
          blocked = true;
          return;
        }
      }
    });
    return !blocked;
  }

  update(
    dt: number,
    elapsed: number,
    playerX: number,
    playerZ: number,
    security: readonly EstateHouseSecurity[],
    activeInterior: string | null,
  ): void {
    for (const inst of this.residents.values()) {
      const sec = security[inst.lotIndex];
      if (!sec || sec.occupied === false) {
        inst.root.visible = false;
        continue;
      }
      const dPlayer = distXZ(playerX, playerZ, inst.x, inst.z);
      const visible = activeInterior === null && dPlayer < 125;
      inst.root.visible = visible;
      if (!visible) continue;

      const lot = ESTATE_LOTS[inst.lotIndex];
      const isDowned = inst.mode === 'downed';
      inst.downedBlend = clamp(inst.downedBlend + (isDowned ? dt * 3.2 : -dt * 3.2), 0, 1);

      let moving = false;
      let speed = 0;
      if (!isDowned) {
        if (inst.pauseLeftSec > 0) {
          inst.pauseLeftSec -= dt;
          // Idle: slow look-around drift
          inst.currentYaw += Math.sin(elapsed * 0.6 + inst.lotIndex * 1.7) * dt * 0.25;
        } else {
          const targetId = inst.pathIds[0];
          if (targetId) {
            const node = residentGraphNode(inst.graph, targetId);
            const wp = estateLocalToWorld(lot, node.x, node.z);
            const dx = wp.x - inst.x;
            const dz = wp.z - inst.z;
            const dist = Math.hypot(dx, dz);
            speed = inst.mode === 'toPanel' ? PANEL_SPEED : inst.mode === 'hiding' ? HIDE_SPEED : WANDER_SPEED;
            if (dist < 0.35) {
              inst.prevNodeId = inst.currentNodeId;
              inst.currentNodeId = targetId;
              inst.pathIds.shift();
              if (inst.mode === 'toPanel' && inst.currentNodeId === inst.graph.foyerId) {
                inst.panelReachedFlag = true;
              } else if (inst.mode === 'wander') {
                inst.pauseLeftSec = 2.5 + ((inst.lotIndex * 7 + inst.currentNodeId.length * 3) % 5);
              }
            } else {
              const stepLen = Math.min(dist, speed * dt);
              inst.x += (dx / dist) * stepLen;
              inst.z += (dz / dist) * stepLen;
              const desiredYaw = yawFromDir(dx, dz);
              inst.currentYaw = lerpAngle(inst.currentYaw, desiredYaw, clamp(dt * 6, 0, 1));
              moving = true;
            }
          } else if (inst.mode === 'wander') {
            // Pick the next hop (avoid bouncing straight back most of the time)
            const options = (inst.graph.edges.get(inst.currentNodeId) ?? []).filter(
              (id) => inst.prevNodeId === null || id !== inst.prevNodeId || Math.random() < 0.25,
            );
            const next = options[Math.floor(Math.random() * options.length)] ?? inst.currentNodeId;
            inst.pathIds = [next];
          }
          // toPanel/hiding with empty path: stand at destination
        }
      }

      const groundY = getGroundHeight(inst.x, inst.z);
      inst.root.position.set(inst.x, groundY + inst.downedBlend * 0.12, inst.z);
      inst.root.rotation.y = -inst.currentYaw;
      inst.root.rotation.x = -1.45 * inst.downedBlend;

      if (inst.rig && dPlayer < 65) {
        if (isDowned && inst.downedBlend > 0.85) {
          inst.rig.update(0.001, 0, false, true, elapsed, true);
        } else {
          inst.rig.update(dt, moving ? speed : 0, inst.mode === 'toPanel' && moving, true, elapsed + inst.lotIndex);
        }
      }
    }
  }
}
