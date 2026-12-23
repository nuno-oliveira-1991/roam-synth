import { cleanMacros, cleanPatch, type Preset } from './audio/patch.ts';
import { FACTORY } from './audio/presets.ts';
import { PLACES, soundOf, type Place } from './places.ts';
import { cleanSong, emptySong, type Song, type Sound } from './sequencer.ts';

export type View = 'map' | 'roll';

export type Side = 'places' | 'sounds';

export const STOP_CHOICES = [4, 8, 16, 32] as const;

export interface Stop {
  id: string;
  bars: number;
}

const KEY = 'roam:v1';

const OLD_KEY = 'loam:v1';

export interface Saved {
  starred: string[];
  user: Preset[];
  volume: number;
  view: View;
  low: number;
  song: Song;
  side: Side;
  placeId: string;
  edited: boolean;
  places: Place[];
  trip: Stop[];
}

export const FIRST: Sound = (() => {
  const p = FACTORY[0];
  if (!p) throw new Error('no factory presets');
  return soundOf(p);
})();

export const DEFAULTS: Saved = {
  starred: [],
  user: [],
  volume: 0.8,
  view: 'roll',
  low: 48,
  song: emptySong(FIRST),
  side: 'places',
  placeId: '',
  edited: false,
  places: [],
  trip: [],
};

export function cleanPlace(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || !r.song || typeof r.song !== 'object') return null;
  return { id: typeof r.id === 'string' ? r.id : '', name: r.name.slice(0, 40), kind: 'mine', song: cleanSong(r.song, FIRST) };
}

function cleanPlaces(raw: unknown): Place[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p: unknown): Place[] => {
    const place = cleanPlace(p);
    return place?.id.startsWith('mine:') ? [place] : [];
  });
}

function cleanTrip(raw: unknown, known: ReadonlySet<string>): Stop[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s: unknown): Stop[] => {
    if (!s || typeof s !== 'object') return [];
    const r = s as Record<string, unknown>;
    const bars = STOP_CHOICES.find((b) => b === r.bars) ?? 8;
    return typeof r.id === 'string' && known.has(r.id) ? [{ id: r.id, bars }] : [];
  });
}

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
  const places = cleanPlaces(r.places);
  const known = new Set([...PLACES, ...places].map((p) => p.id));
  const placeId = typeof r.placeId === 'string' && known.has(r.placeId) ? r.placeId : '';
  return {
    starred: Array.isArray(r.starred) ? r.starred.filter((s): s is string => typeof s === 'string') : [],
    user,
    volume: num(r.volume, DEFAULTS.volume, 0, 1),
    view: r.view === 'map' ? 'map' : 'roll',
    low: Math.round(num(r.low, DEFAULTS.low, 24, 72) / 12) * 12,
    song: cleanSong(r.song, fallback),
    side: r.side === 'sounds' ? 'sounds' : 'places',
    placeId,
    edited: r.edited !== false || placeId !== r.placeId,
    places,
    trip: cleanTrip(r.trip, known),
  };
}

export function save(state: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    return;
  }
}
