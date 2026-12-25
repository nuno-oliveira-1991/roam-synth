import { clamp, type Macros, type Patch } from './patch.ts';
import { ROOMS, Strip, type Shared } from './strip.ts';
import { Voice } from './voice.ts';

const MAX_VOICES = 96;

const QUICKEST = 0.03;

const fadeTime = (at: number, until: number, share: number): number => Math.max(QUICKEST, (until - at) * share);

export type Trail = (note: number, velocity: number, start: number, end: number, patch: Patch, group: number) => void;

const RING_OUT = 14;

const STALL = 300;

const LIMIT = -2;

const LIMIT_RATIO = 20;

export interface Activity {
  note: number;
  amount: number;
  group: number;
}

function noiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

export function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const pre = Math.floor(rate * 0.012);
  const buf = ctx.createBuffer(2, len + pre, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const k = 0.08 + 0.7 * Math.exp((-t * 3) / seconds);
      y += k * (Math.random() * 2 - 1 - y);
      data[i + pre] = y * Math.exp((-t * 6.9) / seconds);
    }
  }
  return buf;
}

function tanhCurve(): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) curve[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * 2.5) / Math.tanh(2.5);
  return curve;
}

const KNEE = 0.75;

const REACH = 4;

function ceilingCurve(): Float32Array<ArrayBuffer> {
  const n = 8193;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * REACH;
    const over = Math.abs(x) - KNEE;
    curve[i] = over <= 0 ? x : Math.sign(x) * (KNEE + (0.98 - KNEE) * Math.tanh(over / (0.98 - KNEE)));
  }
  return curve;
}

export class Engine {
  readonly ctx: BaseAudioContext;
  readonly analyser: AnalyserNode;
  readonly output: AudioNode;
  private readonly wave: Float32Array<ArrayBuffer>;
  private voices: Voice[] = [];
  private strips = new Map<number, Strip>();
  private leaving: { strip: Strip; until: number }[] = [];
  private sweeping: ReturnType<typeof setTimeout> | undefined;
  private sustainOn = false;
  private focused = 0;
  private readonly maxVoices: number;
  private readonly shared: Shared;
  private readonly bend: ConstantSourceNode;
  private readonly volume: GainNode;

  constructor(ctx: BaseAudioContext = new AudioContext({ latencyHint: 'interactive' }), maxVoices = MAX_VOICES) {
    this.ctx = ctx;
    this.maxVoices = maxVoices;
    const master = ctx.createGain();
    const rooms = new Map<number, AudioNode>();
    const room = (i: number): AudioNode => {
      const open = rooms.get(i);
      if (open) return open;
      const made = ctx.createConvolver();
      made.buffer = impulse(ctx, ROOMS[i] ?? ROOMS[0]);
      const out = ctx.createGain();
      out.gain.value = 0.8;
      made.connect(out).connect(master);
      rooms.set(i, made);
      return made;
    };
    const noise = noiseBuffer(ctx, 3);
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    hiss.start();
    this.bend = ctx.createConstantSource();
    this.bend.offset.value = 0;
    this.bend.start();
    this.shared = { ctx, out: master, room, bend: this.bend, hiss, noise, curve: tanhCurve() };

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = LIMIT;
    limit.knee.value = 0;
    limit.ratio.value = LIMIT_RATIO;
    limit.attack.value = 0.001;
    limit.release.value = 0.12;
    const trim = ctx.createGain();
    trim.gain.value = 10 ** ((0.6 * LIMIT * (1 - 1 / LIMIT_RATIO)) / 20) / REACH;
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = ceilingCurve();
    this.volume = ctx.createGain();
    this.volume.gain.value = 0.8;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;
    this.wave = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    master.connect(comp).connect(limit).connect(trim).connect(ceiling).connect(this.volume).connect(this.analyser).connect(ctx.destination);
    this.output = ceiling;
  }

  async resume(): Promise<void> {
    if (this.ctx instanceof AudioContext) await this.ctx.resume();
  }

  async suspend(): Promise<void> {
    if (this.ctx instanceof AudioContext) await this.ctx.suspend();
  }

  get awake(): boolean {
    return this.ctx.state === 'running';
  }

  async ticking(): Promise<boolean> {
    const was = this.ctx.currentTime;
    await new Promise((done) => setTimeout(done, STALL));
    return this.ctx.currentTime !== was;
  }

  get heard(): number {
    const { ctx } = this;
    return ctx instanceof AudioContext ? ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) : ctx.currentTime;
  }

  level(): number {
    this.analyser.getFloatTimeDomainData(this.wave);
    let sum = 0;
    for (const s of this.wave) sum += s * s;
    return Math.sqrt(sum / this.wave.length);
  }

  strip(group: number): Strip {
    let strip = this.strips.get(group);
    if (!strip) {
      strip = new Strip(group, this.shared);
      this.strips.set(group, strip);
    }
    return strip;
  }

  getPatch(): Patch {
    return { ...this.strip(this.focused).patch };
  }

  getMacros(): Macros {
    return { ...this.strip(this.focused).macros };
  }

  focus(group: number): void {
    this.focused = group;
  }

  load(patch: Patch, macros: Macros, group = this.focused): void {
    const strip = this.strip(group);
    strip.macros = { ...macros };
    this.use(strip, patch);
  }

  setPatch(patch: Patch): void {
    this.use(this.strip(this.focused), patch);
  }

  setMacro(name: keyof Macros, value: number): void {
    const strip = this.strip(this.focused);
    strip.setMacros({ ...strip.macros, [name]: clamp(value, 0, 1) });
    this.refresh(strip);
  }

  setVolume(value: number): void {
    this.volume.gain.setTargetAtTime(clamp(value, 0, 1) ** 2, this.ctx.currentTime, 0.02);
  }

  noteOn(note: number, velocity = 0.8): void {
    const now = this.ctx.currentTime;
    const strip = this.strip(this.focused);
    for (const v of this.voices) if (v.note === note && !v.seq && v.released === null) v.release(now);
    this.add(note, velocity, now + 0.002, false, strip.patch, strip);
  }

  playAt(note: number, velocity: number, start: number, end: number, patch: Patch, group: number): void {
    this.playOn(this.strip(group), note, velocity, start, end, patch);
  }

  private playOn(strip: Strip, note: number, velocity: number, start: number, end: number, patch: Patch): void {
    const voice = this.add(note, velocity, start, true, patch, strip);
    voice.release(Math.max(start + 0.01, end));
  }

  stopSequenced(): void {
    const now = this.ctx.currentTime;
    for (const v of this.voices) {
      if (!v.seq) continue;
      if (v.start > now) v.kill(now);
      else v.release(now, true);
    }
    this.updateHiss();
  }

  leave(at: number, until = at, share = 1): Trail {
    const old = this.strips;
    if (until > at) for (const strip of old.values()) strip.fade(0, until - fadeTime(at, until, share), until);
    else for (const v of this.voices) if (v.seq) v.release(at, true);
    const ringing = new Set(this.voices.map((v) => v.strip));
    for (const strip of this.strips.values()) this.leaving.push({ strip, until: (until > at || ringing.has(strip) ? until : strip.lastSound) + RING_OUT });
    this.strips = new Map();
    this.updateHiss();
    this.sweep();
    return (note, velocity, start, end, patch, group) => {
      const strip = old.get(group);
      if (strip) this.playOn(strip, note, velocity, start, end, patch);
    };
  }

  enter(at: number, until: number, share = 1): void {
    for (const strip of this.strips.values()) strip.fade(1, at, at + fadeTime(at, until, share), 0);
  }

  click(time: number, accent: boolean): void {
    const o = this.ctx.createOscillator();
    o.frequency.value = accent ? 1760 : 1320;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(accent ? 0.12 : 0.07, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    o.connect(g).connect(this.volume);
    o.start(time);
    o.stop(time + 0.05);
    o.onended = () => g.disconnect();
  }

  noteOff(note: number): void {
    const now = this.ctx.currentTime;
    for (const v of this.voices) {
      if (v.note !== note || v.seq || v.released !== null || v.sustained) continue;
      if (this.sustainOn) v.sustained = true;
      else v.release(now);
    }
    this.updateHiss();
  }

  setSustain(on: boolean): void {
    this.sustainOn = on;
    if (on) return;
    const now = this.ctx.currentTime;
    for (const v of this.voices) if (v.sustained) v.release(now);
    this.updateHiss();
  }

  setBend(semitones: number): void {
    this.bend.offset.setTargetAtTime(semitones * 100, this.ctx.currentTime, 0.01);
  }

  panic(): void {
    const now = this.ctx.currentTime;
    for (const v of this.voices) v.kill(now);
    this.sustainOn = false;
    this.updateHiss();
  }

  activity(): Activity[] {
    const now = this.ctx.currentTime;
    return this.voices.filter((v) => v.start <= now).map((v) => ({ note: v.note, amount: v.envelope(now), group: v.strip.index }));
  }

  get sounding(): number {
    return this.voices.length;
  }

  private add(note: number, velocity: number, time: number, seq: boolean, patch: Patch, strip: Strip): Voice {
    const now = this.ctx.currentTime;
    if (this.voices.length >= this.maxVoices) {
      const oldest = this.voices.find((v) => !v.held(now)) ?? this.voices.find((v) => v.start <= now) ?? this.voices[0];
      if (oldest) {
        oldest.kill(now);
        this.voices = this.voices.filter((v) => v !== oldest);
      }
    }
    const voice = new Voice(this.ctx, strip, seq, patch, note, clamp(velocity, 0, 1), time, seq ? strip.lastSeq : strip.lastLive);
    if (seq) strip.lastSeq = note;
    else strip.lastLive = note;
    voice.whenDone(() => {
      strip.lastSound = this.ctx.currentTime;
      this.voices = this.voices.filter((v) => v !== voice);
      this.updateHiss();
    });
    this.voices.push(voice);
    this.updateHiss();
    return voice;
  }

  private use(strip: Strip, patch: Patch): void {
    strip.setPatch(patch);
    const now = this.ctx.currentTime;
    for (const v of this.voices) if (v.strip === strip) v.use(strip.patch, now);
    this.refresh(strip);
  }

  private refresh(strip: Strip): void {
    const now = this.ctx.currentTime;
    for (const v of this.voices) if (v.strip === strip) v.refresh(now);
  }

  private sweep(): void {
    const now = this.ctx.currentTime;
    clearTimeout(this.sweeping);
    this.leaving = this.leaving.filter(({ strip, until }) => {
      if (now < until || this.voices.some((v) => v.strip === strip)) return true;
      strip.close();
      return false;
    });
    if (this.leaving.length) this.sweeping = setTimeout(() => this.sweep(), 4000);
  }

  private updateHiss(): void {
    const now = this.ctx.currentTime;
    const held = new Set(this.voices.filter((v) => v.held(now)).map((v) => v.strip));
    for (const strip of this.strips.values()) strip.setHiss(held.has(strip));
    for (const { strip } of this.leaving) strip.setHiss(held.has(strip));
  }
}
