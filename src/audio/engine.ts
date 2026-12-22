import { BASE, clamp, type Macros, type Patch } from './patch.ts';
import { Voice, type Wiring } from './voice.ts';

const MAX_VOICES = 24;

export interface Activity {
  note: number;
  amount: number;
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

function lfo(ctx: AudioContext, rate: number, target: AudioParam): { osc: OscillatorNode; depth: GainNode } {
  const osc = ctx.createOscillator();
  osc.frequency.value = rate;
  const depth = ctx.createGain();
  depth.gain.value = 0;
  osc.connect(depth).connect(target);
  osc.start();
  return { osc, depth };
}

export class Engine {
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;
  private patch: Patch = { ...BASE };
  private macros: Macros = { tone: 0.5, space: 0.5, motion: 0.5, color: 0.5 };
  private voices: Voice[] = [];
  private sustainOn = false;
  private reverbLength = 0;
  private lastNote: number | null = null;
  private group = 0;
  private readonly wiring: Wiring;
  private readonly vibrato: { osc: OscillatorNode; depth: GainNode };
  private readonly drive: GainNode;
  private readonly makeup: GainNode;
  private readonly low: BiquadFilterNode;
  private readonly high: BiquadFilterNode;
  private readonly wow: ReturnType<typeof lfo>;
  private readonly flutter: ReturnType<typeof lfo>;
  private readonly sway: ReturnType<typeof lfo>;
  private readonly chorusL: ReturnType<typeof lfo>;
  private readonly chorusR: ReturnType<typeof lfo>;
  private readonly chorusWet: GainNode;
  private readonly filterLfo: ReturnType<typeof lfo>;
  private readonly bend: ConstantSourceNode;
  private readonly dry: GainNode;
  private readonly revSend: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly delSend: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly fbL: GainNode;
  private readonly fbR: GainNode;
  private readonly hiss: GainNode;
  private readonly volume: GainNode;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const ctx = this.ctx;
    const bus = ctx.createGain();
    this.drive = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.curve = tanhCurve();
    shaper.oversample = '2x';
    this.makeup = ctx.createGain();
    this.low = ctx.createBiquadFilter();
    this.low.type = 'lowshelf';
    this.low.frequency.value = 220;
    this.high = ctx.createBiquadFilter();
    this.high.type = 'highshelf';
    this.high.frequency.value = 3200;
    const tape = ctx.createDelay(0.05);
    tape.delayTime.value = 0.006;
    bus.connect(this.drive).connect(shaper).connect(this.makeup).connect(this.low).connect(this.high).connect(tape);
    this.wow = lfo(ctx, 0.45, tape.delayTime);
    this.flutter = lfo(ctx, 6.1, tape.delayTime);
    this.sway = lfo(ctx, 0.11, tape.delayTime);

    const pre = ctx.createGain();
    tape.connect(pre);
    this.chorusWet = ctx.createGain();
    this.chorusWet.connect(pre);
    const voice = (time: number, rate: number, pan: number) => {
      const d = ctx.createDelay(0.05);
      d.delayTime.value = time;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      tape.connect(d).connect(p).connect(this.chorusWet);
      return lfo(ctx, rate, d.delayTime);
    };
    this.chorusL = voice(0.014, 0.33, -0.7);
    this.chorusR = voice(0.019, 0.27, 0.7);

    const master = ctx.createGain();
    this.dry = ctx.createGain();
    pre.connect(this.dry).connect(master);

    this.revSend = ctx.createGain();
    this.convolver = ctx.createConvolver();
    const revOut = ctx.createGain();
    revOut.gain.value = 0.8;
    pre.connect(this.revSend).connect(this.convolver).connect(revOut).connect(master);

    this.delSend = ctx.createGain();
    this.delayL = ctx.createDelay(2);
    this.delayR = ctx.createDelay(2);
    this.fbL = ctx.createGain();
    this.fbR = ctx.createGain();
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 3200;
    const delOut = ctx.createGain();
    const panL = ctx.createStereoPanner();
    panL.pan.value = -0.6;
    const panR = ctx.createStereoPanner();
    panR.pan.value = 0.6;
    pre.connect(this.delSend).connect(this.delayL);
    this.delayL.connect(panL).connect(delOut);
    this.delayL.connect(this.fbL).connect(this.delayR);
    this.delayR.connect(panR).connect(delOut);
    this.delayR.connect(this.fbR).connect(damp).connect(this.delayL);
    delOut.connect(master);
    delOut.connect(this.revSend);

    const noise = noiseBuffer(ctx, 3);
    const hissSrc = ctx.createBufferSource();
    hissSrc.buffer = noise;
    hissSrc.loop = true;
    const hissTone = ctx.createBiquadFilter();
    hissTone.type = 'bandpass';
    hissTone.frequency.value = 5200;
    hissTone.Q.value = 0.6;
    this.hiss = ctx.createGain();
    this.hiss.gain.value = 0;
    hissSrc.connect(hissTone).connect(this.hiss).connect(master);
    hissSrc.start();

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    this.volume = ctx.createGain();
    this.volume.gain.value = 0.8;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;
    master.connect(comp).connect(this.volume).connect(this.analyser).connect(ctx.destination);

    this.bend = ctx.createConstantSource();
    this.bend.offset.value = 0;
    this.bend.start();
    const pitch = ctx.createGain();
    this.bend.connect(pitch);
    this.vibrato = { osc: ctx.createOscillator(), depth: ctx.createGain() };
    this.vibrato.osc.frequency.value = 5;
    this.vibrato.depth.gain.value = 0;
    this.vibrato.osc.connect(this.vibrato.depth).connect(pitch);
    this.vibrato.osc.start();
    const filterLfoTarget = ctx.createGain();
    this.filterLfo = { osc: ctx.createOscillator(), depth: filterLfoTarget };
    this.filterLfo.osc.frequency.value = 0.2;
    this.filterLfo.osc.connect(filterLfoTarget);
    this.filterLfo.osc.start();

    this.wiring = { out: bus, bend: pitch, filterLfo: filterLfoTarget, noise };
    this.setPatch(this.patch);
  }

  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  get awake(): boolean {
    return this.ctx.state === 'running';
  }

  getPatch(): Patch {
    return { ...this.patch };
  }

  getMacros(): Macros {
    return { ...this.macros };
  }

  load(patch: Patch, macros: Macros, group = this.group): void {
    this.macros = { ...macros };
    this.group = group;
    this.setPatch(patch);
  }

  setPatch(patch: Patch): void {
    this.patch = { ...patch };
    const now = this.ctx.currentTime;
    for (const v of this.voices) if (v.group === this.group) v.use(this.patch, now);
    this.delayL.delayTime.setTargetAtTime(patch.delay, now, 0.05);
    this.delayR.delayTime.setTargetAtTime(patch.delay, now, 0.05);
    this.fbL.gain.setTargetAtTime(patch.feedback, now, 0.05);
    this.fbR.gain.setTargetAtTime(patch.feedback, now, 0.05);
    this.vibrato.osc.frequency.setTargetAtTime(patch.vibRate, now, 0.05);
    this.vibrato.depth.gain.setTargetAtTime(patch.vibDepth, now, 0.05);
    if (Math.abs(patch.reverb - this.reverbLength) > 0.05) {
      this.reverbLength = patch.reverb;
      this.convolver.buffer = impulse(this.ctx, patch.reverb);
    }
    this.applyMacros();
  }

  setMacro(name: keyof Macros, value: number): void {
    this.macros[name] = clamp(value, 0, 1);
    this.applyMacros();
  }

  setVolume(value: number): void {
    this.volume.gain.setTargetAtTime(clamp(value, 0, 1) ** 2, this.ctx.currentTime, 0.02);
  }

  noteOn(note: number, velocity = 0.8): void {
    const now = this.ctx.currentTime;
    for (const v of this.voices) if (v.note === note && !v.seq && v.released === null) v.release(now);
    this.add(note, velocity, now + 0.002, false, this.patch, this.group);
  }

  playAt(note: number, velocity: number, start: number, end: number, patch: Patch = this.patch, group = this.group): void {
    const voice = this.add(note, velocity, start, true, patch, group);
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

  private add(note: number, velocity: number, time: number, seq: boolean, patch: Patch, group: number): Voice {
    const now = this.ctx.currentTime;
    if (this.voices.length >= MAX_VOICES) {
      const oldest = this.voices.find((v) => !v.held(now)) ?? this.voices.find((v) => v.start <= now) ?? this.voices[0];
      if (oldest) {
        oldest.kill(now);
        this.voices = this.voices.filter((v) => v !== oldest);
      }
    }
    const voice = new Voice(this.ctx, this.wiring, patch, group, note, clamp(velocity, 0, 1), this.macros.color, this.toneMult(), time, this.lastNote);
    voice.seq = seq;
    this.lastNote = note;
    voice.whenDone(() => {
      this.voices = this.voices.filter((v) => v !== voice);
      this.updateHiss();
    });
    this.voices.push(voice);
    this.updateHiss();
    return voice;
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
    return this.voices.filter((v) => v.start <= now).map((v) => ({ note: v.note, amount: v.envelope(now) }));
  }

  get sounding(): number {
    return this.voices.length;
  }

  private toneMult(): number {
    return 2 ** ((this.macros.tone - 0.5) * 4);
  }

  private applyMacros(): void {
    const { tone, space, motion, color } = this.macros;
    const now = this.ctx.currentTime;
    const to = (p: AudioParam, v: number) => p.setTargetAtTime(v, now, 0.04);
    const mult = this.toneMult();
    for (const v of this.voices) v.refresh(color, mult, now);
    to(this.low.gain, (0.5 - tone) * 6);
    to(this.high.gain, (tone - 0.5) * 10);

    to(this.dry.gain, 1 - space * 0.3);
    to(this.revSend.gain, space ** 1.2 * 0.9);
    to(this.delSend.gain, space ** 1.5 * 0.35);

    to(this.wow.depth.gain, motion * 0.0022);
    to(this.flutter.depth.gain, motion * 0.00025);
    to(this.sway.depth.gain, motion * 0.0018);
    to(this.chorusL.depth.gain, 0.0006 + motion * 0.0025);
    to(this.chorusR.depth.gain, 0.0006 + motion * 0.0025);
    to(this.chorusWet.gain, 0.15 + motion * 0.45);
    to(this.filterLfo.osc.frequency, 0.08 + motion * 0.35);
    to(this.filterLfo.depth.gain, motion * 600);

    const drive = 1 + color ** 1.5 * 7;
    to(this.drive.gain, drive);
    to(this.makeup.gain, 1 / (1 + (drive - 1) * 0.3));
    this.updateHiss();
  }

  private updateHiss(): void {
    const now = this.ctx.currentTime;
    const on = this.voices.some((v) => v.held(now)) ? 1 : 0;
    this.hiss.gain.setTargetAtTime(on * this.macros.color * 0.012, now, on ? 0.05 : 0.6);
  }
}
