import type { Activity } from '../audio/engine.ts';
import type { Macros } from '../audio/patch.ts';
import { has, type Song } from '../sequencer.ts';
import { EARSHOT, fine, pull, thin, WIDE, within, type Spot } from '../walk.ts';
import { inkOf, type Ink } from './ink.ts';
import { Contour, type Hill } from './contour.ts';

export type MapTool = 'walk' | 'route';

export interface MapEvents {
  song: () => Song;
  you: () => Spot;
  macros: () => Macros;
  level: () => number;
  activity: () => Activity[];
  sounds: (loop: number) => boolean;
  pick: (loop: number) => void;
  turn: (loop: number) => void;
  moved: () => void;
  walk: (to: Spot) => void;
  arrived: () => void;
  route: (route: Spot[]) => void;
}

type Drag = { mode: 'spot'; loop: number; x: number; y: number; moved: boolean } | { mode: 'walk' } | { mode: 'route'; path: Spot[] } | { mode: 'pull'; route: Spot[]; from: Spot; path: Spot[] };

const REACH = 15;
const GRAB = 9;
const TITLES: Record<MapTool, string> = {
  walk: 'the map · drag to walk, with roam on you hear what is near · draw path: draw the way you walk by itself',
  route: 'the map · drag to draw a new path: you walk it while the loops play · drag the path itself to pull it into shape',
};

export class TravelMap {
  tool: MapTool = 'walk';
  private readonly canvas: HTMLCanvasElement;
  private readonly events: MapEvents;
  private readonly contour: Contour;
  private drag: Drag | null = null;
  private onLine = false;
  private ink: Ink;

  constructor(canvas: HTMLCanvasElement, events: MapEvents) {
    this.canvas = canvas;
    this.events = events;
    this.ink = inkOf(canvas);
    this.contour = new Contour(
      canvas,
      () => ({ macros: events.macros(), level: events.level(), hills: this.hills(), land: events.song().land }),
      (g, w, h) => this.overlay(g, w, h),
    );
    canvas.title = TITLES.walk;
    this.wire();
  }

  get walking(): boolean {
    return this.drag?.mode === 'walk';
  }

  setTool(tool: MapTool): void {
    this.tool = tool;
    this.canvas.dataset.tool = tool;
    this.canvas.title = TITLES[tool];
    this.onLine = false;
    this.refresh();
  }

  setAnimated(on: boolean): void {
    this.contour.setAnimated(on);
  }

  restyle(): void {
    this.ink = inkOf(this.canvas);
    this.contour.restyle();
  }

  refresh(): void {
    this.contour.refresh();
  }

  private hills(): Hill[] {
    const song = this.events.song();
    const activity = this.events.activity();
    const loud = song.loops.map(() => 0);
    const notes: Hill[] = [];
    for (const { note, amount, group } of activity) {
      const loop = song.loops[group];
      if (!loop) continue;
      loud[group] = Math.max(loud[group] ?? 0, amount);
      const angle = note * 0.9;
      notes.push({ x: loop.spot.x + Math.cos(angle) * 0.045, y: loop.spot.y + Math.sin(angle) * 0.1, height: 0.3 * amount, width: 0.16 });
    }
    const hills = song.loops.flatMap((loop, i) => (has(loop) ? [{ ...loop.spot, height: (loop.on ? 0.3 : 0.12) + 0.4 * (loud[i] ?? 0), width: 0.42 }] : []));
    return [...hills, ...notes];
  }

  private overlay(g: CanvasRenderingContext2D, w: number, h: number): void {
    const { fg, bg, dim } = this.ink;
    const song = this.events.song();
    const you = this.events.you();
    const route = this.drag?.mode === 'route' || this.drag?.mode === 'pull' ? this.drag.path : song.route;
    g.lineWidth = 1;
    g.strokeStyle = fg;
    if (route.length > 1) {
      const held = this.onLine || this.drag?.mode === 'pull';
      g.setLineDash(held ? [] : [2, 5]);
      g.beginPath();
      route.forEach((p, i) => (i ? g.lineTo(p.x * w, p.y * h) : g.moveTo(p.x * w, p.y * h)));
      if (this.drag?.mode !== 'route') g.closePath();
      g.stroke();
      g.setLineDash([]);
    }
    if (song.roam) {
      g.globalAlpha = 0.35;
      g.beginPath();
      g.ellipse(you.x * w, you.y * h, (EARSHOT * w) / WIDE, EARSHOT * h, 0, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
    g.font = `11px ${getComputedStyle(this.canvas).fontFamily}`;
    g.textBaseline = 'middle';
    song.loops.forEach((loop, i) => {
      if (!has(loop)) return;
      const x = Math.round(loop.spot.x * w);
      const y = Math.round(loop.spot.y * h);
      const on = loop.on || this.events.sounds(i);
      g.fillStyle = on ? fg : bg;
      g.fillRect(x - 8, y - 8, 16, 16);
      g.strokeStyle = on ? fg : dim;
      g.strokeRect(x - 7.5, y - 7.5, 15, 15);
      if (i === song.current) g.strokeRect(x - 10.5, y - 10.5, 21, 21);
      g.fillStyle = on ? bg : dim;
      g.textAlign = 'center';
      g.fillText(String(i + 1), x, y + 1);
      const right = x + 16 + g.measureText(loop.sound.name).width < w;
      g.textAlign = right ? 'left' : 'right';
      g.lineWidth = 6;
      g.strokeStyle = bg;
      g.strokeText(loop.sound.name, x + (right ? 16 : -16), y + 1);
      g.lineWidth = 1;
      g.fillStyle = on ? fg : dim;
      g.fillText(loop.sound.name, x + (right ? 16 : -16), y + 1);
    });
    g.beginPath();
    g.arc(you.x * w, you.y * h, 6, 0, Math.PI * 2);
    g.fillStyle = bg;
    g.fill();
    g.strokeStyle = fg;
    g.stroke();
    if (!song.roam) return;
    g.beginPath();
    g.arc(you.x * w, you.y * h, 3, 0, Math.PI * 2);
    g.fillStyle = fg;
    g.fill();
  }

  private loopAt(x: number, y: number, w: number, h: number): number | null {
    const loops = this.events.song().loops;
    for (let i = loops.length - 1; i >= 0; i--) {
      const loop = loops[i];
      if (has(loop) && Math.abs(loop.spot.x * w - x) < REACH && Math.abs(loop.spot.y * h - y) < REACH) return i;
    }
    return null;
  }

  private nearLine(x: number, y: number, w: number, h: number): boolean {
    const { route } = this.events.song();
    if (route.length < 2) return false;
    return route.some((a, i) => {
      const b = route[(i + 1) % route.length] ?? a;
      const [dx, dy, px, py] = [(b.x - a.x) * w, (b.y - a.y) * h, x - a.x * w, y - a.y * h];
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(px - dx * t, py - dy * t) < GRAB;
    });
  }

  private wire(): void {
    const local = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const loop = this.loopAt(x, y, r.width, r.height);
      const line = loop === null && this.tool === 'route' && this.nearLine(x, y, r.width, r.height);
      return { x, y, spot: within({ x: x / r.width, y: y / r.height }), loop, line };
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      const { x, y, spot, loop, line } = local(e);
      if (loop !== null && e.shiftKey) this.events.turn(loop);
      else if (loop !== null) this.drag = { mode: 'spot', loop, x, y, moved: false };
      else if (line) {
        const route = fine(this.events.song().route);
        this.drag = { mode: 'pull', route, from: spot, path: route };
      } else if (this.tool === 'route') this.drag = { mode: 'route', path: [spot] };
      else {
        this.drag = { mode: 'walk' };
        this.events.walk(spot);
      }
      this.refresh();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const { x, y, spot, loop, line } = local(e);
      const d = this.drag;
      if (!d) {
        const name = loop === null ? undefined : this.events.song().loops[loop]?.sound.name;
        this.canvas.title = loop === null ? (line ? 'the path · drag to pull it into shape · ⌘z takes it back' : TITLES[this.tool]) : `loop ${loop + 1} · ${name ?? ''} · click: edit it · drag: move it · shift-click: on or off`;
        this.canvas.style.cursor = loop !== null ? 'pointer' : line ? 'grab' : 'crosshair';
        if (line !== this.onLine) {
          this.onLine = line;
          this.refresh();
        }
        return;
      }
      if (d.mode === 'walk') this.events.walk(spot);
      else if (d.mode === 'route') d.path.push(spot);
      else if (d.mode === 'pull') d.path = pull(d.route, d.from, { x: spot.x - d.from.x, y: spot.y - d.from.y });
      else {
        const moving = this.events.song().loops[d.loop];
        if (!moving || (!d.moved && Math.hypot(x - d.x, y - d.y) < 4)) return;
        d.moved = true;
        moving.spot = spot;
        this.events.moved();
      }
      this.refresh();
    });
    const end = () => {
      const d = this.drag;
      this.drag = null;
      if (d?.mode === 'spot' && !d.moved) this.events.pick(d.loop);
      else if (d?.mode === 'walk') this.events.arrived();
      else if (d?.mode === 'route' || (d?.mode === 'pull' && d.path !== d.route)) {
        const route = thin(d.path);
        if (route.length > 1) this.events.route(route);
      }
      this.refresh();
    };
    this.canvas.addEventListener('pointerleave', () => {
      this.onLine = false;
      this.refresh();
    });
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }
}
