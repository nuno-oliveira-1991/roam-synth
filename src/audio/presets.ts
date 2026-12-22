import { BASE, type Category, type Macros, type Patch, type Preset } from './patch.ts';

function make(name: string, category: Category, changes: Partial<Patch>, [tone, space, motion, color]: [number, number, number, number]): Preset {
  return { id: `${category}:${name}`, name, category, patch: { ...BASE, ...changes }, macros: { tone, space, motion, color } satisfies Macros };
}

export const FACTORY: Preset[] = [
  make('amber keys', 'keys', { cutoff: 1600, envAmount: 2.2, decay: 1.6, sustain: 0.35, release: 0.7 }, [0.45, 0.35, 0.3, 0.4]),
  make('worn felt', 'keys', { oscA: 'triangle', oscB: 'sine', mix: 0.4, cutoff: 900, envAmount: 1.5, attack: 0.01, decay: 1.2, sustain: 0.2, release: 0.5, noise: 0.04 }, [0.35, 0.3, 0.45, 0.55]),
  make('paper lantern', 'keys', { oscA: 'square', oscB: 'sine', octaveB: 1, mix: 0.3, cutoff: 1200, resonance: 2, envAmount: 2.5, decay: 0.9, sustain: 0.25 }, [0.55, 0.5, 0.25, 0.3]),
  make('soft bell', 'keys', { oscA: 'sine', oscB: 'triangle', octaveB: 1, mix: 0.5, decay: 2.5, sustain: 0, release: 2, cutoff: 3000, envAmount: 1, sub: 0 }, [0.6, 0.55, 0.2, 0.2]),
  make('old radio', 'keys', { oscA: 'square', oscB: 'sawtooth', cutoff: 700, resonance: 4, keyTrack: 0.8, noise: 0.08, sustain: 0.6 }, [0.4, 0.2, 0.6, 0.8]),
  make('sunday organ', 'keys', { oscA: 'sine', oscB: 'sine', octaveB: 1, sub: 0.5, attack: 0.02, decay: 0.3, sustain: 0.9, release: 0.3, envAmount: 0.3, cutoff: 2500 }, [0.5, 0.45, 0.5, 0.35]),
  make('velvet pluck', 'keys', { oscA: 'sawtooth', oscB: 'sawtooth', detune: 12, decay: 0.5, sustain: 0, release: 0.4, cutoff: 600, envAmount: 3.5, filterDecay: 0.3, resonance: 3 }, [0.5, 0.4, 0.2, 0.45]),
  make('low sun', 'keys', { oscA: 'triangle', oscB: 'sawtooth', octaveB: -1, mix: 0.35, sub: 0.4, cutoff: 800, envAmount: 1.8, decay: 2, sustain: 0.4, release: 1 }, [0.3, 0.45, 0.35, 0.5]),
  make('fog bank', 'pad', { oscA: 'sawtooth', oscB: 'sawtooth', detune: 18, attack: 1.8, decay: 3, sustain: 0.8, release: 3.5, cutoff: 700, envAmount: 0.8, filterDecay: 3, reverb: 6 }, [0.35, 0.75, 0.45, 0.4]),
  make('slow tide', 'pad', { oscA: 'triangle', attack: 2.5, decay: 3, sustain: 0.8, release: 4, cutoff: 900, envAmount: 1.2, filterDecay: 4, reverb: 5 }, [0.45, 0.7, 0.7, 0.3]),
  make('warm room', 'pad', { oscB: 'square', octaveB: -1, mix: 0.3, sub: 0.3, attack: 0.6, sustain: 0.85, release: 1.8, cutoff: 1100, envAmount: 0.6 }, [0.5, 0.5, 0.35, 0.55]),
  make('night bus', 'pad', { oscA: 'square', oscB: 'square', detune: 14, attack: 0.9, sustain: 0.8, release: 2.4, cutoff: 650, resonance: 2, envAmount: 1 }, [0.35, 0.6, 0.55, 0.65]),
  make('long shadow', 'pad', { octaveB: -1, sub: 0.5, attack: 1.5, sustain: 0.8, release: 5, cutoff: 500, envAmount: 1.5, filterDecay: 5, reverb: 7 }, [0.25, 0.8, 0.4, 0.45]),
  make('moss', 'pad', { oscA: 'triangle', oscB: 'sine', octaveB: 1, attack: 1.2, sustain: 0.8, release: 3, cutoff: 1800, envAmount: 0.4, noise: 0.05 }, [0.55, 0.65, 0.5, 0.25]),
  make('choir of fans', 'pad', { oscB: 'sawtooth', detune: 25, noise: 0.12, attack: 2, sustain: 0.85, release: 3, cutoff: 1300, resonance: 5, keyTrack: 1, envAmount: 0.3 }, [0.5, 0.7, 0.6, 0.6]),
  make('dust motes', 'texture', { oscA: 'sine', octaveB: 2, noise: 0.3, attack: 0.3, decay: 1.5, sustain: 0.3, release: 3, cutoff: 2500, resonance: 6, delay: 0.45, feedback: 0.55 }, [0.6, 0.85, 0.5, 0.7]),
  make('rain on glass', 'texture', { oscA: 'triangle', oscB: 'sine', octaveB: 1, attack: 0.002, decay: 0.25, sustain: 0, release: 1.5, cutoff: 4000, envAmount: 1, delay: 0.27, feedback: 0.6, reverb: 5, sub: 0 }, [0.7, 0.8, 0.3, 0.3]),
  make('shimmer field', 'texture', { octaveB: 1, mix: 0.6, attack: 1, sustain: 0.8, release: 4, cutoff: 3000, envAmount: 0.5, delay: 0.5, feedback: 0.65, reverb: 7 }, [0.7, 0.9, 0.55, 0.35]),
  make('broken clock', 'texture', { oscA: 'square', oscB: 'sawtooth', detune: 40, attack: 0.001, decay: 0.15, sustain: 0, release: 0.3, cutoff: 1500, resonance: 8, envAmount: 3, filterDecay: 0.1, delay: 0.375, feedback: 0.5 }, [0.5, 0.55, 0.7, 0.85]),
  make('drift ice', 'texture', { oscA: 'sine', oscB: 'sine', detune: 30, octaveB: 1, mix: 0.45, attack: 3, sustain: 0.9, release: 5, noise: 0.1, reverb: 8 }, [0.6, 0.95, 0.65, 0.2]),
  make('static bloom', 'texture', { oscB: 'square', noise: 0.4, attack: 1.5, sustain: 0.7, release: 3, cutoff: 900, resonance: 7, envAmount: 2, filterDecay: 2.5 }, [0.45, 0.7, 0.8, 0.9]),
  make('tape garden', 'texture', { oscA: 'triangle', detune: 10, noise: 0.15, attack: 0.4, sustain: 0.6, release: 2, cutoff: 1200, envAmount: 1 }, [0.4, 0.6, 0.85, 0.7]),
];
