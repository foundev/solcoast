/**
 * Sol Coast International Airport (KSLC) — Unified Event-Driven Operations Simulation
 *
 * Replaces disconnected short repeating loops with a causal, staggered real-world airport
 * turnaround simulation linking outdoor tarmac operations, Baggage Handling Bays, indoor
 * Baggage Claim Carousels, jetbridges, and curbside pickups/drop-offs:
 *
 *   QUIET_STANDBY -> ARRIVAL_DEPLANING -> BAGGAGE_HAUL -> CAROUSEL_DELIVERY
 *     -> CAROUSEL_WIND_DOWN -> DEPARTURE_BOARDING -> (next flight!)
 *
 * Every gate runs on an independent, non-synchronized turnaround period so the airport
 * naturally exhibits realistic active surges and calm/quiet standby periods (e.g., Carousel 1
 * delivering London flight SC-101 while Carousel 2 sits stopped on STANDBY awaiting SC-302).
 */

export type AirportGatePhase =
  | 'QUIET_STANDBY'
  | 'ARRIVAL_DEPLANING'
  | 'BAGGAGE_HAUL'
  | 'CAROUSEL_DELIVERY'
  | 'CAROUSEL_WIND_DOWN'
  | 'DEPARTURE_BOARDING';

export type BeltLoaderMode = 'IDLE' | 'UNLOADING' | 'LOADING';

export type TugState =
  | 'PARKED_AT_APRON'
  | 'LOADING_AT_AIRCRAFT'
  | 'DRIVING_TO_BAY'
  | 'UNLOADING_AT_BAY'
  | 'RETURNING_EMPTY'
  | 'HAULING_OUTBOUND'
  | 'LOADING_OUTBOUND';

export type JetbridgeFlowMode = 'NONE' | 'DEPLANING' | 'BOARDING';

export type FlightBagStage =
  | 'IN_AIRCRAFT'
  | 'ON_BELT_LOADER'
  | 'ON_CART'
  | 'HANDLER_LIFTING'
  | 'BACK_BELT'
  | 'FEEDER_BELT'
  | 'OVAL_BELT'
  | 'PASSENGER_CLAIMING'
  | 'PASSENGER_EXITING'
  | 'EXITED';

export interface FlightRosterEntry {
  flightCode: string;
  originCity: string;
  outboundCode: string;
  outboundCity: string;
}

export interface GateScheduleConfig {
  gateIndex: number;
  gateLabel: string;
  /** Carousel index served by arrivals at this gate (0 = Carousel 1, 1 = Carousel 2, -1 = remote/none). */
  carouselIdx: number;
  /** Full turnaround cycle duration in seconds (incommensurate across gates so never locked in sync!). */
  cycleDurationSec: number;
  /** Initial phase clock offset at elapsed=0 so player immediately sees realistic mixed active/quiet ops. */
  initialOffsetSec: number;
  /** Nominal running belt speed (m/s) when carousel is active. */
  maxBeltSpeed: number;
  /** Number of tracked suitcases per arriving flight batch. */
  bagBatchCount: number;
  roster: readonly FlightRosterEntry[];
}

export const BAGS_PER_FLIGHT = 8;

export const GATE_SCHEDULES: readonly GateScheduleConfig[] = [
  {
    // Gate A1 -> feeds Carousel 2 (Bay 2, north side)
    // At elapsed=0: tInCycle=44s -> ARRIVAL_DEPLANING (787 unloading via belt loader onto cart;
    // Carousel 2 is STOPPED/STANDBY inside Baggage Claim until the cart arrives in Bay 2!)
    gateIndex: 0,
    gateLabel: 'A1',
    carouselIdx: 1,
    cycleDurationSec: 238.0,
    initialOffsetSec: 44.0,
    maxBeltSpeed: 0.88,
    bagBatchCount: BAGS_PER_FLIGHT,
    roster: [
      { flightCode: 'SC-302', originCity: 'MADRID MAD', outboundCode: 'SC-303', outboundCity: 'MADRID MAD' },
      { flightCode: 'SC-418', originCity: 'BOGOTA BOG', outboundCode: 'SC-419', outboundCity: 'BOGOTA BOG' },
      { flightCode: 'SC-709', originCity: 'FRANKFURT FRA', outboundCode: 'SC-710', outboundCity: 'FRANKFURT FRA' },
      { flightCode: 'SC-116', originCity: 'TORONTO YYZ', outboundCode: 'SC-117', outboundCity: 'TORONTO YYZ' },
    ],
  },
  {
    // Gate A2 -> feeds Carousel 1 (Bay 1, south-center side)
    // At elapsed=0: tInCycle=106s -> CAROUSEL_DELIVERY (Bay 1 worker actively feeding bags off
    // docked cart onto moving Carousel 1, amber beacon blinking, passengers claiming & exiting!)
    gateIndex: 1,
    gateLabel: 'A2',
    carouselIdx: 0,
    cycleDurationSec: 192.0,
    initialOffsetSec: 107.6,
    maxBeltSpeed: 0.92,
    bagBatchCount: BAGS_PER_FLIGHT,
    roster: [
      { flightCode: 'SC-101', originCity: 'LONDON LHR', outboundCode: 'SC-102', outboundCity: 'LONDON LHR' },
      { flightCode: 'SC-204', originCity: 'NEW YORK JFK', outboundCode: 'SC-205', outboundCity: 'NEW YORK JFK' },
      { flightCode: 'SC-512', originCity: 'PARIS CDG', outboundCode: 'SC-513', outboundCity: 'PARIS CDG' },
      { flightCode: 'SC-338', originCity: 'SAN JUAN SJU', outboundCode: 'SC-339', outboundCity: 'SAN JUAN SJU' },
    ],
  },
  {
    // Gate B1 -> South pier wide-body international gate
    // At elapsed=0: tInCycle=168s -> DEPARTURE_BOARDING (passengers boarding WEST down jetbridge,
    // belt loader carrying outbound luggage UP into the 787 cargo hold!)
    gateIndex: 2,
    gateLabel: 'B1',
    carouselIdx: -1,
    cycleDurationSec: 214.0,
    initialOffsetSec: 168.0,
    maxBeltSpeed: 0.90,
    bagBatchCount: BAGS_PER_FLIGHT,
    roster: [
      { flightCode: 'SC-880', originCity: 'TOKYO HND', outboundCode: 'SC-881', outboundCity: 'TOKYO HND' },
      { flightCode: 'SC-622', originCity: 'SAO PAULO GRU', outboundCode: 'SC-623', outboundCity: 'SAO PAULO GRU' },
      { flightCode: 'SC-145', originCity: 'LOS ANGELES LAX', outboundCode: 'SC-146', outboundCity: 'LOS ANGELES LAX' },
      { flightCode: 'SC-904', originCity: 'ZURICH ZRH', outboundCode: 'SC-905', outboundCity: 'ZURICH ZRH' },
    ],
  },
];

// Turnaround timeline milestones (in seconds from start of a gate cycle)
export const PHASE_T = {
  STANDBY_END: 34.0,       // 0..34s: Quiet / Standby (carousel OFF, empty)
  DEPLANING_END: 64.0,     // 34..64s: Passengers deplane EAST; belt loader unloads 8 bags onto cart
  HAUL_END: 82.0,          // 64..82s: Loaded baggage tractor train drives from 787 -> Handling Bay
  DELIVERY_END: 142.0,     // 82..142s: Carousel ACTIVE; handler loads bags off cart -> belt -> claim!
  WIND_DOWN_END: 154.0,    // 142..154s: Last bags claimed; carousel smoothly decelerates & STOPS!
  BELT_RAMP_SEC: 3.0,      // Smooth 3-second belt motor spin-up & spin-down ramp
} as const;

// Conveyor segment travel durations (in seconds at nominal speed ~0.90 m/s)
export const BAG_TIMING = {
  UNLOAD_START_OFFSET: 36.0,   // First bag starts down the 787 belt loader at t=36s
  UNLOAD_INTERVAL: 3.2,        // Every 3.2s another bag rolls down the belt loader onto the cart
  BELT_LOADER_TRAVEL: 2.8,     // Time for 1 bag to ride the 7.1m inclined belt loader
  LIFT_START_OFFSET: 84.5,     // Bay worker lifts first bag off docked cart at t=84.5s
  LIFT_INTERVAL: 4.1,          // Bay worker loads 1 suitcase onto back-of-house belt every 4.1s
  HANDLER_LIFT_DUR: 3.1,       // Realistic 3.1s squat-grip -> heave -> 180° turn -> set-down onto belt!
  BACK_BELT_DUR: 7.2,          // Time on back-of-house sortation belt (-837.0 -> -830.0)
  FEEDER_BELT_DUR: 6.2,        // Time through wall curtains & floor-level feeder onto oval belt
  PASSENGER_LIFT_DUR: 3.0,     // Realistic 3.0s reach -> heave -> rotate upright -> set wheels on marble floor!
  PASSENGER_EXIT_DUR: 14.5,    // Time traveler walks forward pulling tilted bag out Arrivals exit
} as const;

export interface BagRuntimeState {
  bagIndex: number;
  stage: FlightBagStage;
  /** Normalized 0..1 progress inside the current stage (for OVAL_BELT, arc-length meters from entry!). */
  stageProgress: number;
  /** Arc-length (meters) on the oval belt if stage === 'OVAL_BELT' or at claim moment. */
  ovalS: number;
  /** Whether this bag is assigned to a specific claimer station (0..3) or rides as unclaimed/late claim. */
  claimerSlot: number;
  /** Target oval arc-length where its owner grabs it. */
  pickupS: number;
}

export interface GateRuntimeState {
  gateIndex: number;
  gateLabel: string;
  carouselIdx: number;
  cycleIndex: number;
  tInCycle: number;
  phase: AirportGatePhase;
  flight: FlightRosterEntry;
  nextFlight: FlightRosterEntry;

  // Carousel mechanical & display state
  carouselRunning: boolean;
  beaconActive: boolean;
  beltSpeed: number;
  /** Exact analytical cumulative belt travel distance (meters) — continuous across spin-up/stop! */
  beltDistanceM: number;
  displayHeader: string;
  displayStatus: string;
  displayAccent: 'standby' | 'approaching' | 'delivering' | 'winding_down';

  // Tarmac & Baggage Handling Bay state
  beltLoaderMode: BeltLoaderMode;
  tugState: TugState;
  /** 0..1 interpolation along tug route when moving between aircraft & Handling Bay. */
  tugRouteProgress: number;
  /** How many suitcases are currently sitting visibly on the baggage cart (0..BAGS_PER_FLIGHT). */
  bagsOnCart: number;
  /** Active handler lift animation info (-1 if handler is idle/resting). */
  handlerActiveBagIdx: number;
  handlerLiftProgress: number;

  // Human flow state
  jetbridgeFlow: JetbridgeFlowMode;
  /** 0..1 intensity of passengers gathered around the carousel waiting for this flight's bags. */
  waitingCrowdFactor: number;
  /** Per-bag exact physical stage & position along the end-to-end aircraft->carousel->exit chain! */
  bags: BagRuntimeState[];
}

export interface AirportSimSnapshot {
  elapsed: number;
  gates: GateRuntimeState[];
  /** Lookup helper indexed by carouselIdx (0 = Carousel 1, 1 = Carousel 2). */
  carousels: [GateRuntimeState, GateRuntimeState];
  /** Aggregate arrivals wave intensity (0..1) driving curbside pickup taxis & friends' cars. */
  arrivalsCurbIntensity: number;
  /** Aggregate departures wave intensity (0..1) driving curbside drop-off taxis & cars. */
  departuresCurbIntensity: number;
}

/**
 * Exact integral of the smooth trapezoidal belt speed curve from t = 0..tInCycle within one cycle.
 * Guarantees cleats smoothly accelerate from 0, glide steadily, and coast to a stop with zero jumps!
 */
function integrateBeltDistanceInCycle(tInCycle: number, maxSpeed: number): { speed: number; dist: number } {
  const tStart = PHASE_T.HAUL_END; // 82.0s
  const tEnd = PHASE_T.WIND_DOWN_END; // 154.0s
  const ramp = PHASE_T.BELT_RAMP_SEC; // 3.0s
  const tFullStart = tStart + ramp;
  const tFullEnd = tEnd - ramp;

  if (tInCycle <= tStart) {
    return { speed: 0, dist: 0 };
  }
  if (tInCycle < tFullStart) {
    const u = tInCycle - tStart;
    return {
      speed: maxSpeed * (u / ramp),
      dist: 0.5 * maxSpeed * (u * u) / ramp,
    };
  }
  const distRampUp = 0.5 * maxSpeed * ramp;
  if (tInCycle <= tFullEnd) {
    return {
      speed: maxSpeed,
      dist: distRampUp + maxSpeed * (tInCycle - tFullStart),
    };
  }
  const distSteady = distRampUp + maxSpeed * (tFullEnd - tFullStart);
  if (tInCycle < tEnd) {
    const u = tInCycle - tFullEnd;
    return {
      speed: maxSpeed * (1 - u / ramp),
      dist: distSteady + maxSpeed * (u - (0.5 * u * u) / ramp),
    };
  }
  const distTotal = distSteady + 0.5 * maxSpeed * ramp;
  return { speed: 0, dist: distTotal };
}

/**
 * Pickup arc-lengths (meters along oval carousel from feeder entry) for the 8 flight bags.
 * Spread naturally around both sides of the oval carousel so passengers stand on both west & east flanks!
 */
const BAG_PICKUP_ARCS: readonly number[] = [
  3.6,   // Bag 0: East rail front
  11.8,  // Bag 1: West rail south
  5.1,   // Bag 2: East rail south
  13.2,  // Bag 3: West rail mid
  2.9,   // Bag 4: East rail north
  12.4,  // Bag 5: West rail mid-south
  4.4,   // Bag 6: East rail mid
  14.1,  // Bag 7: West rail north (last bag!)
];

export function evaluateGateState(cfg: GateScheduleConfig, elapsed: number): GateRuntimeState {
  const safeElapsed = Math.max(0, elapsed);
  const shifted = safeElapsed + cfg.initialOffsetSec;
  const cycleIndex = Math.floor(shifted / cfg.cycleDurationSec);
  const tInCycle = shifted - cycleIndex * cfg.cycleDurationSec;

  const flight = cfg.roster[cycleIndex % cfg.roster.length];
  const nextFlight = cfg.roster[(cycleIndex + 1) % cfg.roster.length];

  // 1. Determine current turnaround phase
  let phase: AirportGatePhase;
  if (tInCycle < PHASE_T.STANDBY_END) {
    phase = 'QUIET_STANDBY';
  } else if (tInCycle < PHASE_T.DEPLANING_END) {
    phase = 'ARRIVAL_DEPLANING';
  } else if (tInCycle < PHASE_T.HAUL_END) {
    phase = 'BAGGAGE_HAUL';
  } else if (tInCycle < PHASE_T.DELIVERY_END) {
    phase = 'CAROUSEL_DELIVERY';
  } else if (tInCycle < PHASE_T.WIND_DOWN_END) {
    phase = 'CAROUSEL_WIND_DOWN';
  } else {
    phase = 'DEPARTURE_BOARDING';
  }

  // 2. Smooth belt motor kinematics (exact analytical integral -> zero cleat jumps!)
  const fullCycleDist = integrateBeltDistanceInCycle(cfg.cycleDurationSec, cfg.maxBeltSpeed).dist;
  const { speed: beltSpeed, dist: distInCycle } = integrateBeltDistanceInCycle(tInCycle, cfg.maxBeltSpeed);
  const beltDistanceM = cycleIndex * fullCycleDist + distInCycle;
  const carouselRunning = beltSpeed > 0.02;
  // Warning beacon pre-flashes 2.5s BEFORE belt starts moving (just like real airports!) and stays on while moving
  const beaconActive = tInCycle >= PHASE_T.HAUL_END - 2.5 && tInCycle < PHASE_T.WIND_DOWN_END - 0.8;

  // 3. Overhead Carousel Display Text & Status Color
  const cNum = cfg.carouselIdx >= 0 ? cfg.carouselIdx + 1 : 0;
  let displayHeader = cNum > 0 ? `CAROUSEL ${cNum} · STANDBY` : `GATE ${cfg.gateLabel} · STANDBY`;
  let displayStatus = `NEXT ARRIVAL · ${flight.flightCode} ${flight.originCity}`;
  let displayAccent: GateRuntimeState['displayAccent'] = 'standby';

  if (phase === 'ARRIVAL_DEPLANING') {
    displayHeader = `CAROUSEL ${cNum} · ${flight.flightCode}`;
    displayStatus = `${flight.originCity} · UNLOADING AIRCRAFT`;
    displayAccent = 'approaching';
  } else if (phase === 'BAGGAGE_HAUL') {
    displayHeader = `CAROUSEL ${cNum} · ${flight.flightCode}`;
    displayStatus = `${flight.originCity} · BAGS EN ROUTE`;
    displayAccent = 'approaching';
  } else if (phase === 'CAROUSEL_DELIVERY') {
    displayHeader = `CAROUSEL ${cNum} · ${flight.flightCode}`;
    displayStatus = `${flight.originCity} · BAGS DELIVERING`;
    displayAccent = 'delivering';
  } else if (phase === 'CAROUSEL_WIND_DOWN') {
    displayHeader = `CAROUSEL ${cNum} · ${flight.flightCode}`;
    displayStatus = carouselRunning ? `${flight.originCity} · LAST BAGS` : `STANDBY · NEXT ${nextFlight.flightCode}`;
    displayAccent = carouselRunning ? 'winding_down' : 'standby';
  } else if (phase === 'DEPARTURE_BOARDING') {
    displayHeader = cNum > 0 ? `CAROUSEL ${cNum} · STANDBY` : `GATE ${cfg.gateLabel} · ${flight.outboundCode}`;
    displayStatus =
      cNum > 0
        ? `NEXT ARRIVAL · ${nextFlight.flightCode} ${nextFlight.originCity}`
        : `BOARDING · ${flight.outboundCity}`;
    displayAccent = 'standby';
  }

  // 4. Evaluate each of the 8 real tracked suitcases end-to-end!
  const bags: BagRuntimeState[] = [];
  let bagsOnCart = 0;
  let handlerActiveBagIdx = -1;
  let handlerLiftProgress = 0;

  const lastLiftEndT =
    BAG_TIMING.LIFT_START_OFFSET +
    (cfg.bagBatchCount - 1) * BAG_TIMING.LIFT_INTERVAL +
    BAG_TIMING.HANDLER_LIFT_DUR;

  for (let bi = 0; bi < cfg.bagBatchCount; bi++) {
    const tUnloadStart = BAG_TIMING.UNLOAD_START_OFFSET + bi * BAG_TIMING.UNLOAD_INTERVAL;
    const tUnloadEnd = tUnloadStart + BAG_TIMING.BELT_LOADER_TRAVEL;
    const tLiftStart = BAG_TIMING.LIFT_START_OFFSET + bi * BAG_TIMING.LIFT_INTERVAL;
    const tBackStart = tLiftStart + BAG_TIMING.HANDLER_LIFT_DUR;
    const tFeederStart = tBackStart + BAG_TIMING.BACK_BELT_DUR;
    const tOvalStart = tFeederStart + BAG_TIMING.FEEDER_BELT_DUR;

    const pickupS = BAG_PICKUP_ARCS[bi % BAG_PICKUP_ARCS.length];
    const ovalDur = pickupS / Math.max(0.25, cfg.maxBeltSpeed);
    const tClaimStart = tOvalStart + ovalDur;
    const tExitStart = tClaimStart + BAG_TIMING.PASSENGER_LIFT_DUR;
    const tExited = tExitStart + BAG_TIMING.PASSENGER_EXIT_DUR;

    let stage: FlightBagStage;
    let stageProgress = 0;
    let ovalS = 0;

    if (tInCycle < tUnloadStart) {
      stage = 'IN_AIRCRAFT';
      stageProgress = 0;
    } else if (tInCycle < tUnloadEnd) {
      stage = 'ON_BELT_LOADER';
      stageProgress = (tInCycle - tUnloadStart) / BAG_TIMING.BELT_LOADER_TRAVEL;
    } else if (tInCycle < tLiftStart) {
      stage = 'ON_CART';
      stageProgress = 1;
      bagsOnCart++;
    } else if (tInCycle < tBackStart) {
      stage = 'HANDLER_LIFTING';
      stageProgress = (tInCycle - tLiftStart) / BAG_TIMING.HANDLER_LIFT_DUR;
      handlerActiveBagIdx = bi;
      handlerLiftProgress = stageProgress;
    } else if (tInCycle < tFeederStart) {
      stage = 'BACK_BELT';
      stageProgress = (tInCycle - tBackStart) / BAG_TIMING.BACK_BELT_DUR;
    } else if (tInCycle < tOvalStart) {
      stage = 'FEEDER_BELT';
      stageProgress = (tInCycle - tFeederStart) / BAG_TIMING.FEEDER_BELT_DUR;
    } else if (tInCycle < tClaimStart) {
      stage = 'OVAL_BELT';
      ovalS = Math.min(pickupS, (tInCycle - tOvalStart) * cfg.maxBeltSpeed);
      stageProgress = ovalS / Math.max(0.1, pickupS);
    } else if (tInCycle < tExitStart) {
      stage = 'PASSENGER_CLAIMING';
      ovalS = pickupS;
      stageProgress = (tInCycle - tClaimStart) / BAG_TIMING.PASSENGER_LIFT_DUR;
    } else if (tInCycle < tExited) {
      stage = 'PASSENGER_EXITING';
      ovalS = pickupS;
      stageProgress = (tInCycle - tExitStart) / BAG_TIMING.PASSENGER_EXIT_DUR;
    } else {
      stage = 'EXITED';
      ovalS = pickupS;
      stageProgress = 1;
    }

    bags.push({
      bagIndex: bi,
      stage,
      stageProgress,
      ovalS,
      claimerSlot: bi % 4,
      pickupS,
    });
  }

  // 5. Tarmac Baggage Tractor Train & Belt Loader state
  let beltLoaderMode: BeltLoaderMode = 'IDLE';
  let tugState: TugState = 'PARKED_AT_APRON';
  let tugRouteProgress = 0;

  if (phase === 'QUIET_STANDBY') {
    beltLoaderMode = 'IDLE';
    tugState = 'PARKED_AT_APRON';
    tugRouteProgress = 0;
  } else if (phase === 'ARRIVAL_DEPLANING') {
    beltLoaderMode = 'UNLOADING';
    tugState = 'LOADING_AT_AIRCRAFT';
    tugRouteProgress = 0;
  } else if (phase === 'BAGGAGE_HAUL') {
    beltLoaderMode = 'IDLE';
    tugState = 'DRIVING_TO_BAY';
    tugRouteProgress = (tInCycle - PHASE_T.DEPLANING_END) / (PHASE_T.HAUL_END - PHASE_T.DEPLANING_END);
  } else if (tInCycle < lastLiftEndT + 2.5) {
    beltLoaderMode = 'IDLE';
    tugState = 'UNLOADING_AT_BAY';
    tugRouteProgress = 1;
  } else if (tInCycle < lastLiftEndT + 18.5) {
    beltLoaderMode = 'IDLE';
    tugState = 'RETURNING_EMPTY';
    tugRouteProgress = 1 - (tInCycle - (lastLiftEndT + 2.5)) / 16.0;
  } else if (phase === 'DEPARTURE_BOARDING') {
    const depT = tInCycle - PHASE_T.WIND_DOWN_END;
    const depDur = Math.max(20.0, cfg.cycleDurationSec - PHASE_T.WIND_DOWN_END);
    if (depT < 14.0) {
      // Outbound cart hauls checked luggage from terminal bay out to the 787!
      tugState = 'HAULING_OUTBOUND';
      tugRouteProgress = 1 - depT / 14.0;
      beltLoaderMode = 'IDLE';
      bagsOnCart = 6;
    } else if (depT < depDur - 6.0) {
      // Belt loader runs UPWARD loading outbound suitcases into the 787 aft belly!
      tugState = 'LOADING_OUTBOUND';
      tugRouteProgress = 0;
      beltLoaderMode = 'LOADING';
      const loadP = (depT - 14.0) / Math.max(1.0, depDur - 20.0);
      bagsOnCart = Math.max(0, Math.round(6 * (1 - loadP)));
    } else {
      tugState = 'PARKED_AT_APRON';
      tugRouteProgress = 0;
      beltLoaderMode = 'IDLE';
      bagsOnCart = 0;
    }
  } else {
    beltLoaderMode = 'IDLE';
    tugState = 'PARKED_AT_APRON';
    tugRouteProgress = 0;
  }

  // 6. Jetbridge human direction (DEPLANING = East into terminal; BOARDING = West into plane; NONE = quiet!)
  let jetbridgeFlow: JetbridgeFlowMode = 'NONE';
  if (phase === 'ARRIVAL_DEPLANING') {
    jetbridgeFlow = 'DEPLANING';
  } else if (phase === 'DEPARTURE_BOARDING') {
    jetbridgeFlow = 'BOARDING';
  }

  // 7. Waiting crowd intensity at the carousel (builds during deplaning/haul, drops as bags are claimed!)
  let waitingCrowdFactor = 0;
  if (phase === 'ARRIVAL_DEPLANING') {
    waitingCrowdFactor = Math.max(0, (tInCycle - PHASE_T.STANDBY_END - 8.0) / 22.0) * 0.65;
  } else if (phase === 'BAGGAGE_HAUL') {
    waitingCrowdFactor = 0.65 + 0.35 * ((tInCycle - PHASE_T.DEPLANING_END) / (PHASE_T.HAUL_END - PHASE_T.DEPLANING_END));
  } else if (phase === 'CAROUSEL_DELIVERY' || phase === 'CAROUSEL_WIND_DOWN') {
    const remainingUnclaimed = bags.filter(
      (b) => b.stage !== 'PASSENGER_EXITING' && b.stage !== 'EXITED',
    ).length;
    waitingCrowdFactor = remainingUnclaimed / cfg.bagBatchCount;
  }

  return {
    gateIndex: cfg.gateIndex,
    gateLabel: cfg.gateLabel,
    carouselIdx: cfg.carouselIdx,
    cycleIndex,
    tInCycle,
    phase,
    flight,
    nextFlight,
    carouselRunning,
    beaconActive,
    beltSpeed,
    beltDistanceM,
    displayHeader,
    displayStatus,
    displayAccent,
    beltLoaderMode,
    tugState,
    tugRouteProgress: Math.max(0, Math.min(1, tugRouteProgress)),
    bagsOnCart,
    handlerActiveBagIdx,
    handlerLiftProgress,
    jetbridgeFlow,
    waitingCrowdFactor: Math.max(0, Math.min(1, waitingCrowdFactor)),
    bags,
  };
}

export function evaluateAirportSimulation(elapsed: number): AirportSimSnapshot {
  const gates = GATE_SCHEDULES.map((cfg) => evaluateGateState(cfg, elapsed));
  const c1 = gates.find((g) => g.carouselIdx === 0) ?? gates[1];
  const c2 = gates.find((g) => g.carouselIdx === 1) ?? gates[0];

  let activeArrivals = 0;
  let activeDepartures = 0;
  for (const g of gates) {
    if (g.phase === 'CAROUSEL_DELIVERY' || g.phase === 'CAROUSEL_WIND_DOWN') activeArrivals += 0.65;
    if (g.phase === 'ARRIVAL_DEPLANING' || g.phase === 'BAGGAGE_HAUL') activeArrivals += 0.25;
    if (g.phase === 'DEPARTURE_BOARDING') activeDepartures += 0.65;
    if (g.phase === 'QUIET_STANDBY') activeDepartures += 0.18;
  }

  return {
    elapsed,
    gates,
    carousels: [c1, c2],
    arrivalsCurbIntensity: Math.min(1, activeArrivals),
    departuresCurbIntensity: Math.min(1, activeDepartures),
  };
}
