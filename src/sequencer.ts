import type { Trail } from './audio/engine.ts';
import { clamp, cleanMacros, cleanPatch, type Macros, type Patch } from './audio/patch.ts';
import { UNITY } from './audio/strip.ts';
import { History } from './history.ts';
import { landOf, type LandId } from './lands.ts';
import { SCALES, stray } from './scales.ts';
import { along, curve, thin, type Spot } from './walk.ts';

export const STEPS_PER_BAR = 16;

export const LOOP_COUNT = 8;

export const BAR_CHOICES = [1, 2, 3, 4, 8, 16, 32] as const;

export const ROUTE_CHOICES = [4, 8, 16, 32, 64] as const;

const MAX_STEPS = 32 * STEPS_PER_BAR;

export interface SeqNote {
  step: number;
  length: number;
  note: number;
  velocity: number;
}

export interface Sound {
  presetId: string;
  name: string;
  patch: Patch;
  macros: Macros;
  edited: boolean;
}

export interface Loop {
  bars: number;
  notes: SeqNote[];
  sound: Sound;
  on: boolean;
  level: number;
  pan: number;
  chance: number;
  wander: number;
  spot: Spot;
}

export type Mix = Pick<Loop, 'level' | 'pan' | 'chance' | 'wander'>;

export const MIX: Mix = { level: UNITY, pan: 0, chance: 1, wander: 0 };

export interface Song {
  bpm: number;
  loops: Loop[];
  current: number;
  chain: boolean;
  click: boolean;
  root: number;
  scale: string;
  roam: boolean;
  you: Spot;
  route: Spot[];
  routeBars: number;
  round: boolean;
  land: LandId;
}

export function homeSpot(i: number): Spot {
  const angle = (i / LOOP_COUNT) * Math.PI * 2 - Math.PI / 2;
  return { x: Number((0.5 + 0.3 * Math.cos(angle)).toFixed(3)), y: Number((0.5 + 0.33 * Math.sin(angle)).toFixed(3)) };
}

export function emptyLoop(i: number, sound: Sound): Loop {
  return { bars: 1, notes: [], sound: structuredClone(sound), on: true, ...MIX, spot: homeSpot(i) };
}

export function emptySong(sound: Sound): Song {
  return {
    bpm: 96,
    loops: Array.from({ length: LOOP_COUNT }, (_, i) => emptyLoop(i, sound)),
    current: 0,
    chain: false,
    click: false,
    root: 0,
    scale: 'all notes',
    roam: false,
    you: { x: 0.5, y: 0.5 },
    route: [],
    routeBars: 16,
    round: false,
    land: 'plain',
  };
}

export function withoutDoubles(notes: SeqNote[], keep: ReadonlySet<SeqNote> = new Set()): SeqNote[] {
  const at = new Map<string, SeqNote>();
  for (const n of notes) {
    const key = `${n.step}:${n.note}`;
    const there = at.get(key);
    if (!there || keep.has(n) || !keep.has(there)) at.set(key, n);
  }
  return notes.filter((n) => at.get(`${n.step}:${n.note}`) === n);
}

export function cleanSound(raw: unknown, fallback: Sound): Sound {
  if (!raw || typeof raw !== 'object') return structuredClone(fallback);
  const r = raw as Record<string, unknown>;
  return {
    presetId: typeof r.presetId === 'string' ? r.presetId : fallback.presetId,
    name: typeof r.name === 'string' ? r.name : fallback.name,
    patch: cleanPatch(r.patch),
    macros: cleanMacros(r.macros, fallback.macros),
    edited: r.edited === true,
  };
}

function cleanSpot(raw: unknown, fallback: Spot): Spot {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const r = raw as Record<string, unknown>;
  const at = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : d);
  return { x: at(r.x, fallback.x), y: at(r.y, fallback.y) };
}

export function cleanSong(raw: unknown, fallback: Sound): Song {
  const song = emptySong(fallback);
  if (!raw || typeof raw !== 'object') return song;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  song.bpm = clamp(Math.round(num(r.bpm, song.bpm)), 30, 240);
  song.current = clamp(Math.round(num(r.current, 0)), 0, LOOP_COUNT - 1);
  song.chain = r.chain === true;
  song.click = r.click === true;
  song.root = clamp(Math.round(num(r.root, 0)), 0, 11);
  song.scale = SCALES.find((x) => x.id === r.scale)?.id ?? song.scale;
  song.roam = r.roam === true;
  song.you = cleanSpot(r.you, song.you);
  song.route = Array.isArray(r.route) ? thin(r.route.map((p: unknown) => cleanSpot(p, song.you))) : [];
  song.routeBars = (ROUTE_CHOICES as readonly number[]).includes(num(r.routeBars, 16)) ? num(r.routeBars, 16) : 16;
  song.round = r.round === true;
  song.land = landOf(r.land);
  if (Array.isArray(r.loops)) {
    r.loops.slice(0, LOOP_COUNT).forEach((l: unknown, i) => {
      if (!l || typeof l !== 'object') return;
      const lr = l as Record<string, unknown>;
      const bars = (BAR_CHOICES as readonly number[]).includes(num(lr.bars, 1)) ? num(lr.bars, 1) : 1;
      const notes = Array.isArray(lr.notes)
        ? lr.notes.flatMap((n: unknown): SeqNote[] => {
            if (!n || typeof n !== 'object') return [];
            const nr = n as Record<string, unknown>;
            const step = Math.round(num(nr.step, -1));
            const note = Math.round(num(nr.note, -1));
            if (step < 0 || step >= MAX_STEPS || note < 0 || note > 127) return [];
            return [{ step, note, length: clamp(Math.round(num(nr.length, 1)), 1, MAX_STEPS), velocity: clamp(num(nr.velocity, 0.8), 0.05, 1) }];
          })
        : [];
      song.loops[i] = {
        bars,
        notes: withoutDoubles(notes),
        sound: cleanSound(lr.sound, fallback),
        on: typeof lr.on === 'boolean' ? lr.on : i === song.current || !notes.length,
        level: clamp(num(lr.level, MIX.level), 0, 1),
        pan: clamp(num(lr.pan, MIX.pan), -1, 1),
        chance: clamp(num(lr.chance, MIX.chance), 0, 1),
        wander: clamp(num(lr.wander, MIX.wander), 0, 1),
        spot: cleanSpot(lr.spot, homeSpot(i)),
      };
    });
  }
  return song;
}

export const stepsOf = (loop: Loop): number => loop.bars * STEPS_PER_BAR;

export const has = (loop: Loop | undefined): loop is Loop => !!loop && loop.notes.length > 0;

export interface Due {
  source: SeqNote;
  note: number;
  velocity: number;
  length: number;
}

export function dueAt(song: Song, loop: Loop, step: number, random: () => number = Math.random): Due[] {
  return loop.notes
    .filter((n) => n.step === step && (loop.chance >= 1 || random() < loop.chance))
    .map((n) => ({
      source: n,
      note: loop.wander > 0 && random() < loop.wander ? clamp(stray(n.note, song.root, song.scale, random), 0, 127) : n.note,
      velocity: n.velocity,
      length: n.length,
    }));
}

export const wayOf = ({ route, round }: Pick<Song, 'route' | 'round'>): readonly Spot[] => (round && route.length > 2 ? curve(route) : route);

export function youAt(song: Song, step: number): Spot {
  if (song.route.length < 2) return song.you;
  return along(wayOf(song), step / (song.routeBars * STEPS_PER_BAR)) ?? song.you;
}

export interface SeqHost {
  now: () => number;
  heard: () => number;
  play: (note: number, velocity: number, start: number, end: number, sound: Sound, loop: number) => void;
  click: (time: number, accent: boolean) => void;
  step: (time: number, step: number) => void;
  onward: (bars: number) => boolean;
  arrive: (left: Song) => Song;
  blend: () => number;
  arrived: (time: number, until: number) => Trail;
  stopAll: () => void;
}

interface Mark {
  step: number;
  time: number;
  loop: number;
  local: number;
}

interface Tail {
  song: Song;
  step: number;
  time: number;
  until: number;
  parts: { loop: Loop; index: number; from: number }[];
  play: Trail;
}

const AHEAD = 0.12;

export class Sequencer {
  song: Song;
  playing = false;
  recording = false;
  queued: number | null = null;
  readonly history = new History();
  private active: boolean[] = [];
  private readonly host: SeqHost;
  private next: Mark = { step: 0, time: 0, loop: 0, local: 0 };
  private marks: Mark[] = [];
  private tails: Tail[] = [];
  private timer = 0;
  private readonly skip = new Map<SeqNote, number>();
  private readonly held = new Map<number, { loop: number; at: number; time: number; velocity: number }>();
  private takeSaved = false;

  constructor(song: Song, host: SeqHost) {
    this.song = song;
    this.host = host;
    for (const withOn of [false, true]) this.history.register(withOn ? 'turned' : 'notes', { take: () => this.snapshot(withOn), put: (body) => this.restore(body) });
  }

  get loop(): Loop {
    const loop = this.song.loops[this.song.current] ?? this.song.loops[0];
    if (!loop) throw new Error('no loops');
    return loop;
  }

  get stepTime(): number {
    return 60 / this.song.bpm / 4;
  }

  start(): void {
    if (this.playing) return;
    this.playing = true;
    this.takeSaved = false;
    this.next = { step: 0, time: this.host.now() + 0.06, loop: this.song.current, local: 0 };
    this.marks = [];
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 25);
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    clearInterval(this.timer);
    this.queued = null;
    this.held.clear();
    this.skip.clear();
    this.marks = [];
    this.active = [];
    this.tails = [];
    this.host.stopAll();
    this.travel();
  }

  select(i: number): void {
    const to = clamp(i, 0, LOOP_COUNT - 1);
    if (this.playing && this.song.chain) {
      this.queued = to === this.audibleLoop() ? null : to;
    } else {
      this.song.current = to;
      this.queued = null;
    }
  }

  turn(i: number, on?: boolean): void {
    const loop = this.song.loops[i];
    if (has(loop)) loop.on = on ?? !loop.on;
  }

  only(i: number): void {
    if (!has(this.song.loops[i])) return;
    this.song.loops.forEach((l, k) => {
      if (l.notes.length) l.on = k === i;
    });
  }

  travel(): void {
    if (!this.playing && this.host.onward(0)) this.arrive(this.host.now());
  }

  setChain(on: boolean): void {
    this.song.chain = on;
    this.queued = null;
    this.next.loop = this.song.current;
    this.next.local = this.next.step % stepsOf(this.loop);
    this.marks = this.marks.map((m) => ({ ...m, loop: this.song.current, local: m.step % stepsOf(this.loop) }));
  }

  sounds(i: number): boolean {
    if (!this.playing) return false;
    return this.song.chain ? this.audibleLoop() === i : this.active[i] === true;
  }

  waiting(i: number): boolean {
    if (!this.playing) return false;
    if (this.song.chain) return this.queued === i;
    const loop = this.song.loops[i];
    return has(loop) && this.active[i] !== undefined && this.active[i] !== loop.on;
  }

  position(i = this.song.current): { loop: number; step: number } | null {
    const mark = this.playing ? this.audible() : undefined;
    const loop = this.song.loops[i];
    if (!mark || !loop || (this.song.chain && mark.loop !== i)) return null;
    const into = clamp((this.host.heard() - mark.time) / this.stepTime, 0, 1);
    return { loop: i, step: (this.song.chain ? mark.local : mark.step % stepsOf(loop)) + into };
  }

  clock(): number | null {
    const mark = this.playing ? this.audible() : undefined;
    return mark ? mark.step + clamp((this.host.heard() - mark.time) / this.stepTime, 0, 1) : null;
  }

  follow(): boolean {
    if (!this.song.chain) return false;
    const mark = this.audible();
    if (!mark || mark.loop === this.song.current) return false;
    this.song.current = mark.loop;
    return true;
  }

  remember(withOn = false): void {
    this.history.keep(withOn ? 'turned' : 'notes');
  }

  private snapshot(withOn: boolean): string {
    const { loops, route, round } = this.song;
    return JSON.stringify({ loops: loops.map(({ bars, notes, spot }) => ({ bars, notes, spot })), route, round, on: withOn ? loops.map((l) => l.on) : null });
  }

  private restore(body: string): void {
    const kept = JSON.parse(body) as { loops: unknown; route: unknown; round: unknown; on: boolean[] | null };
    const { loops: back, route, round } = cleanSong({ loops: kept.loops, route: kept.route, round: kept.round }, this.loop.sound);
    Object.assign(this.song, { route, round });
    this.song.loops.forEach((l, i) => {
      const b = back[i];
      if (!b) return;
      l.bars = b.bars;
      l.notes = b.notes;
      l.spot = b.spot;
      l.on = kept.on?.[i] ?? l.on;
    });
    this.skip.clear();
  }

  forget(): void {
    this.held.clear();
    this.skip.clear();
    this.history.forget();
    this.takeSaved = false;
  }

  remove(i: number): void {
    const loop = this.song.loops[i];
    if (!loop || (!loop.notes.length && loop.bars === 1)) return;
    this.remember(true);
    loop.notes = [];
    loop.bars = 1;
    loop.on = true;
  }

  duplicate(): number | null {
    const from = this.song.current;
    for (let k = 1; k < LOOP_COUNT; k++) {
      const i = (from + k) % LOOP_COUNT;
      const slot = this.song.loops[i];
      if (slot && !slot.notes.length) {
        this.remember(true);
        this.song.loops[i] = { ...structuredClone(this.loop), spot: slot.spot };
        if (this.loop.notes.length) this.loop.on = false;
        this.select(i);
        return i;
      }
    }
    return null;
  }

  noteOn(note: number, velocity: number): void {
    if (!this.recording) return;
    const p = this.position();
    if (!p) return;
    this.held.set(note, { loop: p.loop, at: p.step, time: this.host.heard(), velocity });
  }

  noteOff(note: number): void {
    const h = this.held.get(note);
    if (!h) return;
    this.held.delete(note);
    const loop = this.song.loops[h.loop];
    if (!loop) return;
    const total = stepsOf(loop);
    const steps = Math.round(h.at);
    const step = steps % total;
    const length = clamp(Math.round((this.host.heard() - h.time) / this.stepTime), 1, total);
    if (!this.takeSaved) {
      this.remember();
      this.takeSaved = true;
    }
    loop.notes = loop.notes.filter((n) => !(n.step === step && n.note === note));
    const added: SeqNote = { step, length, note, velocity: h.velocity };
    loop.notes.push(added);
    const quantized = h.time + (steps - h.at) * this.stepTime;
    if (quantized >= this.next.time - 0.001) this.skip.set(added, quantized);
  }

  setRecording(on: boolean): void {
    this.recording = on;
    this.takeSaved = false;
    if (on) this.loop.on = true;
    else this.held.clear();
  }

  private audible(): Mark | undefined {
    const heard = this.host.heard();
    return this.marks.findLast((m) => m.time <= heard) ?? this.marks[0];
  }

  private audibleLoop(): number {
    return this.audible()?.loop ?? this.next.loop;
  }

  private tick(): void {
    const horizon = this.host.now() + AHEAD;
    while (this.next.time < horizon) {
      if (this.next.step % STEPS_PER_BAR === 0) this.bar();
      this.schedule(this.next);
      this.advance();
    }
    for (const tail of this.tails) this.trail(tail, horizon);
    this.tails = this.tails.filter((t) => t.time < t.until);
    const heard = this.host.heard();
    const lastPast = this.marks.findLastIndex((m) => m.time <= heard);
    if (lastPast > 0) this.marks = this.marks.slice(lastPast);
  }

  private bar(): void {
    const { time, step } = this.next;
    if (this.host.onward(step / STEPS_PER_BAR)) {
      this.arrive(time);
      this.next = { step: 0, time, loop: this.song.current, local: 0 };
    }
    this.active = this.song.loops.map((l) => l.on);
  }

  private arrive(time: number): void {
    this.queued = null;
    this.marks = [];
    this.forget();
    const left = structuredClone(this.song);
    const { step, loop, local } = this.next;
    const until = this.playing ? time + this.host.blend() * STEPS_PER_BAR * this.stepTime : time;
    const parts = left.loops.flatMap((l, index) => ((left.chain ? index === loop : this.active[index]) ? [{ loop: l, index, from: left.chain ? local : step }] : []));
    this.song = this.host.arrive(this.song);
    const play = this.host.arrived(time, until);
    if (until > time) this.tails.push({ song: left, step: 0, time, until, parts, play });
  }

  private trail(tail: Tail, horizon: number): void {
    const { song, until, parts, play } = tail;
    const dur = 60 / song.bpm / 4;
    while (tail.time < horizon && tail.time < until - dur / 2) {
      for (const { loop, index, from } of parts) {
        for (const due of dueAt(song, loop, (from + tail.step) % stepsOf(loop))) play(due.note, due.velocity, tail.time, Math.min(until, tail.time + due.length * dur - 0.008), loop.sound.patch, index);
      }
      tail.step++;
      tail.time += dur;
    }
    if (tail.time >= until - dur / 2) tail.time = until;
  }

  private schedule(at: Mark): void {
    this.marks.push({ ...at });
    const { song } = this;
    if (song.click && at.step % 4 === 0) this.host.click(at.time, at.step % STEPS_PER_BAR === 0);
    this.host.step(at.time, at.step);
    song.loops.forEach((loop, i) => {
      if (song.chain ? i === at.loop : this.active[i]) this.playStep(loop, i, song.chain ? at.local : at.step % stepsOf(loop), at.time);
    });
  }

  private playStep(loop: Loop, i: number, step: number, time: number): void {
    const dur = this.stepTime;
    for (const due of dueAt(this.song, loop, step)) {
      const passed = this.skip.get(due.source);
      if (passed !== undefined) {
        this.skip.delete(due.source);
        if (Math.abs(passed - time) < dur / 2) continue;
      }
      this.host.play(due.note, due.velocity, time, time + due.length * dur - 0.008, loop.sound, i);
    }
  }

  private advance(): void {
    this.next.time += this.stepTime;
    this.next.step++;
    this.next.local++;
    const loop = this.song.loops[this.next.loop];
    if (loop && this.next.local < stepsOf(loop)) return;
    this.next.local = 0;
    if (this.queued !== null) {
      this.next.loop = this.queued;
      this.queued = null;
      return;
    }
    for (let k = 1; k <= LOOP_COUNT; k++) {
      const i = (this.next.loop + k) % LOOP_COUNT;
      if (this.song.chain && has(this.song.loops[i])) {
        this.next.loop = i;
        return;
      }
    }
  }
}
