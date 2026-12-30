import * as THREE from 'three';
import type { SkyKind, SkyPhotoSet } from './sky';
import { WALL_FINISHES, type WallTextureMap } from './wallMaterials';
import { mergeSiblingMeshesByMaterial } from './meshMerge';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { captureAvatarRestPose } from '../entities/humanRig';

export type CarModelKind =
  | 'ferrari' | 'spyder' | 'gt' | 'ev' | 'suv' | 'taxi' | 'coupe' | 'jdm' | 'yardtruck'
  | 'bike_cruiser' | 'bike_road' | 'bike_beach';
export type BoatModelKind =
  | 'speedboat'
  | 'cruiser'
  | 'sailboat'
  | 'motorboat'
  | 'watertaxi'
  | 'cruiseship'
  | 'containership';

export type InteriorPropKind =
  | 'sofa_luxury'
  | 'sofa_club'
  | 'lounge_chair'
  | 'armchair'
  | 'bar_stool'
  | 'dining_chair'
  | 'gallery_bench'
  | 'coffee_table'
  | 'bistro_table'
  | 'dining_table'
  | 'console_table'
  | 'cabinet'
  | 'bed_suite'
  | 'display_shelves'
  | 'metal_shelves'
  | 'chandelier'
  | 'pendant_lamp'
  | 'stage_lights'
  | 'potted_plant_1'
  | 'potted_plant_2'
  | 'coffee_cart'
  | 'chalkboard'
  | 'wine_bottles'
  | 'cake_display'
  | 'boombox'
  | 'marble_bust'
  | 'bronze_shark'
  | 'grandfather_clock'
  | 'spray_paint'
  | 'ornate_mirror'
  | 'grand_piano'
  | 'art_deco_fountain'
  | 'dj_booth_rig'
  | 'espresso_machine'
  | 'pastry_display_case'
  | 'neon_sculpture_arch'
  | 'artist_easel'
  | 'neon_palm_sign'
  | 'hotel_reception_desk'
  | 'cocktail_bar_set'
  | 'fountain_plaza_grand'
  | 'fountain_spanish_courtyard'
  | 'fountain_modern_zen'
  | 'building_hotel_solaire'
  | 'building_club_neon'
  | 'building_cafe_habana'
  | 'building_wynwood_gallery'
  | 'hotel_elevator_doors'
  | 'hotel_soaking_tub'
  | 'hotel_vanity_sink'
  | 'hotel_housekeeping_cart'
  | 'hotel_luggage_cart'
  | 'hotel_room_service_cart'
  | 'hotel_toilet_bidet'
  | 'hotel_tv_minibar'
  | 'hotel_ice_machine'
  | 'prop_lifeguard_tower'
  | 'prop_beach_umbrella'
  | 'prop_beach_lounger'
  | 'prop_basketball_hoop'
  | 'prop_lighthouse_pavilion'
  | 'prop_park_bench'
  | 'prop_fire_hydrant'
  | 'prop_bougainvillea_planter'
  | 'prop_sidewalk_cafe'
  | 'prop_street_lamp'
  | 'prop_traffic_signal'
  | 'prop_bollard'
  | 'garage_car_lift'
  | 'garage_toolbox'
  | 'garage_tire_rack'
  | 'arcade_cabinet'
  | 'pool_table'
  | 'bank_vault_door'
  | 'atm_terminal'
  | 'display_pedestal_glass'
  | 'tactical_workbench'
  | 'boat_helm_console'
  | 'record_turntable_rack'
  | 'diner_booth'
  | 'stunt_ramp_steel'
  | 'cash_stash_briefcase'
  | 'casino_roulette_table'
  | 'casino_slot_machine'
  | 'gym_weight_bench'
  | 'gym_treadmill'
  | 'hospital_exam_bed'
  | 'medical_monitor_cart'
  | 'police_dispatch_desk'
  | 'holding_cell_bars'
  | 'cinema_projector_rig'
  | 'recording_mixing_desk'
  | 'surfboard_rack'
  | 'helicopter_pad_beacon'
  | 'observatory_telescope'
  | 'watch_vault_showcase'
  | 'cargo_container_stack'
  | 'warehouse_forklift'
  | 'smuggler_radio_rig'
  | 'botanical_glass_planter'
  | 'apothecary_bench'
  | 'tea_ceremony_table'
  | 'boxing_ring_octagon'
  | 'hypercar_turntable'
  | 'nautical_radar_station'
  | 'lighthouse_fresnel_beacon'
  | 'prop_terrace_patio'
  | 'prop_bike_rack'
  | 'prop_bus_shelter'
  | 'prop_parking_meter'
  | 'prop_trash_bin'
  | 'aviation_atc_tower'
  | 'aviation_hangar'
  | 'aviation_bizjet'
  | 'aviation_turboprop'
  | 'aviation_fuel_truck'
  | 'aviation_boarding_stairs'
  | 'aviation_fuel_farm'
  | 'aviation_airliner'
  | 'aviation_jetbridge'
  | 'aviation_pushback_tug'
  | 'aviation_belt_loader'
  | 'aviation_baggage_cart'
  | 'airport_checkin_desk'
  | 'airport_tsa_scanner'
  | 'airport_metal_detector'
  | 'airport_body_scanner'
  | 'airport_tsa_tdc_podium'
  | 'airport_tsa_tray'
  | 'airport_tsa_bench'
  | 'airport_baby_stroller'
  | 'airport_luggage_pile'
  | 'airport_passport_booth'
  | 'airport_queue_barrier'
  | 'airport_baggage_carousel'
  | 'airport_gate_seating'
  | 'airport_gate_podium'
  | 'airport_fids_board'
  | 'airport_stanchion'
  | 'airport_food_kiosk'
  | 'airport_coffee_bar'
  | 'airport_newsstand_rack'
  | 'airport_foodcourt_table'
  | 'airport_vending_machine'
  | 'airport_atm_kiosk'
  | 'airport_charging_station'
  | 'airport_trash_recycling'
  | 'airport_rolling_suitcase'
  | 'luggage_hardshell_ribbed'
  | 'luggage_hardshell_checked'
  | 'luggage_softside_carryon'
  | 'luggage_softside_checked'
  | 'luggage_duffel_wheeled'
  | 'luggage_weekender_duffel'
  | 'luggage_trunk_vintage'
  | 'luggage_pilot_case'
  | 'luggage_backpack_roller'
  | 'luggage_garment_roller'
  | 'luggage_stacked_set'
  | 'luggage_compact_dome';

export type NpcUniformKind =
  | 'concierge'
  | 'bellhop'
  | 'maid'
  | 'bartender'
  | 'waiter'
  | 'security'
  | 'police'
  | 'ramp'
  | 'kid';

/** 25 distinct rigged Blender child models (5 toddlers, 12 young kids, 8 preteens). */
export const KID_MODEL_FILES: readonly string[] = Array.from(
  { length: 25 },
  (_, i) => `kid_${String(i + 1).padStart(2, '0')}.glb`,
);

/** Authentic child world-height scales matching each model's age tier (toddlers -> kids -> preteens). */
export const KID_BASE_SCALES: readonly number[] = [
  // 5 Toddlers (3-4 yr)
  0.54, 0.53, 0.56, 0.54, 0.55,
  // 12 Young Kids (5-8 yr)
  0.64, 0.62, 0.63, 0.66, 0.61, 0.65, 0.62, 0.66, 0.63, 0.65, 0.64, 0.67,
  // 8 Preteens (9-12 yr)
  0.74, 0.72, 0.76, 0.73, 0.77, 0.74, 0.76, 0.75,
];

/** 40 additional distinct rigged Blender adult civilian models (20 women + 20 men). */
export const EXTRA_ADULT_MODEL_FILES: readonly string[] = Array.from(
  { length: 40 },
  (_, i) => `adult_${String(i + 1).padStart(2, '0')}.glb`,
);

/** 8 distinct rigged SCPD officer variants (men & women officers, caps/shades/hi-vis). */
export const POLICE_MODEL_FILES: readonly string[] = Array.from(
  { length: 8 },
  (_, i) => `police_off_${String(i + 1).padStart(2, '0')}.glb`,
);

export type PoliceVehicleModelKind = 'suv' | 'interceptor';

export type BuildingKitKind =
  | 'kit_artdeco_ziggurat'
  | 'kit_artdeco_streamline'
  | 'kit_artdeco_tripartite'
  | 'kit_skyscraper_stepped'
  | 'kit_skyscraper_slanted'
  | 'kit_skyscraper_cantilever'
  | 'kit_resort_wave'
  | 'kit_resort_terrace'
  | 'kit_med_courtyard'
  | 'kit_med_belvedere'
  | 'kit_suburb_bungalow'
  | 'kit_suburb_ranch'
  | 'kit_villa_modern'
  | 'kit_villa_terrace'
  | 'kit_club_lounge'
  | 'kit_wynwood_gallery'
  | 'kit_wynwood_loft'
  | 'kit_slum_tenement'
  | 'kit_slum_bodega'
  | 'kit_slum_projects';

export const BUILDING_KIT_KINDS: BuildingKitKind[] = [
  'kit_artdeco_ziggurat',
  'kit_artdeco_streamline',
  'kit_artdeco_tripartite',
  'kit_skyscraper_stepped',
  'kit_skyscraper_slanted',
  'kit_skyscraper_cantilever',
  'kit_resort_wave',
  'kit_resort_terrace',
  'kit_med_courtyard',
  'kit_med_belvedere',
  'kit_suburb_bungalow',
  'kit_suburb_ranch',
  'kit_villa_modern',
  'kit_villa_terrace',
  'kit_club_lounge',
  'kit_wynwood_gallery',
  'kit_wynwood_loft',
  'kit_slum_tenement',
  'kit_slum_bodega',
  'kit_slum_projects',
];

export const INTERIOR_PROP_KINDS: InteriorPropKind[] = [
  'sofa_luxury',
  'sofa_club',
  'lounge_chair',
  'armchair',
  'bar_stool',
  'dining_chair',
  'gallery_bench',
  'coffee_table',
  'bistro_table',
  'dining_table',
  'console_table',
  'cabinet',
  'bed_suite',
  'display_shelves',
  'metal_shelves',
  'chandelier',
  'pendant_lamp',
  'stage_lights',
  'potted_plant_1',
  'potted_plant_2',
  'coffee_cart',
  'chalkboard',
  'wine_bottles',
  'cake_display',
  'boombox',
  'marble_bust',
  'bronze_shark',
  'grandfather_clock',
  'spray_paint',
  'ornate_mirror',
  'grand_piano',
  'art_deco_fountain',
  'dj_booth_rig',
  'espresso_machine',
  'pastry_display_case',
  'neon_sculpture_arch',
  'artist_easel',
  'neon_palm_sign',
  'hotel_reception_desk',
  'cocktail_bar_set',
  'fountain_plaza_grand',
  'fountain_spanish_courtyard',
  'fountain_modern_zen',
  'building_hotel_solaire',
  'building_club_neon',
  'building_cafe_habana',
  'building_wynwood_gallery',
  'hotel_elevator_doors',
  'hotel_soaking_tub',
  'hotel_vanity_sink',
  'hotel_housekeeping_cart',
  'hotel_luggage_cart',
  'hotel_room_service_cart',
  'hotel_toilet_bidet',
  'hotel_tv_minibar',
  'hotel_ice_machine',
  'prop_lifeguard_tower',
  'prop_beach_umbrella',
  'prop_beach_lounger',
  'prop_basketball_hoop',
  'prop_lighthouse_pavilion',
  'prop_park_bench',
  'prop_fire_hydrant',
  'prop_bougainvillea_planter',
  'prop_sidewalk_cafe',
  'prop_street_lamp',
  'prop_traffic_signal',
  'prop_bollard',
  'garage_car_lift',
  'garage_toolbox',
  'garage_tire_rack',
  'arcade_cabinet',
  'pool_table',
  'bank_vault_door',
  'atm_terminal',
  'display_pedestal_glass',
  'tactical_workbench',
  'boat_helm_console',
  'record_turntable_rack',
  'diner_booth',
  'stunt_ramp_steel',
  'cash_stash_briefcase',
  'casino_roulette_table',
  'casino_slot_machine',
  'gym_weight_bench',
  'gym_treadmill',
  'hospital_exam_bed',
  'medical_monitor_cart',
  'police_dispatch_desk',
  'holding_cell_bars',
  'cinema_projector_rig',
  'recording_mixing_desk',
  'surfboard_rack',
  'helicopter_pad_beacon',
  'observatory_telescope',
  'watch_vault_showcase',
  'cargo_container_stack',
  'warehouse_forklift',
  'smuggler_radio_rig',
  'botanical_glass_planter',
  'apothecary_bench',
  'tea_ceremony_table',
  'boxing_ring_octagon',
  'hypercar_turntable',
  'nautical_radar_station',
  'lighthouse_fresnel_beacon',
  'prop_terrace_patio',
  'prop_bike_rack',
  'prop_bus_shelter',
  'prop_parking_meter',
  'prop_trash_bin',
  'aviation_atc_tower',
  'aviation_hangar',
  'aviation_bizjet',
  'aviation_turboprop',
  'aviation_fuel_truck',
  'aviation_boarding_stairs',
  'aviation_fuel_farm',
  'aviation_airliner',
  'aviation_jetbridge',
  'aviation_pushback_tug',
  'aviation_belt_loader',
  'aviation_baggage_cart',
  'airport_checkin_desk',
  'airport_tsa_scanner',
  'airport_metal_detector',
  'airport_body_scanner',
  'airport_tsa_tdc_podium',
  'airport_tsa_tray',
  'airport_tsa_bench',
  'airport_baby_stroller',
  'airport_luggage_pile',
  'airport_passport_booth',
  'airport_queue_barrier',
  'airport_baggage_carousel',
  'airport_gate_seating',
  'airport_gate_podium',
  'airport_fids_board',
  'airport_stanchion',
  'airport_food_kiosk',
  'airport_coffee_bar',
  'airport_newsstand_rack',
  'airport_foodcourt_table',
  'airport_vending_machine',
  'airport_atm_kiosk',
  'airport_charging_station',
  'airport_trash_recycling',
  'airport_rolling_suitcase',
  'luggage_hardshell_ribbed',
  'luggage_hardshell_checked',
  'luggage_softside_carryon',
  'luggage_softside_checked',
  'luggage_duffel_wheeled',
  'luggage_weekender_duffel',
  'luggage_trunk_vintage',
  'luggage_pilot_case',
  'luggage_backpack_roller',
  'luggage_garment_roller',
  'luggage_stacked_set',
  'luggage_compact_dome',
];

export interface LoadedPbrTextures {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

export interface ClonedPerson {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  preferredWalkClip?: string;
}

export interface LoadedGameAssets {
  ferrariGltf: GLTF | null;
  carGltfs: Partial<Record<CarModelKind, GLTF>>;
  boatGltfs: Partial<Record<BoatModelKind, GLTF>>;
  protagonistGltf: GLTF | null;
  pedestrianGltfs: GLTF[];
  kidGltfs: GLTF[];
  policeGltfs: GLTF[];
  staffGltfs: Partial<Record<NpcUniformKind, GLTF>>;
  mocapClips: THREE.AnimationClip[];
  skyPhotos: SkyPhotoSet;
  textures: {
    asphalt?: LoadedPbrTextures;
    sand?: LoadedPbrTextures;
    wood?: LoadedPbrTextures;
    concrete?: LoadedPbrTextures;
    grass?: LoadedPbrTextures;
    sidewalk?: LoadedPbrTextures;
    paverStone?: LoadedPbrTextures;
    paverBrick?: LoadedPbrTextures;
    roofTile?: LoadedPbrTextures;
    bark?: LoadedPbrTextures;
    foliageAtlas?: THREE.Texture;
    foliageFrond?: THREE.Texture;
    /** Sheet of paintings hung in the venues */
    wallArt?: THREE.Texture;
  };
  cloneProtagonist: () => ClonedPerson | null;
  clonePedestrian: (variantIndex?: number, uniform?: NpcUniformKind) => ClonedPerson | null;
  cloneFerrari: () => THREE.Group | null;
  cloneCarModel: (kind: CarModelKind) => THREE.Group | null;
  clonePoliceCar: (kind: PoliceVehicleModelKind) => THREE.Group | null;
  clonePoliceHelicopter: () => THREE.Group | null;
  cloneTowTruck: () => THREE.Group | null;
  cloneBoatModel: (kind: BoatModelKind) => THREE.Group | null;
  /** Releases one-shot GLTF template wrappers after boot while keeping carGltfs intact for vehicle hijacking. */
  releasePostBootTemplates: () => void;
}

// Curated Miami coastal & streetwear palettes to give 50+ distinct pedestrian looks
// across our 6 civilian base avatars without duplicating GPU textures or geometry!
interface PedOutfitStyle {
  topTint: number;
  bottomTint: number;
  shoeTint: number;
  accessory: 'none' | 'shades' | 'cap' | 'visor';
  capColor: number;
}

const PED_STYLES: PedOutfitStyle[] = [
  { topTint: 0xf4f0e8, bottomTint: 0x3b4858, shoeTint: 0xeeece6, accessory: 'none', capColor: 0x22262e },
  { topTint: 0xc26e5a, bottomTint: 0xd8d0c2, shoeTint: 0xebe8e0, accessory: 'shades', capColor: 0x263242 },
  { topTint: 0x4b6e68, bottomTint: 0x7b7f86, shoeTint: 0xe6e4de, accessory: 'cap', capColor: 0x1c2836 },
  { topTint: 0xd8c39e, bottomTint: 0x4a596c, shoeTint: 0xdcd6ca, accessory: 'shades', capColor: 0x22262e },
  { topTint: 0x6c88a4, bottomTint: 0xc2b7a6, shoeTint: 0xf0eee8, accessory: 'visor', capColor: 0xd8d4ca },
  { topTint: 0xb87e5c, bottomTint: 0x4e5560, shoeTint: 0xd2d4d8, accessory: 'none', capColor: 0x242c36 },
  { topTint: 0x3a424d, bottomTint: 0xc8c0b2, shoeTint: 0xebeae4, accessory: 'shades', capColor: 0x2c3038 },
  { topTint: 0x627358, bottomTint: 0x5d646e, shoeTint: 0xedece8, accessory: 'cap', capColor: 0x2b3e38 },
  { topTint: 0xeae6dc, bottomTint: 0x4c5a6c, shoeTint: 0x8a6d4e, accessory: 'shades', capColor: 0xe6e2d8 },
  { topTint: 0x8f4944, bottomTint: 0x484f5a, shoeTint: 0xe0e2e6, accessory: 'none', capColor: 0x342426 },
  { topTint: 0x4e6c80, bottomTint: 0xc4baa8, shoeTint: 0xeeece6, accessory: 'cap', capColor: 0x1d222a },
  { topTint: 0x7a808a, bottomTint: 0x363b42, shoeTint: 0xe6e8ec, accessory: 'visor', capColor: 0x2c3b4c },
];

// Shared lightweight accessory meshes for crowd variety (reused geometry & materials)
let sharedPedAcc: {
  shadesLensGeo: THREE.BufferGeometry;
  shadesBridgeGeo: THREE.BufferGeometry;
  capCrownGeo: THREE.SphereGeometry;
  capBrimGeo: THREE.BufferGeometry;
  lensMat: THREE.MeshPhysicalMaterial;
  frameMat: THREE.MeshStandardMaterial;
} | null = null;

function buildSculptedWayfarerLenses(): THREE.BufferGeometry {
  // Dual rounded Wayfarer lenses curved gently across the bridge (no flat brick across the face!)
  const makeLens = (side: -1 | 1): THREE.BufferGeometry => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.022, 0.014);
    shape.quadraticCurveTo(0, 0.018, 0.022, 0.013);
    shape.quadraticCurveTo(0.026, -0.002, 0.016, -0.014);
    shape.quadraticCurveTo(0, -0.019, -0.017, -0.013);
    shape.quadraticCurveTo(-0.026, -0.001, -0.022, 0.014);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.006,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.0015,
      bevelSegments: 2,
      curveSegments: 8,
    });
    geo.translate(side * 0.031, 0, -0.003);
    // Gentle wrap-around curvature matching cheekbones
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setZ(i, z - x * x * 1.9);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const left = makeLens(-1);
  const right = makeLens(1);
  const merged = mergeBufferGeometriesSimple([left, right]);
  left.dispose();
  right.dispose();
  return merged;
}

function buildSculptedWayfarerFrame(): THREE.BufferGeometry {
  // Contoured brow bar + twin temple arms curving cleanly back over the ears
  const parts: THREE.BufferGeometry[] = [];
  const brow = new THREE.BoxGeometry(0.118, 0.0065, 0.009, 8, 1, 1);
  const bp = brow.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    bp.setZ(i, bp.getZ(i) - x * x * 1.9);
  }
  brow.computeVertexNormals();
  parts.push(brow);
  for (const side of [-1, 1]) {
    const arm = new THREE.BoxGeometry(0.005, 0.006, 0.088);
    arm.translate(side * 0.058, -0.002, -0.048);
    parts.push(arm);
  }
  const merged = mergeBufferGeometriesSimple(parts);
  for (const p of parts) p.dispose();
  return merged;
}

function buildCurvedCapBrim(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.114, 0.118, 0.009, 20, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Classic arched baseball-cap bill curvature
    const archDrop = -x * x * 1.25 - Math.max(0, z) * 0.08;
    pos.setY(i, y + archDrop);
  }
  geo.computeVertexNormals();
  return geo;
}

function mergeBufferGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g.clone()));
  let totalVerts = 0;
  for (const g of nonIndexed) totalVerts += g.attributes.position.count;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    positions.set(g.attributes.position.array as Float32Array, offset * 3);
    normals.set(g.attributes.normal.array as Float32Array, offset * 3);
    offset += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return out;
}

function getSharedPedAccessories() {
  if (!sharedPedAcc) {
    sharedPedAcc = {
      shadesLensGeo: buildSculptedWayfarerLenses(),
      shadesBridgeGeo: buildSculptedWayfarerFrame(),
      capCrownGeo: new THREE.SphereGeometry(0.112, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      capBrimGeo: buildCurvedCapBrim(),
      lensMat: new THREE.MeshPhysicalMaterial({
        color: 0x09111c,
        metalness: 0.35,
        roughness: 0.06,
        clearcoat: 1.0,
      }),
      frameMat: new THREE.MeshStandardMaterial({
        color: 0x1c2028,
        metalness: 0.55,
        roughness: 0.32,
      }),
    };
  }
  return sharedPedAcc;
}

function closeTextureImage(tex: THREE.Texture | null | undefined): void {
  if (!tex) return;
  const img = tex.image as { close?: () => void; width?: number; height?: number } | undefined;
  if (img && typeof img.close === 'function') {
    try {
      img.close();
    } catch {
      // already closed
    }
  } else if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
    img.width = 0;
    img.height = 0;
  }
}

/**
 * Downscales a THREE.Texture in place on memory-constrained mobile hosts (e.g. iPhone Safari),
 * converting the resized result into an ImageBitmap and immediately releasing the temporary
 * <canvas> backing store + original full-res ImageBitmap so iOS WebKit's strict Canvas pool
 * and GPU VRAM stay far below JetSam limits.
 */
async function downscaleTextureInPlace(tex: THREE.Texture, maxSize: number): Promise<void> {
  if (maxSize <= 0 || typeof document === 'undefined') return;
  const img = tex.image as
    | (CanvasImageSource & { width?: number; height?: number; close?: () => void })
    | undefined;
  if (!img || typeof img.width !== 'number' || typeof img.height !== 'number') return;
  if (img.width <= maxSize && img.height <= maxSize) return;

  const scale = maxSize / Math.max(img.width, img.height);
  const cw = Math.max(32, Math.round(img.width * scale));
  const ch = Math.max(32, Math.round(img.height * scale));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');
  if (!ctx) {
    c.width = 0;
    c.height = 0;
    return;
  }

  const needsFlip = tex.flipY;
  if (needsFlip) {
    // Pre-flip into the canvas so ImageBitmap uploads with flipY = false cleanly on all WebGL/Safari builds
    ctx.translate(0, ch);
    ctx.scale(1, -1);
  }
  ctx.drawImage(img, 0, 0, cw, ch);

  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(c);
      c.width = 0;
      c.height = 0;
      if (typeof img.close === 'function') {
        try {
          img.close();
        } catch {
          // ignore
        }
      }
      tex.image = bmp;
      tex.flipY = false;
      tex.needsUpdate = true;
      return;
    } catch {
      // Fall through to canvas fallback below
    }
  }

  if (needsFlip) {
    // Canvas fallback will use WebGL UNPACK_FLIP_Y_WEBGL = true, so redraw unflipped
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);
  }
  tex.image = c;
  tex.needsUpdate = true;
}

/**
 * Downscales all embedded GLB textures on memory-constrained phones (e.g. iPhone Safari).
 * Optionally strips secondary detail maps (normal/roughness/metalness/ao) on small props
 * where albedo alone looks clean on a phone screen while reclaiming hundreds of MB of VRAM.
 */
async function downscaleGltfTextures(
  root: THREE.Object3D,
  maxSize: number,
  stripSecondaryMaps = false,
): Promise<void> {
  if (maxSize <= 0 || typeof document === 'undefined') return;
  const toDownscale = new Set<THREE.Texture>();
  const toDispose = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const raw of mats) {
      if (!(raw instanceof THREE.MeshStandardMaterial)) continue;
      if (raw.map) toDownscale.add(raw.map);
      if (raw.emissiveMap) toDownscale.add(raw.emissiveMap);
      if (raw.aoMap) {
        // AO maps double texture memory with minimal visual gain on phones
        toDispose.add(raw.aoMap);
        raw.aoMap = null;
      }
      if (stripSecondaryMaps) {
        if (raw.normalMap) {
          toDispose.add(raw.normalMap);
          raw.normalMap = null;
        }
        if (raw.roughnessMap) {
          toDispose.add(raw.roughnessMap);
          raw.roughnessMap = null;
        }
        if (raw.metalnessMap) {
          toDispose.add(raw.metalnessMap);
          raw.metalnessMap = null;
        }
        if (raw.bumpMap) {
          toDispose.add(raw.bumpMap);
          raw.bumpMap = null;
        }
      } else {
        if (raw.normalMap) toDownscale.add(raw.normalMap);
        if (raw.roughnessMap) toDownscale.add(raw.roughnessMap);
        if (raw.metalnessMap) toDownscale.add(raw.metalnessMap);
        if (raw.bumpMap) toDownscale.add(raw.bumpMap);
      }
    }
  });

  // Never dispose a texture that is still referenced as an albedo/emissive map on another material
  for (const t of toDispose) {
    if (toDownscale.has(t)) continue;
    closeTextureImage(t);
    t.dispose();
  }
  for (const t of toDownscale) {
    await downscaleTextureInPlace(t, maxSize);
  }
}

function loadTexture(
  loader: THREE.TextureLoader,
  url: string,
  srgb: boolean,
  repeatX = 1,
  repeatY = 1,
  maxSize = 0,
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = maxSize > 0 ? 2 : 8;
        if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
        if (maxSize > 0) {
          void downscaleTextureInPlace(tex, maxSize).then(() => resolve(tex));
        } else {
          resolve(tex);
        }
      },
      undefined,
      reject,
    );
  });
}

async function loadPbrSet(
  loader: THREE.TextureLoader,
  prefix: string,
  repeatX = 1,
  repeatY = 1,
  maxSize = 0,
): Promise<LoadedPbrTextures | undefined> {
  try {
    const [map, normalMap, roughnessMap] = await Promise.all([
      loadTexture(loader, `/assets/textures/${prefix}_diff.jpg`, true, repeatX, repeatY, maxSize),
      loadTexture(loader, `/assets/textures/${prefix}_nor.jpg`, false, repeatX, repeatY, maxSize),
      loadTexture(loader, `/assets/textures/${prefix}_rough.jpg`, false, repeatX, repeatY, maxSize),
    ]);
    return { map, normalMap, roughnessMap };
  } catch (err) {
    console.warn(`[SolCoast] Could not load PBR texture set "${prefix}", keeping procedural fallback.`, err);
    return undefined;
  }
}

/**
 * Polishes PBR reflection response on our Blender-sculpted modern protagonist GLB
 * (`player_protagonist.glb`: tailored midnight-navy coastal bomber, alabaster tee,
 * curved polarized sunglasses, brushed-titanium chronograph & white/teal sneakers).
 */
function polishProtagonistMaterials(avatarRoot: THREE.Object3D): void {
  avatarRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      if (/ShadesLens|WatchDial/i.test(m.name)) {
        m.envMapIntensity = 2.0;
      } else if (/BrushedTitanium/i.test(m.name)) {
        m.envMapIntensity = 1.65;
      }
    }
  });
}

// Cached tinted materials for civilian crowds (turns ~500 cloned materials into ~50!)
const civilianTintCache = new Map<string, THREE.MeshStandardMaterial>();
const capMatCache = new Map<number, THREE.MeshStandardMaterial>();

function getTintedStandardMat(src: THREE.MeshStandardMaterial, tintHex: number): THREE.MeshStandardMaterial {
  const key = `${src.uuid}:${tintHex}`;
  let mat = civilianTintCache.get(key);
  if (!mat) {
    mat = src.clone();
    mat.color.setHex(tintHex);
    civilianTintCache.set(key, mat);
  }
  return mat;
}

function getCapMat(colorHex: number): THREE.MeshStandardMaterial {
  let mat = capMatCache.get(colorHex);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.72 });
    capMatCache.set(colorHex, mat);
  }
  return mat;
}

/**
 * Deterministically styles a civilian pedestrian so 50+ locals across Sol Coast
 * look distinct in outfit color, height/build, and beach/streetwear accessories.
 */
function styleCivilianPedestrian(avatarRoot: THREE.Object3D, variantIndex: number): void {
  const styleIdx = Math.floor(variantIndex / 6) % PED_STYLES.length;
  const style = PED_STYLES[styleIdx];
  const hairTints = [0xffffff, 0x3b2a1e, 0xd4b27a, 0x222026, 0x8a482c, 0xc8c8ce];
  const hairTint = hairTints[(styleIdx + variantIndex) % hairTints.length];

  // Subtle realistic human height & build variation (1.66m .. 1.90m)
  const hSeed = ((variantIndex * 37) % 15) / 14; // 0..1
  const wSeed = ((variantIndex * 23) % 11) / 10; // 0..1
  const scaleY = 0.94 + hSeed * 0.12;
  const scaleXZ = 0.95 + wSeed * 0.10;
  avatarRoot.scale.set(scaleXZ, scaleY, scaleXZ);

  // Apply tasteful outfit & hair tinting when not using the base unmodified look (tier 0)
  if (styleIdx > 0) {
    avatarRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
      if (/outfit_top|wolf3d_outfit_top/i.test(obj.name)) {
        obj.material = getTintedStandardMat(obj.material, style.topTint);
      } else if (/outfit_bottom|wolf3d_outfit_bottom/i.test(obj.name)) {
        obj.material = getTintedStandardMat(obj.material, style.bottomTint);
      } else if (/footwear/i.test(obj.name)) {
        obj.material = getTintedStandardMat(obj.material, style.shoeTint);
      } else if (/hair/i.test(obj.name) && hairTint !== 0xffffff) {
        obj.material = getTintedStandardMat(obj.material, hairTint);
      }
    });
  }

  // Optional bone-parented Head accessories (sunglasses, cap, beach visor)
  const headBone = avatarRoot.getObjectByName('Head');
  if (headBone && style.accessory !== 'none') {
    const acc = getSharedPedAccessories();
    if (style.accessory === 'shades') {
      const shades = new THREE.Group();
      shades.position.set(0, 0.088, 0.102);
      const lens = new THREE.Mesh(acc.shadesLensGeo, acc.lensMat);
      const bridge = new THREE.Mesh(acc.shadesBridgeGeo, acc.frameMat);
      bridge.position.y = 0.014;
      shades.add(lens, bridge);
      headBone.add(shades);
    } else if (style.accessory === 'cap' || style.accessory === 'visor') {
      const capMat = getCapMat(style.capColor);
      const hat = new THREE.Group();
      hat.position.set(0, 0.125, -0.005);
      if (style.accessory === 'cap') {
        const crown = new THREE.Mesh(acc.capCrownGeo, capMat);
        hat.add(crown);
      }
      const brim = new THREE.Mesh(acc.capBrimGeo, capMat);
      brim.position.set(0, 0.015, 0.068);
      brim.rotation.x = 0.12;
      hat.add(brim);
      headBone.add(hat);
    }
  }
}

/**
 * Applies authentic 5-star hotel staff uniforms & tailored suits:
 * - Strips casual streetwear diffuse/roughness textures (`map = null`) and casual glasses so NO
 *   t-shirts, hoodies, or beachwear bleed through
 * - Tailors crisp wool/cotton fabric colors onto top, trousers & polished leather dress shoes
 * - Mounts sculpted 3D suit lapels, crisp white shirt V-fronts, collars, neckties/bowties,
 *   pocket squares, gold name badges, bellhop pillbox caps, and maid aprons directly to rig bones!
 */
function styleUniformedStaff(
  avatarRoot: THREE.Object3D,
  uniform: NpcUniformKind,
  variantIndex = 0,
): void {
  const palette: Record<NpcUniformKind, { top: number; bottom: number; shoe: number }> = {
    concierge: { top: 0x162238, bottom: 0x131c2e, shoe: 0x111216 },
    bellhop: { top: 0x8e182a, bottom: 0x171922, shoe: 0x111216 },
    maid: { top: 0x1f2d42, bottom: 0x1a2638, shoe: 0x14161c },
    bartender: { top: 0x161922, bottom: 0x12141b, shoe: 0x111216 },
    waiter: { top: 0xf2f3f5, bottom: 0x14161e, shoe: 0x111216 },
    security: { top: 0x13161e, bottom: 0x10131a, shoe: 0x0f1014 },
    police: { top: 0x101f3d, bottom: 0x0c162c, shoe: 0x0f1014 },
    ramp: { top: 0x101c34, bottom: 0x1a1e26, shoe: 0x0d0e11 },
    kid: { top: 0x1a70c8, bottom: 0xb89e76, shoe: 0xd1282e },
  };
  const pal = palette[uniform];
  const hairTints = [0x231b16, 0x5c3a24, 0x9c7244, 0x1c1c22, 0x6b3522, 0x3b281c];
  const hairTint = hairTints[Math.abs(variantIndex) % hairTints.length];

  avatarRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    // Hide casual streetwear glasses on uniformed staff (only security wears dark executive shades)
    if (/glasses/i.test(obj.name)) {
      obj.visible = false;
      return;
    }
    if (!(obj.material instanceof THREE.MeshStandardMaterial)) return;
    if (/hair/i.test(obj.name)) {
      const m = obj.material.clone();
      m.color.setHex(hairTint);
      obj.material = m;
    } else if (/outfit_top|wolf3d_outfit_top/i.test(obj.name)) {
      const m = obj.material.clone();
      m.map = null;
      m.roughnessMap = null;
      m.metalnessMap = null;
      m.color.setHex(pal.top);
      m.roughness = 0.72;
      m.metalness = 0.04;
      m.needsUpdate = true;
      obj.material = m;
    } else if (/outfit_bottom|wolf3d_outfit_bottom/i.test(obj.name)) {
      const m = obj.material.clone();
      m.map = null;
      m.roughnessMap = null;
      m.metalnessMap = null;
      m.color.setHex(pal.bottom);
      m.roughness = 0.76;
      m.metalness = 0.03;
      m.needsUpdate = true;
      obj.material = m;
    } else if (/footwear/i.test(obj.name)) {
      const m = obj.material.clone();
      m.map = null;
      m.roughnessMap = null;
      m.color.setHex(pal.shoe);
      m.roughness = 0.24;
      m.metalness = 0.12;
      m.needsUpdate = true;
      obj.material = m;
    }
  });

  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffca4b, metalness: 0.94, roughness: 0.18 });
  const silverMat = new THREE.MeshStandardMaterial({ color: 0xd8dee6, metalness: 0.92, roughness: 0.18 });
  const whiteCloth = new THREE.MeshStandardMaterial({ color: 0xfafaf8, roughness: 0.82 });
  const crimsonCloth = new THREE.MeshStandardMaterial({ color: 0x8e182a, roughness: 0.7 });
  const navySuit = new THREE.MeshStandardMaterial({ color: 0x162238, roughness: 0.68 });
  const blackSuit = new THREE.MeshStandardMaterial({ color: 0x12141c, roughness: 0.62 });
  const burgundySilk = new THREE.MeshStandardMaterial({ color: 0x7d172b, roughness: 0.35 });

  const headBone = avatarRoot.getObjectByName('Head');
  const neckBone = avatarRoot.getObjectByName('Neck');
  const chestBone = avatarRoot.getObjectByName('Spine2');
  const waistBone = avatarRoot.getObjectByName('Spine') ?? avatarRoot.getObjectByName('Hips');

  // Helper: adds crisp white dress shirt V-placket + collar + sculpted suit lapels + pocket square!
  const addTailoredSuitFront = (
    lapelMat: THREE.Material,
    tieKind: 'necktie-burgundy' | 'necktie-black' | 'bowtie',
    withPocketSquare: boolean,
  ) => {
    if (neckBone) {
      // Crisp folded white dress shirt collar wrapping neck
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.076, 0.045, 14), whiteCloth);
      collar.position.set(0, 0.015, 0.005);
      neckBone.add(collar);
    }
    if (!chestBone) return;
    const suitFront = new THREE.Group();

    // Crisp white dress shirt V-front peeking inside the suit jacket
    const shirtFront = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.21, 0.025), whiteCloth);
    shirtFront.position.set(0, 0.115, 0.112);
    suitFront.add(shirtFront);

    // Sculpted tailored left & right suit jacket lapels framing the white shirt
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.23, 0.028), lapelMat);
      lapel.position.set(side * 0.062, 0.105, 0.118);
      lapel.rotation.z = side * -0.18;
      suitFront.add(lapel);
    }

    // Two subtle front jacket buttons
    for (const by of [-0.01, -0.065]) {
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), blackSuit);
      btn.position.set(0, by, 0.126);
      suitFront.add(btn);
    }

    // Folded crisp white silk breast pocket square
    if (withPocketSquare) {
      const sq = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.016, 0.012), whiteCloth);
      sq.position.set(0.088, 0.115, 0.122);
      sq.rotation.z = 0.08;
      suitFront.add(sq);
    }

    // Silk necktie or black tuxedo bowtie
    if (tieKind === 'bowtie') {
      const bow = new THREE.Group();
      bow.position.set(0, 0.205, 0.128);
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.022, 0.012), blackSuit);
      wingL.position.x = -0.024;
      wingL.rotation.z = 0.16;
      const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.022, 0.012), blackSuit);
      wingR.position.x = 0.024;
      wingR.rotation.z = -0.16;
      const knot = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.016), blackSuit);
      bow.add(wingL, wingR, knot);
      suitFront.add(bow);
    } else {
      const tieMat = tieKind === 'necktie-burgundy' ? burgundySilk : blackSuit;
      const knot = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.018), tieMat);
      knot.position.set(0, 0.202, 0.128);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.185, 0.014), tieMat);
      blade.position.set(0, 0.10, 0.127);
      suitFront.add(knot, blade);
    }

    chestBone.add(suitFront);
  };

  if (uniform === 'concierge') {
    // Crisp 5-star Navy Tailored Suit + White Collared Shirt + Burgundy Silk Tie + Gold Concierge Badge!
    addTailoredSuitFront(navySuit, 'necktie-burgundy', true);
    if (chestBone) {
      const tag = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.022, 0.01), goldMat);
      tag.position.set(-0.085, 0.118, 0.128);
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 6), goldMat);
      pin.position.set(0.068, 0.155, 0.13);
      chestBone.add(tag, pin);
    }
  } else if (uniform === 'bartender') {
    // Sleek Black Formal Vest/Suit + Crisp White Shirt + Black Bowtie + Silver Buttons + Black Bar Apron!
    addTailoredSuitFront(blackSuit, 'bowtie', true);
    if (chestBone) {
      for (const by of [0.04, 0.0, -0.04]) {
        const sb = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 6), silverMat);
        sb.position.set(0, by, 0.129);
        chestBone.add(sb);
      }
    }
    if (waistBone) {
      const bistroApron = new THREE.Mesh(
        new THREE.CylinderGeometry(0.145, 0.165, 0.42, 18, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
        blackSuit,
      );
      bistroApron.position.set(0, -0.14, 0.005);
      waistBone.add(bistroApron);
    }
  } else if (uniform === 'waiter') {
    // Classic 5-Star White Tuxedo Dinner Jacket + Satin Black Lapels + Black Bowtie + Gold Service Pin!
    addTailoredSuitFront(blackSuit, 'bowtie', true);
    if (chestBone) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.018, 0.01), goldMat);
      pin.position.set(-0.085, 0.118, 0.128);
      chestBone.add(pin);
    }
  } else if (uniform === 'security') {
    // Executive Black Suit + White Shirt + Black Tie + Dark Security Shades + Gold Shield Badge!
    addTailoredSuitFront(blackSuit, 'necktie-black', false);
    if (headBone) {
      const acc = getSharedPedAccessories();
      const shades = new THREE.Group();
      shades.position.set(0, 0.088, 0.104);
      shades.add(new THREE.Mesh(acc.shadesLensGeo, acc.lensMat));
      headBone.add(shades);
    }
    if (chestBone) {
      const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.01, 6), goldMat);
      badge.rotation.x = Math.PI * 0.5;
      badge.position.set(-0.085, 0.12, 0.13);
      chestBone.add(badge);
    }
  } else if (uniform === 'bellhop') {
    // Classic Art Deco Crimson Bellhop Tunic + Gold Standing Collar + Brass Buttons + Pillbox Cap!
    if (headBone) {
      const cap = new THREE.Group();
      cap.position.set(0, 0.175, -0.005);
      cap.rotation.z = -0.14;
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.094, 0.085, 16), crimsonCloth);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.096, 0.096, 0.016, 16), goldMat);
      band.position.y = -0.032;
      const topTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.012, 16), goldMat);
      topTrim.position.y = 0.038;
      cap.add(crown, band, topTrim);
      headBone.add(cap);
    }
    if (neckBone) {
      const standCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.08, 0.05, 14), crimsonCloth);
      standCollar.position.set(0, 0.018, 0.004);
      const collarTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 14), goldMat);
      collarTrim.position.set(0, 0.04, 0.004);
      neckBone.add(standCollar, collarTrim);
    }
    if (chestBone) {
      const gear = new THREE.Group();
      for (const sx of [-0.048, 0.048]) {
        for (const by of [0.01, 0.075, 0.14]) {
          const btn = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), goldMat);
          btn.position.set(sx, by, 0.122);
          gear.add(btn);
        }
        const ep = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.015, 0.048), goldMat);
        ep.position.set(sx * 3.1, 0.21, 0.0);
        gear.add(ep);
      }
      chestBone.add(gear);
    }
  } else if (uniform === 'maid') {
    // Classic 5-Star Housekeeping Uniform: White Peter Pan Collar + White Bib/Skirt Apron + Headband!
    if (headBone) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.108, 0.016, 8, 18, Math.PI),
        whiteCloth,
      );
      band.position.set(0, 0.135, 0.01);
      band.rotation.x = -0.3;
      headBone.add(band);
    }
    if (neckBone) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.105, 0.032, 16), whiteCloth);
      collar.position.set(0, 0.005, 0.01);
      neckBone.add(collar);
    }
    if (waistBone) {
      const apron = new THREE.Group();
      const skirt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.145, 0.185, 0.38, 20, 1, false, -Math.PI * 0.44, Math.PI * 0.88),
        whiteCloth,
      );
      skirt.position.set(0, -0.09, 0.005);
      const bib = new THREE.Mesh(
        new THREE.CylinderGeometry(0.118, 0.132, 0.19, 16, 1, false, -Math.PI * 0.28, Math.PI * 0.56),
        whiteCloth,
      );
      bib.position.set(0, 0.18, 0.008);
      const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.144, 0.036, 20), whiteCloth);
      sash.position.set(0, 0.09, 0.004);
      apron.add(skirt, bib, sash);
      waistBone.add(apron);
    }
  }
}

/**
 * Loads all artist-authored 3D GLB models:
 * - 8 distinct real 3D car models (Ferrari 458 + 7 CC0 cars: Spyder, GT, EV, SUV, Taxi, Coupe, JDM)
 * - 6 distinct real 3D boat & ship models (Speedboat, Cabin Cruiser, Sailboat, Motorboat, Water Taxi, Cruise Liner)
 * - Exclusive Blender-tailored modern protagonist (`player_protagonist.glb`)
 * - 6 base Ready Player Me civilian avatars generating 50+ distinct styled locals
 * - 7 studio optical mocap clips (Idle, 4 Walk variations, Run, Jump)
 * - CC0 sky photographs & photographic CC0 PBR textures
 */
export const DRACO_DECODER_PATH = '/draco/';

export type AssetProgressCallback = (label?: string) => void;

/**
 * Runs async tasks with bounded concurrency so iPhone/iPad Safari never allocates
 * 100+ simultaneous ArrayBuffers & WebGL uploads during startup (prevents iOS JetSam OOM).
 */
async function runBounded<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const workers = Array.from({ length: limit }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx]);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Pairs every mesh of a cloned model with the matching mesh of a same-hierarchy LOD scene (by
 * traversal order) and stores it as `userData.lodGeometry`; consumers swap geometries by range.
 */
function attachLodGeometries(model: THREE.Object3D, lodScene: THREE.Object3D): void {
  const full: THREE.Mesh[] = [];
  const lod: THREE.Mesh[] = [];
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) full.push(o);
  });
  lodScene.traverse((o) => {
    if (o instanceof THREE.Mesh) lod.push(o);
  });
  if (full.length !== lod.length) return;
  for (let i = 0; i < full.length; i++) {
    if (full[i].name !== lod[i].name) return;
  }
  for (let i = 0; i < full.length; i++) full[i].userData.lodGeometry = lod[i].geometry;
}

export function createSharedDracoLoader(workerLimit = 4): DRACOLoader {
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(DRACO_DECODER_PATH);
  dracoLoader.setWorkerLimit(Math.max(1, workerLimit));
  return dracoLoader;
}

export async function loadGameAssets(
  onItemLoaded?: AssetProgressCallback,
  sharedDracoLoader?: DRACOLoader,
  maxConcurrency = 16,
  maxTextureSize = 0,
): Promise<LoadedGameAssets> {
  const gltfLoader = new GLTFLoader();
  const ownsDraco = !sharedDracoLoader;
  const dracoLoader = sharedDracoLoader ?? createSharedDracoLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  // Building kits ship EXT_meshopt_compression + KHR_mesh_quantization (decoded on the main thread, no workers).
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);


  const texLoader = new THREE.TextureLoader();

  // Lightweight async semaphore to keep peak iPhone/iPad Safari memory flat during startup!
  let activeTasks = 0;
  const waitQueue: (() => void)[] = [];
  const withLimit = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (activeTasks >= maxConcurrency) {
      await new Promise<void>((resolve) => waitQueue.push(resolve));
    }
    activeTasks++;
    try {
      return await fn();
    } finally {
      activeTasks--;
      const next = waitQueue.shift();
      if (next) next();
    }
  };

  const track = <T>(p: Promise<T>, label: string): Promise<T> =>
    p.then((val) => {
      onItemLoaded?.(label);
      return val;
    });

  const loadGltfSafe = (url: string, label: string): Promise<GLTF | null> =>
    track(
      withLimit(
        () =>
          new Promise<GLTF | null>((resolve) => {
            gltfLoader.load(
              url,
              (gltf) => {
                if (maxTextureSize > 0) {
                  void downscaleGltfTextures(gltf.scene, maxTextureSize, false).then(() => resolve(gltf));
                } else {
                  resolve(gltf);
                }
              },
              undefined,
              (err) => {
                console.warn(`[SolCoast] Could not load GLB ${url}, using fallback.`, err);
                resolve(null);
              },
            );
          }),
      ),
      label,
    );

  const loadPbrLimited = (prefix: string, rx: number, ry: number, label: string) =>
    track(
      withLimit(() => loadPbrSet(texLoader, prefix, rx, ry, maxTextureSize)),
      label,
    );

  // Leaves keep full resolution even on phones: shrinking them would eat the cut-out edges.
  const loadWebpLimited = (name: string) =>
    track(
      withLimit(() =>
        loadTexture(texLoader, `/assets/textures/${name}.webp`, true).catch(() => undefined),
      ),
      'Planting trees and gardens…',
    );

  const loadSkyLimited = (kind: SkyKind) =>
    track(
      withLimit(() =>
        loadTexture(texLoader, `/assets/skies/${kind}.jpg`, true, 1, 1, maxTextureSize > 0 ? 2048 : 0)
          .then((tex) => {
            tex.generateMipmaps = false;
            tex.minFilter = THREE.LinearFilter;
            return tex;
          })
          .catch(() => undefined),
      ),
      'Painting the Miami sky…',
    );

  // Simplified distance LOD of the hero car (scripts/build-hero-lod.mjs), same node order as ferrari.glb
  const ferrariLodPromise = loadGltfSafe('/assets/models/ferrari_lod.glb', 'Loading exotic vehicles…');
  const [
    ferrariGltf,
    carSpyder,
    carGt,
    carEv,
    carSuv,
    carTaxi,
    carCoupe,
    carJdm,
    policeSuvGltf,
    policeInterceptorGltf,
    policeHelicopterGltf,
    boatSpeedboat,
    boatCruiser,
    boatSailboat,
    boatMotorboat,
    boatWatertaxi,
    boatCruiseship,
    boatContainership,
    protagonistGltf,
    av1,
    av2,
    av3,
    av4,
    av6,
    av7,
    staffConcierge,
    staffSecurity,
    staffBartender,
    staffWaiter,
    staffBellhop,
    staffMaid,
    staffPolice,
    staffRamp,
    animIdle,
    animWalk,
    animWalk2,
    animWalkF,
    animWalkF2,
    animRun,
    animJump,
    animCombatIdle,
    animPunchL,
    animPunchR,
    animKick,
    animBlock,
    animHitReact,
    sunset,
    midday,
    night,
    asphalt,
    sand,
    wood,
    concrete,
    grass,
    sidewalk,
    paverStone,
    paverBrick,
    roofTile,
    bark,
    foliageAtlas,
    foliageFrond,
    wallArt,
    loadedKidGltfs,
    loadedExtraAdultGltfs,
    loadedPoliceGltfs,
    yardtruckGltf,
    bikeCruiserGltf,
    bikeRoadGltf,
    bikeBeachGltf,
    towtruckGltf,
  ] = await Promise.all([
    loadGltfSafe('/assets/models/ferrari.glb', 'Loading exotic vehicles…'),
    loadGltfSafe('/assets/models/car_spyder.glb', 'Loading exotic vehicles…'),
    loadGltfSafe('/assets/models/car_gt.glb', 'Loading exotic vehicles…'),
    loadGltfSafe('/assets/models/car_ev.glb', 'Loading exotic vehicles…'),
    loadGltfSafe('/assets/models/car_suv.glb', 'Loading city traffic fleet…'),
    loadGltfSafe('/assets/models/car_taxi.glb', 'Loading city traffic fleet…'),
    loadGltfSafe('/assets/models/car_coupe.glb', 'Loading city traffic fleet…'),
    loadGltfSafe('/assets/models/car_jdm.glb', 'Loading city traffic fleet…'),
    loadGltfSafe('/assets/models/police_suv.glb', 'Deploying Sol Coast Metro Police fleet…'),
    loadGltfSafe('/assets/models/police_interceptor.glb', 'Deploying Sol Coast Metro Police fleet…'),
    loadGltfSafe('/assets/models/police_helicopter.glb', 'Preparing SCPD Air-1 helicopter…'),
    loadGltfSafe('/assets/models/boat_speedboat.glb', 'Launching Marina Cove boats…'),
    loadGltfSafe('/assets/models/boat_cruiser.glb', 'Launching Marina Cove boats…'),
    loadGltfSafe('/assets/models/boat_sailboat.glb', 'Launching Marina Cove boats…'),
    loadGltfSafe('/assets/models/boat_motorboat.glb', 'Launching Marina Cove boats…'),
    loadGltfSafe('/assets/models/boat_watertaxi.glb', 'Launching Marina Cove boats…'),
    loadGltfSafe('/assets/models/boat_cruiseship.glb', 'Launching coastal liner…'),
    loadGltfSafe('/assets/models/boat_containership.glb', 'Berthing container ship at Port Sol…'),
    loadGltfSafe('/assets/models/player_protagonist.glb', 'Tailoring Sol Coast protagonist…'),
    loadGltfSafe('/assets/models/avatar_1.glb', 'Loading citizens & hotel staff…'),
    loadGltfSafe('/assets/models/avatar_2.glb', 'Loading citizens & hotel staff…'),
    loadGltfSafe('/assets/models/avatar_3.glb', 'Loading citizens & hotel staff…'),
    loadGltfSafe('/assets/models/avatar_4.glb', 'Loading citizens & hotel staff…'),
    loadGltfSafe('/assets/models/avatar_6.glb', 'Loading citizens & hotel staff…'),
    loadGltfSafe('/assets/models/avatar_7.glb', 'Loading citizens & hotel staff…'),
    loadGltfSafe('/assets/models/staff_concierge_f.glb', 'Tailoring hotel staff uniforms…'),
    loadGltfSafe('/assets/models/staff_security_m.glb', 'Tailoring hotel staff uniforms…'),
    loadGltfSafe('/assets/models/staff_bartender_m.glb', 'Tailoring hotel staff uniforms…'),
    loadGltfSafe('/assets/models/staff_waiter_m.glb', 'Tailoring hotel staff uniforms…'),
    loadGltfSafe('/assets/models/staff_bellhop_m.glb', 'Tailoring hotel staff uniforms…'),
    loadGltfSafe('/assets/models/staff_maid_f.glb', 'Tailoring hotel staff uniforms…'),
    loadGltfSafe('/assets/models/staff_police_m.glb', 'Outfitting Sol Coast Metro Police…'),
    loadGltfSafe('/assets/models/staff_ramp_worker_m.glb', 'Outfitting KSLC airport ramp crew…'),
    loadGltfSafe('/assets/animations/anim_idle.glb', 'Loading motion-capture animations…'),
    loadGltfSafe('/assets/animations/anim_walk.glb', 'Loading motion-capture animations…'),
    loadGltfSafe('/assets/animations/anim_walk2.glb', 'Loading motion-capture animations…'),
    loadGltfSafe('/assets/animations/anim_walk_f.glb', 'Loading motion-capture animations…'),
    loadGltfSafe('/assets/animations/anim_walk_f2.glb', 'Loading motion-capture animations…'),
    loadGltfSafe('/assets/animations/anim_run.glb', 'Loading motion-capture animations…'),
    loadGltfSafe('/assets/animations/anim_jump.glb', 'Loading motion-capture animations…'),
    loadGltfSafe('/assets/animations/anim_combat_idle.glb', 'Loading combat skeletal animations…'),
    loadGltfSafe('/assets/animations/anim_punch_l.glb', 'Loading combat skeletal animations…'),
    loadGltfSafe('/assets/animations/anim_punch_r.glb', 'Loading combat skeletal animations…'),
    loadGltfSafe('/assets/animations/anim_kick.glb', 'Loading combat skeletal animations…'),
    loadGltfSafe('/assets/animations/anim_block.glb', 'Loading combat skeletal animations…'),
    loadGltfSafe('/assets/animations/anim_hit_react.glb', 'Loading combat skeletal animations…'),
    loadSkyLimited('sunset'),
    loadSkyLimited('midday'),
    loadSkyLimited('night'),
    loadPbrLimited('asphalt', 1, 1, 'Streaming photographic PBR textures…'),
    loadPbrLimited('sand', 18, 86, 'Streaming photographic PBR textures…'),
    loadPbrLimited('wood', 1, 1, 'Streaming photographic PBR textures…'),
    loadPbrLimited('concrete', 140, 140, 'Streaming photographic PBR textures…'),
    loadPbrLimited('grass', 1, 1, 'Streaming photographic PBR textures…'),
    loadPbrLimited('sidewalk', 1, 1, 'Streaming photographic PBR textures…'),
    loadPbrLimited('paver_stone', 1, 1, 'Streaming photographic PBR textures…'),
    loadPbrLimited('paver_brick', 1, 1, 'Streaming photographic PBR textures…'),
    loadPbrLimited('roof_tile', 1, 1, 'Streaming photographic PBR textures…'),
    loadPbrLimited('bark', 1, 3, 'Streaming photographic PBR textures…'),
    loadWebpLimited('foliage_atlas'),
    loadWebpLimited('foliage_frond'),
    loadWebpLimited('wall_art'),
    Promise.all(
      KID_MODEL_FILES.map((file) =>
        loadGltfSafe(`/assets/models/${file}`, 'Loading traveling families & kids…'),
      ),
    ),
    Promise.all(
      EXTRA_ADULT_MODEL_FILES.map((file) =>
        loadGltfSafe(`/assets/models/${file}`, 'Loading diverse Sol Coast citizens…'),
      ),
    ),
    Promise.all(
      POLICE_MODEL_FILES.map((file) =>
        loadGltfSafe(`/assets/models/${file}`, 'Outfitting Sol Coast Metro Police…'),
      ),
    ),
    loadGltfSafe('/assets/models/yardtruck.glb', 'Fueling Port Sol yard tractors…'),
    loadGltfSafe('/assets/models/bike_cruiser.glb', 'Inflating bicycle tires…'),
    loadGltfSafe('/assets/models/bike_road.glb', 'Inflating bicycle tires…'),
    loadGltfSafe('/assets/models/bike_beach.glb', 'Inflating bicycle tires…'),
    loadGltfSafe('/assets/models/towtruck.glb', 'Readying City Tow rollback truck…'),
  ]);

  if (ownsDraco) dracoLoader.dispose();

  const carGltfs: Partial<Record<CarModelKind, GLTF>> = {};
  if (ferrariGltf) carGltfs.ferrari = ferrariGltf;
  const ferrariLodGltf = await ferrariLodPromise;
  if (carSpyder) carGltfs.spyder = carSpyder;
  if (carGt) carGltfs.gt = carGt;
  if (carEv) carGltfs.ev = carEv;
  if (carSuv) carGltfs.suv = carSuv;
  if (carTaxi) carGltfs.taxi = carTaxi;
  if (carCoupe) carGltfs.coupe = carCoupe;
  if (carJdm) carGltfs.jdm = carJdm;
  if (yardtruckGltf) carGltfs.yardtruck = yardtruckGltf;
  if (bikeCruiserGltf) carGltfs.bike_cruiser = bikeCruiserGltf;
  if (bikeRoadGltf) carGltfs.bike_road = bikeRoadGltf;
  if (bikeBeachGltf) carGltfs.bike_beach = bikeBeachGltf;

  const boatGltfs: Partial<Record<BoatModelKind, GLTF>> = {};
  if (boatSpeedboat) boatGltfs.speedboat = boatSpeedboat;
  if (boatCruiser) boatGltfs.cruiser = boatCruiser;
  if (boatSailboat) boatGltfs.sailboat = boatSailboat;
  if (boatMotorboat) boatGltfs.motorboat = boatMotorboat;
  if (boatWatertaxi) boatGltfs.watertaxi = boatWatertaxi;
  if (boatCruiseship) boatGltfs.cruiseship = boatCruiseship;
  if (boatContainership) boatGltfs.containership = boatContainership;

  const baseRpmAdults = [av1, av2, av3, av4, av6, av7].filter((g): g is GLTF => g !== null);
  const baseRpmAdultCount = baseRpmAdults.length;
  const extraAdultGltfs = loadedExtraAdultGltfs.filter((g): g is GLTF => g !== null);
  const pedestrianGltfs = [...baseRpmAdults, ...extraAdultGltfs];
  const kidGltfs = loadedKidGltfs.filter((g): g is GLTF => g !== null);
  const policeGltfs = loadedPoliceGltfs.filter((g): g is GLTF => g !== null);

  const staffGltfs: Partial<Record<NpcUniformKind, GLTF>> = {};
  if (staffConcierge) staffGltfs.concierge = staffConcierge;
  if (staffSecurity) staffGltfs.security = staffSecurity;
  if (staffBartender) staffGltfs.bartender = staffBartender;
  if (staffWaiter) staffGltfs.waiter = staffWaiter;
  if (staffBellhop) staffGltfs.bellhop = staffBellhop;
  if (staffMaid) staffGltfs.maid = staffMaid;
  if (staffPolice) staffGltfs.police = staffPolice;
  if (staffRamp) staffGltfs.ramp = staffRamp;

  const mocapClips: THREE.AnimationClip[] = [];
  const pushClip = (gltf: GLTF | null, canonicalName: string) => {
    const raw = gltf?.animations?.[0];
    if (!raw) return;
    const named = raw.clone();
    named.name = canonicalName;
    mocapClips.push(named);
  };
  pushClip(animIdle, 'Idle');
  pushClip(animWalk, 'Walk');
  pushClip(animWalk2, 'Walk2');
  pushClip(animWalkF, 'WalkF');
  pushClip(animWalkF2, 'WalkF2');
  pushClip(animRun, 'Run');
  pushClip(animJump, 'Jump');
  pushClip(animCombatIdle, 'CombatIdle');
  pushClip(animPunchL, 'PunchLeft');
  pushClip(animPunchR, 'PunchRight');
  pushClip(animKick, 'Kick');
  pushClip(animBlock, 'Block');
  pushClip(animHitReact, 'HitReact');

  const walkVariants = ['Walk', 'Walk2', 'WalkF', 'WalkF2'].filter((n) =>
    mocapClips.some((c) => c.name === n),
  );

  const prepareAvatar = (
    gltf: GLTF,
    isProtagonist: boolean,
    variantIndex = 0,
    uniform?: NpcUniformKind,
    isDedicatedStaffGltf = false,
    isBespokeAdultGltf = false,
    kidModelIdx = -1,
  ): ClonedPerson => {
    const cloned = SkeletonUtils.clone(gltf.scene);
    cloned.rotation.y = Math.PI; // Native +Z -> -Z forward
    // Capture clean untouched bind/rest pose ONCE before any AnimationMixer runs!
    captureAvatarRestPose(cloned);
    cloned.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (/teeth/i.test(obj.name)) {
          obj.visible = false;
          return;
        }
        obj.castShadow = isProtagonist;
        obj.receiveShadow = true;
      }
    });
    if (isProtagonist) {
      polishProtagonistMaterials(cloned);
    } else if (uniform === 'kid' && kidModelIdx >= 0) {
      // One of our 25 distinct handcrafted Blender child models (5 toddlers, 12 young kids, 8 preteens)!
      const baseScale = KID_BASE_SCALES[kidModelIdx % KID_BASE_SCALES.length] ?? 0.64;
      cloned.scale.setScalar(baseScale);
    } else if (isDedicatedStaffGltf) {
      // Dedicated Blender-tailored hotel/airport staff GLB already has sculpted suit/uniform & sleeves!
      // Apply subtle natural hair-color & height variation so two concierges or maids aren't identical twins.
      const hairTints = [0xffffff, 0x4b2e1e, 0x8a5e36, 0x242024, 0x6e3a24, 0xc9a36a];
      const tint = hairTints[Math.abs(variantIndex) % hairTints.length];
      if (tint !== 0xffffff) {
        cloned.traverse((obj) => {
          if (obj instanceof THREE.Mesh && /hair/i.test(obj.name) && obj.material instanceof THREE.MeshStandardMaterial) {
            const m = obj.material.clone();
            m.color.setHex(tint);
            obj.material = m;
          }
        });
      }
      const hSeed = ((Math.abs(variantIndex) * 29) % 9) / 8;
      cloned.scale.setScalar(0.96 + hSeed * 0.06);
    } else if (uniform) {
      styleUniformedStaff(cloned, uniform, variantIndex);
    } else if (isBespokeAdultGltf) {
      // One of our 40 bespoke Blender adult models (already has tailored outfit, hairstyle, skin tone & accessories!)
      const hSeed = ((Math.abs(variantIndex) * 37) % 13) / 12;
      const wSeed = ((Math.abs(variantIndex) * 19) % 9) / 8;
      cloned.scale.set(0.96 + wSeed * 0.08, 0.95 + hSeed * 0.10, 0.96 + wSeed * 0.08);
    } else {
      styleCivilianPedestrian(cloned, variantIndex);
    }
    const preferredWalkClip = isProtagonist
      ? 'Walk'
      : walkVariants[variantIndex % Math.max(1, walkVariants.length)] ?? 'Walk';
    return { scene: cloned, animations: mocapClips, preferredWalkClip };
  };

  const loadedAssets: LoadedGameAssets = {
    ferrariGltf,
    carGltfs,
    boatGltfs,
    protagonistGltf,
    pedestrianGltfs,
    kidGltfs,
    policeGltfs,
    staffGltfs,
    mocapClips,
    skyPhotos: { midday, sunset, night },
    textures: {
      asphalt,
      sand,
      wood,
      concrete,
      grass,
      sidewalk,
      paverStone,
      paverBrick,
      roofTile,
      bark,
      foliageAtlas,
      foliageFrond,
      wallArt,
    },
    cloneProtagonist() {
      const src = protagonistGltf ?? pedestrianGltfs[0];
      if (!src || mocapClips.length === 0) return null;
      return prepareAvatar(src, true, 0);
    },
    clonePedestrian(variantIndex = 0, uniform?: NpcUniformKind) {
      if (mocapClips.length === 0) return null;
      const idx = Math.abs(variantIndex);
      if (uniform === 'kid' && kidGltfs.length > 0) {
        const kidIdx = idx % kidGltfs.length;
        return prepareAvatar(kidGltfs[kidIdx], false, idx, 'kid', false, false, kidIdx);
      }
      if (uniform === 'police' && policeGltfs.length > 0) {
        const policeIdx = idx % policeGltfs.length;
        return prepareAvatar(policeGltfs[policeIdx], false, idx, 'police', true);
      }
      if (uniform && staffGltfs[uniform]) {
        return prepareAvatar(staffGltfs[uniform]!, false, idx, uniform, true);
      }
      if (pedestrianGltfs.length === 0) return null;
      // Fallback if dedicated staff GLB is absent: NEVER pick puffer-jacket av2 or cargo av6!
      if (uniform) {
        const staffFallback =
          pedestrianGltfs[uniform === 'maid' ? 2 : uniform === 'concierge' ? 5 : 3] ?? pedestrianGltfs[0];
        return prepareAvatar(staffFallback, false, idx, uniform, false);
      }
      const pedSlot = idx % pedestrianGltfs.length;
      const isBespoke = pedSlot >= baseRpmAdultCount;
      return prepareAvatar(pedestrianGltfs[pedSlot], false, idx, undefined, false, isBespoke);
    },
    cloneFerrari() {
      if (!ferrariGltf) return null;
      return ferrariGltf.scene.clone(true);
    },
    cloneCarModel(kind: CarModelKind) {
      const g = carGltfs[kind];
      if (!g) return null;
      const clone = g.scene.clone(true);
      if (kind === 'ferrari' && ferrariLodGltf) attachLodGeometries(clone, ferrariLodGltf.scene);
      return clone;
    },
    clonePoliceCar(kind: PoliceVehicleModelKind) {
      const g = kind === 'suv' ? policeSuvGltf : policeInterceptorGltf;
      if (g) return g.scene.clone(true);
      const fallback = kind === 'suv' ? carGltfs.suv : carGltfs.ev ?? carGltfs.gt;
      return fallback ? fallback.scene.clone(true) : null;
    },
    clonePoliceHelicopter() {
      if (!policeHelicopterGltf) return null;
      return policeHelicopterGltf.scene.clone(true);
    },
    cloneTowTruck() {
      if (!towtruckGltf) return null;
      return towtruckGltf.scene.clone(true);
    },
    cloneBoatModel(kind: BoatModelKind) {
      const g = boatGltfs[kind];
      if (!g) return null;
      return g.scene.clone(true);
    },
    releasePostBootTemplates() {
      for (const k of Object.keys(boatGltfs) as BoatModelKind[]) {
        delete boatGltfs[k];
      }
      for (const k of Object.keys(staffGltfs) as NpcUniformKind[]) {
        delete staffGltfs[k];
      }
      pedestrianGltfs.length = 0;
      kidGltfs.length = 0;
      policeGltfs.length = 0;
      loadedAssets.protagonistGltf = null;
      loadedAssets.ferrariGltf = null;
    },
  };
  return loadedAssets;
}

export type InteriorTextureKey =
  | 'marble'
  | 'parquet'
  | 'brick'
  | 'plaster'
  | 'terracotta'
  | 'tile_white'
  | 'concrete'
  | 'wood_panel'
  | 'stone'
  | 'deco'
  | 'palm'
  | 'beadboard'
  | 'slat';

export const INTERIOR_TEXTURE_KEYS: InteriorTextureKey[] = [
  'marble',
  'parquet',
  'brick',
  'plaster',
  'terracotta',
  'tile_white',
  'concrete',
  'wood_panel',
  'stone',
  'deco',
  'palm',
  'beadboard',
  'slat',
];

export type InteriorTextureMap = Partial<Record<InteriorTextureKey, LoadedPbrTextures>>;

/** Loads the scanned exterior wall finishes (`ext_*`) used on every building in the city. */
export async function loadWallTextures(
  onItemLoaded?: AssetProgressCallback,
  concurrency = 6,
  maxTextureSize = 0,
): Promise<WallTextureMap> {
  const loader = new THREE.TextureLoader();
  const out: WallTextureMap = {};
  await runBounded([...WALL_FINISHES], concurrency, async (finish) => {
    out[finish] = await loadPbrSet(loader, `ext_${finish}`, 1, 1, maxTextureSize);
    onItemLoaded?.('Finishing building walls…');
  });
  return out;
}

/**
 * Loads the photographic Poly Haven CC0 interior PBR texture sets (diffuse + normal + roughness)
 * so every room's floors and walls have realistic brick, marble, parquet, plaster, concrete, & tile detail.
 */
export async function loadInteriorTextures(
  onItemLoaded?: AssetProgressCallback,
  concurrency = 6,
  maxTextureSize = 0,
): Promise<InteriorTextureMap> {
  const loader = new THREE.TextureLoader();
  const entries = await runBounded(
    INTERIOR_TEXTURE_KEYS,
    concurrency,
    async (key): Promise<[InteriorTextureKey, LoadedPbrTextures | undefined]> => {
      const set = await loadPbrSet(loader, `int_${key}`, 1, 1, maxTextureSize);
      onItemLoaded?.('Applying architectural interior textures…');
      return [key, set];
    },
  );
  const out: InteriorTextureMap = {};
  for (const [k, v] of entries) {
    if (v) out[k] = v;
  }
  return out;
}

/**
 * Loads all 68 CC0 & custom Blender PBR interior furniture & world prop GLBs with bounded concurrency.
 */
export async function loadInteriorPropAssets(
  onItemLoaded?: AssetProgressCallback,
  sharedDracoLoader?: DRACOLoader,
  concurrency = 8,
  maxTextureSize = 0,
): Promise<Map<InteriorPropKind, THREE.Group>> {
  const gltfLoader = new GLTFLoader();
  const ownsDraco = !sharedDracoLoader;
  const dracoLoader = sharedDracoLoader ?? createSharedDracoLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  // Building kits ship EXT_meshopt_compression + KHR_mesh_quantization (decoded on the main thread, no workers).
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const propTexCap = maxTextureSize > 0 ? Math.min(maxTextureSize, 128) : 0;

  const loadOne = (kind: InteriorPropKind): Promise<[InteriorPropKind, THREE.Group | null]> =>
    new Promise((resolve) => {
      gltfLoader.load(
        `/assets/props/${kind}.glb`,
        (gltf) => {
          gltf.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.castShadow = false;
              obj.receiveShadow = false;
            }
          });
          // One mesh per material per node: every clone/instance of this prop then costs one draw per
          // material instead of one per Blender object.
          mergeSiblingMeshesByMaterial(gltf.scene);
          const finish = () => {
            onItemLoaded?.('Furnishing hotels, clubs & beachfront props…');
            resolve([kind, gltf.scene]);
          };
          if (propTexCap > 0) {
            void downscaleGltfTextures(gltf.scene, propTexCap, true).then(finish);
          } else {
            finish();
          }
        },
        undefined,
        (err) => {
          console.warn(`[SolCoast] Could not load interior prop ${kind}.glb:`, err);
          onItemLoaded?.('Furnishing hotels, clubs & beachfront props…');
          resolve([kind, null]);
        },
      );
    });

  const entries = await runBounded(INTERIOR_PROP_KINDS, concurrency, loadOne);
  if (ownsDraco) dracoLoader.dispose();

  const map = new Map<InteriorPropKind, THREE.Group>();
  for (const [kind, scene] of entries) {
    if (scene) map.set(kind, scene);
  }
  return map;
}

/**
 * Loads all 20 modular 3D architectural building kit GLBs (`public/assets/buildings/*.glb`) with bounded concurrency.
 */
export async function loadBuildingKitAssets(
  onItemLoaded?: AssetProgressCallback,
  sharedDracoLoader?: DRACOLoader,
  concurrency = 6,
): Promise<Map<BuildingKitKind, THREE.Group>> {
  const gltfLoader = new GLTFLoader();
  const ownsDraco = !sharedDracoLoader;
  const dracoLoader = sharedDracoLoader ?? createSharedDracoLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  // Building kits ship EXT_meshopt_compression + KHR_mesh_quantization (decoded on the main thread, no workers).
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);

  const loadOne = (kind: BuildingKitKind): Promise<[BuildingKitKind, THREE.Group | null]> =>
    new Promise((resolve) => {
      gltfLoader.load(
        `/assets/buildings/${kind}.glb`,
        (gltf) => {
          onItemLoaded?.('Constructing 3D architectural skyline…');
          resolve([kind, gltf.scene]);
        },
        undefined,
        (err) => {
          console.warn(`[SolCoast] Could not load building kit ${kind}.glb:`, err);
          onItemLoaded?.('Constructing 3D architectural skyline…');
          resolve([kind, null]);
        },
      );
    });

  const entries = await runBounded(BUILDING_KIT_KINDS, concurrency, loadOne);
  if (ownsDraco) dracoLoader.dispose();

  const map = new Map<BuildingKitKind, THREE.Group>();
  for (const [kind, scene] of entries) {
    if (scene) map.set(kind, scene);
  }
  return map;
}
