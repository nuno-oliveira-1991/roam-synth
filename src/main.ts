import './styles.css';
import { Atlas, songOf, untitled } from './atlas.ts';
import { bounce, audibleLoops, roundBars } from './audio/bounce.ts';
import { Doze } from './audio/doze.ts';
import { Engine, type Trail } from './audio/engine.ts';
import { MACRO_HELP, MACROS, sameSound, type Macros, type Patch, type Preset } from './audio/patch.ts';
import { FACTORY } from './audio/presets.ts';
import { claimSpeaker, keepLit } from './audio/session.ts';
import { Tape } from './audio/tape.ts';
import { download } from './audio/wav.ts';
import { baseOf, cleanOwn, cleanOwns, countryOf, helpOf, idOf, landOf, LANDS, nameOf, ownFrom, unusedName, variablesOf, welcome, type Colours, type Country, type LandId, type Own } from './lands.ts';
import { longHex } from './colour.ts';
import { startMidi } from './midi.ts';
import { zip, type Entry } from './zip.ts';
import { soundOf, type Place } from './places.ts';
import { SCALES, snap } from './scales.ts';
import { BAR_CHOICES, has, MIX, ROUTE_CHOICES, Sequencer, STEPS_PER_BAR, youAt, type Mix, type SeqNote, type Sound } from './sequencer.ts';
import { BLEND_CHOICES, cleanPlace, FADE_CHOICES, load, news, save, type Panel, type Saved, type Side, type View } from './store.ts';
import { Browser } from './ui/browser.ts';
import { Deck } from './ui/deck.ts';
import { $, button } from './ui/dom.ts';
import { Keyboard, NARROW, noteName, WIDE } from './ui/keyboard.ts';
import { Knob } from './ui/knob.ts';
import { LoopList } from './ui/loops.ts';
import { TravelMap, type MapTool } from './ui/map.ts';
import { PlaceList } from './ui/places.ts';
import { inkOf } from './ui/ink.ts';
import { Roll, type Tool } from './ui/roll.ts';
import { ThemePanel } from './ui/themes.ts';
import { WorldMap } from './ui/world.ts';
import { hear, type Spot } from './walk.ts';

declare global {
  interface Window {
    roam: { engine: Engine; seq: Sequencer; roll: Roll; state: Saved; atlas: Atlas; tape: Tape; sound: () => Sound; you: () => Spot };
  }
}

const CODES = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'];

const small = window.matchMedia('(max-width: 860px), (max-height: 500px)');
const narrow = window.matchMedia('(max-width: 560px)');
const touch = window.matchMedia('(pointer: coarse)');
const span = (): number => (narrow.matches ? NARROW : WIDE);
const highest = (): number => 108 - (span() - 1);

claimSpeaker();
const audio = new AudioContext({ latencyHint: 'interactive' });
const engine = new Engine(audio);
const tape = new Tape(audio, engine.output);
const state = load();
const atlas = new Atlas(state);
const all = (): Preset[] => [...FACTORY, ...state.user];
engine.setVolume(state.volume);

const unsaved = $('#unsaved');
let saveTimer = 0;
function write(): void {
  clearTimeout(saveTimer);
  saveTimer = 0;
  meet();
  state.edited = atlas.edited(seq.song);
  unsaved.hidden = save(state);
}
function persist(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    write();
    showPlace();
  }, 200);
}
window.addEventListener('pagehide', () => {
  if (saveTimer) write();
});
window.addEventListener('beforeunload', (e) => {
  if (saveTimer) write();
  if (!unsaved.hidden) e.preventDefault();
});

function meet(): void {
  const met = news();
  if (!met) return;
  const shelf = (): string => JSON.stringify([state.user.map((p) => p.id), state.starred]);
  const before = shelf();
  if (atlas.meet(met.was, met.now)) {
    seq.forget();
    showSong();
  }
  if (shelf() !== before) refreshBrowser();
  showLand();
  showPlace();
  if (met.missed) persist();
}
for (const type of ['storage', 'pageshow'] as const) window.addEventListener(type, meet);

const seqTimers = new Set<number>();
const seqLit = new Map<number, number>();
function at(time: number, fn: () => void): void {
  const id = window.setTimeout(
    () => {
      seqTimers.delete(id);
      fn();
    },
    Math.max(0, (time - engine.heard) * 1000),
  );
  seqTimers.add(id);
}

const seq = new Sequencer(state.song, {
  now: () => engine.ctx.currentTime,
  heard: () => engine.heard,
  play: (note, velocity, start, end, sound, loop) => {
    engine.playAt(note, velocity, start, end, sound.patch, loop);
    let lit = false;
    at(start, () => {
      if (loop !== seq.song.current) return;
      lit = true;
      seqLit.set(note, (seqLit.get(note) ?? 0) + 1);
      keyboard.light(note, true);
    });
    at(end, () => {
      const n = seqLit.get(note) ?? 0;
      if (!lit || n <= 0) return;
      if (n === 1) seqLit.delete(note);
      else seqLit.set(note, n - 1);
      keyboard.light(note, false);
    });
  },
  click: (time, accent) => engine.click(time, accent),
  step: (time, step) => {
    if (seq.song.roam) listen(strolling() ? seq.song.you : youAt(seq.song, step), time, seq.stepTime);
  },
  onward: (bars) => atlas.onward(bars),
  arrive: (left) => atlas.arrive(left),
  blend: () => state.blend,
  arrived: (time, until) => arrived(time, until),
  stopAll: () => {
    engine.stopSequenced();
    darken();
  },
});

function darken(): void {
  for (const id of seqTimers) clearTimeout(id);
  seqTimers.clear();
  for (const [note, n] of seqLit) for (let i = 0; i < n; i++) keyboard.light(note, false);
  seqLit.clear();
}

const walkKeys = new Set<string>();
const strolling = (): boolean => travelMap.walking || walkKeys.size > 0;

function you(): Spot {
  const { song } = seq;
  const clock = seq.clock();
  return clock === null || strolling() ? song.you : youAt(song, clock);
}

function listen(from: Spot, time: number, smooth: number): void {
  seq.song.loops.forEach((loop, i) => {
    const { near, pan } = seq.song.roam ? hear(from, loop.spot) : { near: 1, pan: 0 };
    engine.strip(i).hear(near, pan, time, smooth);
  });
}

const listenNow = (): void => listen(you(), engine.ctx.currentTime, 0.08);

function tuneStrips(): void {
  seq.song.loops.forEach((loop, i) => {
    engine.load(loop.sound.patch, loop.sound.macros, i);
    engine.strip(i).mix(loop.level, loop.pan);
  });
  listenNow();
}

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
  travelMap.refresh();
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

const percent = (v: number): string => String(Math.round(v * 100));
const mixKnobs: { key: keyof Mix; knob: Knob; pos: (v: number) => number }[] = [];
function mixKnob(key: keyof Mix, tip: string, wide = false): void {
  const pos = (v: number) => (wide ? (v + 1) / 2 : v);
  const value = (p: number) => (wide ? Math.round((p * 2 - 1) * 100) / 100 : p);
  const side = (v: number) => (v === 0 ? 'mid' : `${percent(Math.abs(v))}${v < 0 ? 'l' : 'r'}`);
  const knob = new Knob(key, (p) => setMix(seq.song.current, key, value(p)), { tip, back: 'back to where it starts', format: (p) => (wide ? side(value(p)) : percent(p)) });
  knob.el.dataset.mix = key;
  knob.setHome(pos(MIX[key]));
  mixKnobs.push({ key, knob, pos });
  $('#mix').append(knob.el);
}
mixKnob('level', 'level · loudness of the current loop · 70 is as it is played');
mixKnob('pan', 'pan · the current loop to the left or the right', true);
mixKnob('chance', 'chance · how likely each note of the loop is to play, for loops that are never quite the same');
mixKnob('wander', 'wander · how often a note strays to a neighbour in the scale, or an octave away');

function showMix(): void {
  for (const { key, knob, pos } of mixKnobs) knob.set(pos(seq.loop[key]));
}

function setMix(i: number, key: keyof Mix, v: number): void {
  const loop = seq.song.loops[i];
  if (!loop) return;
  loop[key] = v;
  engine.strip(i).mix(loop.level, loop.pan);
  if (i === seq.song.current) showMix();
  showLoops();
  persist();
}

const deck = new Deck($('#deck'), $('#groups'), sound().patch, (patch: Patch) => {
  sound().patch = patch;
  engine.setPatch(patch);
  soundChanged();
});

function loadSound(): void {
  const s = sound();
  engine.focus(seq.song.current);
  engine.load(s.patch, s.macros);
  deck.set(s.patch, presetOf(s)?.patch ?? s.patch);
  showKnobs();
  showMix();
  showName();
  refreshBrowser();
  travelMap.refresh();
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
  saving: () => {
    const s = sound();
    return (n) => {
      const preset: Preset = { id: `user:${Date.now().toString(36)}`, name: n, category: 'user', patch: { ...s.patch }, macros: { ...s.macros } };
      state.user = [...state.user, preset];
      Object.assign(s, { presetId: preset.id, name: n, edited: false });
      loadSound();
      showLoops();
      persist();
    };
  },
  remove: (id) => {
    state.user = state.user.filter((p) => p.id !== id);
    state.starred = state.starred.filter((s) => s !== id);
    refreshBrowser();
    persist();
  },
});

function refreshBrowser(): void {
  browser.update(all(), new Set(state.starred), sound().presetId);
}

function choose(p: Preset): void {
  seq.loop.sound = soundOf(p);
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

let level = 0;
let levelRead = 0;
function readLevel(): number {
  const now = performance.now();
  level += (Math.min(1, engine.level() * 4) - level) * (1 - Math.exp((levelRead - now) / 50));
  levelRead = now;
  return level;
}

const country = (id: LandId): Country => countryOf(id, state.themes);

const travelMap = new TravelMap($<HTMLCanvasElement>('#contour'), {
  song: () => seq.song,
  country: () => country(seq.song.land),
  snap: () => state.snap,
  before: () => seq.remember(),
  picked: () => showPoint(),
  you,
  macros: () => sound().macros,
  level: readLevel,
  activity: () => engine.activity(),
  sounds: (i) => seq.sounds(i),
  pick: (i) => pickLoop(i),
  turn: (i) => turnLoop(i),
  moved: () => {
    listenNow();
    persist();
  },
  walk: (to) => {
    seq.song.you = to;
    setRoam(true);
  },
  arrived: () => {
    listenNow();
    persist();
  },
  route: (route, drawn) => {
    seq.remember();
    if (drawn || !seq.song.route.length) seq.song.round = true;
    seq.song.route = route;
    const start = route[0];
    if (start && !seq.playing) seq.song.you = { ...start };
    setRoam(true);
    showMapTools();
  },
});

function stay(i: number, by: number): void {
  atlas.stay(i, by);
  showPlace();
  persist();
}

const world = new WorldMap($<HTMLCanvasElement>('#world'), {
  macros: () => sound().macros,
  level: readLevel,
  go: (place) => go(place),
  draw: (places) => {
    for (const p of places) atlas.addStop(p.id);
    showPlace();
    persist();
  },
  stay: (i, by) => stay(i, by),
  insert: (place, after) => {
    atlas.insertStop(place.id, after);
    showPlace();
    persist();
  },
  progress: () => Math.min(1, (seq.clock() ?? 0) / STEPS_PER_BAR / (state.trip[atlas.stop ?? 0]?.bars ?? 1)),
});

const keyboard = new Keyboard($('#keyboard'), {
  down: (note, velocity) => play(note, velocity),
  up: (note) => stop(note),
});

const deleteBtn = $<HTMLButtonElement>('#delete');
const where = $('#where');
const pageUp = $<HTMLButtonElement>('#page-up');
const pageDown = $<HTMLButtonElement>('#page-down');
const roll = new Roll($<HTMLCanvasElement>('#roll'), {
  before: () => seq.remember(),
  changed: () => {
    if (!seq.loop.notes.length) seq.loop.on = true;
    roll.draw();
    showLoops();
    persist();
  },
  preview: (note, velocity = 0.6) => {
    if (seq.playing) return;
    engine.noteOn(note, velocity);
    setTimeout(() => engine.noteOff(note), 180);
  },
  selected: (count) => {
    deleteBtn.disabled = count === 0;
    deleteBtn.textContent = count ? `delete ${count}` : 'delete';
  },
  hover: (w) => {
    where.textContent = w;
  },
  paged: (pages) => {
    $('#page').hidden = !pages;
    pageUp.disabled = !pages?.before;
    pageDown.disabled = !pages?.after;
  },
});

const sources = new Map<number, number>();
function play(from: number, velocity: number): void {
  void doze.wake();
  if (sources.has(from)) stop(from);
  const note = Math.min(127, Math.max(0, snap(from, seq.song.root, seq.song.scale)));
  sources.set(from, note);
  engine.noteOn(note, velocity);
  keyboard.light(note, true);
  seq.noteOn(note, velocity);
}

function stop(from: number): void {
  const note = sources.get(from);
  if (note === undefined) return;
  sources.delete(from);
  keyboard.light(note, false);
  if ([...sources.values()].includes(note)) return;
  engine.noteOff(note);
  const before = seq.loop.notes.length;
  seq.noteOff(note);
  if (seq.loop.notes.length !== before || seq.recording) {
    roll.set(seq.loop, state.low);
    showLoops();
    persist();
  }
}

const rootSelect = $<HTMLSelectElement>('#root');
const scaleSelect = $<HTMLSelectElement>('#scale');
const option = (value: string, text: string): HTMLOptionElement => new Option(text, value);
rootSelect.append(...Array.from({ length: 12 }, (_, i) => option(String(i), noteName(i).slice(0, -2))));
scaleSelect.append(...SCALES.map((s) => option(s.id, s.id)));
for (const select of [rootSelect, scaleSelect]) {
  select.addEventListener('change', () => {
    seq.song.root = Number(rootSelect.value);
    seq.song.scale = scaleSelect.value;
    showRange();
    persist();
    select.blur();
  });
}

const landSelect = $<HTMLSelectElement>('#land');
const worldSelect = $<HTMLSelectElement>('#world-theme');
const everywhere = $<HTMLButtonElement>('#everywhere');
const themeRename = $<HTMLButtonElement>('#theme-rename');
const inWorld = (): boolean => state.view === 'world';
const wearing = (): Country => country(inWorld() ? state.world : seq.song.land);
const root = document.documentElement;
let worn = '';

function dress(as: Country): void {
  root.dataset.theme = idOf(as);
  root.removeAttribute('style');
  if (typeof as !== 'string') for (const [name, value] of Object.entries(variablesOf(as.colours))) root.style.setProperty(name, value);
}

function coloursOf(of: Country): Colours {
  if (typeof of !== 'string') return of.colours;
  const now = country(landOf(root.dataset.theme));
  dress(of);
  const { bg, fg, low, high } = inkOf(root);
  dress(now);
  return { bg: longHex(bg), fg: longHex(fg), low: longHex(low), high: longHex(high) };
}

const themePanel = new ThemePanel({
  pick: (id) => giveTheme(id),
  make: () => {
    const from = wearing();
    const own = ownFrom(from, coloursOf(from), state.themes);
    seq.history.keep('theme');
    state.themes = [own, ...state.themes];
    putTheme(own.id);
    if (state.view === 'roll') showView('map');
    afterTheme();
  },
  remove: (own) => {
    seq.history.keep('theme');
    state.themes = state.themes.filter((o) => o.id !== own.id);
    afterTheme();
  },
  before: () => seq.history.keep('theme'),
  edit: (change) => {
    const now = wearing();
    if (typeof now === 'string') return;
    state.themes = state.themes.map((o) => (o.id === now.id ? { ...o, ...change, id: o.id } : o));
    afterTheme();
  },
});

seq.history.register('theme', {
  take: () => JSON.stringify({ land: seq.song.land, world: state.world, themes: state.themes }),
  put: (body) => {
    const kept = JSON.parse(body) as Record<string, unknown>;
    seq.song.land = landOf(kept.land);
    state.world = landOf(kept.world);
    state.themes = cleanOwns(kept.themes);
  },
});

function putTheme(id: LandId): void {
  if (inWorld()) state.world = id;
  else seq.song.land = id;
}

function giveTheme(id: LandId): void {
  seq.history.keep('theme');
  putTheme(id);
  afterTheme();
}

function afterTheme(): void {
  showLand();
  showPlace();
  persist();
}

function showLand(): void {
  const [here, all] = [country(seq.song.land), country(state.world)];
  const as = inWorld() || state.everywhere ? all : here;
  const choices = [...state.themes, ...LANDS];
  for (const [select, chosen, of] of [[landSelect, here, 'this place'], [worldSelect, all, 'the world']] as const) {
    select.replaceChildren(...choices.map((c) => option(idOf(c), nameOf(c))));
    select.value = idOf(chosen);
    select.title = `the theme of ${of}: its shape, colours and items · ${nameOf(chosen)}: ${helpOf(chosen)}`;
  }
  everywhere.classList.toggle('active', state.everywhere);
  themeRename.disabled = typeof wearing() === 'string';
  const look = JSON.stringify([idOf(as), typeof as === 'string' ? '' : as.colours]);
  if (look !== worn) {
    worn = look;
    dress(as);
    travelMap.restyle();
    world.restyle();
    roll.restyle();
  }
  themePanel.update({ of: inWorld() ? 'the world' : atlas.name, country: wearing(), owns: state.themes }, look);
  travelMap.refresh();
}
for (const select of [landSelect, worldSelect]) {
  select.addEventListener('change', () => {
    giveTheme(landOf(select.value));
    select.blur();
  });
}
everywhere.addEventListener('click', () => {
  state.everywhere = !state.everywhere;
  showLand();
  persist();
});

const themeForm = $<HTMLFormElement>('#theme-form');
const themeInput = $<HTMLInputElement>('#theme-input');
let renaming: Own['id'] | null = null;
function nameTheme(open: boolean): void {
  themeForm.hidden = !open;
  $('#theme-actions').hidden = open;
}
themeRename.addEventListener('click', () => {
  const own = wearing();
  if (typeof own === 'string') return;
  renaming = own.id;
  nameTheme(true);
  themeInput.value = own.name;
  themeInput.select();
});
themeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = themeInput.value.trim().toLowerCase();
  const id = renaming;
  if (name && id) {
    seq.history.keep('theme');
    state.themes = state.themes.map((o) => (o.id === id ? { ...o, name: unusedName(name, state.themes, id) } : o));
  }
  nameTheme(false);
  afterTheme();
});
themeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') nameTheme(false);
});
themeInput.addEventListener('blur', () =>
  setTimeout(() => {
    if (document.activeElement !== themeInput) nameTheme(false);
  }, 150),
);

const octave = $('#octave');
function bringIntoView(): void {
  const notes = seq.loop.notes.map((n) => n.note);
  if (!notes.length || notes.some((n) => n >= state.low && n < state.low + span())) return;
  state.low = Math.min(highest(), Math.max(24, Math.floor(Math.min(...notes) / 12) * 12));
}

function showRange(): void {
  const { root, scale } = seq.song;
  state.low = Math.min(highest(), state.low);
  keyboard.setRange(state.low, span(), root, scale);
  roll.setScale(root, scale);
  rootSelect.value = String(root);
  scaleSelect.value = scale;
  scaleSelect.title = `scale: what you play and draw is moved to its nearest note · ${scale}: ${SCALES.find((s) => s.id === scale)?.help ?? ''}`;
  octave.textContent = noteName(state.low);
  roll.set(seq.loop, state.low, span());
}

function shift(by: number): void {
  state.low = Math.min(highest(), Math.max(24, state.low + by * 12));
  showRange();
  persist();
}

const doze = new Doze(engine, () => seq.playing || tape.running);
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const) window.addEventListener(type, () => void doze.wake(), { capture: true });
for (const type of ['pointermove', 'focus'] as const) window.addEventListener(type, () => doze.stir());

function returned(): void {
  if (document.hidden) return;
  void doze.back();
  showTransport();
}
document.addEventListener('visibilitychange', returned);
window.addEventListener('pageshow', returned);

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
  playBtn.title = seq.playing ? 'stop · space' : 'play the loops that are on from the top · space';
  playBtn.classList.toggle('active', seq.playing);
  recBtn.classList.toggle('active', seq.recording);
  recBtn.classList.toggle('armed', seq.recording && seq.playing);
  clickBtn.classList.toggle('active', seq.song.click);
  if (document.activeElement !== bpm) bpm.value = String(seq.song.bpm);
  if (touch.matches) void keepLit(seq.playing);
}

function toggle(): void {
  if (seq.playing) {
    seq.stop();
    showTransport();
    showLoops();
    return;
  }
  void doze.wake().then(() => {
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
  if (e.key === 'Escape') bpm.value = String(seq.song.bpm);
  if (e.key === 'Enter' || e.key === 'Escape') bpm.blur();
});

function afterNotes(): void {
  roll.set(seq.loop, state.low);
  showLoops();
  persist();
}

function turnLoop(i: number): void {
  seq.turn(i);
  showLoops();
  persist();
}

function onlyLoop(i: number): void {
  seq.only(i);
  showLoops();
  persist();
}

const loopList = new LoopList($('#loop-list'), {
  pick: (i) => pickLoop(i),
  turn: turnLoop,
  only: onlyLoop,
  remove: (i) => {
    seq.remove(i);
    afterNotes();
  },
  level: (i, v) => setMix(i, 'level', v),
});

const barsSeg = $('#bars');
const barButtons = BAR_CHOICES.map((n) => {
  const b = button(String(n), 'btn', `the current loop lasts ${n} bar${n > 1 ? 's' : ''} of sixteen steps${n > 8 ? ' · the roll shows 8 at a time: scroll over it for the rest' : ''}`);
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
  loopList.show(seq);
  for (const b of barButtons) b.classList.toggle('active', Number(b.dataset.bars) === seq.loop.bars);
  chainBtn.classList.toggle('active', seq.song.chain);
  travelMap.refresh();
}

function pickLoop(i: number): void {
  const before = seq.song.current;
  seq.select(i);
  if (seq.song.current !== before) showCurrent();
  showLoops();
  persist();
}

function showCurrent(): void {
  bringIntoView();
  showRange();
  loadSound();
}

chainBtn.addEventListener('click', () => {
  seq.setChain(!seq.song.chain);
  showLoops();
  persist();
});
$('#dup').addEventListener('click', () => {
  const before = seq.song.current;
  const copy = seq.duplicate();
  if (copy === null) return;
  const made = seq.song.loops[copy];
  if (made) {
    engine.load(made.sound.patch, made.sound.macros, copy);
    engine.strip(copy).mix(made.level, made.pan);
    listenNow();
  }
  if (seq.song.current !== before) {
    roll.set(seq.loop, state.low);
    loadSound();
  }
  showLoops();
  persist();
});
function retrace(back: boolean): void {
  if (!(back ? seq.history.undo() : seq.history.redo())) return;
  roll.set(seq.loop, state.low);
  showLoops();
  showMapTools();
  listenNow();
  afterTheme();
}
const undoBtns = ['#undo', '#path-undo', '#theme-undo'].map((id) => $<HTMLButtonElement>(id));
const redoBtns = ['#redo', '#path-redo', '#theme-redo'].map((id) => $<HTMLButtonElement>(id));
for (const b of undoBtns) b.addEventListener('click', () => retrace(true));
for (const b of redoBtns) b.addEventListener('click', () => retrace(false));
function showHistory(): void {
  for (const b of undoBtns) b.disabled = !seq.history.behind;
  for (const b of redoBtns) b.disabled = !seq.history.ahead;
}
seq.history.changed = showHistory;
showHistory();
deleteBtn.addEventListener('click', () => roll.deleteSelected());
pageUp.addEventListener('click', () => roll.page(-1));
pageDown.addEventListener('click', () => roll.page(1));

const toolSeg = $('#tool');
function setTool(t: Tool): void {
  roll.setTool(t);
  for (const b of toolSeg.querySelectorAll<HTMLElement>('[data-tool]')) b.classList.toggle('active', b.dataset.tool === t);
}
toolSeg.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]')?.dataset.tool;
  if (t === 'draw' || t === 'lasso' || t === 'erase' || t === 'dynamics') setTool(t);
});

const mapToolSeg = $('#map-tool');
function setMapTool(t: MapTool): void {
  travelMap.setTool(t);
  for (const b of mapToolSeg.querySelectorAll<HTMLElement>('[data-tool]')) b.classList.toggle('active', b.dataset.tool === t);
}
mapToolSeg.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]')?.dataset.tool;
  if (t === 'walk' || t === 'route') setMapTool(t);
});

const roamBtn = $<HTMLButtonElement>('#roam');
const routeClear = $<HTMLButtonElement>('#route-clear');
const routeButtons = ROUTE_CHOICES.map((n) => {
  const b = button(String(n), 'btn', `one round of the path takes ${n} bars`);
  b.addEventListener('click', () => {
    seq.song.routeBars = n;
    showMapTools();
    persist();
  });
  $('#route-bars').append(b);
  return { b, n };
});

const snapBtn = $<HTMLButtonElement>('#snap');
const roundBtn = $<HTMLButtonElement>('#round');
const pointBtn = $<HTMLButtonElement>('#point-remove');
function setSnap(on: boolean): void {
  state.snap = on;
  showMapTools();
  persist();
}
snapBtn.addEventListener('click', () => setSnap(!state.snap));
roundBtn.addEventListener('click', () => {
  seq.remember();
  seq.song.round = !seq.song.round;
  listenNow();
  showMapTools();
  persist();
});
pointBtn.addEventListener('click', () => travelMap.dropPoint());
function showPoint(): void {
  pointBtn.disabled = travelMap.point === null;
}

function showMapTools(): void {
  snapBtn.classList.toggle('active', state.snap);
  roundBtn.classList.toggle('active', seq.song.round);
  roundBtn.disabled = seq.song.route.length < 3;
  showPoint();
  roamBtn.classList.toggle('active', seq.song.roam);
  for (const { b, n } of routeButtons) b.classList.toggle('active', n === seq.song.routeBars);
  routeClear.disabled = !seq.song.route.length;
  travelMap.refresh();
}

function setRoam(on: boolean): void {
  seq.song.roam = on;
  listenNow();
  showMapTools();
  persist();
}
roamBtn.addEventListener('click', () => setRoam(!seq.song.roam));
routeClear.addEventListener('click', () => {
  seq.remember();
  seq.song.you = { ...you() };
  seq.song.route = [];
  showMapTools();
  persist();
});

let rendering = false;
const placeName = $('#place-name');
const tripClear = $<HTMLButtonElement>('#trip-clear');
tripClear.addEventListener('click', () => {
  atlas.clearTrip();
  showPlace();
  persist();
});
const travelBtns = [$<HTMLButtonElement>('#travel'), $<HTMLButtonElement>('#world-travel')];
const blendButtons = BLEND_CHOICES.map((n) => {
  const b = button(String(n), 'btn', n ? `the place you leave plays on and fades into the next one over ${n} bar${n > 1 ? 's' : ''}` : 'the next place starts at once, and only the echo of the last one rings out');
  b.dataset.blend = String(n);
  b.addEventListener('click', () => {
    state.blend = n;
    showBlend();
    persist();
  });
  $('#blend').append(b);
  return { b, n };
});
const fadeButtons = FADE_CHOICES.map(({ share, name, help }) => {
  const b = button(name, 'btn', `${name} · ${help}`);
  b.dataset.fade = name;
  b.addEventListener('click', () => {
    state.fade = share;
    showBlend();
    persist();
  });
  $('#fade').append(b);
  return { b, share };
});
function showBlend(): void {
  for (const { b, share } of fadeButtons) {
    b.classList.toggle('active', share === state.fade);
    b.disabled = state.blend === 0;
  }
  for (const { b, n } of blendButtons) b.classList.toggle('active', n === state.blend);
}
showBlend();
const renameBtn = $<HTMLButtonElement>('#place-rename');
const placeList = new PlaceList($('#place-list'), $('#trip-list'), $('#trip-length'), {
  go: (p) => go(p),
  add: (p) => {
    atlas.addStop(p.id);
    showPlace();
    persist();
  },
  remove: (p) => {
    if (atlas.remove(p.id)) go(untitled());
    showPlace();
    persist();
  },
  bars: (i, by) => stay(i, by),
  move: (from, to) => {
    atlas.moveStop(from, to);
    showPlace();
    persist();
  },
  drop: (i) => {
    atlas.dropStop(i);
    showPlace();
    persist();
  },
  visit: (i) => setOut(i),
});

function showPlace(): void {
  const edited = atlas.edited(seq.song);
  placeName.textContent = atlas.heading ? `${atlas.name} → ${atlas.heading.name}` : atlas.name;
  placeName.classList.toggle('edited', edited);
  placeName.title = `you are at ${atlas.name}${atlas.mine ? ' · changes are kept as you make them' : edited ? ' · changed: it is kept under a new name when you leave' : ''}`;
  renameBtn.disabled = !atlas.mine;
  for (const travelBtn of travelBtns) {
    travelBtn.classList.toggle('active', atlas.travelling);
    travelBtn.disabled = !state.trip.length;
    travelBtn.title = atlas.travelling ? 'end the trip and stay here' : 'set out on the trip: play each place for its bars, then travel on, round and round';
  }
  tripClear.disabled = !state.trip.length;
  $<HTMLButtonElement>('#trip-export').disabled = rendering || !state.trip.length;
  const view = { places: atlas.all(), current: state.placeId, heading: atlas.heading?.id ?? null, trip: state.trip, at: atlas.stop, country, world: country(state.world) };
  placeList.update(view);
  world.update(view);
}

function go(place: Place): void {
  atlas.go(place);
  seq.travel();
  showPlace();
}

function arrived(time: number, until: number): Trail {
  walkKeys.clear();
  darken();
  const trail = engine.leave(time, until, state.fade);
  showSong();
  if (until > time) engine.enter(time, until, state.fade);
  persist();
  return trail;
}

function showSong(): void {
  tuneStrips();
  bringIntoView();
  roll.set(seq.loop, state.low);
  loadSound();
  showRange();
  showTransport();
  showLoops();
  showMapTools();
  showLand();
  showPlace();
}

function setOut(from?: number): void {
  atlas.setOut(from);
  seq.travel();
  if (!seq.playing && atlas.travelling) toggle();
  showPlace();
}

for (const travelBtn of travelBtns) {
  travelBtn.addEventListener('click', () => {
    if (atlas.travelling) atlas.end();
    else setOut();
    showPlace();
  });
}
const beside = (by: number): void => {
  const place = atlas.beside(by);
  if (place) go(place);
};
$('#place-prev').addEventListener('click', () => beside(-1));
$('#place-next').addEventListener('click', () => beside(1));
$('#place-new').addEventListener('click', () => go(untitled()));

const placeForm = $<HTMLFormElement>('#place-form');
const placeInput = $<HTMLInputElement>('#place-input');
let naming: (name: string) => void = () => {};
function askName(value: string, then: (name: string) => void): void {
  naming = then;
  placeForm.hidden = false;
  $('#place-actions').hidden = true;
  placeInput.value = value;
  placeInput.select();
}
function closeName(): void {
  placeForm.hidden = true;
  $('#place-actions').hidden = false;
}
placeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const n = placeInput.value.trim().toLowerCase();
  if (n) naming(n);
  closeName();
  showPlace();
  persist();
});
placeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeName();
});
placeInput.addEventListener('blur', () =>
  setTimeout(() => {
    if (document.activeElement !== placeInput) closeName();
  }, 150),
);
$('#place-save').addEventListener('click', () => {
  const { song } = seq;
  const { mine } = atlas;
  askName('', (n) => atlas.keep(n, song, mine));
});
renameBtn.addEventListener('click', () => {
  const { mine } = atlas;
  if (mine) askName(mine.name, (n) => atlas.rename(mine, n));
});

const plain = (s: string): string => slug(s.normalize('NFD').replace(/[^\x20-\x7e]/g, ''));
const slug = (s: string): string => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'roam';

$('#place-export').addEventListener('click', () => {
  const here = country(seq.song.land);
  download(new Blob([JSON.stringify({ roam: 1, name: atlas.name, song: seq.song, ...(typeof here === 'string' ? {} : { theme: here }) })], { type: 'application/json' }), `${slug(atlas.name)}.roam.json`);
});
const placeFile = $<HTMLInputElement>('#place-file');
$('#place-import').addEventListener('click', () => placeFile.click());
placeFile.addEventListener('change', () => {
  const file = placeFile.files?.[0];
  placeFile.value = '';
  if (!file) return;
  void file
    .text()
    .then((text) => {
      const raw: unknown = JSON.parse(text);
      return { place: cleanPlace(raw), theme: raw && typeof raw === 'object' && 'theme' in raw ? cleanOwn(raw.theme) : null };
    })
    .catch(() => ({ place: null, theme: null }))
    .then(({ place, theme }) => {
      if (!place) return alert(`${file.name} is not a place`);
      if (theme && place.song.land === theme.id) {
        const own = welcome(theme, state.themes);
        if (!state.themes.includes(own)) state.themes = [own, ...state.themes];
        place.song.land = own.id;
      }
      go(atlas.add(place.name, place.song));
      persist();
    });
});

const wavBtn = $<HTMLButtonElement>('#wav');
const stemsBtn = $<HTMLButtonElement>('#stems');
async function atOnce<T, R>(jobs: readonly T[], work: (job: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  const queue = [...jobs.entries()];
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) out[next[0]] = await work(next[1], next[0]);
  };
  await Promise.all(Array.from({ length: Math.min(3, Math.ceil(navigator.hardwareConcurrency / 4)) }, worker));
  return out;
}

async function render(from: HTMLButtonElement, stems: boolean): Promise<void> {
  const song = structuredClone(seq.song);
  const base = `${slug(atlas.name)}-${song.bpm}bpm`;
  wavBtn.disabled = stemsBtn.disabled = true;
  from.classList.add('active');
  const label = from.textContent;
  const jobs = stems ? audibleLoops(song) : [null];
  const done = jobs.map(() => 0);
  const work = async (i: number | null, k: number): Promise<void> => {
    const blob = await bounce(song, i, (d) => {
      done[k] = d;
      from.textContent = `${label} ${Math.round((done.reduce((a, b) => a + b, 0) / jobs.length) * 100)}%`;
    });
    done[k] = 1;
    if (blob) download(blob, i === null ? `${base}.wav` : `${base}-${i + 1}-${slug(song.loops[i]?.sound.name ?? '')}.wav`);
  };
  try {
    await atOnce(jobs, work);
  } finally {
    from.textContent = label;
    wavBtn.disabled = stemsBtn.disabled = false;
    from.classList.remove('active');
  }
}
const tripExport = $<HTMLButtonElement>('#trip-export');
async function renderTrip(): Promise<void> {
  const ids = [...new Set(state.trip.map((s) => s.id))];
  const songs = ids.flatMap((id) => {
    const place = atlas.find(id);
    if (!place) return [];
    const song = id === state.placeId ? structuredClone(seq.song) : songOf(place);
    return roundBars(song) ? [{ id, name: place.name, song }] : [];
  });
  if (!songs.length) return;
  const files = songs.map(({ id, name, song }, i) => ({ id, name, song, file: `${String(i + 1).padStart(2, '0')}-${plain(name)}-${song.bpm}bpm.wav` }));
  const seconds = (bars: number, bpm: number): number => Number(((bars * 240) / bpm).toFixed(3));
  const stops = state.trip.flatMap((stop) => {
    const f = files.find((x) => x.id === stop.id);
    if (!f) return [];
    const { bpm, land } = f.song;
    return [{ file: f.file, place: f.name, land: baseOf(country(land)), theme: nameOf(country(land)), bpm, stayBars: stop.bars, staySeconds: seconds(stop.bars, bpm), loopBars: roundBars(f.song), loopSeconds: seconds(roundBars(f.song), bpm) }];
  });
  const plan = { roam: 1, blendBars: state.blend, fadeShare: state.fade, stops };
  const label = tripExport.textContent;
  rendering = true;
  tripExport.disabled = wavBtn.disabled = stemsBtn.disabled = true;
  tripExport.classList.add('active');
  try {
    const done = files.map(() => 0);
    const made = await atOnce(files, async ({ song, file }, i): Promise<Entry[]> => {
      const data = await bounce(song, null, (d) => {
        done[i] = d;
        tripExport.textContent = `${label} ${Math.round((done.reduce((a, b) => a + b, 0) / files.length) * 100)}%`;
      });
      done[i] = 1;
      return data ? [{ name: file, data }] : [];
    });
    const entries = made.flat();
    entries.push({ name: 'trip.json', data: new Blob([JSON.stringify(plan, null, 2)]) });
    download(await zip(entries), 'roam-trip.zip');
  } finally {
    rendering = false;
    tripExport.textContent = label;
    tripExport.classList.remove('active');
    wavBtn.disabled = stemsBtn.disabled = false;
    showPlace();
  }
}
tripExport.addEventListener('click', () => void renderTrip());
wavBtn.addEventListener('click', () => void render(wavBtn, false));
stemsBtn.addEventListener('click', () => void render(stemsBtn, true));

const tapeBtn = $<HTMLButtonElement>('#tape');
async function toggleTape(): Promise<void> {
  if (!tape.running) {
    await doze.wake();
    await tape.start();
  } else {
    const blob = await tape.stop();
    const now = new Date();
    const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes()].map((n) => String(n).padStart(2, '0')).join('-');
    if (blob) download(blob, `roam-${slug(atlas.name)}-${stamp}.wav`);
  }
  tapeBtn.classList.toggle('active', tape.running);
  showTape();
}
function showTape(): void {
  const s = Math.floor(tape.seconds);
  const text = tape.running ? `tape ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'tape';
  if (tapeBtn.textContent !== text) tapeBtn.textContent = text;
}
tapeBtn.addEventListener('click', () => void toggleTape());

const sides = $('#sides');
function showSide(side: Side): void {
  state.side = side;
  for (const b of sides.querySelectorAll<HTMLElement>('[data-side]')) b.classList.toggle('active', b.dataset.side === side);
  $('#places').hidden = side !== 'places';
  $('#browser').hidden = side !== 'sounds';
  $('#themes').hidden = side !== 'themes';
  persist();
}
sides.addEventListener('click', (e) => {
  const side = (e.target as HTMLElement).closest<HTMLElement>('[data-side]')?.dataset.side;
  if (side === 'places' || side === 'sounds' || side === 'themes') showSide(side);
});

let clipboard: SeqNote[] = [];

const views = $('#views');
function showView(v: View): void {
  state.view = v;
  for (const b of views.querySelectorAll<HTMLElement>('[data-view]')) b.classList.toggle('active', b.dataset.view === v);
  $('#roll').hidden = v !== 'roll';
  $('#contour').hidden = v !== 'map';
  $('#tools').hidden = v !== 'roll';
  $('#map-tools').hidden = v !== 'map';
  $('#world').hidden = v !== 'world';
  $('#world-tools').hidden = v !== 'world';
  walkKeys.clear();
  showLand();
  animate();
  persist();
}

const app = $('#app');
function animate(): void {
  const seen = !small.matches || state.panel === 'stage';
  travelMap.setAnimated(seen && state.view === 'map');
  world.setAnimated(seen && state.view === 'world');
}
function showPanel(panel: Panel): void {
  state.panel = panel;
  app.dataset.panel = panel;
  for (const b of views.querySelectorAll<HTMLElement>('[data-panel]')) b.classList.toggle('active', b.dataset.panel === panel);
  animate();
  persist();
}
small.addEventListener('change', animate);
narrow.addEventListener('change', showRange);
views.addEventListener('click', (e) => {
  const v = (e.target as HTMLElement).closest<HTMLElement>('[data-view]')?.dataset.view;
  if (v === 'roll' || v === 'map' || v === 'world') {
    showPanel('stage');
    showView(v);
  }
  const panel = (e.target as HTMLElement).closest<HTMLElement>('[data-panel]')?.dataset.panel;
  if (panel === 'loops' || panel === 'knobs') showPanel(panel);
});

const PACE = 0.3;
const WALKS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0] };
function stroll(seconds: number): void {
  if (!walkKeys.size) return;
  const to = { ...seq.song.you };
  for (const k of walkKeys) {
    const [dx, dy] = WALKS[k] ?? [0, 0];
    to.x = Math.min(0.98, Math.max(0.02, to.x + dx * PACE * seconds));
    to.y = Math.min(0.96, Math.max(0.04, to.y + dy * PACE * seconds));
  }
  seq.song.you = to;
  listenNow();
}

let lastFrame = 0;
function frame(time: number): void {
  stroll(Math.min(0.1, (time - lastFrame) / 1000));
  lastFrame = time;
  if (seq.follow()) {
    showCurrent();
    showLoops();
  }
  roll.setPlayhead(seq.position()?.step ?? null);
  loopList.frame(seq);
  if (tape.running) showTape();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const pressed = new Map<string, number>();
const typing = (e: KeyboardEvent): boolean => (e.target instanceof HTMLInputElement && e.target.type !== 'range') || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
window.addEventListener('keydown', (e) => {
  if (typing(e)) return;
  if (e.metaKey || e.ctrlKey) {
    const k = e.code;
    if (k === 'KeyZ') retrace(!e.shiftKey);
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
  const digit = /^Digit([1-8])$/.exec(e.code);
  if (e.altKey) {
    if (!digit || e.repeat) return;
    onlyLoop(Number(digit[1]) - 1);
    e.preventDefault();
    return;
  }
  const i = CODES.indexOf(e.code);
  if (i >= 0) {
    e.preventDefault();
    if (e.repeat || pressed.has(e.code)) return;
    const note = state.low + i;
    pressed.set(e.code, note);
    play(note, e.shiftKey ? 1 : 0.75);
    return;
  }
  const onMap = state.view === 'map';
  const onRoll = state.view === 'roll';
  if (onMap && WALKS[e.code]) {
    e.preventDefault();
    if (walkKeys.has(e.code)) return;
    if (!walkKeys.size) seq.song.you = { ...you() };
    walkKeys.add(e.code);
    if (!seq.song.roam) setRoam(true);
    return;
  }
  const selected = onRoll && roll.selection.size > 0;
  const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const arrow = arrows[e.code];
  if (arrow && selected) {
    e.preventDefault();
    roll.nudge(arrow[0] * (e.shiftKey ? 4 : 1), arrow[1] * (e.shiftKey ? 12 : 1));
    return;
  }
  if (selected && (e.code === 'Minus' || e.code === 'Equal')) {
    e.preventDefault();
    roll.louder(e.code === 'Equal' ? 0.05 : -0.05);
    return;
  }
  if (e.repeat) return;
  if (digit && e.shiftKey) turnLoop(Number(digit[1]) - 1);
  else if (digit) pickLoop(Number(digit[1]) - 1);
  else if (e.code === 'Space') toggle();
  else if (e.code === 'KeyR') toggleRec();
  else if (e.code === 'KeyM') showView(onMap ? 'roll' : 'map');
  else if (e.code === 'KeyI') showView(state.view === 'world' ? 'roll' : 'world');
  else if (e.code === 'KeyN') setRoam(!seq.song.roam);
  else if (e.code === 'Comma') beside(-1);
  else if (e.code === 'Period') beside(1);
  else if (e.code === 'KeyB' && onMap) setMapTool('walk');
  else if (e.code === 'KeyV' && onMap) setMapTool('route');
  else if (e.code === 'KeyB' && onRoll) setTool('draw');
  else if (e.code === 'KeyV' && onRoll) setTool('lasso');
  else if (e.code === 'KeyC' && onRoll) setTool('erase');
  else if (e.code === 'KeyQ' && onMap) setSnap(!state.snap);
  else if (e.code === 'KeyQ' && onRoll) setTool('dynamics');
  else if (e.code === 'KeyZ') shift(-1);
  else if (e.code === 'KeyX') shift(1);
  else if ((e.code === 'Backspace' || e.code === 'Delete') && selected) roll.deleteSelected();
  else if ((e.code === 'Backspace' || e.code === 'Delete') && onMap) travelMap.dropPoint();
  else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') step(-1);
  else if (e.code === 'ArrowRight' || e.code === 'ArrowDown') step(1);
  else if (e.code === 'Escape' && selected) roll.deselect();
  else if (e.code === 'Escape' && onMap && travelMap.unpick()) showPoint();
  else if (e.code === 'Escape') {
    seq.setRecording(false);
    atlas.end();
    seq.stop();
    sources.clear();
    holdOn = pedal = false;
    sustain();
    engine.panic();
    pressed.clear();
    keyboard.clear();
    showTransport();
    showLoops();
    showPlace();
  } else return;
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (walkKeys.delete(e.code)) persist();
  const note = pressed.get(e.code);
  if (note === undefined) return;
  pressed.delete(e.code);
  stop(note);
});
window.addEventListener('blur', () => {
  walkKeys.clear();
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
volume.addEventListener('change', () => volume.blur());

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

tuneStrips();
loadSound();
showRange();
showTransport();
showLoops();
showMapTools();
showLand();
showPlace();
setTool('draw');
setMapTool('walk');
showSide(state.side);
showPanel(state.panel);
showView(state.view);
window.roam = { engine, seq, roll, state, atlas, tape, sound, you };
