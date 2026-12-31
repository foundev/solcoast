import { clamp, distXZ, lerpAngle, yawFromDir } from '../core/math';
import { ARENA_ID, type ArenaSet, RING_BOX, arenaStage } from '../world/arenaInside';
import { INTERIORS, type InteriorDef, type InteriorNpcDef } from '../world/interiors';

/** What is on tonight. */
export interface ArenaEvent { kind: 'game' | 'concert' | 'fight'; title: string; small: string; color: number; ticket: number; set: ArenaSet; /** The whole house comes in white. */ white?: true }
const GAME: ArenaEvent = { kind: 'game', title: 'BREAKERS V KINGS', small: 'TONIGHT 19:30', color: 0x2cc7d8, ticket: 45, set: 'hoops' };
const PLAYOFF: ArenaEvent = { ...GAME, small: 'PLAYOFFS - WEAR WHITE', ticket: 95, white: true };
const TIDE: ArenaEvent = { kind: 'concert', title: 'THE TIDE LIVE', small: 'WITH LUNA VEGA', color: 0xff5ca8, ticket: 80, set: 'stage' };
const FIGHT: ArenaEvent = { kind: 'fight', title: 'FIGHT NIGHT', small: 'CRUZ V PETROV', color: 0xffc145, ticket: 60, set: 'ring' };
/** Seven days, over and over; null is a night off. */
export const ARENA_WEEK: readonly (ArenaEvent | null)[] = [GAME, TIDE, null, FIGHT, PLAYOFF, TIDE, null];
export const DOORS_OPEN = 18, SHOW_START = 19.5, SHOW_END = 22.5, HALL_EMPTY = 23.25;

export type ArenaPhase = 'closed' | 'doors' | 'show' | 'leaving';
export type ShowSound = 'cheer' | 'groan' | 'whistle' | 'bell' | 'bounce';
export interface ShowEvent { sound?: ShowSound; say?: string }

export const eventOn = (day: number): ArenaEvent | null => ARENA_WEEK[((Math.trunc(day) % ARENA_WEEK.length) + ARENA_WEEK.length) % ARENA_WEEK.length];
export function phaseAt(day: number, hour: number): ArenaPhase {
  if (!eventOn(day) || hour < DOORS_OPEN || hour >= HALL_EMPTY) return 'closed';
  return hour < SHOW_START ? 'doors' : hour < SHOW_END ? 'show' : 'leaving';
}
/** The next event from a moment on, and how many days away it is. */
export function nextEvent(day: number, hour: number): { event: ArenaEvent; inDays: number } {
  for (let i = hour >= SHOW_END ? 1 : 0; ; i++) { const event = eventOn(day + i); if (event) return { event, inDays: i }; }
}

type Spot = { x: number; z: number };
const HOME: readonly Spot[] = [{ x: 0, z: 6.2 }, { x: -5.4, z: 8.2 }, { x: 5.4, z: 8.2 }, { x: -3, z: 12 }, { x: 3, z: 12.6 }];
const RIM_Z = 12.77;

/** Runs the arena's calendar and whatever is happening on its floor. */
export class ArenaShow {
  day = 0;
  score: [number, number] = [0, 0];
  private hour = -1;
  private readonly def: InteriorDef;
  private readonly people = new Map<string, InteriorNpcDef>();
  private roll: () => number;
  // Basketball: who attacks, who has the ball, and what happens to it next.
  private side: 0 | 1 = 0;
  private holder = 0;
  private wait = 0;
  private passes = 0;
  private flight: { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; t: number; long: number; high: number; then: 'catch' | 'score' | 'miss'; next: number } | null = null;
  private settled = false;
  // Boxing.
  private round = 0;
  private blow = 0;
  private spin = 0;
  private shownPhase: ArenaPhase | null = null;
  private excited = 0;

  constructor(def = INTERIORS.find((d) => d.id === ARENA_ID)!, roll: () => number = Math.random) {
    this.def = def;
    this.roll = roll;
    for (const n of def.npcs) this.people.set(n.id, n);
  }

  get event(): ArenaEvent | null { return eventOn(this.day); }
  phase(hour = this.hour): ArenaPhase { return phaseAt(this.day, hour); }

  /** Notes the time of day; going back past midnight, or being moved to an earlier hour, starts another day. */
  tell(hour: number): void {
    if (this.hour >= 0 && hour < this.hour - 0.001) this.day++;
    this.hour = hour;
  }

  private who(id: string): InteriorNpcDef { return this.people.get(id)!; }
  private team(side: 0 | 1): InteriorNpcDef[] { return [1, 2, 3, 4, 5].map((i) => this.who(`arena-${side ? 'away' : 'home'}-${i}`)); }

  /** Moves the show on. Only needed while the player is in the building. `keep` names people a mission needs. */
  update(dt: number, keep: ReadonlySet<string> = new Set()): ShowEvent[] {
    const out: ShowEvent[] = [], phase = this.phase(), event = this.event, h = this.hour, live = phase === 'show';
    dt = clamp(dt, 0, 0.05);
    if (phase !== this.shownPhase) {
      this.shownPhase = phase;
      this.settled = false;
      if (live && event) { const played = (h - SHOW_START) / (SHOW_END - SHOW_START); this.score = [Math.round(played * 104), Math.round(played * 101)]; }
    }
    const share = phase === 'doors' ? (h - DOORS_OPEN) / (SHOW_START - DOORS_OPEN) : phase === 'show' ? 1 : phase === 'leaving' ? 1 - (h - SHOW_END) / (HALL_EMPTY - SHOW_END) : 0;
    arenaStage.set = event && h >= 10 ? event.set : 'hoops';
    // In steps, so the seats are not counted afresh on every frame.
    arenaStage.fill = Math.round(clamp(share, 0, 1) * 0.93 * 50) / 50;
    // As in Miami, the dear seats fill up long after the start and empty before the end.
    const late = clamp((h - DOORS_OPEN - (event?.kind === 'game' ? 0.6 : 0.2)) / (event?.kind === 'game' ? 1.9 : 1.2), 0, 1), gone = clamp((h - SHOW_END + 0.35) / 0.6, 0, 1);
    arenaStage.fillLow = phase === 'closed' ? 0 : Math.round(late * (1 - gone) * 0.93 * 50) / 50;
    arenaStage.whiteOut = event?.white === true;
    arenaStage.lights = live && event?.kind === 'concert' ? 0.32 : live && event?.kind === 'fight' ? 0.62 : phase === 'closed' ? 0.8 : 1;
    this.excited = Math.max(0, this.excited - dt * 0.35);
    arenaStage.cheer = !live ? 0.05 * Math.sign(arenaStage.fill) : event!.kind === 'concert' ? 0.9 : Math.max(0.22, this.excited);
    arenaStage.board = this.boardText(phase, event);

    const show = (id: string, on: boolean) => { this.who(id).away = !on; };
    const playing = live && event?.kind === 'game', boxing = live && event?.kind === 'fight', band = live && event?.kind === 'concert';
    for (const s of [0, 1] as const) for (const n of this.team(s)) n.away = !playing;
    show('arena-court-ref', playing || boxing); show('arena-boxer-red', boxing); show('arena-boxer-blue', boxing);
    for (let i = 1; i <= 5; i++) show(`arena-band-${i}`, band);
    // The headliner cannot be in two places, unless somebody has business with her.
    show('arena-luna', !band || keep.has('arena-luna'));
    let i = 0;
    for (const n of this.def.npcs) if (n.id.startsWith('arena-fan-')) n.away = i++ >= Math.round(18 * (phase === 'doors' ? 0.4 + share * 0.6 : phase === 'show' ? 0.45 : phase === 'leaving' ? 0.8 : 0));
    if (playing) this.playGame(dt, out);
    else { arenaStage.ball = arenaStage.set === 'hoops' && !live ? { x: 3.2, y: 0.133, z: 9.4 } : null; }
    if (boxing) this.box(dt, out);
    return out;
  }

  private boardText(phase: ArenaPhase, event: ArenaEvent | null): [string, string] {
    if (!event) return ['SOL COAST', 'ARENA'];
    if (phase === 'closed') return this.hour < DOORS_OPEN ? [event.title, `DOORS ${DOORS_OPEN}:00`] : ['THANK YOU', 'GOOD NIGHT'];
    if (phase === 'doors') return [event.title, 'STARTS 19:30'];
    if (phase === 'leaving') return event.kind === 'game' ? [`BREAKERS ${this.score[0]}`, `KINGS ${this.score[1]}`] : ['THANK YOU', 'GOOD NIGHT'];
    if (event.kind === 'game') return [`BREAKERS ${this.score[0]}`, `KINGS ${this.score[1]}`];
    return event.kind === 'fight' ? [`ROUND ${clamp(this.round, 1, 12)}`, event.small] : ['THE TIDE', 'LUNA VEGA'];
  }

  private walk(n: InteriorNpcDef, to: Spot, speed: number, dt: number, face: Spot | null = null): void {
    if (n.knockedOut || n.hostile) return;
    const dx = to.x - n.x, dz = to.z - n.z, d = Math.hypot(dx, dz), go = Math.min(d, Math.min(speed, 0.6 + d * 2.4) * dt);
    if (d > 0.01) { n.x += (dx / d) * go; n.z += (dz / d) * go; }
    const look = d > 0.7 || !face ? { x: dx, z: dz } : { x: face.x - n.x, z: face.z - n.z };
    if (Math.hypot(look.x, look.z) > 0.05) n.yaw = lerpAngle(n.yaw, yawFromDir(look.x, look.z), clamp(dt * 8, 0, 1));
  }

  private playGame(dt: number, out: ShowEvent[]): void {
    const attack = this.team(this.side), guard = this.team(this.side ? 0 : 1), dir = this.side ? -1 : 1, spots = HOME.map((p) => ({ x: p.x, z: p.z * dir })), rim = { x: 0, z: RIM_Z * dir };
    if (!this.settled) {
      this.settled = true;
      this.flight = null;
      this.holder = 0;
      this.passes = 2;
      this.wait = 2;
      attack.forEach((n, i) => { n.x = spots[i].x; n.z = spots[i].z; });
      guard.forEach((n, i) => { n.x = spots[i].x * 0.75; n.z = spots[i].z + (rim.z - spots[i].z) * 0.3; });
    }
    const t = this.hour * 150 * 0.6, ball = arenaStage.ball ?? (arenaStage.ball = { x: 0, y: 1, z: 0 });
    attack.forEach((n, i) => { const w = i === this.holder && !this.flight ? 0.3 : 1; this.walk(n, { x: spots[i].x + Math.sin(t + i * 2.1) * 1.3 * w, z: spots[i].z + Math.cos(t * 0.8 + i * 1.7) * 1.1 * w }, 5.2, dt, ball); });
    guard.forEach((n, i) => { const m = attack[i], pull = i === this.holder ? 0.16 : 0.3; this.walk(n, { x: m.x + (rim.x - m.x) * pull, z: m.z + (rim.z - m.z) * pull }, 5, dt, ball); });
    const ref = this.who('arena-court-ref'); this.walk(ref, { x: 7.0, z: clamp(ball.z * 0.8, -11, 11) }, 3.6, dt, ball);

    if (this.flight) {
      const f = this.flight; f.t = Math.min(1, f.t + dt / f.long);
      if (f.then === 'catch') { const n = attack[f.next]; f.to.x = n.x; f.to.z = n.z; }
      ball.x = f.from.x + (f.to.x - f.from.x) * f.t; ball.z = f.from.z + (f.to.z - f.from.z) * f.t; ball.y = f.from.y + (f.to.y - f.from.y) * f.t + f.high * 4 * f.t * (1 - f.t);
      if (f.t < 1) return;
      this.flight = null;
      if (f.then === 'catch') { this.holder = f.next; this.wait = 0.7 + this.roll() * 1.1; return; }
      if (f.then === 'score') { this.score[this.side] += f.next; if (this.side === 0) { this.excited = 1; out.push({ sound: 'cheer' }); } else { this.excited = 0.3; out.push({ sound: 'groan' }); } }
      // The other team brings it back up the floor.
      this.side = this.side ? 0 : 1;
      this.holder = 0;
      this.passes = 1 + Math.floor(this.roll() * 4);
      this.wait = 3.6 + this.roll();
      if (this.roll() < 0.12) out.push({ sound: 'whistle' });
      return;
    }
    const n = attack[this.holder], bounce = Math.abs(Math.sin(t * 6.3)), fx = Math.sin(n.yaw), fz = -Math.cos(n.yaw);
    ball.x += (n.x + fx * 0.32 - fz * 0.28 - ball.x) * Math.min(1, dt * 12); ball.z += (n.z + fz * 0.32 + fx * 0.28 - ball.z) * Math.min(1, dt * 12); ball.y = 0.13 + bounce * 0.85;
    if (bounce < 0.12 && this.roll() < dt * 20) out.push({ sound: 'bounce' });
    this.wait -= dt;
    if (this.wait > 0 || n.z * dir < 3) return;
    const from = { x: n.x, y: 1.9, z: n.z };
    if (this.passes-- > 0) {
      const next = (this.holder + 1 + Math.floor(this.roll() * 4)) % 5, m = attack[next];
      this.flight = { from: { ...from, y: 1.35 }, to: { x: m.x, y: 1.3, z: m.z }, t: 0, long: clamp(distXZ(n.x, n.z, m.x, m.z) / 11, 0.25, 1), high: 0.25, then: 'catch', next };
      return;
    }
    const far = distXZ(n.x, n.z, rim.x, rim.z), three = far > 7.24, good = this.roll() < (three ? 0.36 : 0.52);
    this.flight = { from, to: good ? { x: rim.x, y: 2.9, z: rim.z } : { x: (this.roll() - 0.5) * 0.7, y: 3.05, z: rim.z + (this.roll() - 0.5) * 0.5 }, t: 0, long: clamp(far / 8, 0.6, 1.3), high: 1.2 + far * 0.13, then: good ? 'score' : 'miss', next: three ? 3 : 2 };
    if (this.side === 0) this.excited = Math.max(this.excited, 0.5);
  }

  private box(dt: number, out: ShowEvent[]): void {
    const red = this.who('arena-boxer-red'), blue = this.who('arena-boxer-blue'), ref = this.who('arena-court-ref'), limit = RING_BOX.half - 1.2;
    const minutes = (this.hour - SHOW_START) / (SHOW_END - SHOW_START), round = Math.min(12, 1 + Math.floor(minutes * 12)), resting = minutes * 12 - Math.floor(minutes * 12) > 0.8;
    if (round !== this.round) { this.round = round; out.push({ sound: 'bell' }); }
    ref.lift = RING_BOX.top;
    for (const n of [red, blue]) n.attackTimer = Math.max(0, (n.attackTimer ?? 0) - dt);
    if (resting) { this.walk(red, { x: -limit, z: -limit }, 1.6, dt, blue); this.walk(blue, { x: limit, z: limit }, 1.6, dt, red); this.walk(ref, { x: 0, z: 0 }, 1.5, dt); return; }
    this.spin += dt * 0.5;
    const cx = Math.sin(this.spin * 0.37) * 1.2, cz = Math.cos(this.spin * 0.29) * 1.2, gap = 0.5 + 0.14 * Math.sin(this.spin * 4.1);
    this.walk(red, { x: cx - Math.cos(this.spin) * gap, z: cz - Math.sin(this.spin) * gap }, 2.2, dt, blue);
    this.walk(blue, { x: cx + Math.cos(this.spin) * gap, z: cz + Math.sin(this.spin) * gap }, 2.2, dt, red);
    red.yaw = yawFromDir(blue.x - red.x, blue.z - red.z); blue.yaw = yawFromDir(red.x - blue.x, red.z - blue.z);
    this.walk(ref, { x: cx + Math.cos(this.spin + 1.7) * 1.9, z: cz + Math.sin(this.spin + 1.7) * 1.9 }, 1.8, dt, { x: cx, z: cz });
    this.blow -= dt;
    if (this.blow > 0) return;
    const [hitter, other] = this.roll() < 0.5 ? [red, blue] : [blue, red], kind = (['jab', 'jab', 'cross', 'hook'] as const)[Math.floor(this.roll() * 4)];
    this.blow = 0.45 + this.roll() * 1.5;
    hitter.attackKind = kind; hitter.attackDuration = hitter.attackTimer = 0.36;
    if (this.roll() < 0.45) { other.hitFlinchTimer = 0.2; this.excited = Math.max(this.excited, kind === 'hook' ? 0.95 : 0.4); if (kind === 'hook') out.push({ sound: 'cheer' }); }
  }
}
