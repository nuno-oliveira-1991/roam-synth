import { BASE, clamp, type Macros, type Patch } from './patch.ts';
import type { Wiring } from './voice.ts';

export const ROOMS = [0.8, 3, 6, 10] as const;

export const UNITY = 0.7;

export interface Shared {
  ctx: BaseAudioContext;
  out: AudioNode;
  room: (i: number) => AudioNode;
  bend: AudioNode;
  hiss: AudioNode;
  noise: AudioBuffer;
  curve: Float32Array<ArrayBuffer>;
}

export function roomMix(seconds: number): number[] {
  const mix = ROOMS.map(() => 0);
  const above = ROOMS.findIndex((r) => r >= seconds);
  if (above <= 0) {
    mix[above === 0 ? 0 : ROOMS.length - 1] = 1;
    return mix;
  }
  const lo = ROOMS[above - 1] ?? 1;
  const hi = ROOMS[above] ?? lo;
  const t = Math.log(seconds / lo) / Math.log(hi / lo);
  mix[above - 1] = Math.cos((t * Math.PI) / 2);
  mix[above] = Math.sin((t * Math.PI) / 2);
  return mix;
}

interface Fade {
  from: number;
  to: number;
  start: number;
  end: number;
}

const FADE_STEPS = 24;

function faded({ from, to, start, end }: Fade, at: number): number {
  const t = end > start ? clamp((at - start) / (end - start), 0, 1) : 1;
  return Math.sqrt(from * from * (1 - t) + to * to * t);
}

export class Strip {
  readonly index: number;
  readonly live: Wiring;
  readonly seq: Wiring;
  patch: Patch = { ...BASE };
  macros: Macros = { tone: 0.5, space: 0.5, motion: 0.5, color: 0.5 };
  lastLive: number | null = null;
  lastSeq: number | null = null;
  lastSound = -Infinity;
  private level = UNITY;
  private near = 1;
  private hissing = false;
  private readonly ctx: BaseAudioContext;
  private readonly shared: Shared;
  private readonly oscillators: OscillatorNode[] = [];
  private readonly ends: AudioNode[] = [];
  private readonly liveIn: GainNode;
  private readonly seqIn: GainNode;
  private readonly fader: GainNode;
  private fading: Fade = { from: 1, to: 1, start: 0, end: 0 };
  private readonly tremolo: { osc: OscillatorNode; depth: GainNode };
  private readonly air: BiquadFilterNode;
  private readonly nearGain: GainNode;
  private readonly nearPan: StereoPannerNode;
  private readonly far: GainNode;
  private readonly drive: GainNode;
  private readonly makeup: GainNode;
  private readonly low: BiquadFilterNode;
  private readonly high: BiquadFilterNode;
  private readonly wow: GainNode;
  private readonly flutter: GainNode;
  private readonly sway: GainNode;
  private readonly chorusL: GainNode;
  private readonly chorusR: GainNode;
  private readonly chorusWet: GainNode;
  private readonly filterLfo: { osc: OscillatorNode; depth: GainNode };
  private readonly vibrato: { osc: OscillatorNode; depth: GainNode };
  private readonly levelGain: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly dry: GainNode;
  private readonly revSend: GainNode;
  private readonly roomSends = new Map<number, GainNode>();
  private readonly delSend: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly fbL: GainNode;
  private readonly fbR: GainNode;
  private readonly hiss: GainNode;
  private readonly detach: () => void;

  constructor(index: number, shared: Shared) {
    this.index = index;
    this.shared = shared;
    const ctx = shared.ctx;
    this.ctx = ctx;

    this.liveIn = ctx.createGain();
    this.seqIn = ctx.createGain();
    this.fader = ctx.createGain();
    this.seqIn.connect(this.fader);
    this.tremolo = this.lfo(4);
    this.tremolo.depth.connect(this.liveIn.gain);
    this.tremolo.depth.connect(this.seqIn.gain);

    this.air = ctx.createBiquadFilter();
    this.air.type = 'lowpass';
    this.air.Q.value = -3;
    this.air.frequency.value = 20000;
    this.nearGain = ctx.createGain();
    this.nearPan = ctx.createStereoPanner();
    this.far = ctx.createGain();
    this.far.gain.value = 0;

    this.drive = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.curve = shared.curve;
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
    this.liveIn.connect(this.drive);
    this.fader.connect(this.air).connect(this.nearGain).connect(this.nearPan).connect(this.drive);
    this.drive.connect(shaper).connect(this.makeup).connect(this.low).connect(this.high).connect(tape);
    this.wow = this.wobble(0.45, tape.delayTime);
    this.flutter = this.wobble(6.1, tape.delayTime);
    this.sway = this.wobble(0.11, tape.delayTime);

    this.levelGain = ctx.createGain();
    this.panner = ctx.createStereoPanner();
    tape.connect(this.levelGain);
    this.levelGain.connect(this.panner);
    this.chorusWet = ctx.createGain();
    this.chorusWet.connect(this.levelGain);
    const chorus = (time: number, rate: number, pan: number): GainNode => {
      const d = ctx.createDelay(0.05);
      d.delayTime.value = time;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      tape.connect(d).connect(p).connect(this.chorusWet);
      return this.wobble(rate, d.delayTime);
    };
    this.chorusL = chorus(0.014, 0.33, -0.7);
    this.chorusR = chorus(0.019, 0.27, 0.7);

    this.dry = ctx.createGain();
    this.panner.connect(this.dry).connect(shared.out);

    this.revSend = ctx.createGain();
    this.panner.connect(this.revSend);
    this.fader.connect(this.far).connect(this.revSend);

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
    this.panner.connect(this.delSend).connect(this.delayL);
    this.delayL.connect(panL).connect(delOut);
    this.delayL.connect(this.fbL).connect(this.delayR);
    this.delayR.connect(panR).connect(delOut);
    this.delayR.connect(this.fbR).connect(damp).connect(this.delayL);
    delOut.connect(shared.out);
    delOut.connect(this.revSend);

    const hissTone = ctx.createBiquadFilter();
    hissTone.type = 'bandpass';
    hissTone.frequency.value = 5200;
    hissTone.Q.value = 0.6;
    this.hiss = ctx.createGain();
    this.hiss.gain.value = 0;
    shared.hiss.connect(hissTone).connect(this.hiss).connect(shared.out);

    this.vibrato = this.lfo(5);
    const bent = ctx.createGain();
    shared.bend.connect(bent);
    this.vibrato.depth.connect(bent);
    this.filterLfo = this.lfo(0.2);
    this.live = { out: this.liveIn, bend: bent, filterLfo: this.filterLfo.depth, noise: shared.noise };
    this.seq = { out: this.seqIn, bend: this.vibrato.depth, filterLfo: this.filterLfo.depth, noise: shared.noise };

    this.ends.push(this.dry, delOut, this.hiss);
    this.detach = () => {
      shared.bend.disconnect(bent);
      shared.hiss.disconnect(hissTone);
    };
    this.apply();
  }

  get toneMult(): number {
    return 2 ** ((this.macros.tone - 0.5) * 4);
  }

  get color(): number {
    return this.macros.color;
  }

  setPatch(patch: Patch): void {
    this.patch = { ...patch };
    this.apply();
  }

  setMacros(macros: Macros): void {
    this.macros = { ...macros };
    this.apply();
  }

  mix(level: number, pan: number): void {
    this.level = level;
    const now = this.ctx.currentTime;
    this.levelGain.gain.setTargetAtTime((level / UNITY) ** 2, now, 0.03);
    this.panner.pan.setTargetAtTime(clamp(pan, -1, 1), now, 0.03);
    this.setFar(now, 0.03);
    this.setHiss(this.hissing);
  }

  fade(to: number, start: number, end: number, from = faded(this.fading, start)): void {
    this.fading = { from, to, start, end };
    const { gain } = this.fader;
    gain.cancelScheduledValues(start);
    gain.setValueAtTime(from, start);
    for (let i = 1; i <= FADE_STEPS; i++) {
      const at = start + ((end - start) * i) / FADE_STEPS;
      gain.linearRampToValueAtTime(faded(this.fading, at), at);
    }
  }

  hear(near: number, pan: number, at: number, smooth: number): void {
    this.near = near;
    this.nearGain.gain.setTargetAtTime(near, at, smooth);
    this.nearPan.pan.setTargetAtTime(clamp(pan, -1, 1), at, smooth);
    this.air.frequency.setTargetAtTime(600 * (20000 / 600) ** Math.sqrt(near), at, smooth);
    this.setFar(at, smooth);
    this.setHiss(this.hissing);
  }

  private setFar(at: number, smooth: number): void {
    this.far.gain.setTargetAtTime((1 - this.near) * Math.sqrt(this.near) * 0.6 * (this.level / UNITY) ** 2, at, smooth);
  }

  setHiss(on: boolean): void {
    this.hissing = on;
    this.hiss.gain.setTargetAtTime(on ? this.macros.color * 0.012 * (this.level / UNITY) ** 2 * this.near : 0, this.ctx.currentTime, on ? 0.05 : 0.6);
  }

  close(): void {
    for (const o of this.oscillators) o.stop();
    for (const e of [...this.ends, ...this.roomSends.values()]) e.disconnect();
    this.detach();
  }

  private openRoom(i: number): GainNode {
    const send = this.ctx.createGain();
    send.gain.value = 0;
    this.revSend.connect(send).connect(this.shared.room(i));
    this.roomSends.set(i, send);
    return send;
  }

  private lfo(rate: number): { osc: OscillatorNode; depth: GainNode } {
    const osc = this.ctx.createOscillator();
    osc.frequency.value = rate;
    const depth = this.ctx.createGain();
    depth.gain.value = 0;
    osc.connect(depth);
    osc.start();
    this.oscillators.push(osc);
    return { osc, depth };
  }

  private wobble(rate: number, target: AudioParam): GainNode {
    const { depth } = this.lfo(rate);
    depth.connect(target);
    return depth;
  }

  private apply(): void {
    const { tone, space, motion, color } = this.macros;
    const p = this.patch;
    const now = this.ctx.currentTime;
    const to = (param: AudioParam, v: number, tc = 0.04) => param.setTargetAtTime(v, now, tc);
    to(this.low.gain, (0.5 - tone) * 6);
    to(this.high.gain, (tone - 0.5) * 10);

    to(this.dry.gain, 1 - space * 0.3);
    to(this.revSend.gain, space ** 1.2 * 0.9);
    to(this.delSend.gain, space ** 1.5 * 0.35);
    roomMix(p.reverb).forEach((v, i) => {
      const send = this.roomSends.get(i) ?? (v > 0 ? this.openRoom(i) : null);
      if (send) to(send.gain, v);
    });
    to(this.delayL.delayTime, p.delay, 0.05);
    to(this.delayR.delayTime, p.delay, 0.05);
    to(this.fbL.gain, p.feedback, 0.05);
    to(this.fbR.gain, p.feedback, 0.05);

    to(this.wow.gain, motion * 0.0022);
    to(this.flutter.gain, motion * 0.00025);
    to(this.sway.gain, motion * 0.0018);
    to(this.chorusL.gain, 0.0006 + motion * 0.0025);
    to(this.chorusR.gain, 0.0006 + motion * 0.0025);
    to(this.chorusWet.gain, 0.15 + motion * 0.45);
    to(this.filterLfo.osc.frequency, 0.08 + motion * 0.35);
    to(this.filterLfo.depth.gain, motion * 600);
    to(this.vibrato.osc.frequency, p.vibRate);
    to(this.vibrato.depth.gain, p.vibDepth);
    to(this.tremolo.osc.frequency, p.tremRate);
    to(this.tremolo.depth.gain, p.tremDepth / 2);
    to(this.liveIn.gain, 1 - p.tremDepth / 2);
    to(this.seqIn.gain, 1 - p.tremDepth / 2);

    const drive = 1 + color ** 1.5 * 7;
    to(this.drive.gain, drive);
    to(this.makeup.gain, 1 / (1 + (drive - 1) * 0.3));
    this.setHiss(this.hissing);
  }
}
