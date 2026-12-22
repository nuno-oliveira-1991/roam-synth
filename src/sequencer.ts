import { clamp, cleanMacros, cleanPatch, type Macros, type Patch } from './audio/patch.ts';

export const STEPS_PER_BAR = 16;

export const LOOP_COUNT = 8;

export const BAR_CHOICES = [1, 2, 4] as const;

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
}

export interface Song {
  bpm: number;
  loops: Loop[];
  current: number;
  chain: boolean;
  click: boolean;
}

export function emptySong(sound: Sound): Song {
  return { bpm: 96, loops: Array.from({ length: LOOP_COUNT }, () => ({ bars: 1, notes: [], sound: structuredClone(sound) })), current: 0, chain: false, click: false };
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

export function cleanSong(raw: unknown, fallback: Sound): Song {
  const song = emptySong(fallback);
  if (!raw || typeof raw !== 'object') return song;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  song.bpm = clamp(Math.round(num(r.bpm, song.bpm)), 30, 240);
  song.current = clamp(Math.round(num(r.current, 0)), 0, LOOP_COUNT - 1);
  song.chain = r.chain === true;
  song.click = r.click === true;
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
            if (step < 0 || step >= 4 * STEPS_PER_BAR || note < 0 || note > 127) return [];
            return [{ step, note, length: clamp(Math.round(num(nr.length, 1)), 1, 4 * STEPS_PER_BAR), velocity: clamp(num(nr.velocity, 0.8), 0.05, 1) }];
          })
        : [];
      song.loops[i] = { bars, notes: withoutDoubles(notes), sound: cleanSound(lr.sound, fallback) };
    });
  }
  return song;
}

export const stepsOf = (loop: Loop): number => loop.bars * STEPS_PER_BAR;

export interface SeqHost {
  now: () => number;
  play: (note: number, velocity: number, start: number, end: number, sound: Sound, loop: number) => void;
  click: (time: number, accent: boolean) => void;
  stopAll: () => void;
}

interface Mark {
  loop: number;
  step: number;
  time: number;
}

const AHEAD = 0.12;

export class Sequencer {
  song: Song;
  playing = false;
  recording = false;
  queued: number | null = null;
  private readonly host: SeqHost;
  private next: Mark = { loop: 0, step: 0, time: 0 };
  private marks: Mark[] = [];
  private timer = 0;
  private readonly skip = new Map<SeqNote, number>();
  private readonly held = new Map<number, { loop: number; at: number; time: number; velocity: number }>();
  private readonly undoStack: string[] = [];
  private takeSaved = false;

  constructor(song: Song, host: SeqHost) {
    this.song = song;
    this.host = host;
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
    this.next = { loop: this.song.current, step: 0, time: this.host.now() + 0.06 };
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
    this.host.stopAll();
  }

  select(i: number): void {
    const to = clamp(i, 0, LOOP_COUNT - 1);
    if (!this.playing) {
      this.song.current = to;
      this.queued = null;
    } else {
      this.queued = to === this.audibleLoop() ? null : to;
    }
  }

  position(): { loop: number; step: number } | null {
    if (!this.playing) return null;
    const now = this.host.now();
    let mark: Mark | undefined;
    for (const m of this.marks) if (m.time <= now) mark = m;
    if (!mark) return null;
    return { loop: mark.loop, step: mark.step + Math.min(1, (now - mark.time) / this.stepTime) };
  }

  follow(): boolean {
    const p = this.position();
    if (!p || p.loop === this.song.current) return false;
    this.song.current = p.loop;
    return true;
  }

  remember(): void {
    this.undoStack.push(JSON.stringify(this.song.loops.map((l) => ({ bars: l.bars, notes: l.notes }))));
    if (this.undoStack.length > 100) this.undoStack.shift();
  }

  undo(): boolean {
    const last = this.undoStack.pop();
    if (!last) return false;
    const back = cleanSong({ loops: JSON.parse(last) }, this.loop.sound).loops;
    this.song.loops.forEach((l, i) => {
      const b = back[i];
      if (!b) return;
      l.bars = b.bars;
      l.notes = b.notes;
    });
    this.skip.clear();
    return true;
  }

  remove(i: number): void {
    const loop = this.song.loops[i];
    if (!loop || (!loop.notes.length && loop.bars === 1)) return;
    this.remember();
    loop.notes = [];
    loop.bars = 1;
  }

  duplicate(): number | null {
    const from = this.song.current;
    for (let k = 1; k < LOOP_COUNT; k++) {
      const i = (from + k) % LOOP_COUNT;
      const slot = this.song.loops[i];
      if (slot && !slot.notes.length) {
        this.remember();
        this.song.loops[i] = structuredClone(this.loop);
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
    this.held.set(note, { loop: p.loop, at: p.step, time: this.host.now(), velocity });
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
    const length = clamp(Math.round((this.host.now() - h.time) / this.stepTime), 1, total);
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
    if (!on) this.held.clear();
  }

  private audibleLoop(): number {
    return this.position()?.loop ?? this.next.loop;
  }

  private tick(): void {
    const horizon = this.host.now() + AHEAD;
    while (this.next.time < horizon) {
      this.schedule(this.next);
      this.advance();
    }
    const now = this.host.now();
    const lastPast = this.marks.findLastIndex((m) => m.time <= now);
    if (lastPast > 0) this.marks = this.marks.slice(lastPast);
  }

  private schedule(at: Mark): void {
    this.marks.push({ ...at });
    const loop = this.song.loops[at.loop];
    if (!loop) return;
    const dur = this.stepTime;
    if (this.song.click && at.step % 4 === 0) this.host.click(at.time, at.step % STEPS_PER_BAR === 0);
    for (const n of loop.notes) {
      if (n.step !== at.step) continue;
      const passed = this.skip.get(n);
      if (passed !== undefined) {
        this.skip.delete(n);
        if (Math.abs(passed - at.time) < dur / 2) continue;
      }
      this.host.play(n.note, n.velocity, at.time, at.time + n.length * dur - 0.008, loop.sound, at.loop);
    }
  }

  private advance(): void {
    this.next.time += this.stepTime;
    this.next.step++;
    const loop = this.song.loops[this.next.loop];
    if (!loop || this.next.step < stepsOf(loop)) return;
    this.next.step = 0;
    if (this.queued !== null) {
      this.next.loop = this.queued;
      this.queued = null;
    } else if (this.song.chain) {
      for (let k = 1; k <= LOOP_COUNT; k++) {
        const i = (this.next.loop + k) % LOOP_COUNT;
        if (this.song.loops[i]?.notes.length) {
          this.next.loop = i;
          break;
        }
      }
    }
  }
}
