export interface Spot {
  x: number;
  y: number;
}

export const WIDE = 2;

const FULL = 0.08;

export const EARSHOT = 0.93;

const MAX_POINTS = 96;

export const away = (a: Spot, b: Spot): number => Math.hypot((a.x - b.x) * WIDE, a.y - b.y);

export function hear(you: Spot, spot: Spot): { near: number; pan: number } {
  const t = Math.min(1, Math.max(0, 1 - (away(you, spot) - FULL) / (EARSHOT - FULL)));
  return { near: t * t * (3 - 2 * t), pan: Math.max(-0.85, Math.min(0.85, (spot.x - you.x) * WIDE * 1.1)) };
}

export function along(route: readonly Spot[], t: number): Spot | null {
  const first = route[0];
  if (!first) return null;
  const legs = route.map((from, i) => {
    const to = route[(i + 1) % route.length] ?? first;
    return { from, to, length: away(from, to) };
  });
  const total = legs.reduce((sum, l) => sum + l.length, 0);
  let left = (((t % 1) + 1) % 1) * total;
  for (const { from, to, length } of legs) {
    if (left <= length && length > 0) return { x: from.x + ((to.x - from.x) * left) / length, y: from.y + ((to.y - from.y) * left) / length };
    left -= length;
  }
  return { ...first };
}

const round = (v: number): number => Number(v.toFixed(3));

export function thin(route: readonly Spot[]): Spot[] {
  const out: Spot[] = [];
  for (const { x, y } of route) {
    const p = { x: round(x), y: round(y) };
    const last = out[out.length - 1];
    if (!last || away(last, p) > 0.03) out.push(p);
  }
  const every = Math.ceil(out.length / MAX_POINTS);
  return every > 1 ? thin(out.filter((_, i) => i % every === 0)) : out;
}

const FINE = 0.05;

export function within({ x, y }: Spot): Spot {
  return { x: Math.min(0.98, Math.max(0.02, x)), y: Math.min(0.96, Math.max(0.04, y)) };
}

export function fine(route: readonly Spot[]): Spot[] {
  const legs = route.map((from, i) => ({ from, to: route[(i + 1) % route.length] ?? from }));
  const total = legs.reduce((sum, { from, to }) => sum + away(from, to), 0);
  const gap = Math.max(FINE, total / (MAX_POINTS - route.length || 1));
  return legs.flatMap(({ from, to }) => {
    const parts = Math.max(1, Math.floor(away(from, to) / gap));
    return Array.from({ length: parts }, (_, k) => ({ x: from.x + ((to.x - from.x) * k) / parts, y: from.y + ((to.y - from.y) * k) / parts }));
  });
}

const PULL = 0.24;

export function pull(route: readonly Spot[], from: Spot, by: Spot): Spot[] {
  const grabbed = route.reduce((best, p, i) => (away(p, from) < away(route[best] ?? p, from) ? i : best), 0);
  const places: number[] = [];
  let total = 0;
  route.forEach((p, i) => {
    places.push(total);
    total += away(p, route[(i + 1) % route.length] ?? p);
  });
  return route.map((p, i) => {
    const apart = Math.abs((places[i] ?? 0) - (places[grabbed] ?? 0));
    const share = Math.exp(-((Math.min(apart, total - apart) / PULL) ** 2));
    return within({ x: p.x + by.x * share, y: p.y + by.y * share });
  });
}
