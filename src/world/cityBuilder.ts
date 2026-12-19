import * as THREE from 'three';
import { RangeInstancedSet } from './rangeInstancing';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp } from '../core/math';
import { containershipBerthed } from '../entities/boats';
import type { OceanQuality, ReflectionsQuality, ShadowQuality } from '../systems/graphicsSettings';
import type {
  BuildingKitKind,
  CarModelKind,
  ClonedPerson,
  InteriorPropKind,
  InteriorTextureMap,
  LoadedGameAssets,
  NpcUniformKind,
  PoliceVehicleModelKind,
} from './assets';
import { AIRPORT_LANDMARK_BUILDING_IDS, buildAirportScene } from './airportBuilder';
import {
  AIRFIELD_BOUNDS,
  AIRFIELD_PENINSULA,
  BOARDWALK_HEIGHT,
  CAUSEWAY,
  EMERALD_CAUSEWAY,
  EMERALD_CAY_BOUNDS,
  ESTATE_FLOOR_Y,
  ESTATE_HOUSES,
  ESTATE_LOTS,
  ESTATE_LOOT,
  ESTATE_VARIANT_BLOCKS,
  EXPRESSWAY,
  ISLAND_LINK_BRIDGE,
  KEY_SOL_BOUNDS,
  MAINLAND_BOUNDS,
  NORTH_CAUSEWAY,
  PELICAN_CAUSEWAY,
  PELICAN_CAY_BOUNDS,
  PELICAN_EMERALD_BRIDGE,
  PORT_CHASSIS_POOL,
  PORT_PENINSULA,
  PORT_SOL_BOUNDS,
  PRECINCT_DISPATCH_BAYS,
  PRECINCT_PARKED_CARS,
  PRECINCT_YARD,
  SEAWALL_HEIGHT,
  SIDEWALK_HEIGHT,
  SOUTH_PIER,
  STARLIGHT_KEY_BOUNDS,
  TOWN,
  TOWN_TREES,
  TRAILER_LOTS,
  estateMailboxPos,
  type EstateFurniture,
  getBeachHeight,
  getDistrictAt,
  getGroundHeight,
  getIslandClearance,
  getShorelineX,
  getTerrainHeight,
  peninsulaEdgeIndent,
  type PeninsulaSpec,
} from './cityData';
import {
  FACADE_TILE_METRICS,
  appendRooftopParapetAndMechanicals,
  appendStreetLevelStorefrontDetails,
  createHippedTileRoofGeometry,
  createMetricBuildingBox,
  createMetricStorefrontBox,
  createSlantedCrownGeometry,
  pushHollowPerimeterRailing,
} from './buildingGeometry';
import { createFountainWaterEffect, type AnimatedFountainWater } from './fountains';
import { buildRebootedParks } from './parkBuilder';
import {
  createAsphaltPbrSet,
  createBeachSandPbrSet,
  createBuildingFacadePbr,
  createChainLinkTexture,
  createPalmBarkPbrSet,
  createPalmFrondTexture,
  createParkGrassPbr,
  createRoofMembranePbr,
  createSidewalkPbrSet,
  createStorefrontPbr,
  createStuccoPbr,
  createTerracottaTilePbr,
  createWoodPlankPbrSet,
} from './textures';
import type { BuildingSpec, CityBlueprint } from './types';

/**
 * Small deterministic per-building lightness and warmth shift so neighbours sharing a palette
 * entry don't come out as identical twins.
 */
function jitterWallTone(color: THREE.Color, seed: number): THREE.Color {
  const a = ((seed >>> 3) % 97) / 96 - 0.5; // -0.5..0.5
  const b = ((seed >>> 7) % 89) / 88 - 0.5;
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  return color.setHSL(
    (hsl.h + b * 0.02 + 1) % 1,
    clamp(hsl.s * (1 + b * 0.25), 0, 1),
    clamp(hsl.l + a * 0.08, 0, 1),
  );
}

let multiDrawSupported: boolean | null = null;
/** WEBGL_multi_draw lets a BatchedMesh submit all its instances in one call; without it three.js
 * loops one draw per instance, so building kits fall back to InstancedMesh batches. */
function supportsMultiDraw(): boolean {
  if (multiDrawSupported !== null) return multiDrawSupported;
  multiDrawSupported = false;
  try {
    const gl = typeof document !== 'undefined' ? document.createElement('canvas').getContext('webgl2') : null;
    if (gl) {
      multiDrawSupported = gl.getExtension('WEBGL_multi_draw') !== null;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    multiDrawSupported = false;
  }
  return multiDrawSupported;
}

/**
 * Procedural facade weathering for instanced building-kit walls, computed in the shader so it
 * costs no textures and no extra draw calls:
 * - a darker splash/dirt band over the first ~1.5 m above the building's base
 * - faint vertical rain streaks running down the walls
 * - broad, low-contrast patchy discoloration so large walls aren't a single flat tone
 * Height is measured from each instance's own origin, so it works on raised pads and islands. Stacked
 * kit segments add their height above the building base via the optional aWeatherBase attribute.
 */
function applyFacadeWeathering(mat: THREE.MeshStandardMaterial, strength = 1): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWeatherStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWeatherPos;\nvarying float vWeatherHeight;\n#if defined( USE_INSTANCING ) && ! defined( USE_BATCHING )\nattribute float aWeatherBase;\n#endif',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #if defined( USE_BATCHING )
          // Batched kits keep the segment's height above the building base in the batch colour alpha.
          vec4 weatherLocal = batchingMatrix * vec4(transformed, 1.0);
          float weatherBase = 0.0;
          #ifdef USE_BATCHING_COLOR
          {
            int wj = int( getIndirectIndex( gl_DrawID ) );
            int wSize = textureSize( batchingColorTexture, 0 ).x;
            weatherBase = texelFetch( batchingColorTexture, ivec2( wj % wSize, wj / wSize ), 0 ).a;
          }
          #endif
          vWeatherHeight = weatherLocal.y - batchingMatrix[3].y + weatherBase;
        #elif defined( USE_INSTANCING )
          vec4 weatherLocal = instanceMatrix * vec4(transformed, 1.0);
          vWeatherHeight = weatherLocal.y - instanceMatrix[3].y + aWeatherBase;
        #else
          vec4 weatherLocal = vec4(transformed, 1.0);
          vWeatherHeight = transformed.y;
        #endif
        vWeatherPos = (modelMatrix * weatherLocal).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWeatherStrength;
        varying vec3 vWeatherPos;
        varying float vWeatherHeight;
        float weatherHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float weatherNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(weatherHash(i), weatherHash(i + vec2(1.0, 0.0)), f.x),
                     mix(weatherHash(i + vec2(0.0, 1.0)), weatherHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float along = vWeatherPos.x + vWeatherPos.z;
          float baseDirt = 1.0 - smoothstep(0.0, 1.5, vWeatherHeight);
          float streakCols = smoothstep(0.62, 0.95, weatherNoise(vec2(along * 2.3, 0.0)));
          float streakRun = weatherNoise(vec2(along * 2.3, vWeatherHeight * 0.35));
          float streaks = streakCols * streakRun;
          float patches = weatherNoise(vec2(along * 0.18, vWeatherHeight * 0.22)) - 0.5;
          float shade = 1.0 - (baseDirt * 0.22 + streaks * 0.12 - patches * 0.09) * uWeatherStrength;
          diffuseColor.rgb *= shade;
        }`,
      );
  };
  mat.customProgramCacheKey = () => `facade-weathering-${strength}`;
}

export interface CityGraphicsOptions {
  oceanQuality: OceanQuality;
  shadows: ShadowQuality;
  reflections: ReflectionsQuality;
  buildingScale: number;
  buildingDetailDist: number;
  propScale: number;
  palmTrees: boolean;
  streetProps: boolean;
  fountainsAndBirds: boolean;
}

export interface CitySceneHandles {
  root: THREE.Group;
  waterUniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uNightFactor: { value: number };
    uQuality: { value: number };
  };
  neonMaterials: THREE.MeshStandardMaterial[];
  windowMaterials: THREE.MeshStandardMaterial[];
  streetLampMaterials: THREE.MeshStandardMaterial[];
  lighthouseBeacon: THREE.Mesh;
  yachts: { group: THREE.Group; baseY: number; phase: number }[];
  palmCrowns: { group: THREE.Group; phase: number }[];
  applyPhotoTextures: (textures: LoadedGameAssets['textures']) => void;
  attachBuildingKit: (
    kitMap: Map<BuildingKitKind, THREE.Group>,
    interiorTexMap: InteriorTextureMap,
  ) => void;
  attachGltfFountains: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  attachShowcaseBuildings: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  attachWorldProps: (propsMap: Map<InteriorPropKind, THREE.Group>) => void;
  attachAirportActivity: (
    cloneCar: (kind: CarModelKind) => THREE.Group | null,
    clonePedestrian: (variantIndex?: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  attachParkedLotCars: (cloneCar: (kind: CarModelKind) => THREE.Group | null) => void;
  /** Pose static parked SCPD interceptors in the Metro Precinct secure yard. */
  attachPrecinctLotCars: (
    clonePoliceCar: (kind: PoliceVehicleModelKind) => THREE.Group | null,
  ) => void;
  /** Open/close the precinct yard sliding gate (animated sliding panels + barrier arm). */
  setPrecinctGateOpen: (open: boolean) => void;
  applyShowcaseTextures: (texMap: InteriorTextureMap) => void;
  setActiveInteriorBuilding: (interiorId: string | null) => void;
  /** Toggle a Palmetto Estates front/garage door leaf (animated). */
  setEstateDoorOpen: (doorId: string, open: boolean) => void;
  /** Show/hide one stealable estate loot mesh (after stealing or returning it). */
  setEstateLootVisible: (lootId: string, visible: boolean) => void;
  /** Set a mansion alarm keypad lamp: 'armed' (blinking red) | 'disabled' (green) | 'tripped' (steady red) | 'off' (dim). */
  setEstateAlarmState: (lotIndex: number, state: 'armed' | 'disabled' | 'tripped' | 'off') => void;
  hideFallbackYachts: () => void;
  applyGraphicsOptions: (opts: CityGraphicsOptions) => void;
  updateAnimation: (
    elapsed: number,
    nightFactor: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    fogColor: THREE.Color,
    focusX?: number,
    focusZ?: number,
  ) => void;
}

const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying float vWave;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float w1 = sin(wp.x * 0.048 + uTime * 1.15) * 0.26;
    float w2 = cos(wp.z * 0.042 - uTime * 0.88 + wp.x * 0.018) * 0.22;
    float w3 = sin((wp.x * 0.8 - wp.z * 0.6) * 0.11 + uTime * 1.65) * 0.10;
    float wave = w1 + w2 + w3;
    wp.y += wave;
    vWave = wave;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform float uNightFactor;
  uniform float uQuality; // 0 = simple (tablet/mobile), 1 = standard, 2 = ultra

  varying vec3 vWorldPos;
  varying float vWave;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float waveHeight(vec2 p, float detailWeight) {
    float h = noise(p * 0.14 + vec2(uTime * 0.42, -uTime * 0.28)) * 0.50;
    h += noise(p * 0.34 + vec2(-uTime * 0.58, uTime * 0.46)) * 0.28;
    if (uQuality > 1.5) {
      if (detailWeight > 0.02) {
        h += noise(p * 0.85 + vec2(uTime * 0.88, uTime * 0.65)) * (0.16 * detailWeight);
        h += noise(p * 1.95 + vec2(-uTime * 1.15, -uTime * 0.92)) * (0.07 * detailWeight);
      }
    }
    return h;
  }

  void main() {
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 viewDir = toCam / max(dist, 0.001);

    vec3 normal;
    float waveAtten = 1.0 - smoothstep(85.0, 340.0, dist);
    if (waveAtten < 0.01) {
      // Distant horizon ocean (>340m): waves are sub-pixel, skip all procedural noise octaves!
      normal = vec3(0.0, 1.0, 0.0);
    } else if (uQuality < 0.5) {
      // Ultra-fast analytic wave normal (zero per-pixel procedural noise loops for mobile GPUs!)
      float nx = cos(vWorldPos.x * 0.12 + uTime * 1.15) * 0.12 + sin(vWorldPos.z * 0.18 - uTime * 0.85) * 0.08;
      float nz = sin(vWorldPos.z * 0.13 - uTime * 0.95) * 0.12 + cos(vWorldPos.x * 0.16 + uTime * 0.72) * 0.08;
      normal = normalize(vec3(nx * waveAtten, 1.0, nz * waveAtten));
    } else {
      // Distance-LOD wave normal: sharp near shore, smoothly attenuated at horizon to eliminate moire checkerboards
      float detailWeight = uQuality > 1.5 ? (1.0 - smoothstep(60.0, 145.0, dist)) : 0.0;
      float eps = 0.28;
      float hC = waveHeight(vWorldPos.xz, detailWeight);
      float hX = waveHeight(vWorldPos.xz + vec2(eps, 0.0), detailWeight);
      float hZ = waveHeight(vWorldPos.xz + vec2(0.0, eps), detailWeight);
      normal = normalize(vec3((hC - hX) * 0.85 * waveAtten, 1.0, (hC - hZ) * 0.85 * waveAtten));
    }

    // Realistic coastal ocean depth transition around ALL 4 sides of the mainland + Key Sol
    float shoreX = 203.5 + sin(vWorldPos.z * 0.018) * 5.5 + cos(vWorldPos.z * 0.041 + 0.7) * 2.5;
    float dEast = max(0.0, vWorldPos.x - (shoreX - 6.0));
    float dWest = max(0.0, -568.0 - vWorldPos.x);
    float dNorth = max(0.0, -572.0 - vWorldPos.z);
    float dSouth = max(0.0, vWorldPos.z - 196.0);
    float offshore = max(max(dEast, dWest), max(dNorth, dSouth));
    float coastDist = clamp(offshore / 125.0, 0.0, 1.0);
    // Natural Miami Atlantic palette: translucent sandy-aqua swash -> emerald shelf -> deep sapphire ocean
    vec3 swashDay = vec3(0.095, 0.42, 0.44);
    vec3 shallowDay = vec3(0.038, 0.26, 0.35);
    vec3 deepDay = vec3(0.011, 0.062, 0.155);
    vec3 baseDay = mix(swashDay, shallowDay, smoothstep(0.0, 0.18, coastDist));
    baseDay = mix(baseDay, deepDay, smoothstep(0.14, 1.0, coastDist));
    vec3 baseNight = vec3(0.007, 0.024, 0.062);
    vec3 waterCol = mix(baseDay, baseNight, uNightFactor);

    // Subtle sunlit subsurface scattering through wave crests (ultra ocean only)
    vec3 sunDir = normalize(uSunDir);
    if (uQuality > 1.5) {
      float sssDot = max(dot(viewDir, -sunDir + normal * 0.6), 0.0);
      float sss = sssDot * sssDot * sssDot * clamp(vWave + 0.35, 0.0, 1.0);
      waterCol += vec3(0.025, 0.22, 0.24) * sss * (1.0 - uNightFactor * 0.85) * 0.42;
    }

    // Physically inspired Schlick Fresnel sky/horizon reflection
    float cosTheta = max(dot(viewDir, normal), 0.0);
    float omc = 1.0 - cosTheta;
    float omc2 = omc * omc;
    float fresnel = 0.03 + 0.97 * (omc2 * omc2);
    float refSun = max(dot(reflect(-viewDir, normal), sunDir), 0.0);
    float refSun2 = refSun * refSun;
    vec3 skyReflect = mix(uFogColor * 0.74, uSunColor * 0.80, refSun2 * refSun2 * refSun2 * 0.36);
    waterCol = mix(waterCol, skyReflect, clamp(fresnel * 0.86, 0.0, 0.90));

    // Tight sparkling sun specular path + broader glitter
    vec3 halfVec = normalize(sunDir + viewDir);
    float ndh = max(dot(normal, halfVec), 0.0);
    float specTight = ndh > 0.72 ? pow(ndh, 260.0) * 2.4 : 0.0;
    float specBroad = (uQuality > 0.5 && ndh > 0.35) ? pow(ndh, 32.0) * 0.24 : 0.0;
    waterCol += uSunColor * (specTight + specBroad) * mix(1.22, 0.26, uNightFactor);

    // Multi-band organic shoreline surf + lacy receding foam + soft wet-edge alpha feathering
    float waterAlpha = 0.96;
    if (uQuality > 0.5) {
      float beachZMask = smoothstep(-194.0, -178.0, vWorldPos.z) * smoothstep(198.0, 182.0, vWorldPos.z);
      float xFromShore = vWorldPos.x - shoreX;
      // Soft shallow swash transparency right where the water meets the wet sand slope
      float swashFade = mix(1.0, smoothstep(-5.5, 2.5, xFromShore), beachZMask);
      waterAlpha = mix(0.32, 0.97, swashFade);

      float shoreBand = beachZMask * smoothstep(26.0, 1.5, xFromShore) * smoothstep(-6.5, -1.0, xFromShore);
      if (shoreBand > 0.001) {
        float foamN1 = noise(vWorldPos.xz * 0.36 + vec2(-uTime * 0.72, uTime * 0.16));
        float foamN2 = noise(vWorldPos.xz * 1.15 + vec2(-uTime * 0.45, -uTime * 0.32));
        // Primary rolling shorebreaker crest + lacy receding swash foam web
        float breaker = sin(xFromShore * 0.48 - uTime * 2.1 + foamN1 * 3.2) * 0.5 + 0.5;
        float primaryFoam = smoothstep(0.46, 0.78, breaker * 0.62 + foamN1 * 0.52);
        float lacyWeb = smoothstep(0.56, 0.82, foamN2 * 0.7 + foamN1 * 0.45) * smoothstep(14.0, -2.0, xFromShore);
        float edgeRim = smoothstep(4.0, -1.5, xFromShore) * smoothstep(-5.8, -2.5, xFromShore) * (0.55 + foamN2 * 0.45);
        float foam = clamp(shoreBand * (primaryFoam * 0.78 + lacyWeb * 0.48 + edgeRim * 0.75), 0.0, 1.0);
        vec3 foamCol = mix(vec3(0.93, 0.95, 0.96), vec3(0.32, 0.38, 0.46), uNightFactor);
        waterCol = mix(waterCol, foamCol, foam * 0.82);
        waterAlpha = max(waterAlpha, foam * 0.88);
      }
    }

    // Crisp distant horizon fog matching scene FogExp2
    float fogFactor = 1.0 - exp(-pow(dist * 0.00095, 2.0));
    waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(waterCol, waterAlpha);
  }
`;

/**
 * Creates a gracefully arched 3D geometry for a single feathered palm frond with natural V-fold
 * and baked vertex-color canopy AO (darker shadowed petiole base -> sunlit outer drooping tip).
 */
function createArchedFrondGeometry(length = 4.4, width = 1.95): THREE.BufferGeometry {
  const segs = 12;
  const geo = new THREE.PlaneGeometry(width, length, 2, segs);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i); // -w/2 .. +w/2
    const y = pos.getY(i); // -len/2 .. +len/2
    const t = (y + length * 0.5) / length; // 0 = base at crown, 1 = drooping tip

    // Natural graceful palm arch rising out of crownshaft then sweeping down at tip
    const zOut = t * length;
    const archY = Math.sin(t * Math.PI * 0.72) * 1.38 - t * t * 1.82;
    // Pronounced V-fold across leaflet width so fronds catch directional coastal sunlight
    const foldY = -Math.abs(x) * 0.24 * (0.35 + t * 0.65);

    pos.setXYZ(i, x, archY + foldY, zOut);

    // Baked inner-crown ambient occlusion + subtle warm sunlit tip shift
    const ao = 0.54 + Math.pow(t, 0.7) * 0.52;
    colors[i * 3] = Math.min(1.08, ao * (0.94 + t * 0.12));
    colors[i * 3 + 1] = Math.min(1.08, ao * (0.98 + t * 0.08));
    colors[i * 3 + 2] = Math.min(1.0, ao * 0.88);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single merged BufferGeometry for a lush 20-frond multi-tiered coastal palm crown
 * (lower drooping mature ring, wide mid-tier sweeping fronds, ascending upper fronds & central spear)
 * so ALL palm crowns across the city render in 1 InstancedMesh draw call!
 */
function createMergedPalmCrownGeometry(): THREE.BufferGeometry {
  const baseFrond = createArchedFrondGeometry(4.45, 1.95);
  const parts: THREE.BufferGeometry[] = [];
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler();

  // Tier 1: 8 lower mature drooping fronds framing the wide coastal silhouette
  const lowerCount = 8;
  for (let f = 0; f < lowerCount; f++) {
    const g = baseFrond.clone();
    const jitter = ((f * 37) % 11 - 5) * 0.035;
    euler.set(0.32 + (f % 2) * 0.08, (f / lowerCount) * Math.PI * 2 + jitter, ((f % 3) - 1) * 0.08);
    quat.setFromEuler(euler);
    const sc = 0.96 + (f % 3) * 0.09;
    scale.set(sc, sc, sc);
    pos.set(0, -0.14, 0);
    mat.compose(pos, quat, scale);
    g.applyMatrix4(mat);
    parts.push(g);
  }
  // Tier 2: 7 sweeping mid-canopy fronds filling every angle
  const midCount = 7;
  for (let f = 0; f < midCount; f++) {
    const g = baseFrond.clone();
    euler.set(-0.08 + (f % 2) * 0.09, ((f + 0.35) / midCount) * Math.PI * 2, ((f % 2) - 0.5) * 0.1);
    quat.setFromEuler(euler);
    const sc = 0.90 + (f % 2) * 0.10;
    scale.set(sc, sc, sc);
    pos.set(0, 0.04, 0);
    mat.compose(pos, quat, scale);
    g.applyMatrix4(mat);
    parts.push(g);
  }
  // Tier 3: 4 ascending young upper fronds + 1 central vertical spear
  const upperCount = 4;
  for (let f = 0; f < upperCount; f++) {
    const g = baseFrond.clone();
    euler.set(-0.56, ((f + 0.5) / upperCount) * Math.PI * 2, 0);
    quat.setFromEuler(euler);
    scale.set(0.72, 0.76, 0.72);
    pos.set(0, 0.18, 0);
    mat.compose(pos, quat, scale);
    g.applyMatrix4(mat);
    parts.push(g);
  }
  const spear = baseFrond.clone();
  euler.set(-1.12, 0.4, 0);
  quat.setFromEuler(euler);
  scale.set(0.42, 0.56, 0.52);
  pos.set(0, 0.25, 0);
  mat.compose(pos, quat, scale);
  spear.applyMatrix4(mat);
  parts.push(spear);

  baseFrond.dispose();
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Builds a realistic sculpted Miami Royal / Coconut palm trunk (14 radial segs, 20 height rings)
 * with flared root collar, subtle carved leaf-scar rings, smooth green upper crownshaft,
 * and a tucked cluster of 6 sculpted coconuts right beneath the crown!
 */
function createCanonicalPalmTrunkGeometry(): { geo: THREE.BufferGeometry; tipOffset: THREE.Vector3 } {
  const height = 10;
  const tipOffset = new THREE.Vector3(1.15, height, 0);
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, -0.35, 0),
    new THREE.Vector3(0.44, height * 0.52, 0.12),
    tipOffset,
  );
  const tubeSegs = 20;
  const radialSegs = 12;
  const trunkGeo = new THREE.TubeGeometry(curve, tubeSegs, 0.23, radialSegs, false);
  const posAttr = trunkGeo.attributes.position;
  const uvAttr = trunkGeo.attributes.uv;
  // TubeGeometry maps U along height & V around circumference; swap so horizontal leaf-scar rings wrap around trunk!
  for (let i = 0; i < uvAttr.count; i++) {
    const u = uvAttr.getX(i);
    const v = uvAttr.getY(i);
    uvAttr.setXY(i, v, u);
  }
  const colors = new Float32Array(posAttr.count * 3);

  for (let i = 0; i <= tubeSegs; i++) {
    const t = i / tubeSegs;
    const center = curve.getPointAt(t);
    // Basal root flare + classic gentle Royal Palm mid-trunk swell + subtle ringed scar ridges + emerald crownshaft!
    const rootFlare = t < 0.1 ? (0.1 - t) * 3.4 : 0;
    const royalSwell = Math.sin(t * Math.PI) * 0.14;
    const ringRidge = t < 0.84 ? Math.sin(t * Math.PI * 36) * 0.035 : 0;
    const crownShaft = t > 0.85 ? 0.92 + Math.sin(((t - 0.85) / 0.15) * Math.PI) * 0.12 : 1.0;
    const scaleR = (1.38 - t * 0.56 + royalSwell + ringRidge) * (1 + rootFlare) * crownShaft;

    for (let j = 0; j <= radialSegs; j++) {
      const idx = i * (radialSegs + 1) + j;
      posAttr.setXYZ(
        idx,
        center.x + (posAttr.getX(idx) - center.x) * scaleR,
        center.y + (posAttr.getY(idx) - center.y) * scaleR,
        center.z + (posAttr.getZ(idx) - center.z) * scaleR,
      );
      if (t >= 0.85) {
        // Glossy emerald-olive Royal Palm crownshaft right below the fronds!
        const gFade = Math.min(1, (t - 0.85) / 0.05);
        colors[idx * 3] = 0.86 * (1 - gFade) + 0.34 * gFade;
        colors[idx * 3 + 1] = 0.84 * (1 - gFade) + 0.58 * gFade;
        colors[idx * 3 + 2] = 0.78 * (1 - gFade) + 0.24 * gFade;
      } else {
        // Subtle ground-contact root darkening -> sun-bleached silvery coastal grey trunk
        const baseAo = t < 0.12 ? 0.68 + (t / 0.12) * 0.32 : 1.0;
        colors[idx * 3] = 0.94 * baseAo;
        colors[idx * 3 + 1] = 0.92 * baseAo;
        colors[idx * 3 + 2] = 0.88 * baseAo;
      }
    }
  }
  trunkGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  trunkGeo.computeVertexNormals();

  // Add 6 sculpted hanging coconuts tucked right under the crownshaft collar!
  const parts: THREE.BufferGeometry[] = [trunkGeo.index ? trunkGeo.toNonIndexed() : trunkGeo];
  if (trunkGeo.index) trunkGeo.dispose();
  const nutOrigin = curve.getPointAt(0.92);
  for (let c = 0; c < 6; c++) {
    const a = (c / 6) * Math.PI * 2 + 0.35;
    const nut = new THREE.SphereGeometry(0.145, 5, 3);
    nut.scale(0.92, 1.16, 0.92);
    nut.translate(
      nutOrigin.x + Math.cos(a) * 0.28,
      nutOrigin.y - 0.12 - (c % 2) * 0.12,
      nutOrigin.z + Math.sin(a) * 0.28,
    );
    const ni = nut.toNonIndexed();
    nut.dispose();
    const nCount = ni.attributes.position.count;
    const nc = new Float32Array(nCount * 3);
    const isGreen = c % 2 === 0;
    for (let k = 0; k < nCount; k++) {
      nc[k * 3] = isGreen ? 0.36 : 0.42;
      nc[k * 3 + 1] = isGreen ? 0.48 : 0.31;
      nc[k * 3 + 2] = isGreen ? 0.20 : 0.18;
    }
    ni.setAttribute('color', new THREE.BufferAttribute(nc, 3));
    parts.push(ni);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return { geo: merged, tipOffset };
}

function buildArchedCauseway(
  asphaltPbr: ReturnType<typeof createAsphaltPbrSet>,
  neonMaterials: THREE.MeshStandardMaterial[],
  bridge: { startX: number; endX: number; centerZ: number; halfWidth: number } = CAUSEWAY,
  neonHex = 0x3ef2ff,
): THREE.Group {
  const group = new THREE.Group();
  const segments = 26;
  const startX = bridge.startX;
  const endX = bridge.endX;
  const segLen = (endX - startX) / segments;

  const deckTex = asphaltPbr.map.clone();
  deckTex.needsUpdate = true;
  deckTex.repeat.set(1, 0.7);
  deckTex.rotation = Math.PI * 0.5;
  deckTex.center.set(0.5, 0.5);

  const deckNorm = asphaltPbr.normalMap.clone();
  deckNorm.needsUpdate = true;
  deckNorm.repeat.set(1, 0.7);
  deckNorm.rotation = Math.PI * 0.5;
  deckNorm.center.set(0.5, 0.5);

  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    normalMap: deckNorm,
    roughness: 0.78,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xe6eaf2,
    roughness: 0.62,
  });
  const neonRailMat = new THREE.MeshStandardMaterial({
    color: neonHex,
    emissive: neonHex,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  neonMaterials.push(neonRailMat);

  // Merge all 26 bridge segments + rails + pillars + neon trims into 3 draw calls
  const slabGeos: THREE.BufferGeometry[] = [];
  const concreteGeos: THREE.BufferGeometry[] = [];
  const neonGeos: THREE.BufferGeometry[] = [];

  for (let i = 0; i < segments; i++) {
    const x0 = startX + i * segLen;
    const x1 = x0 + segLen;
    const xm = (x0 + x1) * 0.5;
    const y0 = getGroundHeight(x0, bridge.centerZ);
    const y1 = getGroundHeight(x1, bridge.centerZ);
    const ym = (y0 + y1) * 0.5;
    const slope = Math.atan2(y1 - y0, segLen);
    const hyp = Math.hypot(segLen, y1 - y0) + 0.16;

    const slabGeo = new THREE.BoxGeometry(hyp, 0.6, bridge.halfWidth * 2);
    slabGeo.rotateZ(slope);
    slabGeo.translate(xm, ym - 0.3, bridge.centerZ);
    slabGeos.push(slabGeo);

    for (const side of [-1, 1]) {
      const railGeo = new THREE.BoxGeometry(hyp, 0.85, 0.55);
      railGeo.rotateZ(slope);
      railGeo.translate(xm, ym + 0.35, bridge.centerZ + side * (bridge.halfWidth - 0.35));
      concreteGeos.push(railGeo);

      const trimGeo = new THREE.BoxGeometry(hyp, 0.12, 0.16);
      trimGeo.rotateZ(slope);
      trimGeo.translate(xm, ym + 0.82, bridge.centerZ + side * (bridge.halfWidth - 0.35));
      neonGeos.push(trimGeo);
    }

    if (i > 1 && i < segments - 2 && i % 4 === 0) {
      for (const side of [-5.8, 5.8]) {
        const pillarGeo = new THREE.CylinderGeometry(0.72, 0.98, ym + 5.5, 12);
        pillarGeo.translate(xm, (ym - 5.5) * 0.5, bridge.centerZ + side);
        concreteGeos.push(pillarGeo);
      }
    }
  }

  addMergedGroup(group, slabGeos, deckMat, false, true);
  addMergedGroup(group, concreteGeos, concreteMat);
  addMergedGroup(group, neonGeos, neonRailMat);

  return group;
}

function buildIslandLinkBridge(
  asphaltPbr: ReturnType<typeof createAsphaltPbrSet>,
  neonMaterials: THREE.MeshStandardMaterial[],
  bridgeSpec: { centerX: number; startZ: number; endZ: number; halfWidth: number } = ISLAND_LINK_BRIDGE,
  neonHex = 0xff6da3,
): THREE.Group {
  const group = new THREE.Group();
  const segments = 18;
  const startZ = bridgeSpec.startZ;
  const endZ = bridgeSpec.endZ;
  const segLen = (endZ - startZ) / segments;
  const cx = bridgeSpec.centerX;

  const deckMat = new THREE.MeshStandardMaterial({
    map: asphaltPbr.map,
    normalMap: asphaltPbr.normalMap,
    roughness: 0.78,
  });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xe6eaf2, roughness: 0.62 });
  const neonRailMat = new THREE.MeshStandardMaterial({
    color: neonHex,
    emissive: neonHex,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  neonMaterials.push(neonRailMat);

  const slabGeos: THREE.BufferGeometry[] = [];
  const concreteGeos: THREE.BufferGeometry[] = [];
  const neonGeos: THREE.BufferGeometry[] = [];

  for (let i = 0; i < segments; i++) {
    const z0 = startZ + i * segLen;
    const z1 = z0 + segLen;
    const zm = (z0 + z1) * 0.5;
    const y0 = getGroundHeight(cx, z0);
    const y1 = getGroundHeight(cx, z1);
    const ym = (y0 + y1) * 0.5;
    const slope = Math.atan2(y1 - y0, segLen);
    const hyp = Math.hypot(segLen, y1 - y0) + 0.16;

    const slabGeo = new THREE.BoxGeometry(bridgeSpec.halfWidth * 2, 0.55, hyp);
    slabGeo.rotateX(-slope);
    slabGeo.translate(cx, ym - 0.28, zm);
    slabGeos.push(slabGeo);

    for (const side of [-1, 1]) {
      const railGeo = new THREE.BoxGeometry(0.5, 0.8, hyp);
      railGeo.rotateX(-slope);
      railGeo.translate(cx + side * (bridgeSpec.halfWidth - 0.3), ym + 0.34, zm);
      concreteGeos.push(railGeo);

      const trimGeo = new THREE.BoxGeometry(0.14, 0.12, hyp);
      trimGeo.rotateX(-slope);
      trimGeo.translate(cx + side * (bridgeSpec.halfWidth - 0.3), ym + 0.78, zm);
      neonGeos.push(trimGeo);
    }

    if (i > 1 && i < segments - 2 && i % 4 === 0) {
      for (const side of [-5.2, 5.2]) {
        const pillarGeo = new THREE.CylinderGeometry(0.65, 0.9, ym + 5.0, 10);
        pillarGeo.translate(cx + side, (ym - 5.0) * 0.5, zm);
        concreteGeos.push(pillarGeo);
      }
    }
  }

  addMergedGroup(group, slabGeos, deckMat, false, true);
  addMergedGroup(group, concreteGeos, concreteMat);
  addMergedGroup(group, neonGeos, neonRailMat);
  return group;
}

interface BuiltBuildingLod {
  spec: BuildingSpec;
  group: THREE.Group;
  detailGroup: THREE.Group;
  detailMeshes?: THREE.Mesh[];
  detailVisible: boolean;
  shadowMeshes: THREE.Mesh[];
  shadowVisible: boolean;
  visible?: boolean;
  isInstancedKit?: boolean;
  x: number;
  z: number;
  maxDistSq: number;
  isShowcase: boolean;
}

interface BuildingInstEntry {
  lodIdx: number;
  matrix: THREE.Matrix4;
  color?: THREE.Color;
  /** Height of this stacked kit segment above the building base (feeds facade weathering). */
  segBase?: number;
}

interface BuildingInstBatch {
  inst: THREE.InstancedMesh;
  weatherBase?: THREE.InstancedBufferAttribute;
  entries: BuildingInstEntry[];
  isCloseDetail: boolean;
  isPrimaryShell: boolean;
  hasColors: boolean;
}

interface SharedBuildingMaterials {
  accentCache: Map<number, THREE.MeshStandardMaterial>;
  neonCache: Map<number, THREE.MeshStandardMaterial>;
  resortSlabMat: THREE.MeshStandardMaterial;
  villaRoofMat: THREE.MeshStandardMaterial;
  villaMidSlabMat: THREE.MeshStandardMaterial;
  villaPoolMat: THREE.MeshPhysicalMaterial;
  roofMembraneMat: THREE.MeshStandardMaterial;
  terracottaTileMat: THREE.MeshStandardMaterial;
  stuccoTrimMat: THREE.MeshStandardMaterial;
  darkMetalMat: THREE.MeshStandardMaterial;
  cedarWoodMat: THREE.MeshStandardMaterial;
  storefrontMat: THREE.MeshStandardMaterial;
  balconyGlassMat: THREE.MeshPhysicalMaterial;
}

function pushMergedBox(
  list: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx !== 0) g.rotateX(rx);
  g.translate(x, y, z);
  list.push(g);
}

function addMergedGroup(
  parent: THREE.Group,
  geos: THREE.BufferGeometry[],
  mat: THREE.Material,
  castShadow = false,
  receiveShadow = false,
): THREE.Mesh | null {
  if (geos.length === 0) return null;
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (geos.length > 1) {
    for (const g of geos) g.dispose();
  }
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, mat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

function scaleGeoUvs(geo: THREE.BufferGeometry, rx: number, ry: number): void {
  if (rx === 1 && ry === 1) return;
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * rx, uv.getY(i) * ry);
  }
}

function buildBuildingMesh(
  b: BuildingSpec,
  facadeCache: Map<string, THREE.MeshStandardMaterial>,
  neonMaterials: THREE.MeshStandardMaterial[],
  windowMaterials: THREE.MeshStandardMaterial[],
  lobbyGlassMat: THREE.MeshPhysicalMaterial,
  hvacMat: THREE.MeshStandardMaterial,
  shared: SharedBuildingMaterials,
  lightweightFallback = true,
): { group: THREE.Group; detailGroup: THREE.Group; shadowMeshes: THREE.Mesh[] } {
  const group = new THREE.Group();
  group.position.set(b.x, b.baseY, b.z);
  const detailGroup = new THREE.Group();
  group.add(detailGroup);
  const shadowMeshes: THREE.Mesh[] = [];

  // Deterministic building seed for architectural variety (massing, rooftop mechanical layout, crowns)
  let bSeed = 0;
  for (let i = 0; i < b.id.length; i++) {
    bSeed = (bSeed * 31 + b.id.charCodeAt(i)) | 0;
  }
  bSeed = Math.abs(bSeed + Math.round(b.x * 7 + b.z * 13));

  // Shared 1:1 PBR facade materials (metric UV scaling happens per-face in createMetricBuildingBox -> zero stretch!)
  const metric = FACADE_TILE_METRICS[b.style];
  const key = `${b.style}-${b.wallColor}`;

  // Special Landmark: Circular Ribbed Sol Coast Stadium / Arena!
  if (b.style === 'stadium') {
    const outerR = b.width * 0.48;
    const bowlMat = shared.stuccoTrimMat;
    const darkMat = shared.darkMetalMat;
    const neonCyan = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00f0ff,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    const neonPink = new THREE.MeshStandardMaterial({
      color: 0xff2e93,
      emissive: 0xff2e93,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    neonMaterials.push(neonCyan, neonPink);

    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR * 1.04, outerR * 0.92, b.height * 0.72, 32),
      bowlMat,
    );
    bowl.position.y = b.height * 0.36;
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    group.add(bowl);
    shadowMeshes.push(bowl);

    // Textured ground-level ticket & entry concourse ring + upper panoramic club glass band
    const baseConcourse = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR * 0.96, outerR * 0.95, 4.2, 32),
      shared.storefrontMat,
    );
    baseConcourse.position.y = 2.1;
    group.add(baseConcourse);

    const concourse = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR * 1.055, outerR * 0.99, 3.8, 32),
      lobbyGlassMat,
    );
    concourse.position.y = 8.4;
    detailGroup.add(concourse);

    // Cantilevered halo roof canopy + dark structural oculus truss ring + slender neon arena crown
    const roofRim = new THREE.Mesh(new THREE.TorusGeometry(outerR * 0.94, 2.2, 12, 36), bowlMat);
    roofRim.rotation.x = Math.PI * 0.5;
    roofRim.position.y = b.height * 0.78;
    roofRim.castShadow = true;
    group.add(roofRim);
    shadowMeshes.push(roofRim);

    const oculusTruss = new THREE.Mesh(new THREE.TorusGeometry(outerR * 0.68, 0.7, 10, 32), darkMat);
    oculusTruss.rotation.x = Math.PI * 0.5;
    oculusTruss.position.y = b.height * 0.91;
    group.add(oculusTruss);

    const innerDome = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR * 0.68, outerR * 0.94, 3.6, 32),
      shared.roofMembraneMat,
    );
    innerDome.position.y = b.height * 0.85;
    group.add(innerDome);

    const crownGlow = new THREE.Mesh(new THREE.TorusGeometry(outerR * 1.045, 0.22, 8, 40), neonCyan);
    crownGlow.rotation.x = Math.PI * 0.5;
    crownGlow.position.y = b.height * 0.78;
    group.add(crownGlow);

    const lowerGlow = new THREE.Mesh(new THREE.TorusGeometry(outerR * 1.025, 0.16, 8, 40), neonPink);
    lowerGlow.rotation.x = Math.PI * 0.5;
    lowerGlow.position.y = 6.3;
    detailGroup.add(lowerGlow);

    // 24 sculptural radial exterior buttress ribs merged into 1 draw call!
    const ribGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      const g = new THREE.BoxGeometry(0.68, b.height * 0.78, 1.9);
      g.rotateY(-ang);
      g.translate(Math.cos(ang) * outerR * 1.01, b.height * 0.39, Math.sin(ang) * outerR * 1.01);
      ribGeos.push(g);
    }
    addMergedGroup(detailGroup, ribGeos, bowlMat);

    return { group, detailGroup, shadowMeshes };
  }

  let wallMat = facadeCache.get(key);
  if (!wallMat) {
    if (lightweightFallback && b.style !== 'pavilion') {
      // Lightweight placeholder material replaced by 3D GLB building kits before Frame 1
      // (avoids allocating ~100 unused 1024x1024 procedural canvas textures = ~400 MB RAM on iPhone Safari!)
      wallMat = new THREE.MeshStandardMaterial({
        color: b.wallColor,
        roughness: 0.85,
        metalness: b.style === 'skyscraper' ? 0.35 : 0.05,
      });
    } else if (b.style === 'villa' || b.style === 'pavilion') {
      const stPbr = createStuccoPbr(b.wallColor);
      wallMat = new THREE.MeshStandardMaterial({
        map: stPbr.map,
        normalMap: stPbr.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: stPbr.roughnessMap,
        roughness: 1.0,
        metalness: 0.04,
      });
    } else {
      const pbr = createBuildingFacadePbr(b.wallColor, b.style, 1, 1);
      wallMat = new THREE.MeshStandardMaterial({
        map: pbr.map,
        normalMap: pbr.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: pbr.roughnessMap,
        roughness: 1.0,
        metalness: b.style === 'skyscraper' ? 0.5 : b.style === 'resort-tower' ? 0.3 : 0.1,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: pbr.emissiveMap,
        emissiveIntensity: 0.25,
        envMapIntensity: b.style === 'skyscraper' || b.style === 'resort-tower' ? 1.5 : 1.05,
      });
      windowMaterials.push(wallMat);
    }
    facadeCache.set(key, wallMat);
  }

  let accentMat = shared.accentCache.get(b.accentColor);
  if (!accentMat) {
    accentMat = new THREE.MeshStandardMaterial({
      color: b.accentColor,
      roughness: 0.56,
      metalness: 0.14,
    });
    shared.accentCache.set(b.accentColor, accentMat);
  }

  // Batched close-up detail geometry lists (keeps every building to just a handful of draw calls!)
  const accentDetailGeos: THREE.BufferGeometry[] = [];
  const glassDetailGeos: THREE.BufferGeometry[] = [];
  const hvacDetailGeos: THREE.BufferGeometry[] = [];
  const slabDetailGeos: THREE.BufferGeometry[] = [];
  const trimDetailGeos: THREE.BufferGeometry[] = [];
  const darkMetalDetailGeos: THREE.BufferGeometry[] = [];
  const cedarDetailGeos: THREE.BufferGeometry[] = [];
  const neonDetailGeos: THREE.BufferGeometry[] = [];
  const towerMats: THREE.Material[] = [wallMat, shared.roofMembraneMat];

  // Solid architectural concrete foundation plinth below y = 0 so buildings on sloped Sunset Hills &
  // Coconut Grove blocks embed cleanly into rolling terrain with ZERO floating downhill corners!
  if (b.style !== 'pavilion') {
    const plinthH = 4.6;
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(b.width + 0.08, plinthH, b.depth + 0.08),
      hvacMat,
    );
    plinth.position.y = -plinthH * 0.5 + 0.05;
    plinth.receiveShadow = true;
    group.add(plinth);
  }

  // Main tower volume with exact world-metric UVs & dedicated roof membrane + realistic ground-floor storefronts!
  if (b.style === 'villa') {
    const lowerH = b.height * 0.52;
    const mainMesh = new THREE.Mesh(
      createMetricStorefrontBox(b.width - 0.16, lowerH, b.depth - 0.16, 12.0),
      [shared.storefrontMat, shared.roofMembraneMat],
    );
    mainMesh.position.y = lowerH * 0.5;
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);
    shadowMeshes.push(mainMesh);
  } else if (b.style === 'pavilion') {
    const mainMesh = new THREE.Mesh(
      createMetricBuildingBox(b.width, b.height, b.depth, metric.tileW, metric.tileH),
      towerMats,
    );
    mainMesh.position.y = b.height * 0.5;
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);
    shadowMeshes.push(mainMesh);
  } else {
    const lobbyH = Math.min(3.8, b.height * 0.42);
    const upperH = Math.max(1.0, b.height - lobbyH);
    const mainMesh = new THREE.Mesh(
      createMetricBuildingBox(b.width, upperH, b.depth, metric.tileW, metric.tileH),
      towerMats,
    );
    mainMesh.position.y = lobbyH + upperH * 0.5;
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);
    shadowMeshes.push(mainMesh);

    // Realistic street-level commercial/hotel storefront podium (stone kick-plate, mullions, entry doors, warm interior!)
    const storefrontMesh = new THREE.Mesh(
      createMetricStorefrontBox(b.width - 0.06, lobbyH, b.depth - 0.06, 16.0),
      [shared.storefrontMat, shared.roofMembraneMat],
    );
    storefrontMesh.position.y = lobbyH * 0.5;
    storefrontMesh.receiveShadow = true;
    group.add(storefrontMesh);

    // 3D ground-floor structural piers, pilasters, belt cornice & entrance canopies (batched into detailGroup!)
    const hasCanopy = b.style !== 'warehouse-mural';
    appendStreetLevelStorefrontDetails(
      b.width,
      b.depth,
      lobbyH,
      trimDetailGeos,
      darkMetalDetailGeos,
      accentDetailGeos,
      hasCanopy,
    );
  }

  if (b.style === 'art-deco') {
    // Authentic South Beach Miami Art Deco (3 varied silhouettes instead of identical clones!)
    const decoVariant = bSeed % 3;
    if (decoVariant === 0) {
      // Classic stepped Ocean Drive central ziggurat pediment + vertical Deco speed-fins
      const pedW = b.width * 0.44;
      const pedD = b.depth * 0.62;
      const pedH = 3.2;
      const pedMesh = new THREE.Mesh(
        createMetricBuildingBox(pedW, pedH, pedD, 7.5, 7.5),
        [shared.stuccoTrimMat, shared.roofMembraneMat],
      );
      pedMesh.position.y = b.height + pedH * 0.5;
      pedMesh.castShadow = true;
      group.add(pedMesh);
      shadowMeshes.push(pedMesh);

      // Stepped side wing shoulders + triple vertical speed-fins on front/back faces
      pushMergedBox(trimDetailGeos, b.width * 0.72, 1.4, b.depth * 0.76, 0, b.height + 0.7, 0);
      for (const fOff of [-0.9, 0, 0.9]) {
        pushMergedBox(trimDetailGeos, 0.24, b.height * 0.68, 0.34, fOff, b.height * 0.66, b.depth * 0.5 + 0.14);
        pushMergedBox(trimDetailGeos, 0.24, b.height * 0.68, 0.34, fOff, b.height * 0.66, -b.depth * 0.5 - 0.14);
        pushMergedBox(trimDetailGeos, 0.34, b.height * 0.68, 0.24, b.width * 0.5 + 0.14, b.height * 0.66, fOff);
        pushMergedBox(trimDetailGeos, 0.34, b.height * 0.68, 0.24, -b.width * 0.5 - 0.14, b.height * 0.66, fOff);
      }
    } else if (decoVariant === 1) {
      // Streamline Moderne curved corner turret + horizontal Deco speed-bands
      const drumRadius = Math.min(b.width, b.depth) * 0.22;
      const cornerSignX = (bSeed & 4) !== 0 ? 1 : -1;
      const cornerSignZ = (bSeed & 8) !== 0 ? 1 : -1;
      const cornerDrum = new THREE.Mesh(
        new THREE.CylinderGeometry(drumRadius, drumRadius, b.height + 2.0, 16),
        shared.stuccoTrimMat,
      );
      cornerDrum.position.set(cornerSignX * b.width * 0.44, (b.height + 2.0) * 0.5, cornerSignZ * b.depth * 0.44);
      cornerDrum.castShadow = true;
      group.add(cornerDrum);
      shadowMeshes.push(cornerDrum);

      // Dark horizontal wraparound porthole/ribbon bands on curved turret
      for (let ty = 5.4; ty < b.height + 0.8; ty += 3.6) {
        pushMergedBox(
          darkMetalDetailGeos,
          drumRadius * 2.04,
          0.32,
          drumRadius * 2.04,
          cornerSignX * b.width * 0.44,
          ty,
          cornerSignZ * b.depth * 0.44,
        );
      }
      pushMergedBox(trimDetailGeos, b.width * 0.68, 2.1, b.depth * 0.68, 0, b.height + 1.05, 0);
    } else {
      // Tripartite symmetrical Art Deco boutique hotel with grounded corner piers & recessed crown
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          pushMergedBox(
            trimDetailGeos,
            1.1,
            b.height + 5.2,
            1.1,
            sx * (b.width * 0.5 - 0.28),
            (b.height + 1.6 - 3.6) * 0.5,
            sz * (b.depth * 0.5 - 0.28),
          );
        }
      }
      pushMergedBox(trimDetailGeos, b.width * 0.54, 2.2, b.depth * 0.54, 0, b.height + 1.1, 0);
    }

    // Authentic South Beach cream-stucco horizontal eyebrow sunshades (attached cleanly to facade — zero floating rails!)
    for (let ey = 4.2; ey < b.height - 1.2; ey += 3.6) {
      pushMergedBox(trimDetailGeos, b.width + 0.56, 0.22, b.depth + 0.56, 0, ey, 0);
      pushMergedBox(accentDetailGeos, b.width + 0.6, 0.06, b.depth + 0.6, 0, ey + 0.12, 0);
    }
  } else if (b.style === 'skyscraper') {
    // Miami / Brickell high-rise archetypes with structural fins, mechanical bands & varied crowns!
    // Tall towers (>=165m) take the two signature Miami silhouettes: Panorama-style
    // stepped lantern crown (4) and One Thousand Museum-style diagrid exoskeleton (5).
    let skyVariant = bSeed % 4;
    if (b.height >= 165) skyVariant = 4 + (bSeed % 2);
    else if (b.height >= 110 && bSeed % 3 === 0) skyVariant = 4;

    // Extruded vertical architectural corner columns anchored below y = 0 (breaks box flatness & never floats!)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushMergedBox(
          darkMetalDetailGeos,
          0.62,
          b.height + 3.6,
          0.62,
          sx * (b.width * 0.5 + 0.06),
          (b.height - 3.6) * 0.5,
          sz * (b.depth * 0.5 + 0.06),
        );
      }
    }
    // Recessed dark mechanical louver floor bands on tall high-rises (stacked on supertalls)
    const mechBands = b.height > 140 ? [0.42, 0.72] : b.height > 48 ? [0.56] : [];
    for (const mf of mechBands) {
      const mechY = Math.round((b.height * mf) / 3.7) * 3.7;
      pushMergedBox(darkMetalDetailGeos, b.width + 0.18, 2.6, b.depth + 0.18, 0, mechY, 0);
    }

    let crownTopY = b.height;
    let crownW = b.width;
    let crownD = b.depth;

    if (skyVariant === 0) {
      // Archetype 0: Stepped Miami Financial Tower with double setbacks + illuminated glass crown + twin spires
      const tier1H = b.height * 0.16;
      const tier1W = b.width * 0.78;
      const tier1D = b.depth * 0.78;
      const tier1 = new THREE.Mesh(
        createMetricBuildingBox(tier1W, tier1H, tier1D, metric.tileW, metric.tileH),
        towerMats,
      );
      tier1.position.y = b.height + tier1H * 0.5;
      tier1.castShadow = true;
      group.add(tier1);
      shadowMeshes.push(tier1);

      const tier2H = Math.max(4.5, b.height * 0.1);
      const tier2W = b.width * 0.52;
      const tier2D = b.depth * 0.52;
      const tier2 = new THREE.Mesh(
        createMetricBuildingBox(tier2W, tier2H, tier2D, metric.tileW, metric.tileH),
        towerMats,
      );
      tier2.position.y = b.height + tier1H + tier2H * 0.5;
      group.add(tier2);

      crownTopY = b.height + tier1H + tier2H;
      crownW = tier2W;
      crownD = tier2D;

      // Twin tapered architectural communications spires
      for (const sx of [-1, 1]) {
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.28, 12, 8), shared.darkMetalMat);
        spire.position.set(sx * tier2W * 0.22, crownTopY + 6.0, 0);
        group.add(spire);
      }
    } else if (skyVariant === 1) {
      // Archetype 1: Slanted Brickell Glass-Wedge Crown Tower (iconic Miami diagonal roofline!)
      const crownH = clamp(b.height * 0.2, 6.5, 14.0);
      const slanted = new THREE.Mesh(
        createSlantedCrownGeometry(b.width * 0.94, crownH, b.depth * 0.94, metric.tileW, metric.tileH, (bSeed & 4) !== 0),
        towerMats,
      );
      slanted.position.y = b.height;
      slanted.castShadow = true;
      group.add(slanted);
      shadowMeshes.push(slanted);

      // Sloped steel crown trim rails
      pushMergedBox(darkMetalDetailGeos, b.width + 0.3, 0.45, b.depth + 0.3, 0, b.height + 0.15, 0);
      crownTopY = b.height;
      crownW = 0; // Slanted roof doesn't use flat parapet on top
    } else if (skyVariant === 2) {
      // Archetype 2: Asymmetric Cantilevered Modernist Tower with Sky-Terrace Deck!
      const upperH = b.height * 0.22;
      const upperW = b.width * 0.68;
      const upperD = b.depth * 0.72;
      const offX = (b.width - upperW) * 0.42 * ((bSeed & 4) !== 0 ? 1 : -1);
      const upper = new THREE.Mesh(
        createMetricBuildingBox(upperW, upperH, upperD, metric.tileW, metric.tileH),
        towerMats,
      );
      upper.position.set(offX, b.height + upperH * 0.5, 0);
      upper.castShadow = true;
      group.add(upper);
      shadowMeshes.push(upper);

      // Hollow 4-sided glass sky-terrace parapet around lower roof deck (no solid glass lid!)
      pushHollowPerimeterRailing(glassDetailGeos, b.width - 0.4, b.depth - 0.4, 1.2, 0.1, b.height + 0.6);
      pushHollowPerimeterRailing(darkMetalDetailGeos, b.width - 0.36, b.depth - 0.36, 0.08, 0.12, b.height + 1.22);
      crownTopY = b.height + upperH;
      crownW = upperW;
      crownD = upperD;
      pushMergedBox(hvacDetailGeos, upperW * 0.44, 2.8, upperD * 0.44, offX, crownTopY + 1.4, 0);
      pushMergedBox(darkMetalDetailGeos, upperW + 0.2, 0.55, upperD + 0.2, offX, crownTopY + 0.25, 0);
      crownW = 0; // Handled offset crown mechanicals directly
    } else if (skyVariant === 3) {
      // Archetype 3: Ribbed Neo-Deco Limestone/Glass Skyline Tower + Central Spire
      const ribStep = Math.max(3.6, b.width / 4);
      for (let rx = -b.width * 0.5 + ribStep; rx < b.width * 0.5 - 0.8; rx += ribStep) {
        pushMergedBox(trimDetailGeos, 0.38, b.height - 3.8, 0.32, rx, 3.8 + (b.height - 3.8) * 0.5, b.depth * 0.5 + 0.08);
        pushMergedBox(trimDetailGeos, 0.38, b.height - 3.8, 0.32, rx, 3.8 + (b.height - 3.8) * 0.5, -b.depth * 0.5 - 0.08);
      }
      const stepH = b.height * 0.14;
      const stepW = b.width * 0.72;
      const stepD = b.depth * 0.72;
      const setback = new THREE.Mesh(
        createMetricBuildingBox(stepW, stepH, stepD, metric.tileW, metric.tileH),
        towerMats,
      );
      setback.position.y = b.height + stepH * 0.5;
      group.add(setback);
      crownTopY = b.height + stepH;
      crownW = stepW;
      crownD = stepD;

      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.38, 13, 8), shared.stuccoTrimMat);
      spire.position.y = crownTopY + 6.5;
      group.add(spire);
    } else if (skyVariant === 4) {
      // Archetype 4: Panorama Tower-inspired supertall — triple wedding-cake setbacks,
      // glowing glass lantern crown with Paramount-style ring + orb, and a spirelet.
      const tiers: Array<[number, number]> = [
        [0.66, 0.13],
        [0.52, 0.11],
        [0.4, 0.09],
      ];
      let ty = b.height;
      let lastW = b.width;
      let lastD = b.depth;
      for (const [wf, hf] of tiers) {
        const th = b.height * hf;
        const tw = b.width * wf;
        const td = b.depth * wf;
        const tier = new THREE.Mesh(
          createMetricBuildingBox(tw, th, td, metric.tileW, metric.tileH),
          towerMats,
        );
        tier.position.y = ty + th * 0.5;
        tier.castShadow = true;
        group.add(tier);
        shadowMeshes.push(tier);
        ty += th;
        lastW = tw;
        lastD = td;
      }
      const lanternH = Math.max(5, b.height * 0.045);
      const lantern = new THREE.Mesh(
        new THREE.BoxGeometry(lastW * 0.62, lanternH, lastD * 0.62),
        towerMats,
      );
      lantern.position.y = ty + lanternH * 0.5;
      lantern.castShadow = true;
      group.add(lantern);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(lastW * 0.26, 0.85, 10, 28),
        shared.stuccoTrimMat,
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = ty + lanternH * 0.55;
      group.add(ring);
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(lastW * 0.15, 14, 10),
        shared.darkMetalMat,
      );
      orb.position.y = ty + lanternH * 0.55;
      group.add(orb);
      const spirelet = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.3, 11, 8), shared.darkMetalMat);
      spirelet.position.y = ty + lanternH + 5.5;
      group.add(spirelet);
      crownTopY = ty + lanternH;
      crownW = lastW * 0.62;
      crownD = lastD * 0.62;
    } else {
      // Archetype 5: One Thousand Museum-inspired exoskeleton — white diagrid lattice
      // (X-braces + ring beams) flowing over a flared podium, helipad crown.
      const podium = new THREE.Mesh(
        createMetricBuildingBox(b.width * 1.14, 7, b.depth * 1.14, metric.tileW, metric.tileH),
        towerMats,
      );
      podium.position.y = 3.5;
      podium.castShadow = true;
      group.add(podium);
      shadowMeshes.push(podium);
      const bayW = 14;
      const bandH = 16;
      const diagLen = Math.hypot(bayW, bandH);
      const ang = Math.atan2(bandH, bayW);
      const diagGeo = (
        len: number, wdt: number, dep: number, rz: number, rx: number,
        x: number, y: number, z: number,
      ): void => {
        const g = new THREE.BoxGeometry(len, wdt, dep);
        if (rz !== 0) g.rotateZ(rz);
        if (rx !== 0) g.rotateX(rx);
        g.translate(x, y, z);
        trimDetailGeos.push(g);
      };
      for (let y0 = 7; y0 + bandH <= b.height + 1; y0 += bandH) {
        const yc = y0 + bandH / 2;
        pushMergedBox(trimDetailGeos, b.width + 1.3, 1.4, b.depth + 1.3, 0, y0, 0);
        for (let bx = -b.width / 2 + bayW / 2; bx < b.width / 2 - 2; bx += bayW) {
          const cx = bx + bayW / 2;
          diagGeo(diagLen, 1.5, 0.8, ang, 0, cx, yc, b.depth / 2 + 0.45);
          diagGeo(diagLen, 1.5, 0.8, -ang, 0, cx, yc, b.depth / 2 + 0.45);
          diagGeo(diagLen, 1.5, 0.8, -ang, 0, cx, yc, -b.depth / 2 - 0.45);
          diagGeo(diagLen, 1.5, 0.8, ang, 0, cx, yc, -b.depth / 2 - 0.45);
        }
        for (let bz = -b.depth / 2 + bayW / 2; bz < b.depth / 2 - 2; bz += bayW) {
          const cz = bz + bayW / 2;
          diagGeo(0.8, 1.5, diagLen, 0, ang, b.width / 2 + 0.45, yc, cz);
          diagGeo(0.8, 1.5, diagLen, 0, -ang, b.width / 2 + 0.45, yc, cz);
          diagGeo(0.8, 1.5, diagLen, 0, -ang, -b.width / 2 - 0.45, yc, cz);
          diagGeo(0.8, 1.5, diagLen, 0, ang, -b.width / 2 - 0.45, yc, cz);
        }
      }
      const padR = Math.min(b.width, b.depth) * 0.3;
      const helipad = new THREE.Mesh(
        new THREE.CylinderGeometry(padR, padR, 0.18, 24),
        shared.darkMetalMat,
      );
      helipad.position.y = b.height + 0.12;
      group.add(helipad);
      crownTopY = b.height;
      crownW = b.width;
      crownD = b.depth;
    }

    if (crownW > 0) {
      appendRooftopParapetAndMechanicals(
        crownW,
        crownD,
        crownTopY,
        bSeed,
        darkMetalDetailGeos,
        hvacDetailGeos,
        darkMetalDetailGeos,
        { parapetH: 1.25, includeBulkhead: true, includeUnits: true },
      );
    }
  } else if (b.style === 'villa') {
    // Authentic luxury Miami Modernist Coastal Villa: grounded stucco piers framing panoramic glass,
    // warm cedar soffits & privacy louvers, hollow glass balcony railings (ZERO floating exterior patios!)
    const lowerH = b.height * 0.52;
    const upperH = b.height * 0.44;
    const upperW = b.width * 0.82;
    const upperD = b.depth * 0.8;

    // Grounded corner stucco shear walls extending deep below y = 0 (never float on sloped Sunset Hills!)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushMergedBox(
          trimDetailGeos,
          1.8,
          lowerH + 3.6,
          1.8,
          sx * (b.width * 0.5 - 0.82),
          (lowerH - 3.6) * 0.5,
          sz * (b.depth * 0.5 - 0.82),
        );
      }
    }

    // Cantilevered mid-floor terrace slab + warm cedar soffit + hollow 4-sided glass terrace railing & handrail!
    const terraceW = b.width + 1.4;
    const terraceD = b.depth + 1.4;
    const midSlab = new THREE.Mesh(
      new THREE.BoxGeometry(terraceW, 0.36, terraceD),
      shared.villaMidSlabMat,
    );
    midSlab.position.y = lowerH;
    midSlab.castShadow = true;
    group.add(midSlab);
    pushMergedBox(cedarDetailGeos, terraceW - 0.25, 0.1, terraceD - 0.25, 0, lowerH - 0.22, 0);
    pushHollowPerimeterRailing(glassDetailGeos, terraceW - 0.14, terraceD - 0.14, 0.96, 0.08, lowerH + 0.66);
    pushHollowPerimeterRailing(darkMetalDetailGeos, terraceW - 0.12, terraceD - 0.12, 0.06, 0.1, lowerH + 1.16);

    // Upper luxury suite volume (panoramic glazing + textured stucco wing walls + vertical cedar louver screen)
    const upperSuite = new THREE.Mesh(
      createMetricStorefrontBox(upperW, upperH, upperD, 12.0),
      [shared.storefrontMat, shared.roofMembraneMat],
    );
    upperSuite.position.y = lowerH + upperH * 0.5 + 0.18;
    upperSuite.castShadow = true;
    group.add(upperSuite);
    shadowMeshes.push(upperSuite);

    pushMergedBox(trimDetailGeos, 0.65, upperH + 0.12, upperD * 0.64, -upperW * 0.5 - 0.22, lowerH + upperH * 0.5 + 0.18, 0);
    pushMergedBox(trimDetailGeos, upperW * 0.46, upperH + 0.12, 0.55, upperW * 0.24, lowerH + upperH * 0.5 + 0.18, -upperD * 0.5 - 0.2);
    for (let s = 0; s < 7; s++) {
      const lx = upperW * 0.12 + s * 0.42;
      if (lx < upperW * 0.5 - 0.2) {
        pushMergedBox(cedarDetailGeos, 0.1, upperH, 0.26, lx, lowerH + upperH * 0.5 + 0.18, upperD * 0.5 + 0.18);
      }
    }

    // Overhanging flat roof canopy with warm cedar soffit + low rooftop coping parapet
    const roofW = b.width + 1.8;
    const roofD = b.depth + 1.8;
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(roofW, 0.48, roofD),
      shared.villaRoofMat,
    );
    roof.position.y = b.height + 0.24;
    roof.castShadow = true;
    group.add(roof);
    shadowMeshes.push(roof);
    pushMergedBox(cedarDetailGeos, roofW - 0.3, 0.1, roofD - 0.3, 0, b.height - 0.04, 0);
    pushHollowPerimeterRailing(darkMetalDetailGeos, roofW, roofD, 0.28, 0.24, b.height + 0.6);
  } else if (b.style === 'warehouse-mural') {
    // Wynwood Arts District industrial gallery warehouse: grounded concrete pilasters, steel roll-up doors & sawtooth skylights!
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushMergedBox(
          trimDetailGeos,
          0.72,
          b.height + 4.0,
          0.72,
          sx * (b.width * 0.5 + 0.04),
          (b.height - 3.2) * 0.5,
          sz * (b.depth * 0.5 + 0.04),
        );
      }
    }
    // Industrial dark-metal corrugated roll-up gallery loading doors flush against street facades
    const doorW = Math.min(4.6, b.width * 0.34);
    const doorH = 3.2;
    for (const zSign of [-1, 1]) {
      pushMergedBox(darkMetalDetailGeos, doorW + 0.34, doorH + 0.24, 0.18, 0, doorH * 0.5, zSign * (b.depth * 0.5 + 0.05));
      for (let ry = 0.55; ry < doorH - 0.2; ry += 0.52) {
        pushMergedBox(hvacDetailGeos, doorW - 0.1, 0.1, 0.24, 0, ry, zSign * (b.depth * 0.5 + 0.07));
      }
    }

    // Authentic industrial sawtooth skylight roof bays (sloped metal roof + vertical clerestory glazing!)
    const ridgeCount = Math.max(2, Math.round(b.depth / 8.5));
    const ridgeDepth = (b.depth - 1.4) / ridgeCount;
    for (let r = 0; r < ridgeCount; r++) {
      const rz = -(b.depth - 1.4) * 0.5 + (r + 0.5) * ridgeDepth;
      pushMergedBox(hvacDetailGeos, b.width - 1.2, 0.35, ridgeDepth * 0.78, 0, b.height + 1.05, rz, 0.32);
      pushMergedBox(glassDetailGeos, b.width - 1.4, 1.15, 0.12, 0, b.height + 0.82, rz - ridgeDepth * 0.36);
      pushMergedBox(darkMetalDetailGeos, b.width - 1.1, 0.14, 0.22, 0, b.height + 1.45, rz - ridgeDepth * 0.36);
    }
  } else if (b.style === 'mediterranean') {
    // Authentic Coral Heights / Coral Gables Spanish Revival: overhanging hipped Spanish barrel-tile roof, stone quoins & Juliet balconies!
    const roofH = clamp(Math.min(b.width, b.depth) * 0.18, 2.6, 4.4);
    const hippedRoof = new THREE.Mesh(
      createHippedTileRoofGeometry(b.width, b.depth, roofH, 0.95, 4.2),
      shared.terracottaTileMat,
    );
    hippedRoof.position.y = b.height;
    hippedRoof.castShadow = true;
    hippedRoof.receiveShadow = true;
    group.add(hippedRoof);
    shadowMeshes.push(hippedRoof);

    // Carved limestone roof cornice frieze & grounded corner pilasters
    pushMergedBox(trimDetailGeos, b.width + 0.72, 0.4, b.depth + 0.72, 0, b.height - 0.16, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushMergedBox(
          trimDetailGeos,
          0.62,
          b.height + 3.6,
          0.62,
          sx * (b.width * 0.5 - 0.08),
          (b.height - 3.6) * 0.5,
          sz * (b.depth * 0.5 - 0.08),
        );
      }
    }

    // Projecting 3D wrought-iron Juliet balconies on upper story facades (well above street level!)
    if (b.height > 8.5) {
      const balY = 7.3;
      for (const side of [-1, 1]) {
        pushMergedBox(trimDetailGeos, b.width * 0.48, 0.22, 0.62, 0, balY, side * (b.depth * 0.5 + 0.28));
        pushMergedBox(darkMetalDetailGeos, b.width * 0.46, 0.88, 0.08, 0, balY + 0.52, side * (b.depth * 0.5 + 0.55));
        pushMergedBox(trimDetailGeos, 0.62, 0.22, b.depth * 0.48, side * (b.width * 0.5 + 0.28), balY, 0);
        pushMergedBox(darkMetalDetailGeos, 0.08, 0.88, b.depth * 0.46, side * (b.width * 0.5 + 0.55), balY + 0.52, 0);
      }
    }

    // Optional Coral Gables corner belvedere tower on taller Mediterranean buildings
    if (b.height > 12 && bSeed % 3 === 0) {
      const tw = Math.min(b.width, b.depth) * 0.34;
      const th = 3.2;
      const tx = b.width * 0.5 - tw * 0.5 - 0.4;
      const tz = b.depth * 0.5 - tw * 0.5 - 0.4;
      const turret = new THREE.Mesh(
        createMetricBuildingBox(tw, th, tw, metric.tileW, metric.tileH),
        [wallMat, shared.roofMembraneMat],
      );
      turret.position.set(tx, b.height + th * 0.5, tz);
      group.add(turret);
      const tRoof = new THREE.Mesh(
        createHippedTileRoofGeometry(tw, tw, 1.8, 0.55, 3.6),
        shared.terracottaTileMat,
      );
      tRoof.position.set(tx, b.height + th, tz);
      group.add(tRoof);
    }
  } else if (b.style === 'resort-tower') {
    // North Beach / Sunny Isles oceanfront luxury condo: sculpted wave balconies + hollow glass balustrades + rooftop pool deck!
    const storyStep = 3.6;
    for (let fy = 4.2; fy < b.height - 1.0; fy += storyStep) {
      const waveOff = Math.sin(fy * 0.36 + bSeed * 0.7) * 0.64;
      const slabW = b.width + 1.55 + waveOff;
      const slabD = b.depth + 1.55 - waveOff * 0.45;
      pushMergedBox(slabDetailGeos, slabW, 0.28, slabD, 0, fy, 0);
      // Hollow 4-sided tempered glass balcony guardrail & aluminum top handrail (NO solid glass lids!)
      pushHollowPerimeterRailing(glassDetailGeos, slabW - 0.14, slabD - 0.14, 0.94, 0.08, fy + 0.61);
      pushHollowPerimeterRailing(darkMetalDetailGeos, slabW - 0.1, slabD - 0.1, 0.06, 0.1, fy + 1.1);
    }

    // Vertical white architectural shear-wall fins framing the condo corners
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushMergedBox(
          slabDetailGeos,
          0.55,
          b.height - 3.8,
          0.55,
          sx * (b.width * 0.5 + 0.2),
          3.8 + (b.height - 3.8) * 0.5,
          sz * (b.depth * 0.5 + 0.2),
        );
      }
    }

    // Rooftop Sky-Lounge Penthouse + Hollow Glass Windbreak Parapet + Supported Cedar Pergola + Rooftop Lap Pool!
    const phW = b.width * 0.5;
    const phD = b.depth * 0.5;
    const phH = 3.8;
    const phMesh = new THREE.Mesh(
      createMetricStorefrontBox(phW, phH, phD, 12.0),
      [shared.storefrontMat, shared.roofMembraneMat],
    );
    phMesh.position.set(-b.width * 0.12, b.height + phH * 0.5, -b.depth * 0.12);
    detailGroup.add(phMesh);
    pushMergedBox(slabDetailGeos, phW + 1.4, 0.34, phD + 1.4, -b.width * 0.12, b.height + phH + 0.17, -b.depth * 0.12);

    // Rooftop turquoise lap pool framed accurately at (spX, spZ) by 4 hollow travertine coping edges
    const spW = b.width * 0.3;
    const spD = b.depth * 0.44;
    const spX = b.width * 0.24;
    const spZ = b.depth * 0.14;
    pushHollowPerimeterRailing(trimDetailGeos, spW + 0.7, spD + 0.7, 0.3, 0.35, b.height + 0.15, spX, spZ);
    const skyPool = new THREE.Mesh(new THREE.BoxGeometry(spW, 0.22, spD), shared.villaPoolMat);
    skyPool.position.set(spX, b.height + 0.13, spZ);
    detailGroup.add(skyPool);

    // Hollow 4-sided glass rooftop windbreak railing
    pushHollowPerimeterRailing(glassDetailGeos, b.width - 0.4, b.depth - 0.4, 1.3, 0.1, b.height + 0.65);
    pushHollowPerimeterRailing(darkMetalDetailGeos, b.width - 0.36, b.depth - 0.36, 0.08, 0.12, b.height + 1.32);

    // Properly supported cedar pergola (4 dark steel corner columns + overhead cedar rafters!)
    const pgW = b.width * 0.3;
    const pgD = 4.2;
    const pgX = b.width * 0.24;
    const pgZ = -b.depth * 0.24;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushMergedBox(darkMetalDetailGeos, 0.16, 2.8, 0.16, pgX + sx * pgW * 0.46, b.height + 1.4, pgZ + sz * pgD * 0.46);
      }
    }
    for (let s = -2; s <= 2; s++) {
      pushMergedBox(cedarDetailGeos, pgW, 0.14, 0.16, pgX, b.height + 2.84, pgZ + s * (pgD * 0.22));
    }
  } else if (b.style === 'neon-club') {
    // Midtown architectural lounge & club: grounded dark charcoal corner piers & acoustic rooftop mechanicals
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushMergedBox(
          darkMetalDetailGeos,
          0.74,
          b.height + 4.4,
          0.74,
          sx * (b.width * 0.5 + 0.04),
          (b.height - 2.8) * 0.5,
          sz * (b.depth * 0.5 + 0.04),
        );
      }
    }
    pushMergedBox(hvacDetailGeos, b.width * 0.48, 2.0, b.depth * 0.36, 0, b.height + 1.0, 0);
  }

  // Tasteful slender architectural LED/neon tube coves (0.14m crisp light tubes instead of thick glowing blocks!)
  if (b.neonColor !== undefined) {
    let neonMat = shared.neonCache.get(b.neonColor);
    if (!neonMat) {
      neonMat = new THREE.MeshStandardMaterial({
        color: b.neonColor,
        emissive: b.neonColor,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      });
      shared.neonCache.set(b.neonColor, neonMat);
      neonMaterials.push(neonMat);
    }

    pushMergedBox(neonDetailGeos, b.width + 0.22, 0.14, b.depth + 0.22, 0, b.height - 0.16, 0);
    if (b.hasRoofSign) {
      // Crisp Art Deco vertical architectural neon blade fin with dark metal housing!
      pushMergedBox(darkMetalDetailGeos, 0.36, b.height * 0.42, 0.95, b.width * 0.5 + 0.18, b.height * 0.64, 0);
      pushMergedBox(neonDetailGeos, 0.14, b.height * 0.38, 0.22, b.width * 0.5 + 0.38, b.height * 0.64, 0);
    }
    addMergedGroup(group, neonDetailGeos, neonMat);
  }

  // Add raised rooftop parapet walls, coping & HVAC mechanicals on flat-roofed buildings!
  if (
    b.style === 'art-deco' ||
    b.style === 'neon-club' ||
    b.style === 'warehouse-mural'
  ) {
    appendRooftopParapetAndMechanicals(
      b.width,
      b.depth,
      b.height,
      bSeed,
      trimDetailGeos,
      hvacDetailGeos,
      darkMetalDetailGeos,
      {
        parapetH: b.style === 'art-deco' ? 1.0 : 0.75,
        includeBulkhead: b.style !== 'warehouse-mural',
        includeUnits: true,
      },
    );
  }

  addMergedGroup(detailGroup, accentDetailGeos, accentMat);
  addMergedGroup(detailGroup, glassDetailGeos, shared.balconyGlassMat);
  addMergedGroup(detailGroup, hvacDetailGeos, hvacMat);
  addMergedGroup(detailGroup, slabDetailGeos, shared.resortSlabMat);
  addMergedGroup(detailGroup, trimDetailGeos, shared.stuccoTrimMat, false, true);
  addMergedGroup(detailGroup, darkMetalDetailGeos, shared.darkMetalMat);
  addMergedGroup(detailGroup, cedarDetailGeos, shared.cedarWoodMat);

  return { group, detailGroup, shadowMeshes };
}

function buildYachtMesh(length: number, accentColor: number): THREE.Group {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7fafd,
    roughness: 0.18,
    metalness: 0.12,
    clearcoat: 1.0,
    envMapIntensity: 1.4,
  });
  const teakMat = new THREE.MeshStandardMaterial({ color: 0xa47b52, roughness: 0.72 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x7ec8e8,
    roughness: 0.04,
    metalness: 0.15,
    transparent: true,
    opacity: 0.42,
    clearcoat: 1.0,
    envMapIntensity: 2.0,
    depthWrite: false,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.35,
  });

  const width = length * 0.26;
  // Sculpted extruded sleek yacht hull silhouette
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, -length * 0.58); // sharp bow point
  hullShape.quadraticCurveTo(width * 0.58, -length * 0.18, width * 0.5, length * 0.46);
  hullShape.lineTo(-width * 0.5, length * 0.46);
  hullShape.quadraticCurveTo(-width * 0.58, -length * 0.18, 0, -length * 0.58);

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.35,
    bevelEnabled: true,
    bevelThickness: 0.18,
    bevelSize: 0.12,
    bevelSegments: 3,
  });
  hullGeo.rotateX(Math.PI * 0.5);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.position.y = 1.45;
  hull.castShadow = true;
  group.add(hull);

  // Teak aft deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(width * 0.84, 0.12, length * 0.32), teakMat);
  deck.position.set(0, 1.56, length * 0.26);
  group.add(deck);

  // Sleek tapered saloon superstructure + panoramic glass
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 1.15, length * 0.44), hullMat);
  cabin.position.set(0, 2.05, 0.04 * length);
  cabin.castShadow = true;
  group.add(cabin);

  const glass = new THREE.Mesh(new THREE.BoxGeometry(width * 0.76, 0.52, length * 0.38), glassMat);
  glass.position.set(0, 2.15, -0.01 * length);
  group.add(glass);

  // Flybridge radar arch
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(width * 0.36, 0.12, 8, 16, Math.PI),
    hullMat,
  );
  arch.position.set(0, 2.6, 0.08 * length);
  group.add(arch);

  // Hull accent waterline stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(width * 0.98, 0.18, length * 0.56), stripeMat);
  stripe.position.set(0, 1.05, 0.08 * length);
  group.add(stripe);

  return group;
}

export const UNIFIED_VENUE_BUILDING_IDS = new Set([
  'b-108',
  'b-89',
  'b-30',
  'b-43',
  'b-customs',
  'b-bank',
  'b-charter',
  'b-arcade',
  'b-safehouse',
  'b-bayview',
  'b-casino',
  'b-precinct',
  'b-medical',
  'b-gym',
  'b-studio',
  'b-hangar',
  'b-port-exchange',
  'b-sunset-observatory',
  'b-grove-conservatory',
  'b-highlands-motorsport',
  'b-pelican-lighthouse',
  'b-airport-terminal',
]);

/**
 * Solid quay deck whose footprint follows the peninsula's scalloped water
 * edges (the attached mainland edge stays straight). Top sits at baseY.
 */
function createShapedQuayDeck(
  spec: PeninsulaSpec,
  deckSkirts: { west: number; east: number; north: number; south: number },
  baseY: number,
  depth: number,
  material: THREE.Material,
): THREE.Group {
  const b = spec.bounds;
  const step = 2;
  const pts: THREE.Vector2[] = [];
  // Shape space is (worldX, -worldZ); walk N -> E -> S -> W.
  for (let x = b.minX; x <= b.maxX + 0.01; x += step) {
    pts.push(new THREE.Vector2(x, -(b.minZ - deckSkirts.north + peninsulaEdgeIndent(spec, 'north', x))));
  }
  for (let z = b.minZ + step; z <= b.maxZ + 0.01; z += step) {
    pts.push(new THREE.Vector2(b.maxX + deckSkirts.east - peninsulaEdgeIndent(spec, 'east', z), -z));
  }
  for (let x = b.maxX - step; x >= b.minX - 0.01; x -= step) {
    pts.push(new THREE.Vector2(x, -(b.maxZ + deckSkirts.south - peninsulaEdgeIndent(spec, 'south', x))));
  }
  for (let z = b.maxZ - step; z >= b.minZ + step - 0.01; z -= step) {
    pts.push(new THREE.Vector2(b.minX - deckSkirts.west + peninsulaEdgeIndent(spec, 'west', z), -z));
  }
  // The N->E->S->W walk is clockwise in shape space (y = -worldZ); reverse
  // to CCW so planar caps face up. NOTE: three 0.175 ExtrudeGeometry with
  // bevelEnabled:false emits NO lid faces (lid group count 0 — verified
  // empirically), leaving an open shell: the deck must add its own top cap.
  if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
  material.side = THREE.DoubleSide;
  const shape = new THREE.Shape(pts);
  const group = new THREE.Group();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.rotateX(-Math.PI * 0.5);
  const skirt = new THREE.Mesh(geo, material);
  // 3 cm proud of the flattened terrain pad (also at baseY) to avoid z-fighting.
  skirt.position.y = baseY - depth + 0.03;
  skirt.receiveShadow = true;
  group.add(skirt);
  const capGeo = new THREE.ShapeGeometry(shape);
  capGeo.rotateX(-Math.PI * 0.5);
  const cap = new THREE.Mesh(capGeo, material);
  cap.position.y = baseY + 0.03;
  cap.receiveShadow = true;
  group.add(cap);
  return group;
}

export function buildCityScene(scene: THREE.Scene, blueprint: CityBlueprint): CitySceneHandles {
  const root = new THREE.Group();
  const neonMaterials: THREE.MeshStandardMaterial[] = [];
  const windowMaterials: THREE.MeshStandardMaterial[] = [];
  const streetLampMaterials: THREE.MeshStandardMaterial[] = [];
  const yachts: { group: THREE.Group; baseY: number; phase: number }[] = [];
  const palmCrowns: { group: THREE.Group; phase: number }[] = [];
  // Palmetto Estates animated doors + stealable loot meshes (toggled from main)
  const estateDoorAnims = new Map<string, { t: number; target: number; apply: (t: number) => void }>();
  // Metro Precinct secure-yard sliding gate + front-plaza flag (built in the precinct compound below).
  const precinctGateAnim = {
    t: 0,
    target: 0,
    panelW: null as THREE.Group | null,
    panelE: null as THREE.Group | null,
    barrier: null as THREE.Group | null,
    flag: null as THREE.Group | null,
  };
  const estateLootMeshes = new Map<string, THREE.Object3D>();
  const estateAlarmLamps = new Map<number, { mat: THREE.MeshStandardMaterial; state: string }>();

  const asphaltPbr = createAsphaltPbrSet();
  const sandPbr = createBeachSandPbrSet();
  const woodPbr = createWoodPlankPbrSet();
  const palmBarkPbr = createPalmBarkPbrSet();
  const palmFrondTex = createPalmFrondTexture();

  // 1. Multi-octave FBM Atlantic Ocean plane
  const waterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.6, 0.3, -0.5).normalize() },
    uSunColor: { value: new THREE.Color(0xffb870) },
    uFogColor: { value: new THREE.Color(0xd78f8c) },
    uNightFactor: { value: 0.15 },
    uQuality: { value: 2.0 },
  };
  const oceanGeo = new THREE.PlaneGeometry(6600, 6600, 72, 72);
  oceanGeo.rotateX(-Math.PI * 0.5);
  const oceanMat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERTEX_SHADER,
    fragmentShader: OCEAN_FRAGMENT_SHADER,
    uniforms: waterUniforms,
    transparent: true,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(-140, -0.55, -220);
  root.add(oceanMesh);

  // 2. Expanded Rolling Mainland Peninsula Terrain with coastal biome vertex-color zoning
  const mainlandMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
    vertexColors: true,
  });
  const mlW = MAINLAND_BOUNDS.maxX - MAINLAND_BOUNDS.minX;
  const mlD = MAINLAND_BOUNDS.maxZ - MAINLAND_BOUNDS.minZ;
  const mlCX = (MAINLAND_BOUNDS.minX + MAINLAND_BOUNDS.maxX) * 0.5;
  const mlCZ = (MAINLAND_BOUNDS.minZ + MAINLAND_BOUNDS.maxZ) * 0.5;
  const mainlandGeo = new THREE.PlaneGeometry(mlW, mlD, 150, 272);
  mainlandGeo.rotateX(-Math.PI * 0.5);
  const mlPos = mainlandGeo.attributes.position;
  const mlColors = new Float32Array(mlPos.count * 3);
  const urbanConcreteCol = new THREE.Color(0xebe6db);
  const hillTurfCol = new THREE.Color(0x6d8e4c);
  const plainsSandyGrassCol = new THREE.Color(0x88a45c);
  const beachApronCol = new THREE.Color(0xe8dac2);
  const tmpLandCol = new THREE.Color();
  for (let i = 0; i < mlPos.count; i++) {
    const wx = mlPos.getX(i) + mlCX;
    const wz = mlPos.getZ(i) + mlCZ;
    const wy = getTerrainHeight(wx, wz);
    mlPos.setY(i, wy - 0.09);

    tmpLandCol.copy(urbanConcreteCol);
    if (wz < -760 || wx < -640) {
      const outBlend = THREE.MathUtils.clamp(Math.max((-760 - wz) / 90, (-640 - wx) / 90), 0, 0.85);
      tmpLandCol.lerp(plainsSandyGrassCol, outBlend);
    } else if (wy > 0.25) {
      const hillBlend = THREE.MathUtils.clamp((wy - 0.25) / 1.4, 0, 1);
      tmpLandCol.lerp(hillTurfCol, hillBlend);
    } else if (wx > 142 && wz > -205 && wz < 205) {
      tmpLandCol.lerp(beachApronCol, 0.72);
    }
    mlColors[i * 3] = tmpLandCol.r;
    mlColors[i * 3 + 1] = tmpLandCol.g;
    mlColors[i * 3 + 2] = tmpLandCol.b;
  }
  mainlandGeo.setAttribute('color', new THREE.BufferAttribute(mlColors, 3));
  mainlandGeo.computeVertexNormals();
  const mainland = new THREE.Mesh(mainlandGeo, mainlandMat);
  mainland.position.set(mlCX, 0, mlCZ);
  mainland.receiveShadow = true;
  root.add(mainland);

  // Solid below-sea-level coastal plinth skirt under mainland so ocean edges never reveal a gap
  const mainlandSkirt = new THREE.Mesh(
    new THREE.BoxGeometry(mlW - 0.6, 2.4, mlD - 0.6),
    new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.9 }),
  );
  mainlandSkirt.position.set(mlCX, -1.25, mlCZ);
  root.add(mainlandSkirt);

  // Walkable Marina Cove, North Bay & West Rim waterfront coping curbs (top sits cleanly at SEAWALL_HEIGHT = 0.24m!)
  const seawallMat = new THREE.MeshStandardMaterial({ color: 0xdce0e8, roughness: 0.72 });
  const southWall = new THREE.Mesh(new THREE.BoxGeometry(mlW + 4, 1.4, 2.7), seawallMat);
  southWall.position.set(mlCX + 2, SEAWALL_HEIGHT - 0.7, 191.8);
  southWall.receiveShadow = true;
  root.add(southWall);

  // North Bay east seawall promenade (north of Key Sol Causeway overlooking Key Sol Island)
  const northBayLen = -210 - MAINLAND_BOUNDS.minZ;
  const northBayEastWall = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.4, northBayLen), seawallMat);
  northBayEastWall.position.set(154.7, SEAWALL_HEIGHT - 0.7, MAINLAND_BOUNDS.minZ + northBayLen * 0.5);
  northBayEastWall.receiveShadow = true;
  root.add(northBayEastWall);

  // North shoreline seawall along northern rim of Sunset Hills & North Bay Highlands
  const northRimWall = new THREE.Mesh(new THREE.BoxGeometry(mlW, 1.4, 2.7), seawallMat);
  northRimWall.position.set(mlCX, SEAWALL_HEIGHT - 0.7, MAINLAND_BOUNDS.minZ + 1.0);
  northRimWall.receiveShadow = true;
  root.add(northRimWall);

  // West shoreline seawall along western rim of Sunset Hills & Coconut Grove
  const westRimWall = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.4, mlD), seawallMat);
  westRimWall.position.set(MAINLAND_BOUNDS.minX + 1.0, SEAWALL_HEIGHT - 0.7, mlCZ);
  westRimWall.receiveShadow = true;
  root.add(westRimWall);

  // 3. Boardwalk Promenade with crisp world-metric weathered coastal timber planks, edge curbs & dune posts
  woodPbr.map.repeat.set(1, 1);
  woodPbr.normalMap.repeat.set(1, 1);
  woodPbr.roughnessMap.repeat.set(1, 1);
  const createTimberDeckBox = (w: number, h: number, d: number, tileSize = 2.6): THREE.BoxGeometry => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      if (ny > 0.5) {
        // Planks run perpendicular to promenade travel direction (realistic Miami Beach timber decking)
        uv.setXY(i, px / tileSize, pz / tileSize);
      } else if (nx > 0.5) {
        uv.setXY(i, pz / tileSize, py / tileSize);
      } else {
        uv.setXY(i, px / tileSize, py / tileSize);
      }
    }
    return geo;
  };

  const boardwalkMat = new THREE.MeshStandardMaterial({
    map: woodPbr.map,
    normalMap: woodPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: woodPbr.roughnessMap,
    roughness: 0.94,
    color: 0xd0bfa8,
  });
  const boardwalk = new THREE.Mesh(createTimberDeckBox(13.8, BOARDWALK_HEIGHT + 0.18, 376, 2.8), boardwalkMat);
  boardwalk.position.set(158.9, BOARDWALK_HEIGHT - (BOARDWALK_HEIGHT + 0.18) * 0.5, 0);
  boardwalk.receiveShadow = true;
  root.add(boardwalk);

  // Raised weathered cedar timber edge curbs & coastal dune-protection fence posts along east boardwalk edge
  const cedarTrimMat = new THREE.MeshStandardMaterial({ color: 0x7d6b58, roughness: 0.92, metalness: 0.04 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xb6a488, roughness: 0.95 });
  const bwCurbGeos: THREE.BufferGeometry[] = [];
  const bwRopeGeos: THREE.BufferGeometry[] = [];
  for (const cx of [152.18, 165.62]) {
    const curb = new THREE.BoxGeometry(0.28, 0.14, 376);
    curb.translate(cx, BOARDWALK_HEIGHT + 0.05, 0);
    bwCurbGeos.push(curb);
  }
  const duneOpenings = [-120, -40, 40, 120, SOUTH_PIER.centerZ];
  let prevPostZ: number | null = null;
  for (let pz = -184; pz <= 184; pz += 7.5) {
    const inGap = duneOpenings.some((oz) => Math.abs(pz - oz) < 7.5);
    if (inGap) {
      prevPostZ = null;
      continue;
    }
    const post = new THREE.BoxGeometry(0.15, 1.02, 0.15);
    post.translate(165.65, BOARDWALK_HEIGHT + 0.51, pz);
    bwCurbGeos.push(post);
    const cap = new THREE.BoxGeometry(0.19, 0.06, 0.19);
    cap.translate(165.65, BOARDWALK_HEIGHT + 1.03, pz);
    bwCurbGeos.push(cap);
    if (prevPostZ !== null) {
      const segLen = pz - prevPostZ;
      for (const ry of [0.46, 0.84]) {
        const rope = new THREE.CylinderGeometry(0.022, 0.022, segLen, 6);
        rope.rotateX(Math.PI * 0.5);
        rope.translate(165.65, BOARDWALK_HEIGHT + ry, (pz + prevPostZ) * 0.5);
        bwRopeGeos.push(rope);
      }
    }
    prevPostZ = pz;
  }
  addMergedGroup(root, bwCurbGeos, cedarTrimMat, true, true);
  if (bwRopeGeos.length > 0) addMergedGroup(root, bwRopeGeos, ropeMat, false, true);

  // 4. Sculpted 3D Golden Sandy Beach: rolling coastal dunes, curved scalloped shoreline & glossy wet-sand swash!
  const beachCenterX = 203.5;
  const beachCenterZ = 2;
  const beachWidth = 76;
  const beachLen = 384;
  const beachGeo = new THREE.PlaneGeometry(beachWidth, beachLen, 84, 168);
  beachGeo.rotateX(-Math.PI * 0.5);
  const posAttr = beachGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const dryCrestCol = new THREE.Color(0xf6ead5);
  const goldenCol = new THREE.Color(0xe5cea8);
  const dampSandCol = new THREE.Color(0x9b805c);
  const wetSandCol = new THREE.Color(0x5c4731);
  const tmpSandCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + beachCenterX;
    const wz = posAttr.getZ(i) + beachCenterZ;
    const wy = getBeachHeight(wx, wz);
    posAttr.setY(i, wy);

    // Multi-stage dry crest -> golden sand -> damp shore -> dark glossy wet swash gradient
    const shoreX = getShorelineX(wz);
    const dampBlend = THREE.MathUtils.clamp((wx - (shoreX - 9.0)) / 7.0, 0, 1);
    const wetBlend = THREE.MathUtils.clamp((wx - (shoreX - 4.2)) / 5.2, 0, 1);
    const crestBlend = THREE.MathUtils.clamp((wy - 0.35) / 0.65, 0, 1);
    tmpSandCol
      .copy(goldenCol)
      .lerp(dryCrestCol, crestBlend)
      .lerp(dampSandCol, dampBlend * 0.72)
      .lerp(wetSandCol, wetBlend);
    colors[i * 3 + 0] = tmpSandCol.r;
    colors[i * 3 + 1] = tmpSandCol.g;
    colors[i * 3 + 2] = tmpSandCol.b;
  }
  beachGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  beachGeo.computeVertexNormals();

  const beachMat = new THREE.MeshStandardMaterial({
    map: sandPbr.map,
    normalMap: sandPbr.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: sandPbr.roughnessMap,
    roughness: 1.0,
    vertexColors: true,
  });
  // Make the dark wet-sand swash zone physically glossy so coastal sky & sunlight reflect off wet shoreline sand!
  beachMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      #ifdef USE_COLOR
        float sandLuma = dot(vColor.rgb, vec3(0.299, 0.587, 0.114));
        float wetMask = smoothstep(0.62, 0.32, sandLuma);
        roughnessFactor = mix(roughnessFactor, 0.22, wetMask * 0.85);
      #endif`,
    );
  };
  beachMat.customProgramCacheKey = () => 'solcoast_wet_sand_v1';
  const beachMesh = new THREE.Mesh(beachGeo, beachMat);
  beachMesh.position.set(beachCenterX, 0, beachCenterZ);
  beachMesh.receiveShadow = true;
  root.add(beachMesh);

  // Instanced natural arching coastal sea-oats & beach dune grass clumps (14 curved blades per clump, 1 draw call!)
  const tuftParts: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 14; b++) {
    const ang = (b / 14) * Math.PI * 2 + ((b * 37) % 10) * 0.06;
    const bladeLen = 0.72 + (b % 4) * 0.18;
    const bladeW = 0.065;
    const segs = 4;
    const g = new THREE.PlaneGeometry(bladeW, bladeLen, 1, segs);
    const bp = g.attributes.position;
    const bc = new Float32Array(bp.count * 3);
    const archOut = 0.34 + (b % 3) * 0.14;
    for (let vi = 0; vi < bp.count; vi++) {
      const bx = bp.getX(vi);
      const by = bp.getY(vi);
      const t = (by + bladeLen * 0.5) / bladeLen; // 0=root .. 1=tip
      const taper = 1.0 - t * 0.88;
      const zCurve = t * t * archOut;
      const yCurve = t * bladeLen * (1.0 - t * 0.22);
      bp.setXYZ(vi, bx * taper, yCurve, zCurve);
      // Natural root-to-golden-straw-tip sea oats gradient (never neon Play-Doh green!)
      bc[vi * 3] = 0.28 + t * 0.46;
      bc[vi * 3 + 1] = 0.34 + t * 0.36;
      bc[vi * 3 + 2] = 0.20 + t * 0.18;
    }
    g.setAttribute('color', new THREE.BufferAttribute(bc, 3));
    g.translate(Math.cos(ang) * 0.14, 0, Math.sin(ang) * 0.14);
    g.rotateY(ang);
    g.computeVertexNormals();
    const ni = g.toNonIndexed();
    g.dispose();
    tuftParts.push(ni);
  }
  const duneGrassGeo = mergeGeometries(tuftParts, false);
  tuftParts.forEach((g) => g.dispose());
  const duneGrassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.01,
    side: THREE.DoubleSide,
  });
  const grassPositions: { x: number; y: number; z: number; s: number; r: number }[] = [];
  // Cluster sea oats naturally along the upper dune ridge right beside the boardwalk!
  for (let gz = -172; gz <= 172; gz += 4.2) {
    if (Math.abs(gz - SOUTH_PIER.centerZ) < 16) continue;
    if (Math.abs(((gz + 32) % 68) - 34) < 5) continue;
    // Organic dune clump clusters (2-3 dense patches rather than uniform scatter)
    const patchHash = Math.abs(Math.sin(gz * 0.23) * 43758.5453) % 1;
    if (patchHash < 0.28) continue;
    const patchX = 166.5 + patchHash * 10.5;
    for (let k = 0; k < 5; k++) {
      const hash = Math.abs(Math.sin(gz * 12.9898 + k * 78.233) * 43758.5453) % 1;
      const hash2 = Math.abs(Math.sin(gz * 39.346 + k * 11.135) * 24634.6345) % 1;
      const gx = patchX + (hash - 0.5) * 4.2;
      const tz = gz + (hash2 - 0.5) * 3.6;
      const gy = getBeachHeight(gx, tz);
      if (gy > 0.28) {
        grassPositions.push({
          x: gx,
          y: gy - 0.05,
          z: tz,
          s: 0.82 + hash2 * 0.72,
          r: hash * Math.PI * 2,
        });
      }
    }
  }
  const duneGrassInst = new THREE.InstancedMesh(duneGrassGeo, duneGrassMat, grassPositions.length);
  const grassObj = new THREE.Object3D();
  const grassCol = new THREE.Color();
  grassPositions.forEach((gp, idx) => {
    grassObj.position.set(gp.x, gp.y, gp.z);
    grassObj.rotation.set(0, gp.r, 0);
    grassObj.scale.set(gp.s * 1.15, gp.s * 0.92, gp.s * 1.15);
    grassObj.updateMatrix();
    duneGrassInst.setMatrixAt(idx, grassObj.matrix);
    grassCol.setHSL(0.16 + (idx % 5) * 0.018, 0.26, 0.72 + (idx % 4) * 0.05);
    duneGrassInst.setColorAt(idx, grassCol);
  });
  duneGrassInst.instanceMatrix.needsUpdate = true;
  if (duneGrassInst.instanceColor) duneGrassInst.instanceColor.needsUpdate = true;
  root.add(duneGrassInst);

  // 5. Key Sol Luxury Island with gently tapered sandy shoreline following the
  // wavy cove edge from cityData (flat inside, beach slope out to the sea)
  const keyW = KEY_SOL_BOUNDS.maxX - KEY_SOL_BOUNDS.minX;
  const keyD = KEY_SOL_BOUNDS.maxZ - KEY_SOL_BOUNDS.minZ;
  const keyCX = (KEY_SOL_BOUNDS.minX + KEY_SOL_BOUNDS.maxX) * 0.5;
  const keyCZ = (KEY_SOL_BOUNDS.minZ + KEY_SOL_BOUNDS.maxZ) * 0.5;

  const keySandGeo = new THREE.PlaneGeometry(keyW + 26, keyD + 26, 20, 20);
  keySandGeo.rotateX(-Math.PI * 0.5);
  const ksPos = keySandGeo.attributes.position;
  for (let i = 0; i < ksPos.count; i++) {
    const wx = ksPos.getX(i) + keyCX;
    const wz = ksPos.getZ(i) + keyCZ;
    const clearance = getIslandClearance('key-sol', wx, wz);
    const y = KEY_SOL_BOUNDS.baseY - 0.06 - Math.min(1.85, Math.max(0, -clearance) * 0.14);
    ksPos.setY(i, y);
  }
  keySandGeo.computeVertexNormals();
  const keySandMat = new THREE.MeshStandardMaterial({
    map: sandPbr.map,
    normalMap: sandPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: sandPbr.roughnessMap,
    roughness: 1.0,
    color: 0xf4dfb8,
  });
  const keySand = new THREE.Mesh(keySandGeo, keySandMat);
  keySand.position.set(keyCX, 0, keyCZ);
  keySand.receiveShadow = true;
  root.add(keySand);

  // 5b. Starlight Key Offshore Luxury Resort Island + Tapered Sandy Beach & Helipad Overlook!
  const skW = STARLIGHT_KEY_BOUNDS.maxX - STARLIGHT_KEY_BOUNDS.minX;
  const skD = STARLIGHT_KEY_BOUNDS.maxZ - STARLIGHT_KEY_BOUNDS.minZ;
  const skCX = (STARLIGHT_KEY_BOUNDS.minX + STARLIGHT_KEY_BOUNDS.maxX) * 0.5;
  const skCZ = (STARLIGHT_KEY_BOUNDS.minZ + STARLIGHT_KEY_BOUNDS.maxZ) * 0.5;

  const skSandGeo = new THREE.PlaneGeometry(skW + 28, skD + 28, 22, 22);
  skSandGeo.rotateX(-Math.PI * 0.5);
  const skPos = skSandGeo.attributes.position;
  for (let i = 0; i < skPos.count; i++) {
    const wx = skPos.getX(i) + skCX;
    const wz = skPos.getZ(i) + skCZ;
    const clearance = getIslandClearance('starlight-key', wx, wz);
    skPos.setY(i, STARLIGHT_KEY_BOUNDS.baseY - 0.06 - Math.min(1.85, Math.max(0, -clearance) * 0.14));
  }
  skSandGeo.computeVertexNormals();
  const skSand = new THREE.Mesh(skSandGeo, keySandMat);
  skSand.position.set(skCX, 0, skCZ);
  skSand.receiveShadow = true;
  root.add(skSand);

  // Starlight Key scenic helipad circle at (326, -384)
  const heliPad = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.6, 0.16, 28),
    new THREE.MeshStandardMaterial({ color: 0x262d3c, roughness: 0.72 }),
  );
  heliPad.position.set(326, STARLIGHT_KEY_BOUNDS.baseY + 0.08, -384);
  heliPad.receiveShadow = true;
  const heliRing = new THREE.Mesh(
    new THREE.RingGeometry(5.8, 6.4, 28),
    new THREE.MeshStandardMaterial({
      color: 0xffcf5c,
      emissive: 0xffcf5c,
      emissiveIntensity: 0.9,
      side: THREE.DoubleSide,
    }),
  );
  heliRing.rotation.x = -Math.PI * 0.5;
  heliRing.position.set(326, STARLIGHT_KEY_BOUNDS.baseY + 0.17, -384);
  neonMaterials.push(heliRing.material);
  root.add(heliPad, heliRing);

  // Animated Port Sol equipment (ship-to-shore hoists + RTG travel), driven
  // from updateAnimation below; cranes only cycle while a ship is berthed.
  const craneAnims: {
    hoist: THREE.Group;
    spreader: THREE.Group;
    cables: THREE.Mesh[];
    container: THREE.Mesh;
    phase: number;
  }[] = [];
  const rtgAnims: { group: THREE.Group; baseX: number; phase: number; travel: number }[] = [];

  // 5c. Port Sol Container Terminal — post-Panamax berth (PortMiami Dodge Island pattern):
  // concrete quay with crane rails/bollards/tire fenders, dense RTG container
  // yard, white ship-to-shore cranes working berthed container ships on a
  // load/discharge cycle, on-dock rail spur, warehouses, chassis lanes and
  // floodlight masts. Container instances are instanced for performance.
  const portDeckGroup = new THREE.Group();
  root.add(portDeckGroup);
  {
    const PB = PORT_SOL_BOUNDS;
    const baseY = PB.baseY;
    const deckGroup = portDeckGroup;

    const portDeck = createShapedQuayDeck(
      PORT_PENINSULA,
      { west: 0, east: 0, north: 0, south: 0 },
      PORT_SOL_BOUNDS.baseY,
      2.2,
      new THREE.MeshStandardMaterial({ color: 0x4b535e, roughness: 0.88 }),
    );
    root.add(portDeck);

    const portDarkSteel = new THREE.MeshStandardMaterial({ color: 0x3a4147, roughness: 0.55, metalness: 0.6 });
    const portSteelBright = new THREE.MeshStandardMaterial({ color: 0x8f979e, roughness: 0.35, metalness: 0.8 });

    // Deterministic pseudo-random for yard stack heights/colours.
    let portSeed = 0;
    const prand = (): number => {
      portSeed++;
      const x = Math.sin(portSeed * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };

    // ── Quay edge: crane rails, safety line, bollards, tire fenders ──
    for (const railZ of [276.2, 287.8]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(276, 0.16, 0.32), portSteelBright);
      rail.position.set(-480, baseY + 0.08, railZ);
      rail.receiveShadow = true;
      deckGroup.add(rail);
    }
    const safetyLine = new THREE.Mesh(
      new THREE.BoxGeometry(276, 0.04, 0.35),
      new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.8 }),
    );
    safetyLine.position.set(-480, baseY + 0.02, 274.2);
    deckGroup.add(safetyLine);

    {
      const bollardGeo = new THREE.CylinderGeometry(0.34, 0.42, 0.9, 10);
      const bollardXs: number[] = [];
      for (let bx = -610; bx <= -348; bx += 18) bollardXs.push(bx);
      const bollards = new THREE.InstancedMesh(bollardGeo, portDarkSteel, bollardXs.length);
      const dummy = new THREE.Object3D();
      bollardXs.forEach((bx, i) => {
        dummy.position.set(bx, baseY + 0.45, 286.4);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bollards.setMatrixAt(i, dummy.matrix);
      });
      bollards.instanceMatrix.needsUpdate = true;
      deckGroup.add(bollards);

      const fenderGeo = new THREE.CylinderGeometry(0.58, 0.58, 0.55, 12);
      fenderGeo.rotateX(Math.PI / 2);
      const fenderXs: number[] = [];
      for (let fx = -608; fx <= -352; fx += 16) fenderXs.push(fx);
      const fenders = new THREE.InstancedMesh(
        fenderGeo,
        new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.92 }),
        fenderXs.length,
      );
      fenderXs.forEach((fx, i) => {
        dummy.position.set(fx, -0.25, 288.55);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        fenders.setMatrixAt(i, dummy.matrix);
      });
      fenders.instanceMatrix.needsUpdate = true;
      deckGroup.add(fenders);
    }

    // ── Instanced containers (yard blocks, reefer row, rail wagons, chassis) ──
    const contPalette = [
      0x6fa8bf, 0x2e7d4f, 0xd63384, 0xd96c27, 0x2b5ea7,
      0xb9974f, 0xa53a32, 0x8a8f94, 0x3f6d8e, 0x596066,
    ].map((h) => new THREE.Color(h));
    const reeferWhite = new THREE.Color(0xe3e6e8);
    const contXf: { x: number; y: number; z: number; ry: number; c: THREE.Color }[] = [];
    const pushCont = (x: number, y: number, z: number, c?: THREE.Color): void => {
      contXf.push({
        x, y, z, ry: 0,
        c: c ?? contPalette[Math.floor(prand() * contPalette.length)],
      });
    };
    const yardY = (tier: number): number => baseY + 1.32 + tier * 2.64;

    // Dense RTG blocks: 9 rows x 7 bays, stacks 2-5 high with gaps.
    // Stacks skip the Maritime Exchange plaza and the three port warehouse
    // buildings (cityData portBuildings) so no container spawns through them.
    const yardSkipRects = [
      { minX: -558.4, maxX: -519.4, minZ: 212, maxZ: 248.4 }, // exchange plaza + west sidewalk
      { minX: -507.4, maxX: -476.6, minZ: 212.6, maxZ: 235.4 }, // warehouse B1 (-492,224)
      { minX: -442.4, maxX: -407.6, minZ: 212.6, maxZ: 235.4 }, // warehouse B2 (-425,224)
      { minX: -601.4, maxX: -582.6, minZ: 212.6, maxZ: 247.4 }, // warehouse B3 (-592,230)
    ];
    for (const blockCx of [-552, -415]) {
      for (let row = 0; row < 9; row++) {
        const rz = 222.5 + row * 3.05;
        for (let bay = 0; bay < 7; bay++) {
          const bx = blockCx - 38 + bay * 12.7;
          if (
            yardSkipRects.some(
              (r) => bx + 6.1 > r.minX && bx - 6.1 < r.maxX && rz + 1.22 > r.minZ && rz - 1.22 < r.maxZ,
            )
          ) continue;
          if (prand() < 0.12) continue;
          const h = 2 + Math.floor(prand() * 4);
          for (let t = 0; t < h; t++) pushCont(bx, yardY(t), rz);
        }
      }
    }
    // Reefer row (white plug-in boxes) along the warehouse fronts.
    for (const rx of [-570, -556, -520]) {
      pushCont(rx, yardY(0), 218.6, reeferWhite);
      pushCont(rx, yardY(1), 218.6, reeferWhite);
    }
    // Quay transfer stacks near the crane backreach.
    for (const tx of [-565, -485, -405]) {
      pushCont(tx, yardY(0), 270);
      if (prand() < 0.7) pushCont(tx, yardY(1), 270);
    }
    // On-dock rail wagons (clear of the central gate road) + chassis-pool loads.
    const wagonXs = [-545, -505, -390];
    for (const wx of wagonXs) pushCont(wx, baseY + 2.48, 197);
    PORT_CHASSIS_POOL.forEach((spot, i) => {
      if (i === 3) return; // one empty chassis waiting in the pool
      contXf.push({
        x: spot.x, y: baseY + 2.72, z: spot.z, ry: Math.PI / 2,
        c: contPalette[Math.floor(prand() * contPalette.length)],
      });
    });

    // Slot markings: white bay/row lines merged into one mesh.
    {
      const markGeos: THREE.BufferGeometry[] = [];
      for (const blockCx of [-552, -415]) {
        for (const ez of [220.6, 248.4]) {
          markGeos.push(new THREE.BoxGeometry(92, 0.04, 0.22).translate(blockCx, baseY + 0.02, ez));
        }
        for (let bay = 0; bay <= 7; bay++) {
          const lx = blockCx - 44.3 + bay * 12.7;
          if (blockCx === -552 && lx > -558.4 && lx < -519.4) continue; // exchange plaza
          markGeos.push(new THREE.BoxGeometry(0.22, 0.04, 28).translate(lx, baseY + 0.02, 234.5));
        }
      }
      addMergedGroup(deckGroup, markGeos, new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.85 }), false, true);
    }

    {
      const contGeos: THREE.BufferGeometry[] = [new THREE.BoxGeometry(12.2, 2.6, 2.44)];
      for (let i = 0; i < 12; i++) {
        const rx = -5.5 + i;
        for (const sz of [-1.24, 1.24]) {
          contGeos.push(new THREE.BoxGeometry(0.24, 2.3, 0.08).translate(rx, 0, sz));
        }
      }
      for (const px of [-6.0, 6.0]) {
        for (const pz of [-1.12, 1.12]) {
          contGeos.push(new THREE.BoxGeometry(0.26, 2.62, 0.26).translate(px, 0, pz));
        }
      }
      contGeos.push(new THREE.BoxGeometry(12.28, 0.2, 2.52).translate(0, 1.28, 0));
      contGeos.push(new THREE.BoxGeometry(12.28, 0.2, 2.52).translate(0, -1.28, 0));
      const containerGeo = mergeGeometries(contGeos, false);
      if (containerGeo) {
        const containers = new THREE.InstancedMesh(
          containerGeo,
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.3 }),
          contXf.length,
        );
        const dummy = new THREE.Object3D();
        contXf.forEach((t, i) => {
          dummy.position.set(t.x, t.y, t.z);
          dummy.rotation.set(0, t.ry, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          containers.setMatrixAt(i, dummy.matrix);
          containers.setColorAt(i, t.c);
        });
        containers.instanceMatrix.needsUpdate = true;
        if (containers.instanceColor) containers.instanceColor.needsUpdate = true;
        containers.receiveShadow = true;
        deckGroup.add(containers);
      }
    }

    // ── RTG (rubber-tired gantry) cranes over the yard blocks (slow travel) ──
    const rtgBeamMat = new THREE.MeshStandardMaterial({ color: 0xdfe3e6, roughness: 0.5, metalness: 0.45 });
    const rtgLegMat = new THREE.MeshStandardMaterial({ color: 0xb9c0c6, roughness: 0.55, metalness: 0.5 });
    const rtgTireMat = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.92 });
    const spreaderYellowMat = new THREE.MeshStandardMaterial({ color: 0xd9a41f, roughness: 0.55, metalness: 0.4 });
    const buildRTG = (cx: number, cz: number, phase: number, travel = 16): void => {
      const g = new THREE.Group();
      g.position.set(cx, baseY, cz);
      deckGroup.add(g);
      const addBox = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material): void => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        g.add(mesh);
      };
      for (const lx of [-8.5, 8.5]) {
        for (const lz of [-16.5, 16.5]) {
          addBox(0.95, 17, 0.95, lx, 8.5, lz, rtgBeamMat);
          const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.65, 12), rtgTireMat);
          tire.rotation.z = Math.PI / 2;
          tire.position.set(lx, 0.95, lz);
          g.add(tire);
        }
        addBox(18.5, 0.8, 0.9, 0, 16.6, lx > 0 ? 16.5 : -16.5, rtgBeamMat);
        addBox(18.5, 0.8, 0.9, 0, 1.4, lx > 0 ? 16.5 : -16.5, rtgLegMat);
        addBox(0.9, 1.3, 34.5, lx, 17.2, 0, rtgBeamMat);
      }
      addBox(18.5, 0.9, 0.9, 0, 17.2, 0, rtgBeamMat);
      addBox(4.2, 2.2, 3.0, 8.5, 15.2, -13, rtgLegMat);
      const trolley = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.1, 3.2), portDarkSteel);
      trolley.position.set(0, 16.3, -6);
      g.add(trolley);
      for (const cxOff of [-2.2, 2.2]) {
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 9.6, 6), portDarkSteel);
        cable.position.set(cxOff, 11.4, -6);
        g.add(cable);
      }
      addBox(6.4, 0.45, 2.5, 0, 6.4, -6, spreaderYellowMat);
      rtgAnims.push({ group: g, baseX: cx, phase, travel });
    };
    // (West block has no RTG: its gantry legs would stand through the
    // Maritime Exchange building/plaza. East RTG sits over the east bays,
    // clear of warehouse B2, with reduced travel so its legs never reach it.)
    buildRTG(-385, 235, 2.4, 12);

    // ── Ship-to-shore cranes (white post-Panamax) with animated hoists ──
    const craneSteelMat = new THREE.MeshStandardMaterial({ color: 0xd9dde0, roughness: 0.48, metalness: 0.55 });
    const craneDarkMat = new THREE.MeshStandardMaterial({ color: 0x3a4147, roughness: 0.6, metalness: 0.5 });
    const craneGlassMat = new THREE.MeshStandardMaterial({ color: 0x10161f, roughness: 0.15, metalness: 0.4 });
    const craneBeaconMat = new THREE.MeshStandardMaterial({
      color: 0x7a1616, emissive: 0xff2a1a, emissiveIntensity: 0.7, roughness: 0.4,
    });
    streetLampMaterials.push(craneBeaconMat);
    const hoistContainerCols = [0x6fa8bf, 0x2e7d4f, 0xd63384];
    let craneIdx = 0;
    for (const craneX of [-540, -470, -400]) {
      const crane = new THREE.Group();
      crane.position.set(craneX, baseY, 282);
      // ~46 m apex, 19 m boom outreach past the waterside rail: post-Panamax
      // proportions against the berthed ship's stack top (~25 m above water).
      crane.scale.set(1.15, 1.5, 1.3);
      deckGroup.add(crane);
      const addPart = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
        const mesh = new THREE.Mesh(geo, m);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        crane.add(mesh);
        return mesh;
      };
      const addBeam = (
        x1: number, y1: number, z1: number,
        x2: number, y2: number, z2: number,
        thick: number, m: THREE.Material,
      ): THREE.Mesh => {
        const p1 = new THREE.Vector3(x1, y1, z1);
        const p2 = new THREE.Vector3(x2, y2, z2);
        const len = p1.distanceTo(p2);
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(thick, thick, len), m);
        mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
        mesh.lookAt(p2);
        mesh.castShadow = true;
        crane.add(mesh);
        return mesh;
      };
      // Bogies + sill beams + portal legs + diagonal shear struts
      for (const sx of [-6.8, 6.8]) {
        addPart(new THREE.BoxGeometry(1.5, 1.2, 11.4), craneDarkMat, sx, 0.6, 0);
        addPart(new THREE.BoxGeometry(1.0, 1.0, 14.0), craneDarkMat, sx, 1.7, 0);
        for (const sz of [-4.6, 4.6]) {
          addPart(new THREE.BoxGeometry(1.15, 15.5, 1.15), craneSteelMat, sx, 8.9, sz);
        }
        // Portal X-bracing & sill tie gussets between front/rear legs
        addBeam(sx, 2.2, -4.6, sx, 9.2, 4.6, 0.42, craneSteelMat);
        addBeam(sx, 2.2, 4.6, sx, 9.2, -4.6, 0.42, craneSteelMat);
        addBeam(sx, 9.2, -4.6, sx, 16.4, 4.6, 0.42, craneSteelMat);
        addBeam(sx, 9.2, 4.6, sx, 16.4, -4.6, 0.42, craneSteelMat);
        addPart(new THREE.BoxGeometry(1.1, 1.1, 11.2), craneSteelMat, sx, 16.9, 0);
      }
      for (const sz of [-4.6, 4.6]) {
        addPart(new THREE.BoxGeometry(14.6, 1.15, 1.15), craneSteelMat, 0, 16.9, sz);
        // Transverse K-braces stiffening main portal beam
        addBeam(-6.6, 11.5, sz, -2.5, 16.9, sz, 0.40, craneSteelMat);
        addBeam(6.6, 11.5, sz, 2.5, 16.9, sz, 0.40, craneSteelMat);
      }
      // Boom rails, cross ties, boom end, A-frame apex & angled forestay/backstay tension rods
      for (const sx of [-1.35, 1.35]) {
        addPart(new THREE.BoxGeometry(0.55, 0.65, 36.0), craneSteelMat, sx, 21.55, 4.8);
      }
      for (let tz = -11.0; tz <= 21.0; tz += 4.5) {
        addPart(new THREE.BoxGeometry(3.2, 0.36, 0.36), craneSteelMat, 0, 21.85, tz);
      }
      addPart(new THREE.BoxGeometry(3.4, 1.1, 2.2), craneDarkMat, 0, 21.7, 22.8);
      addPart(new THREE.BoxGeometry(0.62, 0.62, 0.62), craneSteelMat, -1.35, 22.35, 22.8);
      addPart(new THREE.BoxGeometry(0.62, 0.62, 0.62), craneSteelMat, 1.35, 22.35, 22.8);
      for (const sx of [-2.6, 2.6]) {
        addPart(new THREE.BoxGeometry(0.48, 9.2, 0.48), craneSteelMat, sx, 26.1, -2.5);
        // Angled Post-Panamax forestay & backstay cable-bars holding cantilever boom
        addBeam(sx, 30.5, -2.5, sx * 0.52, 21.8, 19.5, 0.28, craneSteelMat);
        addBeam(sx, 30.5, -2.5, sx * 0.52, 21.8, 9.5, 0.24, craneSteelMat);
        addBeam(sx, 30.5, -2.5, sx * 0.52, 21.8, -12.4, 0.28, craneSteelMat);
      }
      addPart(new THREE.BoxGeometry(5.6, 0.55, 0.55), craneSteelMat, 0, 30.5, -2.5);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 8), craneBeaconMat);
      beacon.position.set(2.9, 30.9, -2.5);
      crane.add(beacon);
      // Machinery house + access stair walkway on landside backreach
      addPart(new THREE.BoxGeometry(6.4, 3.4, 8.0), new THREE.MeshStandardMaterial({ color: 0x7d868e, roughness: 0.6, metalness: 0.45 }), 0, 19.4, -7.5);
      addPart(new THREE.BoxGeometry(6.8, 0.3, 8.4), craneDarkMat, 0, 17.6, -7.5);
      addBeam(-3.4, 18.8, -11.4, 3.4, 18.8, -11.4, 0.14, craneSteelMat);

      // Animated hoist: trolley + glazed operator cab ride the boom; cables/spreader/container cycle.
      const hoist = new THREE.Group();
      hoist.position.set(0, 0, 10);
      crane.add(hoist);
      const hoistMesh = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
        const mesh = new THREE.Mesh(geo, m);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        hoist.add(mesh);
        return mesh;
      };
      hoistMesh(new THREE.BoxGeometry(3.4, 1.5, 4.2), craneDarkMat, 0, 21.0, 0);
      hoistMesh(new THREE.BoxGeometry(2.2, 2.2, 2.6), craneSteelMat, 0, 18.9, 1.4);
      hoistMesh(new THREE.BoxGeometry(2.0, 0.9, 0.12), craneGlassMat, 0, 19.4, 2.75);
      hoistMesh(new THREE.BoxGeometry(2.3, 0.25, 2.9), spreaderYellowMat, 0, 20.1, 1.4);
      const cableGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 6);
      cableGeo.translate(0, -0.5, 0);
      const cableL = hoistMesh(cableGeo, craneDarkMat, -2.4, 21.0, 0);
      const cableR = hoistMesh(cableGeo.clone(), craneDarkMat, 2.4, 21.0, 0);
      const spreader = new THREE.Group();
      spreader.position.set(0, 17.8, 0);
      hoist.add(spreader);
      const spreaderMesh = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.5, 2.5), spreaderYellowMat);
      spreaderMesh.castShadow = true;
      spreader.add(spreaderMesh);
      const lifted = new THREE.Mesh(
        new THREE.BoxGeometry(12.2, 2.59, 2.44),
        new THREE.MeshStandardMaterial({
          color: hoistContainerCols[craneIdx % hoistContainerCols.length],
          roughness: 0.62, metalness: 0.3,
        }),
      );
      lifted.position.set(0, -1.8, 0);
      lifted.visible = false;
      spreader.add(lifted);
      craneAnims.push({
        hoist, spreader, cables: [cableL, cableR], container: lifted, phase: craneIdx * 0.37,
      });
      craneIdx++;
    }

    // ── Warehouses (corrugated sheds with roller doors) ──
    const shedMat = new THREE.MeshStandardMaterial({ color: 0x9aa3a8, roughness: 0.6, metalness: 0.35 });
    const shedDoorMat = new THREE.MeshStandardMaterial({ color: 0x2e3438, roughness: 0.7, metalness: 0.4 });
    const buildShed = (x0: number, x1: number, z0: number, z1: number): void => {
      const w = x1 - x0;
      const d = z1 - z0;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const geos: THREE.BufferGeometry[] = [
        new THREE.BoxGeometry(w, 8.5, d).translate(cx, baseY + 4.25, cz),
        new THREE.BoxGeometry(w + 1.4, 0.5, d + 1.4).translate(cx, baseY + 8.7, cz),
      ];
      for (let x = x0 + 1.5; x < x1; x += 3) {
        geos.push(new THREE.BoxGeometry(0.3, 8.5, 0.2).translate(x, baseY + 4.25, z1 + 0.08));
        geos.push(new THREE.BoxGeometry(0.3, 8.5, 0.2).translate(x, baseY + 4.25, z0 - 0.08));
      }
      addMergedGroup(deckGroup, geos, shedMat, true, true);
      const doorGeos: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 4; i++) {
        doorGeos.push(new THREE.BoxGeometry(4.4, 4.8, 0.24).translate(x0 + 10 + i * (w / 4), baseY + 2.4, z1 + 0.12));
      }
      addMergedGroup(deckGroup, doorGeos, shedDoorMat, false, true);
    };
    buildShed(-578, -515, 202, 216);
    buildShed(-400, -345, 202, 216);

    // ── On-dock rail spur along the north edge ──
    {
      const ballast = new THREE.Mesh(
        new THREE.BoxGeometry(276, 0.16, 4.4),
        new THREE.MeshStandardMaterial({ color: 0x3f3d3b, roughness: 1 }),
      );
      ballast.position.set(-480, baseY + 0.08, 197);
      ballast.receiveShadow = true;
      deckGroup.add(ballast);
      for (const rz of [196.28, 197.72]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(276, 0.16, 0.09), portSteelBright);
        rail.position.set(-480, baseY + 0.24, rz);
        deckGroup.add(rail);
      }
      const sleeperGeo = new THREE.BoxGeometry(0.26, 0.1, 2.3);
      const sleeperXs: number[] = [];
      for (let sx = -614; sx <= -346; sx += 0.95) sleeperXs.push(sx);
      const sleepers = new THREE.InstancedMesh(
        sleeperGeo,
        new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 1 }),
        sleeperXs.length,
      );
      const dummy = new THREE.Object3D();
      sleeperXs.forEach((sx, i) => {
        dummy.position.set(sx, baseY + 0.16, 197);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sleepers.setMatrixAt(i, dummy.matrix);
      });
      sleepers.instanceMatrix.needsUpdate = true;
      sleepers.receiveShadow = true;
      deckGroup.add(sleepers);
      // Flat wagons waiting under the yard crane reach.
      for (const wx of wagonXs) {
        const wagon = new THREE.Group();
        wagon.position.set(wx, baseY, 197);
        deckGroup.add(wagon);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(13, 0.45, 2.7), portDarkSteel);
        frame.position.set(0, 0.95, 0);
        wagon.add(frame);
        for (const bx of [-4.4, 4.4]) {
          const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.6, 2.2), portDarkSteel);
          bogie.position.set(bx, 0.45, 0);
          wagon.add(bogie);
        }
      }
    }

    // ── Container chassis pool (east fence lane; tractors are drivable vehicles) ──
    const chassisWheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.34, 14);
    chassisWheelGeo.rotateX(Math.PI / 2);
    const chassisRimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.37, 10);
    chassisRimGeo.rotateX(Math.PI / 2);
    for (const spot of PORT_CHASSIS_POOL) {
      const unit = new THREE.Group();
      unit.position.set(spot.x, baseY, spot.z);
      unit.rotation.y = Math.PI / 2;
      deckGroup.add(unit);
      const addChassisPart = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): void => {
        const mesh = new THREE.Mesh(geo, m);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        unit.add(mesh);
      };
      addChassisPart(new THREE.BoxGeometry(12.8, 0.34, 2.2), portDarkSteel, 0, 1.18, 0);
      addChassisPart(new THREE.BoxGeometry(12.4, 0.09, 2.5), portSteelBright, 0, 1.38, 0);
      addChassisPart(new THREE.BoxGeometry(2.2, 0.5, 2.3), portDarkSteel, -4.8, 0.72, 0);
      for (const wz of [-1.12, 1.12]) {
        // Landing gear (front) + tandem bogie wheels (rear)
        addChassisPart(new THREE.BoxGeometry(0.16, 1.15, 0.16), portDarkSteel, 5.3, 0.58, wz);
        addChassisPart(new THREE.BoxGeometry(0.5, 0.08, 0.4), portDarkSteel, 5.3, 0.04, wz);
        for (const wx of [-4.0, -5.5]) {
          addChassisPart(chassisWheelGeo, rtgTireMat, wx, 0.5, wz);
          addChassisPart(chassisRimGeo, portSteelBright, wx, 0.5, wz);
        }
      }
      for (const lx of [-6.0, 6.0]) {
        for (const lz of [-1.1, 1.1]) {
          addChassisPart(new THREE.BoxGeometry(0.22, 0.18, 0.22), portDarkSteel, lx, 1.46, lz);
        }
      }
    }

    // ── Floodlight masts, perimeter fence, gate booth ──
    const mastLampMat = new THREE.MeshStandardMaterial({
      color: 0xf5f2e4, emissive: 0xfff3cf, emissiveIntensity: 0.25, roughness: 0.4,
    });
    streetLampMaterials.push(mastLampMat);
    for (const [mx, mz] of [[-608, 240], [-352, 240], [-480, 207], [-480, 266]] as const) {
      const mast = new THREE.Group();
      mast.position.set(mx, baseY, mz);
      deckGroup.add(mast);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 17, 8), portSteelBright);
      pole.position.y = 8.5;
      pole.castShadow = true;
      mast.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.35, 0.7), portDarkSteel);
      head.position.y = 17.1;
      mast.add(head);
      for (let li = 0; li < 4; li++) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.45), mastLampMat);
        lamp.position.set(-1.2 + li * 0.8, 16.9, 0);
        mast.add(lamp);
      }
    }
    {
      const fenceGeos: THREE.BufferGeometry[] = [];
      for (const fx of [-617, -343]) {
        for (let fz = 197; fz <= 285; fz += 11) {
          fenceGeos.push(new THREE.BoxGeometry(0.14, 2.5, 0.14).translate(fx, baseY + 1.25, fz));
        }
        fenceGeos.push(new THREE.BoxGeometry(0.07, 0.07, 90).translate(fx, baseY + 1.15, 241));
        fenceGeos.push(new THREE.BoxGeometry(0.07, 0.07, 90).translate(fx, baseY + 2.35, 241));
      }
      addMergedGroup(deckGroup, fenceGeos, new THREE.MeshStandardMaterial({ color: 0x6b7278, roughness: 0.5, metalness: 0.6 }), false, false);
    }
    {
      const booth = new THREE.Group();
      booth.position.set(-352, baseY, 235);
      deckGroup.add(booth);
      const boothBody = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 3.0, 3.2),
        new THREE.MeshStandardMaterial({ color: 0xe4e6e4, roughness: 0.6 }),
      );
      boothBody.position.y = 1.5;
      boothBody.castShadow = true;
      booth.add(boothBody);
      const boothGlass = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.85, 3.3), craneGlassMat);
      boothGlass.position.y = 2.05;
      booth.add(boothGlass);
      const boothRoof = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.25, 3.9), portDarkSteel);
      boothRoof.position.y = 3.12;
      booth.add(boothRoof);
      const armPivot = new THREE.Group();
      armPivot.position.set(1.8, 1.05, 0);
      armPivot.rotation.z = -0.55;
      booth.add(armPivot);
      const armBar = new THREE.Mesh(
        new THREE.BoxGeometry(4.6, 0.16, 0.28),
        new THREE.MeshStandardMaterial({ color: 0xc23b2e, roughness: 0.5 }),
      );
      armBar.position.x = 2.3;
      armPivot.add(armBar);
    }
  }

  // 5c2. Biscayne Expressway corridor + Palmetto Estates / Sunset Village town (north plains):
  // divided-highway median & sound walls, stucco-walled gated estates with
  // McMansions on manicured lawns, and a fenced trailer park on gravel streets.
  const civicGroup = new THREE.Group();
  root.add(civicGroup);
  const townGroup = new THREE.Group();
  townGroup.position.y = 0.35; // north-plains plateau height (matches getTerrainHeight)
  root.add(townGroup);
  {
    const civic = civicGroup;
    const town = townGroup;
    const matCache = new Map<string, THREE.MeshStandardMaterial>();
    const std = (color: number, roughness = 0.85, metalness = 0.05): THREE.MeshStandardMaterial => {
      const key = `${color}|${roughness}|${metalness}`;
      let m = matCache.get(key);
      if (!m) {
        m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
        matCache.set(key, m);
      }
      return m;
    };
    const glassMat = std(0x1d2c3a, 0.18, 0.65);
    // Shared PBR sets for the town: stucco walls, terracotta roofs, lawn grass,
    // sidewalk concrete and asphalt (cul-de-sac bulb).
    const stuccoMatByColor = new Map<number, THREE.MeshStandardMaterial>();
    const stuccoMat = (color: number): THREE.MeshStandardMaterial => {
      let m = stuccoMatByColor.get(color);
      if (!m) {
        const pbr = createStuccoPbr(color);
        m = new THREE.MeshStandardMaterial({
          map: pbr.map,
          normalMap: pbr.normalMap,
          normalScale: new THREE.Vector2(0.7, 0.7),
          roughnessMap: pbr.roughnessMap,
          roughness: 1.0,
          metalness: 0.03,
        });
        stuccoMatByColor.set(color, m);
      }
      return m;
    };
    const tilePbr = createTerracottaTilePbr();
    const roofMatByColor = new Map<number, THREE.MeshStandardMaterial>();
    const roofMatFor = (color: number): THREE.MeshStandardMaterial => {
      let m = roofMatByColor.get(color);
      if (!m) {
        const tint = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.68);
        m = new THREE.MeshStandardMaterial({
          color: tint,
          map: tilePbr.map,
          normalMap: tilePbr.normalMap,
          normalScale: new THREE.Vector2(0.9, 0.9),
          roughnessMap: tilePbr.roughnessMap,
          roughness: 0.95,
          metalness: 0.02,
        });
        roofMatByColor.set(color, m);
      }
      return m;
    };
    const lawnPbr = createParkGrassPbr(14, 10);
    const lawnMat = new THREE.MeshStandardMaterial({
      map: lawnPbr.map,
      normalMap: lawnPbr.normalMap,
      roughnessMap: lawnPbr.roughnessMap,
      roughness: 1.0,
    });
    const greenPbr = createParkGrassPbr(130, 44);
    const greenMat = new THREE.MeshStandardMaterial({
      map: greenPbr.map,
      normalMap: greenPbr.normalMap,
      roughnessMap: greenPbr.roughnessMap,
      roughness: 1.0,
    });
    const concretePbr = createSidewalkPbrSet();
    concretePbr.map.repeat.set(6, 6);
    concretePbr.normalMap.repeat.set(6, 6);
    concretePbr.roughnessMap.repeat.set(6, 6);
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0xbdbdb8,
      map: concretePbr.map,
      normalMap: concretePbr.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: concretePbr.roughnessMap,
      roughness: 1.0,
    });
    const asphaltTownPbr = createAsphaltPbrSet();
    asphaltTownPbr.map.repeat.set(3, 3);
    asphaltTownPbr.normalMap.repeat.set(3, 3);
    asphaltTownPbr.roughnessMap.repeat.set(3, 3);
    const asphaltTownMat = new THREE.MeshStandardMaterial({
      map: asphaltTownPbr.map,
      normalMap: asphaltTownPbr.normalMap,
      roughnessMap: asphaltTownPbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.05,
    });
    const boxInto = (
      list: THREE.BufferGeometry[],
      w: number, h: number, d: number,
      x: number, y: number, z: number,
      ry = 0,
    ): void => {
      const g = new THREE.BoxGeometry(w, h, d);
      if (ry !== 0) g.rotateY(ry);
      g.translate(x, y, z);
      list.push(g);
    };
    // Box with UVs scaled to world metres so long strips (sidewalks, driveways) keep a sane texel size.
    const boxUvInto = (
      list: THREE.BufferGeometry[],
      w: number, h: number, d: number,
      x: number, y: number, z: number,
      tile = 3,
    ): void => {
      const g = new THREE.BoxGeometry(w, h, d);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile);
      g.translate(x, y, z);
      list.push(g);
    };
    const cylInto = (
      list: THREE.BufferGeometry[],
      rTop: number, rBot: number, h: number, seg: number,
      x: number, y: number, z: number,
      rx = 0, ry = 0, rz = 0,
    ): void => {
      const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
      if (rx !== 0) g.rotateX(rx);
      if (ry !== 0) g.rotateY(ry);
      if (rz !== 0) g.rotateZ(rz);
      g.translate(x, y, z);
      list.push(g);
    };
    const makeSign = (
      lines: string[], w: number, h: number, bg: string, fg: string,
    ): THREE.Mesh => {
      const cv = document.createElement('canvas');
      cv.width = 1024; cv.height = 256;
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = bg; ctx.fillRect(0, 0, 1024, 256);
      ctx.strokeStyle = fg; ctx.lineWidth = 10; ctx.strokeRect(14, 14, 996, 228);
      ctx.fillStyle = fg;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      lines.forEach((line, i) => {
        ctx.font = `bold ${lines.length > 1 && i > 0 ? 52 : 84}px Georgia, serif`;
        ctx.fillText(line, 512, 128 + (i - (lines.length - 1) / 2) * 84);
      });
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide }),
      );
      m.castShadow = true;
      return m;
    };

    // ── Expressway median barrier, sound walls & landscaped lots (in-city stretch) ──
    {
      const medianSegs: Array<[number, number]> = [
        [-369, -301], [-459, -391], [-549, -481], [-639, -571], [-978, -661],
        [-1023, -992], [-1069, -1037], // gaps where trailer-park streets cross the highway
      ];
      const concreteGeos: THREE.BufferGeometry[] = [];
      const capGeos: THREE.BufferGeometry[] = [];
      const grassGeos: THREE.BufferGeometry[] = [];
      for (const [mz1, mz2] of medianSegs) {
        for (let z = mz1; z < mz2; z += 18) {
          const zm = z + 9;
          const gy = getGroundHeight(EXPRESSWAY.centerX, zm);
          boxInto(concreteGeos, 1.6, 1.5, 18.2, EXPRESSWAY.centerX, gy + 0.45, zm);
          boxInto(capGeos, 2.0, 0.22, 18.2, EXPRESSWAY.centerX, gy + 1.3, zm);
          const wz1 = Math.max(mz1, -740);
          if (z >= wz1 && z < mz2) {
            for (const sx of [-219.5, -180.5]) {
              const sy = getGroundHeight(sx, zm);
              boxInto(concreteGeos, 1.6, 4.2, 18.2, sx, sy + 1.5, zm);
              boxInto(capGeos, 2.0, 0.3, 18.2, sx, sy + 3.75, zm);
            }
          }
        }
      }
      // Landscaped grass lots where expressway-adjacent buildings were skipped
      const lotRows: Array<[number, number]> = [
        [-369, -301], [-459, -391], [-549, -481], [-639, -571], [-740, -661],
      ];
      for (const [rz1, rz2] of lotRows) {
        for (let z = rz1; z < rz2; z += 15) {
          const zm = z + 7.5;
          for (const lx of [-255.5, -144.5]) {
            const gy = getGroundHeight(lx, zm);
            boxInto(grassGeos, 69, 1.4, 15.2, lx, gy - 0.62, zm);
          }
        }
      }
      addMergedGroup(civic, concreteGeos, stuccoMat(0xb9bcc0), true, true);
      addMergedGroup(civic, capGeos, std(0x8f959c, 0.85, 0.05), true, true);
      addMergedGroup(civic, grassGeos, std(0x63934a, 1.0, 0), false, true);
    }

    // ── Palmetto Estates: stucco perimeter wall, gate pillars, guardhouse, signs ──
    {
      const ER = TOWN.estatesRect;
      const wallGeos: THREE.BufferGeometry[] = [];
      const capGeos: THREE.BufferGeometry[] = [];
      const stucco = stuccoMat(0xe9dfc9);
      const runWall = (x1: number, z1: number, x2: number, z2: number): void => {
        const len = Math.hypot(x2 - x1, z2 - z1);
        const ry = Math.atan2(z2 - z1, x2 - x1) * -1;
        const horiz = Math.abs(x2 - x1) > Math.abs(z2 - z1);
        boxInto(wallGeos, horiz ? len : 0.8, 2.4, horiz ? 0.8 : len, (x1 + x2) / 2, 1.2, (z1 + z2) / 2, 0);
        boxInto(capGeos, horiz ? len : 1.05, 0.28, horiz ? 1.05 : len, (x1 + x2) / 2, 2.54, (z1 + z2) / 2, 0);
        void ry;
        const steps = Math.max(1, Math.round(len / 14));
        for (let i = 1; i < steps; i++) {
          const px = x1 + ((x2 - x1) * i) / steps;
          const pz = z1 + ((z2 - z1) * i) / steps;
          boxInto(wallGeos, 1.15, 3.0, 1.15, px, 1.5, pz);
          boxInto(capGeos, 1.5, 0.3, 1.5, px, 3.12, pz);
        }
      };
      // Manicured community green under the whole enclave
      const estatesGreen = new THREE.Mesh(
        new THREE.BoxGeometry(ER.maxX - ER.minX + 6, 0.08, ER.maxZ - ER.minZ + 6),
        greenMat,
      );
      estatesGreen.position.set((ER.minX + ER.maxX) / 2, -0.05, (ER.minZ + ER.maxZ) / 2);
      estatesGreen.receiveShadow = true;
      town.add(estatesGreen);
      runWall(ER.minX, ER.maxZ, TOWN.estatesGateX - 14, ER.maxZ);
      runWall(TOWN.estatesGateX + 14, ER.maxZ, ER.maxX, ER.maxZ);
      runWall(ER.minX, ER.minZ, ER.maxX, ER.minZ);
      runWall(ER.minX, ER.minZ, ER.minX, ER.maxZ);
      runWall(ER.maxX, ER.minZ, ER.maxX, ER.maxZ);
      // Gate pillars flanking the entrance (taller, carry the name sign)
      for (const px of [TOWN.estatesGateX - 15, TOWN.estatesGateX + 15]) {
        boxInto(wallGeos, 1.6, 5.6, 1.6, px, 2.8, ER.maxZ);
        boxInto(capGeos, 2.1, 0.4, 2.1, px, 5.8, ER.maxZ);
        const ball = new THREE.SphereGeometry(0.55, 10, 8);
        ball.translate(px, 6.35, ER.maxZ);
        capGeos.push(ball);
      }
      addMergedGroup(town, wallGeos, stucco, true, true);
      addMergedGroup(town, capGeos, std(0xcfc3a8, 0.9, 0), true, true);

      const sign = makeSign(['PALMETTO ESTATES'], 17, 2.6, '#274035', '#f0e2b8');
      sign.position.set(TOWN.estatesGateX, 4.15, ER.maxZ + 0.85);
      town.add(sign);
      const signBack = new THREE.Mesh(new THREE.BoxGeometry(17.4, 2.9, 0.25), std(0x274035, 0.7, 0.1));
      signBack.position.set(TOWN.estatesGateX, 4.15, ER.maxZ + 0.55);
      signBack.castShadow = true;
      town.add(signBack);

      // Guardhouse beside the gate drive
      const gh = new THREE.Group();
      gh.position.set(-184, 0, -1104);
      const ghWalls: THREE.BufferGeometry[] = [];
      boxInto(ghWalls, 8, 3.2, 6, 0, 1.6, 0);
      addMergedGroup(gh, ghWalls, stucco, true, true);
      const ghRoof = createHippedTileRoofGeometry(8, 6, 1.7);
      ghRoof.translate(0, 3.2, 0);
      const ghRoofMesh = new THREE.Mesh(ghRoof, roofMatFor(0x7a4a38));
      ghRoofMesh.castShadow = true;
      gh.add(ghRoofMesh);
      const ghGlass: THREE.BufferGeometry[] = [];
      boxInto(ghGlass, 3.2, 1.3, 0.12, -1.4, 2.0, 3.04);
      boxInto(ghGlass, 0.12, 1.3, 3.2, -4.04, 2.0, 0);
      boxInto(ghGlass, 0.12, 1.3, 6.2, 4.04, 2.0, 0);
      addMergedGroup(gh, ghGlass, glassMat, false, false);
      const ghDoor = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.3, 0.12), std(0x4a3423, 0.8, 0));
      ghDoor.position.set(2.4, 1.15, 3.04);
      gh.add(ghDoor);
      town.add(gh);

      // Raised barrier arm at the gate
      const armGroup = new THREE.Group();
      armGroup.position.set(-207.5, 1.05, ER.maxZ - 1.5);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.15, 0.7), std(0xd8d3c8, 0.7, 0.2));
      post.position.y = -0.5;
      post.castShadow = true;
      armGroup.add(post);
      const armPivot = new THREE.Group();
      armPivot.rotation.z = 1.25;
      for (let i = 0; i < 6; i++) {
        const seg = new THREE.Mesh(
          new THREE.BoxGeometry(1.05, 0.16, 0.3),
          std(i % 2 === 0 ? 0xc03428 : 0xf2f0ea, 0.6, 0.1),
        );
        seg.position.x = 0.55 + i * 1.05;
        seg.castShadow = true;
        armPivot.add(seg);
      }
      armGroup.add(armPivot);
      town.add(armGroup);
    }

    // ── Palmetto Estates mansions on manicured lawns (hollow, enterable) ──
    {
      const trimMat = std(0xf6f1e6, 0.8, 0);
      const doorMat = std(0x4a3423, 0.75, 0.05);
      const hedgeMat = std(0x2e5d33, 1.0, 0);
      const lawnMats = [lawnMat, lawnMat, lawnMat];
      const driveMat = concreteMat;
      const poolWaterMat = std(0x3ec6e0, 0.15, 0.1);
      const shutterMat = std(0x35543f, 0.9, 0);
      const lanternMat = new THREE.MeshStandardMaterial({
        color: 0x3a2f22, emissive: 0xffc978, emissiveIntensity: 1.6, roughness: 0.6,
      });
      const interiorWallMat = std(0xe9e1cf, 0.92, 0);
      const ceilingMat = std(0xf2ecdf, 0.95, 0);
      const paneGlassMat = new THREE.MeshStandardMaterial({
        color: 0xa8d8ea, roughness: 0.08, metalness: 0.25, transparent: true, opacity: 0.34, side: THREE.DoubleSide,
      });
      const garageDoorMat = std(0xd8d3c4, 0.55, 0.35);
      const goldMat = std(0xd8a832, 0.28, 0.92);
      const lampShadeMat = new THREE.MeshStandardMaterial({
        color: 0xf5dfae, emissive: 0xffc06a, emissiveIntensity: 1.1, roughness: 0.7,
      });

      const blocksFor = (variant: number) => ESTATE_VARIANT_BLOCKS[variant];

      for (const lot of ESTATE_LOTS) {
        const g = new THREE.Group();
        g.position.set(lot.x, 0, lot.z);
        g.rotation.y = lot.facing > 0 ? 0 : Math.PI;
        const wallGeos: THREE.BufferGeometry[] = [];
        const roofGeos: THREE.BufferGeometry[] = [];
        const glassGeos: THREE.BufferGeometry[] = [];
        const trimGeos: THREE.BufferGeometry[] = [];
        const darkGeos: THREE.BufferGeometry[] = [];
        const shutterGeos: THREE.BufferGeometry[] = [];
        const lanternGeos: THREE.BufferGeometry[] = [];
        const blocks = blocksFor(lot.variant);
        const house = ESTATE_HOUSES[ESTATE_LOTS.indexOf(lot)];
        for (const b of blocks) {
          const roof = createHippedTileRoofGeometry(b.w, b.d, b.h > 6 ? 2.6 : 1.9);
          roof.translate(b.x, b.h, b.z);
          roofGeos.push(roof);
          // Corner trim pilasters
          for (const cx of [-b.w / 2, b.w / 2]) {
            for (const cz of [-b.d / 2, b.d / 2]) {
              boxInto(trimGeos, 0.5, b.h, 0.5, b.x + cx, b.h / 2, b.z + cz);
            }
          }
        }
        // Hollow shell: segmented exterior walls (stucco) + interior partitions
        // + wood floors + ceilings + real window glass, all from the shared layout.
        const partGeos: THREE.BufferGeometry[] = [];
        const ceilGeos: THREE.BufferGeometry[] = [];
        const floorGeos: THREE.BufferGeometry[] = [];
        const paneGeos: THREE.BufferGeometry[] = [];
        for (const seg of house.shellBoxes) {
          boxInto(wallGeos, seg.w, seg.y1 - seg.y0, seg.d, seg.x, (seg.y0 + seg.y1) / 2, seg.z);
        }
        for (const seg of house.partitionBoxes) {
          boxInto(partGeos, seg.w, seg.y1 - seg.y0, seg.d, seg.x, (seg.y0 + seg.y1) / 2, seg.z);
        }
        for (const f of house.floors) {
          boxInto(floorGeos, f.w, 0.12, f.d, f.x, ESTATE_FLOOR_Y - 0.06, f.z);
        }
        for (const c of house.ceilings) {
          boxInto(ceilGeos, c.w, 0.18, c.d, c.x, c.y, c.z);
        }
        for (const pane of house.glassPanes) {
          const cy = (pane.y0 + pane.y1) / 2;
          const ch = pane.y1 - pane.y0;
          if (pane.axis === 'x') {
            boxInto(paneGeos, pane.w, ch, 0.05, pane.x, cy, pane.z);
            boxInto(trimGeos, pane.w + 0.18, 0.12, 0.14, pane.x, pane.y0 - 0.03, pane.z);
            boxInto(trimGeos, pane.w + 0.18, 0.12, 0.14, pane.x, pane.y1 + 0.03, pane.z);
            boxInto(trimGeos, 0.12, ch, 0.14, pane.x - pane.w / 2 - 0.03, cy, pane.z);
            boxInto(trimGeos, 0.12, ch, 0.14, pane.x + pane.w / 2 + 0.03, cy, pane.z);
          } else {
            boxInto(paneGeos, 0.05, ch, pane.w, pane.x, cy, pane.z);
            boxInto(trimGeos, 0.14, 0.12, pane.w + 0.18, pane.x, pane.y0 - 0.03, pane.z);
            boxInto(trimGeos, 0.14, 0.12, pane.w + 0.18, pane.x, pane.y1 + 0.03, pane.z);
            boxInto(trimGeos, 0.14, ch, 0.12, pane.x, cy, pane.z - pane.w / 2 - 0.03);
            boxInto(trimGeos, 0.14, ch, 0.12, pane.x, cy, pane.z + pane.w / 2 + 0.03);
          }
        }
        const main = blocks[0];
        const frontDoor = house.doors[0];
        // Chimney with cap, front dormers, wall AC — modelled detail (colliders in cityData).
        boxInto(darkGeos, 1.1, 2.4, 1.1, main.x + main.w * 0.28, main.h + 1.5, main.z - 1);
        boxInto(trimGeos, 1.5, 0.28, 1.5, main.x + main.w * 0.28, main.h + 2.75, main.z - 1);
        for (const dx of [-main.w * 0.25, main.w * 0.25]) {
          boxInto(wallGeos, 1.7, 1.5, 1.3, main.x + dx, main.h + 0.8, main.z + main.d / 2 - 1.1);
          const droof = createHippedTileRoofGeometry(2.0, 1.6, 0.85);
          droof.translate(main.x + dx, main.h + 1.55, main.z + main.d / 2 - 1.1);
          roofGeos.push(droof);
          boxInto(glassGeos, 1.0, 0.95, 0.12, main.x + dx, main.h + 0.85, main.z + main.d / 2 - 0.42);
        }
        boxInto(darkGeos, 0.55, 1.0, 1.4, main.x - main.w / 2 - 0.3, 1.3, main.z + (lot.variant === 2 ? 2 : 3.8));
        // Upper fake window row on tall main blocks (opaque panes above the ceiling line)
        if (main.h >= 6.5) {
          for (const off of [-0.38, -0.2, 0.2, 0.38]) {
            const wx = main.x + off * main.w;
            if (Math.abs(wx - frontDoor.cx) < 2.4) continue;
            if (lot.variant === 2 && Math.abs(wx) < 4.4) continue; // wing tower in front
            boxInto(glassGeos, 1.7, 1.5, 0.14, wx, 5.2, main.z + main.d / 2 + 0.2);
            boxInto(shutterGeos, 0.55, 1.5, 0.1, wx - 1.15, 5.2, main.z + main.d / 2 + 0.21);
            boxInto(shutterGeos, 0.55, 1.5, 0.1, wx + 1.15, 5.2, main.z + main.d / 2 + 0.21);
          }
        }
        // Portico over the front door: slab roof on columns, porch slab + step
        // (tops at ESTATE_FLOOR_Y / ESTATE_STEP_Y — physics lifts match exactly)
        const gar = blocks[2];
        boxInto(trimGeos, 7, 0.32, 3.2, frontDoor.cx, 3.85, frontDoor.cz + 1.6);
        for (const cx of [-3, -1, 1, 3]) {
          cylInto(trimGeos, 0.22, 0.26, 3.65, 10, frontDoor.cx + cx, ESTATE_FLOOR_Y + 1.82, frontDoor.cz + 3.0);
        }
        boxInto(trimGeos, 6.4, ESTATE_FLOOR_Y, 3.0, frontDoor.cx, ESTATE_FLOOR_Y / 2, frontDoor.cz + 1.5);
        boxInto(trimGeos, 5.6, 0.09, 1.3, frontDoor.cx, 0.045, frontDoor.cz + 3.65);
        // Entry lanterns flanking the front door
        for (const lx of [-1.35, 1.35]) {
          boxInto(lanternGeos, 0.24, 0.36, 0.24, frontDoor.cx + lx, 2.7, frontDoor.cz + 0.2);
        }
        addMergedGroup(g, wallGeos, stuccoMat(lot.wallColor), true, true);
        addMergedGroup(g, roofGeos, roofMatFor(lot.roofColor), true, true);
        addMergedGroup(g, glassGeos, glassMat, false, false);
        addMergedGroup(g, trimGeos, trimMat, true, true);
        addMergedGroup(g, darkGeos, std(0x6b5a4a, 0.85, 0.1), true, true);
        addMergedGroup(g, shutterGeos, shutterMat, false, false);
        addMergedGroup(g, lanternGeos, lanternMat, false, false);
        addMergedGroup(g, partGeos, interiorWallMat, true, true);
        addMergedGroup(g, ceilGeos, ceilingMat, false, true);
        addMergedGroup(g, paneGeos, paneGlassMat, false, false);
        const floorMat = house.tier === 2 ? std(0xd9d2c2, 0.35, 0.05) : std(0x8a5f3d, 0.68, 0);
        addMergedGroup(g, floorGeos, floorMat, false, true);

        // ── Furnishings (merged boxes grouped by colour/material) ──
        const furnByMat = new Map<string, THREE.BufferGeometry[]>();
        const lampGeos: THREE.BufferGeometry[] = [];
        const canopyGeos: THREE.BufferGeometry[] = [];
        const furnList = (color: number, rough = 0.85, metal = 0): THREE.BufferGeometry[] => {
          const key = `${color}|${rough}|${metal}`;
          let list = furnByMat.get(key);
          if (!list) {
            list = [];
            furnByMat.set(key, list);
          }
          return list;
        };
        const fb = (color: number, w: number, h: number, d: number, x: number, y: number, z: number, rough = 0.85, metal = 0, ry = 0) => {
          boxInto(furnList(color, rough, metal), w, h, d, x, y, z, ry);
        };
        const fcyl = (color: number, rt: number, rb: number, h: number, seg: number, x: number, y: number, z: number, rough = 0.85, metal = 0, rx = 0, ry = 0, rz = 0) => {
          cylInto(furnList(color, rough, metal), rt, rb, h, seg, x, y, z, rx, ry, rz);
        };
        const BOOK_COLORS = [0x8a3b2e, 0x2e5a7a, 0x6b7a3a, 0x7a5a8a, 0xb58a4a, 0x3a3f46];
        const drawBookshelf = (fu: EstateFurniture, seed: number) => {
          const L = Math.max(fu.w, fu.d);
          const D = 0.38;
          const ax = fu.axis === 'x';
          const backOff = -fu.face * (D / 2 - 0.03);
          const frame = fu.color;
          const bx = (u: number, v: number) => (ax ? fu.x + u : fu.x + v);
          const bz = (u: number, v: number) => (ax ? fu.z + v : fu.z + u);
          // Back panel + end panels + shelves
          fb(frame, ax ? L : 0.05, 1.62, ax ? 0.05 : L, bx(0, backOff), fu.y0 + 0.81, bz(0, backOff));
          for (const s of [-1, 1]) {
            fb(frame, ax ? 0.06 : D, 1.62, ax ? D : 0.06, bx(s * (L / 2 - 0.03), 0), fu.y0 + 0.81, bz(s * (L / 2 - 0.03), 0));
          }
          for (let lvl = 0; lvl < 4; lvl++) {
            const sy = fu.y0 + 0.06 + lvl * 0.4;
            fb(frame, ax ? L : D, 0.05, ax ? D : L, fu.x, sy, fu.z);
            // Book row
            let u = -L / 2 + 0.12;
            let bi = seed * 7 + lvl * 13;
            while (u < L / 2 - 0.18) {
              const bw = 0.05 + ((bi * 37) % 10) / 220;
              const bh = 0.24 + ((bi * 53) % 10) / 90;
              const bc = BOOK_COLORS[bi % BOOK_COLORS.length];
              fb(bc, ax ? bw : D - 0.14, bh, ax ? D - 0.14 : bw, bx(u + bw / 2, fu.face * 0.04), sy + 0.025 + bh / 2, bz(u + bw / 2, fu.face * 0.04), 0.9);
              u += bw + 0.012;
              bi++;
            }
          }
        };
        house.furniture.forEach((fu, fi) => {
          const { x, z, w, d, y0, color } = fu;
          const alongX = fu.axis === 'x';
          switch (fu.kind) {
            case 'rug': {
              fb(color, w, 0.03, d, x, y0 + 0.015, z, 1);
              const inner = new THREE.Color(color).offsetHSL(0, 0, 0.09).getHex();
              fb(inner, Math.max(0.4, w - 0.55), 0.036, Math.max(0.4, d - 0.55), x, y0 + 0.018, z, 1);
              break;
            }
            case 'sofa':
            case 'armchair': {
              fb(color, w, 0.34, d, x, y0 + 0.28, z, 1);
              fb(color, w, 0.16, d, x, y0 + 0.5, z, 1);
              const backOff = -fu.face;
              if (alongX) {
                fb(color, w, 0.72, 0.24, x, y0 + 0.62, z + backOff * (d / 2 - 0.12), 1);
                for (const s of [-1, 1]) fb(color, 0.24, 0.55, d, x + s * (w / 2 - 0.12), y0 + 0.55, z, 1);
                const n = fu.kind === 'sofa' ? 3 : 1;
                for (let i = 0; i < n; i++) {
                  const cx = x + (n === 1 ? 0 : -w / 2 + (w / n) * (i + 0.5));
                  fb(color, n === 1 ? w - 0.55 : w / n - 0.34, 0.12, d - 0.42, cx, y0 + 0.6, z + fu.face * 0.06, 1);
                }
              } else {
                fb(color, 0.24, 0.72, d, x + backOff * (w / 2 - 0.12), y0 + 0.62, z, 1);
                for (const s of [-1, 1]) fb(color, w, 0.55, 0.24, x, y0 + 0.55, z + s * (d / 2 - 0.12), 1);
                const n = fu.kind === 'sofa' ? 3 : 1;
                for (let i = 0; i < n; i++) {
                  const cz = z + (n === 1 ? 0 : -d / 2 + (d / n) * (i + 0.5));
                  fb(color, w - 0.42, 0.12, n === 1 ? d - 0.55 : d / n - 0.34, x + fu.face * 0.06, y0 + 0.6, cz, 1);
                }
              }
              break;
            }
            case 'coffeeTable': {
              fb(color, w, 0.07, d, x, y0 + 0.4, z, 0.6);
              fb(color, w * 0.85, 0.05, d * 0.8, x, y0 + 0.12, z, 0.6);
              for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
                fb(color, 0.07, 0.38, 0.07, x + sx * (w / 2 - 0.09), y0 + 0.19, z + sz * (d / 2 - 0.09), 0.6);
              }
              break;
            }
            case 'sideTable': {
              fcyl(color, w / 2, w / 2, 0.05, 14, x, y0 + 0.6, z, 0.6);
              fcyl(color, 0.035, 0.035, 0.56, 8, x, y0 + 0.3, z, 0.5, 0.4);
              fcyl(color, 0.16, 0.18, 0.04, 12, x, y0 + 0.02, z, 0.5, 0.4);
              break;
            }
            case 'tvConsole': {
              fb(color, w, 0.5, d, x, y0 + 0.27, z, 0.65);
              fb(0xd8d2c2, w + 0.06, 0.05, d + 0.08, x, y0 + 0.545, z, 0.4);
              break;
            }
            case 'tv': {
              const L = Math.max(w, d);
              if (alongX) {
                fb(0x14181e, L, 0.88, 0.09, x, y0 + 0.52, z, 0.35, 0.3);
                fb(0x24384e, L - 0.14, 0.74, 0.02, x, y0 + 0.52, z + fu.face * 0.055, 0.18, 0.3);
              } else {
                fb(0x14181e, 0.09, 0.88, L, x, y0 + 0.52, z, 0.35, 0.3);
                fb(0x24384e, 0.02, 0.74, L - 0.14, x + fu.face * 0.055, y0 + 0.52, z, 0.18, 0.3);
              }
              fb(0x14181e, alongX ? 0.3 : 0.12, 0.12, alongX ? 0.12 : 0.3, x, y0 + 0.06, z, 0.4, 0.3);
              break;
            }
            case 'floorLamp': {
              fcyl(color, 0.16, 0.18, 0.04, 12, x, y0 + 0.02, z, 0.5, 0.4);
              fcyl(color, 0.025, 0.025, 1.5, 8, x, y0 + 0.78, z, 0.4, 0.6);
              cylInto(lampGeos, 0.17, 0.23, 0.3, 12, x, y0 + 1.62, z);
              break;
            }
            case 'bookshelf':
              drawBookshelf(fu, fi + house.lotIndex);
              break;
            case 'piano': {
              fb(color, w, 0.34, d, x, y0 + 0.8, z, 0.28, 0.15);
              fb(color, w, 0.1, d * 0.92, x, y0 + 0.55, z - d * 0.04, 0.28, 0.15);
              const lid = new THREE.BoxGeometry(w, 0.06, d * 0.95);
              lid.translate(0, 0, d * 0.475);
              lid.rotateX(-0.55);
              lid.translate(x, y0 + 0.98, z - d * 0.475);
              furnList(color, 0.28, 0.15).push(lid);
              for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
                fcyl(color, 0.05, 0.06, 0.62, 8, x + lx * (w / 2 - 0.14), y0 + 0.31, z + lz * (d / 2 - 0.14), 0.3, 0.15);
              }
              fb(0xf2efe4, w * 0.88, 0.05, 0.26, x, y0 + 0.74, z + fu.face * (d / 2 - 0.08), 0.5);
              fb(color, 1.1, 0.08, 0.32, x, y0 + 0.48, z + fu.face * (d / 2 + 0.42), 0.35, 0.1);
              fb(color, 0.08, 0.45, 0.08, x - 0.45, y0 + 0.23, z + fu.face * (d / 2 + 0.42), 0.35, 0.1);
              fb(color, 0.08, 0.45, 0.08, x + 0.45, y0 + 0.23, z + fu.face * (d / 2 + 0.42), 0.35, 0.1);
              break;
            }
            case 'kitchenCounter':
            case 'kitchenIsland': {
              fb(color, w, 0.88, d, x, y0 + 0.44, z, 0.7);
              fb(0xd8d2c2, w + 0.08, 0.06, d + 0.1, x, y0 + 0.92, z, 0.35);
              if (fu.kind === 'kitchenCounter') {
                fb(0x8f969e, 0.72, 0.03, 0.44, x - w * 0.22, y0 + 0.96, z, 0.3, 0.85);
                fcyl(0x8f969e, 0.025, 0.025, 0.3, 8, x - w * 0.22, y0 + 1.1, z - 0.18, 0.3, 0.85);
              }
              break;
            }
            case 'stool': {
              fcyl(color, 0.21, 0.21, 0.06, 14, x, y0 + 0.62, z, 0.6);
              fcyl(0x6e4a2f, 0.035, 0.035, 0.58, 8, x, y0 + 0.3, z, 0.5, 0.4);
              fcyl(0x6e4a2f, 0.17, 0.19, 0.04, 12, x, y0 + 0.02, z, 0.5, 0.4);
              break;
            }
            case 'fridge': {
              fb(color, w, 1.85, d, x, y0 + 0.925, z, 0.35, 0.8);
              fb(0x4a5058, 0.04, 1.5, 0.04, x - fu.face * (w / 2 + 0.01) * (alongX ? 1 : 0), y0 + 0.95, z, 0.4, 0.6);
              break;
            }
            case 'diningTable': {
              fb(color, w, 0.08, d, x, y0 + 0.74, z, 0.55);
              for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
                fb(color, 0.09, 0.72, 0.09, x + sx * (w / 2 - 0.12), y0 + 0.36, z + sz * (d / 2 - 0.12), 0.55);
              }
              break;
            }
            case 'diningChair': {
              fb(color, w, 0.06, d, x, y0 + 0.46, z, 0.6);
              if (alongX) fb(color, w, 0.52, 0.07, x, y0 + 0.75, z - fu.face * (d / 2 - 0.035), 0.6);
              else fb(color, 0.07, 0.52, d, x - fu.face * (w / 2 - 0.035), y0 + 0.75, z, 0.6);
              for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
                fb(color, 0.05, 0.44, 0.05, x + sx * (w / 2 - 0.06), y0 + 0.22, z + sz * (d / 2 - 0.06), 0.6);
              }
              break;
            }
            case 'sideboard': {
              fb(color, w, 0.82, d, x, y0 + 0.42, z, 0.65);
              fb(0xd8d2c2, w + 0.04, 0.05, d + 0.04, x, y0 + 0.855, z, 0.4);
              if (alongX) {
                fcyl(0x3f6d8f, 0.07, 0.09, 0.3, 10, x - w * 0.3, y0 + 1.03, z, 0.4);
                fcyl(0xb58a4a, 0.06, 0.08, 0.24, 10, x + w * 0.28, y0 + 1.0, z, 0.4);
              }
              break;
            }
            case 'consoleTable': {
              fb(color, w, 0.06, d, x, y0 + 0.83, z, 0.55);
              for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
                fb(color, 0.05, 0.8, 0.05, x + sx * (w / 2 - 0.06), y0 + 0.4, z + sz * (d / 2 - 0.06), 0.55);
              }
              break;
            }
            case 'bed': {
              fb(0x5d4030, w, 0.3, d, x, y0 + 0.2, z, 0.7);
              fb(0xf2efe6, w - 0.14, 0.24, d - 0.14, x, y0 + 0.47, z, 0.9);
              fb(color, w - 0.1, 0.12, d * 0.58, x, y0 + 0.62, z + fu.face * d * 0.16, 1);
              if (alongX) {
                fb(0x5d4030, w, 0.95, 0.12, x, y0 + 0.68, z - fu.face * (d / 2 - 0.06), 0.7);
                for (const s of [-1, 1]) fb(0xf6f2e8, w * 0.38, 0.14, 0.42, x + s * w * 0.24, y0 + 0.64, z - fu.face * (d / 2 - 0.42), 0.95);
              } else {
                fb(0x5d4030, 0.12, 0.95, d, x - fu.face * (w / 2 - 0.06), y0 + 0.68, z, 0.7);
                for (const s of [-1, 1]) fb(0xf6f2e8, 0.42, 0.14, d * 0.38, x - fu.face * (w / 2 - 0.42), y0 + 0.64, z + s * d * 0.24, 0.95);
              }
              break;
            }
            case 'nightstand':
            case 'desk':
            case 'dresser':
            case 'wardrobe': {
              const hh = fu.kind === 'wardrobe' ? 2.1 : fu.kind === 'desk' ? 0.06 : fu.kind === 'nightstand' ? 0.55 : 0.85;
              if (fu.kind === 'desk') {
                fb(color, w, 0.07, d, x, y0 + 0.75, z, 0.55);
                fb(color, 0.55, 0.68, d - 0.12, x + (alongX ? w / 2 - 0.32 : 0), y0 + 0.36, z + (alongX ? 0 : d / 2 - 0.32), 0.6);
                fb(color, 0.08, 0.7, d - 0.12, x - (alongX ? w / 2 - 0.08 : 0), y0 + 0.35, z, 0.6);
              } else {
                fb(color, w, hh, d, x, y0 + hh / 2, z, 0.65);
                if (fu.kind === 'dresser' || fu.kind === 'wardrobe') {
                  fb(0xd8d2c2, w + 0.05, 0.05, d + 0.05, x, y0 + hh + 0.025, z, 0.4);
                }
                if (fu.kind === 'nightstand') {
                  fb(0x3a2c1c, alongX ? w - 0.12 : 0.03, 0.05, alongX ? 0.03 : d - 0.12, x + (alongX ? 0 : fu.face * (w / 2 + 0.005)), y0 + 0.4, z + (alongX ? fu.face * (d / 2 + 0.005) : 0), 0.6);
                }
              }
              break;
            }
            case 'deskChair': {
              fb(color, w, 0.07, d, x, y0 + 0.48, z, 0.7);
              if (alongX) fb(color, w, 0.55, 0.07, x, y0 + 0.82, z - fu.face * (d / 2 - 0.035), 0.7);
              else fb(color, 0.07, 0.55, d, x - fu.face * (w / 2 - 0.035), y0 + 0.82, z, 0.7);
              fcyl(0x4a5058, 0.035, 0.035, 0.44, 8, x, y0 + 0.24, z, 0.35, 0.8);
              fcyl(0x4a5058, 0.24, 0.26, 0.04, 12, x, y0 + 0.02, z, 0.35, 0.8);
              break;
            }
            case 'workbench': {
              fb(color, w, 0.12, d, x, y0 + 0.9, z, 0.6);
              fb(color, w * 0.9, 0.06, d * 0.8, x, y0 + 0.25, z, 0.6);
              for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
                fb(color, 0.09, 0.85, 0.09, x + sx * (w / 2 - 0.1), y0 + 0.44, z + sz * (d / 2 - 0.1), 0.6);
              }
              fb(0x3a3f46, 0.22, 0.18, 0.18, x - w / 2 + 0.25, y0 + 1.05, z, 0.4, 0.7);
              break;
            }
            case 'toolCabinet': {
              fb(color, w, 1.12, d, x, y0 + 0.56, z, 0.45, 0.3);
              for (let i = 0; i < 3; i++) {
                fb(0xb9bdc0, w - 0.16, 0.07, 0.03, x, y0 + 0.3 + i * 0.32, z + fu.face * (d / 2 + 0.01), 0.35, 0.7);
              }
              break;
            }
            case 'tireStack': {
              for (let i = 0; i < 3; i++) fcyl(color, 0.34, 0.34, 0.23, 16, x, y0 + 0.12 + i * 0.24, z, 0.95);
              break;
            }
            case 'shelfUnit': {
              const L = Math.max(w, d);
              for (const s of [-1, 1]) {
                fb(color, alongX ? 0.06 : w, 1.7, alongX ? d : 0.06, alongX ? x + s * (L / 2 - 0.03) : x, y0 + 0.85, alongX ? z : z + s * (L / 2 - 0.03), 0.5, 0.5);
              }
              for (let lvl = 0; lvl < 4; lvl++) {
                const sy = y0 + 0.12 + lvl * 0.42;
                fb(color, alongX ? L : w, 0.05, alongX ? d : L, x, sy, z, 0.5, 0.5);
                for (let bi = 0; bi < 3; bi++) {
                  const off = (bi - 1) * (L / 3.4);
                  const bx2 = alongX ? x + off : x;
                  const bz2 = alongX ? z : z + off;
                  if ((bi + lvl + fi) % 2 === 0) {
                    fb(0xa98a5f, alongX ? 0.42 : w - 0.12, 0.3, alongX ? d - 0.12 : 0.42, bx2, sy + 0.18, bz2, 0.95);
                  } else {
                    fcyl(0xd8d3c4, 0.09, 0.09, 0.24, 10, bx2, sy + 0.15, bz2, 0.5, 0.3);
                  }
                }
              }
              break;
            }
            case 'plantPot': {
              fcyl(color, 0.27, 0.2, 0.36, 12, x, y0 + 0.18, z, 0.9);
              fcyl(0x4a7d3a, 0.05, 0.07, 0.4, 8, x, y0 + 0.55, z, 1);
              const can1 = new THREE.IcosahedronGeometry(0.44, 1);
              can1.translate(x, y0 + 0.92, z);
              canopyGeos.push(can1);
              const can2 = new THREE.IcosahedronGeometry(0.3, 1);
              can2.translate(x + 0.18, y0 + 1.18, z + 0.1);
              canopyGeos.push(can2);
              break;
            }
            case 'bench': {
              fb(color, w, 0.09, d, x, y0 + 0.46, z, 0.65);
              fb(color, alongX ? 0.08 : w, 0.42, alongX ? d : 0.08, x + (alongX ? -w / 2 + 0.12 : 0), y0 + 0.21, z + (alongX ? 0 : -d / 2 + 0.12), 0.65);
              fb(color, alongX ? 0.08 : w, 0.42, alongX ? d : 0.08, x + (alongX ? w / 2 - 0.12 : 0), y0 + 0.21, z + (alongX ? 0 : d / 2 - 0.12), 0.65);
              break;
            }
            case 'pedestal': {
              fb(color, w, 1.05, d, x, y0 + 0.525, z, 0.5);
              fb(color, w + 0.14, 0.08, d + 0.14, x, y0 + 1.09, z, 0.5);
              break;
            }
            case 'chandelier': {
              fcyl(0x8a6d2f, 0.03, 0.03, 0.85, 8, x, y0 + 0.55, z, 0.35, 0.8);
              fcyl(0x8a6d2f, 0.16, 0.2, 0.1, 12, x, y0 + 0.16, z, 0.3, 0.85);
              for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                const s = new THREE.SphereGeometry(0.075, 10, 8);
                s.translate(x + Math.cos(a) * 0.34, y0 + 0.3, z + Math.sin(a) * 0.34);
                lampGeos.push(s);
              }
              break;
            }
            case 'wineRack': {
              fb(color, w, 0.5, d, x, y0 + 0.05, z, 0.6);
              for (let r = 0; r < 2; r++) {
                for (let i = 0; i < 4; i++) {
                  fcyl(0x1e3a24, 0.045, 0.045, 0.34, 8, x - w / 2 + 0.18 + i * 0.22, y0 + 0.22 + r * 0.2, z + fu.face * 0.1, 0.3, 0.1, Math.PI / 2);
                }
              }
              break;
            }
            case 'safe': {
              fb(color, w, 1.0, d, x, y0 + 0.5, z, 0.45, 0.55);
              fb(0x4a5058, w - 0.18, 0.82, 0.05, x, y0 + 0.5, z + fu.face * (d / 2 + 0.01), 0.4, 0.6);
              fcyl(0xd8d3c4, 0.07, 0.07, 0.05, 12, x, y0 + 0.62, z + fu.face * (d / 2 + 0.05), 0.3, 0.8, Math.PI / 2);
              break;
            }
            case 'surfboard': {
              const sb = new THREE.BoxGeometry(0.55, 2.3, 0.07);
              sb.translate(0, 1.15, 0);
              sb.rotateX(-0.14);
              sb.translate(x, y0, z);
              furnList(color, 0.4).push(sb);
              break;
            }
          }
        });
        for (const dec of house.wallDecor) {
          const mirror = new THREE.Mesh(
            dec.axis === 'x' ? new THREE.BoxGeometry(dec.w, dec.h, 0.06) : new THREE.BoxGeometry(0.06, dec.h, dec.w),
            std(0xcfe4ee, 0.08, 0.9),
          );
          mirror.position.set(dec.x, dec.y, dec.z);
          g.add(mirror);
        }

        // ── Alarm keypad by the front door + the hidden code note ──
        {
          const panel = house.alarmPanel;
          const panelMat = std(0x2c3138, 0.5, 0.4);
          const keypad = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.46, 0.1), panelMat);
          keypad.position.set(panel.x, ESTATE_FLOOR_Y + 1.42, panel.z);
          keypad.castShadow = true;
          g.add(keypad);
          const lampMat = new THREE.MeshStandardMaterial({
            color: 0x331111, emissive: 0xff2a2a, emissiveIntensity: 0.2, roughness: 0.4,
          });
          const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), lampMat);
          lamp.position.set(panel.x, ESTATE_FLOOR_Y + 1.58, panel.z - 0.06);
          g.add(lamp);
          estateAlarmLamps.set(house.lotIndex, { mat: lampMat, state: 'off' });
          for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) {
              const btn = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.02), std(0xb9bdc0, 0.4, 0.6));
              btn.position.set(panel.x - 0.085 + c * 0.085, ESTATE_FLOOR_Y + 1.32 - r * 0.1, panel.z - 0.055);
              g.add(btn);
            }
          }
          // Exterior siren box over the garage doors (via furniture merge lists)
          fb(0x2c3138, 0.36, 0.2, 0.14, gar.x, gar.h - 0.3, gar.z + gar.d / 2 + 0.18, 0.5, 0.4);
          fb(0xa32a22, 0.2, 0.09, 0.1, gar.x, gar.h - 0.15, gar.z + gar.d / 2 + 0.18, 0.4);
          // The scribbled code note, hidden wherever the owners stashed it
          const note = house.alarmNote;
          const noteMat = new THREE.MeshStandardMaterial({
            color: 0xf5e98a, emissive: 0x8a7a30, emissiveIntensity: 0.38, roughness: 0.9,
          });
          if (note.kind === 'fridgeDoor') {
            const noteMesh = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.22, 0.16), noteMat);
            noteMesh.position.set(note.x, note.y, note.z);
            g.add(noteMesh);
          } else {
            const noteMesh = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.015, 0.13), noteMat);
            noteMesh.position.set(note.x, note.y, note.z);
            noteMesh.rotation.y = (house.lotIndex * 0.7) % Math.PI;
            g.add(noteMesh);
          }
        }

        // ── Working doors: front leaf (hinged) + garage sectional panels ──
        {
          const fd = frontDoor;
          const pivot = new THREE.Group();
          pivot.position.set(fd.cx - fd.w / 2, ESTATE_FLOOR_Y, fd.cz);
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(fd.w, 2.55, 0.1), doorMat);
          leaf.position.set(fd.w / 2, 1.28, 0);
          leaf.castShadow = true;
          pivot.add(leaf);
          for (const py of [0.75, 1.75]) {
            const panel = new THREE.Mesh(new THREE.BoxGeometry(fd.w - 0.5, 0.82, 0.04), std(0x3a2818, 0.7, 0.05));
            panel.position.set(fd.w / 2, py, 0.07);
            pivot.add(panel);
          }
          const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), goldMat);
          knob.position.set(fd.w - 0.2, 1.05, 0.11);
          pivot.add(knob);
          g.add(pivot);
          estateDoorAnims.set(fd.id, {
            t: 0, target: 0,
            apply: (t) => { pivot.rotation.y = t * 1.9; },
          });
        }
        {
          const gd = house.doors[1];
          const panels: THREE.Group[] = [];
          for (const s of [-1, 1]) {
            const pg = new THREE.Group();
            pg.position.set(gd.cx + s * (gd.w / 4), 0, gd.cz + 0.02);
            const slab = new THREE.Mesh(new THREE.BoxGeometry(gd.w / 2 - 0.06, 2.7, 0.12), garageDoorMat);
            slab.position.set(0, ESTATE_FLOOR_Y + 1.35, 0);
            slab.castShadow = true;
            pg.add(slab);
            for (const ly of [0.7, 1.45, 2.2]) {
              const seam = new THREE.Mesh(new THREE.BoxGeometry(gd.w / 2 - 0.06, 0.07, 0.04), std(0x9a9484, 0.6, 0.3));
              seam.position.set(0, ESTATE_FLOOR_Y + ly, 0.08);
              pg.add(seam);
            }
            g.add(pg);
            panels.push(pg);
          }
          estateDoorAnims.set(gd.id, {
            t: 0, target: 0,
            apply: (t) => {
              for (const pg of panels) {
                pg.position.y = t * 2.25;
                pg.rotation.x = -t * 0.38;
              }
            },
          });
          // Garage back side-door leaf, parked open against the back wall
          const backLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.15, 0.08), doorMat);
          backLeaf.position.set(gar.x - 3.2 + 0.95, ESTATE_FLOOR_Y + 1.08, gar.z - gar.d / 2 - 0.22);
          backLeaf.rotation.y = 0.5;
          backLeaf.castShadow = true;
          g.add(backLeaf);
        }

        // ── Back door leaf (hinged on its east edge, swings into the dining
        // room) + patio step onto the pool side ──
        {
          const bd = house.doors[2];
          const pivot = new THREE.Group();
          // Leaf sits proud of the outside face (like the front door) so it
          // catches light instead of reading as a black void in the wall
          pivot.position.set(bd.cx + bd.w / 2, ESTATE_FLOOR_Y, bd.cz - 0.12);
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(bd.w, 2.5, 0.1), doorMat);
          leaf.position.set(-bd.w / 2, 1.25, 0);
          leaf.castShadow = true;
          pivot.add(leaf);
          for (const py of [0.7, 1.7]) {
            for (const faceSign of [1, -1]) {
              const panel = new THREE.Mesh(new THREE.BoxGeometry(bd.w - 0.45, 0.8, 0.04), std(0x3a2818, 0.7, 0.05));
              panel.position.set(-bd.w / 2, py, faceSign * 0.07);
              pivot.add(panel);
            }
          }
          const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), goldMat);
          knob.position.set(-bd.w + 0.2, 1.05, 0.11);
          pivot.add(knob);
          const knobOut = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), goldMat);
          knobOut.position.set(-bd.w + 0.2, 1.05, -0.11);
          pivot.add(knobOut);
          g.add(pivot);
          estateDoorAnims.set(bd.id, {
            t: 0, target: 0,
            apply: (t) => { pivot.rotation.y = t * 1.9; },
          });
          // Patio slab (top at ESTATE_STEP_Y, matching the ground lift)
          fb(0xf6f1e6, 3.4, 0.09, 1.3, bd.cx, 0.045, bd.cz - 0.65, 0.8, 0);
        }

        // Furniture/panel merge lists finalize here (panel siren + patio slab
        // push into them from the sections above).
        for (const [key, geos] of furnByMat) {
          if (geos.length === 0) continue;
          const [c, r, m] = key.split('|').map(Number);
          addMergedGroup(g, geos, std(c, r, m), false, true);
        }
        addMergedGroup(g, lampGeos, lampShadeMat, false, false);
        addMergedGroup(g, canopyGeos, std(0x4a7d3a, 1, 0), true, false);

        // ── Stealable loot (one small mesh per item, hidden when stolen) ──
        {
          const gemMat = new THREE.MeshStandardMaterial({
            color: 0xbfeeff, emissive: 0x3a7aa8, emissiveIntensity: 0.5, roughness: 0.12, metalness: 0.2,
          });
          const lm = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.set(x, y, z);
            mesh.rotation.y = ry;
            mesh.castShadow = false;
            return mesh;
          };
          for (const item of ESTATE_LOOT) {
            if (item.lotIndex !== house.lotIndex) continue;
            const grp = new THREE.Group();
            // Lot-local position (loot world XZ is for prompts; visuals live in the lot group)
            const lot = ESTATE_LOTS[item.lotIndex];
            const lx = (item.x - lot.x) * lot.facing;
            const lz = (item.z - lot.z) * lot.facing;
            grp.position.set(lx, item.y, lz);
            grp.rotation.y = item.axis === 'z' ? Math.PI / 2 : 0;
            const silverMat = std(0xd6dbe2, 0.25, 0.9);
            switch (item.kind) {
              case 'cash': {
                grp.add(lm(new THREE.BoxGeometry(0.44, 0.15, 0.32), std(0x3a2e22, 0.6), 0, 0.08, 0));
                grp.add(lm(new THREE.BoxGeometry(0.3, 0.07, 0.2), std(0x4a7a3f, 0.85), 0, 0.19, 0));
                grp.add(lm(new THREE.BoxGeometry(0.18, 0.05, 0.05), std(0xb9bdc0, 0.4, 0.7), 0, 0.18, 0.18));
                break;
              }
              case 'gold': {
                grp.add(lm(new THREE.BoxGeometry(0.26, 0.07, 0.13), goldMat, -0.08, 0.035, 0, 0.15));
                grp.add(lm(new THREE.BoxGeometry(0.26, 0.07, 0.13), goldMat, 0.1, 0.035, 0.05, -0.2));
                grp.add(lm(new THREE.BoxGeometry(0.26, 0.07, 0.13), goldMat, 0, 0.105, 0.02, 0.5));
                break;
              }
              case 'jewelry': {
                grp.add(lm(new THREE.BoxGeometry(0.3, 0.11, 0.22), std(0x6b2340, 0.8), 0, 0.055, 0));
                for (const [gx, gz] of [[-0.08, 0], [0.02, 0.04], [0.1, -0.03]] as const) {
                  grp.add(lm(new THREE.OctahedronGeometry(0.045), gemMat, gx, 0.13, gz));
                }
                break;
              }
              case 'watch': {
                const band = lm(new THREE.TorusGeometry(0.11, 0.032, 8, 20), std(0x5d3a1e, 0.6), 0, 0.03, 0);
                band.rotation.x = Math.PI / 2;
                band.scale.set(1, 1, 0.5);
                grp.add(band);
                grp.add(lm(new THREE.CylinderGeometry(0.085, 0.085, 0.045, 16), goldMat, 0, 0.045, 0));
                break;
              }
              case 'laptop': {
                grp.add(lm(new THREE.BoxGeometry(0.34, 0.025, 0.24), std(0xb9bdc0, 0.35, 0.8), 0, 0.015, 0));
                const screen = lm(new THREE.BoxGeometry(0.34, 0.23, 0.015), std(0x14181e, 0.3, 0.4), 0, 0.13, -0.14);
                screen.rotation.x = -0.32;
                grp.add(screen);
                break;
              }
              case 'wine': {
                grp.add(lm(new THREE.BoxGeometry(0.42, 0.16, 0.3), std(0x8a5f3d, 0.8), 0, 0.08, 0));
                for (const bx of [-0.12, 0, 0.12]) {
                  grp.add(lm(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 10), std(0x1e3a24, 0.3), bx, 0.28, 0));
                  grp.add(lm(new THREE.CylinderGeometry(0.016, 0.03, 0.1, 8), std(0x1e3a24, 0.3), bx, 0.44, 0));
                  grp.add(lm(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 8), goldMat, bx, 0.5, 0));
                }
                break;
              }
              case 'painting': {
                const palette = [0x2e5a7a, 0x7a3b2e, 0x3f6d4a, 0x6b4a7a, 0xa85a2e];
                const cMain = palette[(item.lotIndex * 3 + item.id.length) % palette.length];
                grp.add(lm(new THREE.BoxGeometry(1.15, 0.85, 0.06), std(0x8a6d2f, 0.35, 0.65), 0, 0, 0));
                grp.add(lm(new THREE.BoxGeometry(0.98, 0.68, 0.02), std(cMain, 0.85), 0, 0, 0.04));
                grp.add(lm(new THREE.BoxGeometry(0.44, 0.3, 0.02), std(0xe8dcc0, 0.9), -0.16, 0.08, 0.055));
                break;
              }
              case 'tools': {
                grp.add(lm(new THREE.BoxGeometry(0.46, 0.24, 0.26), std(0xa32a22, 0.5, 0.3), 0, 0.12, 0));
                grp.add(lm(new THREE.BoxGeometry(0.2, 0.05, 0.06), std(0x2c2c30, 0.5, 0.5), 0, 0.27, 0));
                break;
              }
              case 'books': {
                grp.add(lm(new THREE.BoxGeometry(0.32, 0.055, 0.24), std(0x6b2340, 0.85), 0, 0.03, 0, 0.1));
                grp.add(lm(new THREE.BoxGeometry(0.3, 0.05, 0.22), std(0x2e5a7a, 0.85), 0, 0.08, 0, -0.15));
                grp.add(lm(new THREE.BoxGeometry(0.26, 0.045, 0.2), std(0xb58a4a, 0.85), 0, 0.125, 0, 0.3));
                break;
              }
              case 'diamond': {
                grp.add(lm(new THREE.BoxGeometry(0.26, 0.09, 0.26), std(0x7a1f3d, 0.85), 0, 0.045, 0));
                grp.add(lm(new THREE.OctahedronGeometry(0.11), gemMat, 0, 0.17, 0));
                break;
              }
              case 'handbag': {
                grp.add(lm(new THREE.BoxGeometry(0.36, 0.26, 0.13), std(0x8a2f3a, 0.55), 0, 0.13, 0));
                grp.add(lm(new THREE.BoxGeometry(0.36, 0.1, 0.02), std(0x6e2430, 0.55), 0, 0.21, 0.07));
                const handle = lm(new THREE.TorusGeometry(0.11, 0.02, 8, 16, Math.PI), std(0x4a2c1c, 0.5), 0, 0.26, 0);
                grp.add(handle);
                break;
              }
              case 'sculpture': {
                const bronze = std(0x7a5a33, 0.4, 0.8);
                grp.add(lm(new THREE.BoxGeometry(0.34, 0.18, 0.2), bronze, 0, 0.09, 0));
                grp.add(lm(new THREE.CylinderGeometry(0.055, 0.07, 0.12, 10), bronze, 0, 0.24, 0));
                grp.add(lm(new THREE.SphereGeometry(0.11, 14, 12), bronze, 0, 0.4, 0));
                break;
              }
              case 'silver': {
                grp.add(lm(new THREE.BoxGeometry(0.42, 0.07, 0.3), silverMat, 0, 0.035, 0));
                grp.add(lm(new THREE.BoxGeometry(0.3, 0.03, 0.2), std(0x8f969e, 0.35, 0.85), 0, 0.08, 0));
                break;
              }
            }
            g.add(grp);
            estateLootMeshes.set(item.id, grp);
          }
        }

        // Lot: lawn, driveway to the street, hedges, flower beds, optional pool
        // (surface tops sit ~1-2cm above the physics ground so feet rest flush)
        const lawn = new THREE.Mesh(new THREE.BoxGeometry(46, 0.1, 34), lawnMats[lot.variant]);
        lawn.position.set(0, -0.04, 2);
        lawn.receiveShadow = true;
        g.add(lawn);
        const driveGeos: THREE.BufferGeometry[] = [];
        // Driveway runs from the garage front all the way to the street edge;
        // the front walk runs from the entry steps to the sidewalk.
        const streetEdgeLocalZ = Math.abs(lot.streetZ - lot.z) - 6;
        const garFrontZ = gar.z + gar.d / 2;
        const driveLen = Math.max(6, streetEdgeLocalZ - garFrontZ);
        boxUvInto(driveGeos, 7.5, 0.14, driveLen, gar.x, -0.05, garFrontZ + driveLen / 2);
        const walkFrontZ = frontDoor.cz + 4.4;
        const walkLen = Math.max(3, streetEdgeLocalZ - walkFrontZ);
        boxUvInto(driveGeos, 2.6, 0.14, walkLen, frontDoor.cx, -0.05, walkFrontZ + walkLen / 2);
        addMergedGroup(g, driveGeos, driveMat, false, true);
        const hedgeGeos: THREE.BufferGeometry[] = [];
        // Front hedge in segments with gaps at the walkway + driveway (colliders mirror this).
        for (const [a, b] of [[-23, main.x - 1.9], [main.x + 1.9, gar.x - 4.2], [gar.x + 4.2, 23]] as Array<[number, number]>) {
          boxInto(hedgeGeos, b - a, 0.85, 1.1, (a + b) / 2, 0.42, 16.5);
        }
        boxInto(hedgeGeos, 1.1, 0.85, 30, -22.5, 0.42, 2);
        boxInto(hedgeGeos, 1.1, 0.85, 30, 22.5, 0.42, 2);
        boxInto(hedgeGeos, 3.4, 1.0, 1.2, -6, 0.5, main.z + main.d / 2 + 2.2);
        boxInto(hedgeGeos, 3.4, 1.0, 1.2, 6, 0.5, main.z + main.d / 2 + 2.2);
        addMergedGroup(g, hedgeGeos, hedgeMat, true, true);
        const flowerGeos: THREE.BufferGeometry[] = [];
        boxInto(flowerGeos, 5.5, 0.4, 0.9, frontDoor.cx - 5.6, 0.2, frontDoor.cz + 0.9);
        boxInto(flowerGeos, 5.5, 0.4, 0.9, frontDoor.cx + 5.6, 0.2, frontDoor.cz + 0.9);
        addMergedGroup(g, flowerGeos, std(lot.variant === 1 ? 0xd94f7a : 0xe8843a, 0.9, 0), false, false);
        if (lot.hasPool) {
          const coping = new THREE.Mesh(new THREE.BoxGeometry(12, 0.3, 6.4), trimMat);
          coping.position.set(main.x - 2, 0.15, main.z - main.d / 2 - 5.2);
          coping.receiveShadow = true;
          g.add(coping);
          const water = new THREE.Mesh(new THREE.BoxGeometry(11, 0.12, 5.4), poolWaterMat);
          water.position.set(main.x - 2, 0.26, main.z - main.d / 2 - 5.2);
          g.add(water);
        }
        town.add(g);
      }
    }

    // ── Palmetto Estates streetscape: sidewalks, cul-de-sac bulb, pond, trees, mailboxes ──
    {
      const walkGeos: THREE.BufferGeometry[] = [];
      const walkStrip = (cx: number, cz: number, w: number, d: number): void => {
        boxUvInto(walkGeos, w, 0.12, d, cx, 0.06, cz);
      };
      for (const sz of TOWN.estateStreetsZ) {
        walkStrip(-200, sz - 7.2, 600, 2.4);
        walkStrip(-200, sz + 7.2, 600, 2.4);
      }
      walkStrip(-200, TOWN.boulevardZ - 10.2, 660, 2.4);
      walkStrip(-200, TOWN.boulevardZ + 10.2, 660, 2.4);
      walkStrip(TOWN.estatesGateX - 7.7, -1122.5, 2.4, 85);
      walkStrip(TOWN.estatesGateX + 7.7, -1122.5, 2.4, 85);
      for (const sx of TOWN.estateStreetsX) {
        walkStrip(sx - 7.2, -1204, 2.4, 216);
        walkStrip(sx + 7.2, -1204, 2.4, 216);
      }
      walkStrip(-200, -1309, 620, 2.0); // green-belt path behind the rear row
      addMergedGroup(town, walkGeos, concreteMat, false, true);

      // Cul-de-sac bulb: asphalt disc under the lane ribbon + raised planted island.
      const bulb = new THREE.Mesh(new THREE.CircleGeometry(TOWN.culDeSac.bulbR, 28), asphaltTownMat);
      bulb.rotation.x = -Math.PI / 2;
      bulb.position.set(TOWN.culDeSac.x, 0.05, TOWN.culDeSac.bulbZ);
      bulb.receiveShadow = true;
      town.add(bulb);
      const island = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.3, 0.35, 20), concreteMat);
      island.position.set(TOWN.culDeSac.x, 0.17, TOWN.culDeSac.bulbZ);
      island.castShadow = true;
      island.receiveShadow = true;
      town.add(island);
      const islandTop = new THREE.Mesh(new THREE.CircleGeometry(2.18, 20), lawnMat);
      islandTop.rotation.x = -Math.PI / 2;
      islandTop.position.set(TOWN.culDeSac.x, 0.36, TOWN.culDeSac.bulbZ);
      town.add(islandTop);

      // Retention pond in the north green belt (sandy rim + still water).
      const pondSand = new THREE.Mesh(new THREE.CircleGeometry(1, 36), std(0xc2b280, 1.0, 0));
      pondSand.rotation.x = -Math.PI / 2;
      pondSand.scale.set(TOWN.pond.hw + 1.6, TOWN.pond.hd + 1.6, 1);
      pondSand.position.set(TOWN.pond.x, 0.015, TOWN.pond.z);
      pondSand.receiveShadow = true;
      town.add(pondSand);
      const pondWater = new THREE.Mesh(
        new THREE.CircleGeometry(1, 36),
        new THREE.MeshStandardMaterial({ color: 0x2f7d9b, roughness: 0.12, metalness: 0.15 }),
      );
      pondWater.rotation.x = -Math.PI / 2;
      pondWater.scale.set(TOWN.pond.hw, TOWN.pond.hd, 1);
      pondWater.position.set(TOWN.pond.x, 0.05, TOWN.pond.z);
      pondWater.receiveShadow = true;
      town.add(pondWater);

      // Shade trees (trunk OBBs in cityData): forked trunks + AO-shaded organic multi-cluster canopies.
      const trunkGeos: THREE.BufferGeometry[] = [];
      const canopyGeosA: THREE.BufferGeometry[] = [];
      const canopyGeosB: THREE.BufferGeometry[] = [];
      const addCanopyCluster = (
        list: THREE.BufferGeometry[],
        r: number,
        cx: number, cy: number, cz: number,
        sx: number, sy: number, sz: number,
        yaw: number,
      ): void => {
        const g = new THREE.IcosahedronGeometry(r, 1);
        g.scale(sx, sy, sz);
        const pos = g.attributes.position;
        const cols = new Float32Array(pos.count * 3);
        const rxMax = Math.max(0.01, r * sy);
        for (let vi = 0; vi < pos.count; vi++) {
          const vy = pos.getY(vi);
          const normH = THREE.MathUtils.clamp((vy / rxMax + 1) * 0.5, 0, 1);
          const shade = 0.55 + 0.45 * normH;
          cols[vi * 3] = shade;
          cols[vi * 3 + 1] = shade;
          cols[vi * 3 + 2] = shade;
        }
        g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        if (yaw !== 0) g.rotateY(yaw);
        g.translate(cx, cy, cz);
        list.push(g);
      };
      TOWN_TREES.forEach((tree, i) => {
        const s = tree.scale;
        cylInto(trunkGeos, 0.14 * s, 0.23 * s, 2.65 * s, 7, tree.x, 1.32 * s, tree.z);
        const ang = (i * 1.37) % (Math.PI * 2);
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        cylInto(trunkGeos, 0.08 * s, 0.13 * s, 1.5 * s, 6, tree.x + 0.48 * s * ca, 2.75 * s, tree.z + 0.48 * s * sa, 0, -ang, -0.45);
        cylInto(trunkGeos, 0.07 * s, 0.12 * s, 1.35 * s, 6, tree.x - 0.44 * s * ca, 2.65 * s, tree.z - 0.44 * s * sa, 0, -ang, 0.42);
        const canopy = i % 2 === 0 ? canopyGeosA : canopyGeosB;
        addCanopyCluster(canopy, 1.75 * s, tree.x, 4.05 * s, tree.z, 1.14, 0.78, 1.08, ang);
        addCanopyCluster(canopy, 1.30 * s, tree.x + 1.12 * s * ca, 3.25 * s, tree.z + 1.12 * s * sa, 1.10, 0.76, 1.02, ang + 0.6);
        addCanopyCluster(canopy, 1.24 * s, tree.x - 1.02 * s * ca, 3.35 * s, tree.z - 1.02 * s * sa, 1.08, 0.74, 1.06, ang - 0.5);
        addCanopyCluster(canopy, 1.05 * s, tree.x - 0.35 * s * sa, 4.55 * s, tree.z + 0.35 * s * ca, 1.12, 0.72, 1.04, ang + 1.1);
      });
      addMergedGroup(town, trunkGeos, std(0x6b4e33, 0.95, 0), true, false);
      const canopyMatA = new THREE.MeshStandardMaterial({ color: 0x4f843d, roughness: 0.88, flatShading: false, vertexColors: true });
      const canopyMatB = new THREE.MeshStandardMaterial({ color: 0x629047, roughness: 0.88, flatShading: false, vertexColors: true });
      addMergedGroup(town, canopyGeosA, canopyMatA, true, false);
      addMergedGroup(town, canopyGeosB, canopyMatB, true, false);

      // Mailboxes at each driveway apron (OBBs in cityData via estateMailboxPos).
      const mbGeos: THREE.BufferGeometry[] = [];
      for (const lot of ESTATE_LOTS) {
        const p = estateMailboxPos(lot);
        boxInto(mbGeos, 0.14, 1.05, 0.14, p.x, 0.52, p.z);
        boxInto(mbGeos, 1.05, 0.5, 0.62, p.x, 1.28, p.z);
        boxInto(mbGeos, 1.15, 0.12, 0.7, p.x, 1.56, p.z);
      }
      addMergedGroup(town, mbGeos, std(0x2c3e33, 0.7, 0.3), true, false);
    }

    // ── Sunset Village trailer park: chain-link fence, gravel pads, trailers ──
    {
      const TR = TOWN.trailerRect;
      // Gravel park ground
      const gravelMat = stuccoMat(0xb3a284);
      if (gravelMat.map) gravelMat.map.repeat.set(90, 20);
      if (gravelMat.normalMap) gravelMat.normalMap.repeat.set(90, 20);
      if (gravelMat.roughnessMap) gravelMat.roughnessMap.repeat.set(90, 20);
      const gravel = new THREE.Mesh(
        new THREE.BoxGeometry(TR.maxX - TR.minX + 4, 0.08, TR.maxZ - TR.minZ + 4),
        gravelMat,
      );
      gravel.position.set((TR.minX + TR.maxX) / 2, -0.05, (TR.minZ + TR.maxZ) / 2);
      gravel.receiveShadow = true;
      town.add(gravel);

      // Chain-link fence: posts + rails merged, mesh panels semi-transparent
      const postGeos: THREE.BufferGeometry[] = [];
      const railGeos: THREE.BufferGeometry[] = [];
      const panelGeos: THREE.BufferGeometry[] = [];
      const runFence = (x1: number, z1: number, x2: number, z2: number): void => {
        const len = Math.hypot(x2 - x1, z2 - z1);
        const horiz = Math.abs(x2 - x1) > Math.abs(z2 - z1);
        const mx = (x1 + x2) / 2;
        const mz = (z1 + z2) / 2;
        boxInto(panelGeos, horiz ? len : 0.05, 1.9, horiz ? 0.05 : len, mx, 1.15, mz);
        boxInto(railGeos, horiz ? len : 0.09, 0.09, horiz ? 0.09 : len, mx, 2.12, mz);
        boxInto(railGeos, horiz ? len : 0.07, 0.07, horiz ? 0.07 : len, mx, 1.12, mz);
        const steps = Math.max(1, Math.round(len / 6));
        for (let i = 0; i <= steps; i++) {
          const px = x1 + ((x2 - x1) * i) / steps;
          const pz = z1 + ((z2 - z1) * i) / steps;
          cylInto(postGeos, 0.05, 0.05, 2.2, 6, px, 1.1, pz);
        }
        // Scale the chain-link UVs on the panel just pushed so diamonds stay ~0.28m at any run length.
        {
          const panel = panelGeos[panelGeos.length - 1];
          const uv = panel.attributes.uv;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * len) / 1.1, uv.getY(i) * 1.7);
        }
      };
      runFence(TR.minX, TR.minZ, TOWN.trailerGateX - 12, TR.minZ);
      runFence(TOWN.trailerGateX + 12, TR.minZ, -226, TR.minZ);
      runFence(-174, TR.minZ, TR.maxX, TR.minZ);
      runFence(TR.minX, TR.maxZ, -226, TR.maxZ);
      runFence(-174, TR.maxZ, TR.maxX, TR.maxZ);
      runFence(TR.minX, TR.minZ, TR.minX, TR.maxZ);
      runFence(TR.maxX, TR.minZ, TR.maxX, TR.maxZ);
      const hwyFenceSegs: Array<[number, number]> = [
        [TR.minZ, -1036], [-1024, -991], [-979, TR.maxZ],
      ];
      for (const [fz1, fz2] of hwyFenceSegs) {
        runFence(-226, fz1, -226, fz2);
        runFence(-174, fz1, -174, fz2);
      }
      addMergedGroup(town, postGeos, std(0x8a939c, 0.45, 0.8), true, false);
      addMergedGroup(town, railGeos, std(0x9aa4ae, 0.4, 0.8), false, false);
      const panelMat = new THREE.MeshStandardMaterial({
        map: createChainLinkTexture(1, 1),
        color: 0xd6dde3, roughness: 0.4, metalness: 0.7,
        transparent: true, alphaTest: 0.18, side: THREE.DoubleSide,
      });
      addMergedGroup(town, panelGeos, panelMat, false, false);

      // Entrance sign (raised clear above vehicle roofs) + swung-open gate doors
      const tSign = makeSign(['SUNSET VILLAGE', 'TRAILER PARK'], 11, 2.4, '#7a5c38', '#fdf6e3');
      tSign.position.set(TOWN.trailerGateX, 3.6, TR.minZ - 0.7);
      tSign.rotation.y = Math.PI;
      town.add(tSign);
      for (const gx of [TOWN.trailerGateX - 13, TOWN.trailerGateX + 13]) {
        const gp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.5, 8), std(0x8a939c, 0.45, 0.8));
        gp.position.set(gx, 1.25, TR.minZ);
        gp.castShadow = true;
        town.add(gp);
      }
      for (const [hingeX, dir] of [[TOWN.trailerGateX - 12, 1], [TOWN.trailerGateX + 12, -1]] as const) {
        const gatePanel = new THREE.Group();
        gatePanel.position.set(hingeX, 0, TR.minZ);
        gatePanel.rotation.y = -dir * 0.85; // swung inward into the park (south)
        const gateGeo = new THREE.BoxGeometry(11.5, 1.9, 0.05);
        {
          const uv = gateGeo.attributes.uv;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 11.5) / 1.1, uv.getY(i) * 1.7);
        }
        const gpMesh = new THREE.Mesh(gateGeo, panelMat);
        gpMesh.position.set(dir * 5.75, 1.15, 0);
        gatePanel.add(gpMesh);
        const gRail = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.09, 0.09), std(0x9aa4ae, 0.4, 0.8));
        gRail.position.set(dir * 5.75, 2.12, 0);
        gatePanel.add(gRail);
        town.add(gatePanel);
      }

      // Trailer siding: stucco-noise PBR tinted per lot, semi-gloss metal feel.
      const trailerMatByColor = new Map<number, THREE.MeshStandardMaterial>();
      const trailerMat = (color: number): THREE.MeshStandardMaterial => {
        let m = trailerMatByColor.get(color);
        if (!m) {
          const pbr = createStuccoPbr(color);
          m = new THREE.MeshStandardMaterial({
            map: pbr.map,
            normalMap: pbr.normalMap,
            normalScale: new THREE.Vector2(0.45, 0.45),
            roughnessMap: pbr.roughnessMap,
            roughness: 0.5,
            metalness: 0.35,
          });
          trailerMatByColor.set(color, m);
        }
        return m;
      };
      const skirtMat = std(0x565a5e, 0.9, 0.1);
      const roofMat = std(0xd9dcda, 0.55, 0.55);
      const tireMat = std(0x17181a, 0.95, 0);
      const padGeos: THREE.BufferGeometry[] = [];
      const stripePalette = [0x9c4a38, 0x3f6d8f, 0x5d8a4a, 0xb98a2e];
      const stripeGeosByColor = new Map<number, THREE.BufferGeometry[]>();
      const yardGrassGeos: THREE.BufferGeometry[] = [];
      const yardDirtGeos: THREE.BufferGeometry[] = [];
      const shedGeos: THREE.BufferGeometry[] = [];

      for (const lot of TRAILER_LOTS) {
        const L = lot.doubleWide ? 15 : 11;
        const W = lot.doubleWide ? 5.2 : 3.4;
        const g = new THREE.Group();
        g.position.set(lot.x, 0, lot.z);
        g.rotation.y = lot.facing > 0 ? 0 : Math.PI;
        boxInto(padGeos, L + 3, 0.09, W + 3.4, lot.x, -0.025, lot.z + lot.facing * 0.8);
        // Driveway from the pad front edge to the street edge (aligned with the door)
        {
          const streetZ = lot.z >= -999 ? -985 : -1030;
          const padFront = lot.z + lot.facing * (0.8 + (W + 3.4) / 2);
          const streetEdge = streetZ - lot.facing * 4.5;
          const len = Math.abs(streetEdge - padFront);
          if (len > 0.4) {
            const doorX = lot.facing > 0 ? lot.x + L / 2 - 3.6 : lot.x - (L / 2 - 3.6);
            boxInto(padGeos, 3.4, 0.08, len, doorX, -0.02, (padFront + streetEdge) / 2);
          }
        }
        const bodyGeos: THREE.BufferGeometry[] = [];
        const roofGeos: THREE.BufferGeometry[] = [];
        const darkGeos: THREE.BufferGeometry[] = [];
        // Skirt + body + flat metal roof with crown strip
        boxInto(darkGeos, L - 0.4, 0.55, W - 0.4, 0, 0.28, 0);
        boxInto(darkGeos, 0.9, 0.3, 0.06, -L / 4, 0.3, W / 2 - 0.17); // skirt vents
        boxInto(darkGeos, 0.9, 0.3, 0.06, L / 4, 0.3, W / 2 - 0.17);
        boxInto(bodyGeos, L, 2.05, W, 0, 1.57, 0);
        boxInto(roofGeos, L + 0.25, 0.32, W + 0.35, 0, 2.75, 0);
        boxInto(roofGeos, L - 1.2, 0.22, W * 0.45, 0, 2.98, 0);
        if (lot.seed % 3 === 0) {
          // Roof vent + rooftop AC unit
          cylInto(roofGeos, 0.17, 0.2, 0.42, 10, -L / 4, 3.25, 0);
          boxInto(roofGeos, 1.3, 0.45, 1.0, L / 4, 3.15, 0);
        }
        // Classic side stripes (world-space merged per color)
        {
          const stripeColor = stripePalette[lot.seed % stripePalette.length];
          const list = stripeGeosByColor.get(stripeColor) ?? [];
          stripeGeosByColor.set(stripeColor, list);
          for (const sideSign of [1, -1]) {
            const wz = lot.z + lot.facing * sideSign * (W / 2 + 0.03);
            boxInto(list, L - 0.8, 0.45, 0.06, lot.x, 1.95, wz);
            boxInto(list, L - 0.8, 0.18, 0.06, lot.x, 1.55, wz);
          }
          // Front-yard ground treatment varies by lot: grass patch or worn dirt
          const pz = lot.z + lot.facing * (W / 2 + 2.6);
          if (lot.seed % 3 === 0) boxInto(yardGrassGeos, L * 0.8, 0.07, 3.6, lot.x, -0.015, pz);
          else if (lot.seed % 3 === 1) boxInto(yardDirtGeos, L * 0.8, 0.07, 3.6, lot.x, -0.015, pz);
        }
        // Windows + door on the street-facing side (+Z local)
        const winGeos: THREE.BufferGeometry[] = [];
        boxInto(winGeos, 1.5, 0.95, 0.1, -L / 2 + 2.2, 1.85, W / 2 + 0.04);
        boxInto(winGeos, 1.5, 0.95, 0.1, L / 2 - 2.2, 1.85, W / 2 + 0.04);
        if (lot.doubleWide) boxInto(winGeos, 1.5, 0.95, 0.1, 0, 1.85, W / 2 + 0.04);
        boxInto(winGeos, 1.1, 0.8, 0.1, -L / 2 + 1.2, 1.8, -W / 2 - 0.04);
        boxInto(winGeos, 0.1, 0.7, 0.9, L / 2 + 0.04, 1.8, 0);
        addMergedGroup(g, winGeos, glassMat, false, false);
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.0, 0.1), std(0x6b4a30, 0.8, 0.05));
        door.position.set(L / 2 - 3.6, 1.55, W / 2 + 0.05);
        g.add(door);
        // Porch slab + posts + steps at the door
        const porchGeos: THREE.BufferGeometry[] = [];
        boxInto(porchGeos, 2.6, 0.14, 1.7, L / 2 - 3.6, 0.62, W / 2 + 0.85);
        boxInto(porchGeos, 1.4, 0.12, 0.7, L / 2 - 3.6, 0.32, W / 2 + 1.9);
        cylInto(porchGeos, 0.05, 0.05, 2.0, 6, L / 2 - 4.7, 1.6, W / 2 + 1.55);
        cylInto(porchGeos, 0.05, 0.05, 2.0, 6, L / 2 - 2.5, 1.6, W / 2 + 1.55);
        if (lot.seed % 3 === 0) {
          // Carport over the driveway beside the door
          boxInto(porchGeos, 7.2, 0.14, 4.8, L / 2 - 3.6, 2.62, W / 2 + 2.4);
          for (const [px, pz] of [[-3.3, 0.4], [3.3, 0.4], [-3.3, 4.4], [3.3, 4.4]] as const) {
            cylInto(porchGeos, 0.07, 0.07, 2.55, 6, L / 2 - 3.6 + px, 1.28, W / 2 + pz);
          }
        }
        if (lot.seed % 4 === 1) {
          // Storage shed behind the unit (world-space merged)
          const wx = lot.x - lot.facing * (L / 2 - 2);
          const wz = lot.z - lot.facing * (W / 2 + 2.2);
          boxInto(shedGeos, 2.4, 2.3, 2.0, wx, 1.15, wz);
          boxInto(shedGeos, 2.7, 0.16, 2.3, wx, 2.38, wz);
        }
        if (lot.seed % 2 === 0) {
          // Two porch chairs + side table on the slab
          for (const cx of [-0.8, 0.7]) {
            boxInto(porchGeos, 0.52, 0.07, 0.5, L / 2 - 3.6 + cx, 1.05, W / 2 + 0.8);
            boxInto(porchGeos, 0.52, 0.62, 0.07, L / 2 - 3.6 + cx, 1.36, W / 2 + 0.58);
            for (const [lx, lz] of [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.18], [0.2, 0.18]] as const) {
              boxInto(porchGeos, 0.06, 0.36, 0.06, L / 2 - 3.6 + cx + lx, 0.86, W / 2 + 0.8 + lz);
            }
          }
          cylInto(porchGeos, 0.05, 0.05, 0.55, 8, L / 2 - 3.65, 0.95, W / 2 + 0.85);
          cylInto(porchGeos, 0.34, 0.34, 0.05, 12, L / 2 - 3.65, 1.24, W / 2 + 0.85);
        }
        if (lot.seed % 4 === 0) {
          // Clothesline with sagging lines behind the unit
          const lineGeos: THREE.BufferGeometry[] = [];
          for (const lx of [-3.4, 3.4]) {
            cylInto(lineGeos, 0.045, 0.045, 1.9, 6, lx, 0.95, -W / 2 - 3.2);
            boxInto(lineGeos, 0.9, 0.07, 0.07, lx, 1.86, -W / 2 - 3.2);
          }
          for (const dy of [0, -0.12, -0.24]) {
            boxInto(lineGeos, 6.8, 0.03, 0.03, 0, 1.84 + dy, -W / 2 - 3.2 + dy * 0.4);
          }
          addMergedGroup(g, lineGeos, std(0x4a4d50, 0.8, 0.3), false, false);
        }
        if (lot.seed % 2 === 0) {
          // Awning over the door (pitched slab)
          const awn = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.08, 1.9), std(0x9c6b4a, 0.85, 0.05));
          awn.position.set(L / 2 - 3.6, 2.62, W / 2 + 0.9);
          awn.rotation.x = -0.42;
          awn.castShadow = true;
          g.add(awn);
        }
        addMergedGroup(g, porchGeos, std(0x8a7a63, 0.9, 0), true, true);
        // Hitch A-frame at the -X end
        const hitchGeos: THREE.BufferGeometry[] = [];
        boxInto(hitchGeos, 2.2, 0.14, 0.16, -L / 2 - 0.9, 0.5, -0.55, 0.42);
        boxInto(hitchGeos, 2.2, 0.14, 0.16, -L / 2 - 0.9, 0.5, 0.55, -0.42);
        boxInto(hitchGeos, 0.3, 0.3, 0.3, -L / 2 - 1.9, 0.45, 0);
        addMergedGroup(g, hitchGeos, std(0x3c4046, 0.6, 0.6), true, false);
        // Wheels peeking below the skirt + stabilizer jacks
        const wheelGeos: THREE.BufferGeometry[] = [];
        cylInto(wheelGeos, 0.34, 0.34, 0.22, 12, -1.2, 0.34, W / 2 - 0.18, Math.PI / 2, 0, 0);
        cylInto(wheelGeos, 0.34, 0.34, 0.22, 12, 1.2, 0.34, W / 2 - 0.18, Math.PI / 2, 0, 0);
        cylInto(wheelGeos, 0.34, 0.34, 0.22, 12, -1.2, 0.34, -W / 2 + 0.18, Math.PI / 2, 0, 0);
        cylInto(wheelGeos, 0.34, 0.34, 0.22, 12, 1.2, 0.34, -W / 2 + 0.18, Math.PI / 2, 0, 0);
        if (lot.seed % 2 === 1) {
          // Trash bin beside the porch
          cylInto(wheelGeos, 0.32, 0.28, 0.85, 10, L / 2 - 5.3, 0.43, W / 2 + 1.1);
        }
        addMergedGroup(g, wheelGeos, tireMat, false, false);
        // AC unit on the side wall + propane tank for some lots
        const ac = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 0.5), std(0xb9bdc0, 0.6, 0.4));
        ac.position.set(L / 2 - 1.6, 1.5, -W / 2 - 0.22);
        ac.castShadow = true;
        g.add(ac);
        if (lot.seed % 3 === 0) {
          const tankGeos: THREE.BufferGeometry[] = [];
          cylInto(tankGeos, 0.42, 0.42, 1.05, 12, -L / 2 + 1.2, 0.75, -W / 2 - 0.85);
          const cap = new THREE.SphereGeometry(0.42, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
          cap.translate(-L / 2 + 1.2, 1.28, -W / 2 - 0.85);
          tankGeos.push(cap);
          addMergedGroup(g, tankGeos, std(0xe8e6df, 0.5, 0.3), true, false);
        }
        addMergedGroup(g, darkGeos, skirtMat, true, true);
        addMergedGroup(g, bodyGeos, trailerMat(lot.color), true, true);
        addMergedGroup(g, roofGeos, roofMat, true, true);
        town.add(g);
      }
      addMergedGroup(town, padGeos, concreteMat, false, true);
      for (const [color, geos] of stripeGeosByColor) {
        addMergedGroup(town, geos, std(color, 0.45, 0.35), false, false);
      }
      addMergedGroup(town, yardGrassGeos, std(0x6d9a4b, 1.0, 0), false, true);
      addMergedGroup(town, yardDirtGeos, std(0x9a8468, 1.0, 0), false, true);

      // Utility poles with crossarms + sagging wires along the park streets
      {
        const poleGeos: THREE.BufferGeometry[] = [];
        const wireGeos: THREE.BufferGeometry[] = [];
        const wireSeg = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): void => {
          const len = Math.hypot(x2 - x1, y2 - y1, z2 - z1);
          const g = new THREE.BoxGeometry(len, 0.035, 0.035);
          g.rotateZ(Math.atan2(y2 - y1, x2 - x1));
          g.translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
          wireGeos.push(g);
        };
        const runPoles = (streetZ: number, poleZ: number, step: number): void => {
          const tops: Array<[number, number]> = [];
          for (let x = -505; x <= 105; x += step) {
            if (Math.abs(x + 200) < 24) continue; // highway corridor
            if ([-450, -310, 10, 70].some((sx) => Math.abs(x - sx) < 7)) continue;
            cylInto(poleGeos, 0.09, 0.13, 6.4, 8, x, 3.2, poleZ);
            boxInto(poleGeos, 0.14, 0.16, 2.1, x, 5.9, poleZ);
            tops.push([x, poleZ]);
            void streetZ;
          }
          for (let i = 0; i + 1 < tops.length; i++) {
            const [x1, z1] = tops[i];
            const [x2, z2] = tops[i + 1];
            if (x2 - x1 > step * 1.8) continue; // don't span the highway gap
            for (const dz of [-0.85, 0.85]) {
              const mx = (x1 + x2) / 2;
              wireSeg(x1, 5.95, z1 + dz, mx, 5.45, z1 + dz);
              wireSeg(mx, 5.45, z1 + dz, x2, 5.95, z2 + dz);
            }
          }
        };
        runPoles(-985, -979.5, 42);
        runPoles(-1030, -1036.5, 56);
        addMergedGroup(town, poleGeos, std(0x5d4a36, 0.95, 0), true, false);
        addMergedGroup(town, wireGeos, std(0x24262a, 0.7, 0.3), false, false);
      }

      // South-strip fills (RV/boat storage, gardens, pavilion, court, dumpsters, mailboxes)
      {
        const rvBody: THREE.BufferGeometry[] = [];
        const rvShellGeos: THREE.BufferGeometry[] = [];
        const rvStripeGeos: THREE.BufferGeometry[] = [];
        const rvAwningGeos: THREE.BufferGeometry[] = [];
        const rvGlass: THREE.BufferGeometry[] = [];
        const darkList: THREE.BufferGeometry[] = [];
        const woodGeos: THREE.BufferGeometry[] = [];
        const gardenSoil: THREE.BufferGeometry[] = [];
        const gardenGreen: THREE.BufferGeometry[] = [];
        const dumpsterGeos: THREE.BufferGeometry[] = [];
        // Sculpted Class-C Motorhomes / RVs stored along the south fence (cabover nose, sloped hood, AC shroud, awning & rims)
        const rvProfileShape = new THREE.Shape();
        rvProfileShape.moveTo(-3.75, 0.44);
        rvProfileShape.lineTo(5.32, 0.44);
        rvProfileShape.lineTo(5.38, 1.12);
        rvProfileShape.lineTo(4.78, 1.38);
        rvProfileShape.lineTo(4.06, 2.15);
        rvProfileShape.lineTo(4.56, 2.34);
        rvProfileShape.quadraticCurveTo(4.72, 2.74, 4.18, 2.94);
        rvProfileShape.lineTo(3.40, 3.04);
        rvProfileShape.lineTo(-3.55, 3.04);
        rvProfileShape.quadraticCurveTo(-3.78, 2.98, -3.78, 2.70);
        rvProfileShape.closePath();
        for (let i = 0; i < 5; i++) {
          const cx = -465 + i * 17;
          const cz = -944;
          const shell = new THREE.ExtrudeGeometry(rvProfileShape, {
            depth: 2.24,
            bevelEnabled: true,
            bevelThickness: 0.08,
            bevelSize: 0.06,
            bevelSegments: 2,
          });
          shell.translate(cx, 0, cz - 1.12);
          rvShellGeos.push(shell);
          // Rooftop low-profile AC shroud + skylight vent + side patio awning tube
          boxInto(rvBody, 1.35, 0.24, 1.05, cx - 0.6, 3.16, cz);
          boxInto(rvBody, 0.72, 0.14, 0.72, cx + 1.5, 3.12, cz);
          boxInto(rvStripeGeos, 7.6, 0.22, 2.40, cx + 0.15, 1.35, cz);
          cylInto(rvAwningGeos, 0.12, 0.12, 5.4, 10, cx - 0.2, 2.74, cz + 1.24, 0, 0, Math.PI * 0.5);
          // Flush windshield, cab door windows & segmented camper side windows
          boxInto(rvGlass, 0.14, 0.68, 1.88, cx + 4.38, 1.76, cz, 0);
          for (const wx of [-2.4, -0.5, 1.35]) {
            boxInto(rvGlass, 1.18, 0.62, 0.06, cx + wx, 2.08, cz + 1.19);
            boxInto(rvGlass, 1.18, 0.62, 0.06, cx + wx, 2.08, cz - 1.19);
          }
          for (const sz of [1.19, -1.19]) {
            boxInto(rvGlass, 0.78, 0.52, 0.06, cx + 3.72, 1.82, cz + sz);
            boxInto(rvBody, 0.24, 0.14, 0.12, cx + 4.25, 1.76, cz + sz * 1.08);
          }
          // Chrome front/rear bumpers, lower mudskirts, black tires & recessed steel rims
          boxInto(rvStripeGeos, 0.22, 0.24, 2.44, cx + 5.42, 0.52, cz);
          boxInto(rvStripeGeos, 0.22, 0.24, 2.44, cx - 3.82, 0.52, cz);
          for (const [wx, wz] of [[3.35, 1.12], [3.35, -1.12], [-2.15, 1.12], [-2.15, -1.12]] as const) {
            cylInto(darkList, 0.40, 0.40, 0.26, 16, cx + wx, 0.40, cz + wz, Math.PI / 2, 0, 0);
            cylInto(rvStripeGeos, 0.21, 0.21, 0.28, 12, cx + wx, 0.40, cz + wz, Math.PI / 2, 0, 0);
          }
        }
        // Contoured Center-Console V-Hull Fishing Boats on Galvanized Tandem Boat Trailers
        const boatColors = [0xe8edf0, 0xc3d8e2, 0xeadcc0];
        const hullPlan = new THREE.Shape();
        hullPlan.moveTo(-2.55, -0.96);
        hullPlan.lineTo(0.85, -1.04);
        hullPlan.quadraticCurveTo(2.75, -0.92, 4.15, 0.0);
        hullPlan.quadraticCurveTo(2.75, 0.92, 0.85, 1.04);
        hullPlan.lineTo(-2.55, 0.96);
        hullPlan.closePath();
        boatColors.forEach((color, bi) => {
          const bx = -352 + bi * 21;
          const bz = -941;
          const hullExt = new THREE.ExtrudeGeometry(hullPlan, {
            depth: 0.72,
            bevelEnabled: true,
            bevelThickness: 0.16,
            bevelSize: 0.08,
            bevelSegments: 2,
          });
          hullExt.rotateX(Math.PI / 2);
          hullExt.translate(bx, 1.38, bz);
          const hullMesh = new THREE.Mesh(hullExt, std(color, 0.34, 0.28));
          hullMesh.castShadow = true;
          hullMesh.receiveShadow = true;
          town.add(hullMesh);

          // Recessed cockpit floor & gunwale trim + center console helm & tilted wraparound windshield + cooler seat
          boxInto(rvBody, 4.1, 0.10, 1.54, bx + 0.1, 1.41, bz);
          boxInto(rvBody, 0.88, 0.86, 0.86, bx + 0.55, 1.78, bz); // center console helm
          boxInto(rvGlass, 0.46, 0.48, 0.88, bx + 0.68, 2.38, bz); // smoked acrylic windshield
          boxInto(rvBody, 0.52, 0.52, 0.96, bx - 0.55, 1.65, bz); // helm bench / bait cooler
          // Cowled outboard engine housing + lower skeg at transom
          boxInto(darkList, 0.56, 0.78, 0.48, bx - 2.86, 1.48, bz);
          boxInto(darkList, 0.34, 0.58, 0.14, bx - 2.88, 0.88, bz);
          // Galvanized V-tongue tandem boat trailer with winch post, side fenders & 4 tires
          boxInto(darkList, 5.2, 0.13, 0.13, bx - 0.1, 0.46, bz + 0.82);
          boxInto(darkList, 5.2, 0.13, 0.13, bx - 0.1, 0.46, bz - 0.82);
          boxInto(darkList, 1.9, 0.12, 0.12, bx + 3.25, 0.46, bz + 0.42, -0.40);
          boxInto(darkList, 1.9, 0.12, 0.12, bx + 3.25, 0.46, bz - 0.42, 0.40);
          boxInto(darkList, 0.14, 0.82, 0.14, bx + 4.02, 0.86, bz); // bow winch stanchion
          for (const sz of [1.06, -1.06]) {
            boxInto(darkList, 1.65, 0.08, 0.28, bx - 0.55, 0.68, bz + sz);
            for (const wx of [-0.95, -0.15]) {
              cylInto(darkList, 0.31, 0.31, 0.20, 12, bx + wx, 0.31, bz + sz, Math.PI / 2, 0, 0);
              cylInto(rvStripeGeos, 0.16, 0.16, 0.22, 10, bx + wx, 0.31, bz + sz, Math.PI / 2, 0, 0);
            }
          }
        });
        // Community garden plots (east section south strip)
        for (let i = 0; i < 6; i++) {
          const gx = -140 + i * 13;
          boxInto(gardenSoil, 10, 0.14, 7, gx, 0.07, -947);
          for (const dz of [-2.2, 0, 2.2]) {
            boxInto(gardenGreen, 9, 0.3, 1.1, gx, 0.2, -947 + dz);
          }
        }
        // Picnic pavilion with tables
        {
          const px = -45;
          const pz = -947;
          for (const [ox, oz] of [[-3.2, -2.4], [3.2, -2.4], [-3.2, 2.4], [3.2, 2.4]] as const) {
            cylInto(woodGeos, 0.09, 0.11, 2.7, 8, px + ox, 1.35, pz + oz);
          }
          const proof = createHippedTileRoofGeometry(8.6, 6.6, 1.5);
          proof.translate(px, 2.7, pz);
          const proofMesh = new THREE.Mesh(proof, roofMatFor(0x8a4b38));
          proofMesh.castShadow = true;
          town.add(proofMesh);
          for (const [tx, tz] of [[-1.7, 0], [1.7, 0.6]] as const) {
            boxInto(woodGeos, 1.9, 0.09, 0.95, px + tx, 0.78, pz + tz);
            boxInto(woodGeos, 1.9, 0.08, 0.32, px + tx, 0.46, pz + tz + 0.72);
            boxInto(woodGeos, 1.9, 0.08, 0.32, px + tx, 0.46, pz + tz - 0.72);
            boxInto(woodGeos, 0.12, 0.72, 0.8, px + tx - 0.7, 0.36, pz + tz);
            boxInto(woodGeos, 0.12, 0.72, 0.8, px + tx + 0.7, 0.36, pz + tz);
          }
        }
        // Basketball half-court in the west corner
        {
          const courtGeos: THREE.BufferGeometry[] = [];
          boxInto(courtGeos, 12, 0.09, 9, -503, 0.045, -948);
          addMergedGroup(town, courtGeos, concreteMat, false, true);
          cylInto(darkList, 0.09, 0.11, 3.9, 8, -508.5, 1.95, -948);
          const bb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 1.9), std(0xf0ede4, 0.6, 0.1));
          bb.position.set(-508.3, 3.55, -948);
          bb.castShadow = true;
          town.add(bb);
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 18), std(0xc05a28, 0.6, 0.3));
          rim.rotation.x = Math.PI / 2;
          rim.position.set(-507.85, 3.05, -948);
          town.add(rim);
        }
        // Dumpsters at street corners + mailbox kiosk by the office
        for (const [dx, dz] of [[-444, -990], [-316, -990], [-244, -1024], [64, -990]] as const) {
          boxInto(dumpsterGeos, 2.3, 1.3, 1.2, dx, 0.72, dz);
          boxInto(dumpsterGeos, 2.4, 0.12, 1.3, dx, 1.43, dz);
        }
        boxInto(darkList, 0.14, 1.5, 0.14, -270.5, 0.75, -1059);
        boxInto(darkList, 0.14, 1.5, 0.14, -267.5, 0.75, -1059);
        boxInto(rvBody, 3.4, 1.15, 0.55, -269, 1.65, -1059);
        addMergedGroup(town, rvBody, std(0xe9e7e0, 0.5, 0.3), true, true);
        addMergedGroup(town, rvShellGeos, std(0xece9e2, 0.45, 0.25), true, true);
        addMergedGroup(town, rvStripeGeos, std(0x88939e, 0.32, 0.72), false, false);
        addMergedGroup(town, rvAwningGeos, std(0x6e4e38, 0.72, 0.08), true, false);
        addMergedGroup(town, rvGlass, glassMat, false, false);
        addMergedGroup(town, darkList, tireMat, true, false);
        addMergedGroup(town, woodGeos, std(0x8a6a48, 0.9, 0), true, true);
        addMergedGroup(town, gardenSoil, std(0x6b4e33, 1.0, 0), false, true);
        addMergedGroup(town, gardenGreen, std(0x4d8a3c, 1.0, 0), false, true);
        addMergedGroup(town, dumpsterGeos, std(0x2e4a38, 0.8, 0.2), true, true);
        addMergedGroup(town, shedGeos, std(0x7a6a55, 0.9, 0.05), true, true);
      }

      // Park office + playground corner
      {
        const off = new THREE.Group();
        off.position.set(-285, 0, -1052);
        off.rotation.y = Math.PI / 2; // front faces the entrance drive
        const ow: THREE.BufferGeometry[] = [];
        boxInto(ow, 10, 3.3, 6, 0, 1.65, 0);
        addMergedGroup(off, ow, stuccoMat(0xe3d3ae), true, true);
        const orf = createHippedTileRoofGeometry(10, 6, 1.5);
        orf.translate(0, 3.3, 0);
        const orfMesh = new THREE.Mesh(orf, std(0x8a8d90, 0.7, 0.3));
        orfMesh.castShadow = true;
        off.add(orfMesh);
        const og: THREE.BufferGeometry[] = [];
        boxInto(og, 2.2, 1.1, 0.12, -2.6, 2.0, 3.04);
        boxInto(og, 2.2, 1.1, 0.12, 2.6, 2.0, 3.04);
        addMergedGroup(off, og, glassMat, false, false);
        const osign = makeSign(['OFFICE'], 3.4, 0.9, '#5d4a32', '#fdf6e3');
        osign.position.set(0, 2.85, 3.12);
        off.add(osign);
        town.add(off);

        // Marlowe's dealing table east of the office (FENCE_SPEC): folding
        // table with a gold-and-cash display, crates, and a NO QUESTIONS sign.
        const fenceGeos: THREE.BufferGeometry[] = [];
        boxInto(fenceGeos, 1.1, 0.07, 2.0, -280.3, 0.78, -1052);
        for (const [lx, lz] of [[-0.45, -0.85], [0.45, -0.85], [-0.45, 0.85], [0.45, 0.85]] as const) {
          boxInto(fenceGeos, 0.07, 0.75, 0.07, -280.3 + lx, 0.38, -1052 + lz);
        }
        boxInto(fenceGeos, 0.62, 0.5, 0.62, -280.6, 0.25, -1050.4);
        boxInto(fenceGeos, 0.5, 0.4, 0.5, -280.1, 0.2, -1053.6);
        boxInto(fenceGeos, 0.09, 1.7, 0.09, -279.8, 0.85, -1053.1);
        addMergedGroup(town, fenceGeos, std(0x6e7a6a, 0.7, 0.25), true, true);
        const fenceGold: THREE.BufferGeometry[] = [];
        boxInto(fenceGold, 0.26, 0.07, 0.13, -280.5, 0.85, -1052.3);
        boxInto(fenceGold, 0.26, 0.07, 0.13, -280.2, 0.85, -1051.7);
        addMergedGroup(town, fenceGold, std(0xd8a832, 0.28, 0.92), false, false);
        const fenceSign = makeSign(['NO QUESTIONS'], 1.7, 0.55, '#26302a', '#cfe8d8');
        fenceSign.position.set(-279.8, 1.85, -1053.1);
        fenceSign.rotation.y = Math.PI / 2;
        town.add(fenceSign);

        const swingGeos: THREE.BufferGeometry[] = [];
        boxInto(swingGeos, 0.14, 2.4, 0.14, -478, 1.2, -952);
        boxInto(swingGeos, 0.14, 2.4, 0.14, -472, 1.2, -952);
        boxInto(swingGeos, 6.2, 0.14, 0.14, -475, 2.42, -952);
        boxInto(swingGeos, 0.9, 0.08, 0.45, -476.8, 0.95, -952);
        boxInto(swingGeos, 0.9, 0.08, 0.45, -473.2, 0.95, -952);
        addMergedGroup(town, swingGeos, std(0x7a8894, 0.5, 0.7), true, false);
        const slide = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 3.2), std(0xd94f3a, 0.6, 0.2));
        slide.position.set(-468, 0.85, -950);
        slide.rotation.x = 0.5;
        slide.castShadow = true;
        town.add(slide);
      }
    }
  }

  // 5d. Emerald Cay Offshore Luxury Casino Island + Tapered Sandy Beach!
  const emW = EMERALD_CAY_BOUNDS.maxX - EMERALD_CAY_BOUNDS.minX;
  const emD = EMERALD_CAY_BOUNDS.maxZ - EMERALD_CAY_BOUNDS.minZ;
  const emCX = (EMERALD_CAY_BOUNDS.minX + EMERALD_CAY_BOUNDS.maxX) * 0.5;
  const emCZ = (EMERALD_CAY_BOUNDS.minZ + EMERALD_CAY_BOUNDS.maxZ) * 0.5;
  const emSandGeo = new THREE.PlaneGeometry(emW + 28, emD + 28, 22, 22);
  emSandGeo.rotateX(-Math.PI * 0.5);
  const emPos = emSandGeo.attributes.position;
  for (let i = 0; i < emPos.count; i++) {
    const wx = emPos.getX(i) + emCX;
    const wz = emPos.getZ(i) + emCZ;
    const clearance = getIslandClearance('emerald-cay', wx, wz);
    emPos.setY(i, EMERALD_CAY_BOUNDS.baseY - 0.06 - Math.min(1.85, Math.max(0, -clearance) * 0.14));
  }
  emSandGeo.computeVertexNormals();
  const emSand = new THREE.Mesh(emSandGeo, keySandMat);
  emSand.position.set(emCX, 0, emCZ);
  emSand.receiveShadow = true;
  root.add(emSand);

  // 5d2. Pelican Reef Lighthouse Cay Offshore Island + Tapered Sandy Beach!
  const pelW = PELICAN_CAY_BOUNDS.maxX - PELICAN_CAY_BOUNDS.minX;
  const pelD = PELICAN_CAY_BOUNDS.maxZ - PELICAN_CAY_BOUNDS.minZ;
  const pelCX = (PELICAN_CAY_BOUNDS.minX + PELICAN_CAY_BOUNDS.maxX) * 0.5;
  const pelCZ = (PELICAN_CAY_BOUNDS.minZ + PELICAN_CAY_BOUNDS.maxZ) * 0.5;
  const pelSandGeo = new THREE.PlaneGeometry(pelW + 28, pelD + 28, 22, 22);
  pelSandGeo.rotateX(-Math.PI * 0.5);
  const pelPos = pelSandGeo.attributes.position;
  for (let i = 0; i < pelPos.count; i++) {
    const wx = pelPos.getX(i) + pelCX;
    const wz = pelPos.getZ(i) + pelCZ;
    const clearance = getIslandClearance('pelican-cay', wx, wz);
    pelPos.setY(i, PELICAN_CAY_BOUNDS.baseY - 0.06 - Math.min(1.85, Math.max(0, -clearance) * 0.14));
  }
  pelSandGeo.computeVertexNormals();
  const pelSand = new THREE.Mesh(pelSandGeo, keySandMat);
  pelSand.position.set(pelCX, 0, pelCZ);
  pelSand.receiveShadow = true;
  root.add(pelSand);

  // 5e. Sol Coast Executive Airport (KSLC) — Engineered Coastal Seawall, Runway 18/36, Parallel Taxiway Alpha,
  //     Concrete Executive Apron, Bespoke ATC Tower/Hangars/Aircraft, FAA Lighting, Fence & Animated Flyover Jet!
  const afDeck = createShapedQuayDeck(
    AIRFIELD_PENINSULA,
    { west: 0, east: 1, north: 0, south: 0 },
    AIRFIELD_BOUNDS.baseY,
    2.2,
    new THREE.MeshStandardMaterial({ color: 0x3b424d, roughness: 0.88 }),
  );
  root.add(afDeck);
  const airportHandles = buildAirportScene(root, neonMaterials);

  // 6. PBR Normal- & Roughness-Mapped Asphalt Road Network (all 22 segments merged into 1 single draw call & 1 shared material!)
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltPbr.map,
    normalMap: asphaltPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: asphaltPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const roadMarkingsGroup = new THREE.Group();
  const intersectionMat = new THREE.MeshStandardMaterial({
    color: 0x262a34,
    normalMap: asphaltPbr.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.82,
    metalness: 0.08,
  });

  const yellowLineMat = new THREE.MeshStandardMaterial({
    color: 0xf4c042,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const whiteLineMat = new THREE.MeshStandardMaterial({
    color: 0xe6ecf5,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // Helper to drape any road ribbon or lane stripe geometry smoothly onto terrain / islands / port / airfield!
  const drapeRibbonOnTerrain = (
    geo: THREE.PlaneGeometry,
    cx: number,
    cz: number,
    yOffset: number,
    surfaceKind: 'mainland' | 'keysol' | 'starlight' | 'emerald' | 'pelican' | 'port' | 'airfield',
  ) => {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + cx;
      const wz = pos.getZ(i) + cz;
      const gy =
        surfaceKind === 'keysol'
          ? KEY_SOL_BOUNDS.baseY
          : surfaceKind === 'starlight'
            ? STARLIGHT_KEY_BOUNDS.baseY
            : surfaceKind === 'emerald'
              ? EMERALD_CAY_BOUNDS.baseY
              : surfaceKind === 'pelican'
                ? PELICAN_CAY_BOUNDS.baseY
                : surfaceKind === 'airfield'
                  ? wx < AIRFIELD_BOUNDS.maxX + 2
                    ? AIRFIELD_BOUNDS.baseY
                    : wx > AIRFIELD_BOUNDS.maxX + 8
                      ? getTerrainHeight(wx, wz)
                      : ((AIRFIELD_BOUNDS.maxX + 8 - wx) / 6) * AIRFIELD_BOUNDS.baseY
                  : surfaceKind === 'port'
                    ? wz > PORT_SOL_BOUNDS.minZ + 6
                      ? PORT_SOL_BOUNDS.baseY
                      : wz < PORT_SOL_BOUNDS.minZ - 2
                        ? getTerrainHeight(wx, wz)
                        : ((wz - (PORT_SOL_BOUNDS.minZ - 2)) / 8) * PORT_SOL_BOUNDS.baseY
                    : getTerrainHeight(wx, wz);
      pos.setY(i, gy + yOffset);
    }
    geo.computeVertexNormals();
  };

  const roadRibbonGeos: THREE.BufferGeometry[] = [];
  const whiteStripeGeos: THREE.BufferGeometry[] = [];
  const yellowStripeGeos: THREE.BufferGeometry[] = [];

  for (const road of blueprint.roads) {
    if (road.isBridge) continue;
    const dx = road.x2 - road.x1;
    const dz = road.z2 - road.z1;
    const len = Math.hypot(dx, dz);
    const xm = (road.x1 + road.x2) * 0.5;
    const zm = (road.z1 + road.z2) * 0.5;
    const surfaceKind: 'mainland' | 'keysol' | 'starlight' | 'emerald' | 'pelican' | 'port' | 'airfield' =
      xm > 440
        ? zm < -300
          ? 'pelican'
          : 'emerald'
        : xm > 230
          ? zm < -300
            ? 'starlight'
            : 'keysol'
          : Math.min(road.x1, road.x2) < -775
            ? 'airfield'
            : Math.max(road.z1, road.z2) > 190
              ? 'port'
              : 'mainland';
    const isFlatIsland =
      surfaceKind === 'keysol' ||
      surfaceKind === 'starlight' ||
      surfaceKind === 'emerald' ||
      surfaceKind === 'pelican';
    const rep = Math.max(1, len / 18);

    const isHoriz = Math.abs(dx) > Math.abs(dz);
    const segs = isFlatIsland ? 2 : Math.max(24, Math.round(len / 4));
    const widthSegs = isFlatIsland ? 2 : 4;
    const geo = new THREE.PlaneGeometry(road.width, len, widthSegs, segs);
    scaleGeoUvs(geo, 1, rep);
    geo.rotateX(-Math.PI * 0.5);
    if (isHoriz) geo.rotateY(Math.PI * 0.5);
    drapeRibbonOnTerrain(geo, xm, zm, isFlatIsland ? 0.03 : 0.032, surfaceKind);
    geo.translate(xm, 0, zm);
    roadRibbonGeos.push(geo);

    // Painted double-yellow centerline & white shoulder decals draped smoothly over hills & merged into 2 single draw calls!
    const lineOff = isFlatIsland ? 0.044 : 0.048;
    for (const side of [-1, 1]) {
      const shX = xm + (isHoriz ? 0 : side * (road.width * 0.5 - 0.65));
      const shZ = zm + (isHoriz ? side * (road.width * 0.5 - 0.65) : 0);
      const shGeo = new THREE.PlaneGeometry(isHoriz ? len : 0.22, isHoriz ? 0.22 : len, isHoriz ? segs : 1, isHoriz ? 1 : segs);
      shGeo.rotateX(-Math.PI * 0.5);
      drapeRibbonOnTerrain(shGeo, shX, shZ, lineOff, surfaceKind);
      shGeo.translate(shX, 0, shZ);
      whiteStripeGeos.push(shGeo);

      const csX = xm + (isHoriz ? 0 : side * 0.16);
      const csZ = zm + (isHoriz ? side * 0.16 : 0);
      const csGeo = new THREE.PlaneGeometry(isHoriz ? len : 0.14, isHoriz ? 0.14 : len, isHoriz ? segs : 1, isHoriz ? 1 : segs);
      csGeo.rotateX(-Math.PI * 0.5);
      drapeRibbonOnTerrain(csGeo, csX, csZ, lineOff, surfaceKind);
      csGeo.translate(csX, 0, csZ);
      yellowStripeGeos.push(csGeo);
    }
  }
  addMergedGroup(root, roadRibbonGeos, roadMat, false, true);
  addMergedGroup(roadMarkingsGroup, whiteStripeGeos, whiteLineMat);
  addMergedGroup(roadMarkingsGroup, yellowStripeGeos, yellowLineMat);
  roadMarkingsGroup.visible = false; // Shown automatically once photo asphalt replaces procedural striped map
  root.add(roadMarkingsGroup);

  // 6b. Sun-faded Weathered Municipal Green Bike Lanes (muted aggregate coating + tire wear + chipped off-white stencils)
  //     and Curbside Parallel Parking Bay Lines — always visible, merged into 2 single draw calls!
  const createBikeLaneTexture = (): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    // Authentic sun-faded Miami municipal green thermoset asphalt coating (never neon mint!)
    ctx.fillStyle = '#3a5649';
    ctx.fillRect(0, 0, 128, 512);
    // Asphalt stone aggregate speckle & rubber tire scuff tracks down center
    for (let i = 0; i < 1600; i++) {
      const px = ((i * 73) % 128);
      const py = ((i * 197 + Math.floor(i / 128) * 19) % 512);
      const dark = i % 3 !== 0;
      ctx.fillStyle = dark ? 'rgba(20, 24, 22, 0.22)' : 'rgba(195, 206, 198, 0.14)';
      ctx.fillRect(px, py, 2, 2);
    }
    // Dual subtle tire-wear darkening tracks & dusty curb gutter gradient
    const tireGrad = ctx.createLinearGradient(0, 0, 128, 0);
    tireGrad.addColorStop(0.0, 'rgba(38, 36, 32, 0.34)');
    tireGrad.addColorStop(0.28, 'rgba(18, 22, 20, 0.08)');
    tireGrad.addColorStop(0.5, 'rgba(16, 20, 18, 0.22)');
    tireGrad.addColorStop(0.72, 'rgba(18, 22, 20, 0.08)');
    tireGrad.addColorStop(1.0, 'rgba(38, 36, 32, 0.30)');
    ctx.fillStyle = tireGrad;
    ctx.fillRect(0, 0, 128, 512);
    // Sun-weathered off-white inner & outer lane boundary stripes
    ctx.fillStyle = 'rgba(218, 222, 216, 0.74)';
    ctx.fillRect(4, 0, 9, 512);
    ctx.fillRect(115, 0, 9, 512);
    // Subtle tar crack / expansion joint seams
    ctx.fillStyle = 'rgba(22, 24, 24, 0.24)';
    for (let y = 0; y < 512; y += 64) {
      ctx.fillRect(14, y, 100, 2);
    }
    // Weathered painted off-white directional arrow
    ctx.fillStyle = 'rgba(224, 228, 222, 0.62)';
    ctx.beginPath();
    ctx.moveTo(64, 72);
    ctx.lineTo(88, 122);
    ctx.lineTo(73, 122);
    ctx.lineTo(73, 178);
    ctx.lineTo(55, 178);
    ctx.lineTo(55, 122);
    ctx.lineTo(40, 122);
    ctx.closePath();
    ctx.fill();
    // Weathered painted bicycle pavement icon
    ctx.strokeStyle = 'rgba(224, 228, 222, 0.62)';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.arc(64, 290, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(64, 386, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(64, 290);
    ctx.lineTo(64, 386);
    ctx.moveTo(46, 314);
    ctx.lineTo(82, 314);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  if (blueprint.bikeLanes.length > 0) {
    const bikeLaneTex = createBikeLaneTexture();
    const bikeLaneMat = new THREE.MeshStandardMaterial({
      map: bikeLaneTex,
      roughness: 0.90,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const bikeLaneGeos: THREE.BufferGeometry[] = [];
    for (const bl of blueprint.bikeLanes) {
      const dx = bl.x2 - bl.x1;
      const dz = bl.z2 - bl.z1;
      const len = Math.hypot(dx, dz);
      const xm = (bl.x1 + bl.x2) * 0.5;
      const zm = (bl.z1 + bl.z2) * 0.5;
      const isHoriz = Math.abs(dx) > Math.abs(dz);
      const segs = Math.max(8, Math.round(len / 5));
      const geo = new THREE.PlaneGeometry(bl.width, len, 1, segs);
      scaleGeoUvs(geo, 1, Math.max(1, len / 18));
      geo.rotateX(-Math.PI * 0.5);
      if (isHoriz) geo.rotateY(Math.PI * 0.5);
      drapeRibbonOnTerrain(geo, xm, zm, 0.056, 'mainland');
      geo.translate(xm, 0, zm);
      bikeLaneGeos.push(geo);
    }
    addMergedGroup(root, bikeLaneGeos, bikeLaneMat, false, true);
  }

  if (blueprint.parkingBays.length > 0) {
    const parkingLineMat = new THREE.MeshStandardMaterial({
      color: 0xeef3fa,
      roughness: 0.66,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const parkGeos: THREE.BufferGeometry[] = [];
    for (const bay of blueprint.parkingBays) {
      const isHoriz = Math.abs(Math.sin(bay.yaw)) > 0.5;
      const halfL = bay.length * 0.5;
      const halfW = bay.width * 0.5;
      // Outer dashed lane border line + front/rear parallel-parking T-ticks!
      const nearestAx = blueprint.avenueXs.reduce((best, ax) =>
        Math.abs(ax - bay.x) < Math.abs(best - bay.x) ? ax : best,
      );
      const innerSignX = Math.sign(nearestAx - bay.x) || 1;
      const parts: [number, number, number, number][] = isHoriz
        ? [
            // Horizontal street bay (length along X, width along Z)
            [bay.x, bay.z - halfW, bay.length, 0.14], // inner lane border
            [bay.x - halfL, bay.z, 0.16, bay.width], // west tick
            [bay.x + halfL, bay.z, 0.16, bay.width], // east tick
          ]
        : [
            // Vertical avenue bay (length along Z, width along X)
            [bay.x + innerSignX * halfW, bay.z, 0.14, bay.length],
            [bay.x, bay.z - halfL, bay.width, 0.16], // north tick
            [bay.x, bay.z + halfL, bay.width, 0.16], // south tick
          ];
      for (const [px, pz, pw, pd] of parts) {
        const g = new THREE.PlaneGeometry(pw, pd, 1, 1);
        g.rotateX(-Math.PI * 0.5);
        drapeRibbonOnTerrain(g, px, pz, 0.058, 'mainland');
        g.translate(px, 0, pz);
        parkGeos.push(g);
      }
    }
    addMergedGroup(root, parkGeos, parkingLineMat, false, false);
  }

  // Terrain-draped 4x4 subdivided intersection pads (1 merged draw call — hugs curved hills with zero flat ledges!)
  // & slope-aligned instanced crosswalk stripes (1 draw call across all 81 intersections!)
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xe6ecf5,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const intersectionPadGeos: THREE.BufferGeometry[] = [];

  const barGeo = new THREE.PlaneGeometry(1.05, 2.8);
  barGeo.rotateX(-Math.PI * 0.5);
  const crosswalkMatrices: THREE.Matrix4[] = [];

  const tmpObj = new THREE.Object3D();
  const upVec = new THREE.Vector3(0, 1, 0);
  const slopeNormal = new THREE.Vector3();
  const slopeQuat = new THREE.Quaternion();
  const yawQuat = new THREE.Quaternion();
  const sampleSlopeQuat = (wx: number, wz: number, yaw = 0) => {
    const hx = (getTerrainHeight(wx + 2.0, wz) - getTerrainHeight(wx - 2.0, wz)) / 4.0;
    const hz = (getTerrainHeight(wx, wz + 2.0) - getTerrainHeight(wx, wz - 2.0)) / 4.0;
    slopeNormal.set(-hx, 1, -hz).normalize();
    slopeQuat.setFromUnitVectors(upVec, slopeNormal);
    if (yaw !== 0) {
      yawQuat.setFromAxisAngle(upVec, yaw);
      slopeQuat.multiply(yawQuat);
    }
    return slopeQuat;
  };

  const pushCrosswalkBar = (bx: number, bz: number, yaw: number) => {
    tmpObj.position.set(bx, getTerrainHeight(bx, bz) + 0.056, bz);
    tmpObj.quaternion.copy(sampleSlopeQuat(bx, bz, yaw));
    tmpObj.scale.set(1, 1, 1);
    tmpObj.updateMatrix();
    crosswalkMatrices.push(tmpObj.matrix.clone());
  };

  for (let ix = 0; ix < blueprint.avenueXs.length; ix++) {
    const ax = blueprint.avenueXs[ix];
    for (let iz = 0; iz < blueprint.streetZs.length; iz++) {
      const sz = blueprint.streetZs[iz];
      const pGeo = new THREE.PlaneGeometry(blueprint.roadWidth + 0.6, blueprint.roadWidth + 0.6, 4, 4);
      pGeo.rotateX(-Math.PI * 0.5);
      drapeRibbonOnTerrain(pGeo, ax, sz, 0.038, 'mainland');
      pGeo.translate(ax, 0, sz);
      intersectionPadGeos.push(pGeo);

      // Paint full 4-sided crosswalks on every valid road approach around the intersection!
      const hasNorth = iz > 0;
      const hasSouth = iz < blueprint.streetZs.length - 1;
      const hasWest = ix > 0;
      const hasEast = ix < blueprint.avenueXs.length - 1 || (ax === 140 && sz === -200);

      for (let s = -5; s <= 5; s += 2.5) {
        if (hasNorth) pushCrosswalkBar(ax + s, sz - 9.4, 0);
        if (hasSouth) pushCrosswalkBar(ax + s, sz + 9.4, 0);
        if (hasWest) pushCrosswalkBar(ax - 9.4, sz + s, Math.PI * 0.5);
        if (hasEast) pushCrosswalkBar(ax + 9.4, sz + s, Math.PI * 0.5);
      }
    }
  }
  const barInst = new THREE.InstancedMesh(barGeo, stripeMat, crosswalkMatrices.length);
  for (let i = 0; i < crosswalkMatrices.length; i++) {
    barInst.setMatrixAt(i, crosswalkMatrices[i]);
  }
  addMergedGroup(root, intersectionPadGeos, intersectionMat, false, true);
  barInst.instanceMatrix.needsUpdate = true;
  root.add(barInst);

  // 7. Key Sol, North Bay, Emerald & Pelican Reef Causeway Arch Bridges
  root.add(buildArchedCauseway(asphaltPbr, neonMaterials, CAUSEWAY, 0x3ef2ff));
  root.add(buildArchedCauseway(asphaltPbr, neonMaterials, NORTH_CAUSEWAY, 0xffcf5c));
  root.add(buildArchedCauseway(asphaltPbr, neonMaterials, EMERALD_CAUSEWAY, 0x46f7b4));
  root.add(buildArchedCauseway(asphaltPbr, neonMaterials, PELICAN_CAUSEWAY, 0xff9f43));
  root.add(buildIslandLinkBridge(asphaltPbr, neonMaterials));
  root.add(buildIslandLinkBridge(asphaltPbr, neonMaterials, PELICAN_EMERALD_BRIDGE, 0xffcf5c));

  // 8. South Pier (smooth ramp rising from boardwalk deck + elevated timber deck + pilings + lighthouse)
  const pilingMat = new THREE.MeshStandardMaterial({ color: 0x523c28, roughness: 0.94 });
  const rampLen = SOUTH_PIER.rampEndX - SOUTH_PIER.startX;
  const rampRise = SOUTH_PIER.deckY - BOARDWALK_HEIGHT;
  const rampSlope = Math.atan2(rampRise, rampLen);
  const rampMesh = new THREE.Mesh(
    createTimberDeckBox(Math.hypot(rampLen, rampRise), 0.35, SOUTH_PIER.halfWidth * 2, 2.8),
    boardwalkMat,
  );
  rampMesh.position.set(
    (SOUTH_PIER.startX + SOUTH_PIER.rampEndX) * 0.5,
    BOARDWALK_HEIGHT + rampRise * 0.5 - 0.175,
    SOUTH_PIER.centerZ,
  );
  rampMesh.rotation.z = rampSlope;
  rampMesh.receiveShadow = true;
  root.add(rampMesh);

  const deckLen = SOUTH_PIER.endX - SOUTH_PIER.rampEndX;
  const deckMesh = new THREE.Mesh(
    createTimberDeckBox(deckLen, 0.42, SOUTH_PIER.halfWidth * 2, 2.8),
    boardwalkMat,
  );
  deckMesh.position.set(
    (SOUTH_PIER.rampEndX + SOUTH_PIER.endX) * 0.5,
    SOUTH_PIER.deckY - 0.21,
    SOUTH_PIER.centerZ,
  );
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = true;
  root.add(deckMesh);

  // Merge South Pier pilings, railing posts & lamp bulbs into 3 draw calls (was 46!)
  const pierPilingGeos: THREE.BufferGeometry[] = [];
  const pierPostGeos: THREE.BufferGeometry[] = [];
  for (let px = SOUTH_PIER.rampEndX + 6; px <= SOUTH_PIER.endX - 2; px += 14) {
    for (const side of [-5.8, 5.8]) {
      const pilingGeo = new THREE.CylinderGeometry(0.32, 0.36, 4.2, 8);
      pilingGeo.translate(px, SOUTH_PIER.deckY - 2.1, SOUTH_PIER.centerZ + side);
      pierPilingGeos.push(pilingGeo);

      const postGeo = new THREE.BoxGeometry(0.24, 1.0, 0.24);
      postGeo.translate(px, SOUTH_PIER.deckY + 0.5, SOUTH_PIER.centerZ + side * 1.15);
      pierPostGeos.push(postGeo);
    }
  }
  addMergedGroup(root, pierPilingGeos, pilingMat);
  addMergedGroup(root, pierPostGeos, seawallMat);

  const pierGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd17a,
    emissive: 0xffb347,
    emissiveIntensity: 1.8,
  });
  streetLampMaterials.push(pierGlowMat);
  const pierBulbGeos: THREE.BufferGeometry[] = [];
  for (let px = SOUTH_PIER.rampEndX + 8; px <= SOUTH_PIER.endX - 10; px += 22) {
    for (const side of [-6.4, 6.4]) {
      const bulbGeo = new THREE.SphereGeometry(0.26, 10, 10);
      bulbGeo.translate(px, SOUTH_PIER.deckY + 1.15, SOUTH_PIER.centerZ + side);
      pierBulbGeos.push(bulbGeo);
    }
  }
  addMergedGroup(root, pierBulbGeos, pierGlowMat);

  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xfff0aa,
    emissive: 0xffcf5c,
    emissiveIntensity: 2.8,
  });
  neonMaterials.push(beaconMat);
  const lighthouseBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 2), beaconMat);
  lighthouseBeacon.position.set(279, SOUTH_PIER.deckY + 15.6, SOUTH_PIER.centerZ);
  root.add(lighthouseBeacon);

  // 9. Marina Cove timber yacht docks + smooth approach ramps from promenade (zero knee clipping!)
  const dockRampLen = 7.0;
  const dockRampRise = 0.45;
  const dockRampSlope = Math.atan2(dockRampRise, dockRampLen);
  for (const dx of [-75, -15, 45]) {
    const dockRamp = new THREE.Mesh(
      createTimberDeckBox(8.5, 0.28, Math.hypot(dockRampLen, dockRampRise), 2.8),
      boardwalkMat,
    );
    dockRamp.position.set(dx, dockRampRise * 0.5 - 0.14, 190.5);
    dockRamp.rotation.x = -dockRampSlope;
    dockRamp.receiveShadow = true;
    root.add(dockRamp);

    const dock = new THREE.Mesh(createTimberDeckBox(8.5, 0.45, 48, 2.8), boardwalkMat);
    dock.position.set(dx, 0.45 - 0.225, 218);
    dock.receiveShadow = true;
    root.add(dock);
  }

  // 10. Rebooted Botanical & Architectural Parks (Palm Plaza, Coral Park & Athletic Commons, Grove Botanical Sanctuary)
  const parkY = SIDEWALK_HEIGHT;
  const parkHandles = buildRebootedParks(root, streetLampMaterials, neonMaterials);
  const { fallbackHoopsGroup } = parkHandles;

  // 10b. Architectural Urban Plazas on Biscayne Reserve Bank & Wynwood Art Gallery aprons
  //      (replaces bare empty concrete pads while staying strictly clear of venue entrances, roads & mission markers!)
  const plazasGroup = new THREE.Group();
  root.add(plazasGroup);
  (() => {
    const plazaRoot = plazasGroup;
    const plazaStoneMat = new THREE.MeshStandardMaterial({ color: 0xcbc2b4, roughness: 0.84 });
    const plazaDarkGraniteMat = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.34, metalness: 0.22 });
    const plazaWaterMat = new THREE.MeshStandardMaterial({
      color: 0x16424c,
      roughness: 0.10,
      metalness: 0.25,
      envMapIntensity: 1.6,
    });
    const plazaSoilMat = new THREE.MeshStandardMaterial({ color: 0x3b3126, roughness: 0.96 });
    const plazaBronzeMat = new THREE.MeshStandardMaterial({ color: 0x5c4832, roughness: 0.42, metalness: 0.72 });
    const plazaTeakMat = new THREE.MeshStandardMaterial({ color: 0x7a5738, roughness: 0.72 });
    const plazaCortenMat = new THREE.MeshStandardMaterial({ color: 0x7c3e26, roughness: 0.86, metalness: 0.22 });
    const plazaFoliageMat = new THREE.MeshStandardMaterial({
      color: 0x3d6338,
      roughness: 0.84,
      side: THREE.DoubleSide,
    });
    const plazaStainlessMat = new THREE.MeshStandardMaterial({
      color: 0xd6dce2,
      roughness: 0.18,
      metalness: 0.92,
      envMapIntensity: 1.65,
    });

    const addPlanterIsland = (
      cx: number,
      cz: number,
      w: number,
      d: number,
      curbMat: THREE.Material,
      shrubCount: number,
    ) => {
      const yBase = SIDEWALK_HEIGHT;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.56, d), curbMat);
      wall.position.set(cx, yBase + 0.28, cz);
      wall.castShadow = true;
      wall.receiveShadow = true;
      plazaRoot.add(wall);
      const soil = new THREE.Mesh(new THREE.BoxGeometry(w - 0.5, 0.08, d - 0.5), plazaSoilMat);
      soil.position.set(cx, yBase + 0.54, cz);
      soil.receiveShadow = true;
      plazaRoot.add(soil);
      // Curved botanical tropical agave/fan-palm foliage sprays inside planter
      for (let s = 0; s < shrubCount; s++) {
        const fx = cx + ((s + 0.5) / shrubCount - 0.5) * (w - 1.6);
        const fz = cz + ((s % 2 === 0 ? -0.18 : 0.18) * (d - 1.4));
        const cluster = new THREE.Group();
        cluster.position.set(fx, yBase + 0.56, fz);
        for (let b = 0; b < 9; b++) {
          const ang = (b / 9) * Math.PI * 2 + s * 0.7;
          const leafLen = 0.65 + (b % 3) * 0.22;
          const blade = new THREE.Mesh(new THREE.ConeGeometry(0.14, leafLen, 4), plazaFoliageMat);
          blade.position.set(Math.cos(ang) * 0.24, leafLen * 0.36, Math.sin(ang) * 0.24);
          blade.rotation.set(Math.sin(ang) * 0.62, ang, -Math.cos(ang) * 0.62);
          blade.castShadow = false;
          cluster.add(blade);
        }
        plazaRoot.add(cluster);
      }
    };

    const addPlazaBench = (cx: number, cz: number, ry: number) => {
      const g = new THREE.Group();
      g.position.set(cx, SIDEWALK_HEIGHT, cz);
      g.rotation.y = ry;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.62), plazaTeakMat);
      seat.position.set(0, 0.46, 0);
      seat.castShadow = true;
      g.add(seat);
      for (const lx of [-1.0, 1.0]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.44, 0.56), plazaDarkGraniteMat);
        leg.position.set(lx, 0.22, 0);
        g.add(leg);
      }
      plazaRoot.add(g);
    };

    // A) Biscayne Reserve Financial Plaza (west & north sides of bank, clear of entrance at -125.5, -65)
    addPlanterIsland(-174, -82, 12, 5.2, plazaStoneMat, 5);
    addPlanterIsland(-174, -46, 12, 5.2, plazaStoneMat, 5);
    addPlanterIsland(-138, -90, 14, 4.4, plazaStoneMat, 6);
    // Architectural granite reflecting basin centered in the west financial courtyard (-174, -64)
    const basinRim = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.42, 16.0), plazaDarkGraniteMat);
    basinRim.position.set(-174, SIDEWALK_HEIGHT + 0.21, -64);
    basinRim.receiveShadow = true;
    plazaRoot.add(basinRim);
    const basinWater = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 14.8), plazaWaterMat);
    basinWater.rotation.x = -Math.PI * 0.5;
    basinWater.position.set(-174, SIDEWALK_HEIGHT + 0.43, -64);
    plazaRoot.add(basinWater);
    // Sculptural brushed-bronze monolith spire in the reflecting pool
    const monolith = new THREE.Mesh(new THREE.BoxGeometry(1.1, 4.4, 0.55), plazaBronzeMat);
    monolith.position.set(-174, SIDEWALK_HEIGHT + 2.2, -64);
    monolith.rotation.y = 0.35;
    monolith.castShadow = true;
    plazaRoot.add(monolith);
    addPlazaBench(-165.5, -70, Math.PI * 0.5);
    addPlazaBench(-165.5, -58, Math.PI * 0.5);
    addPlazaBench(-182.5, -64, Math.PI * 0.5);
    addPlazaBench(-138, -85.5, 0);

    // B) Wynwood Arts Sculpture & Mural Courtyard (southeast courtyard, strictly clear of gallery entrance & NE mission!)
    const makeMuralTex = (variant: number): THREE.CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = variant === 0 ? '#2b2d32' : '#d8cfc0';
      ctx.fillRect(0, 0, 512, 256);
      // Contemporary geometric architectural Wynwood street-art composition (muted terracotta, cobalt, ochre, charcoal)
      const cols =
        variant === 0
          ? ['#c45a3b', '#265373', '#d49a3a', '#e4ddd2', '#1d2126']
          : ['#1f3a52', '#b84f34', '#3d6e5c', '#c9933b', '#24262b'];
      ctx.fillStyle = cols[0];
      ctx.beginPath();
      ctx.moveTo(0, 256);
      ctx.lineTo(190, 256);
      ctx.lineTo(120, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = cols[1];
      ctx.beginPath();
      ctx.arc(285, 130, 108, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = cols[2];
      ctx.beginPath();
      ctx.moveTo(310, 256);
      ctx.lineTo(512, 256);
      ctx.lineTo(512, 60);
      ctx.lineTo(390, 145);
      ctx.closePath();
      ctx.fill();
      // Bold architectural stencil stripes & concrete weathering grain
      ctx.strokeStyle = cols[3];
      ctx.lineWidth = 10;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(150 + i * 22, 20);
        ctx.lineTo(220 + i * 22, 236);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(28, 28, 28, 0.16)';
      for (let i = 0; i < 900; i++) {
        ctx.fillRect((i * 89) % 512, (i * 137) % 256, 2, 2);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const muralMat0 = new THREE.MeshStandardMaterial({ map: makeMuralTex(0), roughness: 0.86 });
    const muralMat1 = new THREE.MeshStandardMaterial({ map: makeMuralTex(1), roughness: 0.86 });
    const muralWall0 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.2, 12.5), muralMat0);
    muralWall0.position.set(-129, SIDEWALK_HEIGHT + 2.1, -234);
    muralWall0.castShadow = true;
    muralWall0.receiveShadow = true;
    plazaRoot.add(muralWall0);
    const muralWall1 = new THREE.Mesh(new THREE.BoxGeometry(11.0, 3.8, 0.45), muralMat1);
    muralWall1.position.set(-140, SIDEWALK_HEIGHT + 1.9, -218);
    muralWall1.castShadow = true;
    muralWall1.receiveShadow = true;
    plazaRoot.add(muralWall1);

    // Brushed stainless-steel contemporary ribbon sculpture on honed travertine plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.72, 3.8), plazaStoneMat);
    plinth.position.set(-140, SIDEWALK_HEIGHT + 0.36, -234);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    plazaRoot.add(plinth);
    const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1.15, 0.24, 48, 10, 2, 3), plazaStainlessMat);
    knot.position.set(-140, SIDEWALK_HEIGHT + 2.35, -234);
    knot.castShadow = true;
    plazaRoot.add(knot);

    addPlanterIsland(-138, -250, 11.5, 4.0, plazaCortenMat, 5);
    addPlanterIsland(-168, -214, 12.0, 3.8, plazaCortenMat, 5);
    addPlazaBench(-146, -234, Math.PI * 0.5);
    addPlazaBench(-134, -225, 0);

    // Wynwood Gallery north sculpture lawn & street-art mural wall (clear of NE mission at -122, -276)
    const muralWallNorth = new THREE.Mesh(new THREE.BoxGeometry(11.5, 3.9, 0.45), muralMat0);
    muralWallNorth.position.set(-154, SIDEWALK_HEIGHT + 1.95, -264);
    muralWallNorth.castShadow = true;
    muralWallNorth.receiveShadow = true;
    plazaRoot.add(muralWallNorth);
    addPlanterIsland(-146, -274, 11.0, 3.8, plazaCortenMat, 5);
    addPlanterIsland(-174, -268, 10.5, 3.8, plazaCortenMat, 4);
    addPlazaBench(-154, -268.5, 0);
    addPlazaBench(-141, -264, Math.PI * 0.5);

    // Sculptural multi-stemmed urban shade trees framing Biscayne Reserve Plaza & Wynwood Courtyard
    const plazaTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c5146, roughness: 0.94 });
    const plazaCrownGeo = new THREE.IcosahedronGeometry(0.95, 1);
    plazaCrownGeo.scale(1.16, 0.72, 1.08);
    const addPlazaTree = (tx: number, tz: number, h: number) => {
      const tg = new THREE.Group();
      tg.position.set(tx, SIDEWALK_HEIGHT + 0.54, tz);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, h * 0.58, 8), plazaTrunkMat);
      trunk.position.y = h * 0.29;
      trunk.castShadow = true;
      tg.add(trunk);
      for (let b = 0; b < 5; b++) {
        const ang = (b / 5) * Math.PI * 2 + tx * 0.1;
        const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, h * 0.34, 6), plazaTrunkMat);
        limb.position.set(Math.cos(ang) * 0.45, h * 0.62, Math.sin(ang) * 0.45);
        limb.rotation.set(Math.sin(ang) * 0.55, ang, -Math.cos(ang) * 0.55);
        tg.add(limb);
        for (let k = 0; k < 2; k++) {
          const ka = ang + (k - 0.5) * 0.58;
          const tuft = new THREE.Mesh(plazaCrownGeo, plazaFoliageMat);
          tuft.position.set(Math.cos(ka) * (1.05 + k * 0.25), h * 0.78 + (k % 2) * 0.28, Math.sin(ka) * (1.05 + k * 0.25));
          tuft.rotation.y = ka;
          tuft.castShadow = true;
          tg.add(tuft);
        }
      }
      plazaRoot.add(tg);
    };
    addPlazaTree(-174, -82, 5.4);
    addPlazaTree(-174, -46, 5.8);
    addPlazaTree(-138, -90, 5.2);
    addPlazaTree(-146, -274, 5.0);
    addPlazaTree(-174, -268, 4.8);
  })();

  const fallbackFountainGroup = new THREE.Group();
  const fountainRim = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.6, 1.1, 24), seawallMat);
  fountainRim.position.set(25, parkY + 0.55, 25);
  fallbackFountainGroup.add(fountainRim);

  const fountainWaterMat = new THREE.MeshPhysicalMaterial({
    color: 0x1fd8e8,
    emissive: 0x0b96ad,
    emissiveIntensity: 0.65,
    roughness: 0.06,
    clearcoat: 1.0,
  });
  neonMaterials.push(fountainWaterMat);
  const fountainWater = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 1.15, 24), fountainWaterMat);
  fountainWater.position.set(25, parkY + 0.62, 25);
  fallbackFountainGroup.add(fountainWater);

  const fountainSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.65, 3.6, 16), seawallMat);
  fountainSpire.position.set(25, parkY + 1.8, 25);
  fallbackFountainGroup.add(fountainSpire);
  root.add(fallbackFountainGroup);

  // Outdoor Sculpted Fountain Varieties + Live Animated Water Jets & Ripples!
  const outdoorFountainsRoot = new THREE.Group();
  root.add(outdoorFountainsRoot);
  const animatedOutdoorFountains: { fx: AnimatedFountainWater; x: number; z: number }[] = [];
  const culledWorldProps: { obj: THREE.Object3D; x: number; z: number; maxDistSq: number }[] = [];

  const outdoorFountainSpecs: {
    kind: InteriorPropKind;
    style: 'plaza-grand' | 'spanish-courtyard' | 'modern-zen';
    x: number;
    y: number;
    z: number;
    rotY?: number;
    scale?: number;
  }[] = [
    // 1. Palm Plaza Central Park: Monumental 12m Dolphin & 3-Tier Cascading Fountain
    { kind: 'fountain_plaza_grand', style: 'plaza-grand', x: 25, y: parkY, z: 25, scale: 1.0 },
    // 2. Coral Park East Lawn: 8-Point Star Spanish Terracotta & Talavera Mosaic Courtyard Fountain
    { kind: 'fountain_spanish_courtyard', style: 'spanish-courtyard', x: -314, y: parkY, z: 25, scale: 1.05 },
    // 3. Key Sol Luxury Island Center Plaza: Modernist Honed Basalt Infinity & Brass Water-Wall
    { kind: 'fountain_modern_zen', style: 'modern-zen', x: 301, y: KEY_SOL_BOUNDS.baseY, z: -200, scale: 1.0 },
    // 4. Marina Cove Waterfront Promenade: Modernist Honed Basalt Infinity & Brass Water-Wall
    { kind: 'fountain_modern_zen', style: 'modern-zen', x: -45, y: 0, z: 182, scale: 1.0 },
  ];

  for (const spec of outdoorFountainSpecs) {
    const fx = createFountainWaterEffect(spec.style, spec.scale ?? 1.0);
    fx.group.position.set(spec.x, spec.y, spec.z);
    if (spec.rotY) fx.group.rotation.y = spec.rotY;
    outdoorFountainsRoot.add(fx.group);
    animatedOutdoorFountains.push({ fx, x: spec.x, z: spec.z });
  }

  // 10d. Bayview Observatory Park rolling hilltop lawn (-200..-110, -740..-650 -> center -155, -695)
  const bayviewGeo = new THREE.PlaneGeometry(66, 66, 12, 12);
  bayviewGeo.rotateX(-Math.PI * 0.5);
  const bvPos = bayviewGeo.attributes.position;
  for (let i = 0; i < bvPos.count; i++) {
    const wx = bvPos.getX(i) - 155;
    const wz = bvPos.getZ(i) - 695;
    bvPos.setY(i, getTerrainHeight(wx, wz) + SIDEWALK_HEIGHT + 0.03);
  }
  bayviewGeo.computeVertexNormals();
  const bayviewGrass = new THREE.Mesh(
    bayviewGeo,
    new THREE.MeshStandardMaterial({ color: 0x348c52, roughness: 0.9 }),
  );
  bayviewGrass.position.set(-155, 0, -695);
  bayviewGrass.receiveShadow = true;
  root.add(bayviewGrass);

  // 10e. Everglade Stunt & Drift Plaza paved arena (-740..-650, -290..-200 -> center -695, -245)
  const stuntPlazaPad = new THREE.Mesh(
    new THREE.BoxGeometry(66, 0.06, 66),
    new THREE.MeshStandardMaterial({ color: 0x252a36, roughness: 0.84 }),
  );
  stuntPlazaPad.position.set(-695, SIDEWALK_HEIGHT + 0.025, -245);
  stuntPlazaPad.receiveShadow = true;
  root.add(stuntPlazaPad);
  // 11. PBR Buildings with Real Transparent Glass Lobbies, Balconies, Villas & Penthouses!
  const facadeCache = new Map<string, THREE.MeshStandardMaterial>();
  const lobbyGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x86c8e8,
    roughness: 0.05,
    metalness: 0.14,
    transparent: true,
    opacity: 0.36,
    clearcoat: 1.0,
    envMapIntensity: 2.0,
    depthWrite: false,
  });
  const hvacMat = new THREE.MeshStandardMaterial({ color: 0x7e8796, roughness: 0.75, metalness: 0.35 });

  const roofMembranePbr = createRoofMembranePbr();
  const terracottaTilePbr = createTerracottaTilePbr();
  const stuccoTrimPbr = createStuccoPbr(0xf2ede3);
  const storefrontPbr = createStorefrontPbr();
  const storefrontMat = new THREE.MeshStandardMaterial({
    map: storefrontPbr.map,
    normalMap: storefrontPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: storefrontPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.25,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: storefrontPbr.emissiveMap,
    emissiveIntensity: 0.28,
    envMapIntensity: 1.45,
  });
  windowMaterials.push(storefrontMat);

  const sharedBuildingMats: SharedBuildingMaterials = {
    accentCache: new Map<number, THREE.MeshStandardMaterial>(),
    neonCache: new Map<number, THREE.MeshStandardMaterial>(),
    resortSlabMat: new THREE.MeshStandardMaterial({
      map: stuccoTrimPbr.map,
      normalMap: stuccoTrimPbr.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0xf7fafe,
      roughness: 0.42,
      metalness: 0.06,
    }),
    villaRoofMat: new THREE.MeshStandardMaterial({
      map: stuccoTrimPbr.map,
      color: 0xfbfaf7,
      roughness: 0.48,
    }),
    villaMidSlabMat: new THREE.MeshStandardMaterial({
      map: stuccoTrimPbr.map,
      color: 0xf2efe8,
      roughness: 0.5,
    }),
    villaPoolMat: new THREE.MeshPhysicalMaterial({
      color: 0x1fd8e8,
      roughness: 0.08,
      clearcoat: 1.0,
      emissive: 0x0b7b8f,
      emissiveIntensity: 0.35,
    }),
    roofMembraneMat: new THREE.MeshStandardMaterial({
      map: roofMembranePbr.map,
      normalMap: roofMembranePbr.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: roofMembranePbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.05,
    }),
    terracottaTileMat: new THREE.MeshStandardMaterial({
      map: terracottaTilePbr.map,
      normalMap: terracottaTilePbr.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: terracottaTilePbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
    }),
    stuccoTrimMat: new THREE.MeshStandardMaterial({
      map: stuccoTrimPbr.map,
      normalMap: stuccoTrimPbr.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: stuccoTrimPbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
    }),
    darkMetalMat: new THREE.MeshStandardMaterial({
      color: 0x485462,
      roughness: 0.4,
      metalness: 0.45,
    }),
    cedarWoodMat: new THREE.MeshStandardMaterial({
      color: 0x8a5a34,
      roughness: 0.7,
      metalness: 0.04,
    }),
    storefrontMat,
    balconyGlassMat: new THREE.MeshPhysicalMaterial({
      color: 0x5c9ab8,
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: 0.55,
      clearcoat: 1.0,
      envMapIntensity: 1.8,
      depthWrite: true,
    }),
  };

  const SHOWCASE_BUILDING_MAP: Record<string, InteriorPropKind> = {
    'b-108': 'building_hotel_solaire',
    'b-89': 'building_club_neon',
    'b-30': 'building_cafe_habana',
    'b-43': 'building_wynwood_gallery',
  };
  const UNIFIED_VENUE_IDS = UNIFIED_VENUE_BUILDING_IDS;
  const showcaseBuildingsRoot = new THREE.Group();
  root.add(showcaseBuildingsRoot);
  let fallbackLighthouseMesh: THREE.Object3D | null = null;
  let fallbackLighthouseSpec: BuildingSpec | null = null;
  let hasGltfLighthouse = false;
  const buildingLods: BuiltBuildingLod[] = [];
  const buildingInstBatches: BuildingInstBatch[] = [];
  let buildingInstDirty = true;
  let streetLampRangeSet: RangeInstancedSet | null = null;
  /** For each buildingLods index, the instanced kit batches it contributes instances to. */
  let buildingLodBatches: number[][] = [];
  const dirtyInstBatches = new Set<number>();
  // Multi-draw path: one BatchedMesh per kit material, with per-building instance visibility.
  interface KitBatchedRef {
    mesh: THREE.BatchedMesh;
    id: number;
    detail: boolean;
  }
  const kitBatchedMeshes: { mesh: THREE.BatchedMesh; isPrimaryShell: boolean }[] = [];
  let buildingBatchedRefs: KitBatchedRef[][] = [];
  const applyKitBatchedVisibility = (lodIdx: number) => {
    const refs = buildingBatchedRefs[lodIdx];
    if (!refs) return;
    const bl = buildingLods[lodIdx];
    const vis = bl.visible === true;
    const detail = vis && bl.detailVisible;
    for (let r = 0; r < refs.length; r++) {
      const ref = refs[r];
      ref.mesh.setVisibleAt(ref.id, ref.detail ? detail : vis);
    }
  };

  for (const b of blueprint.buildings) {
    const built = buildBuildingMesh(
      b,
      facadeCache,
      neonMaterials,
      windowMaterials,
      lobbyGlassMat,
      hvacMat,
      sharedBuildingMats,
    );
    root.add(built.group);
    const isShowcase =
      b.id in SHOWCASE_BUILDING_MAP || UNIFIED_VENUE_IDS.has(b.id) || AIRPORT_LANDMARK_BUILDING_IDS.has(b.id);
    if (isShowcase) {
      built.group.visible = false;
    }
    const isTallSkyline =
      b.style === 'skyscraper' || b.style === 'resort-tower' || b.style === 'stadium' || b.id === 'south-pier-lighthouse';
    const maxDist = isTallSkyline ? 720 : 460;
    buildingLods.push({
      spec: b,
      group: built.group,
      detailGroup: built.detailGroup,
      detailVisible: true,
      shadowMeshes: built.shadowMeshes,
      shadowVisible: true,
      x: b.x,
      z: b.z,
      maxDistSq: maxDist * maxDist,
      isShowcase,
    });
    if (b.id === 'south-pier-lighthouse') {
      fallbackLighthouseMesh = built.group;
      fallbackLighthouseSpec = b;
    }
  }

  // 12. Instanced Sculpted 20-Frond Miami Royal & Coastal Palm Trees (ringed silvery trunk + green crownshaft + coconuts!)
  const palmTrunkMat = new THREE.MeshStandardMaterial({
    map: palmBarkPbr.map,
    normalMap: palmBarkPbr.normalMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: palmBarkPbr.roughnessMap,
    roughness: 0.92,
    vertexColors: true,
  });
  const palmFrondMat = new THREE.MeshStandardMaterial({
    map: palmFrondTex,
    color: 0xc2cca8,
    alphaTest: 0.34,
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  const { geo: trunkGeo, tipOffset } = createCanonicalPalmTrunkGeometry();
  const crownGeo = createMergedPalmCrownGeometry();

  const palmCount = blueprint.palms.length;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, palmTrunkMat, palmCount);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;
  const crownInst = new THREE.InstancedMesh(crownGeo, palmFrondMat, palmCount);
  crownInst.castShadow = false; // Avoid costly alpha-tested shadow passes on Apple Metal / WebGL!

  const palmTip = new THREE.Vector3();
  blueprint.palms.forEach((p, idx) => {
    const hScale = p.height / 10;
    tmpObj.position.set(p.x, p.y, p.z);
    tmpObj.rotation.set(0, p.seed, 0);
    tmpObj.scale.set(hScale, hScale, hScale);
    tmpObj.updateMatrix();
    trunkInst.setMatrixAt(idx, tmpObj.matrix);

    palmTip.copy(tipOffset).multiplyScalar(hScale).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.seed);
    tmpObj.position.set(p.x + palmTip.x, p.y + palmTip.y - 0.1, p.z + palmTip.z);
    tmpObj.rotation.set(0, p.seed, 0);
    tmpObj.scale.set(hScale, hScale, hScale);
    tmpObj.updateMatrix();
    crownInst.setMatrixAt(idx, tmpObj.matrix);
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceMatrix.needsUpdate = true;
  root.add(trunkInst, crownInst);

  // 13. Instanced Streetlights (~240 meshes -> 2 InstancedMesh poles/arms + light bulbs)
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a3342, metalness: 0.75, roughness: 0.32 });
  const slCount = blueprint.streetLights.length;
  const poleGeo = new THREE.CylinderGeometry(0.1, 0.16, 6.8, 7);
  poleGeo.translate(0, 3.4, 0);
  const armGeo = new THREE.BoxGeometry(0.12, 0.12, 1.65);
  armGeo.translate(0, 6.72, 0.72);
  const bulbGeo = new THREE.BoxGeometry(0.42, 0.14, 0.72);
  bulbGeo.translate(0, 6.6, 1.38);

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, slCount);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, slCount);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b5,
    emissive: 0xffd28a,
    emissiveIntensity: 1.5,
  });
  streetLampMaterials.push(lampMat);
  const bulbInst = new THREE.InstancedMesh(bulbGeo, lampMat, slCount);
  const tmpColor = new THREE.Color();

  blueprint.streetLights.forEach((sl, idx) => {
    tmpObj.position.set(sl.x, sl.y, sl.z);
    tmpObj.rotation.set(0, sl.yaw, 0);
    tmpObj.scale.set(1, 1, 1);
    tmpObj.updateMatrix();
    poleInst.setMatrixAt(idx, tmpObj.matrix);
    armInst.setMatrixAt(idx, tmpObj.matrix);
    bulbInst.setMatrixAt(idx, tmpObj.matrix);
    tmpColor.setHex(sl.color);
    bulbInst.setColorAt(idx, tmpColor);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  armInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  if (bulbInst.instanceColor) bulbInst.instanceColor.needsUpdate = true;
  root.add(poleInst, armInst, bulbInst);

  // 14. Beach Lifeguard Towers & Umbrellas (primitive fallback hidden once bespoke Blender GLBs attach!)
  const fallbackBeachPropsRoot = new THREE.Group();
  root.add(fallbackBeachPropsRoot);
  const worldPropsGltfRoot = new THREE.Group();
  root.add(worldPropsGltfRoot);

  for (const prop of blueprint.beachProps) {
    const g = new THREE.Group();
    g.position.set(prop.x, prop.y, prop.z);
    g.rotation.y = prop.yaw;
    if (prop.kind === 'lifeguard') {
      const hutMat = new THREE.MeshStandardMaterial({ color: prop.color, roughness: 0.55 });
      const legMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.7 });
      for (const lx of [-1.2, 1.2]) {
        for (const lz of [-1.2, 1.2]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.4, 0.22), legMat);
          leg.position.set(lx, 1.2, lz);
          g.add(leg);
        }
      }
      const deck = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.2, 3.8), boardwalkMat);
      deck.position.y = 2.35;
      g.add(deck);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.9, 2.2, 2.9), hutMat);
      cabin.position.y = 3.45;
      cabin.castShadow = true;
      g.add(cabin);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.55, 1.15, 4), legMat);
      roof.rotation.y = Math.PI * 0.25;
      roof.position.y = 5.1;
      g.add(roof);
    } else {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.6, 8), seawallMat);
      pole.position.y = 1.3;
      g.add(pole);
      const canopy = new THREE.Mesh(
        new THREE.ConeGeometry(1.9, 0.65, 12),
        new THREE.MeshStandardMaterial({ color: prop.color, roughness: 0.65 }),
      );
      canopy.position.y = 2.6;
      canopy.castShadow = true;
      g.add(canopy);
    }
    fallbackBeachPropsRoot.add(g);
  }

  // 15. Sculpted Moored & Offshore Yachts
  blueprint.yachts.forEach((ySpec, idx) => {
    const mesh = buildYachtMesh(ySpec.length, ySpec.accentColor);
    mesh.position.set(ySpec.x, -0.5, ySpec.z);
    mesh.rotation.y = -ySpec.yaw;
    root.add(mesh);
    yachts.push({ group: mesh, baseY: -0.5, phase: idx * 1.1 });
  });

  scene.add(root);

  let gfxBuildingScaleSq = 1.0;
  let gfxDetailDistSq = 148 * 148;
  let gfxShadowDistSq = 108 * 108;
  let gfxShadowsEnabled = true;
  let gfxPropScaleSq = 1.0;
  let gfxStreetPropsEnabled = true;
  let gfxFountainsEnabled = true;
  let lastNightApplied = -999;
  const interiorParallaxNight = { value: 0.0 };

  /**
   * Injects a real-time 3D Interior-Mapping (virtual cube-room parallax) shader into architectural
   * building glass materials so every window displays recessed 3D rooms, varied Venetian blinds,
   * curtains, ceiling light strips, and crisp Fresnel sky reflection instead of flat blue quads!
   */
  const attachInteriorParallax = (
    mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
    opts: { litBias: number; coolTint: number; grime: number; storefront?: boolean },
  ) => {
    mat.customProgramCacheKey = () => `solcoast_int_parallax_${opts.litBias}_${opts.coolTint}_${opts.grime}_${opts.storefront ? 1 : 0}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uParallaxNight = interiorParallaxNight;
      shader.uniforms.uLitBias = { value: opts.litBias };
      shader.uniforms.uCoolTint = { value: opts.coolTint };
      shader.uniforms.uGlassGrime = { value: opts.grime };
      shader.uniforms.uIsStorefront = { value: opts.storefront ? 1.0 : 0.0 };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vIntWorldPos;
          varying vec3 vIntWorldNormal;
          varying vec2 vIntUv;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vIntUv = uv;
          vec4 intLocalPos = vec4(transformed, 1.0);
          vec3 intLocalNorm = objectNormal;
          #if defined( USE_BATCHING ) || defined( USE_INSTANCING )
            #ifdef USE_BATCHING
              mat4 intInstMat = batchingMatrix;
            #else
              mat4 intInstMat = instanceMatrix;
            #endif
            intLocalPos = intInstMat * intLocalPos;
            // Exact inverse-transpose normal scaling for non-uniformly scaled instanced buildings!
            vec3 c0 = intInstMat[0].xyz;
            vec3 c1 = intInstMat[1].xyz;
            vec3 c2 = intInstMat[2].xyz;
            mat3 instNormMat = mat3(
              c0 / max(dot(c0, c0), 1e-6),
              c1 / max(dot(c1, c1), 1e-6),
              c2 / max(dot(c2, c2), 1e-6)
            );
            intLocalNorm = instNormMat * intLocalNorm;
          #endif
          vec4 intWp = modelMatrix * intLocalPos;
          vIntWorldPos = intWp.xyz;
          vIntWorldNormal = normalize(mat3(modelMatrix) * intLocalNorm);`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uParallaxNight;
          uniform float uLitBias;
          uniform float uCoolTint;
          uniform float uGlassGrime;
          uniform float uIsStorefront;
          varying vec3 vIntWorldPos;
          varying vec3 vIntWorldNormal;
          varying vec2 vIntUv;

          float intHash21(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.5);
            return fract(p.x * p.y);
          }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec3 N = normalize(vIntWorldNormal);
            vec3 upRef = abs(N.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
            vec3 T = normalize(cross(upRef, N));
            vec3 toCam = cameraPosition - vIntWorldPos;
            float camDistSq = dot(toCam, toCam);
            vec3 V = toCam * inversesqrt(max(camDistSq, 1e-6));

            // Per-window deterministic seed in world space so adjacent windows NEVER clone!
            vec2 winCell = floor(vec2(dot(vIntWorldPos, T) * 0.42, vIntWorldPos.y * 0.34));
            float seedA = intHash21(winCell + vec2(3.1, 7.7));
            float seedB = intHash21(winCell + vec2(19.3, 41.9));
            float seedC = intHash21(winCell + vec2(73.1, 11.4));

            vec3 roomCol;
            if (camDistSq < 165.0 * 165.0) {
              vec3 B = cross(N, T);
              // Raycast virtual 3D room box behind glass pane (room coords [-1..1] x [-1..1] x [0..-depth])
              vec2 pUv = fract(vIntUv);
              vec2 roomXY = pUv * 2.0 - 1.0;
              float roomDepth = mix(0.95, 1.45, uIsStorefront);
              vec3 rayDir = vec3(-dot(V, T), -dot(V, B), -max(abs(dot(V, N)), 0.12));

              vec3 tMax;
              tMax.x = (sign(rayDir.x) - roomXY.x) / (rayDir.x + 1e-4 * (step(0.0, rayDir.x) * 2.0 - 1.0));
              tMax.y = (sign(rayDir.y) - roomXY.y) / (rayDir.y + 1e-4 * (step(0.0, rayDir.y) * 2.0 - 1.0));
              tMax.z = -roomDepth / rayDir.z;
              float tHit = min(min(tMax.x, tMax.y), tMax.z);
              vec3 hitPos = vec3(roomXY, 0.0) + rayDir * tHit;
              float depthFade = clamp(1.0 + hitPos.z * 0.45, 0.22, 1.0);

              // Distinguish ceiling, floor, back wall, and side walls inside virtual room
              bool isCeiling = tHit >= tMax.y - 0.002 && rayDir.y > 0.0;
              bool isFloor = tHit >= tMax.y - 0.002 && rayDir.y < 0.0;
              bool isBack = tHit >= tMax.z - 0.002;

              vec3 wallBase = mix(vec3(0.56, 0.50, 0.43), vec3(0.42, 0.48, 0.54), seedB);
              roomCol = wallBase * (0.55 + 0.35 * depthFade);
              if (isCeiling) {
                roomCol = vec3(0.74, 0.72, 0.68);
                // Recessed ceiling light fixture panel
                float panel = step(abs(hitPos.x), 0.45) * step(abs(hitPos.z + roomDepth * 0.52), 0.26);
                roomCol += vec3(1.15, 1.02, 0.84) * panel;
              } else if (isFloor) {
                roomCol = mix(vec3(0.24, 0.18, 0.14), vec3(0.26, 0.28, 0.32), seedC) * 0.72;
              } else if (isBack) {
                // Subtle interior furniture / desk / framed art silhouette band on back wall
                float lowerDesk = smoothstep(-0.25, -0.35, hitPos.y);
                float artFrame = step(abs(hitPos.x - (seedA - 0.5) * 0.6), 0.28) * step(abs(hitPos.y - 0.18), 0.24);
                roomCol = mix(roomCol, roomCol * 0.52, lowerDesk * 0.7);
                roomCol = mix(roomCol, vec3(0.22, 0.28, 0.35) + seedC * 0.2, artFrame * 0.65);
              }

              // Venetian blinds & side drapery variation per window
              float blindDrop = mix(0.18, 0.78, seedA);
              float hasBlinds = step(0.32, seedB) * (1.0 - uIsStorefront * 0.85);
              float inBlind = hasBlinds * step(1.0 - blindDrop, pUv.y);
              float slat = 0.78 + 0.22 * sin(pUv.y * 62.0);
              roomCol = mix(roomCol, vec3(0.76, 0.73, 0.67) * slat, inBlind * 0.76);

              // Side curtains on ~30% of residential windows
              float hasCurtain = step(0.68, seedC) * (1.0 - uIsStorefront);
              float inCurtain = hasCurtain * (1.0 - smoothstep(0.14, 0.22, min(pUv.x, 1.0 - pUv.x)));
              roomCol = mix(roomCol, vec3(0.22, 0.20, 0.22), inCurtain * 0.82);
            } else {
              // Distant windows (>165m): skip 3D room raycast & blinds trig; keep matching per-cell tone & night glow
              roomCol = mix(vec3(0.45, 0.40, 0.34), vec3(0.34, 0.39, 0.44), seedB);
            }

            // Room illumination (warm residential tungsten, cool office daylight, or dark unlit room)
            float occupied = step(1.0 - uLitBias, seedA);
            vec3 lightTint = mix(vec3(1.0, 0.78, 0.48), vec3(0.76, 0.90, 1.0), step(1.0 - uCoolTint, seedC));
            float dayInterior = mix(0.08, 0.22, uIsStorefront);
            float nightInterior = occupied * mix(0.55, 1.35, seedB) * (0.28 + 0.72 * uParallaxNight);
            float roomVis = mix(dayInterior, nightInterior, clamp(uParallaxNight * 1.15, 0.0, 1.0));

            // Realistic dark interior glazing + crisp Schlick Fresnel sky reflection on outer pane (pow-free for Apple Metal WebGL!)
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float om = 1.0 - ndv;
            float om2 = om * om;
            float fres = 0.06 + 0.94 * (om2 * om2);
            vec3 interiorOut = roomCol * lightTint * (roomVis + occupied * 0.08 * (1.0 - uParallaxNight));
            // Gritty dust/water-spot patina on distressed windows
            if (uGlassGrime > 0.01) {
              float grime = uGlassGrime * (0.35 + 0.65 * (1.0 - fract(vIntUv.y)));
              interiorOut *= (1.0 - grime * 0.55);
            }

            diffuseColor.rgb = mix(diffuseColor.rgb * 0.55 + interiorOut * 0.65, diffuseColor.rgb, fres * 0.72);
            totalEmissiveRadiance = interiorOut * (1.0 - fres * 0.58) * mix(0.55, 1.45, uParallaxNight);
          }`,
        );
    };
  };

  const applyGraphicsOptions = (opts: CityGraphicsOptions) => {
    waterUniforms.uQuality.value =
      opts.oceanQuality === 'ultra' ? 2.0 : opts.oceanQuality === 'standard' ? 1.0 : 0.0;
    gfxBuildingScaleSq = opts.buildingScale * opts.buildingScale;
    gfxDetailDistSq = opts.buildingDetailDist * opts.buildingDetailDist;
    gfxShadowsEnabled = opts.shadows !== 'off';
    const shDist = opts.shadows === 'high' ? 108 : opts.shadows === 'medium' ? 80 : 54;
    gfxShadowDistSq = shDist * shDist;
    gfxPropScaleSq = opts.propScale * opts.propScale;
    gfxStreetPropsEnabled = opts.streetProps;
    gfxFountainsEnabled = opts.fountainsAndBirds;
    buildingInstDirty = true;

    // Palm trees & dune grass toggle + palm trunk shadow casting (only on High shadows)
    trunkInst.visible = opts.palmTrees;
    crownInst.visible = opts.palmTrees;
    duneGrassInst.visible = opts.palmTrees;
    trunkInst.castShadow = opts.shadows === 'high';
    deckMesh.castShadow = gfxShadowsEnabled;

    // Toggle clearcoat BRDF lobe on physical materials (major mobile fragment speedup when off!)
    const wantClearcoat = opts.reflections === 'full' ? 1.0 : 0.0;
    for (const mat of [lobbyGlassMat, sharedBuildingMats.balconyGlassMat, sharedBuildingMats.villaPoolMat, fountainWaterMat]) {
      if (mat.clearcoat !== wantClearcoat) {
        mat.clearcoat = wantClearcoat;
        mat.needsUpdate = true;
      }
    }

    if (!gfxFountainsEnabled) {
      for (let i = 0; i < animatedOutdoorFountains.length; i++) {
        animatedOutdoorFountains[i].fx.group.visible = false;
      }
    }
    if (!gfxStreetPropsEnabled) {
      for (let i = 0; i < culledWorldProps.length; i++) {
        culledWorldProps[i].obj.visible = false;
      }
    }
  };

  const CRANE_KEYS: ReadonlyArray<readonly [number, number, number, boolean]> = [
    [0.0, 10.0, 13.3, false],
    [0.16, 10.0, 15.4, true],
    [0.42, -3.1, 15.4, true],
    [0.56, -3.1, 3.9, true],
    [0.66, -3.1, 15.4, false],
    [0.88, 10.0, 15.4, false],
    [1.0, 10.0, 13.3, false],
  ];

  const updateAnimation = (
    elapsed: number,
    nightFactor: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    fogColor: THREE.Color,
    focusX = 0,
    focusZ = 0,
  ) => {
    waterUniforms.uTime.value = elapsed;
    waterUniforms.uSunDir.value.copy(sunDir);
    waterUniforms.uSunColor.value.copy(sunColor);
    waterUniforms.uFogColor.value.copy(fogColor);
    waterUniforms.uNightFactor.value = nightFactor;

    // Zone-level distance culling for far-north town (Palmetto Estates + Sunset Village ~3,000 meshes),
    // Biscayne Expressway corridor, Port Sol crane yard, Metro Precinct parked cars, & Urban Plazas.
    const townDx = -260 - focusX;
    const townDz = -1100 - focusZ;
    const showTown = townDx * townDx + townDz * townDz < 760 * 760 * Math.max(0.55, gfxBuildingScaleSq);
    townGroup.visible = showTown;

    const civicDx = -200 - focusX;
    const civicDz = -780 - focusZ;
    civicGroup.visible = civicDx * civicDx + civicDz * civicDz < 720 * 720 * Math.max(0.55, gfxBuildingScaleSq);

    const portDx = -475 - focusX;
    const portDz = 290 - focusZ;
    const showPort = portDx * portDx + portDz * portDz < 740 * 740 * Math.max(0.55, gfxBuildingScaleSq);
    portDeckGroup.visible = showPort;

    const precinctDx = -264 - focusX;
    const precinctDz = -345 - focusZ;
    const precinctDistSq = precinctDx * precinctDx + precinctDz * precinctDz;
    precinctGroup.visible = precinctDistSq < 460 * 460 * Math.max(0.5, gfxBuildingScaleSq);
    precinctParkedRoot.visible = precinctDistSq < 250 * 250 * Math.max(0.5, gfxPropScaleSq);

    const plazaDx = -155 - focusX;
    const plazaDz = -165 - focusZ;
    plazasGroup.visible = plazaDx * plazaDx + plazaDz * plazaDz < 360 * 360 * Math.max(0.5, gfxPropScaleSq);

    // Palmetto Estates alarm lamps & doors: only tick when northern town is in range
    if (showTown) {
      for (const lamp of estateAlarmLamps.values()) {
        if (lamp.state === 'armed') {
          lamp.mat.emissiveIntensity = elapsed % 1 < 0.55 ? 2.4 : 0.15;
        } else if (lamp.state === 'tripped') {
          lamp.mat.emissive.setHex(0xff2a2a);
          lamp.mat.emissiveIntensity = 2.2;
        } else if (lamp.state === 'disabled') {
          lamp.mat.emissive.setHex(0x2aff7a);
          lamp.mat.emissiveIntensity = 0.9;
        } else {
          lamp.mat.emissiveIntensity = 0.12;
        }
      }

      for (const anim of estateDoorAnims.values()) {
        if (Math.abs(anim.t - anim.target) > 0.0005) {
          anim.t += (anim.target - anim.t) * 0.18;
          if (Math.abs(anim.t - anim.target) <= 0.0005) anim.t = anim.target;
          anim.apply(anim.t);
        }
      }
    }

    // Metro Precinct yard gate: panels slide open along the fence, barrier arm rises;
    // the front-plaza flag sways gently in the coastal breeze.
    if (precinctGroup.visible) {
      if (precinctGateAnim.panelW && precinctGateAnim.panelE) {
        if (Math.abs(precinctGateAnim.t - precinctGateAnim.target) > 0.0005) {
          precinctGateAnim.t += (precinctGateAnim.target - precinctGateAnim.t) * 0.09;
          if (Math.abs(precinctGateAnim.t - precinctGateAnim.target) <= 0.0005) {
            precinctGateAnim.t = precinctGateAnim.target;
          }
        }
        const gt = precinctGateAnim.t;
        precinctGateAnim.panelW.position.x = -267.0 - 6.0 * gt;
        precinctGateAnim.panelE.position.x = -261.0 + 6.0 * gt;
        if (precinctGateAnim.barrier) precinctGateAnim.barrier.rotation.z = -1.25 * gt;
      }
      if (precinctGateAnim.flag) {
        precinctGateAnim.flag.rotation.y = Math.sin(elapsed * 0.7) * 0.09;
        precinctGateAnim.flag.rotation.z = Math.sin(elapsed * 1.7) * 0.02;
      }
    }

    // STS crane load/discharge cycles (16 s) — only tick when Port Sol is visible
    if (showPort) {
      for (const ca of craneAnims) {
        let tz = -3.1;
        let sy = 15.4;
        let cont = false;
        if (containershipBerthed) {
          const cyc = ((elapsed * 0.0625 + ca.phase) % 1 + 1) % 1;
          tz = CRANE_KEYS[0][1];
          sy = CRANE_KEYS[0][2];
          cont = CRANE_KEYS[0][3];
          for (let ki = 0; ki < CRANE_KEYS.length - 1; ki++) {
            const [t0, z0, y0, c0] = CRANE_KEYS[ki];
            const [t1, z1, y1] = CRANE_KEYS[ki + 1];
            if (cyc >= t0 && cyc <= t1) {
              const f = t1 > t0 ? (cyc - t0) / (t1 - t0) : 0;
              const e = f * f * (3 - 2 * f);
              tz = z0 + (z1 - z0) * e;
              sy = y0 + (y1 - y0) * e;
              cont = c0;
              break;
            }
          }
        }
        ca.hoist.position.z = tz;
        ca.spreader.position.y = sy;
        const cableLen = Math.max(0.5, 21.0 - sy);
        ca.cables[0].scale.y = cableLen;
        ca.cables[1].scale.y = cableLen;
        ca.container.visible = cont;
      }
      for (const rtg of rtgAnims) {
        rtg.group.position.x = rtg.baseX + Math.sin(elapsed * 0.008 + rtg.phase) * rtg.travel;
      }
    }

    // Dynamic building distance & LOD culling (~90% fewer draw calls & shadow checks across the 9x9 metropolis!)
    const DETAIL_DIST_SQ = gfxDetailDistSq;
    const SHADOW_DIST_SQ = gfxShadowDistSq;
    let anyInstLodChanged = buildingInstDirty;
    for (let i = 0; i < buildingLods.length; i++) {
      const bl = buildingLods[i];
      if (bl.isShowcase) continue;
      if (bl.group === fallbackLighthouseMesh && hasGltfLighthouse) {
        continue;
      }
      const dx = bl.x - focusX;
      const dz = bl.z - focusZ;
      const dSq = dx * dx + dz * dz;
      const visible = dSq < bl.maxDistSq * gfxBuildingScaleSq;
      if (bl.isInstancedKit) {
        const showDetail = visible && dSq < DETAIL_DIST_SQ;
        const castSh = visible && gfxShadowsEnabled && dSq < SHADOW_DIST_SQ;
        if (visible !== bl.visible || showDetail !== bl.detailVisible || castSh !== bl.shadowVisible) {
          bl.visible = visible;
          bl.detailVisible = showDetail;
          bl.shadowVisible = castSh;
          // Only the batches this building feeds need repacking (a full repack re-uploaded ~900
          // instance buffers and hitched the frame whenever any building crossed a boundary).
          const owned = buildingLodBatches[i];
          if (owned) for (let k = 0; k < owned.length; k++) dirtyInstBatches.add(owned[k]);
          applyKitBatchedVisibility(i);
          anyInstLodChanged = true;
        }
        continue;
      }
      bl.group.visible = visible;
      if (visible) {
        const showDetail = dSq < DETAIL_DIST_SQ;
        if (showDetail !== bl.detailVisible) {
          bl.detailVisible = showDetail;
          bl.detailGroup.visible = showDetail;
          if (bl.detailMeshes) {
            for (let m = 0; m < bl.detailMeshes.length; m++) {
              bl.detailMeshes[m].visible = showDetail;
            }
          }
        }
        const castSh = gfxShadowsEnabled && dSq < SHADOW_DIST_SQ;
        if (castSh !== bl.shadowVisible) {
          bl.shadowVisible = castSh;
          for (let s = 0; s < bl.shadowMeshes.length; s++) {
            bl.shadowMeshes[s].castShadow = castSh;
          }
        }
      }
    }
    if (buildingInstDirty && kitBatchedMeshes.length > 0) {
      buildingInstDirty = false;
      for (let i = 0; i < buildingBatchedRefs.length; i++) applyKitBatchedVisibility(i);
      for (const k of kitBatchedMeshes) k.mesh.castShadow = k.isPrimaryShell && gfxShadowsEnabled;
    }
    // Repack instanced building kit batches ONLY when at least one building crosses a culling/LOD boundary!
    if (anyInstLodChanged && buildingInstBatches.length > 0) {
      const repackAll = buildingInstDirty;
      buildingInstDirty = false;
      const repackList = repackAll ? null : Array.from(dirtyInstBatches);
      dirtyInstBatches.clear();
      const repackCount = repackList ? repackList.length : buildingInstBatches.length;
      for (let ri = 0; ri < repackCount; ri++) {
        const bi = repackList ? repackList[ri] : ri;
        const batch = buildingInstBatches[bi];
        const entries = batch.entries;
        const inst = batch.inst;
        let activeCount = 0;
        let anyShadow = false;
        for (let ei = 0; ei < entries.length; ei++) {
          const e = entries[ei];
          const bl = buildingLods[e.lodIdx];
          if (!bl.visible) continue;
          if (batch.isCloseDetail && !bl.detailVisible) continue;
          inst.setMatrixAt(activeCount, e.matrix);
          batch.weatherBase?.setX(activeCount, e.segBase ?? 0);
          if (batch.hasColors && e.color) {
            inst.setColorAt(activeCount, e.color);
          }
          if (batch.isPrimaryShell && bl.shadowVisible) {
            anyShadow = true;
          }
          activeCount++;
        }
        inst.count = activeCount;
        inst.visible = activeCount > 0;
        inst.castShadow = batch.isPrimaryShell && gfxShadowsEnabled && anyShadow;
        if (activeCount > 0) {
          inst.instanceMatrix.needsUpdate = true;
          if (batch.weatherBase) batch.weatherBase.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        }
      }
    }
    // Distance-cull Club Neon's rear VIP parking lot signage, wheel stops, & parked cars
    const lotDx = 42 - focusX;
    const lotDz = -64 - focusZ;
    lotGroup.visible = lotDx * lotDx + lotDz * lotDz < 220 * 220 * gfxBuildingScaleSq;

    if (Math.abs(nightFactor - lastNightApplied) > 0.002) {
      lastNightApplied = nightFactor;
      interiorParallaxNight.value = nightFactor;
      const lampFade = Math.max(0, Math.min(1, (nightFactor - 0.28) / 0.45));
      const neonIntensity = 0.14 + Math.pow(nightFactor, 1.2) * 1.15;
      for (const mat of neonMaterials) {
        mat.emissiveIntensity = neonIntensity;
      }
      const winIntensity = 0.01 + Math.pow(nightFactor, 1.4) * 0.82;
      for (const mat of windowMaterials) {
        mat.emissiveIntensity = winIntensity;
      }
      const lampIntensity = 0.08 + lampFade * 1.45;
      for (const mat of streetLampMaterials) {
        mat.emissiveIntensity = lampIntensity;
      }
    }

    lighthouseBeacon.rotation.y = elapsed * 1.6;
    lighthouseBeacon.position.y = SOUTH_PIER.deckY + 15.6 + Math.sin(elapsed * 2.2) * 0.2;
    airportHandles.update(elapsed, nightFactor, focusX, focusZ);
    streetLampRangeSet?.update(focusX, focusZ);

    for (const y of yachts) {
      y.group.position.y = y.baseY + Math.sin(elapsed * 1.3 + y.phase) * 0.14;
      y.group.rotation.z = Math.sin(elapsed * 0.9 + y.phase) * 0.028;
    }

    // Gentle Miami coastal breeze swaying palm crowns
    for (const pc of palmCrowns) {
      pc.group.rotation.z = Math.sin(elapsed * 1.15 + pc.phase) * 0.045;
      pc.group.rotation.x = Math.cos(elapsed * 0.85 + pc.phase) * 0.03;
    }

    // Distance-cull beach umbrellas, lifeguards, and hoops beyond detail range
    if (gfxStreetPropsEnabled) {
      for (let i = 0; i < culledWorldProps.length; i++) {
        const cp = culledWorldProps[i];
        const dx = cp.x - focusX;
        const dz = cp.z - focusZ;
        cp.obj.visible = dx * dx + dz * dz < cp.maxDistSq * gfxPropScaleSq;
      }
    }

    // Distance-cull & animate outdoor city fountains (only update visible fountains within range!)
    if (gfxFountainsEnabled) {
      const FOUNTAIN_DIST_SQ = 175 * 175 * gfxPropScaleSq;
      for (let i = 0; i < animatedOutdoorFountains.length; i++) {
        const entry = animatedOutdoorFountains[i];
        const dx = entry.x - focusX;
        const dz = entry.z - focusZ;
        const vis = dx * dx + dz * dz < FOUNTAIN_DIST_SQ;
        entry.fx.group.visible = vis;
        if (vis) entry.fx.update(elapsed);
      }
    }
  };

  const disposeTexAndCanvas = (tex: THREE.Texture | null | undefined) => {
    if (!tex) return;
    const img = tex.image as unknown;
    if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
      img.width = 0;
      img.height = 0;
    }
    tex.dispose();
  };

  const applyPhotoTextures = (textures: LoadedGameAssets['textures']) => {
    parkHandles.applyPhotoTextures(textures);
    if (textures.roofTile) {
      sharedBuildingMats.terracottaTileMat.map = textures.roofTile.map;
      sharedBuildingMats.terracottaTileMat.normalMap = textures.roofTile.normalMap;
      sharedBuildingMats.terracottaTileMat.normalScale.set(1.25, 1.25);
      sharedBuildingMats.terracottaTileMat.roughnessMap = textures.roofTile.roughnessMap;
      sharedBuildingMats.terracottaTileMat.roughness = 0.88;
      sharedBuildingMats.terracottaTileMat.color.setHex(0xe8d8cc);
      sharedBuildingMats.terracottaTileMat.needsUpdate = true;
    }
    // Keep our authentic ringed silvery-grey coastal palm bark on palmTrunkMat (oak bark belongs on Live Oaks, not palms!)
    if (textures.bark) {
      palmTrunkMat.normalScale.set(1.5, 1.5);
      palmTrunkMat.needsUpdate = true;
    }
    if (textures.concrete) {
      // Mainland terrain uses clean vertex-color biome zoning without tiled concrete panel seams
      mainlandMat.color.setHex(0xffffff);
      mainlandMat.needsUpdate = true;
    }
    if (textures.sand) {
      beachMat.map = textures.sand.map;
      beachMat.normalMap = textures.sand.normalMap;
      beachMat.roughnessMap = textures.sand.roughnessMap;
      beachMat.color.setHex(0xffffff);
      beachMat.needsUpdate = true;

      keySandMat.map = textures.sand.map;
      keySandMat.normalMap = textures.sand.normalMap;
      keySandMat.roughnessMap = textures.sand.roughnessMap;
      keySandMat.needsUpdate = true;
      disposeTexAndCanvas(sandPbr.map);
      disposeTexAndCanvas(sandPbr.normalMap);
      disposeTexAndCanvas(sandPbr.roughnessMap);
    }
    if (textures.wood) {
      boardwalkMat.map = textures.wood.map;
      boardwalkMat.normalMap = textures.wood.normalMap;
      boardwalkMat.roughnessMap = textures.wood.roughnessMap;
      boardwalkMat.needsUpdate = true;
      disposeTexAndCanvas(woodPbr.map);
      disposeTexAndCanvas(woodPbr.normalMap);
      disposeTexAndCanvas(woodPbr.roughnessMap);
    }
    if (textures.asphalt) {
      // Road ribbon UVs already store (1, rep), so a single shared photo asphalt repeat (1.5, 0.85) covers ALL roads!
      const roadMap = textures.asphalt.map.clone();
      roadMap.repeat.set(1.5, 0.85);
      roadMap.needsUpdate = true;
      const roadNorm = textures.asphalt.normalMap.clone();
      roadNorm.repeat.set(1.5, 0.85);
      roadNorm.needsUpdate = true;
      const roadRough = textures.asphalt.roughnessMap.clone();
      roadRough.repeat.set(1.5, 0.85);
      roadRough.needsUpdate = true;
      roadMat.map = roadMap;
      roadMat.normalMap = roadNorm;
      roadMat.normalScale.set(1.1, 1.1);
      roadMat.roughnessMap = roadRough;
      roadMat.roughness = 0.84;
      roadMat.color.setHex(0x8a909a);
      roadMat.needsUpdate = true;
      intersectionMat.map = textures.asphalt.map;
      intersectionMat.normalMap = textures.asphalt.normalMap;
      intersectionMat.normalScale.set(1.1, 1.1);
      intersectionMat.roughnessMap = textures.asphalt.roughnessMap;
      intersectionMat.roughness = 0.84;
      intersectionMat.color.setHex(0x808690);
      intersectionMat.needsUpdate = true;
      roadMarkingsGroup.visible = true;
      disposeTexAndCanvas(asphaltPbr.map);
      disposeTexAndCanvas(asphaltPbr.normalMap);
      disposeTexAndCanvas(asphaltPbr.roughnessMap);
    }
  };

  const disposeSubtree = (obj: THREE.Object3D) => {
    if (obj.parent) obj.parent.remove(obj);
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  };

  const attachBuildingKit = (
    kitMap: Map<BuildingKitKind, THREE.Group>,
    interiorTexMap: InteriorTextureMap,
  ) => {
    if (kitMap.size === 0) return;

    const STYLE_KIT_MAP: Partial<Record<BuildingSpec['style'], BuildingKitKind[]>> = {
      'art-deco': ['kit_artdeco_ziggurat', 'kit_artdeco_streamline', 'kit_artdeco_tripartite'],
      skyscraper: ['kit_skyscraper_stepped', 'kit_skyscraper_slanted', 'kit_skyscraper_cantilever'],
      'resort-tower': ['kit_resort_wave', 'kit_resort_terrace'],
      mediterranean: ['kit_med_courtyard', 'kit_med_belvedere'],
      villa: ['kit_villa_modern', 'kit_villa_terrace'],
      'neon-club': ['kit_club_lounge'],
      'warehouse-mural': ['kit_wynwood_gallery', 'kit_wynwood_loft'],
    };
    const SLUM_KITS: BuildingKitKind[] = ['kit_slum_tenement', 'kit_slum_bodega', 'kit_slum_projects'];
    const SUBURB_KITS: BuildingKitKind[] = ['kit_suburb_bungalow', 'kit_suburb_ranch', 'kit_med_courtyard'];
    const SLUM_WALLS = [0xb8ab94, 0xa8a395, 0xc0aa94, 0x9aa59d, 0xa69b8d];
    const SLUM_ACCENTS = [0x8c4234, 0x355e62, 0x9c7b38, 0x6b483a];
    const SUBURB_WALLS = [0xe4dac6, 0xd8cbb6, 0xd4dcd2, 0xe6d3bc, 0xdad4c8];
    const AWNING_PALETTE = [0x264b42, 0x8a3f2f, 0x263f5a, 0x6c4c34, 0x34524a];

    const makeTexturedStd = (
      texKey: keyof InteriorTextureMap,
      colorHex: number,
      roughness: number,
      metalness = 0.04,
      normalStrength = 0.85,
      useVertexColors = true,
      useDiffuseMap = true,
    ): THREE.MeshStandardMaterial => {
      const pbr = interiorTexMap[texKey];
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        map: useDiffuseMap ? (pbr?.map ?? null) : null,
        normalMap: pbr?.normalMap ?? null,
        normalScale: new THREE.Vector2(normalStrength, normalStrength),
        roughnessMap: pbr?.roughnessMap ?? null,
        roughness,
        metalness,
        vertexColors: useVertexColors,
      });
    };

    // Architectural window glass materials with real-time 3D Interior-Mapping (Room Parallax) shader!
    const darkGlassMat = new THREE.MeshStandardMaterial({
      color: 0x2d5375,
      roughness: 0.06,
      metalness: 0.42,
      envMapIntensity: 2.35,
    });
    attachInteriorParallax(darkGlassMat, { litBias: 0.24, coolTint: 0.55, grime: 0.04 });

    const litWarmGlassMat = new THREE.MeshStandardMaterial({
      color: 0x354d62,
      roughness: 0.08,
      metalness: 0.28,
      emissive: new THREE.Color(0xffd28e),
      emissiveIntensity: 0.28,
      envMapIntensity: 1.9,
    });
    attachInteriorParallax(litWarmGlassMat, { litBias: 0.82, coolTint: 0.15, grime: 0.04 });

    const litCoolGlassMat = new THREE.MeshStandardMaterial({
      color: 0x2d4a64,
      roughness: 0.08,
      metalness: 0.3,
      emissive: new THREE.Color(0xbce6ff),
      emissiveIntensity: 0.28,
      envMapIntensity: 1.95,
    });
    attachInteriorParallax(litCoolGlassMat, { litBias: 0.78, coolTint: 0.78, grime: 0.04 });

    const storefrontGlassMat = new THREE.MeshStandardMaterial({
      color: 0x263f54,
      roughness: 0.06,
      metalness: 0.34,
      emissive: new THREE.Color(0xffcf88),
      emissiveIntensity: 0.34,
      envMapIntensity: 2.0,
    });
    attachInteriorParallax(storefrontGlassMat, { litBias: 0.88, coolTint: 0.22, grime: 0.06, storefront: true });

    const barredGlassMat = new THREE.MeshStandardMaterial({
      color: 0x28343e,
      roughness: 0.22,
      metalness: 0.22,
      emissive: new THREE.Color(0xeec078),
      emissiveIntensity: 0.24,
      envMapIntensity: 1.35,
    });
    attachInteriorParallax(barredGlassMat, { litBias: 0.56, coolTint: 0.2, grime: 0.42 });

    windowMaterials.push(litWarmGlassMat, litCoolGlassMat, storefrontGlassMat, barredGlassMat);

    const plasterTrimMat = makeTexturedStd('plaster', 0xf6f1e8, 0.74, 0.03, 0.42, true, false);
    const concreteBaseMat = makeTexturedStd('concrete', 0xd4d0c8, 0.84, 0.04, 0.48, true, false);
    const marbleTrimMat = makeTexturedStd('marble', 0xf7f4ed, 0.38, 0.05, 0.45);
    const cedarWoodMat = makeTexturedStd('wood_panel', 0xbf824f, 0.72, 0.04, 0.68);
    const corrugatedMetalMat = makeTexturedStd('concrete', 0x9aa2aa, 0.48, 0.58, 0.78, true, false);
    const rustMetalMat = makeTexturedStd('brick', 0x7a4a35, 0.78, 0.42, 0.82);
    const shingleRoofMat = makeTexturedStd('concrete', 0x5c5b59, 0.88, 0.04, 0.82, true, false);
    const kitDarkMetalMat = sharedBuildingMats.darkMetalMat.clone();
    kitDarkMetalMat.vertexColors = true;
    const kitHvacMat = hvacMat.clone();
    kitHvacMat.vertexColors = true;
    const kitTerracottaMat = sharedBuildingMats.terracottaTileMat.clone();
    kitTerracottaMat.vertexColors = true;
    const kitRoofMembraneMat = sharedBuildingMats.roofMembraneMat.clone();
    kitRoofMembraneMat.vertexColors = true;

    // Shared base PBR materials for InstancedMesh building kit batching:
    // Tintable semantic materials use a white (0xffffff) base and per-building `instanceColor`,
    // collapsing ~231 cloned buildings (~2,800 meshes / ~650-1,200 draws) into ~65-130 instanced draws!
    const instPlasterWallMat = makeTexturedStd('plaster', 0xffffff, 0.82, 0.02, 0.42, true, false);
    const instWeatheredStuccoMat = makeTexturedStd('concrete', 0xffffff, 0.88, 0.02, 0.52, true, false);
    const instAccentTrimMat = makeTexturedStd('plaster', 0xffffff, 0.72, 0.04, 0.4, true, false);
    const instAwningFabricMat = makeTexturedStd('plaster', 0xffffff, 0.84, 0.02, 0.45, true, false);
    const instConcreteDarkMat = makeTexturedStd('concrete', 0xffffff, 0.44, 0.16, 0.42, false, false);
    const instBrickWallMat = makeTexturedStd('brick', 0xffffff, 0.88, 0.03, 0.75);
    // Weathering on the main wall surfaces (slum stucco and bare concrete get it heavier)
    applyFacadeWeathering(instPlasterWallMat, 1.0);
    applyFacadeWeathering(instWeatheredStuccoMat, 1.4);
    applyFacadeWeathering(instBrickWallMat, 0.8);
    applyFacadeWeathering(instConcreteDarkMat, 1.0);
    applyFacadeWeathering(plasterTrimMat, 0.7);
    applyFacadeWeathering(concreteBaseMat, 1.2);

    const resolveInstancedSemantic = (
      semName: string,
      spec: BuildingSpec,
      tier: 'luxury' | 'urban' | 'suburb' | 'slum',
      seed: number,
    ): { mat: THREE.Material; matKey: string; color?: THREE.Color } => {
      const effectiveWallColor =
        tier === 'slum'
          ? SLUM_WALLS[seed % SLUM_WALLS.length]
          : tier === 'suburb'
            ? SUBURB_WALLS[seed % SUBURB_WALLS.length]
            : spec.wallColor;
      const effectiveAccent =
        tier === 'slum' ? SLUM_ACCENTS[seed % SLUM_ACCENTS.length] : spec.accentColor;

      switch (semName) {
        case 'PBR_Plaster_Wall': {
          // Light bleach only: the old 24-34% lerp toward off-white erased every building's hue.
          const sunLift = tier === 'luxury' ? 0.12 : tier === 'slum' ? 0.0 : 0.06;
          return {
            mat: instPlasterWallMat,
            matKey: 'PBR_Plaster_Wall',
            color: jitterWallTone(new THREE.Color(effectiveWallColor).lerp(new THREE.Color(0xfcf7ee), sunLift), seed),
          };
        }
        case 'PBR_Weathered_Stucco':
          return {
            mat: instWeatheredStuccoMat,
            matKey: 'PBR_Weathered_Stucco',
            color: jitterWallTone(new THREE.Color(effectiveWallColor).lerp(new THREE.Color(0xf0e7d8), 0.08), seed),
          };
        case 'PBR_Plaster_Trim':
          return { mat: plasterTrimMat, matKey: 'PBR_Plaster_Trim' };
        case 'PBR_Accent_Trim':
          return {
            mat: instAccentTrimMat,
            matKey: 'PBR_Accent_Trim',
            color: new THREE.Color(effectiveAccent).lerp(new THREE.Color(0xf6efe4), 0.15),
          };
        case 'PBR_Awning_Fabric':
          return {
            mat: instAwningFabricMat,
            matKey: 'PBR_Awning_Fabric',
            color: new THREE.Color(AWNING_PALETTE[seed % AWNING_PALETTE.length]),
          };
        case 'PBR_Concrete_Base':
          return { mat: concreteBaseMat, matKey: 'PBR_Concrete_Base' };
        case 'PBR_Concrete_Dark':
          return {
            mat: instConcreteDarkMat,
            matKey: 'PBR_Concrete_Dark',
            color: new THREE.Color(effectiveWallColor).lerp(new THREE.Color(0x8fa1b5), 0.56),
          };
        case 'PBR_Brick_Wall':
          return {
            mat: instBrickWallMat,
            matKey: 'PBR_Brick_Wall',
            color: new THREE.Color(spec.wallColor).lerp(new THREE.Color(0xfaf0ea), 0.68),
          };
        case 'PBR_Terracotta_Roof':
          return { mat: kitTerracottaMat, matKey: 'PBR_Terracotta_Roof' };
        case 'PBR_Shingle_Roof':
          return { mat: shingleRoofMat, matKey: 'PBR_Shingle_Roof' };
        case 'PBR_Corrugated_Metal':
          return { mat: corrugatedMetalMat, matKey: 'PBR_Corrugated_Metal' };
        case 'PBR_Rust_Metal':
          return { mat: rustMetalMat, matKey: 'PBR_Rust_Metal' };
        case 'PBR_Marble_Trim':
          return { mat: marbleTrimMat, matKey: 'PBR_Marble_Trim' };
        case 'PBR_Wood_Cedar':
          return { mat: cedarWoodMat, matKey: 'PBR_Wood_Cedar' };
        case 'Roof_Membrane':
          return { mat: kitRoofMembraneMat, matKey: 'Roof_Membrane' };
        case 'Metal_Dark':
          return { mat: kitDarkMetalMat, matKey: 'Metal_Dark' };
        case 'Metal_Hvac':
          return { mat: kitHvacMat, matKey: 'Metal_Hvac' };
        case 'Glass_Window_Dark':
          return { mat: darkGlassMat, matKey: 'Glass_Window_Dark' };
        case 'Glass_Window_Lit':
          return { mat: litWarmGlassMat, matKey: 'Glass_Window_Lit' };
        case 'Glass_Window_CoolLit':
          return { mat: litCoolGlassMat, matKey: 'Glass_Window_CoolLit' };
        case 'Glass_Storefront':
          return { mat: storefrontGlassMat, matKey: 'Glass_Storefront' };
        case 'Glass_Window_Barred':
          return { mat: barredGlassMat, matKey: 'Glass_Window_Barred' };
        case 'Glass_Balcony':
          return { mat: sharedBuildingMats.balconyGlassMat, matKey: 'Glass_Balcony' };
        case 'Pool_Water':
          return { mat: sharedBuildingMats.villaPoolMat, matKey: 'Pool_Water' };
        case 'Neon_Accent': {
          if (spec.neonColor === undefined || tier === 'slum' || tier === 'suburb') {
            return { mat: kitDarkMetalMat, matKey: 'Metal_Dark' };
          }
          let nm = sharedBuildingMats.neonCache.get(spec.neonColor);
          if (!nm) {
            nm = new THREE.MeshStandardMaterial({
              color: spec.neonColor,
              emissive: spec.neonColor,
              emissiveIntensity: 1.25,
              roughness: 0.2,
            });
            sharedBuildingMats.neonCache.set(spec.neonColor, nm);
            neonMaterials.push(nm);
          }
          return { mat: nm, matKey: `Neon_${spec.neonColor}` };
        }
        default:
          return { mat: plasterTrimMat, matKey: 'PBR_Plaster_Trim' };
      }
    };

    const buildingKitRoot = new THREE.Group();
    root.add(buildingKitRoot);

    // Pre-extract baked segment geometries & semantic tags once per loaded building kit GLB.
    // Each kit holds several footprint variants, each split into ground / floor0 / floor1 / crown
    // (and optionally cap) segments that are stacked per building instead of stretching one shell.
    interface ExtractedKitPart {
      geo: THREE.BufferGeometry;
      semName: string;
      isPrimaryShell: boolean;
      isCloseDetail: boolean;
    }
    type KitSegmentName = 'ground' | 'floor0' | 'floor1' | 'crown' | 'cap';
    interface ExtractedKitVariant {
      w: number;
      d: number;
      segments: Partial<Record<KitSegmentName, ExtractedKitPart[]>>;
    }
    interface ExtractedKit {
      groundH: number;
      storyH: number;
      crownH: number;
      capH: number;
      maxFloors: number;
      variants: ExtractedKitVariant[];
    }
    const PRIMARY_SHELL_SEMS = new Set([
      'PBR_Plaster_Wall',
      'PBR_Weathered_Stucco',
      'PBR_Concrete_Dark',
      'PBR_Concrete_Base',
      'PBR_Brick_Wall',
      'PBR_Plaster_Trim',
      'PBR_Terracotta_Roof',
      'PBR_Shingle_Roof',
    ]);
    const CLOSE_DETAIL_SEMS = new Set([
      'Metal_Dark',
      'Metal_Hvac',
      'PBR_Rust_Metal',
      'PBR_Awning_Fabric',
      'PBR_Wood_Cedar',
      'Glass_Balcony',
      'Pool_Water',
      'Neon_Accent',
    ]);
    // Meshopt-quantized kits store int16/int8 normalized attributes that are dequantized by the node
    // transform; expand them to plain float32 so the baked transform can be applied in place.
    const toFloatGeometry = (src: THREE.BufferGeometry): THREE.BufferGeometry => {
      const geo = new THREE.BufferGeometry();
      for (const name of Object.keys(src.attributes)) {
        const a = src.getAttribute(name) as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
        const out = new Float32Array(a.count * a.itemSize);
        for (let i = 0; i < a.count; i++) {
          for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
        }
        geo.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
      }
      if (src.index) geo.setIndex(src.index.clone());
      return geo;
    };
    const extractedKits = new Map<BuildingKitKind, ExtractedKit>();
    const tmpSegY0 = new THREE.Matrix4();
    for (const [kind, src] of kitMap) {
      src.updateMatrixWorld(true);
      const metaNode = src.children[0];
      const ud = metaNode?.userData ?? {};
      const kit: ExtractedKit = {
        groundH: Number(ud.groundHeight) || 4,
        storyH: Number(ud.storyHeight) || 3.6,
        crownH: Number(ud.crownHeight) || 1,
        capH: Number(ud.capHeight) || Number(ud.crownHeight) || 1,
        maxFloors: Number(ud.maxFloors) || 0,
        variants: [],
      };
      for (const vNode of metaNode?.children ?? []) {
        if (vNode.userData.variantWidth === undefined) continue;
        const variant: ExtractedKitVariant = {
          w: Number(vNode.userData.variantWidth),
          d: Number(vNode.userData.variantDepth),
          segments: {},
        };
        for (const sNode of vNode.children) {
          const seg = String(sNode.userData.kitSegment) as KitSegmentName;
          const y0 = Number(sNode.userData.segmentY0) || 0;
          tmpSegY0.makeTranslation(0, -y0, 0);
          const parts: ExtractedKitPart[] = [];
          sNode.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return;
            const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
            const semName = (rawMat && 'name' in rawMat ? rawMat.name : '') || obj.name;
            const geo = toFloatGeometry(obj.geometry);
            geo.applyMatrix4(obj.matrixWorld);
            geo.applyMatrix4(tmpSegY0); // every segment starts at local y = 0
            geo.computeBoundingSphere();
            parts.push({
              geo,
              semName,
              isPrimaryShell: PRIMARY_SHELL_SEMS.has(semName),
              isCloseDetail: CLOSE_DETAIL_SEMS.has(semName),
            });
          });
          variant.segments[seg] = parts;
        }
        if (variant.segments.ground && variant.segments.floor0 && variant.segments.crown) {
          kit.variants.push(variant);
        }
      }
      if (kit.variants.length > 0) extractedKits.set(kind, kit);
    }

    // Group building segment instances into InstancedMesh buckets keyed by (kind, variant, segment, part, matKey)
    const batchBuckets = new Map<
      string,
      {
        geo: THREE.BufferGeometry;
        mat: THREE.Material;
        isPrimaryShell: boolean;
        isCloseDetail: boolean;
        hasColors: boolean;
        entries: BuildingInstEntry[];
      }
    >();
    const kitDummy = new THREE.Object3D();
    const useBatchedKits = supportsMultiDraw();
    // InstancedMesh fallback needs coarse spatial cells to frustum-cull; BatchedMesh culls per instance.
    const KIT_CELL_SIZE = useBatchedKits ? Infinity : 600;
    const segOffset = new THREE.Matrix4();
    const segScale = new THREE.Matrix4();

    for (let i = 0; i < buildingLods.length; i++) {
      const bl = buildingLods[i];
      const b = bl.spec;
      if (bl.isShowcase || b.id === 'south-pier-lighthouse') continue;

      let seed = 0;
      for (let c = 0; c < b.id.length; c++) seed = (seed * 31 + b.id.charCodeAt(c)) >>> 0;

      // Coherent Miami socioeconomic neighborhood routing:
      // - Everglade Edge & Port Sol / Airfield: gritty tenements, bodegas, concrete projects
      // - Coconut Grove & residential Coral Heights / North Highlands: middle-class CBS suburbs & ranch homes
      // - Sunset Hills / Key Sol / Starlight Key / Emerald Cay / North Beach: ultra-wealthy villas & wave resorts
      // - Ocean Drive / Downtown / Wynwood / Neon Strip: iconic Art Deco, glass financial skyline, industrial arts lofts
      const district = getDistrictAt(b.x, b.z).id;
      let tier: 'luxury' | 'urban' | 'suburb' | 'slum' = 'urban';
      let variants: BuildingKitKind[] | undefined = STYLE_KIT_MAP[b.style];

      if (district === 'everglade-edge' || district === 'port-sol' || district === 'sol-airfield') {
        tier = 'slum';
        variants = b.style === 'warehouse-mural' ? ['kit_slum_bodega', 'kit_wynwood_gallery'] : SLUM_KITS;
      } else if (district === 'coconut-grove' || (district === 'coral-heights' && b.x < -305 && (seed % 3 !== 0))) {
        tier = 'suburb';
        variants = SUBURB_KITS;
      } else if (district === 'north-highlands' && b.style !== 'resort-tower') {
        tier = 'suburb';
        variants = SUBURB_KITS;
      } else if (
        district === 'sunset-hills' ||
        district === 'key-sol' ||
        district === 'starlight-key' ||
        district === 'emerald-cay' ||
        district === 'bayview-heights' ||
        district === 'north-beach'
      ) {
        tier = 'luxury';
      }

      if (!variants || variants.length === 0) continue;
      const kind = variants[seed % variants.length];
      const kit = extractedKits.get(kind);
      if (!kit) continue;

      const targetH =
        tier === 'suburb'
          ? Math.min(b.height, 10.2 + (seed % 3) * 0.6)
          : tier === 'slum'
            ? Math.min(b.height, 11.8 + (seed % 3) * 0.8)
            : b.height;
      let rotY = 0;
      if (Math.abs(b.width - b.depth) < 1.2) {
        rotY = ((seed >> 2) % 4) * (Math.PI * 0.5);
      } else if ((seed & 4) !== 0) {
        rotY = Math.PI;
      }

      // Pick the footprint variant (and 90° orientation) with the least log-scale stretch, so window
      // bays and storeys keep their authored proportions instead of the old 0.5x–3x distortion.
      let bestVi = 0;
      let bestSwap = false;
      let bestCost = Infinity;
      for (let vi = 0; vi < kit.variants.length; vi++) {
        const v = kit.variants[vi];
        for (const swap of [false, true]) {
          const fw = swap ? b.depth : b.width;
          const fd = swap ? b.width : b.depth;
          const cost = Math.abs(Math.log(fw / v.w)) + Math.abs(Math.log(fd / v.d)) + (swap ? 0.02 : 0);
          if (cost < bestCost) {
            bestCost = cost;
            bestVi = vi;
            bestSwap = swap;
          }
        }
      }
      const variant = kit.variants[bestVi];
      const sx = (bestSwap ? b.depth : b.width) / variant.w;
      const sz = (bestSwap ? b.width : b.depth) / variant.d;
      if (bestSwap) rotY += Math.PI * 0.5;

      // Stack: ground + n repeated storeys + crown. Storeys absorb the height difference with a
      // gentle vertical scale; the crown keeps its authored height. Tall crowns (setback tiers,
      // stepped terraces) fall back to the low cap when the building is too short to hold them.
      const { groundH: G, storyH: S } = kit;
      let topSeg: KitSegmentName = 'crown';
      let topH = kit.crownH;
      if (variant.segments.cap && targetH - G - kit.crownH < S) {
        topSeg = 'cap';
        topH = kit.capH;
      }
      let n = Math.max(0, Math.round((targetH - G - topH) / S));
      if (kit.maxFloors > 0) n = Math.min(n, kit.maxFloors);
      const sy = THREE.MathUtils.clamp((targetH - topH) / (G + n * S), 0.7, 1.4);

      // Coarse spatial cells let whole batches be frustum-culled (instanced batches spanning the
      // entire city could never be culled and always drew).
      const cellKey = `${Math.floor(b.x / KIT_CELL_SIZE)},${Math.floor(b.z / KIT_CELL_SIZE)}`;
      kitDummy.position.set(b.x, b.baseY, b.z);
      kitDummy.rotation.set(0, rotY, 0);
      kitDummy.scale.set(1, 1, 1);
      kitDummy.updateMatrix();
      const baseMat = kitDummy.matrix;

      const placeSegment = (seg: KitSegmentName, y: number, ysc: number) => {
        const parts = variant.segments[seg];
        if (!parts) return;
        segOffset.makeTranslation(0, y, 0);
        segScale.makeScale(sx, ysc, sz);
        const m = baseMat.clone().multiply(segOffset).multiply(segScale);
        for (let pi = 0; pi < parts.length; pi++) {
          const part = parts[pi];
          const resolved = resolveInstancedSemantic(part.semName, b, tier, seed);
          const bucketKey = `${cellKey}|${kind}|v${bestVi}|${seg}|${pi}|${resolved.matKey}`;
          let bucket = batchBuckets.get(bucketKey);
          if (!bucket) {
            bucket = {
              geo: part.geo,
              mat: resolved.mat,
              isPrimaryShell: part.isPrimaryShell,
              isCloseDetail: part.isCloseDetail,
              hasColors: Boolean(resolved.color),
              entries: [],
            };
            batchBuckets.set(bucketKey, bucket);
          }
          bucket.entries.push({ lodIdx: i, matrix: m, color: resolved.color, segBase: y });
        }
      };

      placeSegment('ground', 0, sy);
      const floorPhase = (seed >> 5) & 1;
      for (let k = 0; k < n; k++) {
        const seg: KitSegmentName = variant.segments.floor1 && (k + floorPhase) % 2 === 1 ? 'floor1' : 'floor0';
        placeSegment(seg, (G + k * S) * sy, sy);
      }
      placeSegment(topSeg, (G + n * S) * sy, 1);

      // Dispose procedural fallback geometry & mark this building as driven by instanced kit batches!
      disposeSubtree(bl.group);
      bl.isInstancedKit = true;
      bl.visible = undefined;
      bl.detailGroup = new THREE.Group();
      bl.detailMeshes = undefined;
      bl.detailVisible = false;
      bl.shadowMeshes = [];
      bl.shadowVisible = false;
    }

    if (useBatchedKits) {
      // One BatchedMesh per material (split by shadow casting and vertex layout): every kit, variant
      // and segment using that material is a single multi-draw call, culled per instance on the CPU.
      // ~400 InstancedMesh draws in a typical street view collapse to ~20.
      type Bucket = typeof batchBuckets extends Map<string, infer B> ? B : never;
      const groups = new Map<string, { mat: THREE.Material; isPrimaryShell: boolean; buckets: Bucket[] }>();
      for (const bucket of batchBuckets.values()) {
        if (bucket.entries.length === 0) continue;
        const g = bucket.geo;
        const sig =
          Object.keys(g.attributes)
            .sort()
            .map((n) => n + g.getAttribute(n).itemSize)
            .join(',') + (g.index ? '|i' : '');
        const key = `${bucket.mat.uuid}|${bucket.isPrimaryShell ? 1 : 0}|${sig}`;
        let grp = groups.get(key);
        if (!grp) {
          grp = { mat: bucket.mat, isPrimaryShell: bucket.isPrimaryShell, buckets: [] };
          groups.set(key, grp);
        }
        grp.buckets.push(bucket);
      }
      const refs: KitBatchedRef[][] = [];
      const white = new THREE.Color(1, 1, 1);
      for (const grp of groups.values()) {
        const geoIds = new Map<THREE.BufferGeometry, number>();
        let vCount = 0;
        let iCount = 0;
        let instCount = 0;
        for (const b of grp.buckets) {
          instCount += b.entries.length;
          if (geoIds.has(b.geo)) continue;
          geoIds.set(b.geo, -1);
          vCount += b.geo.getAttribute('position').count;
          iCount += b.geo.index ? b.geo.index.count : 0;
        }
        const mesh = new THREE.BatchedMesh(instCount, vCount, iCount, grp.mat);
        for (const geo of geoIds.keys()) geoIds.set(geo, mesh.addGeometry(geo));
        mesh.perObjectFrustumCulled = true;
        mesh.sortObjects = grp.mat.transparent;
        mesh.frustumCulled = false; // spans the whole city; per-instance culling does the work
        mesh.receiveShadow = true;
        mesh.castShadow = grp.isPrimaryShell && gfxShadowsEnabled;
        let colorData: Float32Array | null = null;
        for (const b of grp.buckets) {
          const geoId = geoIds.get(b.geo)!;
          for (const e of b.entries) {
            const id = mesh.addInstance(geoId);
            mesh.setMatrixAt(id, e.matrix);
            mesh.setColorAt(id, b.hasColors && e.color ? e.color : white);
            colorData ??= (mesh as unknown as { _colorsTexture: THREE.DataTexture })._colorsTexture.image
              .data as Float32Array;
            colorData[id * 4 + 3] = e.segBase ?? 0;
            mesh.setVisibleAt(id, false);
            (refs[e.lodIdx] ??= []).push({ mesh, id, detail: b.isCloseDetail });
          }
        }
        buildingKitRoot.add(mesh);
        kitBatchedMeshes.push({ mesh, isPrimaryShell: grp.isPrimaryShell });
      }
      buildingBatchedRefs = refs;
      batchBuckets.clear();
    }

    // Materialize one InstancedMesh per (cell, kit, variant, segment, part, semanticMat) bucket
    const lodBatches: number[][] = [];
    for (const bucket of batchBuckets.values()) {
      const count = bucket.entries.length;
      if (count === 0) continue;
      // Per-bucket geometry view sharing the part's vertex buffers, so it can carry its own
      // per-instance segment-base attribute for the facade weathering shader.
      const geo = new THREE.BufferGeometry();
      for (const name of Object.keys(bucket.geo.attributes)) geo.setAttribute(name, bucket.geo.getAttribute(name));
      geo.setIndex(bucket.geo.index);
      geo.boundingSphere = bucket.geo.boundingSphere;
      const weatherBase = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
      geo.setAttribute('aWeatherBase', weatherBase);
      const inst = new THREE.InstancedMesh(geo, bucket.mat, count);
      inst.receiveShadow = true;
      inst.castShadow = bucket.isPrimaryShell && gfxShadowsEnabled;
      for (let idx = 0; idx < count; idx++) {
        const e = bucket.entries[idx];
        inst.setMatrixAt(idx, e.matrix);
        weatherBase.setX(idx, e.segBase ?? 0);
        if (bucket.hasColors && e.color) {
          inst.setColorAt(idx, e.color);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      // Bounds over every instance in this cell stay conservative when repacking shrinks count.
      inst.computeBoundingSphere();
      inst.frustumCulled = true;
      const batchIdx = buildingInstBatches.length;
      for (const e of bucket.entries) {
        const owned = (lodBatches[e.lodIdx] ??= []);
        if (owned[owned.length - 1] !== batchIdx) owned.push(batchIdx);
      }
      buildingKitRoot.add(inst);
      buildingInstBatches.push({
        inst,
        weatherBase,
        entries: bucket.entries,
        isCloseDetail: bucket.isCloseDetail,
        isPrimaryShell: bucket.isPrimaryShell,
        hasColors: bucket.hasColors,
      });
    }
    buildingLodBatches = lodBatches;
    buildingInstDirty = true;
    // Dispose any procedural fallback wall materials & canvas textures now superseded by GLB kits!
    for (const [k, mat] of facadeCache.entries()) {
      if (k.startsWith('pavilion-')) continue;
      mat.map?.dispose();
      mat.normalMap?.dispose();
      mat.roughnessMap?.dispose();
      mat.emissiveMap?.dispose();
      mat.dispose();
    }
  };

  const attachGltfFountains = (propsMap: Map<InteriorPropKind, THREE.Group>) => {
    let attachedGrand = false;
    for (const spec of outdoorFountainSpecs) {
      const src = propsMap.get(spec.kind);
      if (!src) continue;
      const inst = src.clone(true);
      inst.position.set(spec.x, spec.y, spec.z);
      if (spec.rotY) inst.rotation.y = spec.rotY;
      inst.scale.setScalar(spec.scale ?? 1.0);
      outdoorFountainsRoot.add(inst);
      if (spec.kind === 'fountain_plaza_grand') attachedGrand = true;
    }
    if (attachedGrand) {
      disposeSubtree(fallbackFountainGroup);
    }
  };

  const attachShowcaseBuildings = (_propsMap: Map<InteriorPropKind, THREE.Group>) => {
    // Enterable landmark buildings (Hotel Solaire, Club Neon, Café Habana, Wynwood Art Gallery) are permanently
    // rendered in world space by interiorSystem with unified 1-to-1 physical inside/outside walls and windows!
    showcaseBuildingsRoot.visible = false;
  };

  const applyShowcaseTextures = (_texMap: InteriorTextureMap) => {
    // Showcase exterior PBR textures are now bound directly via interiorSystem.applyPbrTextures on the unified venues
  };

  const attachWorldProps = (propsMap: Map<InteriorPropKind, THREE.Group>) => {
    airportHandles.attachProps(propsMap);
    const lifeguardSrc = propsMap.get('prop_lifeguard_tower');
    const umbrellaSrc = propsMap.get('prop_beach_umbrella');
    let attachedBeach = false;
    const tintCache = new Map<string, THREE.MeshStandardMaterial>();

    if (lifeguardSrc || umbrellaSrc) {
      for (const prop of blueprint.beachProps) {
        const src = prop.kind === 'lifeguard' ? lifeguardSrc : umbrellaSrc;
        if (!src) continue;
        const inst = src.clone(true);
        inst.position.set(prop.x, prop.y, prop.z);
        inst.rotation.y = prop.yaw;
        const tintName = prop.kind === 'lifeguard' ? 'TintBody' : 'TintCanopy';
        inst.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.castShadow = prop.kind === 'lifeguard';
          obj.receiveShadow = true;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          const cloned = mats.map((m) => {
            if (m instanceof THREE.MeshStandardMaterial && m.name === tintName) {
              const ck = `${m.uuid}:${prop.color}`;
              let cached = tintCache.get(ck);
              if (!cached) {
                cached = m.clone();
                cached.color.setHex(prop.color);
                tintCache.set(ck, cached);
              }
              return cached;
            }
            return m;
          });
          obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
        });
        worldPropsGltfRoot.add(inst);
        culledWorldProps.push({
          obj: inst,
          x: prop.x,
          z: prop.z,
          maxDistSq: prop.kind === 'lifeguard' ? 280 * 280 : 155 * 155,
        });
        attachedBeach = true;
      }
      if (attachedBeach && lifeguardSrc && umbrellaSrc) {
        disposeSubtree(fallbackBeachPropsRoot);
      }
    }

    const hoopSrc = propsMap.get('prop_basketball_hoop');
    if (hoopSrc) {
      for (const side of [-1, 1]) {
        const inst = hoopSrc.clone(true);
        inst.position.set(-335, parkY, 25 + side * 14.4);
        inst.rotation.y = side === -1 ? 0 : Math.PI;
        inst.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        worldPropsGltfRoot.add(inst);
        culledWorldProps.push({ obj: inst, x: -335, z: 25 + side * 14.4, maxDistSq: 185 * 185 });
      }
      disposeSubtree(fallbackHoopsGroup);
    }

    const lhSrc = propsMap.get('prop_lighthouse_pavilion');
    if (lhSrc && fallbackLighthouseSpec) {
      const inst = lhSrc.clone(true);
      inst.position.set(fallbackLighthouseSpec.x, fallbackLighthouseSpec.baseY, fallbackLighthouseSpec.z);
      inst.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial && m.name === 'LHBeaconGlow') {
            neonMaterials.push(m);
          }
        }
      });
      worldPropsGltfRoot.add(inst);
      hasGltfLighthouse = true;
      if (fallbackLighthouseMesh) disposeSubtree(fallbackLighthouseMesh);
      lighthouseBeacon.position.set(
        fallbackLighthouseSpec.x,
        fallbackLighthouseSpec.baseY + 13.25,
        fallbackLighthouseSpec.z,
      );
      lighthouseBeacon.scale.setScalar(0.55);
    }

    const lampSrc = propsMap.get('prop_street_lamp');
    if (lampSrc && slCount > 0) {
      lampSrc.updateMatrixWorld(true);
      let attachedLampMeshes = 0;
      const lampMeshes: THREE.InstancedMesh[] = [];
      const lampColored = new Set<THREE.InstancedMesh>();
      const lampMatrices = blueprint.streetLights.map((sl) => {
        tmpObj.position.set(sl.x, sl.y, sl.z);
        tmpObj.rotation.set(0, sl.yaw, 0);
        tmpObj.scale.set(1, 1, 1);
        tmpObj.updateMatrix();
        return tmpObj.matrix.clone();
      });
      const lampColors = blueprint.streetLights.map((sl) => new THREE.Color(sl.color));
      lampSrc.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        const mat = rawMat instanceof THREE.MeshStandardMaterial ? rawMat.clone() : rawMat;
        const isGlow = mat instanceof THREE.MeshStandardMaterial && /LampGlow/i.test(mat.name);
        if (isGlow && mat instanceof THREE.MeshStandardMaterial) {
          streetLampMaterials.push(mat);
        }
        const geo = obj.geometry.clone();
        geo.applyMatrix4(obj.matrixWorld);
        const inst = new THREE.InstancedMesh(geo, mat, slCount);
        inst.castShadow = false; // Skinny 10cm lamp poles waste massive instanced shadow-map vertices across 9x9 grid
        inst.receiveShadow = true;
        if (isGlow) {
          inst.setColorAt(0, lampColors[0] ?? tmpColor.setHex(0xffffff)); // allocate instanceColor
          lampColored.add(inst);
        }
        worldPropsGltfRoot.add(inst);
        lampMeshes.push(inst);
        attachedLampMeshes++;
      });
      if (attachedLampMeshes > 0) {
        // Only lamps near the player are drawn as meshes; far ones still read via the additive
        // halo points, and instancing all ~700 GLB lamps city-wide cost ~0.5M triangles a frame.
        streetLampRangeSet = new RangeInstancedSet(lampMeshes, lampMatrices, 260, lampColors, lampColored);
        disposeSubtree(poleInst);
        disposeSubtree(armInst);
        disposeSubtree(bulbInst);
      }
    }
  };

  // 13b. Club Neon Rear VIP Parking Lot & North Valet Courtyard (drivable tarmac, 20 painted stalls,
  //      concrete wheel stops, floodlight poles, glowing VIP Parking entrance gantry & parked 3D club cars!)
  const lotGroup = new THREE.Group();
  const lotY = SIDEWALK_HEIGHT + 0.018;
  const lotAsphaltMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e28,
    roughness: 0.88,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const lotStripeMat = new THREE.MeshBasicMaterial({
    color: 0xdce6f5,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const lotVipStripeMat = new THREE.MeshBasicMaterial({
    color: 0x2cf3ff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const lotStopMat = new THREE.MeshStandardMaterial({ color: 0xbec6d4, roughness: 0.72 });
  const lotPoleMat = new THREE.MeshStandardMaterial({ color: 0x181c28, roughness: 0.35, metalness: 0.78 });
  const lotFloodMat = new THREE.MeshStandardMaterial({
    color: 0xfff2dc,
    emissive: 0xffe4b8,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  streetLampMaterials.push(lotFloodMat);
  const lotNeonPinkMat = new THREE.MeshStandardMaterial({
    color: 0xff2e93,
    emissive: 0xff2e93,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const lotNeonCyanMat = new THREE.MeshStandardMaterial({
    color: 0x2cf3ff,
    emissive: 0x2cf3ff,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  neonMaterials.push(lotNeonPinkMat, lotNeonCyanMat);

  // Paved L-shaped VIP lot tarmac + parking stripes + wheel stops + floodlights + arch merged by material (~104 draws -> 9 draws!)
  const lotAsphaltGeos: THREE.BufferGeometry[] = [];
  const lotWhiteStripeGeos: THREE.BufferGeometry[] = [];
  const lotVipStripeGeos: THREE.BufferGeometry[] = [];
  const lotStopGeos: THREE.BufferGeometry[] = [];
  const lotPoleGeos: THREE.BufferGeometry[] = [];
  const lotFloodGeos: THREE.BufferGeometry[] = [];
  const lotPinkGeos: THREE.BufferGeometry[] = [];
  const lotCyanGeos: THREE.BufferGeometry[] = [];

  for (const [w, d, cx, cz] of [
    [22.0, 65.4, 50.0, -65.0], // Main East VIP Lot (X: 39..61, Z: -97.7..-32.3)
    [10.2, 27.6, 34.4, -46.1], // Rear Main-Hall Valet Bay (X: 29.3..39.5, Z: -59.9..-32.3)
    [37.4, 23.2, 20.6, -86.1], // North Valet Lot (X: 1.9..39.3, Z: -97.7..-74.5)
    [3.0, 12.0, 61.5, -50.0], // East Avenue Driveway Apron (connects to X = 62 road curb!)
    [12.0, 4.6, 22.0, -99.8], // North Street Driveway Apron (connects to Z = -102 road curb!)
  ] as const) {
    const padGeo = new THREE.PlaneGeometry(w, d);
    padGeo.rotateX(-Math.PI * 0.5);
    padGeo.translate(cx, lotY, cz);
    lotAsphaltGeos.push(padGeo);
  }

  const addParkingStall = (cx: number, cz: number, horizontal: boolean, vip = false, stopSign: 1 | -1 = 1) => {
    const sList = vip ? lotVipStripeGeos : lotWhiteStripeGeos;
    if (horizontal) {
      for (const dz of [-1.7, 1.7]) {
        const g = new THREE.PlaneGeometry(5.4, 0.12);
        g.rotateX(-Math.PI * 0.5);
        g.translate(cx, lotY + 0.012, cz + dz);
        sList.push(g);
      }
      pushMergedBox(lotStopGeos, 0.24, 0.14, 2.2, cx + stopSign * 2.15, SIDEWALK_HEIGHT + 0.08, cz);
    } else {
      for (const dx of [-1.7, 1.7]) {
        const g = new THREE.PlaneGeometry(0.12, 5.4);
        g.rotateX(-Math.PI * 0.5);
        g.translate(cx + dx, lotY + 0.012, cz);
        sList.push(g);
      }
      pushMergedBox(lotStopGeos, 2.2, 0.14, 0.24, cx, SIDEWALK_HEIGHT + 0.08, cz + stopSign * 2.15);
    }
  };

  // East perimeter row (facing West into drive aisle; stops on East side +1)
  for (const sz of [-93.0, -87.0, -81.0, -75.0, -69.0, -63.0, -40.5, -36.5]) {
    addParkingStall(56.6, sz, true, sz >= -75.0 && sz <= -63.0, 1);
  }
  // Building-side VIP row right behind Main Dance Hall's smoked windows (facing East; stops on West side -1)
  for (const sz of [-57.0, -53.0, -49.0, -45.0, -41.0]) {
    addParkingStall(33.4, sz, true, true, -1);
  }
  // North perimeter row (straddling North driveway at X: 16..28; stops on North side -1)
  for (const sx of [6.0, 10.0, 32.0, 36.0, 40.0, 44.0]) {
    addParkingStall(sx, -93.6, false, sx <= 10.0, -1);
  }

  // Painted "VIP PARKING" asphalt stencil in the main drive aisle
  const vipCanvas = document.createElement('canvas');
  vipCanvas.width = 512;
  vipCanvas.height = 128;
  const vCtx = vipCanvas.getContext('2d')!;
  vCtx.clearRect(0, 0, 512, 128);
  vCtx.fillStyle = 'rgba(44, 243, 255, 0.85)';
  vCtx.font = 'bold 54px system-ui, sans-serif';
  vCtx.textAlign = 'center';
  vCtx.textBaseline = 'middle';
  vCtx.fillText('VIP PARKING', 256, 64);
  const vipTex = new THREE.CanvasTexture(vipCanvas);
  vipTex.colorSpace = THREE.SRGBColorSpace;
  const vipDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(6.8, 1.7),
    new THREE.MeshBasicMaterial({ map: vipTex, transparent: true, depthWrite: false }),
  );
  vipDecal.rotation.x = -Math.PI * 0.5;
  vipDecal.rotation.z = Math.PI * 0.5;
  vipDecal.position.set(46.0, lotY + 0.018, -50.0);
  lotGroup.add(vipDecal);

  // 4 Tall Twin-Head Parking Lot Floodlight Poles with neon collar rings
  for (const [lx, lz] of [
    [47.5, -84.0],
    [47.5, -64.0],
    [47.5, -39.0],
    [22.0, -78.5],
  ] as const) {
    const baseGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.7, 10);
    baseGeo.translate(lx, SIDEWALK_HEIGHT + 0.35, lz);
    lotStopGeos.push(baseGeo);
    const pGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.2, 10);
    pGeo.translate(lx, SIDEWALK_HEIGHT + 3.9, lz);
    lotPoleGeos.push(pGeo);
    pushMergedBox(lotPoleGeos, 2.4, 0.14, 0.16, lx, SIDEWALK_HEIGHT + 7.4, lz);
    const colGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.25, 10);
    colGeo.translate(lx, SIDEWALK_HEIGHT + 6.9, lz);
    lotCyanGeos.push(colGeo);
    for (const dx of [-1.05, 1.05]) {
      pushMergedBox(lotPoleGeos, 0.55, 0.14, 0.34, lx + dx, SIDEWALK_HEIGHT + 7.36, lz);
      pushMergedBox(lotFloodGeos, 0.46, 0.05, 0.26, lx + dx, SIDEWALK_HEIGHT + 7.27, lz);
    }
  }

  // Glowing "CLUB NEON · VIP PARKING" Overhead Driveway Gantry Arch over the East entrance (X = 59.8, Z = -50)
  for (const gz of [-56.4, -43.6]) {
    pushMergedBox(lotPoleGeos, 0.42, 4.8, 0.42, 59.8, SIDEWALK_HEIGHT + 2.4, gz);
    pushMergedBox(lotPinkGeos, 0.46, 4.4, 0.1, 59.8, SIDEWALK_HEIGHT + 2.4, gz);
  }
  pushMergedBox(lotPoleGeos, 0.5, 1.15, 13.4, 59.8, SIDEWALK_HEIGHT + 5.1, -50.0);
  pushMergedBox(lotCyanGeos, 0.56, 0.1, 13.4, 59.8, SIDEWALK_HEIGHT + 4.48, -50.0);

  const archSignCanvas = document.createElement('canvas');
  archSignCanvas.width = 512;
  archSignCanvas.height = 96;
  const aCtx = archSignCanvas.getContext('2d')!;
  aCtx.fillStyle = '#0e0a1c';
  aCtx.fillRect(0, 0, 512, 96);
  aCtx.strokeStyle = '#2cf3ff';
  aCtx.lineWidth = 6;
  aCtx.strokeRect(5, 5, 502, 86);
  aCtx.fillStyle = '#ffffff';
  aCtx.font = 'bold 34px system-ui, sans-serif';
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';
  aCtx.fillText('CLUB NEON · VIP PARKING', 256, 48);
  const archTex = new THREE.CanvasTexture(archSignCanvas);
  archTex.colorSpace = THREE.SRGBColorSpace;
  const archSignMat = new THREE.MeshBasicMaterial({ map: archTex });
  const signFaceGeos: THREE.BufferGeometry[] = [];
  for (const sx of [0.27, -0.27]) {
    const sfGeo = new THREE.PlaneGeometry(11.6, 0.92);
    sfGeo.rotateY(sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    sfGeo.translate(59.8 + sx, SIDEWALK_HEIGHT + 5.1, -50.0);
    signFaceGeos.push(sfGeo);
  }
  addMergedGroup(lotGroup, signFaceGeos, archSignMat);
  addMergedGroup(lotGroup, lotAsphaltGeos, lotAsphaltMat, false, true);
  addMergedGroup(lotGroup, lotWhiteStripeGeos, lotStripeMat);
  addMergedGroup(lotGroup, lotVipStripeGeos, lotVipStripeMat);
  addMergedGroup(lotGroup, lotStopGeos, lotStopMat);
  addMergedGroup(lotGroup, lotPoleGeos, lotPoleMat);
  addMergedGroup(lotGroup, lotFloodGeos, lotFloodMat);
  addMergedGroup(lotGroup, lotPinkGeos, lotNeonPinkMat);
  addMergedGroup(lotGroup, lotCyanGeos, lotNeonCyanMat);

  const parkedLotCarsRoot = new THREE.Group();
  lotGroup.add(parkedLotCarsRoot);
  root.add(lotGroup);

  // 13c. Sol Coast Metro Precinct Secure Yard (rear patrol parking lot: asphalt + painted
  //      bays, chain-link fence, sliding south gate with guard booth & barrier arm, sally-port
  //      roll door on the building's west wall, Air-1 ground helipad with windsock, floodlights,
  //      and the front-plaza flagpole). Pursuit slots 0-1 dispatch out of the sally-port bays.
  const precinctGroup = new THREE.Group();
  const precinctParkedRoot = new THREE.Group();
  precinctGroup.add(precinctParkedRoot);
  root.add(precinctGroup);
  const pYard = PRECINCT_YARD;
  const pGroundY = SIDEWALK_HEIGHT;
  const pLotY = SIDEWALK_HEIGHT + 0.02;
  const pAsphaltMat = new THREE.MeshStandardMaterial({
    color: 0x252a31,
    roughness: 0.9,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const pConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x9aa0a6,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const pStripeMat = new THREE.MeshBasicMaterial({
    color: 0xd8dee6,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const pSteelMat = new THREE.MeshStandardMaterial({ color: 0x6b7278, roughness: 0.45, metalness: 0.7 });
  const pDarkSteelMat = new THREE.MeshStandardMaterial({ color: 0x2c333c, roughness: 0.55, metalness: 0.6 });
  const pBlockMat = new THREE.MeshStandardMaterial({ color: 0xb9bdc2, roughness: 0.85 });
  const pGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1c2c3c,
    roughness: 0.12,
    metalness: 0.4,
    transparent: true,
    opacity: 0.82,
  });
  const makeTextPlane = (
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void,
    cw = 512,
    ch = 128,
    transparent = false,
    opts?: { tint?: number; polygonOffset?: boolean },
  ): THREE.Mesh => {
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    draw(canvas.getContext('2d')!, cw, ch);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent,
      side: THREE.DoubleSide,
      polygonOffset: opts?.polygonOffset ?? false,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    if (opts?.tint !== undefined) mat.color.setHex(opts.tint);
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  };

  // Yard asphalt + south driveway apron to Wynwood Blvd + front entrance plaza slab
  const pAsphaltGeos: THREE.BufferGeometry[] = [];
  for (const [w, d, cx, cz] of [
    [31.5, 66.0, -259.75, -153.0],
    [12.0, 10.0, -264.0, -191.0],
  ] as const) {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI * 0.5);
    g.translate(cx, pLotY, cz);
    pAsphaltGeos.push(g);
  }
  addMergedGroup(precinctGroup, pAsphaltGeos, pAsphaltMat, false, true);
  const pPlaza = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.08, 34.0), pConcreteMat);
  pPlaza.position.set(-214.75, pGroundY + 0.02, -155.0);
  pPlaza.receiveShadow = true;
  precinctGroup.add(pPlaza);

  // Painted bays (dispatch row along the sally port, west row, north row) + aisle dashes + wheel stops
  const pStripeGeos: THREE.BufferGeometry[] = [];
  const pStopGeos: THREE.BufferGeometry[] = [];
  const bayStripe = (cx: number, cz: number, alongX: boolean, stopX: number, stopZ: number) => {
    for (const off of [-2.6, 2.6]) {
      const g = alongX ? new THREE.PlaneGeometry(6.0, 0.12) : new THREE.PlaneGeometry(0.12, 6.0);
      g.rotateX(-Math.PI * 0.5);
      g.translate(alongX ? cx : cx + off, pLotY + 0.012, alongX ? cz + off : cz);
      pStripeGeos.push(g);
    }
    pushMergedBox(pStopGeos, alongX ? 0.24 : 2.4, 0.14, alongX ? 2.4 : 0.24, stopX, pGroundY + 0.07, stopZ);
  };
  for (const bay of PRECINCT_DISPATCH_BAYS) bayStripe(bay.x, bay.z, true, -246.1, bay.z);
  for (const car of PRECINCT_PARKED_CARS) {
    if (Math.abs(car.x + 272.0) < 0.01) bayStripe(car.x, car.z, true, -268.8, car.z);
    else if (Math.abs(car.z + 124.5) < 0.01) bayStripe(car.x, car.z, false, car.x, -121.6);
  }
  for (let dz = -180; dz <= -126; dz += 6) {
    const g = new THREE.PlaneGeometry(0.14, 3.0);
    g.rotateX(-Math.PI * 0.5);
    g.translate(-261.0, pLotY + 0.012, dz);
    pStripeGeos.push(g);
  }
  addMergedGroup(precinctGroup, pStripeGeos, pStripeMat);
  addMergedGroup(precinctGroup, pStopGeos, pBlockMat, false, true);

  // Asphalt stencils: aisle legend + sally-port keep-clear hatch
  const pStencil = makeTextPlane(
    9.0,
    2.2,
    (ctx, cw, ch) => {
      ctx.fillStyle = 'rgba(232, 238, 245, 0.9)';
      ctx.font = 'bold 58px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('POLICE VEHICLES ONLY', cw / 2, ch / 2);
    },
    1024,
    256,
    true,
  );
  pStencil.rotation.x = -Math.PI * 0.5;
  pStencil.rotation.z = Math.PI * 0.5;
  pStencil.position.set(-261.0, pLotY + 0.03, -170.0);
  precinctGroup.add(pStencil);
  const pHatch = makeTextPlane(
    6.4,
    8.4,
    (ctx, cw, ch) => {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.lineWidth = 16;
      ctx.strokeRect(14, 14, cw - 28, ch - 28);
      ctx.lineWidth = 11;
      for (let x = -ch; x < cw + ch; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, ch - 20);
        ctx.lineTo(x + ch * 0.55, 20);
        ctx.stroke();
      }
    },
    384,
    512,
    true,
    { tint: 0xd8a832, polygonOffset: true },
  );
  pHatch.rotation.x = -Math.PI * 0.5;
  pHatch.position.set(-247.6, pLotY + 0.028, pYard.sallyPortZ);
  precinctGroup.add(pHatch);

  // Chain-link perimeter fence (posts + rails + scaled mesh panels, gap at the south gate)
  const pFencePostGeos: THREE.BufferGeometry[] = [];
  const pFenceRailGeos: THREE.BufferGeometry[] = [];
  const pFencePanelGeos: THREE.BufferGeometry[] = [];
  const runPrecinctFence = (x1: number, z1: number, x2: number, z2: number): void => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const horiz = Math.abs(x2 - x1) > Math.abs(z2 - z1);
    const mx = (x1 + x2) / 2;
    const mz = (z1 + z2) / 2;
    pushMergedBox(pFencePanelGeos, horiz ? len : 0.05, 1.9, horiz ? 0.05 : len, mx, pGroundY + 1.2, mz);
    pushMergedBox(pFenceRailGeos, horiz ? len : 0.09, 0.09, horiz ? 0.09 : len, mx, pGroundY + 2.18, mz);
    pushMergedBox(pFenceRailGeos, horiz ? len : 0.07, 0.07, horiz ? 0.07 : len, mx, pGroundY + 0.28, mz);
    const steps = Math.max(1, Math.round(len / 6));
    for (let i = 0; i <= steps; i++) {
      const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.3, 6);
      postGeo.translate(x1 + ((x2 - x1) * i) / steps, pGroundY + 1.15, z1 + ((z2 - z1) * i) / steps);
      pFencePostGeos.push(postGeo);
    }
    const panel = pFencePanelGeos[pFencePanelGeos.length - 1];
    const uv = panel.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * len) / 1.1, uv.getY(i) * 1.7);
  };
  const gx0 = pYard.gate.minX;
  const gx1 = pYard.gate.maxX;
  const gz = pYard.gate.z;
  runPrecinctFence(pYard.fenceMinX, pYard.fenceMinZ, pYard.fenceMinX, pYard.fenceMaxZ);
  runPrecinctFence(pYard.fenceMinX, pYard.fenceMaxZ, pYard.fenceMaxX, pYard.fenceMaxZ);
  runPrecinctFence(pYard.fenceMaxX, pYard.fenceMinZ, pYard.fenceMaxX, -165.0);
  runPrecinctFence(pYard.fenceMaxX, -165.0, -242.0, -165.0);
  runPrecinctFence(pYard.fenceMaxX, -145.0, pYard.fenceMaxX, pYard.fenceMaxZ);
  runPrecinctFence(pYard.fenceMaxX, -145.0, -242.0, -145.0);
  runPrecinctFence(pYard.fenceMinX, pYard.fenceMinZ, gx0, gz);
  runPrecinctFence(gx1, gz, pYard.fenceMaxX, pYard.fenceMinZ);
  addMergedGroup(precinctGroup, pFencePostGeos, pSteelMat, true, false);
  addMergedGroup(precinctGroup, pFenceRailGeos, pSteelMat, false, false);
  const pChainLinkMat = new THREE.MeshStandardMaterial({
    map: createChainLinkTexture(1, 1),
    color: 0xd6dde3,
    roughness: 0.4,
    metalness: 0.7,
    transparent: true,
    alphaTest: 0.18,
    side: THREE.DoubleSide,
  });
  addMergedGroup(precinctGroup, pFencePanelGeos, pChainLinkMat, false, false);

  // Sliding south gate: two chain-link panels on posts with motor boxes; slides open along the fence.
  const gatePostGeos: THREE.BufferGeometry[] = [];
  for (const px of [gx0, gx1]) {
    const postGeo = new THREE.CylinderGeometry(0.17, 0.19, 2.6, 10);
    postGeo.translate(px, pGroundY + 1.3, gz);
    gatePostGeos.push(postGeo);
    pushMergedBox(gatePostGeos, 0.55, 0.8, 0.45, px, pGroundY + 0.4, gz + 0.45);
  }
  addMergedGroup(precinctGroup, gatePostGeos, pDarkSteelMat, true, false);
  const makeGatePanel = (centerX: number, withSign: boolean): THREE.Group => {
    const panel = new THREE.Group();
    panel.position.set(centerX, pGroundY, gz);
    const meshGeo = new THREE.BoxGeometry(5.9, 1.9, 0.05);
    const uv = meshGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 5.9) / 1.1, uv.getY(i) * 1.7);
    const mesh = new THREE.Mesh(meshGeo, pChainLinkMat);
    mesh.position.y = 1.2;
    panel.add(mesh);
    const railGeos: THREE.BufferGeometry[] = [];
    pushMergedBox(railGeos, 6.0, 0.1, 0.1, 0, 2.18, 0);
    pushMergedBox(railGeos, 6.0, 0.1, 0.1, 0, 0.28, 0);
    pushMergedBox(railGeos, 0.1, 1.95, 0.1, -2.95, 1.22, 0);
    pushMergedBox(railGeos, 0.1, 1.95, 0.1, 2.95, 1.22, 0);
    addMergedGroup(panel, railGeos, pSteelMat, false, false);
    if (withSign) {
      const sign = makeTextPlane(
        3.6,
        0.95,
        (ctx, cw, ch) => {
          ctx.fillStyle = '#14273c';
          ctx.fillRect(0, 0, cw, ch);
          ctx.strokeStyle = '#d8dee6';
          ctx.lineWidth = 6;
          ctx.strokeRect(8, 8, cw - 16, ch - 16);
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.font = 'bold 52px system-ui, sans-serif';
          ctx.fillText('RESTRICTED AREA', cw / 2, 62);
          ctx.font = 'bold 34px system-ui, sans-serif';
          ctx.fillText('POLICE VEHICLES ONLY', cw / 2, 108);
        },
        640,
        168,
      );
      sign.position.set(0, 1.45, -0.09);
      sign.rotation.y = Math.PI;
      panel.add(sign);
    }
    precinctGroup.add(panel);
    return panel;
  };
  precinctGateAnim.panelW = makeGatePanel((gx0 + pYard.gate.centerX) / 2 + -0.05, false);
  precinctGateAnim.panelE = makeGatePanel((gx1 + pYard.gate.centerX) / 2 + 0.05, true);
  precinctGateAnim.panelW.position.x = -267.0;
  precinctGateAnim.panelE.position.x = -261.0;

  // Guard booth + barrier arm inside the gate (arm raises with the sliding gate)
  const boothGroup = new THREE.Group();
  boothGroup.position.set(pYard.booth.x, pGroundY, pYard.booth.z);
  const boothBase = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.9, 2.4), pBlockMat);
  boothBase.position.y = 1.45;
  boothBase.castShadow = true;
  const boothGlass = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.85, 2.52), pGlassMat);
  boothGlass.position.y = 2.05;
  const boothRoof = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.18, 2.85), pDarkSteelMat);
  boothRoof.position.y = 3.0;
  boothRoof.castShadow = true;
  const boothDoor = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.1, 0.08), pDarkSteelMat);
  boothDoor.position.set(0.5, 1.05, -1.22);
  const boothSign = makeTextPlane(
    1.9,
    0.42,
    (ctx, cw, ch) => {
      ctx.fillStyle = '#14273c';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 62px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SECURITY', cw / 2, ch / 2 + 2);
    },
    384,
    84,
  );
  boothSign.position.set(0, 2.62, -1.28);
  boothSign.rotation.y = Math.PI;
  boothGroup.add(boothBase, boothGlass, boothRoof, boothDoor, boothSign);
  precinctGroup.add(boothGroup);
  const barrierPivot = new THREE.Group();
  barrierPivot.position.set(-258.4, pGroundY + 1.05, gz + 1.5);
  const barrierPost = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.15, 0.42), pDarkSteelMat);
  barrierPost.position.copy(barrierPivot.position);
  barrierPost.position.y = pGroundY + 0.57;
  barrierPost.castShadow = true;
  precinctGroup.add(barrierPost);
  const barrierRedGeos: THREE.BufferGeometry[] = [];
  const barrierWhiteGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.BoxGeometry(0.92, 0.14, 0.1);
    g.translate(-0.55 - i * 0.94, 0, 0);
    (i % 2 === 0 ? barrierRedGeos : barrierWhiteGeos).push(g);
  }
  addMergedGroup(
    barrierPivot,
    barrierRedGeos,
    new THREE.MeshStandardMaterial({ color: 0xc22e2e, roughness: 0.5 }),
    false,
    false,
  );
  addMergedGroup(
    barrierPivot,
    barrierWhiteGeos,
    new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }),
    false,
    false,
  );
  precinctGroup.add(barrierPivot);
  precinctGateAnim.barrier = barrierPivot;

  // Sally port: steel roll-up door in a concrete surround on the building's west wall, canopy + bollards
  const sallyGeos: THREE.BufferGeometry[] = [];
  pushMergedBox(sallyGeos, 0.55, 4.7, 0.75, -242.45, pGroundY + 2.35, pYard.sallyPortZ - 3.25);
  pushMergedBox(sallyGeos, 0.55, 4.7, 0.75, -242.45, pGroundY + 2.35, pYard.sallyPortZ + 3.25);
  pushMergedBox(sallyGeos, 0.6, 0.75, 7.3, -242.45, pGroundY + 4.65, pYard.sallyPortZ);
  pushMergedBox(sallyGeos, 1.7, 0.18, 6.6, -243.3, pGroundY + 5.02, pYard.sallyPortZ);
  addMergedGroup(precinctGroup, sallyGeos, pBlockMat, true, false);
  const rollDoorGeos: THREE.BufferGeometry[] = [];
  pushMergedBox(rollDoorGeos, 0.16, 4.3, 5.7, -242.62, pGroundY + 2.15, pYard.sallyPortZ);
  addMergedGroup(precinctGroup, rollDoorGeos, pDarkSteelMat, false, false);
  const slatGeos: THREE.BufferGeometry[] = [];
  for (let sy = 0.55; sy < 4.15; sy += 0.55) {
    pushMergedBox(slatGeos, 0.06, 0.09, 5.7, -242.73, pGroundY + sy, pYard.sallyPortZ);
  }
  addMergedGroup(precinctGroup, slatGeos, pSteelMat, false, false);
  const sallySign = makeTextPlane(
    4.8,
    0.6,
    (ctx, cw, ch) => {
      ctx.fillStyle = '#14273c';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SALLY PORT · AUTHORIZED VEHICLES ONLY', cw / 2, ch / 2 + 2);
    },
    1024,
    128,
  );
  sallySign.position.set(-242.82, pGroundY + 4.65, pYard.sallyPortZ);
  sallySign.rotation.y = -Math.PI * 0.5;
  precinctGroup.add(sallySign);
  const bollardGeos: THREE.BufferGeometry[] = [];
  for (const bz of [pYard.sallyPortZ - 3.0, pYard.sallyPortZ + 3.0]) {
    const bGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.95, 10);
    bGeo.translate(-244.4, pGroundY + 0.48, bz);
    bollardGeos.push(bGeo);
  }
  addMergedGroup(precinctGroup, bollardGeos, new THREE.MeshStandardMaterial({ color: 0xd8a832, roughness: 0.55, metalness: 0.3 }), true, false);

  // Air-1 ground helipad (NW corner of the yard): concrete disc, painted H marking,
  // green perimeter lights, windsock, fuel shed & drums.
  const pad = pYard.helipad;
  const padDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(pad.radius, pad.radius + 0.4, 0.18, 36),
    new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.85 }),
  );
  padDisc.position.set(pad.x, pGroundY + 0.09, pad.z);
  padDisc.receiveShadow = true;
  precinctGroup.add(padDisc);
  const padMarking = makeTextPlane(pad.radius * 2 - 0.4, pad.radius * 2 - 0.4, (ctx, cw, ch) => {
    ctx.fillStyle = '#2e333b';
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = '#e8edf2';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(cw / 2, ch / 2, cw / 2 - 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cw / 2, ch / 2, cw * 0.27, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e8edf2';
    ctx.font = `bold ${Math.round(ch * 0.42)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('H', cw / 2, ch / 2 + 8);
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.fillText('AIR-1', cw / 2, ch * 0.82);
  }, 512, 512, false, { polygonOffset: true });
  padMarking.rotation.x = -Math.PI * 0.5;
  padMarking.rotation.z = Math.PI;
  padMarking.position.set(pad.x, pGroundY + 0.19, pad.z);
  precinctGroup.add(padMarking);
  const padLightMat = new THREE.MeshStandardMaterial({
    color: 0x1d5c33,
    emissive: 0x2aff7a,
    emissiveIntensity: 1.6,
    roughness: 0.4,
  });
  streetLampMaterials.push(padLightMat);
  const padLightGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const sGeo = new THREE.SphereGeometry(0.1, 8, 6);
    sGeo.translate(pad.x + Math.cos(ang) * (pad.radius + 0.5), pGroundY + 0.22, pad.z + Math.sin(ang) * (pad.radius + 0.5));
    padLightGeos.push(sGeo);
  }
  addMergedGroup(precinctGroup, padLightGeos, padLightMat, false, false);
  // Windsock on the pad's NE corner
  const sockGroup = new THREE.Group();
  sockGroup.position.set(-253.5, pGroundY, -121.5);
  const sockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 5.0, 8), pSteelMat);
  sockPole.position.y = 2.5;
  sockPole.castShadow = true;
  const sockCone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.44, 2.3, 10, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xe8641e, roughness: 0.8, side: THREE.DoubleSide }),
  );
  sockCone.rotation.z = Math.PI / 2 - 0.18;
  sockCone.position.set(1.25, 4.72, 0);
  const sockBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.37, 0.7, 10, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.8, side: THREE.DoubleSide }),
  );
  sockBand.rotation.z = Math.PI / 2 - 0.18;
  sockBand.position.set(0.75, 4.8, 0);
  sockGroup.add(sockPole, sockCone, sockBand);
  sockGroup.rotation.y = 0.7;
  precinctGroup.add(sockGroup);
  // Fuel shed + drums by the pad
  const shedGroup = new THREE.Group();
  shedGroup.position.set(-248.0, pGroundY, -133.0);
  const shedBody = new THREE.Mesh(
    new THREE.BoxGeometry(4.0, 3.1, 3.0),
    new THREE.MeshStandardMaterial({ color: 0x5b6672, roughness: 0.6, metalness: 0.4 }),
  );
  shedBody.position.y = 1.55;
  shedBody.castShadow = true;
  const shedRoof = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 3.4), pDarkSteelMat);
  shedRoof.position.y = 3.18;
  const shedDoor = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.3, 0.1), pDarkSteelMat);
  shedDoor.position.set(-0.6, 1.15, 1.53);
  shedGroup.add(shedBody, shedRoof, shedDoor);
  precinctGroup.add(shedGroup);
  const drumGeos: THREE.BufferGeometry[] = [];
  for (const [dx, dz] of [
    [-246.3, -128.3],
    [-245.7, -127.6],
    [-246.6, -127.4],
  ] as const) {
    const dGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.92, 10);
    dGeo.translate(dx, pGroundY + 0.46, dz);
    drumGeos.push(dGeo);
  }
  addMergedGroup(
    precinctGroup,
    drumGeos,
    new THREE.MeshStandardMaterial({ color: 0x8c4a26, roughness: 0.65, metalness: 0.35 }),
    true,
    false,
  );

  // Yard floodlight poles (same twin-head language as the Club Neon lot, minus the neon)
  const pFloodMat = new THREE.MeshStandardMaterial({
    color: 0xfff2dc,
    emissive: 0xffe4b8,
    emissiveIntensity: 1.3,
    roughness: 0.3,
  });
  streetLampMaterials.push(pFloodMat);
  for (const pole of pYard.floodPoles) {
    const poleGeos: THREE.BufferGeometry[] = [];
    const baseGeo = new THREE.CylinderGeometry(0.26, 0.32, 0.7, 10);
    baseGeo.translate(pole.x, pGroundY + 0.35, pole.z);
    poleGeos.push(baseGeo);
    const shaftGeo = new THREE.CylinderGeometry(0.1, 0.15, 6.8, 8);
    shaftGeo.translate(pole.x, pGroundY + 3.9, pole.z);
    poleGeos.push(shaftGeo);
    pushMergedBox(poleGeos, 2.2, 0.13, 0.15, pole.x, pGroundY + 7.25, pole.z);
    const headGeos: THREE.BufferGeometry[] = [];
    for (const dx of [-0.95, 0.95]) {
      pushMergedBox(poleGeos, 0.5, 0.12, 0.3, pole.x + dx, pGroundY + 7.22, pole.z);
      pushMergedBox(headGeos, 0.42, 0.06, 0.24, pole.x + dx, pGroundY + 7.14, pole.z);
    }
    addMergedGroup(precinctGroup, poleGeos, pDarkSteelMat, true, false);
    addMergedGroup(precinctGroup, headGeos, pFloodMat, false, false);
  }

  // Front-plaza flagpole (north end of the entrance plaza) with a gently swaying SCPD flag
  const flagGroup = new THREE.Group();
  flagGroup.position.set(-213.8, pGroundY, -140.5);
  const flagBase = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.5, 12), pBlockMat);
  flagBase.position.y = 0.25;
  const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 9.0, 10), pSteelMat);
  flagPole.position.y = 4.5;
  flagPole.castShadow = true;
  const flagFinial = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xd8a832, roughness: 0.3, metalness: 0.85 }),
  );
  flagFinial.position.y = 9.08;
  flagGroup.add(flagBase, flagPole, flagFinial);
  const flagFly = new THREE.Group();
  flagFly.position.set(0, 8.35, 0);
  const flagCanvasTex = makeTextPlane(
    2.3,
    1.25,
    (ctx, cw, ch) => {
      ctx.fillStyle = '#16283e';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#e8edf2';
      ctx.fillRect(0, ch * 0.82, cw, ch * 0.18);
      ctx.strokeStyle = '#d8a832';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(cw / 2, ch * 0.44, ch * 0.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#d8a832';
      ctx.font = `bold ${Math.round(ch * 0.44)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', cw / 2, ch * 0.46);
    },
    460,
    250,
  );
  flagCanvasTex.geometry.translate(1.15, 0, 0);
  flagFly.add(flagCanvasTex);
  flagGroup.add(flagFly);
  precinctGroup.add(flagGroup);
  precinctGateAnim.flag = flagFly;

  const attachAirportActivity = (
    cloneCar: (kind: CarModelKind) => THREE.Group | null,
    clonePedestrian: (variantIndex?: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => {
    airportHandles.attachActivity(cloneCar, clonePedestrian);
  };

  const attachParkedLotCars = (_cloneCar: (kind: CarModelKind) => THREE.Group | null) => {
    // All 7 Club Neon VIP Parking Lot cars are now spawned as real drivable VehicleStates in main.ts!
  };

  const attachPrecinctLotCars = (
    clonePoliceCar: (kind: PoliceVehicleModelKind) => THREE.Group | null,
  ) => {
    // Static parked SCPD interceptors dressing the secure yard (dispatch bays 0-1 stay
    // empty for live pursuit spawns). Colliders live in cityData (PRECINCT_PARKED_CARS).
    for (const car of PRECINCT_PARKED_CARS) {
      const clone = clonePoliceCar(car.kind);
      if (!clone) continue;
      clone.position.set(car.x, SIDEWALK_HEIGHT + 0.02, car.z);
      clone.rotation.y = car.yaw;
      clone.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const isDetail = /brake|caliper|led|light|lamp|lens|emblem|badge|logo|mirror|interior|seat|dash|grille|chrome|trim|exhaust|rim|alloy/i.test(
            `${obj.name} ${!Array.isArray(obj.material) ? obj.material?.name ?? '' : ''}`,
          );
          obj.castShadow = !isDetail;
          obj.receiveShadow = true;
        }
      });
      precinctParkedRoot.add(clone);
    }
  };

  const setPrecinctGateOpen = (open: boolean) => {
    precinctGateAnim.target = open ? 1 : 0;
  };

  const setActiveInteriorBuilding = (_interiorId: string | null) => {
    // No building swapping needed: the 4 enterable buildings are unified 3D structures permanently visible in world space!
  };

  const setEstateDoorOpen = (doorId: string, open: boolean) => {
    const anim = estateDoorAnims.get(doorId);
    if (anim) anim.target = open ? 1 : 0;
  };

  const setEstateLootVisible = (lootId: string, visible: boolean) => {
    const mesh = estateLootMeshes.get(lootId);
    if (mesh) mesh.visible = visible;
  };

  const setEstateAlarmState = (
    lotIndex: number,
    state: 'armed' | 'disabled' | 'tripped' | 'off',
  ) => {
    const lamp = estateAlarmLamps.get(lotIndex);
    if (!lamp) return;
    lamp.state = state;
    if (state === 'disabled') lamp.mat.emissive.setHex(0x2aff7a);
    else lamp.mat.emissive.setHex(0xff2a2a);
    if (state === 'off') lamp.mat.emissiveIntensity = 0.12;
    else if (state === 'disabled') lamp.mat.emissiveIntensity = 0.9;
    else if (state === 'tripped') lamp.mat.emissiveIntensity = 2.2;
  };

  const hideFallbackYachts = () => {
    for (const y of yachts) {
      disposeSubtree(y.group);
    }
    yachts.length = 0;
  };

  return {
    root,
    waterUniforms,
    neonMaterials,
    windowMaterials,
    streetLampMaterials,
    lighthouseBeacon,
    yachts,
    palmCrowns,
    applyPhotoTextures,
    attachBuildingKit,
    attachGltfFountains,
    attachShowcaseBuildings,
    attachWorldProps,
    attachAirportActivity,
    attachParkedLotCars,
    attachPrecinctLotCars,
    setPrecinctGateOpen,
    applyShowcaseTextures,
    setActiveInteriorBuilding,
    setEstateDoorOpen,
    setEstateLootVisible,
    setEstateAlarmState,
    hideFallbackYachts,
    applyGraphicsOptions,
    updateAnimation,
  };
}
