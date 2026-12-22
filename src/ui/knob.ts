import { clamp } from '../audio/patch.ts';

const SWEEP = (135 * Math.PI) / 180;

function point(angle: number, r: number): string {
  return `${(50 + r * Math.sin(angle)).toFixed(2)} ${(50 - r * Math.cos(angle)).toFixed(2)}`;
}

function arc(from: number, to: number, r: number): string {
  if (to - from < 0.001) return '';
  return `M ${point(from, r)} A ${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${point(to, r)}`;
}

export interface KnobOptions {
  format?: (pos: number) => string;
  choices?: number;
  big?: boolean;
  tip?: string;
  back?: string;
}

export class Knob {
  readonly el: HTMLElement;
  private value = 0.5;
  private home = 0.5;
  private readonly fill: SVGPathElement;
  private readonly pointer: SVGLineElement;
  private readonly readout: HTMLElement;
  private readonly name: string;
  private readonly onChange: (v: number) => void;
  private readonly format: (pos: number) => string;
  private readonly choices: number;

  constructor(name: string, onChange: (v: number) => void, options: KnobOptions = {}) {
    this.name = name;
    this.onChange = onChange;
    this.format = options.format ?? ((v) => String(Math.round(v * 100)));
    this.choices = options.choices ?? 0;
    this.el = document.createElement('div');
    this.el.className = options.big ? 'knob big' : 'knob';
    this.el.tabIndex = 0;
    this.el.setAttribute('role', 'slider');
    this.el.setAttribute('aria-label', name);
    this.el.setAttribute('aria-valuemin', '0');
    this.el.setAttribute('aria-valuemax', '100');
    this.el.dataset.knob = name;
    this.el.title = `${options.tip ?? name} · drag, scroll or arrows${this.choices > 1 ? '' : ' · shift for fine'} · double-click: ${options.back ?? 'back to the preset'}`;
    this.el.innerHTML = `
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path class="track" d="${arc(-SWEEP, SWEEP, 42)}"/>
        <path class="fill"/>
        <line class="pointer" x1="50" y1="50" x2="50" y2="14"/>
      </svg>
      <span class="knob-name"></span>`;
    const fill = this.el.querySelector<SVGPathElement>('.fill');
    const pointer = this.el.querySelector<SVGLineElement>('.pointer');
    const readout = this.el.querySelector<HTMLElement>('.knob-name');
    if (!fill || !pointer || !readout) throw new Error('knob markup');
    this.fill = fill;
    this.pointer = pointer;
    this.readout = readout;
    this.readout.textContent = name;
    this.wire();
    this.draw();
  }

  set(v: number): void {
    this.value = this.snap(v);
    this.draw();
  }

  setHome(v: number): void {
    this.home = this.snap(v);
  }

  private snap(v: number): number {
    const c = clamp(v, 0, 1);
    return this.choices > 1 ? Math.round(c * (this.choices - 1)) / (this.choices - 1) : c;
  }

  private change(v: number): void {
    const next = this.snap(v);
    if (next === this.value) return;
    this.set(next);
    this.onChange(next);
  }

  private draw(): void {
    const angle = -SWEEP + this.value * SWEEP * 2;
    this.fill.setAttribute('d', arc(-SWEEP, angle, 42));
    this.pointer.setAttribute('transform', `rotate(${((angle * 180) / Math.PI).toFixed(2)} 50 50)`);
    this.el.setAttribute('aria-valuenow', String(Math.round(this.value * 100)));
    this.el.setAttribute('aria-valuetext', this.format(this.value));
    if (this.el.classList.contains('show')) this.readout.textContent = this.format(this.value);
  }

  private reveal(on: boolean): void {
    this.el.classList.toggle('show', on);
    this.readout.textContent = on ? this.format(this.value) : this.name;
  }

  private wire(): void {
    let startY = 0;
    let startV = 0;
    let hover = false;
    const settle = () => this.reveal(hover || this.el.classList.contains('grab') || document.activeElement === this.el);
    this.el.addEventListener('pointerenter', () => {
      hover = true;
      settle();
    });
    this.el.addEventListener('pointerleave', () => {
      hover = false;
      settle();
    });
    this.el.addEventListener('focus', settle);
    this.el.addEventListener('blur', settle);
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.el.focus();
      this.el.setPointerCapture(e.pointerId);
      this.el.classList.add('grab');
      startY = e.clientY;
      startV = this.value;
      settle();
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!this.el.hasPointerCapture(e.pointerId)) return;
      const k = (e.shiftKey ? 0.001 : 0.005) * (this.choices > 1 ? 1.5 : 1);
      this.change(startV + (startY - e.clientY) * k);
    });
    const end = (e: PointerEvent) => {
      if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
      this.el.classList.remove('grab');
      settle();
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    let wheel = 0;
    this.el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (this.choices > 1) {
          wheel += e.deltaY;
          if (Math.abs(wheel) < 40) return;
          this.change(this.value - Math.sign(wheel) / (this.choices - 1));
          wheel = 0;
        } else this.change(this.value - e.deltaY * (e.shiftKey ? 0.0002 : 0.001));
      },
      { passive: false },
    );
    this.el.addEventListener('dblclick', () => this.change(this.home));
    this.el.addEventListener('keydown', (e) => {
      const step = this.choices > 1 ? 1 / (this.choices - 1) : e.shiftKey ? 0.1 : 0.01;
      const moves: Record<string, number> = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step };
      const move = moves[e.key];
      if (move !== undefined) this.change(this.value + move);
      else if (e.key === 'Home') this.change(0);
      else if (e.key === 'End') this.change(1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
  }
}
