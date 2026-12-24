export interface Ink {
  bg: string;
  fg: string;
  dim: string;
  low: string;
  high: string;
}

const channels = (hex: string): number[] => {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0);
};

export function mix(from: string, to: string, t: number): string {
  const b = channels(to);
  return `rgb(${channels(from)
    .map((v, i) => Math.round(v + ((b[i] ?? 0) - v) * t))
    .join(' ')})`;
}

export function inkOf(el: Element): Ink {
  const style = getComputedStyle(el);
  const read = (name: string): string => style.getPropertyValue(`--${name}`).trim();
  return { bg: read('bg'), fg: read('fg'), dim: read('dim'), low: read('low'), high: read('high') };
}
