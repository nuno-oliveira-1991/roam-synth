import type { Macros } from './audio/patch.ts';

export const CC_MACROS: Record<number, keyof Macros> = { 74: 'tone', 91: 'space', 1: 'motion', 71: 'color' };

export interface MidiEvents {
  noteOn: (note: number, velocity: number) => void;
  noteOff: (note: number) => void;
  sustain: (on: boolean) => void;
  bend: (semitones: number) => void;
  macro: (name: keyof Macros, value: number) => void;
  inputs: (names: string[]) => void;
}

export async function startMidi(events: MidiEvents): Promise<boolean> {
  if (!('requestMIDIAccess' in navigator)) return false;
  let access: MIDIAccess;
  try {
    access = await navigator.requestMIDIAccess();
  } catch {
    return false;
  }
  const onMessage = (e: MIDIMessageEvent) => {
    const d = e.data;
    if (!d || d.length < 2) return;
    const status = (d[0] ?? 0) & 0xf0;
    const a = d[1] ?? 0;
    const b = d[2] ?? 0;
    if (status === 0x90 && b > 0) events.noteOn(a, b / 127);
    else if (status === 0x80 || (status === 0x90 && b === 0)) events.noteOff(a);
    else if (status === 0xe0) events.bend((((b << 7) | a) - 8192) / 8192 * 2);
    else if (status === 0xb0 && a === 64) events.sustain(b >= 64);
    else if (status === 0xb0) {
      const name = CC_MACROS[a];
      if (name) events.macro(name, b / 127);
    }
  };
  const bind = () => {
    const names: string[] = [];
    access.inputs.forEach((input) => {
      input.onmidimessage = onMessage;
      names.push(input.name ?? 'midi in');
    });
    events.inputs(names);
  };
  access.onstatechange = bind;
  bind();
  return true;
}
