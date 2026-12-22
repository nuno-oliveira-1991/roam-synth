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

type Edge = 0 | 1 | 2 | 3;

const CASES: Edge[][] = [[], [3, 2], [2, 1], [3, 1], [0, 1], [0, 3, 2, 1], [0, 2], [0, 3], [0, 3], [0, 2], [0, 1, 3, 2], [0, 1], [3, 1], [2, 1], [3, 2], []];

const CELL = 7;

export class Contour {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly read: () => Scene;
  private readonly over: (g: CanvasRenderingContext2D, width: number, height: number) => void;
  private field = new Float32Array(0);
  private cols = 0;
  private rows = 0;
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
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.cols = Math.max(2, Math.ceil(r.width / CELL) + 1);
    this.rows = Math.max(2, Math.ceil(r.height / CELL) + 1);
    this.field = new Float32Array(this.cols * this.rows);
    this.ink = getComputedStyle(this.canvas).color || this.ink;
    this.draw();
  }

  private loop(t: number): void {
    const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 0;
    this.last = t;
    const { macros, level } = this.read();
    this.time += dt * (0.04 + macros.motion * 0.22 + level * 0.6);
    this.draw();
    if (this.animated) this.frame = requestAnimationFrame(this.loop);
  }

  private draw(): void {
    const { macros, level, hills } = this.read();
    const { cols, rows, field } = this;
    const w = (cols - 1) * CELL;
    const h = (rows - 1) * CELL;
    const aspect = w / Math.max(1, h);
    const sx = 0.75 + macros.space * 0.9;
    const sy = 0.5 + macros.space * 0.35;
    const amp = 0.1 + macros.motion * 0.12 + level * 0.6;
    const freq = 0.9 + macros.color * 1.3;
    const octaves = 2 + Math.round(macros.color * 1.5);
    const base = hills.length ? 0.4 : 1;
    const bumps = hills.map((b) => ({ u: (b.x * 2 - 1) * aspect, v: b.y * 2 - 1, a: b.height, k: 1 / (b.width * b.width) }));

    for (let j = 0; j < rows; j++) {
      const v = (j / (rows - 1)) * 2 - 1;
      for (let i = 0; i < cols; i++) {
        const u = ((i / (cols - 1)) * 2 - 1) * aspect;
        let f = base * Math.exp(-((u * u) / (sx * sx) + (v * v) / (sy * sy)));
        let a = amp;
        let q = freq;
        for (let o = 0; o < octaves; o++) {
          f += a * noise3(u * q, v * q, this.time + o * 7.31);
          a *= 0.5;
          q *= 2.03;
        }
        for (const b of bumps) {
          const du = u - b.u;
          const dv = v - b.v;
          f += b.a * Math.exp(-(du * du + dv * dv) * b.k);
        }
        field[j * cols + i] = f;
      }
    }

    const g = this.g;
    const scale = this.canvas.width / Math.max(1, this.canvas.getBoundingClientRect().width);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, w + CELL, h + CELL);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = this.ink;
    const count = 7 + Math.round(macros.tone * 7);
    for (let k = 0; k < count; k++) {
      const height = 0.12 + (k / count) * 1.15;
      g.globalAlpha = 0.28 + 0.6 * (k / count);
      g.lineWidth = k === count - 1 ? 1.4 : 1;
      g.beginPath();
      this.trace(height);
      g.stroke();
    }
    g.globalAlpha = 1;
    const box = this.canvas.getBoundingClientRect();
    this.over(g, box.width, box.height);
  }

  private trace(level: number): void {
    const { cols, rows, field, g } = this;
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const a = field[j * cols + i];
        const b = field[j * cols + i + 1];
        const c = field[(j + 1) * cols + i + 1];
        const d = field[(j + 1) * cols + i];
        const idx = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
        const edges = CASES[idx];
        if (!edges || edges.length === 0) continue;
        const x = i * CELL;
        const y = j * CELL;
        const at = (e: Edge): [number, number] => {
          if (e === 0) return [x + CELL * ((level - a) / (b - a)), y];
          if (e === 1) return [x + CELL, y + CELL * ((level - b) / (c - b))];
          if (e === 2) return [x + CELL * ((level - d) / (c - d)), y + CELL];
          return [x, y + CELL * ((level - a) / (d - a))];
        };
        for (let s = 0; s + 1 < edges.length; s += 2) {
          const e1 = edges[s];
          const e2 = edges[s + 1];
          if (e1 === undefined || e2 === undefined) continue;
          const p = at(e1);
          const q = at(e2);
          g.moveTo(p[0], p[1]);
          g.lineTo(q[0], q[1]);
        }
      }
    }
  }
}
