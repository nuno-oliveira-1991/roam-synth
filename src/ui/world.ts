import type { Macros } from '../audio/patch.ts';
import type { Place } from '../places.ts';
import { sitesOf, type Site } from '../world.ts';
import { timeOf } from './dom.ts';
import { Contour } from './contour.ts';
import { inkOf, type Ink } from './ink.ts';
import type { PlaceView } from './places.ts';
import type { World } from './terrain.ts';

export interface WorldEvents {
  macros: () => Macros;
  level: () => number;
  go: (place: Place) => void;
  draw: (places: Place[]) => void;
  stay: (stop: number, by: number) => void;
  insert: (place: Place, after: number) => void;
  progress: () => number;
}

interface Point {
  x: number;
  y: number;
}

interface Drag {
  from: Point;
  at: Point;
  moved: boolean;
  passed: Site[];
  leg: number | null;
}

const REACH = 18;
const GRAB = 8;
const TITLE = 'the world · draw a line through places to add them to the trip · click a place to travel there, at the next bar when playing';

export class WorldMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly events: WorldEvents;
  private readonly contour: Contour;
  private view: PlaceView = { places: [], current: '', heading: null, trip: [], at: null, country: () => 'plain', world: 'plain' };
  private sites: Site[] = [];
  private ground: World = { sites: [], rest: 'plain' };
  private known = '';
  private drag: Drag | null = null;
  private finger = -1;
  private leg: number | null = null;
  private ink: Ink;

  constructor(canvas: HTMLCanvasElement, events: WorldEvents) {
    this.canvas = canvas;
    this.events = events;
    this.ink = inkOf(canvas);
    this.contour = new Contour(
      canvas,
      () => ({ macros: events.macros(), level: events.level(), hills: this.sites.map(({ x, y, place }) => ({ x, y, height: place.id === this.view.current ? 0.5 : 0.25, width: 0.3 })), land: this.ground }),
      (g, w, h) => this.overlay(g, w, h),
    );
    canvas.title = TITLE;
    this.wire();
  }

  update(view: PlaceView): void {
    this.view = view;
    const key = JSON.stringify([view.world, view.places.map((p) => [p.id, p.name, view.country(p.song.land)])]);
    if (key !== this.known) {
      this.known = key;
      this.sites = sitesOf(view.places, view.country);
      this.ground = { sites: this.sites, rest: view.world };
    }
    this.contour.refresh();
  }

  setAnimated(on: boolean): void {
    this.contour.setAnimated(on);
  }

  restyle(): void {
    this.ink = inkOf(this.canvas);
    this.contour.restyle();
  }

  private overlay(g: CanvasRenderingContext2D, w: number, h: number): void {
    const { fg, bg, dim } = this.ink;
    const { trip, current, heading, at } = this.view;
    const line = (points: Point[]): void => {
      g.beginPath();
      points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();
    };
    const on = ({ x, y }: Site): Point => ({ x: x * w, y: y * h });
    const { stops } = this;
    g.lineWidth = 1;
    g.strokeStyle = fg;
    g.setLineDash([2, 5]);
    const held = this.drag ? this.drag.leg : this.leg;
    stops.forEach((stop, i) => {
      const next = stops[(i + 1) % stops.length];
      if (!next || next === stop) return;
      g.setLineDash(i === held ? [] : [2, 5]);
      line(i === held && this.drag ? [on(stop), this.drag.at, on(next)] : [on(stop), on(next)]);
    });
    g.setLineDash([]);
    const [from, to] = at === null ? [] : [stops[at], stops[(at + 1) % stops.length]];
    if (this.drag?.passed.length) line([...this.drag.passed.map(on), this.drag.at]);
    g.font = `11px ${getComputedStyle(this.canvas).fontFamily}`;
    g.textBaseline = 'middle';
    for (const site of this.sites) {
      const { id, name } = site.place;
      const x = Math.round(site.x * w);
      const y = Math.round(site.y * h);
      const here = id === current;
      const lit = here || id === heading || (this.drag?.passed.includes(site) ?? false) || (this.drag?.leg !== null && this.drag !== null && this.siteAt(this.drag.at) === site);
      g.fillStyle = here ? fg : bg;
      g.fillRect(x - 8, y - 8, 16, 16);
      g.strokeStyle = lit ? fg : dim;
      g.strokeRect(x - 7.5, y - 7.5, 15, 15);
      if (id === heading || (at !== null && trip[at]?.id === id)) g.strokeRect(x - 10.5, y - 10.5, 21, 21);
      const stop = trip.findIndex((s) => s.id === id);
      g.fillStyle = here ? bg : fg;
      g.textAlign = 'center';
      if (stop >= 0) g.fillText(String(stop + 1), x, y + 1);
      const label = stop >= 0 ? `${name} ${trip[stop]?.bars}b` : name;
      const right = x + 16 + g.measureText(label).width < w;
      const edge = x + (right ? 16 : -16);
      g.textAlign = right ? 'left' : 'right';
      g.lineWidth = 6;
      g.strokeStyle = bg;
      g.strokeText(label, edge, y + 1);
      g.lineWidth = 1;
      g.fillStyle = lit || stop >= 0 ? fg : dim;
      g.fillText(label, edge, y + 1);
    }
    if (!from || !to || from === to) return;
    const t = this.events.progress();
    g.beginPath();
    g.arc((from.x + (to.x - from.x) * t) * w, (from.y + (to.y - from.y) * t) * h, 5, 0, Math.PI * 2);
    g.fillStyle = fg;
    g.fill();
    g.strokeStyle = bg;
    g.stroke();
  }

  private get stops(): Site[] {
    return this.view.trip.flatMap((s) => this.sites.find((site) => site.place.id === s.id) ?? []);
  }

  private siteAt(at: Point): Site | undefined {
    return this.along(at, at)[0];
  }

  private legAt({ x, y }: Point): number | null {
    const { width, height } = this.canvas.getBoundingClientRect();
    const { stops } = this;
    const i = stops.findIndex((a, k) => {
      const b = stops[(k + 1) % stops.length];
      if (!b || a === b) return false;
      const [dx, dy, px, py] = [(b.x - a.x) * width, (b.y - a.y) * height, x - a.x * width, y - a.y * height];
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(px - dx * t, py - dy * t) < GRAB;
    });
    return i < 0 ? null : i;
  }

  private along(from: Point, to: Point): Site[] {
    const { width, height } = this.canvas.getBoundingClientRect();
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = dx * dx + dy * dy;
    return this.sites
      .flatMap((site) => {
        const [x, y] = [site.x * width - from.x, site.y * height - from.y];
        const t = length ? Math.min(1, Math.max(0, (x * dx + y * dy) / length)) : 0;
        return Math.hypot(x - dx * t, y - dy * t) < REACH ? [{ site, t }] : [];
      })
      .sort((a, b) => a.t - b.t)
      .map(({ site }) => site);
  }

  private wire(): void {
    const local = (e: PointerEvent): Point => {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.drag || e.button !== 0) return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this.finger = e.pointerId;
      const at = local(e);
      const over = this.siteAt(at);
      const stop = this.view.trip.findIndex((s) => s.id === over?.place.id);
      if ((e.shiftKey || e.altKey) && stop >= 0) {
        this.events.stay(stop, e.altKey ? -1 : 1);
        return;
      }
      this.drag = { from: at, at, moved: false, passed: over ? [over] : [], leg: over ? null : this.legAt(at) };
      this.contour.refresh();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.drag && e.pointerId !== this.finger) return;
      const at = local(e);
      const d = this.drag;
      if (!d) {
        const over = this.siteAt(at);
        const stop = this.view.trip.find((s) => s.id === over?.place.id);
        const leg = over ? null : this.legAt(at);
        this.canvas.title = over ? `${over.place.name} · click: travel there · drag through places: add them to the trip${stop ? ` · stays ${stop.bars} bars, ${timeOf(stop.bars, over.place.song.bpm)} · shift-click: longer · ⌥click: shorter` : ''}` : leg !== null ? 'the trip · drag the line onto a place to pass through it here: a new stop, or one of the trip moved' : TITLE;
        this.canvas.style.cursor = over ? 'pointer' : leg !== null ? 'grab' : 'crosshair';
        if (leg !== this.leg) {
          this.leg = leg;
          this.contour.refresh();
        }
        return;
      }
      if (!d.moved && Math.hypot(at.x - d.from.x, at.y - d.from.y) < 4) return;
      d.moved = true;
      if (d.leg === null) for (const site of this.along(d.at, at)) if (site !== d.passed[d.passed.length - 1]) d.passed.push(site);
      d.at = at;
      this.contour.refresh();
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (e.pointerId !== this.finger) return;
      const d = this.drag;
      this.drag = null;
      this.leg = null;
      const onto = d && d.leg !== null && d.moved ? this.siteAt(d.at) : undefined;
      if (d && d.leg !== null && onto) this.events.insert(onto.place, d.leg);
      const first = d?.passed[0];
      if (d && first) {
        if (d.moved) this.events.draw(d.passed.map((s) => s.place));
        else this.events.go(first.place);
      }
      this.contour.refresh();
    });
    this.canvas.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== this.finger) return;
      this.drag = null;
      this.contour.refresh();
    });
  }
}
