import type { Country, LandId } from './lands.ts';
import type { Place } from './places.ts';
import { away, type Spot } from './walk.ts';

export interface Site extends Spot {
  place: Place;
  land: Country;
}

const HOMES: Record<string, [number, number]> = {
  'desert:first light': [0.07, 0.2],
  'desert:salt road': [0.2, 0.46],
  'desert:mirage': [0.07, 0.76],
  'jungle:canopy': [0.34, 0.18],
  'jungle:night rain': [0.43, 0.45],
  'ancient:stone temple': [0.29, 0.8],
  'ancient:burial mound': [0.47, 0.87],
  'ancient:last ember': [0.57, 0.64],
  'space:low orbit': [0.6, 0.15],
  'space:far station': [0.8, 0.24],
  'water:tide cave': [0.73, 0.5],
  'water:ice shelf': [0.86, 0.77],
};

const FREE: Spot[] = Array.from({ length: 13 * 9 }, (_, i) => ({ x: 0.05 + (i % 13) * 0.068, y: 0.1 + Math.floor(i / 13) * 0.1 }));

export function sitesOf(places: readonly Place[], country: (id: LandId) => Country): Site[] {
  const sites: Site[] = [];
  const settle = (place: Place, { x, y }: Spot): number => sites.push({ x, y, place, land: country(place.song.land) });
  for (const place of places) {
    const home = HOMES[place.id];
    if (home) settle(place, { x: home[0], y: home[1] });
  }
  const room = (spot: Spot): number => Math.min(...sites.map((s) => away(s, spot)));
  for (const place of places.filter((p) => !HOMES[p.id]).reverse()) settle(place, FREE.reduce((best, spot) => (room(spot) > room(best) + 1e-6 ? spot : best)));
  return sites;
}
