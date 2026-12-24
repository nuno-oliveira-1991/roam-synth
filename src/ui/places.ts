import type { Place } from '../places.ts';
import type { Country, LandId } from '../lands.ts';
import type { Stop } from '../store.ts';
import { button, clockOf, span, timeOf } from './dom.ts';

export interface PlaceEvents {
  go: (place: Place) => void;
  add: (place: Place) => void;
  remove: (place: Place) => void;
  bars: (stop: number, by: number) => void;
  move: (from: number, to: number) => void;
  drop: (stop: number) => void;
  visit: (stop: number) => void;
}

export interface PlaceView {
  places: readonly Place[];
  current: string;
  heading: string | null;
  trip: readonly Stop[];
  at: number | null;
  country: (id: LandId) => Country;
  world: Country;
}

export class PlaceList {
  private readonly list: HTMLElement;
  private readonly trip: HTMLElement;
  private readonly events: PlaceEvents;
  private shown = '';
  private readonly length: HTMLElement;

  constructor(list: HTMLElement, trip: HTMLElement, length: HTMLElement, events: PlaceEvents) {
    this.list = list;
    this.trip = trip;
    this.length = length;
    this.events = events;
  }

  update(view: PlaceView): void {
    const key = JSON.stringify([view.places.map((p) => [p.id, p.name, p.song.bpm]), view.current, view.heading, view.trip, view.at]);
    if (key === this.shown) return;
    this.shown = key;
    const top = this.list.scrollTop;
    this.list.replaceChildren(...view.places.map((p) => this.row(p, view)));
    this.list.scrollTop = top;
    this.list.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
    const down = this.trip.scrollTop;
    this.trip.replaceChildren(...view.trip.flatMap((s, i) => this.stop(s, i, view)));
    this.trip.scrollTop = down;
    const seconds = view.trip.reduce((sum, s) => sum + (s.bars * 240) / (view.places.find((p) => p.id === s.id)?.song.bpm ?? 120), 0);
    this.length.textContent = view.trip.length ? clockOf(seconds) : '';
  }

  private row(place: Place, view: PlaceView): HTMLElement {
    const li = document.createElement('li');
    li.className = 'preset place';
    li.dataset.id = place.id;
    li.classList.toggle('current', place.id === view.current);
    li.classList.toggle('heading', place.id === view.heading);
    const pick = button('', 'preset-pick', `travel to ${place.name}, at the next bar when playing · changes to the place you leave are kept`);
    pick.append(span(place.kind, 'preset-kind'), span(place.name, 'preset-name'));
    pick.addEventListener('click', () => this.events.go(place));
    const add = button('+', 'star', `add ${place.name} to the end of the trip`);
    add.addEventListener('click', () => this.events.add(place));
    li.append(pick, add);
    if (place.kind === 'mine') {
      const remove = button('×', 'remove', `delete the place ${place.name}`);
      remove.addEventListener('click', () => {
        if (confirm(`delete ${place.name}?`)) this.events.remove(place);
      });
      li.append(remove);
    }
    return li;
  }

  private stop(stop: Stop, i: number, view: PlaceView): HTMLElement[] {
    const place = view.places.find((p) => p.id === stop.id);
    if (!place) return [];
    const li = document.createElement('li');
    li.className = 'preset stop';
    li.classList.toggle('current', i === view.at);
    const pick = button('', 'preset-pick', `stop ${i + 1} of the trip · ${place.name} · click: travel on from here · drag up or down: change the order`);
    pick.append(span(String(i + 1), 'stop-n'), span(place.name, 'preset-name'));
    pick.addEventListener('click', () => this.events.visit(i));
    const bars = button(`${stop.bars}b`, 'stop-bars', `stay for ${stop.bars} bars, ${timeOf(stop.bars, place.song.bpm)} at ${place.song.bpm} bpm · click: longer · ⌥click: shorter`);
    bars.addEventListener('click', (e) => this.events.bars(i, e.altKey ? -1 : 1));
    const drop = button('×', 'remove', `take ${place.name} out of the trip`);
    drop.addEventListener('click', () => this.events.drop(i));
    li.append(pick, bars, drop);
    this.draggable(li, pick, i);
    return [li];
  }

  private draggable(li: HTMLElement, handle: HTMLElement, from: number): void {
    const rows = (): HTMLElement[] => [...this.trip.querySelectorAll<HTMLElement>('.stop')];
    let dragged = false;
    li.addEventListener(
      'click',
      (e) => {
        if (dragged) e.stopPropagation();
        dragged = false;
      },
      { capture: true },
    );
    handle.addEventListener('pointerdown', (down) => {
      if (down.button !== 0) return;
      dragged = false;
      let to: number | null = null;
      const listening = new AbortController();
      const mark = (): void => {
        for (const r of rows()) r.classList.remove('before', 'after');
        if (to === null) return;
        const others = rows().filter((r) => r !== li);
        if (to < others.length) others[to]?.classList.add('before');
        else others[others.length - 1]?.classList.add('after');
      };
      const end = (keep: boolean): void => {
        listening.abort();
        const target = to;
        to = null;
        li.classList.remove('dragged');
        mark();
        if (keep && target !== null && target !== from && li.isConnected) this.events.move(from, target);
      };
      const { signal } = listening;
      window.addEventListener(
        'pointermove',
        (e) => {
          if (e.pointerId !== down.pointerId || (to === null && Math.abs(e.clientY - down.clientY) < 4)) return;
          dragged = true;
          li.classList.add('dragged');
          const box = this.trip.getBoundingClientRect();
          if (e.clientY < box.top + 12) this.trip.scrollTop -= 8;
          if (e.clientY > box.bottom - 12) this.trip.scrollTop += 8;
          to = rows().filter((r) => {
            const { top, height } = r.getBoundingClientRect();
            return r !== li && top + height / 2 < e.clientY;
          }).length;
          mark();
        },
        { signal },
      );
      window.addEventListener('pointerup', () => end(true), { signal });
      window.addEventListener('pointercancel', () => end(false), { signal });
    });
  }
}
