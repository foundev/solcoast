import * as THREE from 'three';
import { VEHICLE_MAX_HP_TABLE } from '../core/health';
import type { ReflectionsQuality, ShadowQuality } from '../systems/graphicsSettings';
import {
  clamp,
  forwardFromYaw,
  lerp,
  rightFromYaw,
  wrapAngle,
  type AABB,
  type OBB2D,
} from '../core/math';
import { resolveCarVsBuildingSAT, resolveCarVsCarSAT, resolveCarVsObbSAT } from '../core/physics';
import { forEachNearbyAABB, forEachNearbyOBB } from '../core/spatialGrid';
import type { CarModelKind } from '../world/assets';
import { getGroundHeight, isDeepWater } from '../world/cityData';
import { createLightGlowTexture } from '../world/postfx';
import { createContactShadowTexture, createSmokePuffTexture } from '../world/textures';
import {
  createSculptedCabinGeometry,
  createSculptedCarBodyGeometry,
} from './carGeometry';

export interface PaintFinish {
  name: string;
  hex: number;
  accentHex: number;
  caliperHex: number;
}

export const PAINT_FINISHES: PaintFinish[] = [
  { name: 'Rosso Corsa', hex: 0xa6121f, accentHex: 0xd8c8be, caliperHex: 0xe6b822 },
  { name: 'GT Silver Metallic', hex: 0x9aa2ac, accentHex: 0xdde3eb, caliperHex: 0xc81e2b },
  { name: 'Glacier Pearl', hex: 0xeaeef2, accentHex: 0x262c36, caliperHex: 0xc81e2b },
  { name: 'Obsidian Metallic', hex: 0x141820, accentHex: 0x9da5b0, caliperHex: 0xe6b822 },
  { name: 'Biscayne Sapphire', hex: 0x163868, accentHex: 0xc2d0e4, caliperHex: 0xd8a824 },
  { name: 'Champagne Bronze', hex: 0x9e835c, accentHex: 0xe8dec8, caliperHex: 0xb81d2a },
];

/** Exact measured cockpit driver-seat Hips anchor (local to vehicle bodyGroup) for every 3D car model */
// Car/truck seat anchors. Bicycles are intentionally absent: riders use the
// dedicated BIKE_FIT anchors in player.ts (this record also drives the
// car-cockpit seat-pose test loop, which is car-specific).
export const DRIVER_SEAT_OFFSETS: Partial<Record<CarModelKind, { x: number; y: number; z: number }>> = {
  ferrari: { x: -0.34, y: 0.32, z: 0.14 },
  spyder: { x: -0.35, y: 0.42, z: 0.08 },
  gt: { x: -0.35, y: 0.36, z: -0.04 },
  coupe: { x: -0.35, y: 0.4, z: -0.02 },
  jdm: { x: -0.32, y: 0.41, z: 0.16 },
  ev: { x: -0.35, y: 0.54, z: 0.04 },
  taxi: { x: -0.35, y: 0.56, z: 0.02 },
  suv: { x: -0.37, y: 0.62, z: 0.04 },
  // Yard tractor: high cab-over seat (hips anchor above the cushion).
  yardtruck: { x: -0.38, y: 1.61, z: -1.72 },
};

export type VehicleBodyStyle = 'supercar' | 'sedan' | 'spyder' | 'coupe' | 'bicycle';

/** Bicycle head-tube steering axes (three.js space: up + slightly rearward). */
export const BIKE_HEAD_AXIS: Partial<Record<CarModelKind, THREE.Vector3>> = {
  bike_cruiser: new THREE.Vector3(0, Math.cos(0.349), Math.sin(0.349)),
  bike_road: new THREE.Vector3(0, Math.cos(0.279), Math.sin(0.279)),
  bike_beach: new THREE.Vector3(0, Math.cos(0.419), Math.sin(0.419)),
};

export type EngineSoundProfile =
  | 'exotic-v12'
  | 'muscle-v8'
  | 'flat6'
  | 'turbo-jdm'
  | 'sport-v6'
  | 'electric-ev'
  | 'commuter-i4'
  | 'heavy-v8';

export type TorqueProfile = 'ev' | 'high-rev' | 'balanced' | 'low-end';

export interface VehicleConfig {
  id: string;
  name: string;
  style: VehicleBodyStyle;
  modelKind: CarModelKind;
  defaultPaintIndex: number;
  customColorHex?: number;
  spawnX: number;
  spawnZ: number;
  spawnYaw: number;
  maxSpeed: number;
  accel: number;
  brakeDecel: number;
  turnRate: number;
  grip: number;
  driftBias: number;
  mass: number;
  numGears: number;
  shiftDuration: number;
  torqueProfile: TorqueProfile;
  engineSound: EngineSoundProfile;
  maxHp: number;
  /** Collision footprint half-extents (meters); cars default to 1.06 x 2.28 in physics. */
  halfWidth?: number;
  halfLength?: number;
  /** Rack-parked bikes: must be lockpicked (timed theft) before mounting. */
  locked?: boolean;
}

interface ModelPerfPreset {
  name: string;
  style: VehicleBodyStyle;
  maxSpeed: number;
  accel: number;
  brakeDecel: number;
  turnRate: number;
  grip: number;
  driftBias: number;
  mass: number;
  numGears: number;
  shiftDuration: number;
  torqueProfile: TorqueProfile;
  engineSound: EngineSoundProfile;
  halfWidth?: number;
  halfLength?: number;
}

export const MODEL_SPEC_TABLE: Record<CarModelKind, ModelPerfPreset> = {
  // Italian mid-engine V12 exotic: realistic ~2.7s 0-60 launch, pulling hard through 7 gears up to ~175 mph!
  ferrari: {
    name: 'Solstice GT',
    style: 'supercar',
    maxSpeed: 78,
    accel: 17.5,
    brakeDecel: 46,
    turnRate: 2.55,
    grip: 9.0,
    driftBias: 1.12,
    mass: 1410,
    numGears: 7,
    shiftDuration: 0.1,
    torqueProfile: 'high-rev',
    engineSound: 'exotic-v12',
  },
  // Twin-turbo V8 super-coupe: deep muscular pull through 6 gears up to ~161 mph!
  gt: {
    name: 'Street GT',
    style: 'coupe',
    maxSpeed: 72,
    accel: 16.0,
    brakeDecel: 43,
    turnRate: 2.42,
    grip: 7.7,
    driftBias: 1.24,
    mass: 1560,
    numGears: 6,
    shiftDuration: 0.13,
    torqueProfile: 'low-end',
    engineSound: 'muscle-v8',
  },
  // Lightweight flat-6 roadster: razor-sharp canyon handling up to ~148 mph!
  spyder: {
    name: 'Coastal Spyder',
    style: 'spyder',
    maxSpeed: 66,
    accel: 14.2,
    brakeDecel: 41,
    turnRate: 2.72,
    grip: 8.3,
    driftBias: 1.16,
    mass: 1320,
    numGears: 6,
    shiftDuration: 0.15,
    torqueProfile: 'high-rev',
    engineSound: 'flat6',
  },
  // Tuned turbo drift coupe: loose tail-happy drift bias, turbo spool & blow-off flutter up to ~143 mph!
  jdm: {
    name: 'Biscayne JDM',
    style: 'coupe',
    maxSpeed: 64,
    accel: 14.8,
    brakeDecel: 39,
    turnRate: 2.68,
    grip: 6.7,
    driftBias: 1.38,
    mass: 1390,
    numGears: 6,
    shiftDuration: 0.14,
    torqueProfile: 'high-rev',
    engineSound: 'turbo-jdm',
  },
  // Balanced V6 grand tourer (~136 mph), refined grip & smooth shifts
  coupe: {
    name: 'Miami GT Coupe',
    style: 'coupe',
    maxSpeed: 61,
    accel: 12.8,
    brakeDecel: 37,
    turnRate: 2.36,
    grip: 8.4,
    driftBias: 1.12,
    mass: 1580,
    numGears: 6,
    shiftDuration: 0.17,
    torqueProfile: 'balanced',
    engineSound: 'sport-v6',
  },
  // Dual-motor AWD EV: quickest instant 0-60 launch off the line, planted battery grip, ~141 mph top speed!
  ev: {
    name: 'Metro EV',
    style: 'sedan',
    maxSpeed: 63,
    accel: 19.5,
    brakeDecel: 39,
    turnRate: 2.24,
    grip: 9.8,
    driftBias: 0.92,
    mass: 1940,
    numGears: 1,
    shiftDuration: 0,
    torqueProfile: 'ev',
    engineSound: 'electric-ev',
  },
  // Everyday city cruiser taxi: realistic sedan acceleration up to ~110 mph
  taxi: {
    name: 'Sol City Taxi',
    style: 'sedan',
    maxSpeed: 49,
    accel: 9.6,
    brakeDecel: 32,
    turnRate: 2.18,
    grip: 8.1,
    driftBias: 1.0,
    mass: 1710,
    numGears: 5,
    shiftDuration: 0.22,
    torqueProfile: 'balanced',
    engineSound: 'commuter-i4',
  },
  // Port Sol terminal yard tractor: cab-over shunt truck, yard-limited ~34 mph,
  // torquey low-end diesel grunt for hauling chassis around the container yard.
  yardtruck: {
    name: 'Port Yard Tractor',
    style: 'sedan',
    maxSpeed: 15,
    accel: 5.2,
    brakeDecel: 20,
    turnRate: 1.7,
    grip: 7.2,
    driftBias: 0.95,
    mass: 6800,
    numGears: 3,
    shiftDuration: 0.3,
    torqueProfile: 'low-end',
    engineSound: 'heavy-v8',
    halfWidth: 1.25,
    halfLength: 2.9,
  },
  // Rideable bicycles (human-powered; 'ev' curve reused as a single-speed
  // pedal-power curve, audio silenced for bikes in main.ts).
  bike_cruiser: {
    name: 'Miami Cruiser',
    style: 'bicycle',
    maxSpeed: 8.5,
    accel: 2.6,
    brakeDecel: 10,
    turnRate: 2.0,
    grip: 14,
    driftBias: 1,
    mass: 18,
    numGears: 1,
    shiftDuration: 0,
    torqueProfile: 'ev',
    engineSound: 'electric-ev',
    halfWidth: 0.30, halfLength: 0.92,
  },
  bike_road: {
    name: 'Biscayne Road Bike',
    style: 'bicycle',
    maxSpeed: 12.5,
    accel: 3.2,
    brakeDecel: 11,
    turnRate: 2.4,
    grip: 14,
    driftBias: 1,
    mass: 11,
    numGears: 1,
    shiftDuration: 0,
    torqueProfile: 'ev',
    engineSound: 'electric-ev',
    halfWidth: 0.30, halfLength: 0.92,
  },
  bike_beach: {
    name: 'Key Sol Beach Cruiser',
    style: 'bicycle',
    maxSpeed: 9.5,
    accel: 2.4,
    brakeDecel: 10,
    turnRate: 1.9,
    grip: 14,
    driftBias: 1,
    mass: 20,
    numGears: 1,
    shiftDuration: 0,
    torqueProfile: 'ev',
    engineSound: 'electric-ev',
    halfWidth: 0.30, halfLength: 0.92,
  },
  // Heavy luxury V8 SUV: 2.35-ton ramming tank, deep bassy rumble, ~105 mph top speed
  suv: {
    name: 'Coastal SUV',
    style: 'sedan',
    maxSpeed: 47,
    accel: 8.8,
    brakeDecel: 30,
    turnRate: 1.92,
    grip: 8.6,
    driftBias: 0.96,
    mass: 2350,
    numGears: 5,
    shiftDuration: 0.24,
    torqueProfile: 'low-end',
    engineSound: 'heavy-v8',
  },
};

export function getModelDisplayName(kind: CarModelKind): string {
  return MODEL_SPEC_TABLE[kind].name;
}

export function createVehicleConfigForModel(
  id: string,
  modelKind: CarModelKind,
  spawnX: number,
  spawnZ: number,
  spawnYaw: number,
  customName?: string,
  customColorHex?: number,
  defaultPaintIndex = 0,
): VehicleConfig {
  const spec = MODEL_SPEC_TABLE[modelKind];
  return {
    id,
    name: customName ?? spec.name,
    style: spec.style,
    modelKind,
    defaultPaintIndex,
    customColorHex,
    spawnX,
    spawnZ,
    spawnYaw,
    maxSpeed: spec.maxSpeed,
    accel: spec.accel,
    brakeDecel: spec.brakeDecel,
    turnRate: spec.turnRate,
    grip: spec.grip,
    driftBias: spec.driftBias,
    mass: spec.mass,
    numGears: spec.numGears,
    shiftDuration: spec.shiftDuration,
    torqueProfile: spec.torqueProfile,
    engineSound: spec.engineSound,
    maxHp: VEHICLE_MAX_HP_TABLE[modelKind],
    halfWidth: spec.halfWidth,
    halfLength: spec.halfLength,
  };
}

export const DEFAULT_VEHICLES: VehicleConfig[] = [
  createVehicleConfigForModel('solstice-gt', 'ferrari', 144, 28, 0, 'Solstice GT', undefined, 0),
  createVehicleConfigForModel('biscayne-ev', 'ev', -196, -38, 0, 'Biscayne EV', undefined, 1),
  createVehicleConfigForModel('keysol-spyder', 'spyder', 18, 164, Math.PI * 0.5, 'Key Sol Spyder', undefined, 2),
  createVehicleConfigForModel('neon-apex', 'gt', -16, -90, Math.PI, 'Neon Apex', undefined, 3),
  createVehicleConfigForModel('ocean-taxi', 'taxi', 74, 18, 0, 'Sol City Taxi', undefined, 5),
  createVehicleConfigForModel('midnight-jdm', 'jdm', -66, 164, Math.PI * 0.5, 'Biscayne JDM', undefined, 4),
  createVehicleConfigForModel('coral-suv', 'suv', -286, 28, 0, 'Coral Cruiser SUV', undefined, 0),
  createVehicleConfigForModel('wynwood-coupe', 'coupe', -196, -268, Math.PI, 'Wynwood GT Coupe', undefined, 1),
];

export interface VehicleDriveInput {
  throttle: number;
  steer: number;
  handbrake: boolean;
}

export interface VehicleState {
  id: string;
  name: string;
  style: VehicleBodyStyle;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  yawRate: number;
  steerAngle: number;
  wheelSpin: number;
  suspOffset: number;
  suspVel: number;
  pitchTilt: number;
  pitchVel: number;
  rollTilt: number;
  rollVel: number;
  grounded: boolean;
  speed: number;
  lateralSpeed: number;
  drifting: boolean;
  braking: boolean;
  headlightsOn: boolean;
  paintIndex: number;
  odometerMeters: number;
  /** Rack-locked bike: lockpick channel required before mounting. */
  locked: boolean;
  mass: number;
  /** Active gear (-1 = R, 0 = N, 1..numGears = forward gears; EV uses 1 = D) */
  gear: number;
  /** Normalized engine RPM (0.12 = idle, 1.0 = redline) with real gear-ratio drops & downshift blips */
  rpm: number;
  /** Seconds remaining in active gear-change clutch/DCT cut */
  shiftTimer: number;
  /** Triggered for one tick when an upshift or downshift occurs (drives shift audio!) */
  lastShiftKind: 'none' | 'up' | 'down';
  lastCollisionImpact: number;
  lastImpactX: number;
  lastImpactZ: number;
  lastImpactNx: number;
  lastImpactNz: number;
  lastHitPropObb: OBB2D | null;
  hp: number;
  maxHp: number;
  wrecked: boolean;
  /** Stolen/reclaimed junkyard junker: no roadside quick-repair — garages only. */
  junker: boolean;
  /** Currently impounded inside the Everglade Junkyard fence (tow-delivered). */
  inJunkyard: boolean;
  config: VehicleConfig;
  /** Collision footprint half-extents (undefined = car defaults in physics). */
  halfWidth?: number;
  halfLength?: number;
  /** Bicycle drivetrain state (radians / rad-per-sec); unused by cars. */
  crankAngle: number;
  crankOmega: number;
  pedaling: boolean;
  /** Which foot is down at a standstill (+1 right, -1 left) and 0..1 blend toward it. */
  bikeStandSide: number;
  bikeStandBlend: number;
}

export function computeGroundSlopeTilt(
  x: number,
  z: number,
  yaw: number,
): { pitch: number; roll: number } {
  const fwd = forwardFromYaw(yaw);
  const right = rightFromYaw(yaw);
  const yFwd = getGroundHeight(x + fwd.x * 1.8, z + fwd.z * 1.8);
  const yBack = getGroundHeight(x - fwd.x * 1.8, z - fwd.z * 1.8);
  const yRight = getGroundHeight(x + right.x * 0.9, z + right.z * 0.9);
  const yLeft = getGroundHeight(x - right.x * 0.9, z - right.z * 0.9);
  // Right-hand rule in local car frame (-Z forward, +X right, +Y up):
  //  - +pitch (rotation.x > 0) lifts nose (-Z -> +Y): positive when uphill (yFwd > yBack)
  //  - +roll  (rotation.z > 0) lifts right side (+X -> +Y): positive when right is higher (yRight > yLeft)
  return {
    pitch: clamp(Math.atan2(yFwd - yBack, 3.6), -0.26, 0.26),
    roll: clamp(Math.atan2(yRight - yLeft, 1.8), -0.22, 0.22),
  };
}

export function createVehicleState(cfg: VehicleConfig): VehicleState {
  const initSlope = computeGroundSlopeTilt(cfg.spawnX, cfg.spawnZ, cfg.spawnYaw);
  return {
    id: cfg.id,
    name: cfg.name,
    style: cfg.style,
    x: cfg.spawnX,
    y: getGroundHeight(cfg.spawnX, cfg.spawnZ),
    z: cfg.spawnZ,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: cfg.spawnYaw,
    yawRate: 0,
    steerAngle: 0,
    wheelSpin: 0,
    suspOffset: 0,
    suspVel: 0,
    pitchTilt: initSlope.pitch,
    pitchVel: 0,
    rollTilt: initSlope.roll,
    rollVel: 0,
    grounded: true,
    speed: 0,
    lateralSpeed: 0,
    drifting: false,
    braking: false,
    headlightsOn: true,
    paintIndex: cfg.defaultPaintIndex,
    odometerMeters: 0,
    locked: cfg.locked ?? false,
    mass: cfg.mass,
    gear: 0,
    rpm: cfg.numGears <= 1 ? 0.05 : 0.14,
    shiftTimer: 0,
    lastShiftKind: 'none',
    lastCollisionImpact: 0,
    lastImpactX: cfg.spawnX,
    lastImpactZ: cfg.spawnZ,
    lastImpactNx: 0,
    lastImpactNz: 1,
    lastHitPropObb: null,
    hp: cfg.maxHp,
    maxHp: cfg.maxHp,
    wrecked: false,
    junker: false,
    inJunkyard: false,
    config: cfg,
    halfWidth: cfg.halfWidth,
    halfLength: cfg.halfLength,
    crankAngle: 0,
    crankOmega: 0,
    pedaling: false,
    bikeStandSide: 1,
    bikeStandBlend: cfg.style === 'bicycle' ? 1 : 0,
  };
}

/**
 * Arcade-sim dynamic vehicle physics model:
 * - True yaw angular momentum (`yawRate`) with front/rear tire slip-angle grip & powerslides
 * - Controllable handbrake drifts, RWD exit oversteer, & counter-steer recovery
 * - Real 3D airborne jumps off bridges/ramps/dunes under gravity (-21 m/s²)
 * - Second-order damped spring suspension (`suspOffset`, `pitchTilt`, `rollTilt`) with squat, dive, body roll & landing compression
 * - Rotational crash impulse when glancing off walls & corners
 */
export function stepVehiclePhysics(
  v: VehicleState,
  input: VehicleDriveInput,
  dt: number,
  colliders: AABB[],
  propObbs: OBB2D[] = [],
  isSubstep = false,
): void {
  const safeDt = clamp(dt, 0.001, 0.05);
  // Anti-tunneling: at speed on a slow frame a single step can jump clean
  // through thin stacks (reefer rows, rail wagons) — split into two half
  // steps so SAT contact always registers before the far face.
  if (!isSubstep && Math.hypot(v.vx, v.vz) * safeDt > 1.4) {
    stepVehiclePhysics(v, input, safeDt / 2, colliders, propObbs, true);
    stepVehiclePhysics(v, input, safeDt / 2, colliders, propObbs, true);
    return;
  }
  v.lastCollisionImpact = 0;
  v.lastHitPropObb = null;
  v.lastShiftKind = 'none';
  if (v.shiftTimer > 0) {
    v.shiftTimer = Math.max(0, v.shiftTimer - safeDt);
  }
  if (v.wrecked) {
    v.headlightsOn = false;
    input = { throttle: 0, steer: 0, handbrake: true };
  }

  const fwd = forwardFromYaw(v.yaw);
  const right = rightFromYaw(v.yaw);

  let forwardSpeed = v.vx * fwd.x + v.vz * fwd.z;
  let lateralSpeed = v.vx * right.x + v.vz * right.z;
  const prevForward = forwardSpeed;

  const isSportRwd = v.style === 'supercar' || v.style === 'coupe' || v.style === 'spyder';
  const isBike = v.style === 'bicycle';
  const absSpeed = Math.abs(forwardSpeed);

  // Speed-sensitive steering angle (tight low-speed lock, stable high-speed precision)
  const maxSteerAngle = isBike
    ? lerp(0.52, 0.3, clamp(absSpeed / v.config.maxSpeed, 0, 1))
    : lerp(0.54, 0.24, clamp(absSpeed / v.config.maxSpeed, 0, 1));
  const targetSteer = input.steer * maxSteerAngle;
  v.steerAngle = lerp(v.steerAngle, targetSteer, clamp(safeDt * 12, 0, 1));

  v.braking = false;
  let accelForce = 0;

  if (v.grounded) {
    // 1. Longitudinal drive with per-car torque curve & momentary shift power-cut
    if (input.handbrake) {
      v.braking = true;
      const hbDecel = v.config.brakeDecel * 0.52 * safeDt;
      if (absSpeed <= hbDecel) forwardSpeed = 0;
      else forwardSpeed -= Math.sign(forwardSpeed) * hbDecel;
    } else if (input.throttle > 0.05) {
      if (forwardSpeed < -1.2) {
        v.braking = true;
        forwardSpeed += v.config.brakeDecel * safeDt;
      } else {
        const topRatio = clamp(forwardSpeed / v.config.maxSpeed, 0, 1);
        let torqueCurve: number;
        if (v.config.torqueProfile === 'ev') {
          // Electric dual-motor: ferocious 0-60 instant torque, tapering smoothly near top speed
          torqueCurve = topRatio < 0.45 ? 1.32 - topRatio * 0.35 : 1.16 - (topRatio - 0.45) * 1.45;
        } else if (v.config.torqueProfile === 'high-rev') {
          // High-revving exotic / flat-6 / turbo: builds power cleanly through mid & upper band
          torqueCurve = 0.96 + Math.sin(topRatio * Math.PI * 0.85) * 0.34 - topRatio * 0.42;
        } else if (v.config.torqueProfile === 'low-end') {
          // Torquey V8: strong grunt off the line & mid-range
          torqueCurve = 1.24 - topRatio * 0.72;
        } else {
          torqueCurve = 1.12 - topRatio * 0.7;
        }
        const shiftCut = v.shiftTimer > 0 && v.config.numGears > 1 ? 0.38 : 1.0;
        // Police-disable limp mode: a battered hull loses drive power and top end
        // well before it finally dies at 0 HP, so cruisers can run a suspect down.
        const hpRatio = v.maxHp > 0 ? clamp(v.hp / v.maxHp, 0, 1) : 1;
        const hpPowerScale = hpRatio >= 0.6 ? 1 : 0.42 + 0.58 * (hpRatio / 0.6);
        const delta =
          input.throttle * v.config.accel * Math.max(0.24, torqueCurve) * shiftCut * hpPowerScale * safeDt;
        forwardSpeed += delta;
        accelForce = delta / safeDt;
      }
    } else if (input.throttle < -0.05) {
      if (forwardSpeed > 1.2) {
        v.braking = true;
        const delta = v.config.brakeDecel * safeDt;
        forwardSpeed -= delta;
        accelForce = -delta / safeDt;
      } else {
        const delta = input.throttle * v.config.accel * 0.56 * safeDt;
        forwardSpeed += delta;
        accelForce = delta / safeDt;
      }
    } else {
      // Natural rolling resistance + quadratic aero drag
      const drag = (0.72 + absSpeed * 0.012) * safeDt;
      forwardSpeed *= Math.exp(-drag);
      if (Math.abs(forwardSpeed) < 0.06) forwardSpeed = 0;
    }

    const limpTopSpeed =
      v.maxHp > 0 && v.hp / v.maxHp < 0.6
        ? v.config.maxSpeed * (0.55 + 0.45 * clamp(v.hp / v.maxHp / 0.6, 0, 1))
        : v.config.maxSpeed;
    forwardSpeed = clamp(forwardSpeed, -17, limpTopSpeed);
    // Bicycles never reverse-pedal: negative throttle is brake-only.
    if (isBike && forwardSpeed < 0) forwardSpeed = 0;

    // 2. Dynamic yaw rotational inertia & per-car tire slip/drift personality!
    const dirSign = forwardSpeed >= -0.1 ? 1 : -1;
    const speedEngage = clamp(Math.abs(forwardSpeed) / 6.5, 0, 1);
    const highSpeedTrim = 1.0 - clamp(Math.abs(forwardSpeed) / (v.config.maxSpeed * 1.55), 0, 0.36);

    // Handbrake or hard RWD throttle-cornering breaks rear traction into a smooth drift!
    const powerOversteer =
      isSportRwd && input.throttle > 0.65 && Math.abs(input.steer) > 0.5 && absSpeed > 10 && absSpeed < 38;
    const rearBreakaway =
      input.handbrake && absSpeed > 5.5
        ? 1.38 * v.config.driftBias
        : powerOversteer
          ? 1.08 * v.config.driftBias
          : 1.0;

    // Target angular velocity from steering + natural counter-steer recovery when sliding
    const desiredYawRate =
      input.steer * v.config.turnRate * speedEngage * highSpeedTrim * rearBreakaway * dirSign;

    // Responsive turn-in with real rotational inertia (lets car hold a slide & counter-steer!)
    const yawResponse = input.handbrake ? 5.0 : 8.5;
    v.yawRate = lerp(v.yawRate, desiredYawRate, clamp(safeDt * yawResponse, 0, 1));
    if (absSpeed < 0.35 && Math.abs(v.yawRate) < 0.15) {
      v.yawRate *= Math.exp(-10 * safeDt);
    }
    v.yaw = wrapAngle(v.yaw + v.yawRate * safeDt);

    // 3. Recompute lateral slip velocity in the newly rotated car frame
    const newFwd = forwardFromYaw(v.yaw);
    const newRight = rightFromYaw(v.yaw);
    const oldLat = v.vx * newRight.x + v.vz * newRight.z;

    // Dynamic per-car lateral grip (EV planted AWD vs JDM drift tail vs Exotic crisp grip!)
    const slipRatio = clamp(Math.abs(oldLat) / 11, 0, 1);
    const baseGrip = v.config.grip;
    const lateralGrip = input.handbrake
      ? 1.55 / Math.max(0.85, v.config.driftBias * 0.9)
      : powerOversteer
        ? 3.6 / Math.max(0.9, v.config.driftBias)
        : lerp(baseGrip, baseGrip * 0.52, slipRatio * 0.65);

    // Slight rear kickout during handbrake/power-slide adds authentic arcade drift angle!
    const driftKick =
      (input.handbrake || powerOversteer) && absSpeed > 8
        ? -input.steer * absSpeed * (input.handbrake ? 0.14 : 0.055) * safeDt
        : 0;
    lateralSpeed = oldLat * Math.exp(-lateralGrip * safeDt) + driftKick;
    if (Math.abs(lateralSpeed) < 0.03) lateralSpeed = 0;

    // Mild cornering scrub when drifting hard (realistic tire scrubbing energy loss)
    if (Math.abs(lateralSpeed) > 3.5) {
      forwardSpeed *= Math.exp(-0.28 * clamp(Math.abs(lateralSpeed) / 10, 0, 1) * safeDt);
    }

    const isBurnout = isSportRwd && input.handbrake && input.throttle > 0.5 && absSpeed < 6;
    v.drifting = isBurnout || ((input.handbrake || Math.abs(lateralSpeed) > 3.6) && absSpeed > 7.5);
    v.vx = newFwd.x * forwardSpeed + newRight.x * lateralSpeed;
    v.vz = newFwd.z * forwardSpeed + newRight.z * lateralSpeed;
  } else {
    // Mid-air ballistic flight: slight air drag & damped angular rotation!
    v.yawRate *= Math.exp(-1.4 * safeDt);
    v.yaw = wrapAngle(v.yaw + v.yawRate * safeDt);
    v.vx *= Math.exp(-0.18 * safeDt);
    v.vz *= Math.exp(-0.18 * safeDt);
    v.drifting = false;
  }

  // 4. Integrate XZ position & resolve exact SAT OBB building/wall collisions WITH corner-spin torque!
  const prevX = v.x;
  const prevZ = v.z;
  v.x += v.vx * safeDt;
  v.z += v.vz * safeDt;

  forEachNearbyAABB(colliders, v.x, v.z, 4.0, (box) => {
    const contact = resolveCarVsBuildingSAT(v, box);
    if (contact.hit && contact.closingSpeed > 0.1) {
      const impact = contact.closingSpeed;
      if (impact > v.lastCollisionImpact) {
        v.lastCollisionImpact = impact;
        v.lastImpactX = contact.contactX;
        v.lastImpactZ = contact.contactZ;
        v.lastImpactNx = contact.nx;
        v.lastImpactNz = contact.nz;
      }
      // Realistic chassis compression & nose jolt on wall crunch
      v.pitchVel -= clamp(impact * 0.042, 0, 0.9);
      v.suspVel -= clamp(impact * 0.065, 0, 1.3);
    }
  });
  let bestPropImpact = 0;
  forEachNearbyOBB(propObbs, v.x, v.z, 4.0, (obb) => {
    const contact = resolveCarVsObbSAT(v, obb);
    if (contact.hit && contact.closingSpeed > 0.1) {
      const impact = contact.closingSpeed;
      if (impact > bestPropImpact) {
        bestPropImpact = impact;
        v.lastHitPropObb = obb;
      }
      if (impact > v.lastCollisionImpact) {
        v.lastCollisionImpact = impact;
        v.lastImpactX = contact.contactX;
        v.lastImpactZ = contact.contactZ;
        v.lastImpactNx = contact.nx;
        v.lastImpactNz = contact.nz;
      }
      v.pitchVel -= clamp(impact * 0.036, 0, 0.75);
      v.suspVel -= clamp(impact * 0.055, 0, 1.1);
    }
  });

  let nextX = v.x;
  let nextZ = v.z;
  if (isDeepWater(nextX, nextZ)) {
    if (!isDeepWater(nextX, prevZ)) {
      nextZ = prevZ;
      v.vz *= -0.25;
    } else if (!isDeepWater(prevX, nextZ)) {
      nextX = prevX;
      v.vx *= -0.25;
    } else {
      nextX = prevX;
      nextZ = prevZ;
      v.vx *= -0.3;
      v.vz *= -0.3;
    }
    v.lastCollisionImpact = Math.max(v.lastCollisionImpact, absSpeed * 0.4);
  }

  v.x = nextX;
  v.z = nextZ;

  // 5. Real 3D vertical gravity, crest jumps (Causeway, dunes, pier!) & spring-damper suspension!
  const prevGroundY = getGroundHeight(prevX, prevZ);
  const groundY = getGroundHeight(v.x, v.z);
  const terrainDrop = groundY - prevGroundY;
  const horizMoved = Math.hypot(v.x - prevX, v.z - prevZ);

  if (v.grounded) {
    // Estimate terrain vertical slope velocity when cresting ramps/bridges/dunes at speed
    const slopeVy = terrainDrop / safeDt;
    // Catch real air when flying off a sharp ramp/crest drop faster than gravity pulls down!
    if (slopeVy < -2.6 && horizMoved / safeDt > 14 && v.y > groundY + 0.08) {
      v.grounded = false;
      v.vy = clamp(v.vy, 0.8, 6.5);
    } else {
      // Track upward slope momentum so launching off a ramp crest carries upward velocity!
      if (slopeVy > 0.6 && horizMoved / safeDt > 10) {
        v.vy = lerp(v.vy, clamp(slopeVy, 0, 7.5), clamp(safeDt * 12, 0, 1));
      } else {
        v.vy *= Math.exp(-10 * safeDt);
      }

      const curbDelta = groundY - v.y;
      if (Math.abs(curbDelta) < 0.08) {
        // Track continuous rolling hill elevation immediately with zero vertical lag into or above the asphalt
        v.y = groundY;
      } else {
        v.y = lerp(v.y, groundY, clamp(safeDt * 24, 0, 1));
        if (Math.abs(v.y - groundY) < 0.01) v.y = groundY;
      }

      // Curb / dune bump compresses chassis suspension spring realistically!
      if (Math.abs(curbDelta) > 0.05 && horizMoved > 0.04) {
        v.suspVel -= clamp(curbDelta * 3.8, -1.8, 1.8);
        v.pitchVel -= clamp(curbDelta * 1.4, -0.7, 0.7);
      }
    }
  } else {
    v.vy -= 21.0 * safeDt;
    v.y += v.vy * safeDt;
    if (v.y <= groundY) {
      const landImpact = Math.max(0, -v.vy);
      v.y = groundY;
      v.vy = 0;
      v.grounded = true;
      // Heavy landing compresses suspension & triggers subtle bump impact!
      v.suspVel -= clamp(landImpact * 0.42, 0, 3.2);
      v.pitchVel -= clamp(landImpact * 0.06, 0, 0.6);
      if (landImpact > 4.5) {
        v.lastCollisionImpact = Math.max(v.lastCollisionImpact, landImpact * 0.7);
      }
    }
  }

  // Second-order damped spring suspension for vertical bounce, pitch (squat/dive), and body roll!
  const suspK = 68;
  const suspDamp = 9.5;
  v.suspVel += (-suspK * v.suspOffset - suspDamp * v.suspVel) * safeDt;
  v.suspOffset = clamp(
    v.suspOffset + v.suspVel * safeDt,
    isBike ? -0.035 : -0.18,
    isBike ? 0.035 : 0.16,
  );

  const curFwd = forwardFromYaw(v.yaw);
  const curRight = rightFromYaw(v.yaw);
  v.speed = v.vx * curFwd.x + v.vz * curFwd.z;
  v.lateralSpeed = v.vx * curRight.x + v.vz * curRight.z;
  v.odometerMeters += horizMoved;
  v.wheelSpin += (v.speed / (isBike ? 0.34 : 0.37)) * safeDt;

  // 6. Real Multi-Gear Transmission & RPM Simulation (upshift RPM drop + downshift rev-match blip!)
  const numGears = v.config.numGears;
  if (numGears <= 1) {
    // Single-speed direct-drive EV: smooth continuous RPM rise with zero shift interruptions
    v.gear = v.speed < -0.5 ? -1 : Math.abs(v.speed) < 0.35 ? 0 : 1;
    const targetEvRpm = clamp(0.05 + (Math.abs(v.speed) / v.config.maxSpeed) * 0.95, 0.05, 1.0);
    v.rpm = lerp(v.rpm, targetEvRpm, clamp(safeDt * 12, 0, 1));
  } else if (v.speed < -0.5) {
    v.gear = -1;
    const revRpm = clamp(0.18 + (Math.abs(v.speed) / 17) * 0.72 + Math.abs(input.throttle) * 0.08, 0.14, 0.96);
    v.rpm = lerp(v.rpm, revRpm, clamp(safeDt * 10, 0, 1));
  } else if (v.speed < 0.35 && input.throttle <= 0.05) {
    v.gear = 0;
    v.rpm = lerp(v.rpm, 0.14, clamp(safeDt * 8, 0, 1));
  } else {
    if (v.gear < 1) v.gear = 1;
    if (v.gear > numGears) v.gear = numGears;

    // Progressive per-gear top speed ratio (shorter punchy lower gears, tall overdrive top gear!)
    const gearMaxSpeed = (g: number): number => {
      const frac = Math.pow(g / numGears, 1.18);
      return v.config.maxSpeed * (0.15 + frac * 0.89);
    };
    const gearLow = v.gear === 1 ? 0 : gearMaxSpeed(v.gear - 1) * 0.56;
    const gearHigh = gearMaxSpeed(v.gear);
    const rawRpm = clamp(0.16 + ((v.speed - gearLow) / Math.max(3, gearHigh - gearLow)) * 0.82, 0.16, 1.02);

    // Upshift near redline when accelerating; downshift with hysteresis when decelerating/braking
    if (v.shiftTimer <= 0) {
      if (v.gear < numGears && rawRpm >= 0.94 && input.throttle > 0.1) {
        v.gear += 1;
        v.shiftTimer = v.config.shiftDuration;
        v.lastShiftKind = 'up';
        // Crisp RPM drop on upshift (gives unmistakable rising-dropping shift cadence!)
        v.rpm = clamp(v.rpm * 0.64, 0.34, 0.68);
      } else if (v.gear > 1 && rawRpm <= 0.35 && (input.throttle <= 0.25 || v.braking)) {
        v.gear -= 1;
        v.shiftTimer = v.config.shiftDuration * 0.85;
        v.lastShiftKind = 'down';
        // Sporty rev-match throttle blip on downshift!
        v.rpm = clamp(rawRpm + 0.34, 0.48, 0.88);
      }
    }

    const newLow = v.gear === 1 ? 0 : gearMaxSpeed(v.gear - 1) * 0.56;
    const newHigh = gearMaxSpeed(v.gear);
    const loadBump = input.throttle > 0.1 ? input.throttle * 0.06 : 0;
    const targetRpm = clamp(
      0.16 + ((v.speed - newLow) / Math.max(3, newHigh - newLow)) * 0.8 + loadBump,
      0.14,
      1.0,
    );
    const rpmTrackRate = v.shiftTimer > 0 ? 7.5 : 14.0;
    v.rpm = lerp(v.rpm, targetRpm, clamp(safeDt * rpmTrackRate, 0, 1));
  }

  const accelInstant = accelForce !== 0 ? accelForce : (v.speed - prevForward) / safeDt;
  // Soft suspension cars (SUV/Taxi/Sedan) roll & squat more than stiff supercars!
  const softness = v.style === 'sedan' ? 1.45 : v.style === 'spyder' ? 1.15 : 0.95;

  // Sample rolling road slope under front/rear axles & left/right track so all 4 tires rest flush on hills!
  let groundPitch = 0;
  let groundRoll = 0;
  if (v.grounded) {
    const slope = computeGroundSlopeTilt(v.x, v.z, v.yaw);
    groundPitch = slope.pitch;
    groundRoll = slope.roll;
  }

  // Right-hand rule around +X with nose at -Z: +pitch lifts nose (uphill + rear squat), -pitch dips nose (downhill + brake dive)
  const targetPitch = isBike
    ? v.grounded
      ? clamp(groundPitch, -0.3, 0.3)
      : clamp(v.vy * 0.024, -0.22, 0.22)
    : v.grounded
      ? clamp(groundPitch + accelInstant * 0.0034 * softness, -0.28, 0.28)
      : clamp(v.vy * 0.024, -0.22, 0.22);
  // Right-hand rule around +Z: +roll lifts +X (right side) & lowers -X (left side); turning right (+yawRate) leans left (-X down -> +rollTilt)
  const lateralG = v.grounded ? v.yawRate * v.speed * 0.012 + v.lateralSpeed * 0.008 : 0;
  // Bicycles lean INTO the turn (classic tan(lean) = v*yawRate/g balance),
  // blending to a parked standstill lean on the down-foot side when stopped.
  const bikeLean = isBike
    ? clamp(-Math.atan2(v.yawRate * Math.abs(v.speed), 9.81), -0.62, 0.62)
    : 0;
  const bikeStandRoll = -0.2 * v.bikeStandSide;
  const targetRoll = isBike
    ? v.wrecked
      ? -1.25 * v.bikeStandSide // wrecked frame goes down on its side
      : groundRoll * 0.5 + bikeLean * (1 - v.bikeStandBlend) + bikeStandRoll * v.bikeStandBlend
    : clamp(groundRoll + lateralG * 0.38 * softness, -0.26, 0.26);

  const pitchK = 54;
  const pitchDamp = 8.2;
  v.pitchVel += (pitchK * (targetPitch - v.pitchTilt) - pitchDamp * v.pitchVel) * safeDt;
  v.pitchTilt = clamp(v.pitchTilt + v.pitchVel * safeDt, -0.3, 0.3);

  const rollK = isBike ? 110 : 50;
  const rollDamp = isBike ? 16 : 7.8;
  v.rollVel += (rollK * (targetRoll - v.rollTilt) - rollDamp * v.rollVel) * safeDt;
  const rollLimit = isBike ? (v.wrecked ? 1.45 : 0.68) : 0.28;
  v.rollTilt = clamp(v.rollTilt + v.rollVel * safeDt, -rollLimit, rollLimit);

  // ── Bicycle drivetrain: cadence follows road speed through the gear ratio
  //    while pedaling; freewheels to rest on the cranks when coasting, and
  //    eases the cranks level at a standstill so a foot can go down. ──
  if (isBike) {
    v.drifting = false;
    const gearRatio =
      v.config.modelKind === 'bike_road' ? 3.1 : v.config.modelKind === 'bike_beach' ? 2.2 : 2.45;
    v.pedaling = input.throttle > 0.05 && v.grounded && !v.wrecked;
    if (Math.abs(input.steer) > 0.25 && Math.abs(v.speed) < 1.2) {
      v.bikeStandSide = input.steer > 0 ? 1 : -1;
    }
    const standTarget = Math.abs(v.speed) < 0.6 && !v.pedaling ? 1 : 0;
    v.bikeStandBlend = clamp(
      v.bikeStandBlend + (standTarget > v.bikeStandBlend ? 1 : -1) * safeDt * 3.2,
      standTarget > v.bikeStandBlend ? v.bikeStandBlend : 0,
      standTarget > v.bikeStandBlend ? 1 : v.bikeStandBlend,
    );
    if (v.pedaling) {
      const targetOmega = v.speed > 0.3
        ? clamp(v.speed / (0.34 * gearRatio), 0, 10.5)
        : 7.0;
      v.crankOmega += clamp(targetOmega - v.crankOmega, -9 * safeDt, 9 * safeDt);
    } else {
      v.crankOmega *= Math.exp(-2.8 * safeDt);
      if (Math.abs(v.crankOmega) < 0.02) v.crankOmega = 0;
    }
    v.crankAngle = (v.crankAngle + v.crankOmega * safeDt) % (Math.PI * 2);
    if (v.bikeStandBlend > 0.5 && Math.abs(v.speed) < 0.6) {
      // Ease cranks to the nearest level position (pedals horizontal).
      const level = Math.round(v.crankAngle / Math.PI) * Math.PI;
      let diff = level - v.crankAngle;
      if (diff > Math.PI) diff -= Math.PI * 2;
      if (diff < -Math.PI) diff += Math.PI * 2;
      v.crankAngle += diff * clamp(safeDt * 5, 0, 1);
    }
    // HUD bar reads cadence for bikes (gear text shows rpm in formatVehicleGear).
    v.rpm = clamp(v.crankOmega / 10.5, 0, 1);
  }
}

/**
 * Resolves exact 2D SAT rigid-body collisions between ALL drivable player vehicles
 * (so you can NEVER drive through parked fleet cars — ramming a parked taxi or SUV
 * physically shunts, spins, and jolts both vehicles with true mass & lever-arm physics!).
 */
export function resolveVehiclePairCollisions(vehicles: VehicleState[]): void {
  const n = vehicles.length;
  for (let i = 0; i < n; i++) {
    const a = vehicles[i];
    const aMoving = Math.abs(a.vx) > 0.02 || Math.abs(a.vz) > 0.02 || Math.abs(a.yawRate) > 0.02;
    for (let j = i + 1; j < n; j++) {
      const b = vehicles[j];
      if (!aMoving && Math.abs(b.vx) <= 0.02 && Math.abs(b.vz) <= 0.02 && Math.abs(b.yawRate) <= 0.02) {
        // Two stationary parked vehicles — quick AABB pre-check only if someone spawned/teleported overlapping
        if (Math.abs(a.x - b.x) > 6.5 || Math.abs(a.z - b.z) > 6.5) continue;
      } else if (Math.abs(a.x - b.x) > 8.0 || Math.abs(a.z - b.z) > 8.0) {
        continue;
      }
      const contact = resolveCarVsCarSAT(a, b);
      if (!contact.hit) continue;

      if (contact.closingSpeed > 0.25) {
        const impact = contact.closingSpeed;
        for (let ci = 0; ci < 2; ci++) {
          const car = ci === 0 ? a : b;
          if (impact > car.lastCollisionImpact) {
            car.lastCollisionImpact = impact;
            car.lastImpactX = contact.contactX;
            car.lastImpactZ = contact.contactZ;
            car.lastImpactNx = contact.nx;
            car.lastImpactNz = contact.nz;
          }
          car.suspVel -= clamp(impact * 0.08, 0, 1.5);
          car.pitchVel -= clamp(impact * 0.045, 0, 0.9);
          car.rollVel += clamp((ci === 0 ? 1 : -1) * impact * 0.05, -0.9, 0.9);
          const cf = forwardFromYaw(car.yaw);
          car.speed = car.vx * cf.x + car.vz * cf.z;
        }
      }
    }
  }
}

export function speedToMph(speedMetersPerSec: number): number {
  return Math.round(Math.abs(speedMetersPerSec) * 2.23694);
}

export function computeGear(speedMetersPerSec: number): string {
  if (speedMetersPerSec < -0.6) return 'R';
  if (Math.abs(speedMetersPerSec) < 0.4) return 'N';
  const mph = Math.abs(speedMetersPerSec) * 2.23694;
  if (mph < 22) return '1';
  if (mph < 44) return '2';
  if (mph < 68) return '3';
  if (mph < 92) return '4';
  if (mph < 112) return '5';
  return '6';
}

export function formatVehicleGear(v: VehicleState): string {
  // Bicycles have no gearbox: the HUD gear readout shows pedal cadence (rpm).
  if (v.style === 'bicycle') return `${Math.round(v.crankOmega * 9.5493)}`;
  if (v.gear < 0) return 'R';
  if (v.gear === 0) return 'N';
  if (v.config.numGears <= 1) return 'D';
  return String(v.gear);
}

function createLicensePlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, '#fff7eb');
  grad.addColorStop(0.55, '#ffffff');
  grad.addColorStop(1, '#d8f6f2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 64);
  ctx.strokeStyle = '#ff5e8e';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 122, 58);
  ctx.fillStyle = '#0e7c7b';
  ctx.font = 'bold 11px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText('SOL COAST', 64, 17);
  ctx.fillStyle = '#182234';
  ctx.font = '900 28px system-ui';
  ctx.fillText('SOL 305', 64, 48);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface DriftSmokeParticle {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
}

export interface ActiveHeadlightRig {
  spot: THREE.SpotLight;
  target: THREE.Object3D;
  sync: (activeVehicle: VehicleState | null, nightFactor: number) => void;
}

/** Single shared SpotLight rig attached dynamically to whichever car the player is driving (1 SpotLight total!) */
export function createActiveHeadlightRig(scene: THREE.Scene): ActiveHeadlightRig {
  const spot = new THREE.SpotLight(0xfff7e8, 0, 56, Math.PI * 0.25, 0.58, 1.45);
  // Keep visible = true permanently and modulate intensity so Three.js never recompiles shaders on toggle/dusk!
  spot.visible = true;
  const target = new THREE.Object3D();
  spot.target = target;
  scene.add(spot);
  scene.add(target);

  return {
    spot,
    target,
    sync(activeVehicle, nightFactor) {
      const beamFade = Math.max(0, Math.min(1, (nightFactor - 0.28) / 0.45));
      if (!activeVehicle || !activeVehicle.headlightsOn || beamFade <= 0.01) {
        spot.intensity = 0;
        return;
      }
      const fwd = forwardFromYaw(activeVehicle.yaw);
      spot.position.set(
        activeVehicle.x + fwd.x * 2.35,
        activeVehicle.y + 0.85 + activeVehicle.suspOffset,
        activeVehicle.z + fwd.z * 2.35,
      );
      target.position.set(
        activeVehicle.x + fwd.x * 26,
        activeVehicle.y + 0.08,
        activeVehicle.z + fwd.z * 26,
      );
      target.updateMatrixWorld();
      spot.intensity = 14 * beamFade;
    },
  };
}

export interface VehicleGraphicsOptions {
  renderDist: number;
  shadows: ShadowQuality;
  reflections: ReflectionsQuality;
  particlesAndSkids: boolean;
}

export interface VehicleMeshHandles {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  paintMaterial: THREE.MeshPhysicalMaterial;
  accentMaterial: THREE.MeshStandardMaterial;
  caliperMaterial: THREE.MeshStandardMaterial;
  brakeLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  wheelMeshes: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  applyGraphicsOptions: (opts: VehicleGraphicsOptions) => void;
  syncFromState: (
    state: VehicleState,
    nightFactor: number,
    dt?: number,
    isOccupied?: boolean,
    focusX?: number,
    focusZ?: number,
  ) => void;
  applyPaint: (paintIndex: number) => void;
  attachGltfSupercar: (ferrariRoot: THREE.Group) => void;
  attachGltfCar: (carRoot: THREE.Group, isFerrari?: boolean) => void;
  dispose: () => void;
}

let sharedContactShadowTex: THREE.CanvasTexture | null = null;
let sharedPlateTex: THREE.CanvasTexture | null = null;
let sharedSmokeTex: THREE.CanvasTexture | null = null;
let sharedGlowTex: THREE.CanvasTexture | null = null;

/** Parked cars swap to simplified geometry / drop small parts once the player is this far away. */
const VEHICLE_LOD_DIST_SQ = 15 * 15;
const VEHICLE_DETAIL_DIST_SQ = 30 * 30;

export function createVehicleMesh(state: VehicleState, scene: THREE.Scene): VehicleMeshHandles {
  if (!sharedContactShadowTex) sharedContactShadowTex = createContactShadowTexture();
  if (!sharedPlateTex) sharedPlateTex = createLicensePlateTexture();
  if (!sharedSmokeTex) sharedSmokeTex = createSmokePuffTexture();
  if (!sharedGlowTex) sharedGlowTex = createLightGlowTexture();

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const finish = PAINT_FINISHES[state.paintIndex % PAINT_FINISHES.length];
  const initialColorHex = state.config.customColorHex ?? finish.hex;

  // Authentic metallic automotive basecoat + clearcoat finish reflecting HDRI sky & surroundings
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: initialColorHex,
    metalness: 0.58,
    roughness: 0.17,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.65,
  });

  const alloyRimMat = new THREE.MeshStandardMaterial({
    color: 0xb8c0ca,
    metalness: 0.92,
    roughness: 0.22,
    envMapIntensity: 1.5,
  });

  const rubberTireMat = new THREE.MeshStandardMaterial({
    color: 0x181a1e,
    metalness: 0.04,
    roughness: 0.88,
  });

  const accentMaterial = new THREE.MeshStandardMaterial({
    color: finish.accentHex,
    metalness: 0.55,
    roughness: 0.25,
  });

  const caliperMaterial = new THREE.MeshStandardMaterial({
    color: finish.caliperHex,
    metalness: 0.45,
    roughness: 0.28,
  });

  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x13161e,
    roughness: 0.3,
    metalness: 0.38,
    clearcoat: 0.65,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xeef3fa,
    metalness: 0.98,
    roughness: 0.08,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x091420,
    roughness: 0.03,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: 0.82,
    envMapIntensity: 2.3,
  });

  const interiorMat = new THREE.MeshStandardMaterial({
    color: state.style === 'spyder' ? 0x623b26 : 0x181c26,
    roughness: 0.75,
  });

  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4fcff,
    emissive: 0xd9f7ff,
    emissiveIntensity: 2.4,
  });

  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xff1638,
    emissive: 0xff1133,
    emissiveIntensity: 1.5,
  });

  // Soft ground ambient-occlusion contact shadow
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.1, 5.8),
    new THREE.MeshBasicMaterial({
      map: sharedContactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.86,
    }),
  );
  shadowPlane.rotation.x = -Math.PI * 0.5;
  shadowPlane.position.y = 0.045;
  if (state.style === 'bicycle') shadowPlane.scale.set(0.32, 0.42, 1);
  bodyGroup.add(shadowPlane);

  // 1. TRUE 3D MULTI-STATION LOFTED CURVED AUTOMOTIVE SHELL!
  const bodyMesh = new THREE.Mesh(createSculptedCarBodyGeometry(state.style), paintMaterial);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  // Dark recessed wheel well arches so tires sit tucked cleanly inside the fenders
  for (const wz of [-1.42, 1.42]) {
    const well = new THREE.Mesh(
      new THREE.CylinderGeometry(0.44, 0.44, 1.98, 16),
      carbonMat,
    );
    well.rotation.z = Math.PI * 0.5;
    well.position.set(0, 0.42, wz);
    bodyGroup.add(well);
  }

  // Front aero splitter, intake mesh, side skirts, wing mirrors, carbon diffuser & quad exhaust
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.07, 0.56), carbonMat);
  splitter.position.set(0, 0.21, -2.24);
  bodyGroup.add(splitter);

  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.2, 0.14), carbonMat);
  grille.position.set(0, 0.36, -2.38);
  bodyGroup.add(grille);

  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 2.38), carbonMat);
    skirt.position.set(side * 0.94, 0.23, 0);
    bodyGroup.add(skirt);

    // Sculpted side aero intake duct
    if (state.style === 'supercar' || state.style === 'coupe') {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.24, 0.64), carbonMat);
      intake.position.set(side * 0.99, 0.54, 0.65);
      bodyGroup.add(intake);
    }

    // Aerodynamic mirrors
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.06), carbonMat);
    stalk.position.set(side * 0.96, 0.9, -0.64);
    bodyGroup.add(stalk);
    const mirrorCap = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), paintMaterial);
    mirrorCap.scale.set(1.25, 0.66, 1.45);
    mirrorCap.position.set(side * 1.09, 0.94, -0.62);
    bodyGroup.add(mirrorCap);
  }

  // Rear carbon diffuser with vertical strakes + quad chrome exhaust tips + SOL 305 plate
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.24, 0.34), carbonMat);
  diffuser.position.set(0, 0.32, 2.22);
  bodyGroup.add(diffuser);
  for (let fx = -0.54; fx <= 0.54; fx += 0.27) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.4), carbonMat);
    fin.position.set(fx, 0.27, 2.25);
    bodyGroup.add(fin);
  }
  const exhaustGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.24, 12);
  exhaustGeo.rotateX(Math.PI * 0.5);
  for (const ex of [-0.6, -0.44, 0.44, 0.6]) {
    const tip = new THREE.Mesh(exhaustGeo, chromeMat);
    tip.position.set(ex, 0.32, 2.36);
    bodyGroup.add(tip);
  }

  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.45, 0.21),
    new THREE.MeshStandardMaterial({ map: sharedPlateTex, roughness: 0.38 }),
  );
  plate.position.set(0, 0.55, 2.37);
  bodyGroup.add(plate);

  // 2. Cockpit Interior + Visible Seated Driver Silhouette (turns steering wheel!)
  for (const sx of [-0.4, 0.4]) {
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.54, 0.14), interiorMat);
    seatBack.position.set(sx, 0.86, 0.44);
    seatBack.rotation.x = -0.22;
    bodyGroup.add(seatBack);
    const headrest = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.11, 4, 8), interiorMat);
    headrest.position.set(sx, 1.16, 0.5);
    bodyGroup.add(headrest);
  }
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.2, 0.52), carbonMat);
  dash.position.set(0, 0.8, -0.52);
  bodyGroup.add(dash);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(-0.4, 0.92, -0.34);
  steeringWheel.rotation.x = -0.35;
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 8, 16), carbonMat);
  steeringWheel.add(wheelRim);
  bodyGroup.add(steeringWheel);

  // 3. Sculpted Lofted Glass Greenhouse OR Open-Top Spyder Windshield & Roll Hoops
  if (state.style === 'spyder') {
    const wsFrame = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.52, 0.055), glassMat);
    wsFrame.position.set(0, 1.02, -0.76);
    wsFrame.rotation.x = -0.62;
    bodyGroup.add(wsFrame);

    for (const side of [-0.78, 0.78]) {
      const aPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.6, 8), paintMaterial);
      aPillar.position.set(side, 1.02, -0.76);
      aPillar.rotation.x = -0.62;
      bodyGroup.add(aPillar);
    }

    for (const side of [-0.42, 0.42]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.04, 10, 18, Math.PI), chromeMat);
      hoop.position.set(side, 0.98, 0.76);
      bodyGroup.add(hoop);
    }
  } else {
    const canopyMesh = new THREE.Mesh(createSculptedCabinGeometry(state.style), glassMat);
    canopyMesh.castShadow = true;
    bodyGroup.add(canopyMesh);

    const roofCap = new THREE.Mesh(
      new THREE.BoxGeometry(1.08, 0.045, state.style === 'sedan' ? 1.1 : 0.85),
      state.style === 'supercar' ? carbonMat : paintMaterial,
    );
    roofCap.position.set(0, state.style === 'sedan' ? 1.46 : 1.32, 0.12);
    bodyGroup.add(roofCap);
  }

  // Swan-neck carbon rear wing for supercar / coupe
  if (state.style === 'supercar' || state.style === 'coupe') {
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.05, 0.32), carbonMat);
    wingBlade.position.set(0, 1.18, 2.08);
    wingBlade.rotation.x = 0.08;
    wingBlade.castShadow = true;
    bodyGroup.add(wingBlade);

    for (const side of [-0.95, 0.95]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.21, 0.38), paintMaterial);
      endplate.position.set(side, 1.17, 2.08);
      bodyGroup.add(endplate);
    }
    for (const side of [-0.5, 0.5]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.27, 0.16), carbonMat);
      strut.position.set(side, 1.03, 2.01);
      strut.rotation.x = -0.18;
      bodyGroup.add(strut);
    }
  }

  // 4. Sculpted Angular LED Headlights + Additive Lens Glow Halos + Full-Width OLED Tailbar
  const headGlowSprites: THREE.Sprite[] = [];
  for (const side of [-1, 1]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.15, 0.26), carbonMat);
    housing.position.set(side * 0.62, 0.56, -2.24);
    housing.rotation.y = side * -0.22;
    bodyGroup.add(housing);

    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.05, 0.1), headlightMaterial);
    drl.position.set(side * 0.62, 0.59, -2.34);
    drl.rotation.y = side * -0.22;
    bodyGroup.add(drl);

    const glowMat = new THREE.SpriteMaterial({
      map: sharedGlowTex,
      color: 0xfff8ea,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(glowMat);
    sp.position.set(side * 0.62, 0.58, -2.42);
    sp.scale.set(0.52, 0.36, 1);
    bodyGroup.add(sp);
    headGlowSprites.push(sp);
  }

  const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 0.14), carbonMat);
  tailHousing.position.set(0, 0.74, 2.28);
  bodyGroup.add(tailHousing);

  const tailbar = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.075, 0.08), brakeLightMaterial);
  tailbar.position.set(0, 0.74, 2.34);
  bodyGroup.add(tailbar);

  const tailGlowSprites: THREE.Sprite[] = [];
  for (const side of [-0.62, 0.62]) {
    const tGlowMat = new THREE.SpriteMaterial({
      map: sharedGlowTex,
      color: 0xff2244,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(tGlowMat);
    sp.position.set(side, 0.74, 2.42);
    sp.scale.set(0.48, 0.32, 1);
    bodyGroup.add(sp);
    tailGlowSprites.push(sp);
  }

  // 5. Realistic Wheels: Rounded Torus Tires + 5-Spoke Alloy Rims + Brake Rotors & Stationary Calipers
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.86, metalness: 0.05 });
  const rotorMat = new THREE.MeshStandardMaterial({ color: 0xa0aab8, metalness: 0.84, roughness: 0.32 });

  const wheelPositions = [
    { x: -0.99, z: -1.42, front: true },
    { x: 0.99, z: -1.42, front: true },
    { x: -1.01, z: 1.42, front: false },
    { x: 1.01, z: 1.42, front: false },
  ];

  const wheelMeshes: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const proceduralWheelPivots: THREE.Object3D[] = [];
  let gltfWheelBaseRotX = 0;
  let bikeSteer: THREE.Object3D | null = null;
  let bikeCrank: THREE.Object3D | null = null;
  let bikeKickstand: THREE.Object3D | null = null;
  let kickstandAngle = 0;

  for (const wp of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, 0.37, wp.z);
    root.add(pivot);
    proceduralWheelPivots.push(pivot);
    if (wp.front) frontWheelPivots.push(pivot);

    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.12), caliperMaterial);
    caliper.position.set(Math.sign(wp.x) * 0.03, 0.06, wp.front ? 0.15 : -0.15);
    pivot.add(caliper);

    const wheelSpinGroup = new THREE.Group();
    pivot.add(wheelSpinGroup);
    wheelMeshes.push(wheelSpinGroup);

    const tread = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.24, 24), tireMat);
    tread.rotation.z = Math.PI * 0.5;
    tread.castShadow = true;
    wheelSpinGroup.add(tread);

    const sidewall = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.075, 10, 24), tireMat);
    sidewall.rotation.y = Math.PI * 0.5;
    sidewall.position.x = Math.sign(wp.x) * 0.075;
    wheelSpinGroup.add(sidewall);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.245, 0.27, 20), chromeMat);
    barrel.rotation.z = Math.PI * 0.5;
    wheelSpinGroup.add(barrel);

    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 18), rotorMat);
    rotor.rotation.z = Math.PI * 0.5;
    rotor.position.x = Math.sign(wp.x) * 0.02;
    wheelSpinGroup.add(rotor);

    const outerX = Math.sign(wp.x) * 0.135;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 12), accentMaterial);
    hub.rotation.z = Math.PI * 0.5;
    hub.position.x = outerX;
    wheelSpinGroup.add(hub);

    for (let sp = 0; sp < 5; sp++) {
      const ang = (sp / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.22, 0.042), chromeMat);
      spoke.position.set(outerX, Math.cos(ang) * 0.12, Math.sin(ang) * 0.12);
      spoke.rotation.x = ang;
      wheelSpinGroup.add(spoke);
    }
  }

  // Instanced persistent asphalt skid marks ring buffer (1 draw call instead of 160!) + pooled drift smoke!
  const MAX_SKIDS = 160;
  let skidInst: THREE.InstancedMesh | null = null;
  let skidWriteIdx = 0;
  let skidCount = 0;
  const skidDummy = new THREE.Object3D();
  const skidGeo = new THREE.PlaneGeometry(0.32, 0.92);
  skidGeo.rotateX(-Math.PI * 0.5);
  const skidMat = new THREE.MeshBasicMaterial({
    color: 0x0b0c10,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  const smokePool: DriftSmokeParticle[] = [];
  const freeSmokeSprites: THREE.Sprite[] = [];
  const shadowCasterMeshes: THREE.Mesh[] = [];
  let lastCastShadow = true;
  const detailMeshes: THREE.Mesh[] = [];
  const lodPairs: { mesh: THREE.Mesh; full: THREE.BufferGeometry; lod: THREE.BufferGeometry }[] = [];
  let lodActive = false;
  let detailShown = true;
  let smokeTimer = 0;
  let damageSmokeTimer = 0;
  let skidTimer = 0;
  let wreckedVisualApplied = false;
  let activeClearcoat = 1.0;

  scene.add(root);

  const applyPaint = (paintIndex: number) => {
    const p = PAINT_FINISHES[((paintIndex % PAINT_FINISHES.length) + PAINT_FINISHES.length) % PAINT_FINISHES.length];
    paintMaterial.color.setHex(p.hex);
    accentMaterial.color.setHex(p.accentHex);
    caliperMaterial.color.setHex(p.caliperHex);
  };

  const spawnSmokeSprite = (
    x: number,
    y: number,
    z: number,
    colorHex: number,
    opacity: number,
    scale: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
  ) => {
    if (!sharedSmokeTex) return;
    let sp = freeSmokeSprites.pop();
    if (!sp) {
      const mat = new THREE.SpriteMaterial({
        map: sharedSmokeTex,
        color: colorHex,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      sp = new THREE.Sprite(mat);
      scene.add(sp);
    } else {
      sp.visible = true;
      sp.material.color.setHex(colorHex);
      sp.material.opacity = opacity;
    }
    sp.position.set(x, y, z);
    sp.scale.set(scale, scale, 1);
    smokePool.push({ sprite: sp, vx, vy, vz, age: 0, maxAge });
  };

  let gfxRenderDistSq = 225 * 225;
  let gfxShadowDistSq = 96 * 96;
  let gfxShadowsEnabled = true;
  let gfxParticlesEnabled = true;

  const applyGraphicsOptions = (opts: VehicleGraphicsOptions) => {
    gfxRenderDistSq = opts.renderDist * opts.renderDist;
    gfxShadowsEnabled = opts.shadows !== 'off';
    const shDist = opts.shadows === 'high' ? 96 : opts.shadows === 'medium' ? 72 : 48;
    gfxShadowDistSq = shDist * shDist;
    gfxParticlesEnabled = opts.particlesAndSkids;

    activeClearcoat = opts.reflections === 'full' ? 1.0 : 0.0;
    const wantClearcoat = wreckedVisualApplied ? 0.0 : activeClearcoat;
    if (paintMaterial.clearcoat !== wantClearcoat) {
      paintMaterial.clearcoat = wantClearcoat;
      paintMaterial.needsUpdate = true;
    }
    if (glassMat.clearcoat !== wantClearcoat) {
      glassMat.clearcoat = wantClearcoat;
      glassMat.needsUpdate = true;
    }
    if (!gfxShadowsEnabled && lastCastShadow) {
      lastCastShadow = false;
      for (let i = 0; i < shadowCasterMeshes.length; i++) {
        shadowCasterMeshes[i].castShadow = false;
      }
    }
    if (!gfxParticlesEnabled) {
      if (skidInst) skidInst.visible = false;
      for (const p of smokePool) p.sprite.visible = false;
    } else if (skidInst) {
      skidInst.visible = true;
    }
  };

  const setRangeLod = (useLod: boolean, showDetail: boolean) => {
    if (useLod !== lodActive) {
      lodActive = useLod;
      for (let i = 0; i < lodPairs.length; i++) lodPairs[i].mesh.geometry = useLod ? lodPairs[i].lod : lodPairs[i].full;
    }
    if (showDetail !== detailShown) {
      detailShown = showDetail;
      for (let i = 0; i < detailMeshes.length; i++) detailMeshes[i].visible = showDetail;
    }
  };

  const syncFromState = (
    s: VehicleState,
    nightFactor: number,
    dt = 1 / 60,
    isOccupied = false,
    focusX?: number,
    focusZ?: number,
  ) => {
    // Distance-cull far unoccupied fleet/VIP cars and shadow-cull outside active shadow box!
    if (!isOccupied && focusX !== undefined && focusZ !== undefined) {
      const dx = s.x - focusX;
      const dz = s.z - focusZ;
      const dSq = dx * dx + dz * dz;
      const vis = dSq <= gfxRenderDistSq;
      root.visible = vis;
      if (!vis) return;
      setRangeLod(dSq > VEHICLE_LOD_DIST_SQ, dSq < VEHICLE_DETAIL_DIST_SQ);
      const wantShadow = gfxShadowsEnabled && dSq <= gfxShadowDistSq;
      if (wantShadow !== lastCastShadow) {
        lastCastShadow = wantShadow;
        for (let i = 0; i < shadowCasterMeshes.length; i++) {
          shadowCasterMeshes[i].castShadow = wantShadow;
        }
      }
    } else if (isOccupied) {
      root.visible = true;
      setRangeLod(false, true);
      const wantShadow = gfxShadowsEnabled;
      if (wantShadow !== lastCastShadow) {
        lastCastShadow = wantShadow;
        for (let i = 0; i < shadowCasterMeshes.length; i++) {
          shadowCasterMeshes[i].castShadow = wantShadow;
        }
      }
    }

    root.position.set(s.x, s.y, s.z);
    root.rotation.y = -s.yaw;
    bodyGroup.position.y = s.suspOffset;
    bodyGroup.rotation.x = s.pitchTilt;
    bodyGroup.rotation.z = s.rollTilt;

    steeringWheel.rotation.z = -s.steerAngle * 2.2;

    for (const p of frontWheelPivots) {
      p.rotation.y = -s.steerAngle;
    }
    for (const w of wheelMeshes) {
      w.rotation.x = gltfWheelBaseRotX - s.wheelSpin;
    }
    if (s.style === 'bicycle') {
      if (bikeSteer) {
        bikeSteer.quaternion.setFromAxisAngle(
          BIKE_HEAD_AXIS[s.config.modelKind] ?? BIKE_HEAD_AXIS.bike_cruiser!,
          -s.steerAngle,
        );
      }
      // Cranks turn the SAME sense as the wheels when pedalling forward
      // (rotation.x decreases as crankAngle increases) — positive would
      // pedal backwards while travelling forwards.
      if (bikeCrank) bikeCrank.rotation.x = -s.crankAngle;
      if (bikeKickstand) {
        // Flip the stand up once rolling/pedalling; settle it back down at
        // a standstill (parked, or mounted with a foot down).
        const raised = Math.abs(s.speed) > 0.4 || s.crankOmega > 0.5;
        const target = raised ? -2.18 : 0;
        const maxStep = 7 * dt;
        kickstandAngle += clamp(target - kickstandAngle, -maxStep, maxStep);
        bikeKickstand.rotation.z = kickstandAngle;
      }
    }

    const duskFade = Math.max(0, Math.min(1, (nightFactor - 0.28) / 0.45));
    headlightMaterial.emissiveIntensity = !s.wrecked && s.headlightsOn ? 0.55 + duskFade * 1.25 : 0.08;
    brakeLightMaterial.emissiveIntensity = s.wrecked
      ? 0.06
      : s.braking
        ? 1.85
        : 0.35 + duskFade * 0.75;

    if (s.wrecked !== wreckedVisualApplied) {
      wreckedVisualApplied = s.wrecked;
      if (s.wrecked) {
        paintMaterial.color.setHex(0x1c1e22);
        paintMaterial.roughness = 0.94;
        paintMaterial.metalness = 0.14;
        paintMaterial.clearcoat = 0;
        accentMaterial.color.setHex(0x282b32);
        glassMat.clearcoat = 0;
      } else {
        applyPaint(s.paintIndex);
        if (s.config.customColorHex !== undefined && s.paintIndex === s.config.defaultPaintIndex) {
          paintMaterial.color.setHex(s.config.customColorHex);
        }
        paintMaterial.roughness = 0.14;
        paintMaterial.metalness = 0.72;
        paintMaterial.clearcoat = activeClearcoat;
        glassMat.clearcoat = activeClearcoat;
      }
      paintMaterial.needsUpdate = true;
      glassMat.needsUpdate = true;
    }

    if (s.style !== 'bicycle') {
      for (const sp of headGlowSprites) {
        sp.visible = !s.wrecked && s.headlightsOn && duskFade > 0.05;
        sp.material.opacity = duskFade * 0.26;
      }
      for (const sp of tailGlowSprites) {
        sp.visible = !s.wrecked && (s.braking || duskFade > 0.05);
        sp.material.opacity = s.braking ? 0.32 : duskFade * 0.18;
        const sc = s.braking ? 0.64 : 0.48;
        sp.scale.set(sc, sc * 0.66, 1);
      }
    }

    // Engine damage / wreck hood smoke
    const hpRatio = s.maxHp > 0 ? s.hp / s.maxHp : 1;
    if (s.style !== 'bicycle' && (s.wrecked || hpRatio <= 0.6) && gfxParticlesEnabled) {
      damageSmokeTimer += dt;
      const interval = s.wrecked ? 0.08 : hpRatio <= 0.3 ? 0.11 : 0.2;
      if (damageSmokeTimer >= interval) {
        damageSmokeTimer = 0;
        const fwd = forwardFromYaw(s.yaw);
        const smokeHex = s.wrecked || hpRatio <= 0.3 ? 0x262a33 : 0x868e9c;
        spawnSmokeSprite(
          s.x + fwd.x * 1.48 + (Math.random() - 0.5) * 0.3,
          s.y + 0.96,
          s.z + fwd.z * 1.48 + (Math.random() - 0.5) * 0.3,
          smokeHex,
          s.wrecked ? 0.6 : 0.42,
          s.wrecked ? 1.05 : 0.75,
          (Math.random() - 0.5) * 0.45,
          1.45 + Math.random() * 0.7,
          (Math.random() - 0.5) * 0.45,
          s.wrecked ? 1.15 : 0.85,
        );
      }
    }

    // Drift tire smoke (recycled pool) & instanced asphalt skid marks (1 draw call!)
    if (s.drifting && !s.wrecked && gfxParticlesEnabled) {
      const fwd = forwardFromYaw(s.yaw);
      const right = rightFromYaw(s.yaw);

      smokeTimer += dt;
      if (smokeTimer >= 0.04 && sharedSmokeTex) {
        smokeTimer = 0;
        for (const side of [-0.96, 0.96]) {
          spawnSmokeSprite(
            s.x - fwd.x * 1.45 + right.x * side,
            s.y + 0.22,
            s.z - fwd.z * 1.45 + right.z * side,
            0xffffff,
            0.45,
            0.8,
            (Math.random() - 0.5) * 1.1,
            0.85 + Math.random() * 0.6,
            (Math.random() - 0.5) * 1.1,
            0.68 + Math.random() * 0.35,
          );
        }
      }

      skidTimer += dt;
      if (skidTimer >= 0.032) {
        skidTimer = 0;
        if (!skidInst) {
          skidInst = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
          skidInst.frustumCulled = false;
          skidInst.count = 0;
          scene.add(skidInst);
        }
        for (const side of [-0.96, 0.96]) {
          skidDummy.position.set(
            s.x - fwd.x * 1.42 + right.x * side,
            s.y + 0.058,
            s.z - fwd.z * 1.42 + right.z * side,
          );
          skidDummy.rotation.set(0, -s.yaw, 0);
          skidDummy.scale.set(1, 1, 1);
          skidDummy.updateMatrix();
          skidInst.setMatrixAt(skidWriteIdx, skidDummy.matrix);
          skidWriteIdx = (skidWriteIdx + 1) % MAX_SKIDS;
          if (skidCount < MAX_SKIDS) skidCount++;
        }
        skidInst.count = skidCount;
        skidInst.instanceMatrix.needsUpdate = true;
      }
    }

    for (let i = smokePool.length - 1; i >= 0; i--) {
      const p = smokePool[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.sprite.visible = false;
        freeSmokeSprites.push(p.sprite);
        smokePool.splice(i, 1);
      } else {
        const life = p.age / p.maxAge;
        p.sprite.position.x += p.vx * dt;
        p.sprite.position.y += p.vy * dt;
        p.sprite.position.z += p.vz * dt;
        const sc = 0.8 + life * 2.6;
        p.sprite.scale.set(sc, sc, 1);
        p.sprite.material.opacity = (1 - life) * 0.4;
      }
    }
  };

  const attachGltfCar = (carRoot: THREE.Group, isFerrari = false) => {
    // Remove & dispose procedural car shell & procedural wheel pivots while preserving glow halos & contact shadow
    for (let i = bodyGroup.children.length - 1; i >= 0; i--) {
      const child = bodyGroup.children[i];
      if (child instanceof THREE.Sprite || child === shadowPlane) continue;
      bodyGroup.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    for (const wp of proceduralWheelPivots) {
      root.remove(wp);
      wp.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    proceduralWheelPivots.length = 0;
    shadowCasterMeshes.length = 0;
    detailMeshes.length = 0;
    lodPairs.length = 0;
    lodActive = false;
    detailShown = true;

    carRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const name = obj.name.toLowerCase();
      const matName = Array.isArray(obj.material)
        ? ''
        : (obj.material?.name ?? '').toLowerCase();
      // Only cast shadows from primary exterior silhouette meshes (body/cabin/roof/tires/frame);
      // skipping tiny trim/caliper/interior/light/emblem submeshes cuts vehicle shadow draw calls ~60-75%
      // with zero visible change to the car's ground shadow.
      const isTinyDetail =
        /brake|caliper|led|light|lamp|lens|emblem|badge|logo|mirror|interior|seat|dash|steer|console|grille|chrome|trim|exhaust|spoke|bolt|handle|wiper|plate|rim|alloy/i.test(
          `${name} ${matName}`,
        );
      const shouldShadow = !isTinyDetail;
      // Range LOD: small non-light parts are hidden on far parked cars, and meshes that carry a
      // simplified twin (hero car) swap geometry once the player walks away.
      if (isTinyDetail && !/light|lamp|lens|led/i.test(`${name} ${matName}`)) detailMeshes.push(obj);
      const lodGeo = obj.userData.lodGeometry as THREE.BufferGeometry | undefined;
      if (lodGeo) lodPairs.push({ mesh: obj, full: obj.geometry, lod: lodGeo });
      obj.castShadow = shouldShadow && lastCastShadow;
      obj.receiveShadow = true;
      if (shouldShadow) {
        shadowCasterMeshes.push(obj);
      }

      if (
        name === 'body' ||
        matName === 'body_color' ||
        matName === 'paint' ||
        matName.startsWith('body paint')
      ) {
        obj.material = paintMaterial;
      } else if (
        name === 'glass' ||
        matName === 'glass_gray' ||
        matName.startsWith('glass') ||
        matName.includes('tinted glass')
      ) {
        obj.material = glassMat;
      } else if (
        name === 'lights_red' ||
        matName === 'taillight_glass' ||
        matName === 'redlens' ||
        matName.includes('tail lamp')
      ) {
        obj.material = brakeLightMaterial;
      } else if (
        name === 'lights' ||
        name === 'leds' ||
        matName === 'projector_glass' ||
        matName === 'clearlens' ||
        matName.includes('clear lamp')
      ) {
        obj.material = headlightMaterial;
      } else if (name === 'trim' || matName === 'carbon_fiber' || matName.includes('plastic') || matName.includes('grille')) {
        obj.material = carbonMat;
      } else if (matName === 'metal_chrome' || matName === 'chrome') {
        obj.material = chromeMat;
      } else if (name === 'brakes' || matName.includes('brake caliper')) {
        obj.material = caliperMaterial;
      } else if (
        matName.includes('tire') ||
        matName.includes('tyre') ||
        matName.includes('rubber') ||
        name.includes('tire')
      ) {
        obj.material = rubberTireMat;
      } else if (
        matName.includes('rim') ||
        matName.includes('alloy') ||
        matName.includes('wheel') ||
        matName === 'metal_gray' ||
        name.includes('rim')
      ) {
        obj.material = alloyRimMat;
      }
    });

    // Rewire steering & spinning wheels when the model provides dedicated wheel nodes (e.g. Ferrari 458)
    wheelMeshes.length = 0;
    frontWheelPivots.length = 0;
    if (isFerrari) {
      gltfWheelBaseRotX = -Math.PI * 0.5;
      const wheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
      for (const wn of wheelNames) {
        const wheelObj = carRoot.getObjectByName(wn);
        if (!wheelObj) continue;
        if (wn === 'wheel_fl' || wn === 'wheel_fr') {
          const parent = wheelObj.parent;
          if (parent) {
            const steerPivot = new THREE.Group();
            steerPivot.position.copy(wheelObj.position);
            wheelObj.position.set(0, 0, 0);
            parent.add(steerPivot);
            steerPivot.add(wheelObj);
            frontWheelPivots.push(steerPivot);
          }
        }
        wheelMeshes.push(wheelObj);
      }
    }

    // Bicycles: wire the steer/crank/wheel pivots and hide the car glow halos
    // (their fixed car-body positions would float around a bike frame).
    if (state.style === 'bicycle') {
      gltfWheelBaseRotX = 0;
      const wheelF = carRoot.getObjectByName('WheelFront');
      const wheelR = carRoot.getObjectByName('WheelRear');
      if (wheelF) wheelMeshes.push(wheelF);
      if (wheelR) wheelMeshes.push(wheelR);
      bikeSteer = carRoot.getObjectByName('Steer') ?? null;
      bikeCrank = carRoot.getObjectByName('Crank') ?? null;
      bikeKickstand = carRoot.getObjectByName('Kickstand') ?? null;
      for (const sp of headGlowSprites) sp.visible = false;
      for (const sp of tailGlowSprites) sp.visible = false;
    }

    bodyGroup.add(carRoot);
  };

  const attachGltfSupercar = (ferrariRoot: THREE.Group) => attachGltfCar(ferrariRoot, true);

  const dispose = () => {
    scene.remove(root);
    if (skidInst) {
      scene.remove(skidInst);
      skidInst = null;
    }
    skidGeo.dispose();
    skidMat.dispose();
    for (const p of smokePool) {
      scene.remove(p.sprite);
      p.sprite.material.dispose();
    }
    for (const sp of freeSmokeSprites) {
      scene.remove(sp);
      sp.material.dispose();
    }
    for (const sp of headGlowSprites) sp.material.dispose();
    for (const sp of tailGlowSprites) sp.material.dispose();
    paintMaterial.dispose();
    alloyRimMat.dispose();
    rubberTireMat.dispose();
    accentMaterial.dispose();
    caliperMaterial.dispose();
    carbonMat.dispose();
    chromeMat.dispose();
    glassMat.dispose();
    interiorMat.dispose();
    headlightMaterial.dispose();
    brakeLightMaterial.dispose();
    tireMat.dispose();
    rotorMat.dispose();
    shadowPlane.geometry.dispose();
    (shadowPlane.material as THREE.Material).dispose();
    smokePool.length = 0;
    freeSmokeSprites.length = 0;
  };

  syncFromState(state, 0.2, 0.016, false);

  return {
    root,
    bodyGroup,
    paintMaterial,
    accentMaterial,
    caliperMaterial,
    brakeLightMaterial,
    headlightMaterial,
    wheelMeshes,
    frontWheelPivots,
    applyGraphicsOptions,
    syncFromState,
    applyPaint,
    attachGltfSupercar,
    attachGltfCar,
    dispose,
  };
}
