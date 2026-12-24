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

export function within({ x, y }: Spot): Spot {
  return { x: Math.min(0.98, Math.max(0.02, x)), y: Math.min(0.96, Math.max(0.04, y)) };
}

const NEARLY = 0.02;

const FAR_FROM_HOME = 0.08;

function offLine(p: Spot, a: Spot, b: Spot): number {
  const [dx, dy, px, py] = [(b.x - a.x) * WIDE, b.y - a.y, (p.x - a.x) * WIDE, p.y - a.y];
  const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - dx * t, py - dy * t);
}

export function simple(path: readonly Spot[], off = NEARLY): Spot[] {
  const [first, last] = [path[0], path[path.length - 1]];
  if (!first || !last || path.length < 3) return [...path];
  let [worst, at] = [0, 0];
  path.forEach((p, i) => {
    const d = offLine(p, first, last);
    if (d > worst) [worst, at] = [d, i];
  });
  if (worst <= off) return [first, last];
  return [...simple(path.slice(0, at + 1), off).slice(0, -1), ...simple(path.slice(at), off)];
}

export function traced(path: readonly Spot[]): Spot[] {
  const points = simple(path);
  const [first, last] = [points[0], points[points.length - 1]];
  return thin(points.length > 3 && first && last && away(first, last) < FAR_FROM_HOME ? points.slice(0, -1) : points);
}

const MANY = 32;

export const pointsOf = (route: readonly Spot[]): Spot[] => (route.length > MANY ? simple(route, 0.008) : [...route]);

export const PER_LEG = 16;

const curves = new WeakMap<readonly Spot[], Spot[]>();

export function curve(route: readonly Spot[]): Spot[] {
  const known = curves.get(route);
  if (known) return known;
  const n = route.length;
  const at = (i: number): Spot => route[(i + n) % n] ?? { x: 0.5, y: 0.5 };
  const lean = (i: number, length: number): Spot => {
    const [a, b] = [at(i - 1), at(i + 1)];
    const far = away(a, b) || 1;
    const reach = 0.9 * Math.min(length, 1.4 * Math.min(away(a, at(i)), away(at(i), b)));
    return { x: ((b.x - a.x) / far) * reach, y: ((b.y - a.y) / far) * reach };
  };
  const out = route.flatMap((a, i) => {
    const b = at(i + 1);
    const length = away(a, b);
    const [from, to] = [lean(i, length), lean(i + 1, length)];
    return Array.from({ length: PER_LEG }, (_, k) => {
      const t = k / PER_LEG;
      const [p, q, r, s] = [2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t, 3 * t ** 2 - 2 * t ** 3, t ** 3 - t ** 2];
      return k ? within({ x: p * a.x + q * from.x + r * b.x + s * to.x, y: p * a.y + q * from.y + r * b.y + s * to.y }) : a;
    });
  });
  curves.set(route, out);
  return out;
}
