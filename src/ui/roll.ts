import { mix } from '../colour.ts';
import { snap } from '../scales.ts';
import type { Loop, SeqNote } from '../sequencer.ts';
import { STEPS_PER_BAR, stepsOf, withoutDoubles } from '../sequencer.ts';
import { inkOf, type Ink } from './ink.ts';
import { layout, noteName, WIDE } from './keyboard.ts';

export type Tool = 'draw' | 'lasso' | 'erase' | 'dynamics';

export interface RollEvents {
  before: () => void;
  changed: () => void;
  preview: (note: number, velocity?: number) => void;
  selected: (count: number) => void;
  hover: (where: string) => void;
  paged: (pages: { before: boolean; after: boolean } | null) => void;
}

type Drag =
  | { mode: 'draw'; note: SeqNote; y: number; stretched: boolean }
  | { mode: 'length'; notes: SeqNote[]; from: number[]; step: number }
  | { mode: 'move'; notes: SeqNote[]; from: { step: number; note: number }[]; step: number; pitch: number; x: number; y: number; moved: boolean; click: SeqNote | null }
  | { mode: 'loud'; notes: SeqNote[]; from: number[]; share: number[]; hit: SeqNote; y: number; moved: boolean; heard: number; shift: boolean }
  | { mode: 'lasso'; path: [number, number][]; add: boolean }
  | { mode: 'erase'; erased: boolean };

function inside(x: number, y: number, path: [number, number][]): boolean {
  let hit = false;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const a = path[i];
    const b = path[j];
    if (!a || !b) continue;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

const SOFTEST = 0.05;

const TRAVEL = 130;

const HEARD = 0.12;

const loudness = (v: number): number => Math.round(Math.min(1, Math.max(SOFTEST, v)) * 100) / 100;

const SHOWN = 8 * STEPS_PER_BAR;

const SCROLL = 0.15;

const SHADE = { home: 42 / 255, key: 18 / 255, bar: 58 / 255, beat: 31 / 255, step: 14 / 255 };

type Shades = Record<keyof typeof SHADE, string>;

function shadesOf({ bg, fg }: Ink): Shades {
  const at = (t: number): string => mix(bg, fg, t);
  return { home: at(SHADE.home), key: at(SHADE.key), bar: at(SHADE.bar), beat: at(SHADE.beat), step: at(SHADE.step) };
}

export class Roll {
  tool: Tool = 'draw';
  readonly selection = new Set<SeqNote>();
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly events: RollEvents;
  private loop: Loop | null = null;
  private low = 48;
  private span = WIDE;
  private root = 0;
  private scale = 'all notes';
  private keys = layout(48);
  private playhead: number | null = null;
  private drag: Drag | null = null;
  private finger = -1;
  private parked = false;
  private top = 0;
  private over = false;
  private wheeled = 0;
  private ghost: { note: number; step: number } | null = null;
  private lastLength = 1;
  private lastVelocity = 0.8;
  private ink: Ink;
  private shades: Shades;
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement, events: RollEvents) {
    this.canvas = canvas;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d canvas');
    this.g = g;
    this.events = events;
    this.ink = inkOf(canvas);
    this.shades = shadesOf(this.ink);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.wire();
  }

  set(loop: Loop, low: number, span = this.span): void {
    if (loop !== this.loop) {
      this.select([]);
      this.top = 0;
      this.parked = false;
    }
    this.loop = loop;
    this.scroll(this.top);
    if (low !== this.low || span !== this.span) {
      this.low = low;
      this.span = span;
      this.keys = layout(low, span);
    }
    for (const n of this.selection) if (!loop.notes.includes(n)) this.selection.delete(n);
    this.draw();
  }

  setScale(root: number, scale: string): void {
    this.root = root;
    this.scale = scale;
    this.draw();
  }

  restyle(): void {
    this.ink = inkOf(this.canvas);
    this.shades = shadesOf(this.ink);
    this.draw();
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.canvas.dataset.tool = tool;
    this.ghost = null;
    this.draw();
  }

  setPlayhead(step: number | null): void {
    if (step === this.playhead) return;
    this.playhead = step;
    if (step === null || (step >= this.top && step < this.top + this.shown)) this.parked = false;
    if (step !== null && !this.parked && !this.over && !this.drag && (step < this.top || step >= this.top + this.shown)) this.scroll(Math.floor(step / this.shown) * this.shown);
    this.draw();
  }

  page(by: number): void {
    this.scroll(this.top + by * this.shown);
    this.parked = true;
    this.draw();
  }

  selectAll(): void {
    this.select(this.loop?.notes ?? []);
  }

  deselect(): boolean {
    if (!this.selection.size) return false;
    this.select([]);
    this.draw();
    return true;
  }

  deleteSelected(): boolean {
    const loop = this.loop;
    if (!loop || !this.selection.size) return false;
    this.events.before();
    loop.notes = loop.notes.filter((n) => !this.selection.has(n));
    this.select([]);
    this.events.changed();
    return true;
  }

  nudge(steps: number, semitones: number): boolean {
    const loop = this.loop;
    if (!loop || !this.selection.size) return false;
    const sel = [...this.selection];
    const total = stepsOf(loop);
    const first = Math.min(...sel.map((n) => n.step));
    const last = Math.max(...sel.map((n) => n.step + n.length));
    const by = Math.max(-first, Math.min(total - last, steps));
    this.events.before();
    for (const n of sel) {
      n.step += by;
      n.note = Math.max(0, Math.min(127, n.note + semitones));
    }
    if (first + by < this.top || first + by >= this.top + this.shown) this.scroll(first + by);
    this.settle(loop, sel);
    if (semitones && sel[0]) this.events.preview(sel[0].note);
    this.events.changed();
    return true;
  }

  louder(by: number): boolean {
    if (!this.selection.size) return false;
    this.events.before();
    for (const n of this.selection) n.velocity = loudness(n.velocity + by);
    const [first] = this.selection;
    if (first) this.events.preview(first.note, first.velocity);
    this.events.changed();
    return true;
  }

  copy(): SeqNote[] {
    return [...this.selection].map((n) => ({ ...n }));
  }

  paste(notes: SeqNote[]): void {
    const loop = this.loop;
    if (!loop || !notes.length) return;
    const total = stepsOf(loop);
    this.events.before();
    const added = notes.filter((n) => n.step < total).map((n) => ({ ...n, length: Math.min(n.length, total - n.step) }));
    loop.notes.push(...added);
    this.settle(loop, added);
    this.select(added);
    this.events.changed();
  }

  private settle(loop: Loop, moved: SeqNote[]): boolean {
    const before = loop.notes.length;
    loop.notes = withoutDoubles(loop.notes, new Set(moved));
    if (loop.notes.length === before) return false;
    for (const n of this.selection) if (!loop.notes.includes(n)) this.selection.delete(n);
    this.events.selected(this.selection.size);
    return true;
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(1, r.width);
    this.height = Math.max(1, r.height);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  private select(notes: Iterable<SeqNote>): void {
    this.selection.clear();
    for (const n of notes) this.selection.add(n);
    this.events.selected(this.selection.size);
  }

  private get total(): number {
    return this.loop ? stepsOf(this.loop) : STEPS_PER_BAR;
  }

  private get shown(): number {
    return Math.min(SHOWN, this.total);
  }

  private scroll(top: number): void {
    this.top = Math.max(0, Math.min(this.total - this.shown, Math.round(top)));
    this.events.paged(this.total > this.shown ? { before: this.top > 0, after: this.top + this.shown < this.total } : null);
  }

  private get row(): number {
    return this.height / this.shown;
  }

  private column(note: number): { x: number; w: number } | null {
    const k = this.keys[note - this.low];
    if (!k) return null;
    const white = this.keys.white * this.width;
    return { x: k.x * this.width, w: Math.max(4, white * (k.black ? 0.42 : 0.6)) };
  }

  private pitchAt(x: number): number {
    const u = x / this.width;
    let best = this.low;
    let dist = Infinity;
    for (const k of this.keys) {
      const d = Math.abs(k.x - u);
      if (d < dist) {
        dist = d;
        best = k.note;
      }
    }
    return best;
  }

  private drawnPitch(x: number): number {
    return snap(this.pitchAt(x), this.root, this.scale);
  }

  private stepAt(y: number): number {
    return Math.max(0, Math.min(this.total - 1, this.top + Math.floor(y / this.row)));
  }

  private noteAt(x: number, y: number): SeqNote | null {
    const loop = this.loop;
    if (!loop) return null;
    const step = this.stepAt(y);
    const pitch = this.pitchAt(x);
    const col = this.column(pitch);
    if (!col || Math.abs(x - col.x) > col.w * 0.75) return null;
    for (let i = loop.notes.length - 1; i >= 0; i--) {
      const n = loop.notes[i];
      if (n && n.note === pitch && step >= n.step && step < n.step + n.length) return n;
    }
    return null;
  }

  private onTail(n: SeqNote, y: number): boolean {
    const end = (n.step + n.length - this.top) * this.row;
    return y > end - Math.max(4, Math.min(this.row * 0.5, 10));
  }

  draw(): void {
    if (!this.canvas.offsetWidth) return;
    const { g, width: w, height: h, shades } = this;
    const { fg, dim } = this.ink;
    const loop = this.loop;
    const total = this.total;
    const row = this.row;
    g.clearRect(0, 0, w, h);
    for (const k of this.keys) {
      if (k.black) continue;
      const x = Math.round(k.x * w);
      g.fillStyle = k.note % 12 === this.root ? shades.home : shades.key;
      g.fillRect(x, 0, 1, h);
    }
    const { top, shown } = this;
    for (let s = top; s <= top + shown; s++) {
      if (row < 5 && s % 4) continue;
      const y = Math.min(h - 1, Math.round((s - top) * row));
      g.fillStyle = s % STEPS_PER_BAR === 0 ? shades.bar : s % 4 === 0 ? shades.beat : shades.step;
      g.fillRect(0, y, w, 1);
    }
    const head = this.playhead;
    const rect = (n: { note: number; step: number; length: number }) => {
      const col = this.column(n.note);
      if (!col) return null;
      const y = Math.round((n.step - top) * row + 1);
      return { x: Math.round(col.x - col.w / 2), y, w: Math.round(col.w), h: Math.max(2, Math.round(Math.min(n.length, total - n.step) * row - 2)) };
    };
    for (const n of loop?.notes ?? []) {
      if (n.step >= total || n.step >= top + shown || n.step + n.length <= top) continue;
      const r = rect(n);
      if (!r) {
        g.fillStyle = dim;
        g.fillRect(n.note < this.low ? 0 : w - 3, (n.step - top) * row + 1, 3, Math.max(1, n.length * row - 2));
        continue;
      }
      const on = head !== null && head >= n.step && head < n.step + n.length;
      const sel = this.selection.has(n);
      const loud = Math.max(1, Math.round(r.w * n.velocity));
      g.fillStyle = fg;
      g.globalAlpha = on ? 0.6 : 0.24;
      g.fillRect(r.x, r.y, r.w, r.h);
      g.globalAlpha = on || sel ? 1 : 0.4 + 0.4 * n.velocity;
      g.fillRect(r.x + Math.floor((r.w - loud) / 2), r.y, loud, r.h);
      g.globalAlpha = 1;
      if (sel) {
        g.strokeStyle = fg;
        g.lineWidth = 1;
        g.strokeRect(r.x - 2.5, r.y - 2.5, r.w + 5, r.h + 5);
      }
    }
    if (this.ghost && !this.drag && this.tool === 'draw') {
      const r = rect({ ...this.ghost, length: Math.min(this.lastLength, total - this.ghost.step) });
      if (r) {
        g.strokeStyle = dim;
        g.setLineDash([2, 2]);
        g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
        g.setLineDash([]);
      }
    }
    const d = this.drag;
    if (d?.mode === 'lasso' && d.path.length > 1) {
      g.strokeStyle = fg;
      g.setLineDash([3, 3]);
      g.beginPath();
      d.path.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.stroke();
      g.setLineDash([]);
    }
    if (head !== null && head >= top && head < top + shown) {
      g.fillStyle = fg;
      g.fillRect(0, Math.round((head - top) * row), w, 1);
    }
    if (total > shown) {
      g.fillStyle = dim;
      g.fillRect(w - 1, (top / total) * h, 1, (shown / total) * h);
    }
  }

  private eraseAt(x: number, y: number, d: { erased: boolean }): void {
    const loop = this.loop;
    const hit = this.noteAt(x, y);
    if (!loop || !hit) return;
    if (!d.erased) this.events.before();
    d.erased = true;
    loop.notes = loop.notes.filter((n) => n !== hit);
    this.selection.delete(hit);
    this.events.changed();
  }

  private where(x: number, y: number): string {
    const step = this.stepAt(y);
    const hit = this.noteAt(x, y);
    const bar = Math.floor(step / STEPS_PER_BAR) + 1;
    const beat = Math.floor((step % STEPS_PER_BAR) / 4) + 1;
    const at = `${noteName(hit?.note ?? (this.tool === 'draw' ? this.drawnPitch(x) : this.pitchAt(x)))} · ${bar}.${beat}.${(step % 4) + 1}`;
    return hit ? `${at} · ${hit.length} step${hit.length > 1 ? 's' : ''} · ${Math.round(hit.velocity * 100)}% loud` : at;
  }

  private cursor(x: number, y: number, shift: boolean): string {
    if (this.tool === 'erase') return 'not-allowed';
    const hit = this.noteAt(x, y);
    if (this.tool === 'dynamics') return hit ? 'ns-resize' : 'crosshair';
    if (hit && this.onTail(hit, y)) return 'ns-resize';
    if (hit) return this.tool === 'draw' && !this.selection.has(hit) ? 'pointer' : 'move';
    return this.tool === 'lasso' || shift ? 'crosshair' : 'cell';
  }

  private grip(hit: SeqNote, y: number, shift: boolean): Drag {
    const notes = this.selection.has(hit) ? [...this.selection] : [hit];
    const first = Math.min(...notes.map((n) => n.step));
    const last = Math.max(...notes.map((n) => n.step));
    const share = notes.map((n) => (shift && last > first ? (n.step - first) / (last - first) : 1));
    return { mode: 'loud', notes, from: notes.map((n) => n.velocity), share, hit, y, moved: false, heard: hit.velocity, shift };
  }

  private wire(): void {
    const local = (e: MouseEvent) => {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    this.canvas.addEventListener('pointerenter', () => (this.over = true));
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.total <= this.shown || this.drag?.mode === 'lasso') return;
        e.preventDefault();
        this.wheeled += e.deltaY * SCROLL;
        const by = Math.trunc(this.wheeled);
        this.wheeled -= by;
        this.ghost = null;
        this.scroll(this.top + by);
        const { x, y } = local(e);
        this.events.hover(this.where(x, y));
        this.draw();
      },
      { passive: false },
    );
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('pointerdown', (e) => {
      const loop = this.loop;
      if (!loop || this.drag || (e.button !== 0 && e.button !== 2)) return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this.finger = e.pointerId;
      const { x, y } = local(e);
      if (e.button === 2 || this.tool === 'erase') {
        const d = { mode: 'erase' as const, erased: false };
        this.drag = d;
        this.eraseAt(x, y, d);
        return;
      }
      const hit = this.noteAt(x, y);
      if (hit && (this.tool === 'dynamics' || e.altKey)) {
        this.drag = this.grip(hit, y, e.shiftKey);
        return;
      }
      if (hit) {
        if (e.shiftKey) {
          if (this.selection.has(hit)) this.selection.delete(hit);
          else this.selection.add(hit);
          this.events.selected(this.selection.size);
          this.draw();
          return;
        }
        const group = this.selection.has(hit) ? [...this.selection] : [hit];
        if (this.onTail(hit, y)) {
          this.events.before();
          this.drag = { mode: 'length', notes: group, from: group.map((n) => n.length), step: this.stepAt(y) };
          return;
        }
        if (this.tool === 'lasso' && !this.selection.has(hit)) this.select([hit]);
        this.drag = {
          mode: 'move',
          notes: group,
          from: group.map((n) => ({ step: n.step, note: n.note })),
          step: this.stepAt(y),
          pitch: this.pitchAt(x),
          x,
          y,
          moved: false,
          click: this.tool === 'draw' && !this.selection.has(hit) ? hit : null,
        };
        this.draw();
        return;
      }
      if (this.tool === 'lasso' || this.tool === 'dynamics' || e.shiftKey) {
        if (!e.shiftKey) this.select([]);
        this.drag = { mode: 'lasso', path: [[x, y]], add: e.shiftKey };
        this.draw();
        return;
      }
      if (this.selection.size) this.select([]);
      this.events.before();
      const step = this.stepAt(y);
      const note: SeqNote = { step, length: Math.min(this.lastLength, this.total - step), note: this.drawnPitch(x), velocity: this.lastVelocity };
      loop.notes.push(note);
      this.drag = { mode: 'draw', note, y, stretched: false };
      this.events.preview(note.note);
      this.events.changed();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.drag && e.pointerId !== this.finger) return;
      const { x, y } = local(e);
      this.canvas.style.cursor = this.drag ? this.canvas.style.cursor : this.cursor(x, y, e.shiftKey);
      this.events.hover(this.where(x, y));
      const d = this.drag;
      if (!d) {
        const ghost = { note: this.drawnPitch(x), step: this.stepAt(y) };
        if (ghost.note !== this.ghost?.note || ghost.step !== this.ghost?.step) {
          this.ghost = this.noteAt(x, y) ? null : ghost;
          this.draw();
        }
        return;
      }
      const total = this.total;
      if (d.mode === 'erase') this.eraseAt(x, y, d);
      else if (d.mode === 'draw') {
        if (!d.stretched && Math.abs(y - d.y) < Math.max(4, this.row / 2)) return;
        d.stretched = true;
        const length = Math.max(1, Math.min(total - d.note.step, this.stepAt(y) - d.note.step + 1));
        if (length !== d.note.length) {
          d.note.length = length;
          this.lastLength = length;
          this.events.changed();
        }
      } else if (d.mode === 'loud') {
        if (!d.moved && Math.abs(y - d.y) < 3) return;
        if (!d.moved) this.events.before();
        d.moved = true;
        const by = (d.y - y) / TRAVEL;
        d.notes.forEach((n, i) => (n.velocity = loudness((d.from[i] ?? n.velocity) + by * (d.share[i] ?? 1))));
        if (d.notes.length === 1) this.lastVelocity = d.hit.velocity;
        this.events.hover(d.notes.length > 1 ? `${d.notes.length} notes · ${Math.round(Math.min(...d.notes.map((n) => n.velocity)) * 100)} to ${Math.round(Math.max(...d.notes.map((n) => n.velocity)) * 100)}% loud` : `${noteName(d.hit.note)} · ${Math.round(d.hit.velocity * 100)}% loud`);
        if (Math.abs(d.hit.velocity - d.heard) >= HEARD) {
          d.heard = d.hit.velocity;
          this.events.preview(d.hit.note, d.hit.velocity);
        }
        this.events.changed();
      } else if (d.mode === 'length') {
        const by = this.stepAt(y) - d.step;
        d.notes.forEach((n, i) => (n.length = Math.max(1, Math.min(total - n.step, (d.from[i] ?? 1) + by))));
        if (d.notes.length === 1 && d.notes[0]) this.lastLength = d.notes[0].length;
        this.events.changed();
      } else if (d.mode === 'move') {
        if (!d.moved && Math.hypot(x - d.x, y - d.y) < 4) return;
        if (!d.moved) {
          d.moved = true;
          this.events.before();
        }
        const first = Math.min(...d.from.map((f) => f.step));
        const last = Math.max(...d.notes.map((n, i) => (d.from[i]?.step ?? 0) + n.length));
        const by = Math.max(-first, Math.min(total - last, this.stepAt(y) - d.step));
        const semis = this.pitchAt(x) - d.pitch;
        let moved = false;
        d.notes.forEach((n, i) => {
          const f = d.from[i];
          if (!f) return;
          const step = f.step + by;
          const note = Math.max(0, Math.min(127, f.note + semis));
          if (step !== n.step || note !== n.note) moved = true;
          n.step = step;
          n.note = note;
        });
        if (moved) {
          if (semis && d.notes[0]) this.events.preview(d.notes[0].note);
          this.events.changed();
        }
      } else {
        d.path.push([x, y]);
        this.draw();
      }
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.over = false;
      this.ghost = null;
      this.events.hover('');
      this.draw();
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.finger) return;
      const d = this.drag;
      this.drag = null;
      if (!d || !this.loop) return;
      if (d.mode === 'move' && d.moved) {
        if (this.settle(this.loop, d.notes)) this.events.changed();
      } else if (d.mode === 'move' && d.click) {
        this.events.before();
        const gone = d.click;
        this.loop.notes = this.loop.notes.filter((n) => n !== gone);
        this.events.changed();
      } else if (d.mode === 'loud' && !d.moved) {
        if (!d.shift) this.select([d.hit]);
        else this.select(this.selection.has(d.hit) ? [...this.selection].filter((n) => n !== d.hit) : [...this.selection, d.hit]);
      } else if (d.mode === 'lasso') {
        const row = this.row;
        const caught = this.loop.notes.filter((n) => {
          const col = this.column(n.note);
          if (!col) return false;
          for (let s = 0; s < n.length; s++) if (inside(col.x, (n.step + s + 0.5 - this.top) * row, d.path)) return true;
          return false;
        });
        this.select(d.add ? [...this.selection, ...caught] : caught);
      }
      this.draw();
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }
}
