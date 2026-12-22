import { clamp, type Patch, type Wave } from './patch.ts';

export interface Wiring {
  out: AudioNode;
  bend: AudioNode;
  filterLfo: AudioNode;
  noise: AudioBuffer;
}

const WEIGHT: Record<Wave, number> = { sine: 1, triangle: 0.95, sawtooth: 0.6, square: 0.45 };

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

export class Voice {
  readonly note: number;
  readonly velocity: number;
  readonly start: number;
  released: number | null = null;
  sustained = false;
  seq = false;
  readonly baseCutoff: number;
  readonly filter: BiquadFilterNode;
  private readonly amp: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly detunes: AudioParam[] = [];
  private readonly patch: Patch;
  private readonly wiring: Wiring;
  private heldLevel = 0;
  private onEnd: () => void = () => {};

  constructor(ctx: AudioContext, wiring: Wiring, patch: Patch, note: number, velocity: number, color: number, toneMult: number, time: number, from: number | null) {
    this.note = note;
    this.velocity = velocity;
    this.start = time;
    this.patch = patch;
    this.wiring = wiring;
    const f = hz(note);
    const drift = () => (Math.random() * 2 - 1) * patch.drift;
    const spread = patch.detune * (0.4 + color * 1.2);
    const mix = clamp(patch.mix + (color - 0.5) * 0.3, 0, 1);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = patch.filterType;
    this.filter.Q.value = patch.resonance;
    this.baseCutoff = patch.cutoff * 2 ** (((note - 60) / 12) * patch.keyTrack);
    this.filter.frequency.value = clamp(this.baseCutoff * toneMult, 30, 18000);
    wiring.filterLfo.connect(this.filter.detune);

    this.amp = ctx.createGain();
    this.amp.gain.value = 0;
    this.filter.connect(this.amp).connect(wiring.out);

    const glideFrom = patch.glide > 0.001 && from !== null && from !== note ? hz(from) / f : 1;
    const osc = (wave: Wave, freq: number, cents: number, level: number, always = false): OscillatorNode | null => {
      if (level <= 0.001 && !always) return null;
      const o = ctx.createOscillator();
      o.type = wave;
      o.frequency.value = freq;
      if (glideFrom !== 1) {
        o.frequency.setValueAtTime(freq * glideFrom, time);
        o.frequency.exponentialRampToValueAtTime(freq, time + patch.glide);
      }
      o.detune.value = cents;
      if (level > 0.001) {
        const g = ctx.createGain();
        g.gain.value = level * WEIGHT[wave];
        o.connect(g).connect(this.filter);
      }
      wiring.bend.connect(o.detune);
      this.detunes.push(o.detune);
      this.sources.push(o);
      return o;
    };
    const fm = patch.fm > 0.001;
    const a = osc(patch.oscA, f, drift() - spread / 2, Math.cos((mix * Math.PI) / 2), fm);
    const fb = f * 2 ** patch.octaveB;
    const b = osc(patch.oscB, fb, drift() + spread / 2, Math.sin((mix * Math.PI) / 2), fm);
    if (fm && a && b) {
      const depth = ctx.createGain();
      depth.gain.value = patch.fm ** 2 * 6 * fb;
      b.connect(depth).connect(a.frequency);
    }
    osc('sine', f / 2, drift() * 0.5, patch.sub * 0.7);

    if (patch.noise > 0.001) {
      const n = ctx.createBufferSource();
      n.buffer = wiring.noise;
      n.loop = true;
      const g = ctx.createGain();
      g.gain.value = patch.noise * 0.6;
      n.connect(g).connect(this.filter);
      this.sources.push(n);
    }

    const peak = 0.16 * (0.35 + 0.65 * velocity);
    const attack = Math.max(0.002, patch.attack);
    const amp = this.amp.gain;
    amp.setValueAtTime(0, time);
    amp.linearRampToValueAtTime(peak, time + attack);
    amp.setTargetAtTime(peak * patch.sustain, time + attack, patch.decay / 3);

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

  setTone(mult: number, now: number): void {
    this.filter.frequency.setTargetAtTime(clamp(this.baseCutoff * mult, 30, 18000), now, 0.03);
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

  private cleanup(): void {
    for (const p of this.detunes) this.wiring.bend.disconnect(p);
    this.wiring.filterLfo.disconnect(this.filter.detune);
    this.amp.disconnect();
    this.onEnd();
  }
}
