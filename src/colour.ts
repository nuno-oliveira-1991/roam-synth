export const isHex = (raw: unknown): raw is string => typeof raw === 'string' && /^#[0-9a-f]{6}$/.test(raw);

const channels = (hex: string): number[] => {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0);
};

const hexOf = (values: number[]): string => `#${values.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export const longHex = (hex: string): string => hexOf(channels(hex));

export function mix(from: string, to: string, t: number): string {
  const b = channels(to);
  return hexOf(channels(from).map((v, i) => v + ((b[i] ?? 0) - v) * t));
}

function light(hex: string): number {
  const [r = 0, g = 0, b = 0] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export const isLight = (hex: string): boolean => light(hex) > 0.18;

const STEPS = Array.from({ length: 21 }, (_, i) => i / 20);

export function readable(colour: string, on: string, least: number): string {
  const far = isLight(on) ? '#000000' : '#ffffff';
  return STEPS.map((t) => mix(colour, far, t)).find((c) => contrast(c, on) >= least) ?? far;
}

export function shadeOf(bg: string, fg: string, from: number, least: number): string {
  return STEPS.map((t) => mix(bg, fg, from + (1 - from) * t)).find((c) => contrast(c, bg) >= least) ?? fg;
}
