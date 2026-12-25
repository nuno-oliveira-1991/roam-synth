import { cleanMacros, cleanPatch, type Preset } from './audio/patch.ts';
import { FACTORY } from './audio/presets.ts';
import { cleanOwns, landOf, type LandId, type Own } from './lands.ts';
import { PLACES, soundOf, type Place } from './places.ts';
import { cleanSong, emptySong, type Song, type Sound } from './sequencer.ts';

export type View = 'map' | 'roll' | 'world';

export type Panel = 'loops' | 'stage' | 'knobs';

export type Side = 'places' | 'sounds' | 'themes';

export const STOP_CHOICES = [4, 8, 16, 32, 64, 128] as const;

export const BLEND_CHOICES = [0, 1, 2, 4, 8] as const;

export const FADE_CHOICES = [
  { share: 0, name: 'abrupt', help: 'both places play together at full level for the whole blend, then the old one stops dead' },
  { share: 0.25, name: 'short', help: 'the new place rises over the first quarter of the blend, the old one falls over the last quarter' },
  { share: 0.5, name: 'half', help: 'the new place rises over the first half of the blend, the old one falls over the second' },
  { share: 1, name: 'long', help: 'one place slowly turns into the other over the whole blend' },
] as const;

export interface Stop {
  id: string;
  bars: number;
}

const KEY = 'roam:v1';

const OLD_KEY = 'loam:v1';

const SAVES = 8;

const TRAIL = 40;

export interface Saved {
  starred: string[];
  user: Preset[];
  volume: number;
  view: View;
  world: LandId;
  everywhere: boolean;
  themes: Own[];
  snap: boolean;
  low: number;
  song: Song;
  side: Side;
  panel: Panel;
  placeId: string;
  edited: boolean;
  visit: string;
  places: Place[];
  trip: Stop[];
  blend: number;
  fade: number;
}

export interface News {
  was: Saved;
  now: Saved;
  missed: boolean;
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
  world: 'plain',
  everywhere: false,
  themes: [],
  snap: true,
  low: 48,
  song: emptySong(FIRST),
  side: 'places',
  panel: 'loops',
  placeId: '',
  edited: false,
  visit: 'mine:0',
  places: [],
  trip: [],
  blend: 2,
  fade: 1,
};

export function cleanPlace(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || !r.song || typeof r.song !== 'object') return null;
  return { id: typeof r.id === 'string' ? r.id : '', name: r.name.slice(0, 40), kind: 'mine', song: cleanSong(r.song, FIRST) };
}

const hasLand = (song: unknown): boolean => !!song && typeof song === 'object' && 'land' in song;

function cleanPlaces(raw: unknown): Place[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p: unknown): Place[] => {
    const place = cleanPlace(p);
    if (place && !hasLand((p as Record<string, unknown>).song)) place.song.land = PLACES.find((f) => f.name === place.name.replace(/ \d+$/, ''))?.song.land ?? 'plain';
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

function parse(text: string | null): Record<string, unknown> | null {
  try {
    const raw: unknown = JSON.parse(text ?? 'null');
    return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function clean(r: Record<string, unknown> | null): Saved {
  if (!r) return structuredClone(DEFAULTS);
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
  const themes = cleanOwns(r.themes);
  const known = new Set([...PLACES, ...places].map((p) => p.id));
  const placeId = typeof r.placeId === 'string' && known.has(r.placeId) ? r.placeId : '';
  const factory = PLACES.find((p) => p.id === placeId);
  const song = cleanSong(r.song, fallback);
  if (factory && !hasLand(r.song)) song.land = factory.song.land;
  return {
    starred: Array.isArray(r.starred) ? r.starred.filter((s): s is string => typeof s === 'string') : [],
    user,
    volume: num(r.volume, DEFAULTS.volume, 0, 1),
    view: r.view === 'map' || r.view === 'world' ? r.view : 'roll',
    world: landOf(r.world ?? r.theme),
    everywhere: r.everywhere === true || (r.world === undefined && typeof r.theme === 'string' && r.theme !== 'place'),
    themes,
    snap: r.snap !== false,
    low: Math.round(num(r.low, DEFAULTS.low, 24, 84) / 12) * 12,
    song,
    side: r.side === 'sounds' || r.side === 'themes' ? r.side : 'places',
    panel: r.panel === 'stage' || r.panel === 'knobs' ? r.panel : 'loops',
    placeId,
    edited: r.edited !== false || placeId !== r.placeId,
    visit: typeof r.visit === 'string' && r.visit.startsWith('mine:') ? r.visit : DEFAULTS.visit,
    places,
    trip: cleanTrip(r.trip, known),
    blend: BLEND_CHOICES.find((b) => b === r.blend) ?? DEFAULTS.blend,
    fade: FADE_CHOICES.find((f) => f.share === r.fade)?.share ?? DEFAULTS.fade,
  };
}

interface Save {
  body: string;
  trail: string[];
}

let stored: string | null = null;
let saves: Save[] = [{ body: '', trail: [] }];

const latest = (): Save => saves[saves.length - 1];

function note(text: string | null, body: string, trail: string[]): void {
  stored = text;
  saves = [...saves, { body, trail }].slice(-SAVES);
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY);
  } catch {
    return null;
  }
}

const trailOf = (r: Record<string, unknown> | null): string[] => (Array.isArray(r?.trail) ? r.trail.filter((s): s is string => typeof s === 'string') : []);

function firstVisit(): Saved {
  const state = clean(null);
  const place = PLACES[0];
  if (!place) return state;
  const song = cleanSong(structuredClone(place.song), FIRST);
  const lowest = Math.min(...(song.loops[song.current]?.notes ?? []).map((n) => n.note), 84);
  return { ...state, placeId: place.id, song, low: Math.max(24, Math.floor(lowest / 12) * 12) };
}

export function load(): Saved {
  const text = read();
  const raw = parse(text);
  const state = raw ? clean(raw) : firstVisit();
  saves = [];
  note(text, JSON.stringify(state), trailOf(raw));
  return state;
}

export function news(): News | null {
  const text = read();
  const raw = text === stored ? null : parse(text);
  if (!raw) return null;
  const now = clean(raw);
  const trail = trailOf(raw);
  const last = latest();
  const shared = saves.findLast((s) => trail.includes(s.trail[s.trail.length - 1])) ?? saves[0];
  note(text, JSON.stringify(now), trail);
  return { was: clean(parse(shared.body)), now, missed: shared !== last };
}

export function save(state: Saved): boolean {
  const body = JSON.stringify(state);
  if (body === latest().body && read() === stored) return true;
  const trail = [...latest().trail, Math.random().toString(36).slice(2, 8)].slice(-TRAIL);
  const text = JSON.stringify({ ...state, trail });
  try {
    localStorage.setItem(KEY, text);
  } catch {
    return false;
  }
  note(text, body, trail);
  return true;
}
