import { FACTORY } from './audio/presets.ts';
import type { Macros, Preset } from './audio/patch.ts';
import { emptySong, MIX, type Loop, type Mix, type SeqNote, type Song, type Sound } from './sequencer.ts';
import type { Land } from './lands.ts';
import type { Spot } from './walk.ts';

type Wild = Exclude<Land, 'plain'>;

export type Kind = Wild | 'mine';

export interface Place {
  id: string;
  name: string;
  kind: Kind;
  song: Song;
}

const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

export function pitch(name: string): number {
  const m = /^([a-g])(#|b)?(\d)$/.exec(name);
  if (!m) throw new Error(`not a note: ${name}`);
  return (LETTERS[m[1] ?? ''] ?? 0) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
}

export function score(text: string): SeqNote[] {
  return text
    .trim()
    .split(/\s+/)
    .flatMap((token) => {
      const [step, names = '', length = '1', velocity = '0.8'] = token.split(':');
      return names.split('+').map((n) => ({ step: Number(step), note: pitch(n), length: Number(length), velocity: Number(velocity) }));
    });
}

export function soundOf(p: Preset): Sound {
  return { presetId: p.id, name: p.name, patch: { ...p.patch }, macros: { ...p.macros }, edited: false };
}

function sound(name: string, macros: Partial<Macros> = {}): Sound {
  const p = FACTORY.find((x) => x.name === name);
  if (!p) throw new Error(`no preset ${name}`);
  const s = soundOf(p);
  return { ...s, macros: { ...s.macros, ...macros }, edited: Object.keys(macros).length > 0 };
}

interface Layer extends Partial<Mix> {
  play: string;
  bars: number;
  notes: string;
  at: [number, number];
  on?: boolean;
  macros?: Partial<Macros>;
}

interface Setting {
  bpm: number;
  root: number;
  scale: string;
  layers: Layer[];
  route: [number, number][];
  routeBars: number;
  roam?: boolean;
}

const HEADROOM = 0.85;

const spot = ([x, y]: [number, number]): Spot => ({ x, y });

function place(name: string, kind: Wild, setting: Setting): Place {
  const first = FACTORY[0];
  if (!first) throw new Error('no factory presets');
  const song = emptySong(soundOf(first));
  setting.layers.forEach((l, i) => {
    const slot = song.loops[i];
    if (!slot) return;
    const { play, bars, notes, at, on = true, macros, ...mix } = l;
    const level = Math.round((mix.level ?? MIX.level) * HEADROOM * 100) / 100;
    const loop: Loop = { ...slot, ...mix, level, bars, notes: score(notes), sound: sound(play, macros), on, spot: spot(at) };
    song.loops[i] = loop;
  });
  const route = setting.route.map(spot);
  return {
    id: `${kind}:${name}`,
    name,
    kind,
    song: { ...song, land: kind, bpm: setting.bpm, root: setting.root, scale: setting.scale, route, routeBars: setting.routeBars, roam: setting.roam ?? false, you: route[0] ?? song.you },
  };
}

export const PLACES: Place[] = [
  place('first light', 'desert', {
    bpm: 58,
    root: 2,
    scale: 'hijaz',
    routeBars: 32,
    route: [[0.5, 0.55], [0.3, 0.35], [0.5, 0.2], [0.72, 0.4], [0.65, 0.75]],
    layers: [
      { play: 'desert hum', bars: 4, notes: '0:d2+a2:58:.8', at: [0.5, 0.5], level: 0.72 },
      { play: 'dune wind', bars: 3, notes: '0:d3:20:.6 22:a3:22:.8', at: [0.2, 0.25], level: 0.6 },
      { play: 'clay flute', bars: 8, notes: '0:a4:10 12:bb4:3 16:a4:7:.7 24:g4:4:.6 28:f#4:14 64:d5:9 74:c5:3:.7 78:bb4:3:.7 82:a4:14 100:f#4:3:.7 104:g4:4 108:f#4:3:.6 112:eb4:6 118:d4:9', at: [0.68, 0.3], level: 0.7, wander: 0.08 },
      { play: 'gut string', bars: 3, notes: '0:d3:6 6:a3:4:.6 12:d4:6:.7 22:eb4:3:.5 26:d4:8:.6 34:a3:4:.5 38:bb3:3:.5 42:a3:6:.6', at: [0.35, 0.7], chance: 0.85, wander: 0.1, level: 0.54 },
      { play: 'slow tide', bars: 8, notes: '0:d4+a4:40:.6 48:eb4+g4:24:.5 80:d4+f#4:40:.6', at: [0.75, 0.75], level: 0.56 },
      { play: 'earth drum', bars: 4, notes: '0:d2:4:.7 38:d2:4:.4 44:a1:4:.5', at: [0.45, 0.15], level: 0.64, on: false },
    ],
  }),
  place('salt road', 'desert', {
    bpm: 84,
    root: 9,
    scale: 'byzantine',
    routeBars: 32,
    route: [[0.1, 0.6], [0.35, 0.45], [0.6, 0.55], [0.9, 0.35], [0.6, 0.85]],
    layers: [
      { play: 'desert hum', bars: 4, notes: '0:a1+e2:62:.8', at: [0.5, 0.6], level: 0.55 },
      { play: 'skin drum', bars: 1, notes: '0:a2:2:.95 3:e3:1:.45 6:e3:1:.6 8:a2:2:.8 11:e3:1:.4 12:e3:1:.65 14:e3:1:.4', at: [0.4, 0.45], level: 0.68, chance: 0.94 },
      { play: 'ankle bells', bars: 1, notes: '4:a4:1:.6 12:a4:1:.75 15:a4:1:.35', at: [0.3, 0.3], level: 0.55 },
      { play: 'gut string', bars: 4, notes: '0:a3:3 3:bb3:2:.6 5:c#4:3:.8 8:bb3:2:.6 10:a3:5 18:e4:3 21:d4:2:.7 23:c#4:3 26:bb3:2:.6 28:c#4:4 34:a3:2:.6 36:bb3:2:.6 38:c#4:2:.7 40:d4:4 44:c#4:2:.6 46:bb3:2:.6 48:a3:10', at: [0.62, 0.35], level: 0.58, wander: 0.06 },
      { play: 'reed pipe', bars: 8, notes: '32:e4:10 42:f4:4:.7 46:e4:10 58:d4:4:.7 62:c#4:12 96:a4:12 108:g#4:4:.7 112:f4:4:.7 116:e4:12', at: [0.82, 0.5], level: 0.99 },
      { play: 'dune wind', bars: 3, notes: '0:e3:24:.6 24:a3:20:.7', at: [0.12, 0.8], level: 0.5 },
      { play: 'seed shaker', bars: 1, notes: '0:c#4:1:.5 2:c#4:1:.35 4:c#4:1:.7 6:c#4:1:.35 8:c#4:1:.5 10:c#4:1:.35 12:c#4:1:.75 14:c#4:1:.4', at: [0.5, 0.2], level: 0.46, on: false },
    ],
  }),
  place('mirage', 'desert', {
    bpm: 66,
    root: 4,
    scale: 'hijaz',
    roam: true,
    routeBars: 16,
    route: [[0.2, 0.7], [0.4, 0.3], [0.6, 0.65], [0.82, 0.3], [0.75, 0.8]],
    layers: [
      { play: 'long shadow', bars: 4, notes: '0:e2+b2:30:.7 32:f2+c3:28:.6', at: [0.3, 0.55], level: 0.65 },
      { play: 'bowed glass', bars: 3, notes: '0:b4:20:.5 24:g#4:18:.5', at: [0.55, 0.25], level: 0.88 },
      { play: 'thumb piano', bars: 2, notes: '0:e4:2 3:g#4:2:.6 6:b4:2:.7 11:a4:2:.6 16:c5:2:.7 19:b4:2:.5 22:g#4:2:.6 27:f4:2:.5', at: [0.7, 0.65], chance: 0.75, wander: 0.2 },
      { play: 'dune wind', bars: 3, notes: '0:b2:40:.8', at: [0.12, 0.3], level: 0.65 },
      { play: 'reed pipe', bars: 8, notes: '8:b3:12:.7 22:c4:4:.6 26:b3:16:.7 72:e4:10:.7 82:d4:4:.6 86:c4:4:.6 90:b3:20:.7', at: [0.88, 0.35], level: 0.82 },
    ],
  }),
  place('canopy', 'jungle', {
    bpm: 92,
    root: 7,
    scale: 'minor five',
    routeBars: 16,
    route: [[0.25, 0.35], [0.5, 0.2], [0.75, 0.4], [0.6, 0.75], [0.35, 0.7]],
    layers: [
      { play: 'moss', bars: 4, notes: '0:g2+d3+bb3:30:.6 32:f2+c3+f3:28:.6', at: [0.5, 0.5], level: 0.52 },
      { play: 'log drum', bars: 2, notes: '0:g3:2:.9 3:d4:2:.6 6:bb3:2:.7 10:g3:2:.6 12:d4:2:.7 16:g3:2:.9 19:f4:2:.6 22:d4:2:.7 25:bb3:2:.5 28:c4:2:.7', at: [0.38, 0.62], level: 0.63, chance: 0.9, wander: 0.08 },
      { play: 'earth drum', bars: 2, notes: '0:g1:3:.9 10:g1:2:.5 16:g1:3:.8 26:d2:2:.5 28:g1:2:.6', at: [0.5, 0.8], level: 0.68 },
      { play: 'seed shaker', bars: 1, notes: '0:c4:1:.4 2:c4:1:.6 4:c4:1:.4 6:c4:1:.7 8:c4:1:.4 10:c4:1:.6 12:c4:1:.4 14:c4:1:.75 15:c4:1:.3', at: [0.65, 0.68], level: 0.46 },
      { play: 'canopy birds', bars: 3, notes: '3:d6:1:.5 5:f6:1:.6 7:d6:1:.4 21:bb5:1:.5 22:c6:1:.5 35:g6:1:.4 37:g6:1:.4 39:f6:1:.5', at: [0.78, 0.22], level: 0.48, chance: 0.6, wander: 0.4 },
      { play: 'tree frogs', bars: 4, notes: '6:g3:3:.6 12:g3:3:.5 29:bb3:3:.5 44:g3:3:.6 48:g3:2:.4 57:f3:3:.5', at: [0.2, 0.75], level: 0.68, chance: 0.7 },
      { play: 'clay flute', bars: 8, notes: '16:d5:6 22:f5:2:.6 24:d5:8:.8 34:c5:3:.7 38:bb4:4:.7 42:g4:14 80:bb4:4:.7 84:c5:4:.7 88:d5:12 104:c5:2:.6 106:bb4:2:.6 108:g4:14', at: [0.62, 0.35], level: 0.61 },
      { play: 'thumb piano', bars: 3, notes: '0:g4:2 4:bb4:2:.6 7:d5:2:.7 12:c5:2:.6 18:d5:2:.6 24:f5:2:.7 30:d5:2:.5 36:bb4:2:.6 42:c5:2:.5', at: [0.3, 0.3], level: 0.6, wander: 0.12, on: false },
    ],
  }),
  place('night rain', 'jungle', {
    bpm: 62,
    root: 0,
    scale: 'dorian',
    routeBars: 32,
    route: [[0.2, 0.5], [0.45, 0.65], [0.7, 0.5], [0.8, 0.25], [0.45, 0.25]],
    layers: [
      { play: 'night crickets', bars: 1, notes: '0:c4:3:.6 5:c4:3:.5 8:c4:3:.6 13:c4:2:.4', at: [0.25, 0.3], level: 0.62, chance: 0.88 },
      { play: 'rain on glass', bars: 3, notes: '0:g5:1:.5 5:eb5:1:.4 9:c5:1:.5 14:d5:1:.4 20:bb4:1:.5 27:g5:1:.4 31:f5:1:.4 38:c5:1:.5 43:eb5:1:.4', at: [0.6, 0.6], chance: 0.8, wander: 0.35, level: 0.42 },
      { play: 'warm room', bars: 8, notes: '0:c2+g2+eb3:58:.5 64:f2+c3+a3:58:.5', at: [0.45, 0.5], level: 0.7 },
      { play: 'tree frogs', bars: 3, notes: '2:c3:3:.5 7:c3:3:.4 21:eb3:3:.5 33:c3:3:.5 37:c3:3:.4', at: [0.12, 0.72], level: 0.68, chance: 0.75 },
      { play: 'far thunder', bars: 8, notes: '20:c2:16:.6 92:g1:20:.8', at: [0.85, 0.15], level: 0.82, chance: 0.7 },
      { play: 'worn felt', bars: 8, notes: '0:g4:6:.5 8:eb4:6:.45 20:d4:10:.5 40:c4:14:.5 64:a4:6:.5 72:g4:6:.45 84:f4:10:.5 104:eb4:14:.5', at: [0.55, 0.38], level: 0.65, wander: 0.1 },
      { play: 'cave drip', bars: 4, notes: '9:c5:1:.6 30:g5:1:.4 51:d5:1:.5', at: [0.75, 0.8], level: 0.47, wander: 0.3 },
    ],
  }),
  place('stone temple', 'ancient', {
    bpm: 54,
    root: 2,
    scale: 'hirajoshi',
    routeBars: 32,
    route: [[0.5, 0.9], [0.5, 0.6], [0.3, 0.4], [0.5, 0.2], [0.7, 0.4]],
    layers: [
      { play: 'bronze gong', bars: 8, notes: '0:d2:30:.9 64:a2:30:.6', at: [0.5, 0.35], level: 0.77 },
      { play: 'cave choir', bars: 4, notes: '0:d3+a3:30:.7 32:bb2+f3:28:.6', at: [0.5, 0.55], level: 0.5 },
      { play: 'temple bell', bars: 3, notes: '0:d5:8:.5 13:a4:8:.45 24:f5:8:.4 38:e5:8:.4', at: [0.72, 0.3], level: 0.46, wander: 0.15 },
      { play: 'gut string', bars: 4, notes: '0:d4:6:.7 7:e4:2:.5 10:f4:8:.7 24:a4:6:.6 32:bb4:3:.6 36:a4:4:.6 42:f4:4:.5 48:e4:4:.6 53:d4:10:.7', at: [0.3, 0.6], level: 0.54 },
      { play: 'earth drum', bars: 4, notes: '0:d2:6:.9 28:d2:3:.4 32:d2:6:.7 58:a1:2:.4 60:a1:2:.5 62:d2:2:.6', at: [0.25, 0.3], level: 0.68 },
      { play: 'stone click', bars: 3, notes: '6:d4:1:.4 19:a4:1:.35 37:d4:1:.4 40:d4:1:.3', at: [0.8, 0.7], level: 0.55, chance: 0.8 },
    ],
  }),
  place('burial mound', 'ancient', {
    bpm: 72,
    root: 5,
    scale: 'phrygian',
    routeBars: 16,
    route: [[0.3, 0.8], [0.25, 0.4], [0.5, 0.25], [0.75, 0.45], [0.6, 0.8]],
    layers: [
      { play: 'desert hum', bars: 4, notes: '0:f1+c2:62:.9', at: [0.5, 0.5], level: 0.65, macros: { tone: 0.38 } },
      { play: 'earth drum', bars: 2, notes: '0:f1:4:1 6:f1:2:.5 8:c2:3:.7 16:f1:4:.9 20:f1:2:.4 24:c2:3:.7 28:c2:2:.5 30:c2:2:.6', at: [0.4, 0.35], level: 0.73 },
      { play: 'skin drum', bars: 3, notes: '4:c3:1:.6 10:c3:1:.4 12:f3:1:.6 20:c3:1:.6 27:f3:1:.4 28:c3:1:.6 36:c3:1:.6 41:f3:1:.35 44:c3:1:.7 46:c3:1:.4', at: [0.62, 0.35], level: 0.54, chance: 0.9 },
      { play: 'cave choir', bars: 8, notes: '0:f3+ab3+c4:56:.6 64:gb3+bb3+db4:26:.6 96:f3+ab3+c4:28:.6', at: [0.5, 0.7], level: 0.5 },
      { play: 'clay flute', bars: 8, notes: '32:c5:6 38:db5:3:.7 41:c5:7:.8 50:bb4:3:.7 53:ab4:10 96:f4:4:.7 100:gb4:4:.7 104:ab4:4:.7 108:gb4:3:.6 111:f4:14', at: [0.8, 0.6], level: 0.79 },
      { play: 'dune wind', bars: 3, notes: '0:c3:42:.7', at: [0.15, 0.6], level: 0.5 },
    ],
  }),
  place('low orbit', 'space', {
    bpm: 60,
    root: 0,
    scale: 'lydian',
    routeBars: 64,
    route: [[0.5, 0.15], [0.8, 0.3], [0.85, 0.6], [0.5, 0.85], [0.18, 0.6], [0.2, 0.3]],
    layers: [
      { play: 'deep orbit', bars: 8, notes: '0:c2:60:.9 64:d2:60:.8', at: [0.5, 0.5], level: 0.67 },
      { play: 'star field', bars: 4, notes: '0:g4+b4:28:.5 32:f#4+a4:28:.5', at: [0.7, 0.25], level: 0.56 },
      { play: 'shimmer field', bars: 3, notes: '0:c4+g4:22:.5 24:d4+a4:20:.45', at: [0.3, 0.3], level: 0.55 },
      { play: 'soft bell', bars: 8, notes: '0:e5:4:.6 7:b4:4:.5 18:f#5:4:.5 36:g5:4:.45 50:d5:4:.5 70:a5:4:.4 81:e5:4:.5 104:b5:4:.4', at: [0.75, 0.7], level: 0.51, wander: 0.2 },
      { play: 'far signal', bars: 3, notes: '20:b5:3:.4 24:e5:3:.3', at: [0.15, 0.2], level: 0.49, chance: 0.6, wander: 0.2 },
      { play: 'drift ice', bars: 8, notes: '16:e4:40:.5 80:f#4:40:.5', at: [0.25, 0.75], level: 0.57 },
    ],
  }),
  place('far station', 'space', {
    bpm: 100,
    root: 9,
    scale: 'minor',
    routeBars: 16,
    route: [[0.2, 0.3], [0.5, 0.45], [0.8, 0.3], [0.8, 0.7], [0.4, 0.8]],
    layers: [
      { play: 'deep orbit', bars: 4, notes: '0:a1:30:.9 32:f1:28:.9', at: [0.5, 0.55], level: 0.67 },
      { play: 'velvet pluck', bars: 1, notes: '0:a3:1:.8 3:e4:1:.5 6:c4:1:.6 8:a3:1:.7 10:g4:1:.5 13:e4:1:.6', at: [0.4, 0.4], level: 0.33, macros: { space: 0.6 }, wander: 0.05 },
      { play: 'rain on glass', bars: 3, notes: '0:a5:1:.5 6:c6:1:.4 11:e5:1:.5 18:g5:1:.4 24:b5:1:.5 31:e5:1:.4 40:d5:1:.4', at: [0.65, 0.3], level: 0.37, wander: 0.15 },
      { play: 'night bus', bars: 8, notes: '0:a2+e3+c4:60:.5 64:f2+c3+a3:30:.5 96:g2+d3+b3:28:.5', at: [0.5, 0.75], level: 0.55 },
      { play: 'far signal', bars: 4, notes: '28:e5:3:.4 60:a5:3:.35', at: [0.85, 0.2], level: 0.49 },
      { play: 'broken clock', bars: 2, notes: '4:a4:1:.4 12:e4:1:.4 20:a4:1:.4 27:c5:1:.3 28:e4:1:.4', at: [0.2, 0.65], level: 0.43, chance: 0.85 },
      { play: 'earth drum', bars: 1, notes: '0:a1:3:.8 10:a1:2:.5', at: [0.35, 0.6], level: 0.61, on: false },
    ],
  }),
  place('tide cave', 'water', {
    bpm: 56,
    root: 4,
    scale: 'insen',
    routeBars: 32,
    route: [[0.15, 0.5], [0.4, 0.6], [0.65, 0.45], [0.85, 0.6], [0.5, 0.25]],
    layers: [
      { play: 'slow surf', bars: 3, notes: '0:e3:14:.8 24:b2:14:.65', at: [0.2, 0.6], level: 0.72 },
      { play: 'cave drip', bars: 4, notes: '5:e5:1:.6 18:b5:1:.4 33:f5:1:.5 37:e5:1:.35 55:a5:1:.45', at: [0.7, 0.3], level: 0.47, wander: 0.25 },
      { play: 'fog bank', bars: 8, notes: '0:e2+b2+a3:58:.5 64:f2+a2+e3:58:.5', at: [0.5, 0.55], level: 0.46 },
      { play: 'bowed glass', bars: 3, notes: '4:e4:18:.5 28:b4:14:.4', at: [0.6, 0.75], level: 0.63 },
      { play: 'thumb piano', bars: 8, notes: '0:b4:3:.6 5:a4:3:.5 12:e4:3:.6 32:f4:3:.5 36:a4:3:.5 42:b4:3:.6 64:d5:3:.5 69:b4:3:.5 76:a4:3:.6 98:e4:3:.5 104:f4:3:.45 110:e4:3:.6', at: [0.35, 0.3], level: 0.65, wander: 0.12 },
      { play: 'temple bell', bars: 8, notes: '48:e5:8:.4 112:b4:8:.4', at: [0.85, 0.5], level: 0.38 },
    ],
  }),
  place('ice shelf', 'water', {
    bpm: 50,
    root: 11,
    scale: 'minor five',
    roam: true,
    routeBars: 16,
    route: [[0.3, 0.3], [0.6, 0.2], [0.78, 0.5], [0.55, 0.8], [0.25, 0.65]],
    layers: [
      { play: 'drift ice', bars: 4, notes: '0:b3+f#4:28:.6 32:a3+e4:28:.55', at: [0.4, 0.4], level: 0.62 },
      { play: 'deep orbit', bars: 4, notes: '0:b1:60:.8', at: [0.5, 0.6], level: 0.60 },
      { play: 'dune wind', bars: 3, notes: '0:f#3:22:.7 24:b3:20:.6', at: [0.2, 0.75], level: 0.6 },
      { play: 'soft bell', bars: 3, notes: '0:f#5:4:.5 11:d5:4:.4 21:b4:4:.5 34:e5:4:.4', at: [0.72, 0.35], level: 0.51, wander: 0.2, chance: 0.85 },
      { play: 'stone click', bars: 4, notes: '7:b4:1:.35 31:f#4:1:.3 46:b4:1:.4', at: [0.65, 0.72], level: 0.55, chance: 0.7 },
    ],
  }),
  place('last ember', 'ancient', {
    bpm: 70,
    root: 7,
    scale: 'major five',
    routeBars: 16,
    route: [[0.35, 0.6], [0.4, 0.35], [0.6, 0.35], [0.65, 0.6]],
    layers: [
      { play: 'ember crackle', bars: 3, notes: '1:b3:1:.6 4:g4:1:.4 5:b4:1:.7 13:b3:1:.5 17:e4:1:.6 18:g3:1:.4 26:b4:1:.5 29:b3:1:.7 36:g4:1:.4 41:d4:1:.6 44:b4:1:.5', at: [0.5, 0.5], level: 0.53, chance: 0.75, wander: 0.4 },
      { play: 'low sun', bars: 4, notes: '0:g2+d3:14:.6 16:e2+b2:14:.6 32:a2+e3:14:.6 48:d2+a2:14:.6', at: [0.42, 0.6], level: 0.61 },
      { play: 'thumb piano', bars: 2, notes: '0:g4:2:.7 4:b4:2:.6 7:d5:2:.6 12:b4:2:.5 16:a4:2:.6 20:d5:2:.6 23:e5:2:.5 28:d5:2:.5', at: [0.6, 0.6], level: 0.65, wander: 0.1 },
      { play: 'clay flute', bars: 8, notes: '32:d5:8:.7 40:e5:4:.6 44:d5:8:.7 54:b4:4:.6 58:a4:4:.6 62:g4:14:.7 100:a4:4:.6 104:b4:12:.7', at: [0.68, 0.35], level: 0.56 },
      { play: 'night crickets', bars: 1, notes: '2:b3:3:.4 7:b3:3:.4 10:b3:3:.35', at: [0.15, 0.25], level: 0.62, chance: 0.85 },
      { play: 'skin drum', bars: 2, notes: '0:g2:2:.7 10:d3:1:.4 16:g2:2:.6 24:d3:1:.4 26:d3:1:.35', at: [0.3, 0.42], level: 0.5 },
    ],
  }),
];
