import type { Place } from '../places.ts';
import type { Stop } from '../store.ts';
import { button, span } from './dom.ts';

export interface PlaceEvents {
  go: (place: Place) => void;
  add: (place: Place) => void;
  remove: (place: Place) => void;
  bars: (stop: number) => void;
  drop: (stop: number) => void;
  visit: (stop: number) => void;
}

export interface PlaceView {
  places: readonly Place[];
  current: string;
  heading: string | null;
  trip: readonly Stop[];
  at: number | null;
}

export class PlaceList {
  private readonly list: HTMLElement;
  private readonly trip: HTMLElement;
  private readonly events: PlaceEvents;
  private shown = '';

  constructor(list: HTMLElement, trip: HTMLElement, events: PlaceEvents) {
    this.list = list;
    this.trip = trip;
    this.events = events;
  }

  update(view: PlaceView): void {
    const key = JSON.stringify([view.places.map((p) => [p.id, p.name]), view.current, view.heading, view.trip, view.at]);
    if (key === this.shown) return;
    this.shown = key;
    const top = this.list.scrollTop;
    this.list.replaceChildren(...view.places.map((p) => this.row(p, view)));
    this.list.scrollTop = top;
    this.list.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
    this.trip.replaceChildren(...view.trip.flatMap((s, i) => this.stop(s, i, view)));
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
    const pick = button('', 'preset-pick', `stop ${i + 1} of the trip · ${place.name} · click: travel on from here`);
    pick.append(span(String(i + 1), 'stop-n'), span(place.name, 'preset-name'));
    pick.addEventListener('click', () => this.events.visit(i));
    const bars = button(`${stop.bars}b`, 'stop-bars', `stay for ${stop.bars} bars · click: longer, then round to 4 again`);
    bars.addEventListener('click', () => this.events.bars(i));
    const drop = button('×', 'remove', `take ${place.name} out of the trip`);
    drop.addEventListener('click', () => this.events.drop(i));
    li.append(pick, bars, drop);
    return [li];
  }
}
