import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPedestrians, stepPedestrians } from '../src/entities/pedestrians';
import { createTrafficCars, findNearestTrafficCar, stepTraffic } from '../src/entities/traffic';
import { DEFAULT_VEHICLES, createActiveHeadlightRig, createVehicleState } from '../src/entities/vehicle';
import {
  GRAPHICS_PRESETS,
  GRAPHICS_SETTINGS_VERSION,
  createPresetSettings,
  detectHardwareProfile,
  loadGraphicsSettings,
  matchPresetName,
  parseAndValidateGraphicsSettings,
  saveGraphicsSettings,
} from '../src/systems/graphicsSettings';
import type { StorageLike } from '../src/systems/persistence';
import { createCityBlueprint } from '../src/world/cityData';
import { BLOOM_CONFIG, computeBloomStrength, computeExposure } from '../src/world/postfx';
import { TIME_PRESETS } from '../src/world/sky';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Graphics Settings & Hardware Auto-Detection', () => {
  it('recommends ultra for powerful Macs, low/medium for Samsung Android tablets, and low for software renderers', () => {
    const mac = detectHardwareProfile({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      hardwareConcurrency: 12,
      deviceMemory: 16,
      gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)',
    });
    expect(mac.isMobileOrTablet).toBe(false);
    expect(mac.recommendedPreset).toBe('ultra');

    const samsungMidTab = detectHardwareProfile({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X210) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      maxTouchPoints: 10,
      hardwareConcurrency: 8,
      deviceMemory: 4,
      gpuRenderer: 'Adreno (TM) 619',
    });
    expect(samsungMidTab.isMobileOrTablet).toBe(true);
    expect(samsungMidTab.recommendedPreset).toBe('medium');

    const olderLowEndTab = detectHardwareProfile({
      userAgent: 'Mozilla/5.0 (Linux; Android 11; SM-T220) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
      maxTouchPoints: 10,
      hardwareConcurrency: 4,
      deviceMemory: 3,
      gpuRenderer: 'PowerVR GE8320',
    });
    expect(olderLowEndTab.isMobileOrTablet).toBe(true);
    expect(olderLowEndTab.recommendedPreset).toBe('low');

    const samsungFlagshipTab = detectHardwareProfile({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      maxTouchPoints: 10,
      hardwareConcurrency: 8,
      deviceMemory: 8,
      gpuRenderer: 'Adreno (TM) 740',
    });
    expect(samsungFlagshipTab.isMobileOrTablet).toBe(true);
    expect(samsungFlagshipTab.recommendedPreset).toBe('medium');

    const iphone = detectHardwareProfile({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      hardwareConcurrency: 6,
      gpuRenderer: 'Apple GPU',
    });
    expect(iphone.isMobileOrTablet).toBe(true);
    expect(iphone.recommendedPreset).toBe('low');

    const software = detectHardwareProfile({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      hardwareConcurrency: 8,
      gpuRenderer: 'Google SwiftShader',
    });
    expect(software.recommendedPreset).toBe('low');
  });

  it('validates, clamps, and persists settings safely across reloads', () => {
    const store = createMemoryStorage();
    const custom = createPresetSettings('medium');
    custom.shadows = 'off';
    custom.postProcessing = 'filmic';
    custom.trafficDensity = 0.25;
    custom.boats = false;
    custom.preset = matchPresetName(custom);
    expect(custom.preset).toBe('custom');

    expect(saveGraphicsSettings(custom, store)).toBe(true);
    const loaded = loadGraphicsSettings('ultra', store);
    expect(loaded.shadows).toBe('off');
    expect(loaded.postProcessing).toBe('filmic');
    expect(loaded.trafficDensity).toBe(0.25);
    expect(loaded.boats).toBe(false);
    expect(loaded.preset).toBe('custom');

    // Malformed / invalid fields fall back cleanly without crashing
    expect(parseAndValidateGraphicsSettings('not json')).toBeNull();
    expect(parseAndValidateGraphicsSettings(JSON.stringify({ version: 999 }))).toBeNull();

    const sanitized = parseAndValidateGraphicsSettings(
      JSON.stringify({
        version: GRAPHICS_SETTINGS_VERSION,
        preset: 'hacked',
        resolutionScale: 999,
        shadows: 'raytracing',
        trafficDensity: -5,
        fpsLimit: 144,
        boats: 'yes',
      }),
      'low',
    );
    expect(sanitized).not.toBeNull();
    expect(sanitized!.resolutionScale).toBe(1.5);
    expect(sanitized!.shadows).toBe(GRAPHICS_PRESETS.low.shadows);
    expect(sanitized!.trafficDensity).toBe(0);
    expect(sanitized!.fpsLimit).toBe(GRAPHICS_PRESETS.low.fpsLimit);
    expect(sanitized!.boats).toBe(GRAPHICS_PRESETS.low.boats);
  });

  it('matches exact named presets and detects custom tweaks', () => {
    for (const id of ['ultra', 'high', 'medium', 'low'] as const) {
      const s = createPresetSettings(id);
      expect(matchPresetName(s)).toBe(id);
      // Toggling HUD perf overlay alone should not mark a preset as custom
      s.showPerfOverlay = !s.showPerfOverlay;
      expect(matchPresetName(s)).toBe(id);
      // Changing a rendering option switches preset to custom
      s.palmTrees = !s.palmTrees;
      expect(matchPresetName(s)).toBe('custom');
    }
  });

  it('respects activeCount limits in traffic and pedestrian simulation', () => {
    const bp = createCityBlueprint();
    const cars = createTrafficCars(bp.trafficNodes, 20);
    const peds = createPedestrians(20);
    const inactiveCarOrigX = cars[15].x;
    const inactiveCarOrigZ = cars[15].z;
    const inactivePedOrigX = peds[15].x;
    const inactivePedOrigZ = peds[15].z;

    for (let step = 0; step < 15; step++) {
      stepTraffic(cars, bp.trafficNodes, [], 1 / 60, bp.colliders, bp.propObbs, 0, 0, peds, {
        activeCount: 5,
        activePedCount: 5,
      });
      stepPedestrians(peds, [], 1 / 60, cars, bp.colliders, 0, 0, bp.propObbs, {
        activeCount: 5,
        activeTrafficCount: 5,
      });
    }

    // Inactive cars/pedestrians beyond activeCount must remain completely untouched
    expect(cars[15].x).toBe(inactiveCarOrigX);
    expect(cars[15].z).toBe(inactiveCarOrigZ);
    expect(peds[15].x).toBe(inactivePedOrigX);
    expect(peds[15].z).toBe(inactivePedOrigZ);

    // findNearestTrafficCar ignores cars beyond activeCount
    const nearInactive = findNearestTrafficCar(cars[15].x, cars[15].z, cars, 5.0, 5);
    expect(nearInactive?.car.id).not.toBe(cars[15].id);
  });

  it('maintains crisp low-bloom HDR thresholds, natural daylight exposure, and a bright daytime default preset', () => {
    // High bloom threshold + tight radius + subtle strength prevent fuzzy bloom veils
    expect(BLOOM_CONFIG.threshold).toBeGreaterThanOrEqual(1.25);
    expect(BLOOM_CONFIG.radius).toBeLessThanOrEqual(0.25);
    expect(computeBloomStrength(0)).toBeLessThanOrEqual(0.05);
    expect(computeBloomStrength(1)).toBeLessThanOrEqual(0.12);

    // Balanced daylight/night exposure avoids dark noir crush
    expect(computeExposure(0)).toBeGreaterThanOrEqual(1.08);
    expect(computeExposure(1)).toBeGreaterThanOrEqual(1.0);

    // Default start time is bright Miami afternoon (not dark dusk)
    expect(TIME_PRESETS[0].hour).toBeGreaterThanOrEqual(12);
    expect(TIME_PRESETS[0].hour).toBeLessThanOrEqual(16);
  });

  it('keeps low preset VRAM-safe for iPhones and avoids dynamic SpotLight visibility flips', () => {
    const low = GRAPHICS_PRESETS.low;
    expect(low.shadows).toBe('off');
    expect(low.postProcessing).toBe('off');
    expect(low.reflections).toBe('off');
    expect(low.drawDistance).toBe('near');
    expect(low.interiorLightBudget).toBe(2);
    expect(low.resolutionScale).toBeLessThanOrEqual(0.75);

    const scene = new THREE.Scene();
    const rig = createActiveHeadlightRig(scene);
    const v = createVehicleState(DEFAULT_VEHICLES[0]);
    expect(rig.spot.visible).toBe(true);
    rig.sync(null, 0);
    expect(rig.spot.visible).toBe(true);
    expect(rig.spot.intensity).toBe(0);
    rig.sync(v, 1.0);
    expect(rig.spot.visible).toBe(true);
    expect(rig.spot.intensity).toBeGreaterThan(0);
    rig.sync(v, 0);
    expect(rig.spot.visible).toBe(true);
    expect(rig.spot.intensity).toBe(0);
  });
});
