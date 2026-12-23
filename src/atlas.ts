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
    song.loops.map((l) => [l.bars, l.notes.map((n) => [n.step, n.note, n.length, n.velocity]).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0)), l.sound.patch, l.sound.macros, l.level, l.pan, l.chance, l.wander, l.spot]),
  ]);
}

export const songOf = (place: Place): Song => cleanSong(structuredClone(place.song), FIRST);

export const untitled = (): Place => ({ id: '', name: UNTITLED, kind: 'mine', song: emptySong(FIRST) });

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
      const kept = this.add(this.name, left);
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

  add(name: string, song: Song): Place {
    const place: Place = { id: `mine:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: this.unused(name), kind: 'mine', song };
    this.state.places = [place, ...this.state.places];
    return place;
  }

  keep(name: string, song: Song, mine?: Place): void {
    if (song !== this.state.song) {
      const kept = this.state.places.find((p) => p.song === song);
      if (kept && kept !== mine) this.rename(kept, name);
      else this.add(name, structuredClone(song));
      return;
    }
    const place = this.add(name, song);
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

  beside(by: number): Place | undefined {
    const all = this.all();
    const from = all.findIndex((p) => p.id === (this.heading?.id ?? this.state.placeId));
    if (from < 0) return by > 0 ? all[0] : all[all.length - 1];
    return all[(from + by + all.length) % all.length];
  }

  addStop(id: string): void {
    this.state.trip = [...this.state.trip, { id, bars: 8 }];
  }

  dropStop(i: number): void {
    const gone = this.state.trip[i];
    this.take((s) => s === gone);
  }

  longer(i: number): void {
    const stop = this.state.trip[i];
    if (stop) stop.bars = STOP_CHOICES.find((b) => b > stop.bars) ?? STOP_CHOICES[0];
  }

  private get here(): Place {
    return this.find(this.state.placeId) ?? untitled();
  }

  private get ahead(): Stop | undefined {
    return this.state.trip[this.next] ?? this.state.trip[0];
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
