export interface Spot {
  x: number;
  y: number;
}

export const WIDE = 2;

const FULL = 0.08;

export const EARSHOT = 0.93;

const MAX_POINTS = 96;

const away = (a: Spot, b: Spot): number => Math.hypot((a.x - b.x) * WIDE, a.y - b.y);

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

export function thin(route: readonly Spot[]): Spot[] {
  const out: Spot[] = [];
  for (const p of route) {
    const last = out[out.length - 1];
    if (!last || away(last, p) > 0.03) out.push({ x: Number(p.x.toFixed(3)), y: Number(p.y.toFixed(3)) });
  }
  const every = Math.ceil(out.length / MAX_POINTS);
  return out.filter((_, i) => i % every === 0);
}
