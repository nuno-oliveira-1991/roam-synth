import { inScale } from '../scales.ts';

export const WIDE = 37;

export const NARROW = 25;

export const isBlack = (note: number): boolean => [1, 3, 6, 8, 10].includes(((note % 12) + 12) % 12);

export function layout(low: number, span = WIDE): { note: number; x: number; black: boolean }[] & { white: number } {
  const notes = Array.from({ length: span }, (_, i) => low + i);
  const whites = notes.filter((n) => !isBlack(n)).length;
  let w = 0;
  const keys = notes.map((note) => {
    const black = isBlack(note);
    const x = black ? w / whites : (w + 0.5) / whites;
    if (!black) w++;
    return { note, x, black };
  });
  return Object.assign(keys, { white: 1 / whites });
}

export function noteName(note: number): string {
  const names = ['c', 'c♯', 'd', 'd♯', 'e', 'f', 'f♯', 'g', 'g♯', 'a', 'a♯', 'b'];
  return `${names[((note % 12) + 12) % 12] ?? '?'}${Math.floor(note / 12) - 1}`;
}

export interface KeyboardEvents {
  down: (note: number, velocity: number) => void;
  up: (note: number) => void;
}

export class Keyboard {
  private readonly el: HTMLElement;
  private readonly events: KeyboardEvents;
  private low = 48;
  private span = WIDE;
  private root = 0;
  private scale = 'all notes';
  private keys = new Map<number, HTMLElement>();
  private held = new Map<number, number>();
  private lit = new Map<number, number>();

  constructor(el: HTMLElement, events: KeyboardEvents) {
    this.el = el;
    this.events = events;
    this.wire();
  }

  setRange(low: number, span: number, root: number, scale: string): void {
    this.low = low;
    this.span = span;
    this.root = root;
    this.scale = scale;
    this.build();
  }

  light(note: number, on: boolean): void {
    const n = Math.max(0, (this.lit.get(note) ?? 0) + (on ? 1 : -1));
    if (n) this.lit.set(note, n);
    else this.lit.delete(note);
    this.keys.get(note)?.classList.toggle('on', n > 0);
  }

  clear(): void {
    this.lit.clear();
    for (const k of this.keys.values()) k.classList.remove('on');
  }

  private build(): void {
    this.el.replaceChildren();
    this.keys.clear();
    const keys = layout(this.low, this.span);
    for (const { note, x, black } of keys) {
      const key = document.createElement('button');
      key.type = 'button';
      key.className = black ? 'key black' : 'key white';
      key.dataset.note = String(note);
      key.tabIndex = -1;
      key.title = `${noteName(note)} · click to play, drag to glide · lower on the dot is louder`;
      key.style.left = `${(x * 100).toFixed(3)}%`;
      key.style.width = `${(keys.white * 100).toFixed(3)}%`;
      key.classList.toggle('on', this.lit.has(note));
      key.classList.toggle('out', !inScale(note, this.root, this.scale));
      this.el.append(key);
      this.keys.set(note, key);
    }
  }

  private noteAt(x: number, y: number): { note: number; velocity: number } | null {
    const el = document.elementFromPoint(x, y);
    if (!(el instanceof HTMLElement) || !el.classList.contains('key') || !this.el.contains(el)) return null;
    const r = el.getBoundingClientRect();
    return { note: Number(el.dataset.note), velocity: 0.45 + 0.55 * Math.min(1, Math.max(0, (y - r.top) / r.height)) };
  }

  private wire(): void {
    const press = (id: number, x: number, y: number) => {
      const hit = this.noteAt(x, y);
      const prev = this.held.get(id);
      if (hit && hit.note === prev) return;
      if (prev !== undefined) {
        this.held.delete(id);
        this.events.up(prev);
      }
      if (hit) {
        this.held.set(id, hit.note);
        this.events.down(hit.note, hit.velocity);
      }
    };
    const lift = (id: number) => {
      const prev = this.held.get(id);
      if (prev === undefined) return;
      this.held.delete(id);
      this.events.up(prev);
    };
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.el.setPointerCapture(e.pointerId);
      press(e.pointerId, e.clientX, e.clientY);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (this.held.has(e.pointerId)) press(e.pointerId, e.clientX, e.clientY);
    });
    this.el.addEventListener('pointerup', (e) => lift(e.pointerId));
    this.el.addEventListener('pointercancel', (e) => lift(e.pointerId));
    this.el.addEventListener('lostpointercapture', (e) => lift(e.pointerId));
  }
}
