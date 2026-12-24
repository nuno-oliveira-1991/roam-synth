import { PLACES, type Place } from './places.ts';
import { cleanSong, emptySong, type Song } from './sequencer.ts';
import { FIRST, STOP_CHOICES, type Saved, type Stop } from './store.ts';

const UNTITLED = 'untitled';

function print(song: Song): string {
  return JSON.stringify([
    song.bpm,
    song.root,
    song.scale,
    song.route,
    song.routeBars,
    song.round,
    song.land,
    song.loops.map((l) => [l.bars, l.notes.map((n) => [n.step, n.note, n.length, n.velocity]).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0)), l.sound.patch, l.sound.macros, l.level, l.pan, l.chance, l.wander, l.spot]),
  ]);
}

const laid = (trip: readonly Stop[]): string => JSON.stringify(trip);

export const songOf = (place: Place): Song => cleanSong(structuredClone(place.song), FIRST);

export const untitled = (): Place => ({ id: '', name: UNTITLED, kind: 'mine', song: emptySong(FIRST) });

const fresh = (): string => `mine:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function held({ places, edited, visit, placeId, song }: Saved): Map<string, Place> {
  const name = PLACES.find((p) => p.id === placeId)?.name ?? UNTITLED;
  const loose: Place[] = edited && !places.some((p) => p.id === placeId) ? [{ id: visit, name, kind: 'mine', song }] : [];
  return new Map([...loose, ...places].map((p) => [p.id, p]));
}

function adopt(song: Song, from: Song): void {
  const { current, chain, click, roam, you } = song;
  const loops = from.loops.map((l, i) => ({ ...l, on: song.loops[i]?.on ?? l.on }));
  Object.assign(song, from, { current, chain, click, roam, you, loops });
}

function blend<T>(was: readonly T[], now: readonly T[], ours: readonly T[], id: (x: T) => string): T[] {
  const [before, there, here] = [was, now, ours].map((list) => new Set(list.map(id)));
  return [...ours.filter((x) => there.has(id(x)) || !before.has(id(x))), ...now.filter((x) => !before.has(id(x)) && !here.has(id(x)))];
}

export class Atlas {
  travelling = false;
  private bound: Place | null = null;
  private leaving = false;
  private at: Stop | null = null;
  private next = 0;
  private discard = false;
  private readonly state: Saved;

  constructor(state: Saved) {
    this.state = state;
    if (this.find(state.visit)) state.visit = fresh();
    const reworked = !state.edited && this.edited(state.song);
    this.hold(reworked ? songOf(this.here) : state.song);
  }

  all(): Place[] {
    return [...this.state.places, ...PLACES];
  }

  find(id: string): Place | undefined {
    return this.all().find((p) => p.id === id);
  }

  get mine(): Place | undefined {
    return this.state.places.find((p) => p.id === this.state.placeId);
  }

  get name(): string {
    return this.here.name;
  }

  get heading(): Place | null {
    if (this.bound || !this.leaving) return this.bound;
    return this.find(this.ahead?.id ?? '') ?? null;
  }

  get stop(): number | null {
    return this.travelling && this.at ? this.state.trip.indexOf(this.at) : null;
  }

  edited(song: Song): boolean {
    return !this.mine && !this.discard && print(song) !== print(songOf(this.here));
  }

  go(place: Place): void {
    const stop = this.travelling ? this.state.trip.findIndex((s) => s.id === place.id) : -1;
    this.bound = place;
    this.leaving = false;
    this.travelling = stop >= 0;
    if (stop >= 0) this.next = stop;
  }

  setOut(from?: number): void {
    const { trip } = this.state;
    if (!trip.length) return;
    const here = from === undefined ? trip.findIndex((s) => s.id === this.state.placeId) : -1;
    this.travelling = true;
    this.bound = null;
    this.leaving = here < 0;
    if (here < 0) this.next = from ?? 0;
    else this.reach(here);
  }

  end(): void {
    this.travelling = false;
    this.leaving = false;
  }

  onward(bars: number): boolean {
    const stayed = bars > 0 && bars >= (this.at?.bars ?? 0);
    if (this.travelling && stayed && !this.bound && this.ahead !== this.at) this.leaving = true;
    return this.heading !== null;
  }

  arrive(left: Song): Song {
    const { placeId } = this.state;
    if (this.edited(left)) {
      const kept = this.settle(this.name, left);
      if (this.bound?.id !== placeId) this.swap(placeId, kept.id);
    }
    const place = this.heading ?? untitled();
    if (this.travelling) this.reach(this.next);
    else this.at = null;
    this.bound = null;
    this.leaving = false;
    this.discard = false;
    this.state.placeId = place.id;
    this.hold(songOf(place));
    return this.state.song;
  }

  add(name: string, song: Song, id = fresh()): Place {
    const place: Place = { id, name: this.unused(name), kind: 'mine', song };
    this.state.places = [place, ...this.state.places];
    return place;
  }

  keep(name: string, song: Song, mine?: Place): void {
    const kept = this.state.places.find((p) => p.song === song);
    if (kept && kept !== mine) {
      this.rename(kept, name);
      return;
    }
    if (song !== this.state.song) {
      this.add(name, structuredClone(song));
      return;
    }
    const place = this.edited(song) ? this.settle(name, song) : this.add(name, song);
    if (mine) mine.song = structuredClone(song);
    else this.swap(this.state.placeId, place.id);
    this.state.placeId = place.id;
  }

  rename(place: Place, name: string): void {
    place.name = this.unused(name, place);
  }

  remove(id: string): boolean {
    const here = id === this.state.placeId;
    this.state.places = this.state.places.filter((p) => p.id !== id);
    this.take((s) => s.id === id);
    if (this.bound?.id === id) this.bound = null;
    if (here) {
      this.state.placeId = '';
      this.discard = true;
    }
    return here;
  }

  meet(was: Saved, now: Saved): boolean {
    const { state } = this;
    state.edited = this.edited(state.song);
    const before = held(was);
    const there = held(now);
    const here = held(state);
    if (state.edited) {
      this.swap(state.placeId, state.visit);
      state.placeId = state.visit;
    }
    const alike = (a: Place, b?: Place): boolean => b !== undefined && print(a.song) === print(b.song);
    const changed = (p: Place): boolean => !alike(p, before.get(p.id));
    let adopted = false;
    const ours = [...here.values()].filter((p) => !there.has(p.id) && (changed(p) || p.song === state.song));
    const theirs = [...there.values()].flatMap((t): Place[] => {
      const o = here.get(t.id);
      if (!o) return changed(t) ? [t] : [];
      if (o.name === before.get(o.id)?.name) o.name = t.name;
      if (!changed(t) || alike(o, t)) return [o];
      if (changed(o)) {
        o.id = fresh();
        if (o.song === state.song) state.placeId = o.id;
        return [o, t];
      }
      if (o.song === state.song) {
        adopt(state.song, t.song);
        adopted = true;
      } else o.song = t.song;
      return [o];
    });
    state.places = [...ours, ...theirs];
    for (const p of state.places) this.rename(p, p.name);
    if (this.find(state.visit)) state.visit = fresh();
    state.user = blend(was.user, now.user, state.user, (p) => p.id);
    const drawn = new Map(was.themes.map((t) => [t.id, JSON.stringify(t)]));
    const redrawn = new Map(now.themes.filter((t) => drawn.get(t.id) !== JSON.stringify(t)).map((t) => [t.id, t]));
    state.themes = blend(was.themes, now.themes, state.themes, (t) => t.id).map((t) => (drawn.get(t.id) === JSON.stringify(t) ? (redrawn.get(t.id) ?? t) : t));
    state.starred = blend(was.starred, now.starred, state.starred, (s) => s);
    if (laid(state.trip) === laid(was.trip) && laid(now.trip) !== laid(was.trip)) this.relay(now.trip);
    this.take((s) => !this.find(s.id));
    if (this.bound?.id && !this.find(this.bound.id)) this.bound = null;
    return adopted;
  }

  beside(by: number): Place | undefined {
    const all = this.all();
    const from = all.findIndex((p) => p.id === (this.heading?.id ?? this.state.placeId));
    if (from < 0) return by > 0 ? all[0] : all[all.length - 1];
    return all[(from + by + all.length) % all.length];
  }

  addStop(id: string): void {
    this.state.trip = [...this.state.trip, { id, bars: 8 }];
  }

  clearTrip(): void {
    this.take(() => true);
  }

  dropStop(i: number): void {
    const gone = this.state.trip[i];
    this.take((s) => s === gone);
  }

  insertStop(id: string, after: number): void {
    const { trip } = this.state;
    const from = trip.findIndex((s) => s.id === id);
    if (from >= 0) this.moveStop(from, from <= after ? after : after + 1);
    else this.order([...trip.slice(0, after + 1), { id, bars: 8 }, ...trip.slice(after + 1)]);
  }

  moveStop(from: number, to: number): void {
    const { trip } = this.state;
    const stop = trip[from];
    if (!stop) return;
    const rest = trip.filter((s) => s !== stop);
    this.order([...rest.slice(0, to), stop, ...rest.slice(to)]);
  }

  stay(i: number, by: number): void {
    const stop = this.state.trip[i];
    if (!stop) return;
    const at = STOP_CHOICES.findIndex((b) => b === stop.bars);
    stop.bars = STOP_CHOICES[(at + by + STOP_CHOICES.length) % STOP_CHOICES.length] ?? stop.bars;
  }

  private get here(): Place {
    return this.find(this.state.placeId) ?? untitled();
  }

  private get ahead(): Stop | undefined {
    return this.state.trip[this.next] ?? this.state.trip[0];
  }

  private settle(name: string, song: Song): Place {
    const place = this.add(name, song, this.state.visit);
    this.state.visit = fresh();
    return place;
  }

  private order(trip: Stop[]): void {
    const goal = this.leaving || this.bound ? this.ahead : undefined;
    this.state.trip = trip;
    if (goal) this.next = trip.indexOf(goal);
    else if (this.at && trip.includes(this.at)) this.next = trip.indexOf(this.at) + 1;
  }

  private relay(trip: Stop[]): void {
    const id = this.at?.id;
    const same = this.at ? this.state.trip.indexOf(this.at) : -1;
    const i = trip[same]?.id === id ? same : trip.findIndex((s) => s.id === id);
    this.state.trip = trip;
    if (i >= 0) this.reach(i);
    else this.at = null;
  }

  private hold(song: Song): void {
    this.state.song = song;
    const mine = this.mine;
    if (mine) mine.song = song;
  }

  private reach(i: number): void {
    const { trip } = this.state;
    this.at = trip[i] ?? trip[0] ?? null;
    this.next = this.at ? trip.indexOf(this.at) + 1 : 0;
  }

  private take(out: (s: Stop) => boolean): void {
    const { trip } = this.state;
    if (this.ahead && out(this.ahead)) this.leaving = false;
    this.next -= trip.slice(0, this.next).filter(out).length;
    this.state.trip = trip.filter((s) => !out(s));
    if (!this.state.trip.length) this.end();
  }

  private swap(from: string, to: string): void {
    if (!this.at) return;
    for (const s of this.state.trip) if (s.id === from) s.id = to;
  }

  private unused(name: string, but?: Place): string {
    const names = new Set(this.all().filter((p) => p !== but).map((p) => p.name));
    if (name !== UNTITLED && !names.has(name)) return name;
    for (let n = name === UNTITLED ? 1 : 2; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`;
  }
}
