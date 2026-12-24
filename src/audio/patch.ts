import type { Land } from '../lands.ts';

export type Wave = 'sine' | 'triangle' | 'sawtooth' | 'square' | 'reed' | 'string' | 'choir' | 'glass' | 'organ' | 'pulse';

export type FilterType = 'lowpass' | 'bandpass' | 'highpass';

export type Category = 'keys' | 'pad' | 'texture' | 'hit' | 'nature' | 'user';

export interface Patch {
  oscA: Wave;
  oscB: Wave;
  filterType: FilterType;
  mix: number;
  octaveB: number;
  tuneB: number;
  body: number;
  detune: number;
  wide: number;
  sub: number;
  noise: number;
  fm: number;
  gain: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  cutoff: number;
  resonance: number;
  envAmount: number;
  filterDecay: number;
  keyTrack: number;
  drift: number;
  glide: number;
  vibRate: number;
  vibDepth: number;
  pitchEnv: number;
  pitchDecay: number;
  tremDepth: number;
  tremRate: number;
  reverb: number;
  delay: number;
  feedback: number;
}

export type NumKey = { [K in keyof Patch]: Patch[K] extends number ? K : never }[keyof Patch];

export interface Macros {
  tone: number;
  space: number;
  motion: number;
  color: number;
}

export const MACROS: (keyof Macros)[] = ['tone', 'space', 'motion', 'color'];

export const MACRO_HELP: Record<keyof Macros, string> = {
  tone: 'tone · dark to bright: filter cutoff and tilt',
  space: 'space · dry to far: reverb and echo',
  motion: 'motion · still to moving: tape wow, chorus and filter drift',
  color: 'color · clean to worn: saturation, detune and hiss',
};

export interface Preset {
  id: string;
  name: string;
  category: Category;
  land?: Land;
  patch: Patch;
  macros: Macros;
}

export interface ParamSpec {
  key: NumKey;
  label: string;
  group: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  log?: boolean;
  help: string;
}

export const PARAMS: ParamSpec[] = [
  { key: 'mix', label: 'b lvl', group: 'osc', min: 0, max: 1, step: 0.01, unit: '', help: 'level of oscillator b against a' },
  { key: 'octaveB', label: 'b oct', group: 'osc', min: -1, max: 2, step: 1, unit: '', help: 'octave of oscillator b' },
  { key: 'tuneB', label: 'b tune', group: 'osc', min: -12, max: 12, step: 0.05, unit: 'st', help: 'tuning of oscillator b in semitones: a fifth at 7, bells and gongs in between with fm' },
  { key: 'body', label: 'body', group: 'osc', min: 0, max: 1, step: 0.01, unit: '', help: 'level of the oscillators: at 0 only the noise is left, for wind, water and shakers' },
  { key: 'detune', label: 'detune', group: 'osc', min: 0, max: 50, step: 0.5, unit: 'ct', help: 'spread between a and b, in cents' },
  { key: 'wide', label: 'wide', group: 'osc', min: 0, max: 1, step: 0.01, unit: '', help: 'doubles a, one to the left and one to the right, detune apart: at 0 there is only one' },
  { key: 'sub', label: 'sub', group: 'osc', min: 0, max: 1, step: 0.01, unit: '', help: 'sine an octave below' },
  { key: 'noise', label: 'noise', group: 'osc', min: 0, max: 1, step: 0.01, unit: '', help: 'breath of noise in each voice' },
  { key: 'drift', label: 'drift', group: 'osc', min: 0, max: 20, step: 0.5, unit: 'ct', help: 'random tuning of each voice, like an old oscillator' },
  { key: 'fm', label: 'fm', group: 'osc', min: 0, max: 1, step: 0.01, unit: '', help: 'b bends the pitch of a: bells, metal and growl; turn b level down to hear only a' },
  { key: 'gain', label: 'gain', group: 'amp', min: 0, max: 4, step: 0.05, unit: 'x', help: 'loudness of the sound itself' },
  { key: 'attack', label: 'attack', group: 'amp', min: 0.001, max: 5, step: 0.001, unit: 's', log: true, help: 'time to full level' },
  { key: 'decay', label: 'decay', group: 'amp', min: 0.02, max: 6, step: 0.001, unit: 's', log: true, help: 'time to fall to sustain' },
  { key: 'sustain', label: 'sustain', group: 'amp', min: 0, max: 1, step: 0.01, unit: '', help: 'level while held' },
  { key: 'release', label: 'release', group: 'amp', min: 0.02, max: 8, step: 0.01, unit: 's', log: true, help: 'time to fade after letting go' },
  { key: 'cutoff', label: 'cutoff', group: 'filter', min: 80, max: 12000, step: 1, unit: 'hz', log: true, help: 'filter cutoff before tone' },
  { key: 'resonance', label: 'reso', group: 'filter', min: 0.1, max: 12, step: 0.1, unit: '', help: 'filter peak at the cutoff' },
  { key: 'envAmount', label: 'env', group: 'filter', min: 0, max: 5, step: 0.05, unit: 'oct', help: 'how far the filter opens on each note' },
  { key: 'filterDecay', label: 'env dec', group: 'filter', min: 0.02, max: 6, step: 0.01, unit: 's', log: true, help: 'how fast the filter closes again' },
  { key: 'keyTrack', label: 'track', group: 'filter', min: 0, max: 1, step: 0.01, unit: '', help: 'higher notes open the filter more' },
  { key: 'glide', label: 'glide', group: 'mod', min: 0, max: 2, step: 0.005, unit: 's', help: 'each note slides in from the pitch of the one before' },
  { key: 'vibDepth', label: 'vibrato', group: 'mod', min: 0, max: 100, step: 1, unit: 'ct', help: 'how far the pitch wobbles' },
  { key: 'vibRate', label: 'vib rate', group: 'mod', min: 0.1, max: 12, step: 0.05, unit: 'hz', log: true, help: 'how fast the pitch wobbles' },
  { key: 'pitchEnv', label: 'drop', group: 'mod', min: -24, max: 24, step: 0.1, unit: 'st', help: 'each note starts this far above its pitch and falls to it: drums; below 0 it rises: drips and birds' },
  { key: 'pitchDecay', label: 'drop dec', group: 'mod', min: 0.005, max: 2, step: 0.001, unit: 's', log: true, help: 'how fast the drop reaches the pitch' },
  { key: 'tremDepth', label: 'tremolo', group: 'mod', min: 0, max: 1, step: 0.01, unit: '', help: 'how far the level pulses' },
  { key: 'tremRate', label: 'trem rt', group: 'mod', min: 0.05, max: 40, step: 0.01, unit: 'hz', log: true, help: 'how fast the level pulses: slow for breathing, fast for insects' },
  { key: 'reverb', label: 'room', group: 'fx', min: 0.5, max: 10, step: 0.1, unit: 's', help: 'length of the reverb tail' },
  { key: 'delay', label: 'echo', group: 'fx', min: 0.05, max: 1.2, step: 0.005, unit: 's', help: 'time between echoes' },
  { key: 'feedback', label: 'repeats', group: 'fx', min: 0, max: 0.85, step: 0.01, unit: '', help: 'how long the echoes go on' },
];

export const WAVES: Wave[] = ['sine', 'triangle', 'sawtooth', 'square', 'reed', 'string', 'choir', 'glass', 'organ', 'pulse'];

export const FILTERS: FilterType[] = ['lowpass', 'bandpass', 'highpass'];

export const BASE: Patch = {
  oscA: 'sawtooth',
  oscB: 'triangle',
  filterType: 'lowpass',
  mix: 0.5,
  octaveB: 0,
  tuneB: 0,
  body: 1,
  detune: 8,
  wide: 0,
  sub: 0.2,
  noise: 0.02,
  fm: 0,
  gain: 1,
  attack: 0.005,
  decay: 1.2,
  sustain: 0.5,
  release: 0.6,
  cutoff: 1400,
  resonance: 1,
  envAmount: 2,
  filterDecay: 0.8,
  keyTrack: 0.5,
  drift: 4,
  glide: 0,
  vibRate: 5,
  vibDepth: 0,
  pitchEnv: 0,
  pitchDecay: 0.08,
  tremDepth: 0,
  tremRate: 4,
  reverb: 3,
  delay: 0.35,
  feedback: 0.3,
};

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function sameSound(preset: Preset, patch: Patch, macros: Macros): boolean {
  if (preset.patch.oscA !== patch.oscA || preset.patch.oscB !== patch.oscB || preset.patch.filterType !== patch.filterType) return false;
  if (PARAMS.some((spec) => Math.abs(preset.patch[spec.key] - patch[spec.key]) > spec.step / 2)) return false;
  return MACROS.every((m) => Math.abs(preset.macros[m] - macros[m]) < 0.005);
}

export function cleanPatch(raw: unknown): Patch {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const patch: Patch = { ...BASE };
  for (const spec of PARAMS) {
    const v = src[spec.key];
    if (typeof v === 'number' && Number.isFinite(v)) patch[spec.key] = clamp(v, spec.min, spec.max);
  }
  for (const k of ['oscA', 'oscB'] as const) {
    const v = src[k];
    if (typeof v === 'string' && (WAVES as string[]).includes(v)) patch[k] = v as Wave;
  }
  const f = src.filterType;
  if (typeof f === 'string' && (FILTERS as string[]).includes(f)) patch.filterType = f as FilterType;
  return patch;
}

export function cleanMacros(raw: unknown, fallback: Macros): Macros {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...fallback };
  for (const k of MACROS) {
    const v = src[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = clamp(v, 0, 1);
  }
  return out;
}
