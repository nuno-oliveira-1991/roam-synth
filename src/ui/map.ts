import type { Activity } from '../audio/engine.ts';
import type { Macros } from '../audio/patch.ts';
import type { Country } from '../lands.ts';
import { has, wayOf, type Song } from '../sequencer.ts';
import { away, EARSHOT, PER_LEG, pointsOf, thin, traced, WIDE, within, type Spot } from '../walk.ts';
import { inkOf, type Ink } from './ink.ts';
import { Contour, type Hill } from './contour.ts';

export type MapTool = 'walk' | 'route';

export interface MapEvents {
  song: () => Song;
  country: () => Country;
  snap: () => boolean;
  before: () => void;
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
  route: (route: Spot[], drawn: boolean) => void;
  picked: () => void;
}

type Drag =
  | { mode: 'spot'; loop: number; x: number; y: number; moved: boolean }
  | { mode: 'walk' }
  | { mode: 'draw'; path: Spot[]; start: Spot; x: number; y: number; moved: boolean }
  | { mode: 'point'; index: number; route: Spot[]; added: boolean; x: number; y: number; moved: boolean };

type Hit = { on: 'point'; index: number } | { on: 'line'; leg: number } | null;

interface Snapped {
  spot: Spot;
  across: number | null;
  down: number | null;
}

const REACH = 15;
const GRAB = 9;
const PULL = 16;
const ALIGN = 6;
const TITLES: Record<MapTool, string> = {
  walk: 'the map · drag to walk, with roam on you hear what is near · draw path: draw the way you walk by itself',
  route: 'the map · click: add a point to the path · drag: draw a new path · drag a point or the line to shape it',
};
const POINT = 'a point of the path · drag: move it · right-click, or click and ⌫: take it out';
const LINE = 'the path · drag to pull it into shape, with a new point there · ⌘z takes it back';

export class TravelMap {
  tool: MapTool = 'walk';
  private readonly canvas: HTMLCanvasElement;
  private readonly events: MapEvents;
  private readonly contour: Contour;
  private drag: Drag | null = null;
  private finger = -1;
  private hover: Hit = null;
  private picked: number | null = null;
  private guide: Snapped | null = null;
  private ink: Ink;

  constructor(canvas: HTMLCanvasElement, events: MapEvents) {
    this.canvas = canvas;
    this.events = events;
    this.ink = inkOf(canvas);
    this.contour = new Contour(
      canvas,
      () => ({ macros: events.macros(), level: events.level(), hills: this.hills(), land: events.country() }),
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
    this.hover = null;
    this.pick(null);
    this.refresh();
  }

  get point(): number | null {
    return this.tool === 'route' && this.picked !== null && this.picked < this.points.length ? this.picked : null;
  }

  unpick(): boolean {
    if (this.point === null) return false;
    this.pick(null);
    this.refresh();
    return true;
  }

  dropPoint(): boolean {
    if (this.point === null) return false;
    this.take(this.point);
    return true;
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

  private get points(): Spot[] {
    return this.drag?.mode === 'point' ? this.drag.route : pointsOf(this.events.song().route);
  }

  private pick(index: number | null): void {
    this.picked = index;
    this.events.picked();
  }

  private take(index: number): void {
    const route = this.points.filter((_, i) => i !== index);
    this.pick(null);
    this.hover = null;
    this.events.route(route, false);
    this.refresh();
  }

  private snapped({ x, y }: Spot, w: number, h: number, but: number | null = null): Snapped {
    const free = { spot: within({ x, y }), across: null, down: null };
    if (!this.events.snap()) return free;
    const loops = this.events.song().loops.filter(has).map((l) => l.spot);
    const near = loops.filter((s) => Math.hypot((s.x - x) * w, (s.y - y) * h) < PULL);
    const [closest] = near.sort((a, b) => away(a, { x, y }) - away(b, { x, y }));
    if (closest) return { spot: { ...closest }, across: null, down: null };
    const marks = [...loops, ...this.points.filter((_, i) => i !== but)];
    const line = (key: 'x' | 'y', at: number, size: number): number | null => {
      const [best] = marks.map((m) => m[key]).filter((v) => Math.abs(v - at) * size < ALIGN).sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
      return best ?? null;
    };
    const [down, across] = [line('x', x, w), line('y', y, h)];
    return { spot: within({ x: down ?? x, y: across ?? y }), across, down };
  }

  private overPath(g: CanvasRenderingContext2D, w: number, h: number): void {
    const { fg, bg, dim } = this.ink;
    const song = this.events.song();
    const d = this.drag;
    const drawing = d?.mode === 'draw' && d.moved;
    const route = d?.mode === 'point' ? d.route : song.route;
    const way = drawing ? d.path : wayOf({ route, round: song.round });
    g.strokeStyle = fg;
    if (way.length > 1) {
      g.setLineDash(d?.mode === 'point' || drawing || this.hover?.on === 'line' ? [] : [2, 5]);
      g.beginPath();
      way.forEach((p, i) => (i ? g.lineTo(p.x * w, p.y * h) : g.moveTo(p.x * w, p.y * h)));
      if (!drawing) g.closePath();
      g.stroke();
      g.setLineDash([]);
    }
    if (this.guide && d) {
      g.strokeStyle = dim;
      g.beginPath();
      if (this.guide.down !== null) {
        g.moveTo(this.guide.down * w, 0);
        g.lineTo(this.guide.down * w, h);
      }
      if (this.guide.across !== null) {
        g.moveTo(0, this.guide.across * h);
        g.lineTo(w, this.guide.across * h);
      }
      g.stroke();
      g.strokeStyle = fg;
    }
    if (this.tool !== 'route') return;
    const points = drawing ? d.path.slice(0, 1) : this.points;
    points.forEach((p, i) => {
      const [x, y] = [Math.round(p.x * w), Math.round(p.y * h)];
      const held = this.picked === i || (d?.mode === 'point' && d.index === i) || (this.hover?.on === 'point' && this.hover.index === i);
      if (song.loops.some((l) => has(l) && away(l.spot, p) < 0.004)) {
        g.lineWidth = held ? 2 : 1;
        g.strokeRect(x - 13.5, y - 13.5, 27, 27);
        g.lineWidth = 1;
        return;
      }
      const r = held ? 5 : 3;
      g.fillStyle = i === 0 || held ? fg : bg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
      g.strokeRect(x - r - 0.5, y - r - 0.5, r * 2 + 1, r * 2 + 1);
    });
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
    g.lineWidth = 1;
    g.strokeStyle = fg;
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
    this.overPath(g, w, h);
    g.beginPath();
    const onLoop = song.loops.some((l) => has(l) && Math.hypot((l.spot.x - you.x) * w, (l.spot.y - you.y) * h) < 12);
    g.arc(you.x * w, you.y * h, onLoop ? 18 : 6, 0, Math.PI * 2);
    g.fillStyle = bg;
    if (!onLoop) g.fill();
    g.strokeStyle = fg;
    g.stroke();
    if (!song.roam || onLoop) return;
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

  private hitAt(x: number, y: number, w: number, h: number): Hit {
    if (this.tool !== 'route') return null;
    const { points } = this;
    const index = points.findLastIndex((p) => Math.hypot(p.x * w - x, p.y * h - y) < GRAB);
    if (index >= 0) return { on: 'point', index };
    if (points.length < 2) return null;
    const { round } = this.events.song();
    const way = wayOf({ route: points, round });
    const i = way.findIndex((a, k) => {
      const b = way[(k + 1) % way.length] ?? a;
      const [dx, dy, px, py] = [(b.x - a.x) * w, (b.y - a.y) * h, x - a.x * w, y - a.y * h];
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(px - dx * t, py - dy * t) < GRAB;
    });
    return i < 0 ? null : { on: 'line', leg: way.length > points.length ? Math.floor(i / PER_LEG) : i };
  }

  private wire(): void {
    const local = (e: MouseEvent) => {
      const r = this.canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const hit = this.hitAt(x, y, r.width, r.height);
      return { x, y, w: r.width, h: r.height, raw: { x: x / r.width, y: y / r.height }, hit, loop: this.loopAt(x, y, r.width, r.height) };
    };
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('pointerdown', (e) => {
      const { x, y, w, h, raw, hit, loop } = local(e);
      if (this.drag) return;
      if (e.button === 2 && hit?.on === 'point') this.take(hit.index);
      if (e.button !== 0) return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this.finger = e.pointerId;
      if (loop !== null && e.shiftKey) this.events.turn(loop);
      else if (this.tool === 'walk') {
        this.drag = loop === null ? { mode: 'walk' } : { mode: 'spot', loop, x, y, moved: false };
        if (loop === null) this.events.walk(within(raw));
      } else if (hit?.on === 'point') {
        this.drag = { mode: 'point', index: hit.index, route: this.points, added: false, x, y, moved: false };
        this.pick(hit.index);
      } else if (hit) {
        const { points } = this;
        const index = hit.leg + 1;
        this.drag = { mode: 'point', index, route: [...points.slice(0, index), within(raw), ...points.slice(index)], added: true, x, y, moved: false };
        this.pick(index);
      } else {
        const start = this.snapped(raw, w, h).spot;
        this.drag = { mode: 'draw', path: [start], start, x, y, moved: false };
        this.pick(null);
      }
      this.refresh();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.drag && e.pointerId !== this.finger) return;
      const { x, y, w, h, raw, hit, loop } = local(e);
      const d = this.drag;
      if (!d) {
        const name = loop === null ? undefined : this.events.song().loops[loop]?.sound.name;
        const land = this.tool === 'walk' ? `loop ${(loop ?? 0) + 1} · ${name ?? ''} · click: edit it · drag: move it · shift-click: on or off` : `loop ${(loop ?? 0) + 1} · ${name ?? ''} · click: lead the path to it · shift-click: on or off`;
        this.canvas.title = hit ? (hit.on === 'point' ? POINT : LINE) : loop === null ? TITLES[this.tool] : land;
        this.canvas.style.cursor = hit ? 'grab' : loop !== null ? 'pointer' : 'crosshair';
        if (JSON.stringify(hit) !== JSON.stringify(this.hover)) {
          this.hover = hit;
          this.refresh();
        }
        return;
      }
      if (d.mode === 'walk') this.events.walk(within(raw));
      else {
        if (!d.moved && Math.hypot(x - d.x, y - d.y) < 4) return;
        if (d.mode === 'draw') d.path.push(within(raw));
        else if (d.mode === 'point') {
          this.guide = this.snapped(raw, w, h, d.index);
          const { spot } = this.guide;
          d.route = d.route.map((p, i) => (i === d.index ? spot : p));
        } else {
          const moving = this.events.song().loops[d.loop];
          if (!moving) return;
          if (!d.moved) this.events.before();
          moving.spot = within(raw);
          this.events.moved();
        }
        d.moved = true;
      }
      this.refresh();
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.finger) return;
      const { w, h } = local(e);
      const d = this.drag;
      const { points } = this;
      this.drag = null;
      this.guide = null;
      if (d?.mode === 'spot' && !d.moved) this.events.pick(d.loop);
      else if (d?.mode === 'walk') this.events.arrived();
      else if (d?.mode === 'point' && (d.moved || d.added)) this.events.route(thin(d.route), false);
      else if (d?.mode === 'draw' && !d.moved) {
        const route = thin([...points, d.start]);
        this.events.route(route, false);
        this.pick(route.length - 1);
      } else if (d?.mode === 'draw') {
        const route = thin(traced(d.path).map((p) => this.onLoop(p, w, h)));
        if (route.length > 1) this.events.route(route, true);
      }
      this.refresh();
    };
    this.canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.refresh();
    });
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== this.finger) return;
      this.drag = null;
      this.guide = null;
      this.refresh();
    });
  }

  private onLoop(p: Spot, w: number, h: number): Spot {
    const { spot, across, down } = this.snapped(p, w, h);
    return across === null && down === null ? spot : p;
  }
}
