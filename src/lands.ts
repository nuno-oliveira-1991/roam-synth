import { isHex, isLight, mix, readable, shadeOf } from './colour.ts';
import { blank, cleanItem, MAX_ITEMS, STARTERS, type Item } from './pixels.ts';

export const LANDS = ['plain', 'desert', 'jungle', 'ancient', 'space', 'water'] as const;

export type Land = (typeof LANDS)[number];

export const LAND_HELP: Record<Land, string> = {
  plain: 'open country, only the hills of the loops',
  desert: 'dunes and cactus',
  jungle: 'broken hills, a river and trees',
  ancient: 'stepped mounds and standing stones',
  space: 'craters and stars',
  water: 'islands and waves',
};

export const COLOURS = ['bg', 'fg', 'low', 'high'] as const;

export type Colours = Record<(typeof COLOURS)[number], string>;

type OwnId = `own:${string}`;

export type LandId = Land | OwnId;

export interface Own {
  id: OwnId;
  name: string;
  base: Land;
  colours: Colours;
  items: Item[];
}

export type Country = Land | Own;

const factory = (raw: unknown): Land | undefined => LANDS.find((l) => l === raw);

const isOwn = (raw: unknown): raw is OwnId => typeof raw === 'string' && /^own:[a-z0-9]+$/.test(raw);

export const landOf = (raw: unknown): LandId => factory(raw) ?? (isOwn(raw) ? raw : 'plain');

export const countryOf = (id: LandId, owns: readonly Own[]): Country => factory(id) ?? owns.find((o) => o.id === id) ?? 'plain';

export const baseOf = (country: Country): Land => (typeof country === 'string' ? country : country.base);

export const idOf = (country: Country): LandId => (typeof country === 'string' ? country : country.id);

export const nameOf = (country: Country): string => (typeof country === 'string' ? country : country.name);

export const helpOf = (country: Country): string => (typeof country === 'string' ? LAND_HELP[country] : `a theme of your own, on the shape of ${country.base}`);

const freshId = (): OwnId => `own:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function unusedName(name: string, owns: readonly Own[], but?: OwnId): string {
  const names = new Set<string>([...LANDS, ...owns.filter((o) => o.id !== but).map((o) => o.name)]);
  if (!names.has(name)) return name;
  for (let n = 2; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`;
}

export function ownFrom(country: Country, colours: Colours, owns: readonly Own[]): Own {
  const base = baseOf(country);
  const items = typeof country === 'string' ? STARTERS[country] : country.items;
  return { id: freshId(), name: unusedName(nameOf(country).replace(/ \d+$/, ''), owns), base, colours: { ...colours }, items: structuredClone(items.length ? items : [blank()]) };
}

export function cleanOwn(raw: unknown): Own | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isOwn(r.id) || typeof r.name !== 'string' || !r.name || !r.colours || typeof r.colours !== 'object') return null;
  const c = r.colours as Record<string, unknown>;
  const pick = (key: keyof Colours, fallback: string): string => (isHex(c[key]) ? c[key] : fallback);
  return {
    id: r.id,
    name: r.name.slice(0, 40),
    base: factory(r.base) ?? 'plain',
    colours: { bg: pick('bg', '#000000'), fg: pick('fg', '#ffffff'), low: pick('low', '#ffffff'), high: pick('high', '#ffffff') },
    items: Array.isArray(r.items) ? r.items.flatMap((i: unknown) => cleanItem(i) ?? []).slice(0, MAX_ITEMS) : [],
  };
}

export function cleanOwns(raw: unknown): Own[] {
  if (!Array.isArray(raw)) return [];
  const owns = raw.flatMap((o: unknown) => cleanOwn(o) ?? []);
  return owns.filter((o, i) => owns.findIndex((p) => p.id === o.id) === i);
}

export function welcome(own: Own, owns: readonly Own[]): Own {
  const there = owns.find((o) => o.id === own.id);
  if (there && JSON.stringify(there) === JSON.stringify(own)) return there;
  return { ...own, id: there ? freshId() : own.id, name: unusedName(own.name, owns) };
}

export function variablesOf({ bg, fg: asked, low, high }: Colours): Record<string, string> {
  const fg = readable(asked, bg, 7);
  return {
    '--bg': bg,
    '--fg': fg,
    '--dim': shadeOf(bg, fg, 0.52, 4.6),
    '--faint': shadeOf(bg, fg, 0.28, 2),
    '--line': mix(bg, fg, 0.12),
    '--line2': mix(bg, fg, 0.22),
    '--hover': mix(bg, fg, 0.05),
    '--low': low,
    '--high': high,
    'color-scheme': isLight(bg) ? 'light' : 'dark',
  };
}
