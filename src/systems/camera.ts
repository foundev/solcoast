import * as THREE from 'three';
import { GARAGE, GARAGE_ROOF, inGarage } from '../world/arenaSite';
import { clamp, forwardFromYaw, lerp, lerpAngle, wrapAngle } from '../core/math';
import type { PlayerState } from '../entities/player';
import type { VehicleState } from '../entities/vehicle';
import {
  getFloorFromPlayerY,
  FLOOR_STRIDE_Y,
  INTERIOR_ORIGIN_Y,
  getInteriorRoomAt,
  interiorLocalToWorld,
  type InteriorDef,
} from '../world/interiors';
import { clearShare } from '../world/venueNav';
import {
  ESTATE_LOTS,
  ESTATE_VARIANT_BLOCKS,
  estateLocalToWorld,
  RESPRAY_GARAGE_DEPTH,
  RESPRAY_GARAGE_WIDTH,
  RESPRAY_GARAGES,
} from '../world/cityData';

export type CameraMode = 'chase' | 'far' | 'hood';

/** The respray garage around this spot, if any. */
function garageAt(x: number, z: number): { minX: number; maxX: number; minZ: number; maxZ: number } | null {
  for (const g of RESPRAY_GARAGES) {
    const turned = Math.abs(Math.sin(g.yaw)) > 0.5, w = (turned ? RESPRAY_GARAGE_DEPTH : RESPRAY_GARAGE_WIDTH) / 2, d = (turned ? RESPRAY_GARAGE_WIDTH : RESPRAY_GARAGE_DEPTH) / 2;
    if (Math.abs(x - g.x) < w - 1 && Math.abs(z - g.z) < d - 1) return { minX: g.x - w, maxX: g.x + w, minZ: g.z - d, maxZ: g.z + d };
  }
  return null;
}

/** The arena garage, for somebody with a deck over their head. */
const underDeck = (x: number, z: number, y: number) => (inGarage(x, z) && y < GARAGE_ROOF - 1 ? GARAGE : null);

export class CameraController {
  public yaw = 0;
  public pitch = 0.24;
  public zoomOffset = 0;
  public mode: CameraMode = 'chase';

  private orbitCooldown = 0;
  private shakeIntensity = 0;
  private shakePhase = 0;
  private readonly currentPos = new THREE.Vector3(144, 6, 40);
  private readonly currentLook = new THREE.Vector3(144, 2, 24);
  private readonly tmpDesiredPos = new THREE.Vector3();
  private readonly tmpDesiredLook = new THREE.Vector3();
  /** Smoothed camera/look offsets from the followed anchor (car or player). Smoothing the offset
   * rather than the world position means the anchor's own motion is followed exactly: a world-space
   * lerp left the camera a frame-time-dependent distance behind a fast car (~0.7 m swing between a
   * 16 ms and a 33 ms frame at 40 m/s), which showed up as jitter whenever frame times varied. */
  private readonly offsetPos = new THREE.Vector3();
  private readonly offsetLook = new THREE.Vector3();
  private readonly tmpOffset = new THREE.Vector3();
  private lastAnchorKind: 'vehicle' | 'foot' | null = null;
  private initialized = false;

  /** World rect of the estate block (main/wing/garage) containing a point. */
  private estateBlockAt(x: number, z: number): { minX: number; maxX: number; minZ: number; maxZ: number } | null {
    for (const lot of ESTATE_LOTS) {
      if (Math.abs(x - lot.x) > 40 || Math.abs(z - lot.z) > 40) continue;
      const lx = (x - lot.x) * lot.facing;
      const lz = (z - lot.z) * lot.facing;
      for (const b of ESTATE_VARIANT_BLOCKS[lot.variant]) {
        if (Math.abs(lx - b.x) <= b.w / 2 && Math.abs(lz - b.z) <= b.d / 2) {
          const c = estateLocalToWorld(lot, b.x, b.z);
          return { minX: c.x - b.w / 2, maxX: c.x + b.w / 2, minZ: c.z - b.d / 2, maxZ: c.z + b.d / 2 };
        }
      }
    }
    return null;
  }

  public addImpactShake(strength: number): void {
    this.shakeIntensity = Math.min(0.65, Math.max(this.shakeIntensity, strength));
  }

  public snap(): void {
    this.initialized = false;
  }

  public cycleMode(): CameraMode {
    if (this.mode === 'chase') this.mode = 'far';
    else if (this.mode === 'far') this.mode = 'hood';
    else this.mode = 'chase';
    return this.mode;
  }

  public applyLookInput(mouseDX: number, mouseDY: number, wheelDelta: number): void {
    if (Math.abs(mouseDX) > 0.01 || Math.abs(mouseDY) > 0.01) {
      this.yaw = wrapAngle(this.yaw + mouseDX * 0.0038);
      this.pitch = clamp(this.pitch + mouseDY * 0.003, -0.08, 0.88);
      this.orbitCooldown = 2.2;
    }
    if (wheelDelta !== 0) {
      this.zoomOffset = clamp(this.zoomOffset + wheelDelta * 0.85, -2.5, 5.5);
    }
  }

  public update(
    camera: THREE.PerspectiveCamera,
    dt: number,
    player: PlayerState,
    activeVehicle: VehicleState | null,
    activeInterior?: InteriorDef | null,
    openDoorIds?: ReadonlySet<string>,
  ): void {
    const safeDt = clamp(dt, 0.001, 0.05);
    if (this.orbitCooldown > 0) {
      this.orbitCooldown = Math.max(0, this.orbitCooldown - safeDt);
    }

    const desiredPos = this.tmpDesiredPos;
    const desiredLook = this.tmpDesiredLook;
    let targetFov = 62;

    if (activeVehicle) {
      // Gently align chase camera behind the car when moving and user isn't orbiting
      const speedAbs = Math.abs(activeVehicle.speed);
      if (this.orbitCooldown <= 0 && speedAbs > 1.2) {
        const alignYaw = activeVehicle.speed >= -0.5 ? activeVehicle.yaw : wrapAngle(activeVehicle.yaw + Math.PI);
        this.yaw = lerpAngle(this.yaw, alignYaw, 1 - Math.exp(-safeDt * (3.2 + speedAbs * 0.08)));
        this.pitch = lerp(this.pitch, 0.22, 1 - Math.exp(-safeDt * 2.5));
      }

      const fwd = forwardFromYaw(activeVehicle.yaw);
      if (this.mode === 'hood') {
        desiredPos.set(
          activeVehicle.x + fwd.x * 0.45,
          activeVehicle.y + 1.55,
          activeVehicle.z + fwd.z * 0.45,
        );
        desiredLook.set(
          activeVehicle.x + fwd.x * 24,
          activeVehicle.y + 1.1,
          activeVehicle.z + fwd.z * 24,
        );
        targetFov = 68 + clamp(speedAbs / 55, 0, 1) * 10;
      } else {
        const baseDist = this.mode === 'far' ? 12.2 : 8.4;
        const speedPull = clamp(speedAbs / 52, 0, 1) * 2.4;
        const dist = clamp(baseDist + speedPull + this.zoomOffset, 5.5, 18);
        const horiz = Math.cos(this.pitch) * dist;
        const height = Math.sin(this.pitch) * dist + 1.85;
        const camFwd = forwardFromYaw(this.yaw);

        desiredPos.set(
          activeVehicle.x - camFwd.x * horiz,
          Math.max(activeVehicle.y + height, activeVehicle.y + 1.2),
          activeVehicle.z - camFwd.z * horiz,
        );
        // Inside a garage the chase cam stays inside the shell
        const decked = underDeck(activeVehicle.x, activeVehicle.z, activeVehicle.y), vehBlock = this.estateBlockAt(activeVehicle.x, activeVehicle.z) ?? garageAt(activeVehicle.x, activeVehicle.z) ?? decked;
        if (vehBlock) {
          desiredPos.x = clamp(desiredPos.x, vehBlock.minX + 0.7, vehBlock.maxX - 0.7);
          desiredPos.z = clamp(desiredPos.z, vehBlock.minZ + 0.7, vehBlock.maxZ - 0.7);
          desiredPos.y = clamp(desiredPos.y, activeVehicle.y + 1.0, activeVehicle.y + (decked ? 2.2 : 2.6));
        }
        desiredLook.set(
          activeVehicle.x + fwd.x * 4.2,
          activeVehicle.y + 1.35,
          activeVehicle.z + fwd.z * 4.2,
        );
        targetFov = 62 + clamp(speedAbs / 54, 0, 1) * 14;
      }
    } else {
      // Smooth 3rd-person on-foot orbit camera (tighter & wall-clamped inside building interiors!)
      const decked = activeInterior ? null : underDeck(player.x, player.z, player.y), estateBlock = activeInterior ? null : this.estateBlockAt(player.x, player.z) ?? decked;
      const interiorLike = Boolean(activeInterior || estateBlock);
      const dist = interiorLike
        ? clamp(3.1 + this.zoomOffset * 0.35, 1.7, 4.8)
        : clamp(5.2 + this.zoomOffset * 0.65, 3.0, 9.5);
      const horiz = Math.cos(this.pitch) * dist;
      const height = Math.sin(this.pitch) * dist + (interiorLike ? 1.55 : 1.75);
      const camFwd = forwardFromYaw(this.yaw);

      let px = player.x - camFwd.x * horiz;
      let py = Math.max(player.y + height, player.y + 0.8);
      let pz = player.z - camFwd.z * horiz;

      if (activeInterior) {
        const floor = getFloorFromPlayerY(player.y, activeInterior);
        const room = getInteriorRoomAt(activeInterior, player.x, player.z, floor);
        const camRoom = getInteriorRoomAt(activeInterior, px, pz, floor);
        const camInsideRoom =
          px >= camRoom.minX + 0.45 &&
          px <= camRoom.maxX - 0.45 &&
          pz >= camRoom.minZ + 0.45 &&
          pz <= camRoom.maxZ - 0.45;
        if (!camInsideRoom) {
          px = clamp(px, room.minX + 0.55, room.maxX - 0.55);
          pz = clamp(pz, room.minZ + 0.55, room.maxZ - 0.55);
        }
        // Stay on the player's side of walls and shut doors.
        const away = Math.hypot(px - player.x, pz - player.z), share = clearShare(activeInterior, floor, openDoorIds, player.x, player.z, px, pz);
        if (share < 1 && away > 0.01) {
          const keep = Math.max(0.45, share * away - 0.3) / away;
          px = player.x + (px - player.x) * Math.min(1, keep);
          pz = player.z + (pz - player.z) * Math.min(1, keep);
        }
        const ceilH = Math.min(room.height, camRoom.height);
        py = clamp(py, player.y + 0.9, player.y + ceilH - 0.5);
        if (activeInterior.eyeFloor) py = Math.max(py, INTERIOR_ORIGIN_Y + floor * FLOOR_STRIDE_Y + activeInterior.eyeFloor(floor, px, pz) + 1);
      } else if (estateBlock) {
        // Inside a Palmetto mansion: keep the camera inside the shell so the
        // stucco/roof outside never blocks the view of the room you're in.
        px = clamp(px, estateBlock.minX + 0.55, estateBlock.maxX - 0.55);
        pz = clamp(pz, estateBlock.minZ + 0.55, estateBlock.maxZ - 0.55);
        py = clamp(py, player.y + 0.9, player.y + 2.45);
      }

      desiredPos.set(px, py, pz);
      desiredLook.set(
        player.x + camFwd.x * (interiorLike ? 1.8 : 2.2),
        player.y + 1.45,
        player.z + camFwd.z * (interiorLike ? 1.8 : 2.2),
      );
      targetFov = player.sprinting ? 66 : 60;
    }

    const anchorX = activeVehicle ? activeVehicle.x : player.x;
    const anchorY = activeVehicle ? activeVehicle.y : player.y;
    const anchorZ = activeVehicle ? activeVehicle.z : player.z;
    const anchorKind = activeVehicle ? 'vehicle' : 'foot';
    const targetOffset = this.tmpOffset.set(desiredPos.x - anchorX, desiredPos.y - anchorY, desiredPos.z - anchorZ);
    if (!this.initialized || anchorKind !== this.lastAnchorKind || this.offsetPos.distanceToSquared(targetOffset) > 36) {
      // First frame, entering/leaving a car, or crossing a doorway clamp: snap instead of swinging.
      this.offsetPos.copy(targetOffset);
      this.offsetLook.set(desiredLook.x - anchorX, desiredLook.y - anchorY, desiredLook.z - anchorZ);
      this.initialized = true;
    } else {
      const followRate = activeVehicle && this.mode === 'hood' ? 28 : 11;
      this.offsetPos.lerp(targetOffset, 1 - Math.exp(-safeDt * followRate));
      targetOffset.set(desiredLook.x - anchorX, desiredLook.y - anchorY, desiredLook.z - anchorZ);
      this.offsetLook.lerp(targetOffset, 1 - Math.exp(-safeDt * 14));
    }
    this.lastAnchorKind = anchorKind;
    this.currentPos.set(anchorX + this.offsetPos.x, anchorY + this.offsetPos.y, anchorZ + this.offsetPos.z);
    this.currentLook.set(anchorX + this.offsetLook.x, anchorY + this.offsetLook.y, anchorZ + this.offsetLook.z);

    camera.position.copy(this.currentPos);
    if (this.shakeIntensity > 0.005) {
      this.shakePhase += safeDt * 48;
      camera.position.x += Math.sin(this.shakePhase * 1.3) * this.shakeIntensity;
      camera.position.y += Math.cos(this.shakePhase * 1.9) * this.shakeIntensity * 0.7;
      camera.position.z += Math.sin(this.shakePhase * 1.7 + 1.1) * this.shakeIntensity;
      this.shakeIntensity *= Math.exp(-9.5 * safeDt);
    } else {
      this.shakeIntensity = 0;
    }
    if (activeInterior) {
      const floor = getFloorFromPlayerY(player.y, activeInterior);
      const wPos = interiorLocalToWorld(
        activeInterior,
        camera.position.x,
        camera.position.y,
        camera.position.z,
        floor,
      );
      const wLook = interiorLocalToWorld(
        activeInterior,
        this.currentLook.x,
        this.currentLook.y,
        this.currentLook.z,
        floor,
      );
      camera.position.set(wPos.x, wPos.y, wPos.z);
      camera.lookAt(wLook.x, wLook.y, wLook.z);
    } else {
      camera.lookAt(this.currentLook);
    }
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-safeDt * 6));
      camera.updateProjectionMatrix();
    }
  }
}
