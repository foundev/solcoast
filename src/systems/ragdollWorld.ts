import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { clamp, forwardFromYaw, rightFromYaw, wrapAngle, yawFromDir } from '../core/math';
import { buildGetUpStageQuats, getAvatarRestPose } from '../entities/humanRig';
import { getGroundHeight } from '../world/cityData';
import type { CityBlueprint } from '../world/types';
import type { TrafficCarState } from '../entities/traffic';
import type { VehicleState } from '../entities/vehicle';

export interface RagdollImpactSpec {
  /** Linear impulse velocity imparted to the body (m/s) */
  vx: number;
  vy: number;
  vz: number;
  /** 'bumper' sweeps legs first so torso slams onto car hood; 'body' hits chest/hips (sprint tackle) */
  hitZone: 'bumper' | 'body';
  /** Signed lateral hit offset (-1 left .. +1 right) for realistic off-center twist */
  sideOffset: number;
}

export interface RagdollStatus {
  phase: 'ragdoll' | 'downed' | 'getup';
  /** Current world position of the character's pelvis/hips */
  x: number;
  y: number;
  z: number;
  /** Facing yaw aligned to resting body during get-up */
  yaw: number;
}

interface LimbBinding {
  key: string;
  bone: THREE.Object3D;
  body: RAPIER.RigidBody;
  /** Transforms Rapier rigid-body world quaternion -> Three.js bone world quaternion */
  qOffset: THREE.Quaternion;
}

interface GetUpSnapshot {
  hipsPos: THREE.Vector3;
  boneQuats: Map<string, THREE.Quaternion>;
  kneelQuats: Map<string, THREE.Quaternion>;
  crouchQuats: Map<string, THREE.Quaternion>;
  standQuats: Map<string, THREE.Quaternion>;
  targetYaw: number;
  facingDown: boolean;
  groundY: number;
  standingHipsLocalY: number;
  restQuats: Map<string, THREE.Quaternion>;
}

interface RapierConeConstraint {
  parent: RAPIER.RigidBody;
  child: RAPIER.RigidBody;
  /** Ideal relative rotation from parent body to child body in clean standing bind rest pose */
  restRel: THREE.Quaternion;
  maxAngle: number;
  stiffness: number;
}

interface ActiveRagdoll {
  id: string;
  isPlayer: boolean;
  /** Keep lying in settled sprawled pose (e.g. while knocked out) until cleared via setStayDown() */
  stayDown: boolean;
  /** The outer character root (`position = (x,y,z)`, `rotation.y = -yaw`) */
  entityRoot: THREE.Object3D;
  /** The Ready Player Me avatar scene root (`rotation.y = Math.PI`) */
  avatarRoot: THREE.Object3D;
  armature: THREE.Object3D;
  hipsBone: THREE.Object3D;
  phase: 'ragdoll' | 'downed' | 'getup';
  elapsed: number;
  settleTimer: number;
  limbs: LimbBinding[];
  joints: RAPIER.ImpulseJoint[];
  coneConstraints: RapierConeConstraint[];
  groundColliderBody: RAPIER.RigidBody | null;
  getUp: GetUpSnapshot | null;
  getUpElapsed: number;
  getUpDuration: number;
  /** Saved clean standing bind-pose Hips local position */
  savedHipsLocalPos: THREE.Vector3;
  savedAvatarScale: THREE.Vector3;
  lastHipsWorld: THREE.Vector3;
  restingYaw: number;
}

interface KinematicCarRig {
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
}

// Collision groups (16-bit membership << 16 | 16-bit filter):
//   Group 1 (0x0001): Static world (ground, buildings)
//   Group 2 (0x0002): Kinematic vehicles (bumper, sloped hood, cabin)
//   Group 4 (0x0004): Ragdoll limbs (collide with World + Vehicles, NOT with self/other limbs!)
const WORLD_GROUP = (0x0001 << 16) | 0xffff;
const VEHICLE_GROUP = (0x0002 << 16) | 0x0004;
const RAGDOLL_GROUP = (0x0004 << 16) | (0x0001 | 0x0002);

const MAX_ACTIVE_RAGDOLLS = 6;
const FIXED_STEP = 1 / 60;

// Only cap extreme >90° head/neck over-twist — torso, arms & legs stay 1:1 locked to their real
// ground-colliding Rapier capsules (with Rapier's own revolute knee/elbow hinges!) so ZERO limbs
// ever lift off the pavement, arch into crab-bridges, or hoist the hips into the sky!
const BONE_CONE_LIMITS: Record<string, { maxAngle: number; muscleTone: number }> = {
  Head: { maxAngle: 1.05, muscleTone: 0.0 },
};

// Exact bone-to-skin ground contact radii (keeps body resting FLUSH on pavement with zero floating or burial!)
const FLOOR_LANDMARKS: readonly [string, number][] = [
  ['Hips', 0.085],
  ['Spine2', 0.095],
  ['Head', 0.085],
  ['LeftForeArm', 0.038],
  ['LeftHand', 0.028],
  ['RightForeArm', 0.038],
  ['RightHand', 0.028],
  ['LeftLeg', 0.055],
  ['LeftFoot', 0.045],
  ['RightLeg', 0.055],
  ['RightFoot', 0.045],
];

// Reusable scratch math objects (zero per-frame GC allocations!)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _yDir = new THREE.Vector3();
const _xDir = new THREE.Vector3();
const _zDir = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _qBody = new THREE.Quaternion();
const _qBoneWorld = new THREE.Quaternion();
const _qParentWorld = new THREE.Quaternion();
const _qTmp = new THREE.Quaternion();
const _qDes = new THREE.Quaternion();
const _qErr = new THREE.Quaternion();

/**
 * Gimbal-lock-free angular cone clamping relative to a clean bind-pose quaternion `restQ`.
 * 100% axis-order independent and symmetric across mirrored Left/Right Ready Player Me bones!
 */
export function clampQuatConeFromRest(
  liveQ: THREE.Quaternion,
  restQ: THREE.Quaternion,
  maxAngleRad: number,
  muscleTone = 0,
): void {
  // Shortest-arc angle between restQ and liveQ
  let dot = restQ.dot(liveQ);
  if (dot < 0) {
    liveQ.set(-liveQ.x, -liveQ.y, -liveQ.z, -liveQ.w);
    dot = -dot;
  }
  const angle = 2 * Math.acos(clamp(dot, -1, 1));
  if (angle > maxAngleRad && angle > 1e-4) {
    const keepFrac = maxAngleRad / angle;
    _qTmp.copy(restQ).slerp(liveQ, keepFrac);
    liveQ.copy(_qTmp);
  }
  if (muscleTone > 0) {
    liveQ.slerp(restQ, muscleTone);
  }
}

const TRACKED_BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
] as const;

function buildCapsuleBasis(start: THREE.Vector3, end: THREE.Vector3, refRight: THREE.Vector3, outQuat: THREE.Quaternion): number {
  _yDir.subVectors(end, start);
  const len = _yDir.length();
  if (len < 1e-4) {
    outQuat.identity();
    return 0.1;
  }
  _yDir.divideScalar(len);
  // Orthogonalize refRight against yDir so local +X stays aligned with character's anatomical right axis
  _xDir.copy(refRight).addScaledVector(_yDir, -refRight.dot(_yDir));
  if (_xDir.lengthSq() < 1e-4) {
    _xDir.set(0, 0, 1).addScaledVector(_yDir, -_yDir.z);
  }
  _xDir.normalize();
  _zDir.crossVectors(_xDir, _yDir).normalize();
  _mat4.makeBasis(_xDir, _yDir, _zDir);
  outQuat.setFromRotationMatrix(_mat4);
  return len;
}

function smoothstep01(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * Real WASM 3D rigid-body physics world powered by `@dimforge/rapier3d-compat`.
 *
 * Drives true 11-limb articulated skeletal ragdolls (Pelvis, Chest, Head, Upper Arms,
 * Forearms, Thighs, Shins) with anatomical spherical & limited-hinge knee joints,
 * sloped multi-collider car hoods/windshields, static building walls, per-ragdoll
 * terrain ground planes, and a 3-stage physical Roll/Push-Up -> Crouch -> Stand-Up
 * recovery sequence blended directly from the captured sprawled ragdoll pose!
 */
export class RagdollPhysicsWorld {
  private readonly world: RAPIER.World;
  private readonly ragdolls = new Map<string, ActiveRagdoll>();
  private readonly carRigs = new Map<string, KinematicCarRig>();
  private readonly restPoseCache = new Map<string, Map<string, THREE.Quaternion>>();
  private accum = 0;

  private constructor(world: RAPIER.World) {
    this.world = world;
  }

  public static async create(blueprint: CityBlueprint): Promise<RagdollPhysicsWorld> {
    await RAPIER.init();
    // Slightly punchier gravity (-15.5 m/s²) gives weighty, grounded impacts without floatiness
    const world = new RAPIER.World({ x: 0, y: -15.5, z: 0 });
    const instance = new RagdollPhysicsWorld(world);
    instance.buildStaticWorldColliders(blueprint);
    return instance;
  }

  private buildStaticWorldColliders(blueprint: CityBlueprint): void {
    // Add all building & landmark AABBs as real static Rapier cuboids so ragdolls bounce off walls!
    const staticBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const box of blueprint.colliders) {
      if (box.level) continue; // parked cars and walls of single garage decks
      const hx = Math.max(0.25, (box.maxX - box.minX) * 0.5);
      const hy = Math.max(0.5, (box.maxY - box.minY) * 0.5);
      const hz = Math.max(0.25, (box.maxZ - box.minZ) * 0.5);
      const cx = (box.minX + box.maxX) * 0.5;
      const cy = (box.minY + box.maxY) * 0.5;
      const cz = (box.minZ + box.maxZ) * 0.5;

      const col = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(cx, cy, cz)
        .setFriction(0.75)
        .setRestitution(0.18)
        .setCollisionGroups(WORLD_GROUP);
      this.world.createCollider(col, staticBody);
    }
  }

  /**
   * Registers the clean untouched bind/rest pose captured on avatar creation (NEVER a live mid-stride pose!).
   */
  public registerAvatarRestPose(id: string, avatarRoot: THREE.Object3D): void {
    if (this.restPoseCache.has(id)) return;
    const rest = getAvatarRestPose(avatarRoot);
    const map = new Map<string, THREE.Quaternion>();
    for (const name of TRACKED_BONES) {
      const q = rest.quats.get(name);
      if (q) {
        map.set(name, q.clone());
      } else {
        const b = avatarRoot.getObjectByName(name);
        if (b) map.set(name, b.quaternion.clone());
      }
    }
    this.restPoseCache.set(id, map);
  }

  public setStayDown(id: string, stayDown: boolean): void {
    const r = this.ragdolls.get(id);
    if (!r) return;
    r.stayDown = stayDown;
  }

  public isActive(id: string): boolean {
    return this.ragdolls.has(id);
  }

  public hasActiveRagdolls(): boolean {
    return this.ragdolls.size > 0;
  }

  public getStatus(id: string): RagdollStatus | null {
    const r = this.ragdolls.get(id);
    if (!r) return null;
    return {
      phase: r.phase,
      x: r.lastHipsWorld.x,
      y: getGroundHeight(r.lastHipsWorld.x, r.lastHipsWorld.z),
      z: r.lastHipsWorld.z,
      yaw: r.restingYaw,
    };
  }

  public getActiveCount(): number {
    return this.ragdolls.size;
  }

  /**
   * Syncs sloped 3D kinematic car hulls (front bumper + sloped hood ramp + windshield/roof cabin)
   * into Rapier so ragdolls physically roll up car hoods and over windshields!
   */
  public syncVehicles(
    vehicles: VehicleState[],
    trafficCars: TrafficCarState[],
    focusX: number,
    focusZ: number,
    policeCruisers: readonly { id: number; active: boolean; x: number; y: number; z: number; yaw: number }[] = [],
  ): void {
    const syncCar = (key: string, x: number, y: number, z: number, yaw: number) => {
      let rig = this.carRigs.get(key);
      if (!rig) {
        const body = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z),
        );
        // 1. Lower chassis + front/rear bumper slab (y = 0.22..0.76, full 4.46m length)
        const lower = RAPIER.ColliderDesc.cuboid(0.98, 0.27, 2.23)
          .setTranslation(0, 0.49, 0)
          .setFriction(0.35)
          .setRestitution(0.25)
          .setCollisionGroups(VEHICLE_GROUP);
        // 2. Sloped front hood & windshield ramp (angled smoothly so bodies flip UP and OVER the hood!)
        const hoodRampQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.34);
        const hood = RAPIER.ColliderDesc.cuboid(0.92, 0.14, 1.15)
          .setTranslation(0, 0.86, -1.05)
          .setRotation({ x: hoodRampQuat.x, y: hoodRampQuat.y, z: hoodRampQuat.z, w: hoodRampQuat.w })
          .setFriction(0.28)
          .setRestitution(0.22)
          .setCollisionGroups(VEHICLE_GROUP);
        // 3. Upper cabin roof & rear glass
        const cabin = RAPIER.ColliderDesc.cuboid(0.84, 0.34, 1.05)
          .setTranslation(0, 1.12, 0.35)
          .setFriction(0.35)
          .setRestitution(0.2)
          .setCollisionGroups(VEHICLE_GROUP);

        rig = {
          body,
          colliders: [
            this.world.createCollider(lower, body),
            this.world.createCollider(hood, body),
            this.world.createCollider(cabin, body),
          ],
        };
        this.carRigs.set(key, rig);
      }

      _qTmp.setFromAxisAngle(_vA.set(0, 1, 0), -yaw);
      rig.body.setNextKinematicTranslation({ x, y, z });
      rig.body.setNextKinematicRotation({ x: _qTmp.x, y: _qTmp.y, z: _qTmp.z, w: _qTmp.w });
    };

    // Only keep kinematic colliders active for nearby fleet vehicles, traffic cars & police cruisers (within 95m)
    const activeDynamicKeys = new Set<string>();
    for (const v of vehicles) {
      const dSq = (v.x - focusX) * (v.x - focusX) + (v.z - focusZ) * (v.z - focusZ);
      if (dSq <= 95 * 95) {
        const key = `v:${v.id}`;
        activeDynamicKeys.add(key);
        syncCar(key, v.x, v.y, v.z, v.yaw);
      }
    }
    for (const tc of trafficCars) {
      const dSq = (tc.x - focusX) * (tc.x - focusX) + (tc.z - focusZ) * (tc.z - focusZ);
      if (dSq <= 95 * 95) {
        const key = `t:${tc.id}`;
        activeDynamicKeys.add(key);
        syncCar(key, tc.x, tc.y, tc.z, tc.yaw);
      }
    }
    for (let ci = 0; ci < policeCruisers.length; ci++) {
      const c = policeCruisers[ci];
      if (!c.active) continue;
      const dSq = (c.x - focusX) * (c.x - focusX) + (c.z - focusZ) * (c.z - focusZ);
      if (dSq <= 95 * 95) {
        const key = `p:${ci}:${c.id}`;
        activeDynamicKeys.add(key);
        syncCar(key, c.x, c.y, c.z, c.yaw);
      }
    }
    for (const [key, rig] of this.carRigs) {
      if (!activeDynamicKeys.has(key)) {
        this.world.removeRigidBody(rig.body);
        this.carRigs.delete(key);
      }
    }
  }

  /**
   * Spawns a true 11-limb, 10-joint articulated Rapier3D ragdoll directly from the
   * character's live Three.js SkinnedMesh bone transforms and imparts realistic impulse.
   */
  public spawnRagdoll(
    id: string,
    entityRoot: THREE.Object3D,
    avatarRoot: THREE.Object3D,
    impact: RagdollImpactSpec,
    isPlayer = false,
    stayDown = false,
  ): boolean {
    if (this.ragdolls.has(id)) {
      // Already ragdolling — add a secondary kick impulse if hit again while downed!
      const existing = this.ragdolls.get(id)!;
      existing.stayDown = existing.stayDown || stayDown;
      if (existing.phase === 'ragdoll') {
        for (const limb of existing.limbs) {
          limb.body.setLinvel(
            {
              x: clamp(impact.vx * 0.8, -28, 28),
              y: clamp(impact.vy * 0.75, 1.5, 9),
              z: clamp(impact.vz * 0.8, -28, 28),
            },
            true,
          );
        }
        existing.settleTimer = 0;
        return true;
      }
      this.destroyRagdoll(id);
    }

    // Cap simultaneous active ragdolls so performance stays locked at 60-120 FPS
    if (this.ragdolls.size >= MAX_ACTIVE_RAGDOLLS) {
      let oldestNonPlayer: string | null = null;
      let maxAge = -1;
      for (const [k, r] of this.ragdolls) {
        if (!r.isPlayer && r.elapsed > maxAge) {
          maxAge = r.elapsed;
          oldestNonPlayer = k;
        }
      }
      if (oldestNonPlayer) this.destroyRagdoll(oldestNonPlayer);
    }

    entityRoot.updateMatrixWorld(true);
    const hipsBone = avatarRoot.getObjectByName('Hips');
    const spineBone = avatarRoot.getObjectByName('Spine');
    const spine2Bone = avatarRoot.getObjectByName('Spine2');
    const neckBone = avatarRoot.getObjectByName('Neck');
    const headBone = avatarRoot.getObjectByName('Head');
    const lArm = avatarRoot.getObjectByName('LeftArm');
    const lForeArm = avatarRoot.getObjectByName('LeftForeArm');
    const lHand = avatarRoot.getObjectByName('LeftHand');
    const rArm = avatarRoot.getObjectByName('RightArm');
    const rForeArm = avatarRoot.getObjectByName('RightForeArm');
    const rHand = avatarRoot.getObjectByName('RightHand');
    const lUpLeg = avatarRoot.getObjectByName('LeftUpLeg');
    const lLeg = avatarRoot.getObjectByName('LeftLeg');
    const lFoot = avatarRoot.getObjectByName('LeftFoot');
    const rUpLeg = avatarRoot.getObjectByName('RightUpLeg');
    const rLeg = avatarRoot.getObjectByName('RightLeg');
    const rFoot = avatarRoot.getObjectByName('RightFoot');

    if (
      !hipsBone ||
      !hipsBone.parent ||
      !spineBone ||
      !spine2Bone ||
      !neckBone ||
      !headBone ||
      !lArm ||
      !lForeArm ||
      !lHand ||
      !rArm ||
      !rForeArm ||
      !rHand ||
      !lUpLeg ||
      !lLeg ||
      !lFoot ||
      !rUpLeg ||
      !rLeg ||
      !rFoot
    ) {
      return false;
    }

    this.registerAvatarRestPose(id, avatarRoot);

    const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    const pHips = wp(hipsBone);
    const pSpine = wp(spineBone);
    const pNeck = wp(neckBone);
    const pHead = wp(headBone);
    const pHeadTop = pHead.clone().add(new THREE.Vector3(0, 0.22, 0));
    const pLArm = wp(lArm);
    const pLFore = wp(lForeArm);
    const pLHand = wp(lHand);
    const pRArm = wp(rArm);
    const pRFore = wp(rForeArm);
    const pRHand = wp(rHand);
    const pLUpLeg = wp(lUpLeg);
    const pLLeg = wp(lLeg);
    const pLFoot = wp(lFoot);
    const pRUpLeg = wp(rUpLeg);
    const pRLeg = wp(rLeg);
    const pRFoot = wp(rFoot);

    // Character anatomical right direction (from left hip toward right hip)
    const refRight = new THREE.Vector3().subVectors(pRUpLeg, pLUpLeg);
    if (refRight.lengthSq() < 1e-4) refRight.set(1, 0, 0);
    else refRight.normalize();

    const limbs: LimbBinding[] = [];
    const byKey = new Map<string, RAPIER.RigidBody>();
    const joints: RAPIER.ImpulseJoint[] = [];

    const createLimb = (
      key: string,
      bone: THREE.Object3D,
      start: THREE.Vector3,
      end: THREE.Vector3,
      radius: number,
      mass: number,
      linDamp = 0.55,
      angDamp = 2.4,
    ): RAPIER.RigidBody => {
      const len = buildCapsuleBasis(start, end, refRight, _qBody);
      _mid.addVectors(start, end).multiplyScalar(0.5);
      const halfHeight = Math.max(0.03, len * 0.5 - radius * 0.55);

      const desc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(_mid.x, _mid.y, _mid.z)
        .setRotation({ x: _qBody.x, y: _qBody.y, z: _qBody.z, w: _qBody.w })
        .setLinearDamping(linDamp)
        .setAngularDamping(angDamp)
        .setCcdEnabled(true);
      const body = this.world.createRigidBody(desc);

      const col = RAPIER.ColliderDesc.capsule(halfHeight, radius)
        .setMass(mass)
        .setFriction(0.86)
        .setRestitution(0.12)
        .setCollisionGroups(RAGDOLL_GROUP);
      this.world.createCollider(col, body);

      // Capture exact offset from rigid body world rotation -> bone world rotation
      bone.getWorldQuaternion(_qBoneWorld);
      const qOffset = _qBody.clone().invert().multiply(_qBoneWorld);

      limbs.push({ key, bone, body, qOffset });
      byKey.set(key, body);
      return body;
    };

    // 11 articulated rigid bodies matching exact anatomical bone pivots & natural limp ragdoll damping:
    // Lower limb damping lets arms & legs fall naturally onto the pavement instead of hovering in T-pose!
    const bHips = createLimb('Hips', hipsBone, pHips.clone().add(new THREE.Vector3(0, -0.05, 0)), pSpine, 0.10, 16, 0.55, 2.8);
    const bChest = createLimb('Spine', spineBone, pSpine, pNeck, 0.115, 22, 0.55, 3.2);
    const bHead = createLimb('Head', headBone, pHead, pHeadTop, 0.09, 5.5, 0.55, 3.8);

    const bLArm = createLimb('LeftArm', lArm, pLArm, pLFore, 0.045, 2.8, 0.45, 1.8);
    const bLFore = createLimb('LeftForeArm', lForeArm, pLFore, pLHand, 0.038, 2.0, 0.45, 2.0);
    const bRArm = createLimb('RightArm', rArm, pRArm, pRFore, 0.045, 2.8, 0.45, 1.8);
    const bRFore = createLimb('RightForeArm', rForeArm, pRFore, pRHand, 0.038, 2.0, 0.45, 2.0);

    const bLUpLeg = createLimb('LeftUpLeg', lUpLeg, pLUpLeg, pLLeg, 0.068, 8.5, 0.5, 2.2);
    const bLLeg = createLimb('LeftLeg', lLeg, pLLeg, pLFoot, 0.052, 4.5, 0.5, 2.4);
    const bRUpLeg = createLimb('RightUpLeg', rUpLeg, pRUpLeg, pRLeg, 0.068, 8.5, 0.5, 2.2);
    const bRLeg = createLimb('RightLeg', rLeg, pRLeg, pRFoot, 0.052, 4.5, 0.5, 2.4);

    // Helper: convert a world anchor point into a rigid body's exact local space
    const toLocal = (body: RAPIER.RigidBody, worldPt: THREE.Vector3) => {
      const t = body.translation();
      const r = body.rotation();
      _qTmp.set(r.x, r.y, r.z, r.w).invert();
      _vA.set(worldPt.x - t.x, worldPt.y - t.y, worldPt.z - t.z).applyQuaternion(_qTmp);
      return { x: _vA.x, y: _vA.y, z: _vA.z };
    };

    const addSpherical = (a: RAPIER.RigidBody, b: RAPIER.RigidBody, anchorWorld: THREE.Vector3) => {
      const jd = RAPIER.JointData.spherical(toLocal(a, anchorWorld), toLocal(b, anchorWorld));
      joints.push(this.world.createImpulseJoint(jd, a, b, true));
    };

    const addHinge = (
      a: RAPIER.RigidBody,
      b: RAPIER.RigidBody,
      parentStart: THREE.Vector3,
      anchorWorld: THREE.Vector3,
      childEnd: THREE.Vector3,
      minRad: number,
      maxRad: number,
    ) => {
      // Shift limits by initial live-pose bend angle so mid-run/mid-kick spawns NEVER freeze bent knees/elbows!
      const u = _vA.subVectors(anchorWorld, parentStart).normalize();
      const v = _vB.subVectors(childEnd, anchorWorld).normalize();
      const cross = _zDir.crossVectors(u, v);
      const initialAngle = clamp(Math.atan2(refRight.dot(cross), clamp(u.dot(v), -1, 1)), -2.2, 2.2);
      const lo = clamp(minRad - initialAngle, -2.6, 0.2);
      const hi = clamp(maxRad - initialAngle, -0.2, 2.6);

      // Local +X of paired limb capsules is aligned with anatomical right/bend axis
      const jd = RAPIER.JointData.revolute(
        toLocal(a, anchorWorld),
        toLocal(b, anchorWorld),
        { x: 1, y: 0, z: 0 },
      );
      jd.limitsEnabled = true;
      jd.limits = lo <= hi ? [lo, hi] : [hi, lo];
      joints.push(this.world.createImpulseJoint(jd, a, b, true));
    };

    // Connect all 10 anatomical joints (knees bend backward only; elbows bend forward only!)
    addSpherical(bHips, bChest, pSpine);
    addSpherical(bChest, bHead, pHead);
    addSpherical(bChest, bLArm, pLArm);
    addHinge(bLArm, bLFore, pLArm, pLFore, pLHand, -0.08, 2.05);
    addSpherical(bChest, bRArm, pRArm);
    addHinge(bRArm, bRFore, pRArm, pRFore, pRHand, -0.08, 2.05);
    addSpherical(bHips, bLUpLeg, pLUpLeg);
    addHinge(bLUpLeg, bLLeg, pLUpLeg, pLLeg, pLFoot, -2.0, 0.06);
    addSpherical(bHips, bRUpLeg, pRUpLeg);
    addHinge(bRUpLeg, bRLeg, pRUpLeg, pRLeg, pRFoot, -2.0, 0.06);

    // Static terrain ground slab beneath this ragdoll (fixed body so real pavement friction stops sliding cleanly!)
    const gY = getGroundHeight(pHips.x, pHips.z);
    const groundBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(pHips.x, gY - 0.5, pHips.z),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(24, 0.5, 24)
        .setFriction(0.92)
        .setRestitution(0.06)
        .setCollisionGroups(WORLD_GROUP),
      groundBody,
    );

    // Impart anatomically realistic impact velocity distribution!
    const baseVx = clamp(impact.vx, -28, 28);
    const baseVy = clamp(impact.vy, 0.8, 8.2);
    const baseVz = clamp(impact.vz, -28, 28);
    const spinYaw = clamp(impact.sideOffset * 4.5, -5.5, 5.5);

    for (const limb of limbs) {
      let mult = 1.0;
      let lift = baseVy;
      if (impact.hitZone === 'bumper') {
        if (limb.key === 'LeftUpLeg' || limb.key === 'RightUpLeg' || limb.key === 'LeftLeg' || limb.key === 'RightLeg') {
          mult = 1.18;
          lift = baseVy * 1.15;
        } else if (limb.key === 'Hips') {
          mult = 1.05;
          lift = baseVy * 1.05;
        } else if (limb.key === 'Spine' || limb.key === 'Head') {
          mult = 0.72;
          lift = baseVy * 0.65;
        } else {
          mult = 0.82;
          lift = baseVy * 0.9;
        }
      } else {
        if (limb.key === 'Spine' || limb.key === 'Hips') {
          mult = 1.1;
        } else if (limb.key === 'LeftLeg' || limb.key === 'RightLeg') {
          mult = 0.55;
        }
      }

      limb.body.setLinvel({ x: baseVx * mult, y: lift, z: baseVz * mult }, true);
      if (limb.key === 'Hips' || limb.key === 'Spine') {
        // Impart natural tipping tumble torque along the impact direction so bodies tip cleanly
        // flat onto the pavement instead of balancing upright on their hips!
        const horizSpeed = Math.hypot(baseVx, baseVz);
        const tipScale = impact.hitZone === 'bumper' ? -3.4 : 2.8;
        const tipAxisX = horizSpeed > 0.2 ? (baseVz / horizSpeed) * tipScale : (Math.random() - 0.5) * 2.5;
        const tipAxisZ = horizSpeed > 0.2 ? (-baseVx / horizSpeed) * tipScale : (Math.random() - 0.5) * 2.5;
        limb.body.setAngvel(
          {
            x: tipAxisX + (Math.random() - 0.5) * 0.8,
            y: spinYaw,
            z: tipAxisZ + (Math.random() - 0.5) * 0.8,
          },
          true,
        );
      }
    }

    const cleanRest = getAvatarRestPose(avatarRoot);

    // Build exact physics-space anatomical cone limits from the clean standing bind rest pose
    // so Rapier itself prevents lawn-chair spine jackknifing and pretzel hip-folding while
    // keeping every rigid body resting 100% flat on the pavement!
    const coneConstraints: RapierConeConstraint[] = [];
    {
      const savedLive = new Map<THREE.Object3D, THREE.Quaternion>();
      for (const bName of TRACKED_BONES) {
        const b = avatarRoot.getObjectByName(bName);
        if (b) {
          savedLive.set(b, b.quaternion.clone());
          const rq = cleanRest.quats.get(bName);
          if (rq) b.quaternion.copy(rq);
        }
      }
      avatarRoot.updateMatrixWorld(true);

      const restBodyQuat = new Map<string, THREE.Quaternion>();
      for (const limb of limbs) {
        limb.bone.getWorldQuaternion(_qBoneWorld);
        // bodyQuat_at_rest = boneWorldQuat_at_rest * limb.qOffset^-1
        restBodyQuat.set(limb.key, _qBoneWorld.clone().multiply(limb.qOffset.clone().invert()));
      }

      const addCone = (parentKey: string, childKey: string, maxAngle: number, stiffness: number) => {
        const pb = byKey.get(parentKey);
        const cb = byKey.get(childKey);
        const pq = restBodyQuat.get(parentKey);
        const cq = restBodyQuat.get(childKey);
        if (!pb || !cb || !pq || !cq) return;
        coneConstraints.push({
          parent: pb,
          child: cb,
          restRel: pq.clone().invert().multiply(cq),
          maxAngle,
          stiffness,
        });
      };

      addCone('Hips', 'Spine', 0.42, 22);
      addCone('Spine', 'Head', 0.55, 18);
      addCone('Hips', 'LeftUpLeg', 0.88, 20);
      addCone('Hips', 'RightUpLeg', 0.88, 20);
      addCone('Spine', 'LeftArm', 1.48, 14);
      addCone('Spine', 'RightArm', 1.48, 14);

      for (const [b, q] of savedLive) {
        b.quaternion.copy(q);
      }
      avatarRoot.updateMatrixWorld(true);
    }

    const ragdoll: ActiveRagdoll = {
      id,
      isPlayer,
      stayDown,
      entityRoot,
      avatarRoot,
      armature: hipsBone.parent,
      hipsBone,
      phase: 'ragdoll',
      elapsed: 0,
      settleTimer: 0,
      limbs,
      joints,
      coneConstraints,
      groundColliderBody: groundBody,
      getUp: null,
      getUpElapsed: 0,
      getUpDuration: isPlayer ? 1.25 : 1.55,
      savedHipsLocalPos: cleanRest.hipsPos.clone(),
      savedAvatarScale: avatarRoot.scale.clone(),
      lastHipsWorld: pHips.clone(),
      restingYaw: -entityRoot.rotation.y,
    };

    this.ragdolls.set(id, ragdoll);
    return true;
  }

  public destroyRagdoll(id: string): void {
    const r = this.ragdolls.get(id);
    if (!r) return;
    for (const j of r.joints) {
      this.world.removeImpulseJoint(j, true);
    }
    for (const limb of r.limbs) {
      this.world.removeRigidBody(limb.body);
    }
    if (r.groundColliderBody) {
      this.world.removeRigidBody(r.groundColliderBody);
    }
    // Restore clean local hips height so mocap locomotion picks up seamlessly
    r.hipsBone.position.copy(r.savedHipsLocalPos);
    this.ragdolls.delete(id);
  }

  /**
   * Advances Rapier3D physics & drives all active 11-limb skeletal ragdolls
   * and multi-stage physical get-up sequences!
   */
  public step(dt: number): void {
    const safeDt = clamp(dt, 0.001, 0.05);

    // Only run Rapier solver substeps when at least one dynamic ragdoll is active (0ms idle cost!)
    let anyPhysicsRagdoll = false;
    for (const r of this.ragdolls.values()) {
      if (r.phase === 'ragdoll') {
        anyPhysicsRagdoll = true;
        // Keep fixed ground slab matched to local terrain elevation without imparting horizontal conveyor velocity!
        const hPos = r.limbs[0].body.translation();
        const gY = getGroundHeight(hPos.x, hPos.z);
        if (r.groundColliderBody) {
          const curG = r.groundColliderBody.translation();
          const dxG = hPos.x - curG.x;
          const dzG = hPos.z - curG.z;
          if (Math.abs(gY - 0.5 - curG.y) > 0.015 || dxG * dxG + dzG * dzG > 144) {
            r.groundColliderBody.setTranslation({ x: hPos.x, y: gY - 0.5, z: hPos.z }, false);
          }
        }
      }
    }

    if (anyPhysicsRagdoll) {
      this.accum += safeDt;
      let steps = 0;
      while (this.accum >= FIXED_STEP && steps < 3) {
        for (const r of this.ragdolls.values()) {
          if (r.phase === 'ragdoll') {
            this.enforceRapierJointCones(r);
          }
        }
        this.world.step();
        this.accum -= FIXED_STEP;
        steps++;
      }
    } else {
      this.accum = 0;
    }

    const finishedIds: string[] = [];

    for (const [id, r] of this.ragdolls) {
      r.elapsed += safeDt;

      if (r.phase === 'ragdoll') {
        this.syncRagdollBonesToSkeleton(r);

        const hipsVel = r.limbs[0].body.linvel();
        const chestVel = r.limbs[1].body.linvel();
        const speed =
          Math.hypot(hipsVel.x, hipsVel.y, hipsVel.z) +
          Math.hypot(chestVel.x, chestVel.y, chestVel.z);

        const groundY = getGroundHeight(r.lastHipsWorld.x, r.lastHipsWorld.z);
        const headObj = r.avatarRoot.getObjectByName('Head');
        const headY = headObj ? headObj.getWorldPosition(_vB).y : r.lastHipsWorld.y;
        // Require BOTH hips AND head/torso to be down near the pavement before settling (never freeze sitting upright!)
        const nearGround = r.lastHipsWorld.y < groundY + 0.45 && headY < groundY + 0.42;

        if (nearGround && speed < 0.75) {
          r.settleTimer += safeDt;
        } else {
          r.settleTimer = Math.max(0, r.settleTimer - safeDt * 0.5);
        }

        const settleNeeded = r.isPlayer ? 0.55 : 0.95;
        const maxRagdollTime = r.isPlayer ? 2.6 : 4.0;
        if (r.settleTimer >= settleNeeded || r.elapsed >= maxRagdollTime) {
          this.captureSettledPoseAndFreePhysics(r);
          if (r.stayDown) {
            r.phase = 'downed';
          } else {
            r.phase = 'getup';
            r.getUpElapsed = 0;
          }
        }
      } else if (r.phase === 'downed') {
        // Hold exact settled sprawled ragdoll pose on the pavement (0 Rapier CPU cost!) until stayDown clears
        if (!r.stayDown) {
          r.phase = 'getup';
          r.getUpElapsed = 0;
        }
      } else if (r.phase === 'getup') {
        r.getUpElapsed += safeDt;
        const done = this.updatePhysicalGetUp(r);
        if (done) {
          finishedIds.push(id);
        }
      }
    }

    for (const id of finishedIds) {
      this.destroyRagdoll(id);
    }
  }

  /**
   * Enforces anatomical spherical joint cone limits directly inside Rapier's angular velocity
   * solver so bodies stay naturally stretched out on the pavement (never lawn-chair jackknifing
   * or pretzel hip-folding) while preserving exact 1:1 ground contact!
   */
  private enforceRapierJointCones(r: ActiveRagdoll): void {
    for (let i = 0; i < r.coneConstraints.length; i++) {
      const c = r.coneConstraints[i];
      const pr = c.parent.rotation();
      const cr = c.child.rotation();
      _qParentWorld.set(pr.x, pr.y, pr.z, pr.w);
      _qBody.set(cr.x, cr.y, cr.z, cr.w);

      // Desired child world rotation from parent's current orientation + bind-pose relative offset
      _qDes.copy(_qParentWorld).multiply(c.restRel);
      // World-space shortest-arc rotation from current child orientation -> desired rest orientation
      _qErr.copy(_qDes).multiply(_qTmp.copy(_qBody).invert());
      if (_qErr.w < 0) _qErr.set(-_qErr.x, -_qErr.y, -_qErr.z, -_qErr.w);

      const angle = 2 * Math.acos(clamp(_qErr.w, -1, 1));
      if (angle <= c.maxAngle || angle < 1e-4) continue;

      const sinHalf = Math.sqrt(Math.max(1e-8, 1 - _qErr.w * _qErr.w));
      const ax = _qErr.x / sinHalf;
      const ay = _qErr.y / sinHalf;
      const az = _qErr.z / sinHalf;

      // Soft angular velocity correction proportional to cone excess (clamped so it never explodes!)
      const excess = angle - c.maxAngle;
      const corrSpeed = Math.min(excess * c.stiffness, 10.5);
      const cav = c.child.angvel();
      const pav = c.parent.angvel();
      c.child.setAngvel(
        {
          x: cav.x + ax * corrSpeed * 0.72,
          y: cav.y + ay * corrSpeed * 0.72,
          z: cav.z + az * corrSpeed * 0.72,
        },
        true,
      );
      c.parent.setAngvel(
        {
          x: pav.x - ax * corrSpeed * 0.28,
          y: pav.y - ay * corrSpeed * 0.28,
          z: pav.z - az * corrSpeed * 0.28,
        },
        true,
      );
    }
  }

  /**
   * Drives the Three.js SkinnedMesh skeleton directly from Rapier's 11 rigid bodies
   * in strict parent-to-child hierarchy order with gimbal-lock-free cone clamping,
   * smooth 3-vertebra spine distribution, and real floor-plane projection!
   */
  private syncRagdollBonesToSkeleton(r: ActiveRagdoll): void {
    const hipsBinding = r.limbs[0];
    const ht = hipsBinding.body.translation();
    const gY = getGroundHeight(ht.x, ht.z);
    const clampedY = Math.max(ht.y, gY + 0.09);
    r.lastHipsWorld.set(ht.x, clampedY, ht.z);

    // Keep entityRoot anchored right under the ragdoll's pelvis on the ground
    r.entityRoot.position.set(ht.x, gY, ht.z);
    r.entityRoot.updateMatrixWorld(true);

    // Place Hips bone at exact Rapier pelvis world position
    _vA.set(ht.x, clampedY, ht.z);
    r.armature.worldToLocal(_vA);
    r.hipsBone.position.copy(_vA);

    // Reset intermediate clavicle/neck/spine bones to clean bind rest pose before driving parent->child
    const restMap = this.restPoseCache.get(r.id);
    if (restMap) {
      for (const inter of ['Spine1', 'Spine2', 'Neck', 'LeftShoulder', 'RightShoulder', 'LeftFoot', 'RightFoot']) {
        const b = r.avatarRoot.getObjectByName(inter);
        const q = restMap.get(inter);
        if (b && q) b.quaternion.copy(q);
      }
    }

    // Apply Rapier body world rotations in strict parent->child order with gimbal-lock-free cone limits!
    for (const limb of r.limbs) {
      const rot = limb.body.rotation();
      _qBody.set(rot.x, rot.y, rot.z, rot.w);
      if (!limb.bone.parent) continue;

      limb.bone.parent.updateMatrixWorld(true);
      limb.bone.parent.getWorldQuaternion(_qParentWorld);
      limb.bone.quaternion.copy(_qParentWorld).invert().multiply(_qBody).multiply(limb.qOffset);

      const cone = BONE_CONE_LIMITS[limb.key];
      const restQ = restMap?.get(limb.key);
      if (cone && restQ) {
        clampQuatConeFromRest(limb.bone.quaternion, restQ, cone.maxAngle, cone.muscleTone);
      }

      limb.bone.updateMatrixWorld(true);
    }

    // Subtle skin-thickness floor clearance (Rapier capsules already rest flush on ground, so only tiny <8cm skin offset!)
    r.entityRoot.updateMatrixWorld(true);
    let maxPenetration = 0;
    for (let i = 0; i < FLOOR_LANDMARKS.length; i++) {
      const [bName, radius] = FLOOR_LANDMARKS[i];
      const b = r.avatarRoot.getObjectByName(bName);
      if (!b) continue;
      b.getWorldPosition(_vB);
      const pen = gY + radius - _vB.y;
      if (pen > maxPenetration) maxPenetration = pen;
    }
    if (maxPenetration > 0.002) {
      const lift = Math.min(maxPenetration, 0.08);
      const liftedY = clampedY + lift;
      r.lastHipsWorld.y = liftedY;
      _vA.set(ht.x, liftedY, ht.z);
      r.armature.worldToLocal(_vA);
      r.hipsBone.position.copy(_vA);
      r.entityRoot.updateMatrixWorld(true);
    }
  }

  /**
   * Snapshots the exact settled sprawled ragdoll pose, builds clean vector-aimed 3-stage
   * get-up targets, and frees Rapier rigid bodies cleanly (0 CPU cost while staying downed!).
   */
  private captureSettledPoseAndFreePhysics(r: ActiveRagdoll): void {
    const headBone = r.avatarRoot.getObjectByName('Head');
    const spine2Bone = r.avatarRoot.getObjectByName('Spine2');
    const pHips = r.hipsBone.getWorldPosition(new THREE.Vector3());
    const pHead = headBone ? headBone.getWorldPosition(new THREE.Vector3()) : pHips.clone().add(new THREE.Vector3(0, 0, -1));

    // Check if torso front (local +Z on RPM Spine2) points downward (prone) or upward (supine)
    let facingDown = true;
    if (spine2Bone) {
      spine2Bone.getWorldQuaternion(_qBoneWorld);
      const torsoFrontWorld = new THREE.Vector3(0, 0, 1).applyQuaternion(_qBoneWorld);
      facingDown = torsoFrontWorld.y < 0;
    }

    // Align standing yaw to where their head/body is pointing on the pavement
    const dirX = pHead.x - pHips.x;
    const dirZ = pHead.z - pHips.z;
    const targetYaw =
      Math.hypot(dirX, dirZ) > 0.15
        ? wrapAngle(yawFromDir(facingDown ? dirX : -dirX, facingDown ? dirZ : -dirZ))
        : r.restingYaw;
    r.restingYaw = targetYaw;

    // Re-orient entityRoot to targetYaw while preserving the EXACT world bone transforms of the sprawled ragdoll!
    const groundY = getGroundHeight(pHips.x, pHips.z);
    const savedWorldQuats = new Map<string, THREE.Quaternion>();
    for (const name of TRACKED_BONES) {
      const b = r.avatarRoot.getObjectByName(name);
      if (b) savedWorldQuats.set(name, b.getWorldQuaternion(new THREE.Quaternion()));
    }

    r.entityRoot.position.set(pHips.x, groundY, pHips.z);
    r.entityRoot.rotation.set(0, -targetYaw, 0);
    r.entityRoot.updateMatrixWorld(true);

    // Recompute local Hips pos & all local bone quaternions in the new entityRoot yaw frame -> ZERO visual pop!
    const hipsLocal = r.armature.worldToLocal(pHips.clone());
    r.hipsBone.position.copy(hipsLocal);
    const snapQuats = new Map<string, THREE.Quaternion>();
    for (const name of TRACKED_BONES) {
      const b = r.avatarRoot.getObjectByName(name);
      const wq = savedWorldQuats.get(name);
      if (b && wq && b.parent) {
        b.parent.updateMatrixWorld(true);
        b.parent.getWorldQuaternion(_qParentWorld);
        b.quaternion.copy(_qParentWorld).invert().multiply(wq);
        b.updateMatrixWorld(false);
        snapQuats.set(name, b.quaternion.clone());
      }
    }

    // Free Rapier bodies immediately now that ragdoll has settled
    for (const j of r.joints) this.world.removeImpulseJoint(j, true);
    for (const limb of r.limbs) this.world.removeRigidBody(limb.body);
    if (r.groundColliderBody) this.world.removeRigidBody(r.groundColliderBody);
    r.joints = [];
    r.limbs = [];
    r.coneConstraints = [];
    r.groundColliderBody = null;

    const restQuats = this.restPoseCache.get(r.id) ?? getAvatarRestPose(r.avatarRoot).quats;
    // Precompute clean vector-aimed 100% left/right symmetric get-up stage poses (zero broken Euler arm angles!)
    const kneelQuats = buildGetUpStageQuats(r.avatarRoot, restQuats, 'kneel');
    const crouchQuats = buildGetUpStageQuats(r.avatarRoot, restQuats, 'crouch');
    const standQuats = buildGetUpStageQuats(r.avatarRoot, restQuats, 'stand');

    r.getUp = {
      hipsPos: hipsLocal.clone(),
      boneQuats: snapQuats,
      kneelQuats,
      crouchQuats,
      standQuats,
      targetYaw,
      facingDown,
      groundY,
      standingHipsLocalY: r.savedHipsLocalPos.y,
      restQuats,
    };
  }

  /**
   * Evaluates a 3-stage anatomically articulated physical get-up using precomputed symmetric
   * vector-aimed stage poses:
   *   Stage 1 (0.00 -> 0.36): Push onto hands & knees from exact sprawled pose
   *   Stage 2 (0.36 -> 0.72): Plant lead foot & push up into athletic one-knee crouch
   *   Stage 3 (0.72 -> 1.00): Straighten legs & spine smoothly into standing upright posture!
   */
  private updatePhysicalGetUp(r: ActiveRagdoll): boolean {
    const gu = r.getUp;
    if (!gu) return true;

    const u = clamp(r.getUpElapsed / r.getUpDuration, 0, 1);
    const scaleY = Math.max(0.5, r.savedAvatarScale.y);
    const standY = gu.standingHipsLocalY;
    const kneelHipsY = standY * 0.54;
    const crouchHipsY = standY * 0.68;
    let curY: number;
    let curX = 0;
    let curZ = 0;

    if (u < 0.36) {
      const t = smoothstep01(u / 0.36);
      curY = THREE.MathUtils.lerp(gu.hipsPos.y, kneelHipsY, t);
      curX = THREE.MathUtils.lerp(gu.hipsPos.x, 0, t);
      curZ = THREE.MathUtils.lerp(gu.hipsPos.z, r.savedHipsLocalPos.z, t);
      for (const name of TRACKED_BONES) {
        const b = r.avatarRoot.getObjectByName(name);
        if (!b) continue;
        const startQ = gu.boneQuats.get(name) ?? b.quaternion;
        const targetQ = gu.kneelQuats.get(name) ?? startQ;
        b.quaternion.copy(startQ).slerp(targetQ, t);
      }
    } else if (u < 0.72) {
      const t = smoothstep01((u - 0.36) / 0.36);
      curY = THREE.MathUtils.lerp(kneelHipsY, crouchHipsY, t);
      curZ = r.savedHipsLocalPos.z;
      for (const name of TRACKED_BONES) {
        const b = r.avatarRoot.getObjectByName(name);
        if (!b) continue;
        const fromQ = gu.kneelQuats.get(name) ?? b.quaternion;
        const toQ = gu.crouchQuats.get(name) ?? fromQ;
        b.quaternion.copy(fromQ).slerp(toQ, t);
      }
    } else {
      const t = smoothstep01((u - 0.72) / 0.28);
      curY = THREE.MathUtils.lerp(crouchHipsY, standY, t);
      curZ = r.savedHipsLocalPos.z;
      for (const name of TRACKED_BONES) {
        const b = r.avatarRoot.getObjectByName(name);
        if (!b) continue;
        const fromQ = gu.crouchQuats.get(name) ?? b.quaternion;
        const toQ = gu.standQuats.get(name) ?? fromQ;
        b.quaternion.copy(fromQ).slerp(toQ, t);
      }
    }

    r.hipsBone.position.set(curX, curY, curZ);
    r.entityRoot.updateMatrixWorld(true);

    // Keep knees, feet & planted hands strictly on top of the pavement at every single frame of get-up!
    let getUpPen = 0;
    for (const [bName, rad] of [
      ['LeftFoot', 0.08],
      ['RightFoot', 0.08],
      ['LeftLeg', 0.06],
      ['RightLeg', 0.06],
      ['LeftHand', 0.04],
      ['RightHand', 0.04],
    ] as const) {
      const b = r.avatarRoot.getObjectByName(bName);
      if (!b) continue;
      b.getWorldPosition(_vB);
      const pen = gu.groundY + rad - _vB.y;
      if (pen > getUpPen) getUpPen = pen;
    }
    if (getUpPen > 0.002) {
      curY += Math.min(getUpPen, 0.32) / scaleY;
      r.hipsBone.position.set(curX, curY, curZ);
      r.entityRoot.updateMatrixWorld(true);
    }

    r.lastHipsWorld.set(r.entityRoot.position.x, gu.groundY + curY * scaleY, r.entityRoot.position.z);
    return u >= 1;
  }
}

export function buildImpactFromCarHit(
  carVx: number,
  carVz: number,
  carYaw: number,
  hitNx: number,
  hitNz: number,
  localX: number,
  isPlayer: boolean,
): RagdollImpactSpec {
  const carSpeed = Math.hypot(carVx, carVz);
  const speedFactor = clamp((carSpeed - 4) / 22, 0, 1);
  const right = rightFromYaw(carYaw);
  const fwd = forwardFromYaw(carYaw);
  const sideDeflect = (localX >= 0 ? 1 : -1) * (1.2 + speedFactor * 2.0);
  const scale = isPlayer ? 0.78 : 0.92;
  return {
    vx: carVx * scale + hitNx * (2.4 + speedFactor * 3.0) + right.x * sideDeflect + fwd.x * 0.8,
    vy: clamp(2.6 + carSpeed * 0.18, 2.8, isPlayer ? 6.4 : 7.8),
    vz: carVz * scale + hitNz * (2.4 + speedFactor * 3.0) + right.z * sideDeflect + fwd.z * 0.8,
    hitZone: 'bumper',
    sideOffset: clamp(localX, -1, 1),
  };
}
