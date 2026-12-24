import { baseOf, COLOURS, helpOf, idOf, LAND_HELP, landOf, LANDS, nameOf, type Colours, type Country, type LandId, type Own } from '../lands.ts';
import { blank, flip, GROUNDS, inkAt, INKS, MAX_ITEMS, paint, SIDE, SIZES, type Height, type InkKey, type Item } from '../pixels.ts';
import { $, button, span } from './dom.ts';
import { inkOf } from './ink.ts';
import { drawPixels } from './terrain.ts';

export interface ThemeEvents {
  pick: (id: LandId) => void;
  make: () => void;
  remove: (own: Own) => void;
  before: () => void;
  edit: (change: Partial<Own>) => void;
}

export interface ThemeView {
  of: string;
  country: Country;
  owns: readonly Own[];
}

const COLOUR_HELP: Record<keyof Colours, [string, string]> = {
  bg: ['ground', 'the ground of the whole screen'],
  fg: ['ink', 'text, buttons and notes · moved lighter or darker when it would be hard to read on the ground'],
  low: ['low', 'the lines of the low land, and the first colour for items'],
  high: ['high', 'the lines of the high land, and the second colour for items'],
};

const INK_HELP: Record<InkKey, string> = { l: 'low', h: 'high', t: 'ink' };

const GROUND_HELP: Record<Height, string> = {
  anywhere: 'anywhere on the map',
  low: 'on the low ground, far from the loops',
  middle: 'on the slopes',
  high: 'on the hills, close to the loops',
};

const SIZE_HELP = ['small', 'medium', 'big'];

export class ThemePanel {
  private readonly events: ThemeEvents;
  private view: ThemeView | null = null;
  private shown = '';
  private at = 0;
  private ink: InkKey | null = 'h';
  private painting: { ink: InkKey | null; last: number } | null = null;
  private held = false;
  private readonly grid = $<HTMLCanvasElement>('#pixels');
  private readonly shape = $<HTMLSelectElement>('#theme-shape');
  private readonly ground = $<HTMLSelectElement>('#item-ground');
  private readonly often = $<HTMLInputElement>('#item-often');
  private readonly inkButtons: { ink: InkKey | null; el: HTMLButtonElement }[] = [];
  private readonly sizeButtons: HTMLButtonElement[] = [];
  private readonly colourInputs = new Map<keyof Colours, HTMLInputElement>();

  constructor(events: ThemeEvents) {
    this.events = events;
    for (const key of COLOURS) this.colourInput(key);
    this.shape.append(...LANDS.map((l) => new Option(l, l)));
    this.ground.append(...GROUNDS.map((g) => new Option(g, g)));
    for (const ink of [...INKS, null]) {
      const el = button(ink ? '' : '×', `btn ink ink-${ink ?? 'none'}`, ink ? `draw with the ${INK_HELP[ink]} colour` : 'rub out · a right-drag rubs out with any colour');
      el.dataset.ink = ink ?? 'none';
      el.addEventListener('click', () => {
        this.ink = ink;
        this.showInks();
      });
      $('#inks').append(el);
      this.inkButtons.push({ ink, el });
    }
    SIZES.forEach((size, i) => {
      const el = button(String(size), 'btn', `${SIZE_HELP[i] ?? ''} · each square is ${size} point${size > 1 ? 's' : ''} wide on the map`);
      el.addEventListener('click', () => this.change({ size }));
      $('#item-size').append(el);
      this.sizeButtons.push(el);
    });
    this.shape.addEventListener('change', () => {
      const base = landOf(this.shape.value);
      this.edit({ base: LANDS.find((l) => l === base) ?? 'plain' });
      this.shape.blur();
    });
    this.ground.addEventListener('change', () => {
      this.change({ ground: GROUNDS.find((g) => g === this.ground.value) ?? 'anywhere' });
      this.ground.blur();
    });
    this.gesture(this.often, () => this.change({ often: Number(this.often.value) / 100 }, false));
    $('#theme-new').addEventListener('click', () => this.events.make());
    $('#item-flip').addEventListener('click', () => {
      const { item } = this;
      if (item) this.change({ pixels: flip(item.pixels) });
    });
    $('#item-clear').addEventListener('click', () => this.change({ pixels: blank().pixels }));
    $('#item-remove').addEventListener('click', () => {
      const own = this.own;
      if (!own) return;
      const at = this.at;
      this.at = Math.max(0, at - 1);
      this.edit({ items: own.items.filter((_, i) => i !== at) });
    });
    this.wire();
  }

  update(view: ThemeView, ink: string): void {
    const id = idOf(view.country);
    if (!this.view || idOf(this.view.country) !== id) this.at = 0;
    this.view = view;
    const key = JSON.stringify([view, ink]);
    if (key === this.shown) return;
    this.shown = key;
    $('#theme-of').textContent = view.of;
    $('#theme-list').replaceChildren(...[...view.owns, ...LANDS].map((c) => this.row(c, id)));
    const { own } = this;
    $('#theme-editor').hidden = !own;
    if (own) this.show(own);
  }

  private get own(): Own | null {
    const country = this.view?.country;
    return country && typeof country !== 'string' ? country : null;
  }

  private get item(): Item | null {
    return this.own?.items[this.at] ?? null;
  }

  private row(country: Country, current: LandId): HTMLElement {
    const li = document.createElement('li');
    const id = idOf(country);
    li.className = 'preset theme';
    li.dataset.id = id;
    li.classList.toggle('current', id === current);
    const pick = button('', 'preset-pick', `give the theme ${nameOf(country)} to ${this.view?.of ?? 'this place'} · ${helpOf(country)}`);
    pick.append(span(typeof country === 'string' ? 'theme' : 'mine', 'preset-kind'), span(nameOf(country), 'preset-name'));
    pick.addEventListener('click', () => this.events.pick(id));
    li.append(pick);
    if (typeof country !== 'string') {
      const remove = button('×', 'remove', `delete the theme ${country.name} · places that have it become plain · undo brings it back`);
      remove.addEventListener('click', () => this.events.remove(country));
      li.append(remove);
    }
    return li;
  }

  private show(own: Own): void {
    for (const [key, input] of this.colourInputs) input.value = own.colours[key];
    this.shape.value = baseOf(own);
    this.shape.title = `the shape of the land under this theme · ${own.base}: ${LAND_HELP[own.base]}`;
    this.at = Math.min(this.at, Math.max(0, own.items.length - 1));
    const ink = inkOf(this.grid);
    const items = own.items.map((item, i) => {
      const b = button('', 'btn item', `item ${i + 1} · click to draw it below`);
      b.classList.toggle('active', i === this.at);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIDE * 2;
      const g = canvas.getContext('2d');
      if (g) drawPixels(g, item.pixels, ink, 2);
      b.append(canvas);
      b.addEventListener('click', () => {
        this.at = i;
        this.show(own);
      });
      return b;
    });
    const add = button('+', 'btn', `a new item, to draw · ${MAX_ITEMS} at most`);
    add.id = 'item-add';
    add.disabled = own.items.length >= MAX_ITEMS;
    add.addEventListener('click', () => {
      this.at = own.items.length;
      this.edit({ items: [...own.items, blank()] });
    });
    $('#items').replaceChildren(...items, add);
    const { item } = this;
    $('#item-editor').hidden = !item;
    if (!item) return;
    this.ground.value = item.ground;
    this.ground.title = `where the item stands · ${item.ground}: ${GROUND_HELP[item.ground]}`;
    this.often.value = String(Math.round(item.often * 100));
    this.sizeButtons.forEach((b, i) => b.classList.toggle('active', SIZES[i] === item.size));
    this.showInks();
    this.draw(item);
  }

  private showInks(): void {
    for (const { ink, el } of this.inkButtons) el.classList.toggle('active', ink === this.ink);
  }

  private draw(item: Item): void {
    const g = this.grid.getContext('2d');
    if (!g) return;
    const cell = this.grid.width / SIDE;
    g.clearRect(0, 0, this.grid.width, this.grid.height);
    drawPixels(g, item.pixels, inkOf(this.grid), cell);
    g.fillStyle = getComputedStyle(this.grid).getPropertyValue('--line2');
    for (let i = 0; i <= SIDE; i++) {
      const at = Math.min(this.grid.width - 1, Math.round(i * cell));
      g.fillRect(at, 0, 1, this.grid.height);
      g.fillRect(0, at, this.grid.width, 1);
    }
  }

  private edit(change: Partial<Own>, keep = true): void {
    if (keep) this.events.before();
    this.events.edit(change);
  }

  private change(change: Partial<Item>, keep = true): void {
    const { own, at } = this;
    if (own) this.edit({ items: own.items.map((item, i) => (i === at ? { ...item, ...change } : item)) }, keep);
  }

  private gesture(input: HTMLInputElement, then: () => void): void {
    input.addEventListener('input', () => {
      if (!this.held) this.events.before();
      this.held = true;
      then();
    });
    input.addEventListener('change', () => {
      this.held = false;
      input.blur();
    });
  }

  private colourInput(key: keyof Colours): void {
    const [name, help] = COLOUR_HELP[key];
    const label = document.createElement('label');
    label.className = 'field';
    label.title = `${name} · ${help}`;
    const input = document.createElement('input');
    input.type = 'color';
    input.title = label.title;
    input.dataset.colour = key;
    label.append(input, name);
    this.gesture(input, () => {
      const { own } = this;
      if (own) this.edit({ colours: { ...own.colours, [key]: input.value } }, false);
    });
    this.colourInputs.set(key, input);
    $('#theme-colours').append(label);
  }

  private wire(): void {
    const cellAt = (e: PointerEvent): number => {
      const r = this.grid.getBoundingClientRect();
      const [x, y] = [Math.floor(((e.clientX - r.left) / r.width) * SIDE), Math.floor(((e.clientY - r.top) / r.height) * SIDE)];
      return x < 0 || y < 0 || x >= SIDE || y >= SIDE ? -1 : y * SIDE + x;
    };
    const dab = (cell: number): void => {
      const { item, painting } = this;
      if (!item || !painting || cell < 0) return;
      const from = painting.last < 0 ? cell : painting.last;
      painting.last = cell;
      const [x, y, dx, dy] = [from % SIDE, Math.floor(from / SIDE), (cell % SIDE) - (from % SIDE), Math.floor(cell / SIDE) - Math.floor(from / SIDE)];
      const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
      let { pixels } = item;
      for (let i = 0; i <= steps; i++) pixels = paint(pixels, Math.round(y + (dy * i) / steps) * SIDE + Math.round(x + (dx * i) / steps), painting.ink);
      if (pixels !== item.pixels) this.change({ pixels }, false);
    };
    this.grid.addEventListener('contextmenu', (e) => e.preventDefault());
    this.grid.addEventListener('pointerdown', (e) => {
      const { item } = this;
      if (!item || (e.button !== 0 && e.button !== 2)) return;
      e.preventDefault();
      this.grid.setPointerCapture(e.pointerId);
      const cell = cellAt(e);
      this.events.before();
      this.painting = { ink: e.button === 2 || inkAt(item.pixels, cell) === this.ink ? null : this.ink, last: -1 };
      dab(cell);
    });
    this.grid.addEventListener('pointermove', (e) => dab(cellAt(e)));
    const end = (): void => {
      this.painting = null;
    };
    this.grid.addEventListener('pointerup', end);
    this.grid.addEventListener('pointercancel', end);
  }
}
