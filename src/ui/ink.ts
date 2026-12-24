export interface Ink {
  bg: string;
  fg: string;
  dim: string;
  low: string;
  high: string;
}

export function inkOf(el: Element): Ink {
  const style = getComputedStyle(el);
  const read = (name: string): string => style.getPropertyValue(`--${name}`).trim();
  return { bg: read('bg'), fg: read('fg'), dim: read('dim'), low: read('low'), high: read('high') };
}
