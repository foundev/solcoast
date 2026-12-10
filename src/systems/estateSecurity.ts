import {
  ESTATE_ALARM_CODES,
  ESTATE_HOUSES,
  ESTATE_LOTS,
  ESTATE_VARIANT_BLOCKS,
} from '../world/cityData';

/**
 * Per-mansion security simulation for Palmetto Estates burglary:
 * some houses are empty with the alarm armed (entry-delay at the foyer
 * panel), some have a resident home who can be silently taken down before
 * they panic-trip the alarm, and the richest houses have both.
 */
export type EstateAlarmState = 'off' | 'armed' | 'disabled' | 'tripped';
export type ResidentState = 'away' | 'home' | 'suspicious' | 'alerting' | 'disabled' | 'hiding';

export interface EstateHouseSecurity {
  lotIndex: number;
  tier: 0 | 1 | 2;
  occupied: boolean;
  defaultAlarm: EstateAlarmState;
  alarm: EstateAlarmState;
  resident: ResidentState;
  suspicion01: number;
  /** Seconds left of entry delay once the player crosses in (null = not counting). */
  entryDelayLeftSec: number | null;
  alertTimerSec: number;
  calmTimerSec: number;
  wakeTimerSec: number;
}

export const ESTATE_ENTRY_DELAY_SEC = 20;
export const ESTATE_RESIDENT_WAKE_SEC = 150;
const ALERT_PANEL_TIMEOUT_SEC = 7;

export function estateOccupancyFor(lotIndex: number, tier: 0 | 1 | 2): { occupied: boolean; alarmArmed: boolean } {
  if (tier === 2) return { occupied: true, alarmArmed: true };
  if (tier === 1) {
    const r = (lotIndex * 3 + 1) % 5;
    if (r <= 1) return { occupied: true, alarmArmed: true };
    if (r <= 3) return { occupied: true, alarmArmed: false };
    return { occupied: false, alarmArmed: true };
  }
  const r = (lotIndex * 5 + 2) % 10;
  if (r < 3) return { occupied: false, alarmArmed: true };
  return { occupied: true, alarmArmed: false };
}

export function createEstateSecurity(): EstateHouseSecurity[] {
  return ESTATE_LOTS.map((_, lotIndex) => {
    const tier = ESTATE_HOUSES[lotIndex].tier;
    const occ = estateOccupancyFor(lotIndex, tier);
    const defaultAlarm: EstateAlarmState = occ.alarmArmed ? 'armed' : 'off';
    return {
      lotIndex,
      tier,
      occupied: occ.occupied,
      defaultAlarm,
      alarm: defaultAlarm,
      resident: occ.occupied ? 'home' : 'away',
      suspicion01: 0,
      entryDelayLeftSec: null,
      alertTimerSec: 0,
      calmTimerSec: 0,
      wakeTimerSec: 0,
    };
  });
}

export function restoreEstateAlarmStates(
  list: EstateHouseSecurity[],
  saved: readonly (string | null | undefined)[] | undefined,
): void {
  if (!saved) return;
  list.forEach((sec, i) => {
    const v = saved[i];
    if (v === 'armed' || v === 'disabled' || v === 'tripped' || v === 'off') {
      sec.alarm = v;
      sec.entryDelayLeftSec = null;
    }
  });
}

/**
 * Tripped alarms quietly re-arm (houses reset their systems after a scare
 * once enough time has passed — on a successful fence sale or a hospital
 * discharge). Disabled alarms stay disabled: you cut those wires for good.
 */
export function resetTrippedEstateAlarms(list: EstateHouseSecurity[]): void {
  for (const sec of list) {
    if (sec.alarm === 'tripped') {
      sec.alarm = sec.defaultAlarm;
      sec.entryDelayLeftSec = null;
      if (sec.resident === 'hiding') sec.resident = sec.occupied ? 'home' : 'away';
      sec.suspicion01 = 0;
    }
  }
}

export function clearEstateEntryDelays(list: EstateHouseSecurity[]): void {
  for (const sec of list) sec.entryDelayLeftSec = null;
}

export type EstateSecurityEvent =
  | { type: 'entry-started'; lotIndex: number }
  | { type: 'entry-warning'; lotIndex: number }
  | { type: 'alarm-tripped'; lotIndex: number; cause: 'entry' | 'panic' | 'panel' }
  | { type: 'resident-alerting'; lotIndex: number }
  | { type: 'resident-calmed'; lotIndex: number }
  | { type: 'resident-woke'; lotIndex: number };

export interface EstateSecurityTickCtx {
  playerInside: boolean;
  residentSeesPlayer: boolean;
}

function tripAlarm(sec: EstateHouseSecurity, cause: 'entry' | 'panic' | 'panel', events: EstateSecurityEvent[]): void {
  if (sec.alarm === 'tripped') return;
  sec.alarm = 'tripped';
  sec.entryDelayLeftSec = null;
  sec.alertTimerSec = 0;
  sec.calmTimerSec = 0;
  if (sec.resident === 'alerting') sec.resident = 'hiding';
  events.push({ type: 'alarm-tripped', lotIndex: sec.lotIndex, cause });
}

export function tickEstateSecurity(
  sec: EstateHouseSecurity,
  dt: number,
  ctx: EstateSecurityTickCtx,
): EstateSecurityEvent[] {
  const events: EstateSecurityEvent[] = [];

  // Resident wakes up after a silent takedown
  let justWoke = false;
  if (sec.resident === 'disabled') {
    sec.wakeTimerSec -= dt;
    if (sec.wakeTimerSec <= 0) {
      sec.resident = 'home';
      sec.suspicion01 = 0.55;
      sec.wakeTimerSec = 0;
      justWoke = true;
      events.push({ type: 'resident-woke', lotIndex: sec.lotIndex });
    }
  }

  // Entry delay: crossing into an armed house starts the countdown
  if (sec.alarm === 'armed') {
    if (ctx.playerInside) {
      if (sec.entryDelayLeftSec === null) {
        sec.entryDelayLeftSec = ESTATE_ENTRY_DELAY_SEC;
        events.push({ type: 'entry-started', lotIndex: sec.lotIndex });
      } else {
        const prev = sec.entryDelayLeftSec;
        sec.entryDelayLeftSec -= dt;
        if (prev > 5 && sec.entryDelayLeftSec <= 5) {
          events.push({ type: 'entry-warning', lotIndex: sec.lotIndex });
        }
        if (sec.entryDelayLeftSec <= 0) {
          tripAlarm(sec, 'entry', events);
        }
      }
    } else if (sec.entryDelayLeftSec !== null) {
      sec.entryDelayLeftSec = null; // slipped back out in time: panel resets
    }
  }

  // Resident suspicion / panic (skipped on the wake frame: groggy moment)
  if (!justWoke && (sec.resident === 'home' || sec.resident === 'suspicious')) {
    if (ctx.residentSeesPlayer) {
      sec.suspicion01 = Math.min(1, sec.suspicion01 + dt / (sec.tier === 2 ? 1.3 : 1.8));
    } else {
      sec.suspicion01 = Math.max(0, sec.suspicion01 - dt / 3);
    }
    if (sec.suspicion01 >= 1) {
      sec.resident = 'alerting';
      sec.alertTimerSec = ALERT_PANEL_TIMEOUT_SEC;
      sec.calmTimerSec = 0;
      events.push({ type: 'resident-alerting', lotIndex: sec.lotIndex });
    } else {
      sec.resident = sec.suspicion01 > 0.02 ? 'suspicious' : 'home';
    }
  } else if (sec.resident === 'alerting') {
    sec.alertTimerSec -= dt;
    if (ctx.residentSeesPlayer) {
      sec.calmTimerSec = 0;
    } else {
      sec.calmTimerSec += dt;
      if (sec.calmTimerSec >= 4) {
        sec.resident = 'home';
        sec.suspicion01 = 0.4;
        sec.alertTimerSec = 0;
        sec.calmTimerSec = 0;
        events.push({ type: 'resident-calmed', lotIndex: sec.lotIndex });
      }
    }
    if (sec.resident === 'alerting' && sec.alertTimerSec <= 0) {
      tripAlarm(sec, 'panic', events);
    }
  }

  return events;
}

/** Stealing something the resident can see: instant full suspicion. */
export function witnessEstateSteal(sec: EstateHouseSecurity): EstateSecurityEvent[] {
  if (sec.resident !== 'home' && sec.resident !== 'suspicious') return [];
  sec.suspicion01 = 1;
  sec.resident = 'alerting';
  sec.alertTimerSec = ALERT_PANEL_TIMEOUT_SEC;
  sec.calmTimerSec = 0;
  return [{ type: 'resident-alerting', lotIndex: sec.lotIndex }];
}

/** Resident reached the foyer panel while alerting: panic trip. */
export function residentReachedPanel(sec: EstateHouseSecurity): EstateSecurityEvent[] {
  const events: EstateSecurityEvent[] = [];
  if (sec.resident === 'alerting') tripAlarm(sec, 'panel', events);
  return events;
}

/** Silent takedown. Returns true when the resident went down. */
export function tryEstateTakedown(sec: EstateHouseSecurity): boolean {
  if (sec.resident !== 'home' && sec.resident !== 'suspicious' && sec.resident !== 'alerting') return false;
  sec.resident = 'disabled';
  sec.suspicion01 = 0;
  sec.alertTimerSec = 0;
  sec.calmTimerSec = 0;
  sec.wakeTimerSec = ESTATE_RESIDENT_WAKE_SEC;
  return true;
}

/**
 * Disarm at the keypad. Needs the code found written down in the house —
 * the owners' silly PINs are in ESTATE_ALARM_CODES (read the note first).
 */
export function tryEstateDisarm(sec: EstateHouseSecurity, codeKnown: boolean): boolean {
  if (sec.alarm !== 'armed' || !codeKnown) return false;
  sec.alarm = 'disabled';
  sec.entryDelayLeftSec = null;
  return true;
}

/** The note text the player reads — every hiding spot has its own handwriting. */
export function estateAlarmNoteText(lotIndex: number): string {
  const code = ESTATE_ALARM_CODES[lotIndex % ESTATE_ALARM_CODES.length];
  const kind = ESTATE_HOUSES[lotIndex].alarmNote.kind;
  const v = lotIndex % 2;
  const T: Record<string, [string, string]> = {
    foyerConsole: [
      `Sticky note under the foyer mirror: "ALARM ${code} — written big so future me stops locking himself out!!"`,
      `Sticky note on the console: "alarm ${code}. moved the plant. code did NOT change. you're welcome, future me."`,
    ],
    sofaCushion: [
      `"${code}" — scribbled on a napkin shoved under the sofa cushion. "...in case I forget where I put the code. And the napkin."`,
      `Note under the cushion: "alarm ${code}. if reading this, check behind tv next time. it's worse."`,
    ],
    pianoBench: [
      `Inside the piano bench: "alarm ${code}. do NOT let the tuner see this. again."`,
      `Under the bench lid: "code ${code} — between the metronome and the good dust cloth."`,
    ],
    bookshelfTop: [
      `Note tucked on top of the bookshelf, behind the atlases: "alarm ${code}. the atlas is a decoy. so is this note. (it's not)"`,
      `Behind the top-row books: "ALARM ${code} — Brenda still thinks it's the wifi password."`,
    ],
    behindTv: [
      `Taped behind the TV: "alarm ${code}. if you're reading this you're either family or rethinking your life choices."`,
      `Sticky note behind the television: "${code}. do not dust behind here. the note lives here now."`,
    ],
    coffeeTableUnder: [
      `Under the coffee table shelf, in the gloom: "alarm ${code}. nobody looks under. flawless."`,
      `Tucked under the coffee table: "ALARM ${code} — the one place Greg won't vacuum."`,
    ],
    diningSideboard: [
      `Behind the vases on the sideboard: "alarm ${code}. move the blue vase. the code is NOT under it. it's under this note."`,
      `Note behind the good decanter: "code ${code}. dinner parties only, no exceptions."`,
    ],
    diningTable: [
      `Folded under the dining table centerpiece: "alarm ${code}. yes under the flowers. no the flowers are not real either."`,
      `Napkin under a placemat: "guest wifi is NOT ${code}. that is the ALARM. again, sorry."`,
    ],
    kitchenCounter: [
      `Recipe card, other side: "wifi's on the router. alarm is ${code}. if locked out call Dale — NOT before 9am."`,
      `Napkin by the fruit bowl: "ALARM ${code}. fruit bowl is decorative. everything here is decorative."`,
    ],
    fridgeDoor: [
      `Fridge door, magnet dinosaur holding it: "ALARM ${code}!!! in case of brain fog (again). 1234 stopped working — it was the batteries. OR Brenda."`,
      `Fridge note: "the code is ${code}. yes really. no I will not change it to my birthday, Brenda."`,
    ],
    kitchenIsland: [
      `Sticky note on the island edge: "alarm ${code} — check the island before the fridge, learnt that the hard way OUTSIDE."`,
      `Under a cookbook on the island: "code ${code}. the cookbook is also fake."`,
    ],
    garageWorkbench: [
      `Grease-pencil on a toolbox tag over the workbench: "ALARM ${code}. don't tell Dale. Dale IS the alarm company."`,
      `Note wedged by the vise: "alarm ${code}. if the car alarms, that's the OTHER alarm."`,
    ],
    garageToolCabinet: [
      `Taped inside the top tool drawer: "code ${code}. the 10mm is also missing. some things never change."`,
      `Label under the socket set: "ALARM ${code} — tighter than the lug nuts."`,
    ],
    foyerBench: [
      `Taped under the foyer bench cushion: "alarm ${code}. sit on it all you want. just not the code. (you're sitting on it)"`,
      `Note under the bench: "${code}. bench cushion: nature's filing cabinet."`,
    ],
    livingSideTable: [
      `Coaster-side note: "alarm ${code} — under the coaster is just coasters. this note is next to them."`,
      `On the side table: "code ${code}. the lamp is the decoy alarm. this is the real one."`,
    ],
    denDesk: [
      `On a sticky on the desk blotter: "ALARM ${code}. typed it here so I stop shouting it at the keypad."`,
      `Under the desk calendar: "alarm ${code}. calendar says DECEMBER. fine. code stays."`,
    ],
    safeTop: [
      `Taped to the top of the safe: "alarm ${code}. YES TAPED TO THE SAFE. the irony is not lost on me. — R"`,
      `On top of the safe itself: "the alarm code is ${code}. the safe code is a different problem."`,
    ],
    denSideTable: [
      `By the reading lamp: "alarm ${code}. the lamp flickers when it's armed. or haunted. probably armed."`,
      `Side-table note: "code ${code}. do not ask the armchair. the armchair knows nothing."`,
    ],
    wingNightstand: [
      `In the nightstand drawer, under the chargers: "alarm ${code} — top drawer, under both chargers and the good dreams."`,
      `On the nightstand: "ALARM ${code}. yes by the bed. yes the beeping wakes me up. that's the POINT apparently."`,
    ],
    wingDresser: [
      `Inside the dresser jewelry tray: "alarm ${code}. the tray is the vault. the vault is velvet."`,
      `Taped under the dresser mirror lip: "code ${code}. mirror's haunted but the code works."`,
    ],
    vestibuleBench: [
      `Under the vestibule bench cushion: "alarm ${code}. guests sit here. guests do not read. perfect."`,
      `In the entry bench basket: "code ${code}. spare leashes are NOT the code. the note is."`,
    ],
  };
  const pair = T[kind] ?? T.foyerConsole;
  return pair[v];
}

// ─── Resident waypoint graph (lot-local, through real door gaps) ─────────────

export interface ResidentGraphNode {
  id: string;
  x: number;
  z: number;
}

export interface ResidentGraph {
  nodes: ResidentGraphNode[];
  edges: Map<string, string[]>;
  foyerId: string;
  startId: string;
  wingId: string | null;
}

export function buildResidentGraph(lotIndex: number): ResidentGraph {
  const lot = ESTATE_LOTS[lotIndex];
  const [M, W] = ESTATE_VARIANT_BLOCKS[lot.variant];
  const mx0 = M.x - M.w / 2;
  const mz1 = M.z + M.d / 2;
  const splitZ = M.z + 0.8;
  const nodes: ResidentGraphNode[] = [
    { id: 'foyer', x: M.x, z: mz1 - 2.2 },
    { id: 'gapW', x: M.x - 2.6, z: splitZ + 4.3 },
    { id: 'living', x: M.x - 4.6, z: splitZ + 3.4 },
    { id: 'gapE', x: M.x + 2.6, z: splitZ + 4.3 },
    { id: 'den', x: M.x + 4.6, z: splitZ + 1.8 },
    { id: 'diningGap', x: M.x - 3.4, z: splitZ },
    { id: 'dining', x: M.x - 2.4, z: splitZ - 3.2 },
    { id: 'kitchenGap', x: M.x + 3.6, z: splitZ },
    { id: 'kitchen', x: M.x + 3.2, z: splitZ - 3.6 },
    { id: 'backGap', x: M.x + 1.2, z: M.z - M.d / 2 + 2.4 },
  ];
  const edges = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    if (!edges.has(a)) edges.set(a, []);
    if (!edges.has(b)) edges.set(b, []);
    edges.get(a)!.push(b);
    edges.get(b)!.push(a);
  };
  link('foyer', 'gapW');
  link('gapW', 'living');
  link('foyer', 'gapE');
  link('gapE', 'den');
  link('living', 'diningGap');
  link('den', 'kitchenGap');
  link('diningGap', 'dining');
  link('kitchenGap', 'kitchen');
  link('dining', 'backGap');
  link('kitchen', 'backGap');

  let wingId: string | null = null;
  if (lot.variant === 2) {
    nodes.push({ id: 'vestibule', x: W.x, z: W.z + 3.2 });
    link('foyer', 'vestibule');
    wingId = 'vestibule';
  } else {
    nodes.push({ id: 'westHall', x: mx0 + 1.8, z: splitZ + 2.6 });
    nodes.push({ id: 'wingDoor', x: mx0 + 0.9, z: W.z });
    nodes.push({ id: 'wing', x: W.x, z: W.z + 1.6 });
    link('living', 'westHall');
    link('westHall', 'wingDoor');
    link('wingDoor', 'wing');
    wingId = 'wing';
  }
  return { nodes, edges, foyerId: 'foyer', startId: 'living', wingId };
}

/** BFS path through the graph (node ids, inclusive of both ends). */
export function findResidentPath(graph: ResidentGraph, fromId: string, toId: string): string[] {
  if (fromId === toId) return [fromId];
  const prev = new Map<string, string | null>([[fromId, null]]);
  const queue = [fromId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const nb of graph.edges.get(cur) ?? []) {
      if (prev.has(nb)) continue;
      prev.set(nb, cur);
      if (nb === toId) {
        const path = [toId];
        let p: string | null = cur;
        while (p !== null) {
          path.unshift(p);
          p = prev.get(p) ?? null;
        }
        return path;
      }
      queue.push(nb);
    }
  }
  return [fromId];
}

export function residentGraphNode(graph: ResidentGraph, id: string): ResidentGraphNode {
  return graph.nodes.find((n) => n.id === id) ?? graph.nodes[0];
}
