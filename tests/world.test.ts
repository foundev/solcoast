import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';
import { resolveCircleAABB, resolveCircleOBB } from '../src/core/math';
import { BUILDING_KIT_KINDS, EXTRA_ADULT_MODEL_FILES, KID_BASE_SCALES, KID_MODEL_FILES } from '../src/world/assets';
import {
  FACADE_TILE_METRICS,
  appendRooftopParapetAndMechanicals,
  appendStreetLevelStorefrontDetails,
  createHippedTileRoofGeometry,
  createMetricBuildingBox,
  createSlantedCrownGeometry,
  pushHollowPerimeterRailing,
} from '../src/world/buildingGeometry';
import { MISSIONS } from '../src/systems/missions';
import { RESPRAY_BAYS } from '../src/systems/worldActivities';
import {
  BAGS_PER_FLIGHT,
  BOOKABLE_FLIGHTS,
  evaluateAirportSimulation,
  GATE_SCHEDULES,
  type FlightBagStage,
} from '../src/world/airportSimulation';
import {
  AIRFIELD_BOUNDS,
  AIRFIELD_LAYOUT,
  AVENUE_XS,
  BOARDWALK_HEIGHT,
  CAUSEWAY,
  EMERALD_CAUSEWAY,
  EMERALD_CAY_BOUNDS,
  GROVE_BRIDGE,
  ISLAND_LINK_BRIDGE,
  KEY_SOL_BOUNDS,
  NORTH_CAUSEWAY,
  PELICAN_CAUSEWAY,
  PELICAN_CAY_BOUNDS,
  PELICAN_EMERALD_BRIDGE,
  PORT_SOL_BOUNDS,
  RESPRAY_GARAGE_DEPTH,
  RESPRAY_GARAGE_WIDTH,
  RESPRAY_GARAGES,
  SEAWALL_HEIGHT,
  SIDEWALK_HEIGHT,
  SOUTH_PIER,
  STARLIGHT_KEY_BOUNDS,
  STUNT_RAMPS,
  createCityBlueprint,
  getBeachHeight,
  getDistrictAt,
  getGroundHeight,
  getShorelineX,
  getStuntRampLift,
  getTerrainHeight,
  isDeepWater,
  isOnRoad,
  isPointOnRoad,
} from '../src/world/cityData';
import { AIRPORT_LANDMARK_BUILDING_IDS } from '../src/world/airportBuilder';
import { UNIFIED_VENUE_BUILDING_IDS } from '../src/world/cityBuilder';
import {
  INTERIORS,
  INTERIOR_ORIGIN_Y,
  REAL_STORY_HEIGHT,
  computeExteriorClerestorySpans,
  computeExteriorCornerColumns,
  interiorLocalToWorld,
} from '../src/world/interiors';

describe('Sol Coast World Blueprint', () => {
  const blueprint = createCityBlueprint();

  it('builds an expanded 11x11 coastal metropolis with 24 districts, 4 islands, airfield, Port Sol, north-plains town, and 177-node traffic graph', () => {
    expect(blueprint.roads.length).toBeGreaterThanOrEqual(48);
    expect(blueprint.buildings.length).toBeGreaterThanOrEqual(210);
    expect(blueprint.palms.length).toBeGreaterThanOrEqual(160);
    expect(blueprint.trafficNodes.length).toBe(177); // 11x11 grid + 5 Key Sol + 6 Starlight + 1 Port gate + 6 Emerald + 2 Airfield + 8 Pelican Reef + 28 Expressway/town (highway chain, boulevard, estates loop, trailer grid, cul-de-sac lane + bulb)
    expect(blueprint.streetSigns.length).toBe(121); // 11x11 intersection corner street-name signs!
    expect(blueprint.streetSigns.some((s) => s.avenueName === 'OCEAN DR' && s.streetName === '5TH ST')).toBe(true);
    expect(blueprint.streetSigns.some((s) => s.avenueName === 'PALMETTO EXPWY' && s.streetName === 'NORTHLINE PKWY')).toBe(true);
    const styles = new Set(blueprint.buildings.map((b) => b.style));
    expect(styles.has('art-deco')).toBe(true);
    expect(styles.has('skyscraper')).toBe(true);
    expect(styles.has('warehouse-mural')).toBe(true);
    expect(styles.has('mediterranean')).toBe(true);
    expect(styles.has('resort-tower')).toBe(true);
    expect(styles.has('stadium')).toBe(true);
  });

  it('keeps buildings completely clear of the main road network', () => {
    for (const b of blueprint.buildings) {
      expect(isOnRoad(b.x, b.z)).toBe(false);
    }
  });

  it('varies block setbacks instead of centering every building in its cell', () => {
    const setbacks: number[] = [];
    for (const b of blueprint.buildings) {
      let bx = -1;
      for (let i = 0; i < AVENUE_XS.length - 1; i++) {
        if (b.x > AVENUE_XS[i] && b.x < AVENUE_XS[i + 1]) {
          bx = i;
          break;
        }
      }
      if (bx < 0) continue;
      setbacks.push(b.x - b.width * 0.5 - AVENUE_XS[bx]);
    }
    expect(setbacks.length).toBeGreaterThan(100);
    expect(Math.max(...setbacks) - Math.min(...setbacks)).toBeGreaterThan(1.5);
  });

  it('sits every respray garage on a dry, level, off-street lot with walls around an open bay', () => {
    expect(RESPRAY_GARAGES.length).toBe(9);
    expect(RESPRAY_BAYS.length).toBe(RESPRAY_GARAGES.length);
    // Trigger points, collision specs, and visuals all describe the same lots
    for (const g of RESPRAY_GARAGES) {
      const bay = RESPRAY_BAYS.find((b) => b.id === g.id);
      expect(bay, `RESPRAY_BAYS entry for ${g.id}`).toBeDefined();
      expect(bay!.x).toBe(g.x);
      expect(bay!.z).toBe(g.z);
      expect(bay!.yaw).toBe(g.yaw);
      expect(bay!.district).toBe(g.district);
    }
    for (const g of RESPRAY_GARAGES) {
      // Pad center is dry, off road asphalt, and level (mainland pads + flat island/port/airfield base)
      expect(isDeepWater(g.x, g.z), `${g.id} in deep water`).toBe(false);
      expect(isOnRoad(g.x, g.z), `${g.id} in middle of street`).toBe(false);
      expect(isPointOnRoad(g.x, g.z, blueprint.roads), `${g.id} on road asphalt`).toBe(false);
      expect(getTerrainHeight(g.x, g.z), `${g.id} must sit on level pad`).toBe(0);
      // Apron (entry side) is also clear of roads so cars can pull straight in
      const fx = Math.sin(g.yaw);
      const fz = -Math.cos(g.yaw);
      const apronX = g.x + fx * 8;
      const apronZ = g.z + fz * 8;
      expect(isPointOnRoad(apronX, apronZ, blueprint.roads), `${g.id} apron on road`).toBe(false);
      // Trigger is inside the garage bay (no wall/building/prop blocks the car)
      for (const box of blueprint.colliders) {
        expect(
          resolveCircleAABB(g.x, g.z, 2.2, box).hit,
          `${g.id} trigger inside collider`,
        ).toBe(false);
      }
      for (const obb of blueprint.propObbs) {
        expect(resolveCircleOBB(g.x, g.z, 1.0, obb).hit, `${g.id} trigger inside prop OBB`).toBe(false);
      }
      // U-wall signature: exactly 3 colliders hug the lot (2 sides + 1 back), open front
      const hw = RESPRAY_GARAGE_WIDTH * 0.5;
      const hd = RESPRAY_GARAGE_DEPTH * 0.5;
      const near = blueprint.colliders.filter((c) => {
        const cx = (c.minX + c.maxX) * 0.5;
        const cz = (c.minZ + c.maxZ) * 0.5;
        return Math.abs(cx - g.x) < hw + 4 && Math.abs(cz - g.z) < hd + 4;
      });
      expect(near.length, `${g.id} garage walls`).toBeGreaterThanOrEqual(3);
    }
  });

  it('cuts scalloped coves into island edges while keeping landings and interiors dry', () => {
    // Causeway landings stay dry to the full skirt at island base height
    expect(isDeepWater(250, -200)).toBe(false);
    expect(getGroundHeight(250, -200)).toBeCloseTo(KEY_SOL_BOUNDS.baseY, 3);
    // Interior venue points stay dry at island base height
    expect(isDeepWater(292, -238)).toBe(false);
    expect(getGroundHeight(292, -238)).toBeCloseTo(KEY_SOL_BOUNDS.baseY, 3);
    // Scalloped edge: waterline varies along the west edge (coves) and never
    // cuts inside the exact island bounds
    const waterlineOffsets: number[] = [];
    const scannedZ: number[] = [];
    for (let z = KEY_SOL_BOUNDS.minZ + 6; z <= KEY_SOL_BOUNDS.maxZ - 6; z += 2) {
      if (Math.abs(z - CAUSEWAY.centerZ) < 24) continue;
      scannedZ.push(z);
      for (let x = KEY_SOL_BOUNDS.minX - 6; x <= KEY_SOL_BOUNDS.minX + 6; x += 0.5) {
        if (!isDeepWater(x, z)) {
          waterlineOffsets.push(x - (KEY_SOL_BOUNDS.minX - 4));
          break;
        }
      }
    }
    expect(waterlineOffsets.length).toBeGreaterThan(10);
    expect(Math.max(...waterlineOffsets) - Math.min(...waterlineOffsets)).toBeGreaterThan(1.5);
    expect(Math.min(...waterlineOffsets)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...waterlineOffsets)).toBeLessThanOrEqual(4.5);
    // Deep cove: ground and water agree at sea level
    const coveZ = scannedZ.find((z) => isDeepWater(KEY_SOL_BOUNDS.minX - 1, z));
    expect(coveZ).toBeDefined();
    if (coveZ !== undefined) {
      expect(getGroundHeight(KEY_SOL_BOUNDS.minX - 1, coveZ)).toBeLessThan(KEY_SOL_BOUNDS.baseY);
    }
  });

  it('provides smooth elevation for Sidewalks, Boardwalk, Seawall, Dock Ramps, Sculpted Dunes, South Pier, and Causeway', () => {
    expect(getGroundHeight(140, 0)).toBe(0); // Ocean Drive asphalt
    expect(getGroundHeight(128, 20)).toBeCloseTo(SIDEWALK_HEIGHT, 3); // Raised city block sidewalk
    expect(getGroundHeight(159, 20)).toBeCloseTo(BOARDWALK_HEIGHT, 3); // Elevated boardwalk
    expect(getGroundHeight(0, 191.8)).toBeCloseTo(SEAWALL_HEIGHT, 3); // Marina Cove walkable seawall curb
    expect(getGroundHeight(-75, 190.5)).toBeCloseTo(0.225, 2); // Smooth Marina dock approach ramp
    expect(getGroundHeight(-75, 210)).toBeCloseTo(0.45, 3); // Marina timber yacht dock
    expect(getGroundHeight(200, CAUSEWAY.centerZ)).toBeGreaterThan(3.5); // Bridge crest
    // Each bridge crest is asymmetric: the far side sits higher on Key Sol Causeway
    expect(getGroundHeight(220, CAUSEWAY.centerZ)).toBeGreaterThan(getGroundHeight(180, CAUSEWAY.centerZ));
    expect(getGroundHeight(180, NORTH_CAUSEWAY.centerZ)).toBeGreaterThan(getGroundHeight(220, NORTH_CAUSEWAY.centerZ));
    expect(getGroundHeight(280, -200)).toBeCloseTo(KEY_SOL_BOUNDS.baseY, 3); // Key Sol Island
    expect(getGroundHeight(SOUTH_PIER.startX, SOUTH_PIER.centerZ)).toBeCloseTo(BOARDWALK_HEIGHT, 3); // Pier ramp flush with boardwalk
    expect(getGroundHeight(240, SOUTH_PIER.centerZ)).toBeCloseTo(SOUTH_PIER.deckY, 3); // South Pier deck

    // Sculpted rolling beach dunes rise naturally above the boardwalk and curve into the surf
    const duneHeights = [-80, -20, 40, 100].map((z) => getBeachHeight(177, z));
    expect(Math.max(...duneHeights)).toBeGreaterThan(0.5);
    expect(Math.max(...duneHeights) - Math.min(...duneHeights)).toBeGreaterThan(0.2);

    // Curved scalloped shoreline varies organically along Z and slopes cleanly below 0 offshore
    const shoreVals = [-120, -40, 40, 120].map((z) => getShorelineX(z));
    expect(Math.max(...shoreVals) - Math.min(...shoreVals)).toBeGreaterThan(6);
    expect(getGroundHeight(getShorelineX(0) + 6, 0)).toBeLessThan(-0.3);

    // Real-world mainland terrain variance: level along Ocean Drive & enterable pads, rising into rolling hills inland!
    expect(getTerrainHeight(140, 0)).toBe(0);
    expect(getTerrainHeight(25, -62)).toBe(0); // Enterable Club Neon pad stays smoothly level
    const urbanSamples = [-340, -240, -155, -70].flatMap((ux) =>
      [-280, -160, -50, 40].map((uz) => getTerrainHeight(ux, uz)),
    );
    expect(Math.max(...urbanSamples)).toBeGreaterThan(1.5); // Rolling urban hills in Downtown/Wynwood/Coral Heights
    expect(Math.max(...urbanSamples) - Math.min(...urbanSamples)).toBeGreaterThan(1.2);
    expect(getTerrainHeight(-470, -470)).toBeGreaterThan(4.0); // Sunset Hills panoramic ridge!
    expect(getTerrainHeight(-110, -470)).toBeGreaterThan(2.5); // North Bay Highlands coastal bluff!
    // Sidewalks remain cleanly +SIDEWALK_HEIGHT above the rolling terrain elevation at the same spot
    const hillSidewalkY = getGroundHeight(-450, -450);
    expect(hillSidewalkY - getTerrainHeight(-450, -450)).toBeCloseTo(SIDEWALK_HEIGHT, 3);
    // Grove Botanical Park arched footbridge elevates the player cleanly over the pond crest!
    const pondGroundY = getTerrainHeight(GROVE_BRIDGE.centerX, GROVE_BRIDGE.centerZ) + SIDEWALK_HEIGHT;
    const bridgeCrestY = getGroundHeight(GROVE_BRIDGE.centerX, GROVE_BRIDGE.centerZ);
    expect(bridgeCrestY - pondGroundY).toBeGreaterThan(1.3);
    expect(getGroundHeight(GROVE_BRIDGE.centerX - GROVE_BRIDGE.halfSpanX, GROVE_BRIDGE.centerZ)).toBeLessThan(bridgeCrestY);
  });

  it('classifies water boundaries accurately while keeping piers, twin causeways, islands, port, and marina docks dry', () => {
    expect(isDeepWater(140, 0)).toBe(false); // Ocean Drive
    expect(isDeepWater(240, SOUTH_PIER.centerZ)).toBe(false); // On South Pier
    expect(isDeepWater(200, CAUSEWAY.centerZ)).toBe(false); // On Key Sol Causeway bridge
    expect(isDeepWater(200, NORTH_CAUSEWAY.centerZ)).toBe(false); // On North Bay Causeway bridge
    expect(isDeepWater(ISLAND_LINK_BRIDGE.centerX, -292)).toBe(false); // On Island Link Bridge
    expect(isDeepWater(300, -200)).toBe(false); // On Key Sol
    expect(isDeepWater(326, -384)).toBe(false); // On Starlight Key
    expect(isDeepWater(534, -200)).toBe(false); // On Emerald Cay
    expect(isDeepWater(403, EMERALD_CAUSEWAY.centerZ)).toBe(false); // On Emerald Causeway bridge
    expect(isDeepWater(534, -380)).toBe(false); // On Pelican Reef Lighthouse Cay
    expect(isDeepWater(432, PELICAN_CAUSEWAY.centerZ)).toBe(false); // On Pelican Causeway bridge
    expect(isDeepWater(PELICAN_EMERALD_BRIDGE.centerX, -292)).toBe(false); // On Pelican-Emerald Link Bridge
    expect(isDeepWater(-860, -380)).toBe(false); // On Sol Coast Airfield runway
    expect(isDeepWater(-470, 258)).toBe(false); // On Port Sol Cargo Terminal
    expect(isDeepWater(-75, 220)).toBe(false); // Marina dock
    expect(isDeepWater(310, 40)).toBe(true); // Open Atlantic Ocean
    expect(isDeepWater(200, -230)).toBe(true); // North Bay water beside causeway

    expect(getGroundHeight(200, NORTH_CAUSEWAY.centerZ)).toBeGreaterThan(4.0);
    expect(getGroundHeight(403, EMERALD_CAUSEWAY.centerZ)).toBeGreaterThan(4.0);
    expect(getGroundHeight(ISLAND_LINK_BRIDGE.centerX, -292)).toBeGreaterThan(3.0);
    expect(getGroundHeight(326, -384)).toBeCloseTo(STARLIGHT_KEY_BOUNDS.baseY, 3);
    expect(getGroundHeight(534, -200)).toBeCloseTo(EMERALD_CAY_BOUNDS.baseY, 3);
    expect(getGroundHeight(534, -380)).toBeCloseTo(PELICAN_CAY_BOUNDS.baseY, 3);
    expect(getGroundHeight(432, PELICAN_CAUSEWAY.centerZ)).toBeGreaterThan(4.0);
    expect(getGroundHeight(PELICAN_EMERALD_BRIDGE.centerX, -292)).toBeGreaterThan(3.5);
    expect(getGroundHeight(-860, -380)).toBeCloseTo(AIRFIELD_BOUNDS.baseY, 3);
    expect(getGroundHeight(-470, 240)).toBeCloseTo(PORT_SOL_BOUNDS.baseY, 3);

    // Stunt ramps live only in dedicated off-road venues — never on drivable roads.
    // Every remaining ramp still provides smooth upward lift from entry to launch lip.
    expect(STUNT_RAMPS.length).toBeGreaterThanOrEqual(3);
    const roadBlueprint = createCityBlueprint();
    for (const r of STUNT_RAMPS) {
      expect(getStuntRampLift(r.x, r.z)).toBeGreaterThan(0.8);
      expect(isPointOnRoad(r.x, r.z, roadBlueprint.roads), `stunt ramp ${r.id} must not sit on a road`).toBe(false);
    }
    // No road surface anywhere is lifted by a stunt ramp or pitched like a cliff:
    // sample every road segment and bound the grade between 4m-spaced points.
    let maxRoadGrade = 0;
    let maxRoadLift = 0;
    for (const rd of roadBlueprint.roads) {
      const len = Math.hypot(rd.x2 - rd.x1, rd.z2 - rd.z1);
      const steps = Math.max(1, Math.round(len / 4));
      let prevY: number | null = null;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = rd.x1 + (rd.x2 - rd.x1) * t;
        const z = rd.z1 + (rd.z2 - rd.z1) * t;
        const y = getTerrainHeight(x, z);
        if (prevY !== null) maxRoadGrade = Math.max(maxRoadGrade, Math.abs(y - prevY) / (len / steps));
        prevY = y;
        maxRoadLift = Math.max(maxRoadLift, getStuntRampLift(x, z));
      }
    }
    expect(maxRoadLift, 'no stunt-ramp lift anywhere on drivable roads').toBeLessThan(0.05);
    expect(maxRoadGrade, 'max road grade stays a sane street grade, not a cliff').toBeLessThan(0.12);
  });

  it('maps all 21 coastal districts accurately', () => {
    expect(getDistrictAt(140, 20).id).toBe('ocean-drive');
    expect(getDistrictAt(185, 20).id).toBe('sol-beach');
    expect(getDistrictAt(260, SOUTH_PIER.centerZ).id).toBe('south-pier');
    expect(getDistrictAt(25, 25).id).toBe('palm-plaza');
    expect(getDistrictAt(-20, -40).id).toBe('neon-strip');
    expect(getDistrictAt(-190, -50).id).toBe('downtown-biscayne');
    expect(getDistrictAt(300, -200).id).toBe('key-sol');
    expect(getDistrictAt(326, -384).id).toBe('starlight-key');
    expect(getDistrictAt(534, -200).id).toBe('emerald-cay');
    expect(getDistrictAt(534, -380).id).toBe('pelican-cay');
    expect(getDistrictAt(-860, -380).id).toBe('sol-airfield');
    expect(getDistrictAt(-240, -155).id).toBe('midtown-medical');
    expect(getDistrictAt(-470, 258).id).toBe('port-sol');
    expect(getDistrictAt(-680, -200).id).toBe('everglade-edge');
    expect(getDistrictAt(-155, -695).id).toBe('bayview-heights');
    expect(getDistrictAt(0, 180).id).toBe('marina-cove');
    expect(getDistrictAt(-160, -290).id).toBe('wynwood-arts');
    expect(getDistrictAt(-335, 25).id).toBe('coral-heights');
    expect(getDistrictAt(90, -290).id).toBe('north-beach');
    expect(getDistrictAt(-470, -420).id).toBe('sunset-hills');
    expect(getDistrictAt(-470, -40).id).toBe('coconut-grove');
    expect(getDistrictAt(-110, -470).id).toBe('north-highlands');
    // North-plains suburban town halves (split by the boulevard at z=-1080)
    expect(getDistrictAt(-200, -1200).id).toBe('palmetto-estates');
    expect(getDistrictAt(-300, -990).id).toBe('sunset-village');
    // Islands own footprint + near-shore water, not the whole open ocean
    expect(getDistrictAt(300, -470).id).toBe('starlight-key');
    expect(getDistrictAt(300, -545).id).not.toBe('starlight-key');
    expect(getDistrictAt(300, -545).id).not.toBe('key-sol');
    // Causeway decks still belong to their island
    expect(getDistrictAt(200, -200).id).toBe('key-sol');
    expect(getDistrictAt(200, -380).id).toBe('starlight-key');
  });

  it('downtown skyscrapers reach Miami supertall heights in varied tiers', () => {
    const downtown = blueprint.buildings.filter(
      (b) => b.style === 'skyscraper' && getDistrictAt(b.x, b.z).id === 'downtown-biscayne',
    );
    expect(downtown.length).toBeGreaterThan(10);
    const heights = downtown.map((b) => b.height).sort((a, b2) => a - b2);
    // Panorama-Tower-scale mega cluster exists at the core (real Miami max ~265m)
    expect(heights[heights.length - 1]).toBeGreaterThanOrEqual(240);
    expect(heights[heights.length - 1]).toBeLessThanOrEqual(270);
    // Several supertalls plus a tall median — not a flat uniform band
    expect(heights.filter((h) => h >= 165).length).toBeGreaterThanOrEqual(3);
    expect(heights[Math.floor(heights.length / 2)]).toBeGreaterThan(80);
    expect(heights[0]).toBeGreaterThan(45);
  });

  it('places every mission giver off road asphalt on dry, obstacle-free sidewalks/plazas or inside real venues', () => {
    // Same per-point predicate as a per-collider expect loop, aggregated so the
    // mission×collider cross-product stays fast (one assertion per point).
    const clearOfColliders = (x: number, z: number) =>
      !blueprint.colliders.some((box) => resolveCircleAABB(x, z, 1.0, box).hit);
    for (const m of MISSIONS) {
      expect(isDeepWater(m.startX, m.startZ), `mission ${m.id} start in water`).toBe(false);
      expect(
        isPointOnRoad(m.startX, m.startZ, blueprint.roads),
        `mission ${m.id} giver (${m.giver.name}) should NOT stand on road asphalt (${m.startX}, ${m.startZ})`,
      ).toBe(false);
      if (m.giver.indoorVenueId) {
        const venue = INTERIORS.find((v) => v.id === m.giver.indoorVenueId);
        expect(venue, `mission ${m.id} indoor venue ${m.giver.indoorVenueId} exists`).toBeDefined();
        expect(
          venue!.npcs.some((n) => n.id === m.giver.npcId),
          `mission ${m.id} indoor NPC ${m.giver.npcId} exists in ${venue!.id}`,
        ).toBe(true);
      }
      expect(clearOfColliders(m.startX, m.startZ), `mission ${m.id} start inside collider`).toBe(true);
      for (const step of m.steps) {
        expect(isDeepWater(step.x, step.z), `mission ${m.id} step "${step.label}" in water`).toBe(false);
        expect(clearOfColliders(step.x, step.z), `mission ${m.id} step "${step.label}" inside collider`).toBe(true);
      }
    }
  });

  it('bolts all 21 enterable storefronts flush onto real building facades with dry sidewalk access and 3+ connected rooms', () => {
    expect(INTERIORS.length).toBeGreaterThanOrEqual(21);
    for (const venue of INTERIORS) {
      // Sidewalk doorway is on dry land and clear of building colliders
      expect(isDeepWater(venue.entranceX, venue.entranceZ), `${venue.id} entrance in water`).toBe(false);
      for (const box of blueprint.colliders) {
        expect(
          resolveCircleAABB(venue.entranceX, venue.entranceZ, 0.8, box).hit,
          `${venue.id} entrance overlapping building collider`,
        ).toBe(false);
      }
      for (const obb of blueprint.propObbs) {
        expect(
          resolveCircleOBB(venue.entranceX, venue.entranceZ, 0.45, obb).hit,
          `${venue.id} entrance overlapping outdoor prop OBB at (${obb.cx.toFixed(1)}, ${obb.cz.toFixed(1)})`,
        ).toBe(false);
      }

      // Storefront wall must be bolted flush against an ACTUAL city building (never an open courtyard gap!)
      const sf = venue.storefront;
      const attachedBuilding = blueprint.buildings.find((b) => {
        const edgeX = sf.facingSignX === 1 ? b.collider.maxX : b.collider.minX;
        return (
          Math.abs(edgeX - sf.wallX) < 0.35 &&
          sf.centerZ > b.collider.minZ + 3 &&
          sf.centerZ < b.collider.maxZ - 3
        );
      });
      expect(attachedBuilding, `${venue.id} storefront must sit flush on a real building facade`).toBeDefined();

      // Every room across every floor of the unified 3D venue (including exterior walls & balconies) must stay strictly off every street & on a flat terrain pad!
      const lightsPerFloor = new Map<number, number>();
      for (const room of venue.rooms) {
        const fl = room.floor ?? 0;
        const rw = room.maxX - room.minX;
        const rd = room.maxZ - room.minZ;
        const roomLightCount = Math.max(rw, rd) > 12 ? 2 : 1;
        lightsPerFloor.set(fl, (lightsPerFloor.get(fl) ?? 0) + roomLightCount);
        for (const [lx, lz] of [
          [room.minX - 1.2, room.minZ - 1.2],
          [room.maxX + 1.2, room.minZ - 1.2],
          [room.minX - 1.2, room.maxZ + 1.2],
          [room.maxX + 1.2, room.maxZ + 1.2],
        ]) {
          const wp = interiorLocalToWorld(venue, lx, INTERIOR_ORIGIN_Y, lz, 0);
          expect(
            isOnRoad(wp.x, wp.z),
            `${venue.id} room "${room.id}" corner (${wp.x.toFixed(1)}, ${wp.z.toFixed(1)}) must not protrude onto a road`,
          ).toBe(false);
          expect(
            getTerrainHeight(wp.x, wp.z),
            `${venue.id} room "${room.id}" corner (${wp.x.toFixed(1)}, ${wp.z.toFixed(1)}) must sit on a level pad`,
          ).toBe(0);
        }
      }
      for (const [fl, count] of lightsPerFloor) {
        expect(count, `${venue.id} floor ${fl} lights must fit inside 8-light pool without swapping`).toBeLessThanOrEqual(8);
      }

      // Multi-room architecture: at least 3 distinct rooms, 2+ connecting doorways, rich 3D props, and 4+ NPCs
      expect(venue.rooms.length, `${venue.id} multi-room count`).toBeGreaterThanOrEqual(3);
      expect(venue.doorways.length, `${venue.id} doorways`).toBeGreaterThanOrEqual(2);
      expect(venue.props.length, `${venue.id} 3D props`).toBeGreaterThanOrEqual(25);
      expect(venue.npcs.length, `${venue.id} NPCs`).toBeGreaterThanOrEqual(4);
    }
    // Modern tight OBB colliders cover every outdoor palm, lamp, bollard, hydrant, bench, planter, café, terrace, bike rack, shelter & meter!
    expect(blueprint.propObbs.length).toBeGreaterThanOrEqual(550);
    // Real urban streetscape coverage: dense streetlights, green bike lanes, curbside parking bays, restaurant terraces, bike racks & bus shelters!
    expect(blueprint.streetLights.length).toBeGreaterThanOrEqual(450);
    expect(blueprint.bikeLanes.length).toBeGreaterThanOrEqual(40);
    expect(blueprint.parkingBays.length).toBeGreaterThanOrEqual(100);
    expect(blueprint.parkedLotCars.length).toBeGreaterThanOrEqual(25);
    expect(blueprint.terracePatios.length).toBeGreaterThanOrEqual(25);
    expect(blueprint.bikeRacks.length).toBeGreaterThanOrEqual(18);
    expect(blueprint.busShelters.length).toBeGreaterThanOrEqual(8);
    expect(blueprint.parkingMeters.length).toBeGreaterThanOrEqual(20);
    expect(blueprint.trashBins.length).toBeGreaterThanOrEqual(20);
    expect(blueprint.benches.length).toBeGreaterThanOrEqual(25);
    // Spot-check that mission starts & steps remain clear of outdoor prop OBBs too
    for (const m of MISSIONS) {
      for (const obb of blueprint.propObbs) {
        expect(
          resolveCircleOBB(m.startX, m.startZ, 0.5, obb).hit,
          `mission ${m.id} start overlapping outdoor prop OBB at (${obb.cx}, ${obb.cz})`,
        ).toBe(false);
      }
    }
  });

  it('builds metric-UV architectural building boxes with dedicated roof material groups, sloped crowns, hipped tile roofs, storefronts & rooftop mechanicals', () => {
    // 1. Metric UV box assigns walls (+X,-X,+Z,-Z) to materialIndex 0 and roof/bottom (+Y,-Y) to materialIndex 1
    const box = createMetricBuildingBox(24, 37, 12, 16, 29.6, 8);
    expect(box.groups.length).toBe(6);
    expect(box.groups[0].materialIndex).toBe(0); // +X wall
    expect(box.groups[1].materialIndex).toBe(0); // -X wall
    expect(box.groups[2].materialIndex).toBe(1); // +Y roof (never windows!)
    expect(box.groups[3].materialIndex).toBe(1); // -Y underside
    expect(box.groups[4].materialIndex).toBe(0); // +Z wall
    expect(box.groups[5].materialIndex).toBe(0); // -Z wall

    // Verify metric UVs: +X face width=12 -> maxU = 12/16 = 0.75; +Z face width=24 -> maxU = 24/16 = 1.5 (zero stretch!)
    const uv = box.attributes.uv;
    let maxUX = 0;
    for (let i = 0; i < 4; i++) maxUX = Math.max(maxUX, uv.getX(i));
    let maxUZ = 0;
    for (let i = 16; i < 20; i++) maxUZ = Math.max(maxUZ, uv.getX(i));
    expect(maxUX).toBeCloseTo(12 / 16, 4);
    expect(maxUZ).toBeCloseTo(24 / 16, 4);

    // 2. Slanted glass skyscraper crown & 4-slope overhanging Spanish barrel-tile hipped roof generate valid normals/UVs
    const slanted = createSlantedCrownGeometry(20, 10, 16, 16, 29.6, false);
    expect(slanted.groups.length).toBe(2);
    expect(slanted.groups[0].materialIndex).toBe(0);
    expect(slanted.groups[1].materialIndex).toBe(1);
    expect(slanted.attributes.normal.count).toBe(slanted.attributes.position.count);

    const hipped = createHippedTileRoofGeometry(22, 14, 3.4, 0.95, 4.2);
    expect(hipped.attributes.position.count).toBeGreaterThanOrEqual(16);
    expect(hipped.attributes.normal.count).toBe(hipped.attributes.position.count);

    // 3. Every building style has valid metric tile definitions & batched storefront/rooftop detail generators work
    for (const b of blueprint.buildings) {
      const m = FACADE_TILE_METRICS[b.style];
      expect(m.tileW).toBeGreaterThan(0);
      expect(m.tileH).toBeGreaterThan(0);
    }

    const trim: import('three').BufferGeometry[] = [];
    const dark: import('three').BufferGeometry[] = [];
    const canopy: import('three').BufferGeometry[] = [];
    const hvac: import('three').BufferGeometry[] = [];
    const railing: import('three').BufferGeometry[] = [];
    appendStreetLevelStorefrontDetails(22, 18, 3.8, trim, dark, canopy, false);
    // Ground-level storefront details must stay tightly within the building footprint (<= 0.5m relief, NO floating patios!)
    // and ground pilasters must anchor deep below y = 0 so sloped hills never expose floating bases!
    let minPilasterY = Infinity;
    for (const g of trim) {
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      expect(Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x))).toBeLessThanOrEqual(22 * 0.5 + 0.45);
      expect(Math.max(Math.abs(bb.min.z), Math.abs(bb.max.z))).toBeLessThanOrEqual(18 * 0.5 + 0.45);
      minPilasterY = Math.min(minPilasterY, bb.min.y);
    }
    expect(minPilasterY).toBeLessThanOrEqual(-3.0);

    // Hollow perimeter railing emits 4 distinct thin wall panels centered at (offsetX, centerY, offsetZ) (NO solid glass lids!)
    pushHollowPerimeterRailing(railing, 10, 8, 1.0, 0.1, 5.0, 3.0, -2.0);
    expect(railing.length).toBe(4);
    for (const rg of railing) {
      rg.computeBoundingBox();
      const bb = rg.boundingBox!;
      expect(bb.min.x).toBeGreaterThanOrEqual(3.0 - 5.01);
      expect(bb.max.x).toBeLessThanOrEqual(3.0 + 5.01);
      expect(bb.min.z).toBeGreaterThanOrEqual(-2.0 - 4.01);
      expect(bb.max.z).toBeLessThanOrEqual(-2.0 + 4.01);
    }

    appendRooftopParapetAndMechanicals(22, 18, 24, 7, trim, hvac, dark);
    expect(trim.length).toBeGreaterThan(10);
    expect(dark.length).toBeGreaterThan(8);
    expect(hvac.length).toBeGreaterThanOrEqual(2);
    for (const g of [...trim, ...dark, ...canopy, ...hvac, ...railing, box, slanted, hipped]) {
      g.dispose();
    }
  });

  it('validates all 20 modular 3D building kit GLBs for glTF integrity, deep hillside foundations, and zero floating ground patios', async () => {
    expect(BUILDING_KIT_KINDS.length).toBe(20);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const knownSemanticMats = new Set([
      'PBR_Plaster_Wall',
      'PBR_Plaster_Trim',
      'PBR_Accent_Trim',
      'PBR_Concrete_Base',
      'PBR_Concrete_Dark',
      'PBR_Brick_Wall',
      'PBR_Terracotta_Roof',
      'PBR_Marble_Trim',
      'PBR_Wood_Cedar',
      'Roof_Membrane',
      'Metal_Dark',
      'Metal_Hvac',
      'Glass_Window_Dark',
      'Glass_Window_Lit',
      'Glass_Window_CoolLit',
      'Glass_Storefront',
      'Glass_Balcony',
      'Pool_Water',
      'Neon_Accent',
      'PBR_Weathered_Stucco',
      'PBR_Corrugated_Metal',
      'PBR_Awning_Fabric',
      'PBR_Rust_Metal',
      'PBR_Shingle_Roof',
      'Glass_Window_Barred',
    ]);

    const decoder = new TextDecoder('ascii');
    for (const kind of BUILDING_KIT_KINDS) {
      const glbPath = path.resolve('public', 'assets', 'buildings', `${kind}.glb`);
      const buf = fs.readFileSync(glbPath);
      expect(buf.byteLength, `${kind}.glb must be non-empty`).toBeGreaterThan(1024);
      expect(decoder.decode(buf.subarray(0, 4)), `${kind}.glb valid glTF header`).toBe('glTF');
      const jsonChunkLen = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(12, true);
      const gltfJsonText = decoder.decode(buf.subarray(20, 20 + jsonChunkLen));
      expect(gltfJsonText.includes('KHR_materials_transmission'), `${kind}.glb must not use transmission`).toBe(false);

      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const gltf = await new Promise<import('three/examples/jsm/loaders/GLTFLoader.js').GLTF>((res, rej) =>
        loader.parse(ab, '', res, rej),
      );

      const rootNode = gltf.scene.children[0];
      expect(rootNode, `${kind}.glb root node`).toBeDefined();
      const nativeW = Number(rootNode.userData.nativeWidth);
      const nativeH = Number(rootNode.userData.nativeHeight);
      const nativeD = Number(rootNode.userData.nativeDepth);
      expect(nativeW, `${kind} nativeWidth`).toBeGreaterThanOrEqual(14);
      expect(nativeH, `${kind} nativeHeight`).toBeGreaterThanOrEqual(9);
      expect(nativeD, `${kind} nativeDepth`).toBeGreaterThanOrEqual(14);

      // Stacking metadata: ground + repeatable storeys + crown
      const groundH = Number(rootNode.userData.groundHeight);
      const storyH = Number(rootNode.userData.storyHeight);
      const crownH = Number(rootNode.userData.crownHeight);
      expect(groundH, `${kind} groundHeight`).toBeGreaterThanOrEqual(3.5);
      expect(storyH, `${kind} storyHeight`).toBeGreaterThanOrEqual(3);
      expect(crownH, `${kind} crownHeight`).toBeGreaterThan(0);

      gltf.scene.updateMatrixWorld(true);
      const variants = rootNode.children.filter((c) => c.userData.variantWidth !== undefined);
      expect(variants.length, `${kind} footprint variants`).toBeGreaterThanOrEqual(3);

      const v = new THREE.Vector3();
      for (const variant of variants) {
        const vName = `${kind} v${variant.userData.kitVariant}`;
        const halfW = Number(variant.userData.variantWidth) * 0.5;
        const halfD = Number(variant.userData.variantDepth) * 0.5;
        const segs = new Map(variant.children.map((c) => [String(c.userData.kitSegment), c]));
        for (const seg of ['ground', 'floor0', 'floor1', 'crown']) {
          expect(segs.has(seg), `${vName} has ${seg} segment`).toBe(true);
        }

        let minY = Infinity;
        let maxGroundOutX = 0;
        let maxGroundOutZ = 0;
        let meshCount = 0;
        segs.get('ground')!.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          meshCount++;
          const pos = obj.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            // Quantized positions are dequantized by the node transform, so check world space.
            v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
            expect(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z), `${vName} finite verts`).toBe(true);
            if (v.y < minY) minY = v.y;
            if (v.y >= -0.2 && v.y < 3.3) {
              maxGroundOutX = Math.max(maxGroundOutX, Math.abs(v.x) - halfW);
              maxGroundOutZ = Math.max(maxGroundOutZ, Math.abs(v.z) - halfD);
            }
          }
        });

        expect(meshCount, `${vName} multi-material ground mesh count`).toBeGreaterThanOrEqual(4);
        expect(minY, `${vName} hillside foundation depth <= -3.5m`).toBeLessThanOrEqual(-3.5);
        expect(maxGroundOutX, `${vName} zero floating ground protrusion X`).toBeLessThanOrEqual(0.35);
        expect(maxGroundOutZ, `${vName} zero floating ground protrusion Z`).toBeLessThanOrEqual(0.35);
      }

      let meshCount = 0;
      gltf.scene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        meshCount++;
        const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        const matName = (mat && 'name' in mat ? mat.name : '') || obj.name;
        expect(knownSemanticMats.has(matName), `${kind} unknown semantic material "${matName}"`).toBe(true);
      });
      expect(meshCount, `${kind} multi-material mesh count`).toBeGreaterThanOrEqual(8);
    }
  }, 60000);

  it('seals all 22 unified enterable buildings with watertight corners, clerestory step walls, zero room overlaps, and unified shell masking', () => {
    // Every unified enterable venue must hide its generic placeholder shell in cityBuilder
    expect(UNIFIED_VENUE_BUILDING_IDS.size).toBe(INTERIORS.length);
    for (const id of UNIFIED_VENUE_BUILDING_IDS) {
      expect(
        blueprint.buildings.some((b) => b.id === id),
        `UNIFIED_VENUE_BUILDING_IDS entry "${id}" must match a real blueprint building`,
      ).toBe(true);
    }

    for (const venue of INTERIORS) {
      const getH = (r: (typeof venue.rooms)[number]) =>
        venue.id === 'hotel-solaire' || (venue.id === 'airport-terminal' && (r.floor ?? 0) === 0)
          ? REAL_STORY_HEIGHT
          : r.height;

      // 1. Zero same-floor room overlaps (prevents broken corners, walled-off doors & z-fighting)
      for (let i = 0; i < venue.rooms.length; i++) {
        for (let j = i + 1; j < venue.rooms.length; j++) {
          const a = venue.rooms[i];
          const b = venue.rooms[j];
          if ((a.floor ?? 0) !== (b.floor ?? 0)) continue;
          const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
          const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
          expect(
            ox > 0.05 && oz > 0.05,
            `${venue.id} rooms "${a.id}" & "${b.id}" must not overlap on floor ${a.floor ?? 0}`,
          ).toBe(false);
        }
      }

      // 2. Every exterior corner column sits strictly outside every active room (zero interior protrusion)
      const cols = computeExteriorCornerColumns(venue.rooms, getH);
      expect(cols.length, `${venue.id} exterior corner columns`).toBeGreaterThanOrEqual(4);
      for (const col of cols) {
        const cx = col.x + col.qx * 0.1475;
        const cz = col.z + col.qz * 0.1475;
        const cMinX = cx - 0.145;
        const cMaxX = cx + 0.145;
        const cMinZ = cz - 0.145;
        const cMaxZ = cz + 0.145;
        for (const r of venue.rooms) {
          if ((r.floor ?? 0) !== col.floor) continue;
          if (getH(r) <= col.bottomY + 0.05) continue;
          const ox = Math.min(cMaxX, r.maxX) - Math.max(cMinX, r.minX);
          const oz = Math.min(cMaxZ, r.maxZ) - Math.max(cMinZ, r.minZ);
          expect(
            ox > 0.01 && oz > 0.01,
            `${venue.id} corner column (${col.x},${col.z}) q=(${col.qx},${col.qz}) must not intrude into "${r.id}"`,
          ).toBe(false);
        }
      }

      // 3. Every adjacent room height difference produces a clerestory exterior wall seal
      const clerestories = computeExteriorClerestorySpans(venue.rooms, getH);
      if (venue.id === 'biscayne-vault') {
        expect(clerestories.length).toBe(2);
        // Must also seal the upper teller-hall convex corner above boardroom at (-11, -2) y=[4.8, 5.8]
        expect(
          cols.some(
            (c) =>
              Math.abs(c.x - -11) < 0.05 &&
              Math.abs(c.z - -2) < 0.05 &&
              c.qx === -1 &&
              c.qz === -1 &&
              c.bottomY >= 4.7 &&
              c.topY >= 5.7,
          ),
        ).toBe(true);
      }
      for (const cl of clerestories) {
        expect(cl.topY - cl.bottomY).toBeGreaterThan(0.05);
        expect(cl.end - cl.start).toBeGreaterThan(0.05);
      }

      // 4. Every window keeps >= 0.45m clearance from its room corners so corners are never cut open
      for (const w of venue.windows ?? []) {
        const wFloor = w.floor ?? 0;
        const mid = (w.min + w.max) * 0.5;
        const owner = venue.rooms.find(
          (r) =>
            (r.floor ?? 0) === wFloor &&
            (w.axis === 'z'
              ? (Math.abs(w.coord - r.minZ) < 0.08 || Math.abs(w.coord - r.maxZ) < 0.08) && mid >= r.minX && mid <= r.maxX
              : (Math.abs(w.coord - r.minX) < 0.08 || Math.abs(w.coord - r.maxX) < 0.08) && mid >= r.minZ && mid <= r.maxZ),
        );
        expect(owner, `${venue.id} window must belong to a room wall`).toBeDefined();
        if (owner) {
          const rMin = w.axis === 'z' ? owner.minX : owner.minZ;
          const rMax = w.axis === 'z' ? owner.maxX : owner.maxZ;
          expect(w.min - rMin, `${venue.id} window start corner clearance`).toBeGreaterThanOrEqual(0.45);
          expect(rMax - w.max, `${venue.id} window end corner clearance`).toBeGreaterThanOrEqual(0.45);
        }
      }
    }
  });

  it('ships a valid 67-bone rigged Draco-compressed modern protagonist GLB', () => {
    const glbPath = path.resolve('public', 'assets', 'models', 'player_protagonist.glb');
    const buf = fs.readFileSync(glbPath);
    expect(buf.byteLength).toBeGreaterThan(50_000);
    expect(buf.byteLength).toBeLessThan(900_000);
    const decoder = new TextDecoder('ascii');
    expect(decoder.decode(buf.subarray(0, 4))).toBe('glTF');
    const jsonChunkLen = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(12, true);
    const gltf = JSON.parse(decoder.decode(buf.subarray(20, 20 + jsonChunkLen))) as {
      skins?: { joints: number[] }[];
      nodes?: { name?: string }[];
      extensionsUsed?: string[];
    };
    expect(gltf.extensionsUsed).toContain('KHR_draco_mesh_compression');
    expect(gltf.skins?.length).toBe(1);
    const jointNames = new Set((gltf.skins![0].joints ?? []).map((idx) => gltf.nodes?.[idx]?.name ?? ''));
    expect(jointNames.size).toBe(67);
    for (const bone of ['Hips', 'Spine2', 'Head', 'LeftForeArm', 'RightHand', 'LeftUpLeg', 'RightLeg']) {
      expect(jointNames.has(bone), `protagonist skeleton missing bone "${bone}"`).toBe(true);
    }
  });

  it('builds Sol Coast Executive Airport (KSLC) with an unobstructed Runway 18/36, landside-only traffic, bespoke aviation GLBs, and parked aircraft', () => {
    const rw = AIRFIELD_LAYOUT.runway;
    const tw = AIRFIELD_LAYOUT.taxiwayAlpha;

    // 1. ZERO AI traffic nodes on the active runway, taxiway, or airside apron (traffic stays strictly landside!)
    for (const node of blueprint.trafficNodes) {
      expect(
        node.x < AIRFIELD_LAYOUT.fenceX + 2,
        `traffic node ${node.id} (${node.x}, ${node.z}) must stay landside of airport perimeter fence`,
      ).toBe(false);
    }

    // 2. Runway 18/36 is 100% clear of buildings, props, stunt ramps, and deep water along its full 380m length!
    for (let z = rw.startZ; z <= rw.endZ; z += 15) {
      expect(isDeepWater(rw.centerX, z), `runway water at z=${z}`).toBe(false);
      expect(getGroundHeight(rw.centerX, z), `runway flat at z=${z}`).toBeCloseTo(AIRFIELD_BOUNDS.baseY, 3);
      for (const box of blueprint.colliders) {
        expect(resolveCircleAABB(rw.centerX, z, rw.width * 0.45, box).hit, `runway collider at z=${z}`).toBe(false);
      }
      for (const obb of blueprint.propObbs) {
        expect(resolveCircleOBB(rw.centerX, z, rw.width * 0.45, obb).hit, `runway prop at z=${z}`).toBe(false);
      }
    }
    for (const ramp of STUNT_RAMPS) {
      const onRunway =
        Math.abs(ramp.x - rw.centerX) <= rw.width * 0.5 + 4 && ramp.z >= rw.startZ - 20 && ramp.z <= rw.endZ + 20;
      expect(onRunway, `stunt ramp ${ramp.id} must not obstruct active Runway 18/36`).toBe(false);
    }

    // 3. Parallel Taxiway Alpha is clear of colliders and aircraft
    for (let z = tw.startZ; z <= tw.endZ; z += 20) {
      expect(isDeepWater(tw.centerX, z)).toBe(false);
      for (const box of blueprint.colliders) {
        expect(resolveCircleAABB(tw.centerX, z, tw.width * 0.4, box).hit, `taxiway collider at z=${z}`).toBe(false);
      }
      for (const obb of blueprint.propObbs) {
        expect(resolveCircleOBB(tw.centerX, z, tw.width * 0.35, obb).hit, `taxiway prop at z=${z}`).toBe(false);
      }
    }

    // 4. All 4 aviation landmark buildings exist and are protected from generic slum building kits
    for (const id of AIRPORT_LANDMARK_BUILDING_IDS) {
      expect(blueprint.buildings.some((b) => b.id === id), `airport landmark "${id}" exists`).toBe(true);
    }

    // 5. All 18 bespoke Draco-compressed aviation & major-terminal GLBs ship cleanly on disk
    const decoder = new TextDecoder('ascii');
    for (const name of [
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
      'airport_checkin_desk',
      'airport_tsa_scanner',
      'airport_metal_detector',
      'airport_baggage_carousel',
      'airport_gate_seating',
      'airport_gate_podium',
      'airport_fids_board',
      'airport_stanchion',
    ]) {
      const glbPath = path.resolve('public', 'assets', 'props', `${name}.glb`);
      const buf = fs.readFileSync(glbPath);
      expect(buf.byteLength, `${name}.glb non-empty`).toBeGreaterThan(2_000);
      expect(decoder.decode(buf.subarray(0, 4)), `${name}.glb glTF magic`).toBe('glTF');
    }

    // 6. Expansive 2-Floor Walkable International Terminal (airport-terminal) with Food Court, Coffee, Newsstand & 40+ bustling NPCs
    const terminal = INTERIORS.find((v) => v.id === 'airport-terminal');
    expect(terminal, 'walkable airport-terminal exists').toBeDefined();
    expect(terminal!.rooms.length).toBe(8);
    expect(terminal!.elevators?.length).toBe(2);
    expect(terminal!.npcs.length).toBeGreaterThanOrEqual(40);
    expect(terminal!.props.some((p) => p.kind === 'airport_food_kiosk')).toBe(true);
    expect(terminal!.props.some((p) => p.kind === 'airport_coffee_bar')).toBe(true);
    expect(terminal!.props.some((p) => p.kind === 'airport_newsstand_rack')).toBe(true);
    expect(terminal!.props.some((p) => p.kind === 'airport_foodcourt_table')).toBe(true);
    expect(terminal!.npcs.some((n) => n.carryLuggage)).toBe(true);
    expect(terminal!.npcs.some((n) => n.queueLoop)).toBe(true);
    // Random airport passengers must suppress floating nameplates (only uniformed staff show nameplates!)
    const passengers = terminal!.npcs.filter((n) => !n.uniform);
    expect(passengers.length).toBeGreaterThanOrEqual(25);
    expect(passengers.every((n) => n.hideNameplate === true)).toBe(true);
    const staff = terminal!.npcs.filter((n) => Boolean(n.uniform));
    expect(staff.length).toBeGreaterThanOrEqual(15);
    expect(staff.every((n) => !n.hideNameplate)).toBe(true);
    expect(AIRFIELD_LAYOUT.commercialGates.length).toBe(3);
  });

  it('runs a staggered event-driven airport simulation with active vs. standby carousel periods and end-to-end bag flow', () => {
    // 1. At t=0: Carousel 1 (Gate A2) is actively delivering bags while Carousel 2 (Gate A1) is STOPPED/STANDBY!
    const s0 = evaluateAirportSimulation(0);
    expect(s0.gates.length).toBe(3);
    expect(s0.simClockStr).toMatch(/^\d{2}:\d{2}$/);
    expect(s0.arrivalsBoard.length).toBe(8);
    expect(s0.departuresBoard.length).toBe(8);
    // Live FIDS rows match actual physical gate operations at t=0:
    expect(s0.arrivalsBoard.find((r) => r.gate === 'A1' && r.isLiveGate)?.status).toBe('DEPLANING');
    expect(s0.arrivalsBoard.find((r) => r.gate === 'A2' && r.isLiveGate)?.status).toBe('BAGS AT BELT 1');
    expect(s0.departuresBoard.find((r) => r.gate === 'B1' && r.isLiveGate)?.status).toMatch(/BOARDING|FINAL CALL/);
    expect(s0.gates[0].podiumDisplay.statusLabel).toBe('DEPLANING');
    expect(s0.gates[2].podiumDisplay.statusLabel).toMatch(/NOW BOARDING|FINAL CALL/);
    expect(GATE_SCHEDULES[0].cycleDurationSec).not.toBe(GATE_SCHEDULES[1].cycleDurationSec);
    expect(GATE_SCHEDULES[1].cycleDurationSec).not.toBe(GATE_SCHEDULES[2].cycleDurationSec);

    const c1At0 = s0.carousels[0];
    const c2At0 = s0.carousels[1];
    expect(c1At0.phase).toBe('CAROUSEL_DELIVERY');
    expect(c1At0.carouselRunning).toBe(true);
    expect(c1At0.beaconActive).toBe(true);
    expect(c1At0.beltSpeed).toBeGreaterThan(0.5);

    expect(c2At0.phase).toBe('ARRIVAL_DEPLANING');
    expect(c2At0.carouselRunning).toBe(false);
    expect(c2At0.beaconActive).toBe(false);
    expect(c2At0.beltSpeed).toBe(0);
    expect(c2At0.beltLoaderMode).toBe('UNLOADING');
    expect(c2At0.jetbridgeFlow).toBe('DEPLANING');
    expect(s0.gates[2].phase).toBe('DEPARTURE_BOARDING');
    expect(s0.gates[2].jetbridgeFlow).toBe('BOARDING');

    // 2. Over a full 260s window sampled every 1s:
    //    - Both carousels experience BOTH genuine quiet/stopped periods AND active delivery periods
    //    - Belt cumulative distance is strictly non-decreasing and completely frozen whenever beltSpeed === 0
    //    - Every bag on Carousel 1 passes cleanly through the full end-to-end aircraft -> carousel -> exit lifecycle!
    let c1SawIdle = false;
    let c1SawActive = false;
    let c2SawIdle = false;
    let c2SawActive = false;
    let prevDist1 = c1At0.beltDistanceM;
    let prevDist2 = c2At0.beltDistanceM;
    const bag0Stages = new Set<FlightBagStage>();

    for (let t = 1; t <= 260; t += 1) {
      const snap = evaluateAirportSimulation(t);
      const [g1, g2] = snap.carousels;
      expect(Number.isFinite(g1.beltDistanceM)).toBe(true);
      expect(Number.isFinite(g2.beltDistanceM)).toBe(true);
      expect(g1.beltDistanceM).toBeGreaterThanOrEqual(prevDist1 - 1e-6);
      expect(g2.beltDistanceM).toBeGreaterThanOrEqual(prevDist2 - 1e-6);
      if (!g1.carouselRunning) expect(g1.beltSpeed).toBe(0);
      if (!g2.carouselRunning) expect(g2.beltSpeed).toBe(0);
      prevDist1 = g1.beltDistanceM;
      prevDist2 = g2.beltDistanceM;

      if (g1.carouselRunning) c1SawActive = true;
      else c1SawIdle = true;
      if (g2.carouselRunning) c2SawActive = true;
      else c2SawIdle = true;

      expect(g1.bags.length).toBe(BAGS_PER_FLIGHT);
      bag0Stages.add(g1.bags[0].stage);
    }

    expect(c1SawIdle).toBe(true);
    expect(c1SawActive).toBe(true);
    expect(c2SawIdle).toBe(true);
    expect(c2SawActive).toBe(true);
    for (const reqStage of [
      'IN_AIRCRAFT',
      'ON_BELT_LOADER',
      'ON_CART',
      'HANDLER_LIFTING',
      'BACK_BELT',
      'FEEDER_BELT',
      'OVAL_BELT',
      'PASSENGER_CLAIMING',
      'PASSENGER_EXITING',
      'EXITED',
    ] as const) {
      expect(bag0Stages.has(reqStage), `bag reached ${reqStage}`).toBe(true);
    }

    // 3. Over a full cycle, Gate B1 experiences taxi-in, docked, pushback, away, and all boarding sub-phases!
    const b1Motions = new Set<string>();
    const b1BoardingPhases = new Set<string>();
    for (let t = 0; t <= 240; t += 2) {
      const snap = evaluateAirportSimulation(t);
      b1Motions.add(snap.gates[2].aircraftMotion);
      b1BoardingPhases.add(snap.gates[2].boardingSubPhase);
    }
    for (const m of ['AWAY', 'TAXIING_IN', 'DOCKED', 'PUSHING_BACK']) {
      expect(b1Motions.has(m), `Gate B1 aircraft reached ${m}`).toBe(true);
    }
    for (const bp of ['ZONES_1_2', 'MAIN_CABIN', 'FINAL_CALL', 'GATE_CLOSED']) {
      expect(b1BoardingPhases.has(bp), `Gate B1 reached ${bp}`).toBe(true);
    }

    // 4. Solid baggage conveyor belt colliders (both indoors & outdoors) + bespoke airport ramp worker,
    //    25 distinct rigged kid GLBs and 40 distinct additional adult GLBs!
    const kidFiles = Array.from({ length: 25 }, (_, i) => `kid_${String(i + 1).padStart(2, '0')}.glb`);
    const adultFiles = Array.from({ length: 40 }, (_, i) => `adult_${String(i + 1).padStart(2, '0')}.glb`);
    const modelHashes = new Set<string>();
    for (const modelFile of ['staff_ramp_worker_m.glb', ...kidFiles, ...adultFiles]) {
      const mRaw = fs.readFileSync(path.resolve(__dirname, '../public/assets/models', modelFile));
      expect(mRaw.byteLength, `${modelFile} non-empty`).toBeGreaterThan(100_000);
      expect(new TextDecoder().decode(mRaw.subarray(0, 4))).toBe('glTF');
      // Every kid/adult file is byte-distinct (genuinely different outfit/hair/build, not a copy).
      let hash = 0x811c9dc5;
      for (let bi = 0; bi < mRaw.byteLength; bi += 97) {
        hash = Math.imul(hash ^ mRaw[bi], 0x01000193) >>> 0;
      }
      const hashKey = `${mRaw.byteLength}:${hash}`;
      expect(modelHashes.has(hashKey), `${modelFile} is distinct`).toBe(false);
      modelHashes.add(hashKey);
      // Rigged: glTF JSON chunk declares a skin and the shared Mixamo bone names.
      const jsonLen = mRaw[12] | (mRaw[13] << 8) | (mRaw[14] << 16) | (mRaw[15] << 24);
      const gltfJson = JSON.parse(new TextDecoder().decode(mRaw.subarray(20, 20 + jsonLen))) as {
        skins?: unknown[];
        nodes?: { name?: string }[];
        materials?: { name?: string }[];
        meshes?: { name?: string; primitives?: { material?: number; attributes?: { POSITION?: number } }[] }[];
        accessors?: { min?: number[]; max?: number[] }[];
      };
      expect(gltfJson.skins?.length ?? 0, `${modelFile} is skinned`).toBeGreaterThan(0);
      const nodeNames = new Set((gltfJson.nodes ?? []).map((n) => n.name));
      for (const bone of ['Hips', 'Head', 'LeftArm', 'RightArm', 'LeftLeg', 'RightLeg']) {
        expect(nodeNames.has(bone), `${modelFile} has ${bone} bone`).toBe(true);
      }
      // Complete-body coverage: garment meshes (not the bare body/head) must span both
      // the waist band and the thigh band — catches legless men (thighs only in
      // Outfit_Bottom) and bare-midriff gaps (abdomen only in Outfit_Top).
      if (modelFile !== 'staff_ramp_worker_m.glb') {
        const garmentBands: [number, number][] = [];
        for (const mesh of gltfJson.meshes ?? []) {
          if (['Wolf3D_Body', 'Wolf3D_Head', 'EyeLeft', 'EyeRight', 'Wolf3D_Teeth'].includes(mesh.name ?? '')) continue;
          const prim = mesh.primitives?.[0];
          const matName = prim?.material !== undefined ? gltfJson.materials?.[prim.material]?.name : undefined;
          if (matName === 'Wolf3D_Eye' || matName === 'Wolf3D_Skin' || matName === 'Wolf3D_Teeth') continue;
          const acc = prim?.attributes?.POSITION !== undefined ? gltfJson.accessors?.[prim.attributes.POSITION] : undefined;
          if (acc?.min && acc?.max) garmentBands.push([acc.min[1], acc.max[1]]);
        }
        const hitsBand = (lo: number, hi: number) => garmentBands.some(([a, b]) => a <= hi && b >= lo);
        expect(hitsBand(0.85, 1.05), `${modelFile} garments cover the waist band`).toBe(true);
        expect(hitsBand(0.6, 0.8), `${modelFile} garments cover the thigh band`).toBe(true);
      }
    }
    expect(kidFiles.length).toBe(25);
    expect(adultFiles.length).toBe(40);
    expect(KID_MODEL_FILES).toEqual(kidFiles);
    expect(EXTRA_ADULT_MODEL_FILES).toEqual(adultFiles);
    expect(KID_BASE_SCALES.length).toBe(25);
    expect(Math.min(...KID_BASE_SCALES)).toBeGreaterThanOrEqual(0.5);
    expect(Math.max(...KID_BASE_SCALES)).toBeLessThanOrEqual(0.8);

    const terminal = INTERIORS.find((v) => v.id === 'airport-terminal')!;
    // Indoor Carousel 1 & Carousel 2 floor-level feeder conveyors block walking through!
    for (const [fx, fz] of [[26.36, -25.0], [46.36, -25.0]] as const) {
      const blocked = terminal.colliders.some(
        (c) => (c.floor ?? 0) === 0 && resolveCircleAABB(fx, fz, 0.42, c).hit,
      );
      expect(blocked, `indoor feeder (${fx}, ${fz}) is solid`).toBe(true);
    }
    // Outdoor Bay 1 & Bay 2 back-of-house sortation conveyor belts block walking through!
    const bpWorld = createCityBlueprint();
    for (const [bx, bz] of [[-834.0, -506.36], [-834.0, -526.36]] as const) {
      const blocked = bpWorld.colliders.some((c) => resolveCircleAABB(bx, bz, 0.42, c).hit);
      expect(blocked, `outdoor sortation belt (${bx}, ${bz}) is solid`).toBe(true);
    }

    // 5. Level 2 TSA Security Checkpoint & Dedicated International Terminal Passport Control:
    //    all bespoke TSA, Passport Control, Stroller, Luggage Pile & Rope Barrier GLBs exist,
    //    all 6 direct US cities from Miami appear live on the Departures FIDS Board & BOOKABLE_FLIGHTS,
    //    and solid barriers/ropes block bypassing both TSA and International Passport Control!
    const propsDir = path.resolve(__dirname, '../public/assets/props');
    for (const tsaGlb of [
      'airport_body_scanner.glb',
      'airport_tsa_tdc_podium.glb',
      'airport_tsa_tray.glb',
      'airport_tsa_bench.glb',
      'airport_baby_stroller.glb',
      'airport_luggage_pile.glb',
      'airport_passport_booth.glb',
      'airport_queue_barrier.glb',
    ]) {
      const raw = fs.readFileSync(path.resolve(propsDir, tsaGlb));
      expect(raw.byteLength, `${tsaGlb} non-empty`).toBeGreaterThan(2000);
      expect(new TextDecoder().decode(raw.subarray(0, 4))).toBe('glTF');
    }
    expect(terminal.props.filter((p) => p.kind === 'airport_body_scanner').length).toBe(2);
    expect(terminal.props.filter((p) => p.kind === 'airport_metal_detector').length).toBe(2);
    expect(terminal.props.filter((p) => p.kind === 'airport_tsa_tdc_podium').length).toBe(2);
    expect(terminal.props.filter((p) => p.kind === 'airport_tsa_bench').length).toBe(4);
    expect(terminal.props.filter((p) => p.kind === 'airport_passport_booth').length).toBe(3);
    expect(terminal.props.filter((p) => p.kind === 'airport_luggage_pile').length).toBeGreaterThanOrEqual(6);

    // Every direct US city accessible from Miami is BOTH bookable AND live on the Departures FIDS Board!
    const depCities = new Set(s0.departuresBoard.map((r) => r.city));
    for (const usCity of [
      'ATLANTA ATL',
      'NEW YORK JFK',
      'CHICAGO ORD',
      'LOS ANGELES LAX',
      'DALLAS DFW',
      'BOSTON BOS',
    ]) {
      expect(depCities.has(usCity), `${usCity} listed live on Departures FIDS board`).toBe(true);
      expect(
        BOOKABLE_FLIGHTS.some((f) => f.destination === usCity && !f.isInternational),
        `${usCity} bookable at 1F Ticketing`,
      ).toBe(true);
    }
    expect(BOOKABLE_FLIGHTS.some((f) => f.isInternational && f.gate === 'B1')).toBe(true);

    // Frosted glass security barriers, retractable rope corrals & Cross-Pier International sterile glass are solid!
    for (const [bx, bz] of [
      [-28.0, 3.5],
      [-13.5, 3.5],
      [0.0, 3.5],
      [13.5, 3.5],
      [28.0, 3.5],
      [-14.0, 12.0], // Serpentine rope corral row
      [0.0, 7.22],   // Center Police boarding-pass rope gate
      [0.0, -39.0],  // Cross-pier International sterile glass wall
    ] as const) {
      const blocked = terminal.colliders.some(
        (c) => (c.floor ?? 0) === 1 && resolveCircleAABB(bx, bz, 0.42, c).hit,
      );
      expect(blocked, `Floor 1 security/rope/border barrier at (${bx}, ${bz}) is solid`).toBe(true);
    }
    // Center of all 4 screening portals (2 AIT body scanners + 2 metal detectors) are cleanly walkable!
    for (const portalX of [-17.5, -6.0, 9.5, 21.0]) {
      const blocked = terminal.colliders.some(
        (c) => (c.floor ?? 0) === 1 && resolveCircleAABB(portalX, 3.5, 0.42, c).hit,
      );
      expect(blocked, `TSA screening portal center x=${portalX} is walkable`).toBe(false);
    }
  });
});
