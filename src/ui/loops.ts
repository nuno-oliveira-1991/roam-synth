import { has, LOOP_COUNT, stepsOf, type Sequencer } from '../sequencer.ts';
import { button, span } from './dom.ts';

export interface LoopEvents {
  pick: (i: number) => void;
  turn: (i: number) => void;
  only: (i: number) => void;
  remove: (i: number) => void;
  level: (i: number, level: number) => void;
}

interface Row {
  li: HTMLLIElement;
  on: HTMLButtonElement;
  pick: HTMLButtonElement;
  sound: HTMLSpanElement;
  info: HTMLSpanElement;
  level: HTMLInputElement;
  remove: HTMLButtonElement;
  progress: HTMLElement;
}

export class LoopList {
  private readonly rows: Row[];

  constructor(root: HTMLElement, events: LoopEvents) {
    this.rows = Array.from({ length: LOOP_COUNT }, (_, i) => {
      const li = document.createElement('li');
      li.className = 'loop';
      li.dataset.loop = String(i);
      const on = button(String(i + 1), 'loop-on', '');
      on.addEventListener('click', (e) => (e.altKey ? events.only(i) : events.turn(i)));
      const pick = button('', 'loop-pick', '');
      const sound = span('', 'loop-sound');
      const info = span('', 'loop-info');
      pick.append(sound, info);
      pick.addEventListener('click', () => events.pick(i));
      const level = document.createElement('input');
      level.type = 'range';
      level.className = 'loop-level';
      level.min = '0';
      level.max = '100';
      level.title = `loudness of loop ${i + 1}`;
      level.addEventListener('input', () => events.level(i, Number(level.value) / 100));
      level.addEventListener('change', () => level.blur());
      const remove = button('×', 'loop-remove', `remove loop ${i + 1}: its notes go and it is one bar again; its sound stays · undo brings it back`);
      remove.addEventListener('click', () => events.remove(i));
      const progress = document.createElement('i');
      progress.className = 'progress';
      li.append(on, pick, level, remove, progress);
      root.append(li);
      return { li, on, pick, sound, info, level, remove, progress };
    });
  }

  show(seq: Sequencer): void {
    this.rows.forEach((row, i) => {
      const loop = seq.song.loops[i];
      if (!loop) return;
      const count = loop.notes.length;
      row.li.classList.toggle('current', i === seq.song.current);
      row.li.classList.toggle('has', count > 0);
      row.li.classList.toggle('on', count > 0 && loop.on);
      row.sound.textContent = `${loop.sound.name}${loop.sound.edited ? '*' : ''}`;
      row.info.textContent = count ? `${loop.bars}b` : '';
      const what = count ? `${count} note${count > 1 ? 's' : ''} over ${loop.bars} bar${loop.bars > 1 ? 's' : ''}` : 'empty';
      row.pick.title = `loop ${i + 1} · ${loop.sound.name} · ${what} · click: ${seq.song.chain && seq.playing ? 'play and edit it when the playing loop comes round' : 'edit it'} · ${i + 1}`;
      row.on.title = count
        ? `loop ${i + 1} is ${loop.on ? 'on' : 'off'} · click: turn it ${loop.on ? 'off' : 'on'} at the next bar · shift ${i + 1} · ⌥click: only this one · ⌥${i + 1}`
        : `loop ${i + 1} is empty · draw or record notes into it`;
      row.on.disabled = !count;
      if (document.activeElement !== row.level) row.level.value = String(Math.round(loop.level * 100));
      row.remove.disabled = !count && loop.bars === 1;
    });
  }

  frame(seq: Sequencer): void {
    this.rows.forEach(({ li, progress }, i) => {
      const loop = seq.song.loops[i];
      const p = has(loop) && seq.sounds(i) ? seq.position(i) : null;
      progress.style.width = p && loop ? `${(p.step / stepsOf(loop)) * 100}%` : '0';
      li.classList.toggle('queued', seq.waiting(i));
    });
  }
}
