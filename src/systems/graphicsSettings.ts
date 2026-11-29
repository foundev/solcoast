import type { StorageLike } from './persistence';

export const GRAPHICS_STORAGE_KEY = 'solcoast_graphics_settings_v1';
export const GRAPHICS_SETTINGS_VERSION = 1;

export type GraphicsPresetId = 'ultra' | 'high' | 'medium' | 'low';
export type GraphicsPreset = GraphicsPresetId | 'custom';
export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';
export type PostProcessingMode = 'off' | 'filmic' | 'full';
export type ReflectionsQuality = 'off' | 'standard' | 'full';
export type OceanQuality = 'simple' | 'standard' | 'ultra';
export type DrawDistanceLevel = 'near' | 'medium' | 'far' | 'ultra';
export type WindowPeekMode = 'inside-only' | 'nearby' | 'full';
export type MinimapMode = 'off' | 'throttled' | 'live';

export interface GraphicsSettings {
  version: number;
  preset: GraphicsPreset;
  /** Render pixel ratio cap/target (e.g. 0.5 .. 1.5). Lower dramatically reduces GPU fillrate. */
  resolutionScale: number;
  /** Automatically steps resolution down when FPS dips and recovers when headroom returns. */
  dynamicResolution: boolean;
  /** WebGL MSAA antialiasing (requires page reload to recreate WebGL context). */
  antialias: boolean;
  /** Optional frame rate cap (0 = unlimited, 30 or 60 = paced for thermal/battery stability). */
  fpsLimit: 0 | 30 | 60;
  /** Real-time directional sun shadow map quality. */
  shadows: ShadowQuality;
  /** Post-processing pipeline: off (direct render, fastest for tablets), filmic (color grade), full (MSAA bloom + filmic). */
  postProcessing: PostProcessingMode;
  /** HDRI IBL environment reflections and automotive clearcoat shader lobe. */
  reflections: ReflectionsQuality;
  /** Ocean fragment shader complexity. */
  oceanQuality: OceanQuality;
  /** Maximum active interior point lights (fewer = much lighter PBR shader indoors). */
  interiorLightBudget: 2 | 4 | 8;
  /** Anisotropic texture filtering level. */
  anisotropy: 1 | 2 | 4 | 8;
  /** Scales camera far plane, building LOD/cull distances, and prop visibility range. */
  drawDistance: DrawDistanceLevel;
  /** Fraction of AI traffic vehicles simulated and rendered (0 .. 1). */
  trafficDensity: number;
  /** Fraction of pedestrians simulated and skinned (0 .. 1). */
  pedestrianDensity: number;
  /** Controls whether indoor venue furniture/NPCs render when viewing from outside. */
  windowPeek: WindowPeekMode;
  /** Sidewalk cafes, loungers, benches, hydrants, umbrellas, signals, bollards, lamp halos. */
  streetProps: boolean;
  /** Palm trees and coastal dune grass. */
  palmTrees: boolean;
  /** Coastal boats, yachts, and Atlantic cruise liner. */
  boats: boolean;
  /** Animated fountain droplets/ripples and circling coastal seagulls. */
  fountainsAndBirds: boolean;
  /** Tire drift smoke, skidmarks, and crash sparks. */
  particlesAndSkids: boolean;
  /** Full 11-limb Rapier3D WASM articulated ragdolls vs lightweight kinematic tumble. */
  rapierRagdolls: boolean;
  /** 2D HUD minimap rendering mode. */
  minimap: MinimapMode;
  /** Show expanded FPS / frame time / draw call / triangle / resolution readout in HUD. */
  showPerfOverlay: boolean;
}

export interface HardwareProfile {
  isMobileOrTablet: boolean;
  gpuRenderer: string;
  cores: number;
  memoryGb: number;
  recommendedPreset: GraphicsPresetId;
  summary: string;
}

export interface DrawDistanceProfile {
  cameraFar: number;
  buildingScale: number;
  buildingDetailDist: number;
  propScale: number;
  trafficRenderDist: number;
  pedRenderDist: number;
  vehicleRenderDist: number;
  boatRenderDist: number;
  fogScale: number;
}

export const DRAW_DISTANCE_PROFILES: Record<DrawDistanceLevel, DrawDistanceProfile> = {
  near: {
    cameraFar: 560,
    buildingScale: 0.48,
    buildingDetailDist: 70,
    propScale: 0.5,
    trafficRenderDist: 115,
    pedRenderDist: 55,
    vehicleRenderDist: 140,
    boatRenderDist: 260,
    fogScale: 1.55,
  },
  medium: {
    cameraFar: 780,
    buildingScale: 0.68,
    buildingDetailDist: 105,
    propScale: 0.72,
    trafficRenderDist: 155,
    pedRenderDist: 76,
    vehicleRenderDist: 195,
    boatRenderDist: 420,
    fogScale: 1.25,
  },
  far: {
    cameraFar: 1020,
    buildingScale: 0.86,
    buildingDetailDist: 130,
    propScale: 0.9,
    trafficRenderDist: 195,
    pedRenderDist: 96,
    vehicleRenderDist: 260,
    boatRenderDist: 650,
    fogScale: 1.08,
  },
  ultra: {
    cameraFar: 1250,
    buildingScale: 1.0,
    buildingDetailDist: 148,
    propScale: 1.0,
    trafficRenderDist: 225,
    pedRenderDist: 110,
    vehicleRenderDist: 360,
    boatRenderDist: 1100,
    fogScale: 1.0,
  },
};

export const RESOLUTION_SCALE_OPTIONS = [0.5, 0.65, 0.75, 0.85, 1.0, 1.25, 1.5] as const;
export const TRAFFIC_DENSITY_OPTIONS = [0, 0.25, 0.5, 0.75, 1.0] as const;
export const PEDESTRIAN_DENSITY_OPTIONS = [0, 0.2, 0.45, 0.75, 1.0] as const;

export const GRAPHICS_PRESETS: Record<GraphicsPresetId, GraphicsSettings> = {
  ultra: {
    version: GRAPHICS_SETTINGS_VERSION,
    preset: 'ultra',
    resolutionScale: 1.5,
    dynamicResolution: false,
    antialias: true,
    fpsLimit: 0,
    shadows: 'high',
    postProcessing: 'full',
    reflections: 'full',
    oceanQuality: 'ultra',
    interiorLightBudget: 8,
    anisotropy: 8,
    drawDistance: 'ultra',
    trafficDensity: 1.0,
    pedestrianDensity: 1.0,
    windowPeek: 'full',
    streetProps: true,
    palmTrees: true,
    boats: true,
    fountainsAndBirds: true,
    particlesAndSkids: true,
    rapierRagdolls: true,
    minimap: 'live',
    showPerfOverlay: true,
  },
  high: {
    version: GRAPHICS_SETTINGS_VERSION,
    preset: 'high',
    resolutionScale: 1.25,
    dynamicResolution: false,
    antialias: true,
    fpsLimit: 0,
    shadows: 'medium',
    postProcessing: 'full',
    reflections: 'full',
    oceanQuality: 'standard',
    interiorLightBudget: 4,
    anisotropy: 4,
    drawDistance: 'far',
    trafficDensity: 0.75,
    pedestrianDensity: 0.75,
    windowPeek: 'nearby',
    streetProps: true,
    palmTrees: true,
    boats: true,
    fountainsAndBirds: true,
    particlesAndSkids: true,
    rapierRagdolls: true,
    minimap: 'live',
    showPerfOverlay: true,
  },
  medium: {
    version: GRAPHICS_SETTINGS_VERSION,
    preset: 'medium',
    resolutionScale: 0.85,
    dynamicResolution: false,
    antialias: false,
    fpsLimit: 0,
    shadows: 'low',
    postProcessing: 'off',
    reflections: 'standard',
    oceanQuality: 'standard',
    interiorLightBudget: 4,
    anisotropy: 2,
    drawDistance: 'medium',
    trafficDensity: 0.5,
    pedestrianDensity: 0.45,
    windowPeek: 'inside-only',
    streetProps: true,
    palmTrees: true,
    boats: true,
    fountainsAndBirds: true,
    particlesAndSkids: true,
    rapierRagdolls: false,
    minimap: 'throttled',
    showPerfOverlay: true,
  },
  low: {
    version: GRAPHICS_SETTINGS_VERSION,
    preset: 'low',
    resolutionScale: 0.65,
    dynamicResolution: true,
    antialias: false,
    fpsLimit: 0,
    shadows: 'off',
    postProcessing: 'off',
    reflections: 'off',
    oceanQuality: 'simple',
    interiorLightBudget: 2,
    anisotropy: 1,
    drawDistance: 'near',
    trafficDensity: 0.25,
    pedestrianDensity: 0.2,
    windowPeek: 'inside-only',
    streetProps: false,
    palmTrees: true,
    boats: false,
    fountainsAndBirds: false,
    particlesAndSkids: false,
    rapierRagdolls: false,
    minimap: 'throttled',
    showPerfOverlay: true,
  },
};

export function createPresetSettings(preset: GraphicsPresetId): GraphicsSettings {
  return { ...GRAPHICS_PRESETS[preset] };
}

export interface HardwareDetectionInput {
  userAgent?: string;
  maxTouchPoints?: number;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  gpuRenderer?: string;
  screenWidth?: number;
  screenHeight?: number;
}

/**
 * Probes WebGL unmasked renderer string if available (safe no-op in headless/test environments).
 */
export function probeGpuRendererString(gl?: WebGLRenderingContext | WebGL2RenderingContext | null): string {
  try {
    let ctx: WebGLRenderingContext | WebGL2RenderingContext | null = gl ?? null;
    if (!ctx && typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      ctx =
        (c.getContext('webgl2', { powerPreference: 'high-performance' }) as WebGL2RenderingContext | null) ??
        (c.getContext('webgl', { powerPreference: 'high-performance' }) as WebGLRenderingContext | null);
    }
    if (!ctx) return '';
    const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const val = ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof val === 'string') return val;
    }
    const fallback = ctx.getParameter(ctx.RENDERER);
    return typeof fallback === 'string' ? fallback : '';
  } catch {
    return '';
  }
}

/**
 * Classifies the host device (powerful Mac/PC vs tablet/Android mobile vs low-end GPU)
 * and recommends an optimal starting preset.
 */
export function detectHardwareProfile(input?: HardwareDetectionInput): HardwareProfile {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const ua = input?.userAgent ?? nav?.userAgent ?? '';
  const maxTouchPoints = input?.maxTouchPoints ?? nav?.maxTouchPoints ?? 0;
  const cores = input?.hardwareConcurrency ?? nav?.hardwareConcurrency ?? 4;
  const memoryGb = input?.deviceMemory ?? nav?.deviceMemory ?? 0;
  const gpuRenderer = input?.gpuRenderer ?? '';

  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  const isMobileUa = isAndroid || isIOS || /Mobile|Tablet|SamsungBrowser|Silk|Kindle|SM-[TX]/i.test(ua);
  const isMobileGpu = /Mali|Adreno|PowerVR|Xclipse|Immortalis|Tegra|SwiftShader|llvmpipe|Apple A\d/i.test(gpuRenderer);
  const isMobileOrTablet = isMobileUa || isMobileGpu;

  const isHighEndDesktopGpu =
    /Apple M\d|NVIDIA GeForce RTX|NVIDIA GeForce GTX 16|NVIDIA GeForce GTX 108|RTX|Radeon RX [6789]\d{3}|Radeon Pro/i.test(
      gpuRenderer,
    );
  const isSoftwareRenderer = /SwiftShader|llvmpipe|Software Rasterizer|Microsoft Basic Render/i.test(gpuRenderer);
  const isFlagshipMobileGpu =
    /Adreno \(TM\) [78]\d{2}|Xclipse 9[456]\d|Immortalis-G7[2-9]|Immortalis-G9|Apple M\d/i.test(gpuRenderer);

  let recommendedPreset: GraphicsPresetId;
  if (isSoftwareRenderer) {
    recommendedPreset = 'low';
  } else if (isMobileOrTablet) {
    if (isFlagshipMobileGpu && (memoryGb === 0 || memoryGb >= 6) && cores >= 6) {
      recommendedPreset = 'medium';
    } else {
      recommendedPreset = 'low';
    }
  } else if (isHighEndDesktopGpu || (/Macintosh/i.test(ua) && cores >= 8)) {
    recommendedPreset = 'ultra';
  } else if (cores <= 4 && (memoryGb > 0 && memoryGb <= 4)) {
    recommendedPreset = 'medium';
  } else {
    recommendedPreset = 'high';
  }

  const shortGpu = gpuRenderer
    ? gpuRenderer.replace(/^ANGLE \(([^,]+),\s*/, '').replace(/\s*Direct3D.*$/, '').slice(0, 42)
    : isMobileOrTablet
      ? 'Mobile / Tablet GPU'
      : 'Desktop GPU';
  const summary = `${shortGpu} · ${cores} cores${memoryGb > 0 ? ` · ${memoryGb}GB RAM` : ''} → ${recommendedPreset.toUpperCase()}`;

  return {
    isMobileOrTablet,
    gpuRenderer,
    cores,
    memoryGb,
    recommendedPreset,
    summary,
  };
}

const VALID_PRESETS = new Set<string>(['ultra', 'high', 'medium', 'low', 'custom']);
const VALID_SHADOWS = new Set<string>(['off', 'low', 'medium', 'high']);
const VALID_POSTFX = new Set<string>(['off', 'filmic', 'full']);
const VALID_REFLECTIONS = new Set<string>(['off', 'standard', 'full']);
const VALID_OCEAN = new Set<string>(['simple', 'standard', 'ultra']);
const VALID_DRAW_DIST = new Set<string>(['near', 'medium', 'far', 'ultra']);
const VALID_WINDOW_PEEK = new Set<string>(['inside-only', 'nearby', 'full']);
const VALID_MINIMAP = new Set<string>(['off', 'throttled', 'live']);
const VALID_FPS = new Set<number>([0, 30, 60]);
const VALID_LIGHTS = new Set<number>([2, 4, 8]);
const VALID_ANISO = new Set<number>([1, 2, 4, 8]);

function clampNearest(val: unknown, allowed: readonly number[], fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  let best = allowed[0];
  let bestDiff = Math.abs(val - best);
  for (let i = 1; i < allowed.length; i++) {
    const diff = Math.abs(val - allowed[i]);
    if (diff < bestDiff) {
      best = allowed[i];
      bestDiff = diff;
    }
  }
  return best;
}

export function parseAndValidateGraphicsSettings(
  raw: string,
  fallbackPreset: GraphicsPresetId = 'high',
): GraphicsSettings | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 16 * 1024) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== GRAPHICS_SETTINGS_VERSION) return null;

  const base = createPresetSettings(fallbackPreset);
  const pickEnum = <T extends string>(val: unknown, valid: Set<string>, fb: T): T =>
    typeof val === 'string' && valid.has(val) ? (val as T) : fb;
  const pickBool = (val: unknown, fb: boolean): boolean => (typeof val === 'boolean' ? val : fb);
  const pickNumSet = <T extends number>(val: unknown, valid: Set<number>, fb: T): T =>
    typeof val === 'number' && valid.has(val) ? (val as T) : fb;

  return {
    version: GRAPHICS_SETTINGS_VERSION,
    preset: pickEnum(obj.preset, VALID_PRESETS, base.preset),
    resolutionScale: clampNearest(obj.resolutionScale, RESOLUTION_SCALE_OPTIONS, base.resolutionScale),
    dynamicResolution: pickBool(obj.dynamicResolution, base.dynamicResolution),
    antialias: pickBool(obj.antialias, base.antialias),
    fpsLimit: pickNumSet(obj.fpsLimit, VALID_FPS, base.fpsLimit),
    shadows: pickEnum(obj.shadows, VALID_SHADOWS, base.shadows),
    postProcessing: pickEnum(obj.postProcessing, VALID_POSTFX, base.postProcessing),
    reflections: pickEnum(obj.reflections, VALID_REFLECTIONS, base.reflections),
    oceanQuality: pickEnum(obj.oceanQuality, VALID_OCEAN, base.oceanQuality),
    interiorLightBudget: pickNumSet(obj.interiorLightBudget, VALID_LIGHTS, base.interiorLightBudget),
    anisotropy: pickNumSet(obj.anisotropy, VALID_ANISO, base.anisotropy),
    drawDistance: pickEnum(obj.drawDistance, VALID_DRAW_DIST, base.drawDistance),
    trafficDensity: clampNearest(obj.trafficDensity, TRAFFIC_DENSITY_OPTIONS, base.trafficDensity),
    pedestrianDensity: clampNearest(obj.pedestrianDensity, PEDESTRIAN_DENSITY_OPTIONS, base.pedestrianDensity),
    windowPeek: pickEnum(obj.windowPeek, VALID_WINDOW_PEEK, base.windowPeek),
    streetProps: pickBool(obj.streetProps, base.streetProps),
    palmTrees: pickBool(obj.palmTrees, base.palmTrees),
    boats: pickBool(obj.boats, base.boats),
    fountainsAndBirds: pickBool(obj.fountainsAndBirds, base.fountainsAndBirds),
    particlesAndSkids: pickBool(obj.particlesAndSkids, base.particlesAndSkids),
    rapierRagdolls: pickBool(obj.rapierRagdolls, base.rapierRagdolls),
    minimap: pickEnum(obj.minimap, VALID_MINIMAP, base.minimap),
    showPerfOverlay: pickBool(obj.showPerfOverlay, base.showPerfOverlay),
  };
}

export function loadGraphicsSettings(
  fallbackPreset: GraphicsPresetId = 'high',
  storage?: StorageLike,
): GraphicsSettings {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return createPresetSettings(fallbackPreset);
  try {
    const raw = store.getItem(GRAPHICS_STORAGE_KEY);
    if (!raw) return createPresetSettings(fallbackPreset);
    return parseAndValidateGraphicsSettings(raw, fallbackPreset) ?? createPresetSettings(fallbackPreset);
  } catch {
    return createPresetSettings(fallbackPreset);
  }
}

export function saveGraphicsSettings(settings: GraphicsSettings, storage?: StorageLike): boolean {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return false;
  try {
    store.setItem(GRAPHICS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks whether the current settings match a named preset (ignoring showPerfOverlay).
 */
export function matchPresetName(settings: GraphicsSettings): GraphicsPreset {
  const keys: (keyof GraphicsSettings)[] = [
    'resolutionScale',
    'dynamicResolution',
    'antialias',
    'fpsLimit',
    'shadows',
    'postProcessing',
    'reflections',
    'oceanQuality',
    'interiorLightBudget',
    'anisotropy',
    'drawDistance',
    'trafficDensity',
    'pedestrianDensity',
    'windowPeek',
    'streetProps',
    'palmTrees',
    'boats',
    'fountainsAndBirds',
    'particlesAndSkids',
    'rapierRagdolls',
    'minimap',
  ];
  for (const id of ['ultra', 'high', 'medium', 'low'] as const) {
    const ref = GRAPHICS_PRESETS[id];
    if (keys.every((k) => settings[k] === ref[k])) {
      return id;
    }
  }
  return 'custom';
}
