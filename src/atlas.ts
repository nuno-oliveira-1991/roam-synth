import { PLACES, type Place } from './places.ts';
import { cleanSong, emptySong, has, type Song } from './sequencer.ts';
import { FIRST, STOP_CHOICES, type Saved } from './store.ts';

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
  heading: Place | null = null;
  travelling = false;
  stop = 0;
  private headingStop: number | null = null;
  private discard = false;
  private readonly state: Saved;

  constructor(state: Saved) {
    this.state = state;
    this.hold(state.song);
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
    return this.find(this.state.placeId)?.name ?? UNTITLED;
  }

  hold(song: Song): void {
    const mine = this.mine;
    if (mine) mine.song = song;
  }

  edited(song: Song): boolean {
    if (this.mine) return false;
    const from = this.find(this.state.placeId);
    return from ? print(song) !== print(songOf(from)) : song.loops.some(has);
  }

  head(place: Place): Song {
    this.heading = place;
    this.headingStop = null;
    return songOf(place);
  }

  arrive(left: Song): void {
    if (this.mine) this.hold(left);
    else if (!this.discard && this.edited(left)) this.add(this.name, left);
    this.discard = false;
    this.state.placeId = this.heading?.id ?? '';
    if (this.headingStop !== null) this.stop = this.headingStop;
    this.heading = null;
    this.headingStop = null;
  }

  add(name: string, song: Song): Place {
    const place: Place = { id: `mine:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: this.unused(name), kind: 'mine', song };
    this.state.places = [place, ...this.state.places];
    return place;
  }

  keep(name: string, song: Song): void {
    const was = this.mine;
    if (was) was.song = structuredClone(song);
    this.state.placeId = this.add(name, song).id;
  }

  rename(name: string): void {
    const mine = this.mine;
    if (mine && name !== mine.name) mine.name = this.unused(name);
  }

  remove(id: string): boolean {
    const here = id === this.state.placeId;
    this.state.places = this.state.places.filter((p) => p.id !== id);
    this.state.trip = this.state.trip.filter((s) => s.id !== id);
    this.settleTrip();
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
    this.state.trip = this.state.trip.filter((_, k) => k !== i);
    if (i < this.stop) this.stop--;
    this.settleTrip();
  }

  longer(i: number): void {
    const stop = this.state.trip[i];
    if (stop) stop.bars = STOP_CHOICES.find((b) => b > stop.bars) ?? STOP_CHOICES[0];
  }

  setOut(from?: number): Song | null {
    if (!this.state.trip.length) return null;
    this.travelling = true;
    const here = this.state.trip.findIndex((s) => s.id === this.state.placeId);
    if (from === undefined && here >= 0) {
      this.stop = here;
      return null;
    }
    return this.toStop(from ?? 0);
  }

  onward(bars: number): Song | null {
    const { trip } = this.state;
    const here = trip[this.stop];
    if (!this.travelling || !here || trip.length < 2 || bars < here.bars) return null;
    return this.toStop((this.stop + 1) % trip.length);
  }

  private toStop(i: number): Song | null {
    const place = this.find(this.state.trip[i]?.id ?? '');
    if (!place) return null;
    const song = this.head(place);
    this.headingStop = i;
    return song;
  }

  private settleTrip(): void {
    if (this.stop >= this.state.trip.length) this.stop = 0;
    if (!this.state.trip.length) this.travelling = false;
  }

  private unused(name: string): string {
    const names = new Set(this.state.places.map((p) => p.name).concat(PLACES.map((p) => p.name)));
    if (name !== UNTITLED && !names.has(name)) return name;
    for (let n = name === UNTITLED ? 1 : 2; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`;
  }
}
