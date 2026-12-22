import './styles.css';
import { Engine } from './audio/engine.ts';
import { MACRO_HELP, MACROS, sameSound, type Macros, type Patch, type Preset } from './audio/patch.ts';
import { FACTORY } from './audio/presets.ts';
import { startMidi } from './midi.ts';
import { BAR_CHOICES, LOOP_COUNT, Sequencer, stepsOf, type SeqNote, type Sound } from './sequencer.ts';
import { load, save, type Saved, type View } from './store.ts';
import { Browser } from './ui/browser.ts';
import { Contour } from './ui/contour.ts';
import { Deck } from './ui/deck.ts';
import { Keyboard, noteName } from './ui/keyboard.ts';
import { Knob } from './ui/knob.ts';
import { Roll, type Tool } from './ui/roll.ts';

declare global {
  interface Window {
    roam: { engine: Engine; seq: Sequencer; roll: Roll; state: Saved; sound: () => Sound };
  }
}

const CODES = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'];

function $<T extends HTMLElement = HTMLElement>(sel: string): T {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
}

function button(text: string, cls: string, title: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  b.title = title;
  return b;
}

const engine = new Engine();
const state = load();
let userPresets: Preset[] = state.user;
const all = (): Preset[] => [...FACTORY, ...userPresets];
engine.setVolume(state.volume);

let saveTimer = 0;
function persist(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => save({ ...state, user: userPresets }), 200);
}

const seqTimers = new Set<number>();
const seqLit = new Map<number, number>();
function at(time: number, fn: () => void): void {
  const id = window.setTimeout(
    () => {
      seqTimers.delete(id);
      fn();
    },
    Math.max(0, (time - engine.ctx.currentTime) * 1000),
  );
  seqTimers.add(id);
}

const seq = new Sequencer(state.song, {
  now: () => engine.ctx.currentTime,
  play: (note, velocity, start, end, sound, loop) => {
    engine.playAt(note, velocity, start, end, sound.patch, loop);
    at(start, () => {
      seqLit.set(note, (seqLit.get(note) ?? 0) + 1);
      keyboard.light(note, true);
    });
    at(end, () => {
      const n = seqLit.get(note) ?? 0;
      if (n <= 0) return;
      if (n === 1) seqLit.delete(note);
      else seqLit.set(note, n - 1);
      keyboard.light(note, false);
    });
  },
  click: (time, accent) => engine.click(time, accent),
  stopAll: () => {
    engine.stopSequenced();
    for (const id of seqTimers) clearTimeout(id);
    seqTimers.clear();
    for (const [note, n] of seqLit) for (let i = 0; i < n; i++) keyboard.light(note, false);
    seqLit.clear();
  },
});

const sound = (): Sound => seq.loop.sound;
const presetOf = (s: Sound): Preset | undefined => all().find((p) => p.id === s.presetId);

const name = $('#preset-name');
function showName(): void {
  const s = sound();
  name.textContent = s.name;
  name.classList.toggle('edited', s.edited);
  name.title = `loop ${seq.song.current + 1} plays ${s.name}${s.edited ? ', changed since it was picked · save as keeps it' : ''}`;
}

function soundChanged(): void {
  const s = sound();
  const preset = presetOf(s);
  s.edited = preset ? !sameSound(preset, s.patch, s.macros) : true;
  showName();
  showLoops();
  persist();
}

function setMacro(m: keyof Macros, v: number): void {
  engine.setMacro(m, v);
  sound().macros[m] = v;
  contour.refresh();
  soundChanged();
}

const knobs = new Map<keyof Macros, Knob>();
for (const m of MACROS) {
  const knob = new Knob(m, (v) => setMacro(m, v), { big: true, tip: MACRO_HELP[m] });
  knob.el.dataset.macro = m;
  knobs.set(m, knob);
  $('#macros').append(knob.el);
}

function showKnobs(): void {
  const s = sound();
  const home = presetOf(s)?.macros ?? s.macros;
  for (const [m, k] of knobs) {
    k.setHome(home[m]);
    k.set(s.macros[m]);
  }
}

const deck = new Deck($('#deck'), sound().patch, (patch: Patch) => {
  sound().patch = patch;
  engine.setPatch(patch);
  soundChanged();
});

function loadSound(): void {
  const s = sound();
  engine.load(s.patch, s.macros, seq.song.current);
  deck.set(s.patch, presetOf(s)?.patch ?? s.patch);
  showKnobs();
  showName();
  refreshBrowser();
  contour.refresh();
}

const browser = new Browser($('#browser'), {
  pick: (p) => choose(p),
  star: (id) => {
    const s = new Set(state.starred);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    state.starred = [...s];
    refreshBrowser();
    persist();
  },
  save: (n) => {
    const s = sound();
    const preset: Preset = { id: `user:${Date.now().toString(36)}`, name: n, category: 'user', patch: { ...s.patch }, macros: { ...s.macros } };
    userPresets = [...userPresets, preset];
    Object.assign(s, { presetId: preset.id, name: n, edited: false });
    loadSound();
    showLoops();
    persist();
  },
  remove: (id) => {
    userPresets = userPresets.filter((p) => p.id !== id);
    state.starred = state.starred.filter((s) => s !== id);
    refreshBrowser();
    persist();
  },
});

function refreshBrowser(): void {
  browser.update(all(), new Set(state.starred), sound().presetId);
}

function choose(p: Preset): void {
  seq.loop.sound = { presetId: p.id, name: p.name, patch: { ...p.patch }, macros: { ...p.macros }, edited: false };
  loadSound();
  showLoops();
  persist();
}

function step(by: number): void {
  const list = browser.visible().length ? browser.visible() : all();
  const i = list.findIndex((p) => p.id === sound().presetId);
  const next = list[(i + by + list.length) % list.length];
  if (next) choose(next);
}

const levelBuf = new Float32Array(new ArrayBuffer(engine.analyser.fftSize * 4));
let level = 0;
const contour = new Contour($<HTMLCanvasElement>('#contour'), () => {
  engine.analyser.getFloatTimeDomainData(levelBuf);
  let sum = 0;
  for (const s of levelBuf) sum += s * s;
  const rms = Math.sqrt(sum / levelBuf.length);
  level += (Math.min(1, rms * 4) - level) * 0.15;
  return { macros: sound().macros, level, notes: engine.activity() };
});

const keyboard = new Keyboard($('#keyboard'), {
  down: (note, velocity) => play(note, velocity),
  up: (note) => stop(note),
});

const deleteBtn = $<HTMLButtonElement>('#delete');
const where = $('#where');
const roll = new Roll($<HTMLCanvasElement>('#roll'), {
  before: () => seq.remember(),
  changed: () => {
    roll.draw();
    showLoops();
    persist();
  },
  preview: (note) => {
    if (seq.playing) return;
    engine.noteOn(note, 0.6);
    setTimeout(() => engine.noteOff(note), 180);
  },
  selected: (count) => {
    deleteBtn.disabled = count === 0;
    deleteBtn.textContent = count ? `delete ${count}` : 'delete';
  },
  hover: (w) => {
    where.textContent = w;
  },
});

function play(note: number, velocity: number): void {
  void wake();
  engine.noteOn(note, velocity);
  keyboard.light(note, true);
  seq.noteOn(note, velocity);
}

function stop(note: number): void {
  engine.noteOff(note);
  keyboard.light(note, false);
  const before = seq.loop.notes.length;
  seq.noteOff(note);
  if (seq.loop.notes.length !== before || seq.recording) {
    roll.set(seq.loop, state.low);
    showLoops();
    persist();
  }
}

const octave = $('#octave');
function showRange(): void {
  keyboard.setRange(state.low);
  octave.textContent = noteName(state.low);
  roll.set(seq.loop, state.low);
}

function shift(by: number): void {
  state.low = Math.min(72, Math.max(24, state.low + by * 12));
  showRange();
  persist();
}

function wake(): Promise<void> {
  return engine.awake ? Promise.resolve() : engine.resume();
}
for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => void wake(), { capture: true });

const hold = $<HTMLButtonElement>('#hold');
let holdOn = false;
let pedal = false;
function sustain(): void {
  engine.setSustain(holdOn || pedal);
  hold.classList.toggle('active', holdOn || pedal);
}
hold.addEventListener('click', () => {
  holdOn = !holdOn;
  sustain();
});

const playBtn = $<HTMLButtonElement>('#play');
const recBtn = $<HTMLButtonElement>('#rec');
const clickBtn = $<HTMLButtonElement>('#click');
const bpm = $<HTMLInputElement>('#bpm');

function showTransport(): void {
  playBtn.textContent = seq.playing ? '■' : '▶';
  playBtn.title = seq.playing ? 'stop · space' : 'play the current loop from the top · space';
  playBtn.classList.toggle('active', seq.playing);
  recBtn.classList.toggle('active', seq.recording);
  recBtn.classList.toggle('armed', seq.recording && seq.playing);
  clickBtn.classList.toggle('active', seq.song.click);
  if (document.activeElement !== bpm) bpm.value = String(seq.song.bpm);
}

function toggle(): void {
  if (seq.playing) {
    seq.stop();
    showTransport();
    showLoops();
    return;
  }
  void wake().then(() => {
    seq.start();
    showTransport();
  });
}

function toggleRec(): void {
  seq.setRecording(!seq.recording);
  if (seq.recording && !seq.playing) toggle();
  showTransport();
}

playBtn.addEventListener('click', toggle);
recBtn.addEventListener('click', toggleRec);
clickBtn.addEventListener('click', () => {
  seq.song.click = !seq.song.click;
  showTransport();
  persist();
});
bpm.addEventListener('change', () => {
  const v = Math.round(Number(bpm.value));
  if (Number.isFinite(v) && v > 0) seq.song.bpm = Math.min(240, Math.max(30, v));
  bpm.value = String(seq.song.bpm);
  persist();
});
bpm.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === 'Escape') bpm.blur();
});

const loopList = $('#loop-list');
const loopRows = Array.from({ length: LOOP_COUNT }, (_, i) => {
  const li = document.createElement('li');
  li.className = 'loop';
  li.dataset.loop = String(i);
  const pick = button('', 'loop-pick', '');
  pick.innerHTML = `<span class="loop-n">${i + 1}</span><span class="loop-sound"></span><span class="loop-info"></span>`;
  pick.addEventListener('click', () => pickLoop(i));
  const remove = button('×', 'loop-remove', `remove loop ${i + 1}: its notes go and it is one bar again; its sound stays · undo brings it back`);
  remove.addEventListener('click', () => {
    seq.remove(i);
    roll.set(seq.loop, state.low);
    showLoops();
    persist();
  });
  const progress = document.createElement('i');
  progress.className = 'progress';
  li.append(pick, remove, progress);
  loopList.append(li);
  return { li, pick, remove, progress };
});

const barsSeg = $('#bars');
const barButtons = BAR_CHOICES.map((n) => {
  const b = button(String(n), 'btn', `the current loop lasts ${n} bar${n > 1 ? 's' : ''} of sixteen steps`);
  b.dataset.bars = String(n);
  b.addEventListener('click', () => {
    if (seq.loop.bars === n) return;
    seq.remember();
    seq.loop.bars = n;
    roll.set(seq.loop, state.low);
    showLoops();
    persist();
  });
  barsSeg.append(b);
  return b;
});
const chainBtn = $<HTMLButtonElement>('#chain');

function showLoops(): void {
  loopRows.forEach(({ li, pick, remove }, i) => {
    const loop = seq.song.loops[i];
    if (!loop) return;
    const count = loop.notes.length;
    li.classList.toggle('current', i === seq.song.current);
    li.classList.toggle('has', count > 0);
    li.classList.toggle('queued', i === seq.queued);
    const soundEl = pick.querySelector('.loop-sound');
    const info = pick.querySelector('.loop-info');
    if (soundEl) soundEl.textContent = `${loop.sound.name}${loop.sound.edited ? '*' : ''}`;
    if (info) info.textContent = count ? `${loop.bars}b` : '';
    const what = count ? `${count} note${count > 1 ? 's' : ''} over ${loop.bars} bar${loop.bars > 1 ? 's' : ''}` : 'empty';
    pick.title = `loop ${i + 1} · ${loop.sound.name} · ${what} · ${seq.playing ? 'click: play it when the playing loop comes round' : 'click: edit it and play it'} · ${i + 1}`;
    remove.disabled = !count && loop.bars === 1;
  });
  for (const b of barButtons) b.classList.toggle('active', Number(b.dataset.bars) === seq.loop.bars);
  chainBtn.classList.toggle('active', seq.song.chain);
}

function pickLoop(i: number): void {
  const before = seq.song.current;
  seq.select(i);
  if (seq.song.current !== before) {
    roll.set(seq.loop, state.low);
    loadSound();
  }
  showLoops();
  persist();
}

chainBtn.addEventListener('click', () => {
  seq.song.chain = !seq.song.chain;
  showLoops();
  persist();
});
$('#dup').addEventListener('click', () => {
  const before = seq.song.current;
  if (seq.duplicate() === null) return;
  if (seq.song.current !== before) {
    roll.set(seq.loop, state.low);
    loadSound();
  }
  showLoops();
  persist();
});
function undo(): void {
  if (!seq.undo()) return;
  roll.set(seq.loop, state.low);
  showLoops();
  persist();
}
$('#undo').addEventListener('click', undo);
deleteBtn.addEventListener('click', () => roll.deleteSelected());

const toolSeg = $('#tool');
function setTool(t: Tool): void {
  roll.setTool(t);
  for (const b of toolSeg.querySelectorAll<HTMLElement>('[data-tool]')) b.classList.toggle('active', b.dataset.tool === t);
}
toolSeg.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]')?.dataset.tool;
  if (t === 'draw' || t === 'lasso' || t === 'erase') setTool(t);
});

let clipboard: SeqNote[] = [];

const views = $('#views');
function showView(v: View): void {
  state.view = v;
  for (const b of views.querySelectorAll<HTMLElement>('[data-view]')) b.classList.toggle('active', b.dataset.view === v);
  $('#roll').hidden = v !== 'roll';
  $('#contour').hidden = v !== 'map';
  contour.setAnimated(v === 'map');
  persist();
}
views.addEventListener('click', (e) => {
  const v = (e.target as HTMLElement).closest<HTMLElement>('[data-view]')?.dataset.view;
  if (v === 'roll' || v === 'map') showView(v);
});

function frame(): void {
  if (seq.follow()) {
    roll.set(seq.loop, state.low);
    loadSound();
    showLoops();
  }
  const p = seq.position();
  roll.setPlayhead(p && p.loop === seq.song.current ? p.step : null);
  loopRows.forEach(({ progress }, i) => {
    const loop = seq.song.loops[i];
    progress.style.width = p && loop && p.loop === i ? `${(p.step / stepsOf(loop)) * 100}%` : '0';
  });
  if (!seq.playing) for (const { li } of loopRows) li.classList.remove('queued');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const pressed = new Map<string, number>();
const typing = (e: KeyboardEvent): boolean => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
window.addEventListener('keydown', (e) => {
  if (typing(e)) return;
  if (e.metaKey || e.ctrlKey) {
    const k = e.code;
    if (k === 'KeyZ' && !e.shiftKey) undo();
    else if (k === 'KeyA') roll.selectAll();
    else if (k === 'KeyC') clipboard = roll.copy();
    else if (k === 'KeyX') {
      clipboard = roll.copy();
      roll.deleteSelected();
    } else if (k === 'KeyV') roll.paste(clipboard);
    else return;
    e.preventDefault();
    return;
  }
  if (e.altKey) return;
  const i = CODES.indexOf(e.code);
  if (i >= 0) {
    e.preventDefault();
    if (e.repeat || pressed.has(e.code)) return;
    const note = state.low + i;
    pressed.set(e.code, note);
    play(note, e.shiftKey ? 1 : 0.75);
    return;
  }
  const selected = roll.selection.size > 0;
  const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const arrow = arrows[e.code];
  if (arrow && selected) {
    e.preventDefault();
    roll.nudge(arrow[0] * (e.shiftKey ? 4 : 1), arrow[1] * (e.shiftKey ? 12 : 1));
    return;
  }
  if (e.repeat) return;
  const digit = /^Digit([1-8])$/.exec(e.code);
  if (digit) pickLoop(Number(digit[1]) - 1);
  else if (e.code === 'Space') toggle();
  else if (e.code === 'KeyR') toggleRec();
  else if (e.code === 'KeyB') setTool('draw');
  else if (e.code === 'KeyV') setTool('lasso');
  else if (e.code === 'KeyC') setTool('erase');
  else if (e.code === 'KeyZ') shift(-1);
  else if (e.code === 'KeyX') shift(1);
  else if ((e.code === 'Backspace' || e.code === 'Delete') && selected) roll.deleteSelected();
  else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') step(-1);
  else if (e.code === 'ArrowRight' || e.code === 'ArrowDown') step(1);
  else if (e.code === 'Escape' && selected) roll.deselect();
  else if (e.code === 'Escape') {
    seq.setRecording(false);
    seq.stop();
    holdOn = pedal = false;
    sustain();
    engine.panic();
    pressed.clear();
    keyboard.clear();
    showTransport();
    showLoops();
  } else return;
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  const note = pressed.get(e.code);
  if (note === undefined) return;
  pressed.delete(e.code);
  stop(note);
});
window.addEventListener('blur', () => {
  for (const n of pressed.values()) stop(n);
  pressed.clear();
});

$('#prev').addEventListener('click', () => step(-1));
$('#next').addEventListener('click', () => step(1));
$('#oct-down').addEventListener('click', () => shift(-1));
$('#oct-up').addEventListener('click', () => shift(1));

const volume = $<HTMLInputElement>('#volume');
volume.value = String(Math.round(state.volume * 100));
volume.addEventListener('input', () => {
  state.volume = Number(volume.value) / 100;
  engine.setVolume(state.volume);
  persist();
});

const midiNote = $('#midi');
void startMidi({
  noteOn: (n, v) => play(n, v),
  noteOff: (n) => stop(n),
  sustain: (on) => {
    pedal = on;
    sustain();
  },
  bend: (s) => engine.setBend(s),
  macro: (m, v) => {
    setMacro(m, v);
    knobs.get(m)?.set(v);
  },
  inputs: (names) => {
    midiNote.textContent = names.length ? `midi ${names.length === 1 ? names[0] : names.length}` : 'midi';
    midiNote.classList.toggle('dim', names.length === 0);
    midiNote.title = names.length ? `listening to ${names.join(', ')} · cc 74 tone · cc 91 space · cc 1 motion · cc 71 color · cc 64 sustain` : 'plug in a midi keyboard to play it here';
  },
}).then((ok) => {
  if (!ok) midiNote.hidden = true;
});

loadSound();
showRange();
showTransport();
showLoops();
setTool('draw');
showView(state.view);
window.roam = { engine, seq, roll, state, sound };
