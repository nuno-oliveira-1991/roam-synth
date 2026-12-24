import { baseOf, type Country, type Land } from '../lands.ts';
import { INKS, isBlank, inkAt, SIDE, type Height, type Item, type InkKey } from '../pixels.ts';
import { away, WIDE, type Spot } from '../walk.ts';
import type { Ink } from './ink.ts';
import { noise3 } from './noise.ts';

type Stroke = number[];

interface Mark {
  strokes: Stroke[];
  item?: Item;
  from: number;
  to: number;
  often: number;
}

export interface Planted {
  x: number;
  y: number;
  mark: Mark;
}

export interface World {
  sites: readonly (Spot & { land: Country })[];
  rest: Country;
}

export type Ground = Country | World;

const whole = (ground: Ground): ground is Country => typeof ground === 'string' || !('sites' in ground);

type Relief = (u: number, v: number) => number;

const ring = (x: number, y: number, r: number, sides = 10): Stroke =>
  Array.from({ length: sides + 1 }, (_, i) => (i / sides) * Math.PI * 2).flatMap((a) => [x + Math.cos(a) * r, y + Math.sin(a) * r]);

const smooth = (t: number): number => t * t * (3 - 2 * t);

const CRATERS = [
  [-1.75, -0.55, 0.3],
  [-1.05, 0.62, 0.24],
  [-0.62, -0.62, 0.16],
  [0.15, 0.72, 0.17],
  [0.6, -0.5, 0.27],
  [1.32, 0.38, 0.38],
  [1.95, -0.62, 0.2],
  [-2.2, 0.5, 0.22],
  [2.35, 0.55, 0.18],
] as const;

const MOUNDS = [
  [-1.55, -0.42, 0.44, 0.12],
  [-0.7, 0.62, 0.32, -0.2],
  [0.95, -0.5, 0.36, 0.3],
  [1.75, 0.4, 0.5, -0.08],
] as const;

const RELIEF: Record<Land, Relief> = {
  plain: () => 0,
  desert: (u, v) => {
    const across = (v * 1.55 + u * 0.4 + noise3(u * 0.75, v * 0.6, 3.1) * 0.75) * 2.1;
    const t = across - Math.floor(across);
    const crest = smooth(t < 0.74 ? t / 0.74 : (1 - t) / 0.26);
    return crest * (0.3 + 0.2 * noise3(u * 0.9, v * 0.9, 8.4)) - 0.04;
  },
  jungle: (u, v) => {
    const bank = v - 0.34 * Math.sin(u * 1.55 + 0.6) - 0.16 * Math.sin(u * 3.7);
    const broken = 0.34 * Math.abs(noise3(u * 2.1, v * 2.1, 5.2)) + 0.2 * Math.abs(noise3(u * 4.6, v * 4.6, 9.7));
    return 0.08 + broken - 0.62 * Math.exp(-((bank / 0.1) ** 2));
  },
  ancient: (u, v) =>
    MOUNDS.reduce((top, [x, y, size, turn]) => {
      const [a, b] = [u - x, v - y];
      const away = Math.max(Math.abs(a * Math.cos(turn) - b * Math.sin(turn)), Math.abs(a * Math.sin(turn) + b * Math.cos(turn))) / size;
      if (away >= 1) return top;
      const stair = (1 - away) * 4;
      return Math.max(top, ((Math.floor(stair) + smooth(Math.min(1, (stair % 1) * 3))) / 4) * 0.72);
    }, 0),
  space: (u, v) =>
    CRATERS.reduce((sum, [x, y, size]) => {
      const away = Math.hypot(u - x, v - y) / size;
      if (away > 1.7) return sum;
      return sum + 0.42 * Math.exp(-(((away - 1) / 0.2) ** 2)) - (away < 1 ? 0.3 * (1 - away * away) : 0);
    }, 0),
  water: (u, v) => 1.05 * Math.max(0, noise3(u * 1.7, v * 1.7, 2.6) - 0.08) - 0.16,
};

const MARKS: Record<Land, Mark[]> = {
  plain: [],
  desert: [
    { strokes: [[0, 7, 0, -8], [-5, -4, -5, 0, -4, 1, 0, 1], [5, -6, 5, -2, 4, -1, 0, -1]], from: 0.16, to: 0.62, often: 0.1 },
    { strokes: [[-8, 3, -4, -1, 0, -3, 4, -1, 8, 3], [0, -3, -1, 0, 2, 3]], from: -1, to: 0.3, often: 0.22 },
    { strokes: [[-4, 0, -3.5, 0], [0, 2, 0.5, 2], [3, -1, 3.5, -1]], from: -1, to: 0.7, often: 0.35 },
  ],
  jungle: [
    { strokes: [[0, 7, 0, 1], [-3, 1, -6, -1, -5, -5, -1, -8, 3, -7, 6, -3, 4, 1, -3, 1]], from: 0.3, to: 1.1, often: 0.2 },
    { strokes: [[0, 7, 1, 1, 0, -4], [0, -4, -4, -6, -7, -3], [0, -4, 4, -6, 7, -3], [0, -4, -3, -1, -4, 1], [0, -4, 3, -1, 4, 1]], from: 0.18, to: 0.8, often: 0.15 },
    { strokes: [[0, 4, -4, -2], [0, 4, 0, -4], [0, 4, 4, -2]], from: 0.1, to: 0.6, often: 0.2 },
    { strokes: [[-6, 0, -3, -1.5, 0, 0, 3, 1.5, 6, 0]], from: -2, to: 0.02, often: 0.7 },
  ],
  ancient: [
    { strokes: [[-5, 7, -5, -3], [5, 7, 5, -3], [-8, -3, 8, -3, 8, -6, -8, -6, -8, -3]], from: -1, to: 0.45, often: 0.13 },
    { strokes: [[-3, 6, -2, -6, 1, -8, 3, -5, 3, 6, -3, 6]], from: -1, to: 0.6, often: 0.18 },
    { strokes: [[-4, 6, 4, 6], [-2.5, 6, -2.5, -4], [2.5, 6, 2.5, -4], [-4, -4, 4, -4], [0, 6, 0, -4]], from: 0.1, to: 0.9, often: 0.14 },
  ],
  space: [
    { strokes: [[-4, 0, 4, 0], [0, -4, 0, 4]], from: -2, to: 0.3, often: 0.14 },
    { strokes: [[0, 0, 0.5, 0]], from: -2, to: 0.7, often: 0.75 },
    { strokes: [ring(0, 0, 4), [-8, 3, -4, 2.4, 4, -2.4, 8, -3]], from: -2, to: 0.12, often: 0.05 },
  ],
  water: [
    { strokes: [[-9, 0, -6, -2, -3, 0, 0, 2, 3, 0, 6, -2, 9, 0]], from: -2, to: 0.06, often: 0.55 },
    { strokes: [[-1, 7, 0, 2, 2, -4], [2, -4, -2, -6, -5, -3], [2, -4, 6, -6, 8, -3], [2, -4, 0, -1], [2, -4, 5, 0]], from: 0.3, to: 1, often: 0.24 },
  ],
};

const LANDMARK: Record<Land, [number, number]> = { plain: [0, 0], desert: [0, 0], jungle: [0, 0.2], ancient: [0.95, -0.5], space: [0.6, -0.5], water: [0, 0] };

const REGION = 0.3;

const GRID = 40;

const chance = (i: number, j: number, k: number): number => {
  const n = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

function reliefAt(ground: Ground): Relief {
  if (whole(ground)) return RELIEF[baseOf(ground)];
  const rest = RELIEF[baseOf(ground.rest)];
  return (u, v) => {
    const here = { x: (u / WIDE + 1) / 2, y: (v + 1) / 2 };
    let [sum, weight] = [0, 0];
    for (const { x, y, land } of ground.sites) {
      const near = Math.exp(-((away(here, { x, y }) / REGION) ** 2));
      if (near < 0.01) continue;
      const [a, b] = LANDMARK[baseOf(land)];
      sum += near * RELIEF[baseOf(land)](u - (x * 2 - 1) * WIDE + a, v - (y * 2 - 1) + b);
      weight += near;
    }
    return sum / Math.max(1, weight) + Math.max(0, 1 - weight) * rest(u, v);
  };
}

function landAt(ground: Ground, spot: Spot): Country {
  if (whole(ground)) return ground;
  const nearest = ground.sites.reduce<(Spot & { land: Country }) | null>((best, r) => (!best || away(r, spot) < away(best, spot) ? r : best), null);
  return nearest && away(nearest, spot) < REGION * 1.3 ? nearest.land : ground.rest;
}

export function reliefOf(ground: Ground, cols: number, rows: number, aspect: number): Float32Array {
  const out = new Float32Array(cols * rows);
  const at = reliefAt(ground);
  if (whole(ground) && baseOf(ground) === 'plain') return out;
  const wide = whole(ground) ? aspect : WIDE;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) out[j * cols + i] = at(((i / (cols - 1)) * 2 - 1) * wide, (j / (rows - 1)) * 2 - 1);
  return out;
}

const HEIGHTS: Record<Height, [number, number]> = { anywhere: [-9, 9], low: [-9, 0.16], middle: [0.16, 0.5], high: [0.5, 9] };

const OFTEN = 0.7;

const planted = new WeakMap<Item, Mark>();

function markOf(item: Item): Mark {
  const known = planted.get(item);
  if (known) return known;
  const [from, to] = HEIGHTS[item.ground];
  const mark = { strokes: [], item, from, to, often: item.often * OFTEN };
  planted.set(item, mark);
  return mark;
}

const marksOf = (country: Country): Mark[] => (typeof country === 'string' ? MARKS[country] : country.items.filter((i) => !isBlank(i)).map(markOf));

const clash = (a: Mark, b: Mark): boolean => a.item !== undefined && b.item !== undefined && a.from < b.to && b.from < a.to;

export function plant(ground: Ground, width: number, height: number): Planted[] {
  return Array.from({ length: Math.ceil(height / GRID) }, (_, j) => j).flatMap((j) =>
    Array.from({ length: Math.ceil(width / GRID) }, (_, i) => i).flatMap((i) => {
      const here: Planted[] = [];
      marksOf(landAt(ground, { x: ((i + 0.5) * GRID) / width, y: ((j + 0.5) * GRID) / height })).forEach((mark, k) => {
        if (chance(i, j, k * 3) >= mark.often || here.some((p) => clash(p.mark, mark))) return;
        const [first, wide] = mark.item ? [0.3, 0.4] : [0.15, 0.7];
        here.push({ x: (i + first + wide * chance(i, j, k * 3 + 1)) * GRID, y: (j + first + wide * chance(i, j, k * 3 + 2)) * GRID, mark });
      });
      return here;
    }),
  );
}

const EDGE = 0.06;

export const shown = ({ from, to }: Mark, height: number): number => Math.max(0, Math.min(1, (height - from) / EDGE, (to - height) / EDGE));

export function drawPixels(g: CanvasRenderingContext2D, pixels: string, ink: Ink, cell: number): void {
  const colour: Record<InkKey, string> = { l: ink.low, h: ink.high, t: ink.fg };
  for (const key of INKS) {
    g.fillStyle = colour[key];
    for (let i = 0; i < pixels.length; i++) if (inkAt(pixels, i) === key) g.fillRect((i % SIDE) * cell, Math.floor(i / SIDE) * cell, cell, cell);
  }
}

export class Sprites {
  private readonly made = new Map<string, HTMLCanvasElement>();

  forget(): void {
    this.made.clear();
  }

  of(pixels: string, ink: Ink): HTMLCanvasElement {
    const known = this.made.get(pixels);
    if (known) return known;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIDE;
    const g = canvas.getContext('2d');
    if (g) drawPixels(g, pixels, ink, 1);
    if (this.made.size > 200) this.made.clear();
    this.made.set(pixels, canvas);
    return canvas;
  }
}

export function stamp(g: CanvasRenderingContext2D, { x, y, mark }: Planted, sprites: Sprites, ink: Ink): void {
  if (mark.item) {
    const side = SIDE * mark.item.size;
    g.drawImage(sprites.of(mark.item.pixels, ink), Math.round(x - side / 2), Math.round(y - side / 2), side, side);
    return;
  }
  g.beginPath();
  for (const s of mark.strokes) for (let n = 0; n < s.length; n += 2) {
    const [a, b] = [x + (s[n] ?? 0), y + (s[n + 1] ?? 0)];
    if (n) g.lineTo(a, b);
    else g.moveTo(a, b);
  }
  g.stroke();
}
