import { Envelope } from './envelope.ts';
import { clamp, type Patch, type Wave } from './patch.ts';
import type { Strip } from './strip.ts';
import { setWave } from './waves.ts';

export interface Wiring {
  out: AudioNode;
  bend: AudioNode;
  filterLfo: AudioNode;
  noise: AudioBuffer;
}

const WEIGHT: Record<Wave, number> = { sine: 1, triangle: 0.95, sawtooth: 0.6, square: 0.45, reed: 1, string: 1, choir: 1, glass: 1, organ: 1, pulse: 1 };

const SMOOTH = 0.03;

export const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

function put(param: AudioParam, value: number, now: number | null): void {
  if (now === null) param.value = value;
  else param.setTargetAtTime(value, now, SMOOTH);
}

interface Osc {
  osc: OscillatorNode;
  level: GainNode;
  drift: number;
  wave: Wave;
}

export class Voice {
  readonly note: number;
  readonly velocity: number;
  readonly start: number;
  readonly strip: Strip;
  readonly seq: boolean;
  released: number | null = null;
  sustained = false;
  private patch: Patch;
  private baseCutoff = 0;
  private readonly filter: BiquadFilterNode;
  private readonly amp: GainNode;
  private readonly loudness: Envelope;
  private readonly opening: Envelope;
  private readonly a: Osc;
  private readonly b: Osc;
  private readonly sub: Osc;
  private readonly twin: Osc | null;
  private readonly sides: { left: StereoPannerNode; right: StereoPannerNode } | null;
  private readonly bFreq: number;
  private readonly noise: GainNode;
  private readonly fm: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly wiring: Wiring;
  private onEnd: () => void = () => {};

  constructor(ctx: BaseAudioContext, strip: Strip, seq: boolean, patch: Patch, note: number, velocity: number, time: number, from: number | null) {
    const wiring = seq ? strip.seq : strip.live;
    this.note = note;
    this.velocity = velocity;
    this.start = time;
    this.strip = strip;
    this.seq = seq;
    this.patch = patch;
    this.wiring = wiring;
    const f = hz(note);
    this.bFreq = f * 2 ** (patch.octaveB + patch.tuneB / 12);

    this.filter = ctx.createBiquadFilter();
    wiring.filterLfo.connect(this.filter.detune);
    this.amp = ctx.createGain();
    this.amp.gain.value = 0;
    this.filter.connect(this.amp).connect(wiring.out);

    const glideFrom = patch.glide > 0.001 && from !== null && from !== note ? hz(from) / f : 1;
    const osc = (freq: number, drift: number, into: AudioNode = this.filter): Osc => {
      const o = ctx.createOscillator();
      o.frequency.value = freq;
      if (patch.pitchEnv !== 0) {
        o.frequency.setValueAtTime(freq * 2 ** (patch.pitchEnv / 12), time);
        o.frequency.setTargetAtTime(freq, time, patch.pitchDecay / 4);
      } else if (glideFrom !== 1) {
        o.frequency.setValueAtTime(freq * glideFrom, time);
        o.frequency.exponentialRampToValueAtTime(freq, time + patch.glide);
      }
      const level = ctx.createGain();
      o.connect(level).connect(into);
      wiring.bend.connect(o.detune);
      this.sources.push(o);
      return { osc: o, level, drift, wave: 'sine' };
    };
    const random = () => Math.random() * 2 - 1;
    this.sides = patch.wide > 0 ? { left: ctx.createStereoPanner(), right: ctx.createStereoPanner() } : null;
    this.sides?.left.connect(this.filter);
    this.sides?.right.connect(this.filter);
    this.a = osc(f, random(), this.sides?.left);
    this.twin = this.sides ? osc(f, random(), this.sides.right) : null;
    this.b = osc(this.bFreq, random());
    this.sub = osc(f / 2, random() * 0.5);
    this.fm = ctx.createGain();
    this.b.osc.connect(this.fm).connect(this.a.osc.frequency);
    if (this.twin) this.fm.connect(this.twin.osc.frequency);

    const n = ctx.createBufferSource();
    n.buffer = wiring.noise;
    n.loop = true;
    this.noise = ctx.createGain();
    n.connect(this.noise).connect(this.filter);
    this.sources.push(n);

    this.apply(strip.color, strip.toneMult, null);

    const attack = Math.max(0.002, patch.attack);
    this.loudness = new Envelope(this.amp.gain, 0.16 * patch.gain * (0.35 + 0.65 * velocity), time, attack, patch.sustain, patch.decay / 3);
    this.opening = new Envelope(this.filter.detune, patch.envAmount * 1200 * (0.5 + 0.5 * velocity), time, Math.max(0.004, attack * 0.6), 0.1, patch.filterDecay / 3);

    for (const s of this.sources) {
      if (s instanceof AudioBufferSourceNode) s.start(time, Math.random() * wiring.noise.duration);
      else s.start(time);
    }
    const last = this.sources[this.sources.length - 1];
    if (last) last.onended = () => this.cleanup();
  }

  whenDone(fn: () => void): void {
    this.onEnd = fn;
  }

  held(now: number): boolean {
    return this.released === null || this.released > now;
  }

  use(patch: Patch, now: number): void {
    const was = this.patch;
    this.patch = patch;
    if (this.released !== null || now < this.loudness.risen) return;
    if (patch.sustain === was.sustain && patch.decay === was.decay) return;
    this.loudness.head(patch.sustain, now, patch.decay / 3);
  }

  refresh(now: number): void {
    this.apply(this.strip.color, this.strip.toneMult, now);
  }

  release(at: number, force = false): void {
    if (this.released !== null && !(force && this.released > at)) return;
    this.released = at;
    const fall = Math.max(0.01, this.patch.release / 5);
    this.loudness.head(0, at, fall);
    this.opening.head(0, at, fall);
    for (const s of this.sources) s.stop(at + this.patch.release * 1.4 + 0.03);
  }

  kill(at: number): void {
    this.released = at;
    this.loudness.cut(at, 0.03);
    for (const s of this.sources) s.stop(at + 0.05);
  }

  envelope(now: number): number {
    return this.velocity * this.loudness.level(now);
  }

  private apply(color: number, toneMult: number, now: number | null): void {
    const p = this.patch;
    const spread = p.detune * (0.4 + color * 1.2);
    const mix = clamp(p.mix + (color - 0.5) * 0.3, 0, 1);
    if (this.filter.type !== p.filterType) this.filter.type = p.filterType;
    this.wave(this.a, p.oscA);
    this.wave(this.b, p.oscB);
    put(this.filter.Q, p.resonance, now);
    this.baseCutoff = p.cutoff * 2 ** (((this.note - 60) / 12) * p.keyTrack);
    put(this.filter.frequency, clamp(this.baseCutoff * toneMult, 30, 18000), now);
    put(this.a.level.gain, Math.cos((mix * Math.PI) / 2) * WEIGHT[p.oscA] * p.body, now);
    if (this.twin && this.sides) {
      this.wave(this.twin, p.oscA);
      put(this.twin.level.gain, Math.cos((mix * Math.PI) / 2) * WEIGHT[p.oscA] * p.body, now);
      put(this.twin.osc.detune, this.twin.drift * p.drift + spread * 0.65, now);
      put(this.sides.left.pan, -p.wide, now);
      put(this.sides.right.pan, p.wide, now);
    }
    put(this.b.level.gain, Math.sin((mix * Math.PI) / 2) * WEIGHT[p.oscB] * p.body, now);
    put(this.sub.level.gain, p.sub * 0.7 * p.body, now);
    put(this.a.osc.detune, this.a.drift * p.drift - spread / 2, now);
    put(this.b.osc.detune, this.b.drift * p.drift + spread / 2, now);
    put(this.sub.osc.detune, this.sub.drift * p.drift, now);
    put(this.noise.gain, p.noise * (0.6 + 1.2 * (1 - p.body)), now);
    put(this.fm.gain, p.fm > 0.001 ? p.fm ** 2 * 6 * this.bFreq : 0, now);
  }

  private wave(o: Osc, wave: Wave): void {
    if (o.wave === wave) return;
    o.wave = wave;
    setWave(o.osc, wave);
  }

  private cleanup(): void {
    for (const o of [this.a, this.b, this.sub, ...(this.twin ? [this.twin] : [])]) this.wiring.bend.disconnect(o.osc.detune);
    this.wiring.filterLfo.disconnect(this.filter.detune);
    this.amp.disconnect();
    this.onEnd();
  }
}
