import type { Category, Preset } from '../audio/patch.ts';

type Filter = 'all' | 'starred' | Category;

const FILTERS: { id: Filter; label: string; help: string }[] = [
  { id: 'all', label: 'all', help: 'every preset' },
  { id: 'starred', label: '★', help: 'your starred presets' },
  { id: 'keys', label: 'keys', help: 'played sounds that fall away' },
  { id: 'pad', label: 'pads', help: 'long held sounds' },
  { id: 'texture', label: 'textures', help: 'noisy, echoing, odd' },
  { id: 'hit', label: 'hits', help: 'drums, bells and shakers' },
  { id: 'nature', label: 'nature', help: 'wind, water, birds and insects' },
  { id: 'user', label: 'mine', help: 'presets you saved' },
];

const KIND: Record<Category, string> = { keys: 'keys', pad: 'pad', texture: 'tex', hit: 'hit', nature: 'nat', user: 'mine' };

export interface BrowserEvents {
  pick: (preset: Preset) => void;
  star: (id: string) => void;
  saving: () => (name: string) => void;
  remove: (id: string) => void;
}

export class Browser {
  private readonly list: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly chips: HTMLElement;
  private readonly events: BrowserEvents;
  private presets: Preset[] = [];
  private starred = new Set<string>();
  private current = '';
  private filter: Filter = 'all';

  constructor(root: HTMLElement, events: BrowserEvents) {
    this.events = events;
    const q = <T extends HTMLElement>(sel: string): T => {
      const el = root.querySelector<T>(sel);
      if (!el) throw new Error(`missing ${sel}`);
      return el;
    };
    this.list = q('#presets');
    this.search = q<HTMLInputElement>('#search');
    this.chips = q('#chips');
    const form = q<HTMLFormElement>('#save-form');
    const name = q<HTMLInputElement>('#save-name');
    const open = q<HTMLButtonElement>('#save');
    let keep: (name: string) => void = () => {};

    for (const f of FILTERS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.dataset.filter = f.id;
      b.textContent = f.label;
      b.title = `show ${f.help}`;
      b.addEventListener('click', () => {
        this.filter = f.id;
        this.render();
      });
      this.chips.append(b);
    }
    this.search.addEventListener('input', () => this.render());
    open.addEventListener('click', () => {
      keep = events.saving();
      form.hidden = false;
      open.hidden = true;
      name.value = '';
      name.focus();
    });
    const close = () => {
      form.hidden = true;
      open.hidden = false;
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const n = name.value.trim().toLowerCase();
      if (n) keep(n);
      close();
    });
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
    });
    name.addEventListener('blur', () => setTimeout(close, 150));
  }

  update(presets: Preset[], starred: Set<string>, current: string): void {
    this.presets = presets;
    this.starred = starred;
    this.current = current;
    this.render();
  }

  visible(): Preset[] {
    const words = this.search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return this.presets.filter((p) => {
      if (this.filter === 'starred' && !this.starred.has(p.id)) return false;
      if (this.filter !== 'all' && this.filter !== 'starred' && p.category !== this.filter) return false;
      const text = `${p.name} ${p.category} ${p.land ?? ''}`;
      return words.every((w) => text.includes(w));
    });
  }

  private render(): void {
    for (const b of this.chips.querySelectorAll<HTMLElement>('.chip')) b.classList.toggle('on', b.dataset.filter === this.filter);
    this.list.replaceChildren();
    const shown = this.visible();
    if (!shown.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = '—';
      this.list.append(li);
      return;
    }
    for (const p of shown) {
      const li = document.createElement('li');
      li.className = 'preset';
      li.classList.toggle('current', p.id === this.current);
      li.dataset.id = p.id;
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'preset-pick';
      pick.innerHTML = `<span class="preset-kind"></span><span class="preset-name"></span>`;
      const kind = pick.querySelector('.preset-kind');
      const name = pick.querySelector('.preset-name');
      if (kind) kind.textContent = KIND[p.category];
      if (name) name.textContent = p.name;
      pick.title = `play ${p.name} on the current loop${p.land ? ` · ${p.land}` : ''}`;
      pick.addEventListener('click', () => this.events.pick(p));
      const star = document.createElement('button');
      star.type = 'button';
      star.className = 'star';
      const on = this.starred.has(p.id);
      star.classList.toggle('on', on);
      star.textContent = on ? '★' : '☆';
      star.title = on ? 'unstar' : 'star, to find it under ★';
      star.addEventListener('click', () => this.events.star(p.id));
      li.append(pick, star);
      if (p.category === 'user') {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'remove';
        del.textContent = '×';
        del.title = `delete the preset ${p.name} · loops playing it keep their sound`;
        del.addEventListener('click', () => {
          if (confirm(`delete ${p.name}?`)) this.events.remove(p.id);
        });
        li.append(del);
      }
      this.list.append(li);
    }
    this.list.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
  }
}
