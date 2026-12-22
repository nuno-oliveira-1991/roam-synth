export interface Scale {
  id: string;
  steps: readonly number[];
  help: string;
}

export const SCALES: readonly Scale[] = [
  { id: 'all notes', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], help: 'nothing is moved' },
  { id: 'major', steps: [0, 2, 4, 5, 7, 9, 11], help: 'bright and open' },
  { id: 'minor', steps: [0, 2, 3, 5, 7, 8, 10], help: 'dark and sad' },
  { id: 'dorian', steps: [0, 2, 3, 5, 7, 9, 10], help: 'old and hopeful' },
  { id: 'phrygian', steps: [0, 1, 3, 5, 7, 8, 10], help: 'dark and southern' },
  { id: 'lydian', steps: [0, 2, 4, 6, 7, 9, 11], help: 'floating, space' },
  { id: 'hijaz', steps: [0, 1, 4, 5, 7, 8, 10], help: 'desert' },
  { id: 'byzantine', steps: [0, 1, 4, 5, 7, 8, 11], help: 'ancient and ornate' },
  { id: 'minor five', steps: [0, 3, 5, 7, 10], help: 'five notes, earthy: jungle' },
  { id: 'major five', steps: [0, 2, 4, 7, 9], help: 'five notes, calm' },
  { id: 'hirajoshi', steps: [0, 2, 3, 7, 8], help: 'five notes, temple' },
  { id: 'insen', steps: [0, 1, 5, 7, 10], help: 'five notes, still water' },
  { id: 'whole tone', steps: [0, 2, 4, 6, 8, 10], help: 'dream, under water' },
];

const FREE = 'all notes';

export function scaleSteps(id: string): readonly number[] {
  return SCALES.find((s) => s.id === id)?.steps ?? SCALES[0]?.steps ?? [];
}

const mod = (v: number, n: number): number => ((v % n) + n) % n;

export function inScale(note: number, root: number, id: string): boolean {
  return scaleSteps(id).includes(mod(note - root, 12));
}

export function snap(note: number, root: number, id: string): number {
  for (let d = 0; d < 12; d++) {
    if (inScale(note - d, root, id)) return note - d;
    if (inScale(note + d, root, id)) return note + d;
  }
  return note;
}

export function stray(note: number, root: number, id: string, random: () => number): number {
  const octave = random() < 0.5 ? -12 : 12;
  if (id === FREE || random() < 0.3) return note + (note + octave > 108 ? -12 : note + octave < 28 ? 12 : octave);
  const by = (random() < 0.5 ? -1 : 1) * (random() < 0.7 ? 1 : 2);
  let at = snap(note, root, id);
  for (let left = Math.abs(by); left > 0; left--) {
    do at += Math.sign(by);
    while (!inScale(at, root, id));
  }
  return at;
}
