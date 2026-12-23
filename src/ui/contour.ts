import type { Macros } from '../audio/patch.ts';
import { noise3 } from './noise.ts';

export interface Scene {
  macros: Macros;
  level: number;
  hills: Hill[];
}

export interface Hill {
  x: number;
  y: number;
  height: number;
  width: number;
}

interface Line {
  height: number;
  points: number[];
  used: number;
}

type Edge = 0 | 1 | 2 | 3;

const CASES: Edge[][] = [[], [3, 2], [2, 1], [3, 1], [0, 1], [0, 3, 2, 1], [0, 2], [0, 3], [0, 3], [0, 2], [0, 1, 3, 2], [0, 1], [3, 1], [2, 1], [3, 2], []];

const CELL = 7;

const LOWEST = 0.12;

const RANGE = 1.15;

const PACE = 30;

const side = (i: number, count: number): number => (i / (count - 1)) * 2 - 1;

function slope(count: number, reach: number, middle: number, width: number, height = 1): Float64Array {
  const out = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const away = side(i, count) * reach - middle;
    out[i] = height * Math.exp(-(away * away) / (width * width));
  }
  return out;
}

export class Contour {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly read: () => Scene;
  private readonly over: (g: CanvasRenderingContext2D, width: number, height: number) => void;
  private field = new Float32Array(0);
  private lines: Line[] = [];
  private cols = 0;
  private rows = 0;
  private width = 1;
  private height = 1;
  private time = Math.random() * 100;
  private last = 0;
  private frame = 0;
  private animated = true;
  private ink = '#fff';

  constructor(canvas: HTMLCanvasElement, read: () => Scene, over: (g: CanvasRenderingContext2D, width: number, height: number) => void) {
    this.canvas = canvas;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d canvas');
    this.g = g;
    this.read = read;
    this.over = over;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.loop = this.loop.bind(this);
    this.frame = requestAnimationFrame(this.loop);
  }

  setAnimated(on: boolean): void {
    this.animated = on;
    cancelAnimationFrame(this.frame);
    this.last = 0;
    if (on) this.frame = requestAnimationFrame(this.loop);
    else this.draw();
  }

  refresh(): void {
    if (!this.animated && this.canvas.offsetParent) this.draw();
  }

  private resize(): void {
    const { canvas, g } = this;
    const { width, height } = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = width;
    this.height = height;
    this.cols = Math.max(2, Math.ceil(width / CELL) + 1);
    this.rows = Math.max(2, Math.ceil(height / CELL) + 1);
    this.field = new Float32Array(this.cols * this.rows);
    this.ink = getComputedStyle(canvas).color || this.ink;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    const scale = canvas.width / Math.max(1, width);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    this.draw();
  }

  private loop(t: number): void {
    if (t - this.last > PACE) {
      this.shape(this.last ? Math.min(0.05, (t - this.last) / 1000) : 0);
      this.last = t;
    }
    this.paint();
    if (this.animated) this.frame = requestAnimationFrame(this.loop);
  }

  private draw(): void {
    this.shape(0);
    this.paint();
  }

  private paint(): void {
    const { g, lines, width, height } = this;
    g.clearRect(0, 0, width + CELL, height + CELL);
    g.strokeStyle = this.ink;
    lines.forEach(({ points, used }, k) => {
      g.globalAlpha = 0.28 + 0.6 * (k / lines.length);
      g.lineWidth = k === lines.length - 1 ? 1.4 : 1;
      g.beginPath();
      for (let n = 0; n < used; n += 4) {
        g.moveTo(points[n], points[n + 1]);
        g.lineTo(points[n + 2], points[n + 3]);
      }
      g.stroke();
    });
    g.globalAlpha = 1;
    this.over(g, width, height);
  }

  private shape(seconds: number): void {
    const scene = this.read();
    const { tone, motion } = scene.macros;
    this.time += seconds * (0.04 + motion * 0.22 + scene.level * 0.6);
    const count = 7 + Math.round(tone * 7);
    if (this.lines.length !== count) this.lines = Array.from({ length: count }, (_, k) => ({ height: LOWEST + (k / count) * RANGE, points: [], used: 0 }));
    this.raise(scene);
    this.trace();
  }

  private raise({ macros, level, hills }: Scene): void {
    const { cols, rows, field, time } = this;
    const aspect = (cols - 1) / (rows - 1);
    const amp = 0.1 + macros.motion * 0.12 + level * 0.6;
    const freq = 0.9 + macros.color * 1.3;
    const octaves = 2 + Math.round(macros.color * 1.5);
    const bells = [
      { across: slope(cols, aspect, 0, 0.75 + macros.space * 0.9, hills.length ? 0.4 : 1), down: slope(rows, 1, 0, 0.5 + macros.space * 0.35) },
      ...hills.map((h) => ({ across: slope(cols, aspect, (h.x * 2 - 1) * aspect, h.width, h.height), down: slope(rows, 1, h.y * 2 - 1, h.width) })),
    ];
    const row = new Float64Array(cols);
    for (let j = 0; j < rows; j++) {
      const v = side(j, rows);
      for (let i = 0; i < cols; i++) {
        const u = side(i, cols) * aspect;
        let f = 0;
        let a = amp;
        let q = freq;
        for (let o = 0; o < octaves; o++) {
          f += a * noise3(u * q, v * q, time + o * 7.31);
          a *= 0.5;
          q *= 2.03;
        }
        row[i] = f;
      }
      for (const { across, down } of bells) {
        const height = down[j];
        for (let i = 0; i < cols; i++) row[i] += across[i] * height;
      }
      field.set(row, j * cols);
    }
  }

  private trace(): void {
    const { cols, rows, field, lines } = this;
    const count = lines.length;
    for (const line of lines) line.used = 0;
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const at = j * cols + i;
        const a = field[at];
        const b = field[at + 1];
        const c = field[at + cols + 1];
        const d = field[at + cols];
        const top = Math.max(a, b, c, d);
        const first = Math.ceil(((Math.min(a, b, c, d) - LOWEST) / RANGE) * count - 1e-6);
        for (let k = Math.max(0, first); k < count && lines[k].height < top; k++) this.cross(lines[k], i * CELL, j * CELL, a, b, c, d);
      }
    }
  }

  private cross(line: Line, x: number, y: number, a: number, b: number, c: number, d: number): void {
    const { height, points } = line;
    for (const e of CASES[(a > height ? 8 : 0) | (b > height ? 4 : 0) | (c > height ? 2 : 0) | (d > height ? 1 : 0)]) {
      points[line.used++] = e === 1 ? x + CELL : e === 3 ? x : x + CELL * (e === 0 ? (height - a) / (b - a) : (height - d) / (c - d));
      points[line.used++] = e === 0 ? y : e === 2 ? y + CELL : y + CELL * (e === 1 ? (height - b) / (c - b) : (height - a) / (d - a));
    }
  }
}
