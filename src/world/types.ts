import type { AABB, OBB2D } from '../core/math';
import type { LandscapePlan } from './landscaping';

export type DistrictId =
  | 'ocean-drive'
  | 'sol-beach'
  | 'south-pier'
  | 'neon-strip'
  | 'palm-plaza'
  | 'downtown-biscayne'
  | 'key-sol'
  | 'marina-cove'
  | 'wynwood-arts'
  | 'coral-heights'
  | 'north-beach'
  | 'sunset-hills'
  | 'coconut-grove'
  | 'north-highlands'
  | 'starlight-key'
  | 'port-sol'
  | 'everglade-edge'
  | 'bayview-heights'
  | 'emerald-cay'
  | 'pelican-cay'
  | 'sol-airfield'
  | 'midtown-medical'
  | 'palmetto-estates'
  | 'sunset-village'
  | 'arena-plaza';

export interface DistrictInfo {
  id: DistrictId;
  name: string;
  tagline: string;
}

export type BuildingStyle =
  | 'art-deco'
  | 'skyscraper'
  | 'neon-club'
  | 'villa'
  | 'pavilion'
  | 'warehouse-mural'
  | 'mediterranean'
  | 'resort-tower'
  | 'stadium';

export interface BuildingSpec {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  baseY: number;
  style: BuildingStyle;
  wallColor: number;
  accentColor: number;
  neonColor?: number;
  hasRoofSign?: boolean;
  collider: AABB;
}

export interface RoadSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
  isBridge?: boolean;
  /** The far end stops against the side of a wider road instead of running into it. */
  flush?: boolean;
}

export interface PalmSpec {
  x: number;
  y: number;
  z: number;
  height: number;
  leanX: number;
  leanZ: number;
  seed: number;
}

export interface StreetLightSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: number;
}

export interface YachtSpec {
  x: number;
  z: number;
  yaw: number;
  length: number;
  accentColor: number;
}

export interface BeachPropSpec {
  kind: 'lifeguard' | 'umbrella';
  x: number;
  y: number;
  z: number;
  color: number;
  yaw: number;
}

export interface OutdoorBenchSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface OutdoorPlanterSpec {
  x: number;
  y: number;
  z: number;
}

export interface OutdoorCafeSetSpec {
  x: number;
  y: number;
  z: number;
  color: number;
}

export interface OutdoorHydrantSpec {
  x: number;
  y: number;
  z: number;
}

export interface OutdoorLoungerSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: number;
}

export interface OutdoorBollardSpec {
  x: number;
  y: number;
  z: number;
}

export interface OutdoorTrafficSignalSpec {
  x: number;
  y: number;
  z: number;
  phaseOffset: number;
}

export interface OutdoorBillboardSpec {
  headline: string;
  sub: string;
  a: string;
  b: string;
  badge: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface OutdoorMarqueeSpec {
  title: string;
  sub: string;
  bg: string;
  fg: string;
  acc: string;
  x: number;
  z: number;
}

export interface OutdoorStreetSignSpec {
  x: number;
  y: number;
  z: number;
  avenueName: string;
  streetName: string;
  style: 'green' | 'coastal';
}

export interface OutdoorTerracePatioSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: number;
}

export interface OutdoorBikeRackSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface OutdoorBusShelterSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface OutdoorParkingMeterSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface OutdoorTrashBinSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface StreetParkingBaySpec {
  x: number;
  z: number;
  yaw: number;
  length: number;
  width: number;
}

export interface BikeLaneSegmentSpec {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
}

export interface ParkedLotCarSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  modelKind: 'gt' | 'spyder' | 'suv' | 'jdm' | 'coupe' | 'ev';
  paintHex: number;
}

export interface TrafficNode {
  id: number;
  x: number;
  z: number;
  neighbors: number[];
}

export interface CityBlueprint {
  avenueXs: number[];
  streetZs: number[];
  roadWidth: number;
  sidewalkWidth: number;
  roads: RoadSegment[];
  buildings: BuildingSpec[];
  colliders: AABB[];
  /** Tight rotated 2D OBB colliders for EVERY outdoor street, park, beach, pier & storefront prop! */
  propObbs: OBB2D[];
  palms: PalmSpec[];
  /** Lawns, shade trees and planting beds around the buildings. */
  landscape: LandscapePlan;
  streetLights: StreetLightSpec[];
  yachts: YachtSpec[];
  beachProps: BeachPropSpec[];
  benches: OutdoorBenchSpec[];
  planters: OutdoorPlanterSpec[];
  sidewalkCafes: OutdoorCafeSetSpec[];
  hydrants: OutdoorHydrantSpec[];
  loungers: OutdoorLoungerSpec[];
  bollards: OutdoorBollardSpec[];
  trafficSignals: OutdoorTrafficSignalSpec[];
  streetSigns: OutdoorStreetSignSpec[];
  billboards: OutdoorBillboardSpec[];
  marquees: OutdoorMarqueeSpec[];
  terracePatios: OutdoorTerracePatioSpec[];
  bikeRacks: OutdoorBikeRackSpec[];
  busShelters: OutdoorBusShelterSpec[];
  parkingMeters: OutdoorParkingMeterSpec[];
  trashBins: OutdoorTrashBinSpec[];
  parkingBays: StreetParkingBaySpec[];
  bikeLanes: BikeLaneSegmentSpec[];
  parkedLotCars: ParkedLotCarSpec[];
  trafficNodes: TrafficNode[];
  districts: Record<DistrictId, DistrictInfo>;
}
