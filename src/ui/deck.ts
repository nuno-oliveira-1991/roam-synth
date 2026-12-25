import { clamp, FILTERS, PARAMS, WAVES, type FilterType, type ParamSpec, type Patch, type Wave } from '../audio/patch.ts';
import { button } from './dom.ts';
import { Knob } from './knob.ts';

const WAVE_NAMES: Record<Wave, string> = { sine: 'sine', triangle: 'tri', sawtooth: 'saw', square: 'sqr', reed: 'reed', string: 'string', choir: 'choir', glass: 'glass', organ: 'organ', pulse: 'pulse' };
const FILTER_NAMES: Record<FilterType, string> = { lowpass: 'low', bandpass: 'band', highpass: 'high' };
const GROUPS = ['osc', 'amp', 'filter', 'mod', 'fx'];

const GROUP_HELP: Record<string, string> = {
  osc: 'the oscillators: the raw tone of each note',
  amp: 'the level of each note over time',
  filter: 'the filter: how bright each note is over time',
  mod: 'movement of the pitch',
  fx: 'the room and the echo the notes play into',
};

function toPos(spec: ParamSpec, v: number): number {
  if (spec.log) return Math.log(v / spec.min) / Math.log(spec.max / spec.min);
  return (v - spec.min) / (spec.max - spec.min);
}

function fromPos(spec: ParamSpec, pos: number): number {
  const raw = spec.log ? spec.min * (spec.max / spec.min) ** pos : spec.min + pos * (spec.max - spec.min);
  const stepped = Math.round(raw / spec.step) * spec.step;
  return clamp(Number(stepped.toFixed(4)), spec.min, spec.max);
}

function show(spec: ParamSpec, v: number): string {
  if (spec.unit === 's') return v < 1 ? `${Math.round(v * 1000)}ms` : `${v.toFixed(2)}s`;
  if (spec.unit === 'hz') return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v < 20 ? `${v.toFixed(1)}hz` : `${Math.round(v)}hz`;
  if (spec.key === 'octaveB') return v > 0 ? `+${v}` : String(v);
  if (spec.unit) return `${v.toFixed(spec.step < 1 ? 1 : 0)}${spec.unit}`;
  return String(Math.round(v * 100));
}

interface Choice<K extends 'oscA' | 'oscB' | 'filterType'> {
  key: K;
  label: string;
  help: string;
  group: string;
  options: readonly Patch[K][];
  names: Record<Patch[K], string>;
}

const CHOICES: Choice<'oscA' | 'oscB' | 'filterType'>[] = [
  { key: 'oscA', label: 'a wave', help: 'wave of oscillator a: sine, triangle, saw, square, reed, string, choir, glass, organ or pulse', group: 'osc', options: WAVES, names: WAVE_NAMES },
  { key: 'oscB', label: 'b wave', help: 'wave of oscillator b: sine, triangle, saw, square, reed, string, choir, glass, organ or pulse', group: 'osc', options: WAVES, names: WAVE_NAMES },
  { key: 'filterType', label: 'type', help: 'filter shape: low pass keeps the lows, band pass the middle, high pass the highs', group: 'filter', options: FILTERS, names: FILTER_NAMES },
] as Choice<'oscA' | 'oscB' | 'filterType'>[];

export class Deck {
  private readonly onChange: (patch: Patch) => void;
  private patch: Patch;
  private home: Patch;
  private readonly knobs: { knob: Knob; pos: (p: Patch) => number }[] = [];

  constructor(root: HTMLElement, tabs: HTMLElement, patch: Patch, onChange: (patch: Patch) => void) {
    this.patch = { ...patch };
    this.home = { ...patch };
    this.onChange = onChange;
    const groups = new Map<string, HTMLElement>();
    const open = (name: string): void => {
      for (const el of [...root.children, ...tabs.children]) if (el instanceof HTMLElement) el.classList.toggle('active', el.dataset.group === name);
    };
    for (const name of GROUPS) {
      const tab = button(name, 'btn', GROUP_HELP[name] ?? name);
      tab.dataset.group = name;
      tab.addEventListener('click', () => open(name));
      tabs.append(tab);
      const g = document.createElement('section');
      g.className = 'group';
      g.dataset.group = name;
      const h = document.createElement('h3');
      h.textContent = name;
      h.title = GROUP_HELP[name] ?? name;
      const row = document.createElement('div');
      row.className = 'group-knobs';
      g.append(h, row);
      root.append(g);
      groups.set(name, row);
    }
    open(GROUPS[0] ?? '');
    for (const group of GROUPS) {
      for (const c of CHOICES.filter((x) => x.group === group)) this.addChoice(c, groups.get(group));
      for (const spec of PARAMS.filter((x) => x.group === group)) this.addParam(spec, groups.get(group));
    }
    this.set(patch, patch);
  }

  private addChoice(c: Choice<'oscA' | 'oscB' | 'filterType'>, row: HTMLElement | undefined): void {
    const n = c.options.length;
    const at = (pos: number) => c.options[Math.round(pos * (n - 1))] ?? c.options[0];
    const knob = new Knob(
      c.label,
      (pos) => {
        const v = at(pos);
        if (v === undefined) return;
        Object.assign(this.patch, { [c.key]: v });
        this.onChange({ ...this.patch });
      },
      { choices: n, tip: c.help, format: (pos) => {
        const v = at(pos);
        return v === undefined ? '' : c.names[v];
      } },
    );
    knob.el.dataset.key = c.key;
    this.knobs.push({ knob, pos: (p) => Math.max(0, (c.options as readonly string[]).indexOf(p[c.key])) / (n - 1) });
    row?.append(knob.el);
  }

  private addParam(spec: ParamSpec, row: HTMLElement | undefined): void {
    const knob = new Knob(
      spec.label,
      (pos) => {
        this.patch[spec.key] = fromPos(spec, pos);
        this.onChange({ ...this.patch });
      },
      { tip: spec.help, format: (pos) => show(spec, fromPos(spec, pos)) },
    );
    knob.el.dataset.key = spec.key;
    this.knobs.push({ knob, pos: (p) => toPos(spec, p[spec.key]) });
    row?.append(knob.el);
  }

  set(patch: Patch, home: Patch = this.home): void {
    this.patch = { ...patch };
    this.home = { ...home };
    for (const { knob, pos } of this.knobs) {
      knob.setHome(pos(this.home));
      knob.set(pos(this.patch));
    }
  }
}
