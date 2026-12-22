import { cleanMacros, cleanPatch, type Preset } from './audio/patch.ts';
import { FACTORY } from './audio/presets.ts';
import { cleanSong, emptySong, type Song, type Sound } from './sequencer.ts';

export type View = 'map' | 'roll';

const KEY = 'roam:v1';

const OLD_KEY = 'loam:v1';

export interface Saved {
  starred: string[];
  user: Preset[];
  volume: number;
  view: View;
  low: number;
  song: Song;
}

const FIRST: Sound = (() => {
  const p = FACTORY[0];
  if (!p) throw new Error('no factory presets');
  return { presetId: p.id, name: p.name, patch: { ...p.patch }, macros: { ...p.macros }, edited: false };
})();

export const DEFAULTS: Saved = {
  starred: [],
  user: [],
  volume: 0.8,
  view: 'roll',
  low: 48,
  song: emptySong(FIRST),
};

export function load(): Saved {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY) ?? 'null');
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object') return structuredClone(DEFAULTS);
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const user = Array.isArray(r.user)
    ? r.user.flatMap((u: unknown): Preset[] => {
        if (!u || typeof u !== 'object') return [];
        const p = u as Record<string, unknown>;
        if (typeof p.id !== 'string' || typeof p.name !== 'string') return [];
        return [{ id: p.id, name: p.name, category: 'user', patch: cleanPatch(p.patch), macros: cleanMacros(p.macros, FIRST.macros) }];
      })
    : [];
  const oldId = typeof r.presetId === 'string' ? r.presetId : '';
  const oldPreset = [...FACTORY, ...user].find((p) => p.id === oldId);
  const fallback: Sound = oldPreset
    ? { presetId: oldId, name: oldPreset.name, patch: cleanPatch(r.patch), macros: cleanMacros(r.macros, FIRST.macros), edited: r.edited === true }
    : FIRST;
  return {
    starred: Array.isArray(r.starred) ? r.starred.filter((s): s is string => typeof s === 'string') : [],
    user,
    volume: num(r.volume, DEFAULTS.volume, 0, 1),
    view: r.view === 'map' ? 'map' : 'roll',
    low: Math.round(num(r.low, DEFAULTS.low, 24, 72) / 12) * 12,
    song: cleanSong(r.song, fallback),
  };
}

export function save(state: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    return;
  }
}
