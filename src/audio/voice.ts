import { clamp, type Patch, type Wave } from './patch.ts';
import type { Strip } from './strip.ts';

export interface Wiring {
  out: AudioNode;
  bend: AudioNode;
  filterLfo: AudioNode;
  noise: AudioBuffer;
}

const WEIGHT: Record<Wave, number> = { sine: 1, triangle: 0.95, sawtooth: 0.6, square: 0.45 };

const SMOOTH = 0.03;

export const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

function hold(param: AudioParam, at: number): void {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(at);
  } else {
    const v = param.value;
    param.cancelScheduledValues(at);
    param.setValueAtTime(v, at);
  }
}

function put(param: AudioParam, value: number, now: number | null): void {
  if (now === null) param.value = value;
  else param.setTargetAtTime(value, now, SMOOTH);
}

interface Osc {
  osc: OscillatorNode;
  level: GainNode;
  drift: number;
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
  private readonly peak: number;
  private readonly a: Osc;
  private readonly b: Osc;
  private readonly sub: Osc;
  private readonly bFreq: number;
  private readonly noise: GainNode;
  private readonly fm: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly wiring: Wiring;
  private heldLevel = 0;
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
    const osc = (freq: number, drift: number): Osc => {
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
      o.connect(level).connect(this.filter);
      wiring.bend.connect(o.detune);
      this.sources.push(o);
      return { osc: o, level, drift };
    };
    const random = () => Math.random() * 2 - 1;
    this.a = osc(f, random());
    this.b = osc(this.bFreq, random());
    this.sub = osc(f / 2, random() * 0.5);
    this.sub.osc.type = 'sine';
    this.fm = ctx.createGain();
    this.b.osc.connect(this.fm).connect(this.a.osc.frequency);

    const n = ctx.createBufferSource();
    n.buffer = wiring.noise;
    n.loop = true;
    this.noise = ctx.createGain();
    n.connect(this.noise).connect(this.filter);
    this.sources.push(n);

    this.apply(strip.color, strip.toneMult, null);

    this.peak = 0.16 * patch.gain * (0.35 + 0.65 * velocity);
    const attack = Math.max(0.002, patch.attack);
    const amp = this.amp.gain;
    amp.setValueAtTime(0, time);
    amp.linearRampToValueAtTime(this.peak, time + attack);
    amp.setTargetAtTime(this.peak * patch.sustain, time + attack, patch.decay / 3);

    const env = patch.envAmount * 1200 * (0.5 + 0.5 * velocity);
    const d = this.filter.detune;
    d.setValueAtTime(0, time);
    d.linearRampToValueAtTime(env, time + Math.max(0.004, attack * 0.6));
    d.setTargetAtTime(env * 0.1, time + Math.max(0.004, attack * 0.6), patch.filterDecay / 3);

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
    const attack = Math.max(0.002, was.attack);
    if (this.released !== null || now < this.start + attack) return;
    if (patch.sustain === was.sustain && patch.decay === was.decay) return;
    hold(this.amp.gain, now);
    this.amp.gain.setTargetAtTime(this.peak * patch.sustain, now, patch.decay / 3);
  }

  refresh(now: number): void {
    this.apply(this.strip.color, this.strip.toneMult, now);
  }

  release(at: number, force = false): void {
    if (this.released !== null && !(force && this.released > at)) return;
    this.released = null;
    this.heldLevel = this.envelope(at);
    this.released = at;
    const tc = Math.max(0.01, this.patch.release / 5);
    hold(this.amp.gain, at);
    this.amp.gain.setTargetAtTime(0, at, tc);
    hold(this.filter.detune, at);
    this.filter.detune.setTargetAtTime(0, at, tc);
    for (const s of this.sources) s.stop(at + this.patch.release * 1.4 + 0.03);
  }

  kill(at: number): void {
    this.heldLevel = this.envelope(at);
    this.released = at - this.patch.release;
    hold(this.amp.gain, at);
    this.amp.gain.linearRampToValueAtTime(0, at + 0.03);
    for (const s of this.sources) s.stop(at + 0.05);
  }

  envelope(now: number): number {
    const p = this.patch;
    if (this.released !== null && now >= this.released) return this.heldLevel * Math.exp(-(now - this.released) / Math.max(0.01, p.release / 5));
    const t = now - this.start;
    if (t < 0) return 0;
    const attack = Math.max(0.002, p.attack);
    if (t < attack) return this.velocity * clamp(t / attack, 0, 1);
    return this.velocity * (p.sustain + (1 - p.sustain) * Math.exp(-(t - attack) / Math.max(0.01, p.decay / 3)));
  }

  private apply(color: number, toneMult: number, now: number | null): void {
    const p = this.patch;
    const spread = p.detune * (0.4 + color * 1.2);
    const mix = clamp(p.mix + (color - 0.5) * 0.3, 0, 1);
    if (this.filter.type !== p.filterType) this.filter.type = p.filterType;
    if (this.a.osc.type !== p.oscA) this.a.osc.type = p.oscA;
    if (this.b.osc.type !== p.oscB) this.b.osc.type = p.oscB;
    put(this.filter.Q, p.resonance, now);
    this.baseCutoff = p.cutoff * 2 ** (((this.note - 60) / 12) * p.keyTrack);
    put(this.filter.frequency, clamp(this.baseCutoff * toneMult, 30, 18000), now);
    put(this.a.level.gain, Math.cos((mix * Math.PI) / 2) * WEIGHT[p.oscA] * p.body, now);
    put(this.b.level.gain, Math.sin((mix * Math.PI) / 2) * WEIGHT[p.oscB] * p.body, now);
    put(this.sub.level.gain, p.sub * 0.7 * p.body, now);
    put(this.a.osc.detune, this.a.drift * p.drift - spread / 2, now);
    put(this.b.osc.detune, this.b.drift * p.drift + spread / 2, now);
    put(this.sub.osc.detune, this.sub.drift * p.drift, now);
    put(this.noise.gain, p.noise * (0.6 + 1.2 * (1 - p.body)), now);
    put(this.fm.gain, p.fm > 0.001 ? p.fm ** 2 * 6 * this.bFreq : 0, now);
  }

  private cleanup(): void {
    for (const o of [this.a, this.b, this.sub]) this.wiring.bend.disconnect(o.osc.detune);
    this.wiring.filterLfo.disconnect(this.filter.detune);
    this.amp.disconnect();
    this.onEnd();
  }
}
