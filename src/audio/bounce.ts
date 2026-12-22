import { dueAt, has, STEPS_PER_BAR, stepsOf, youAt, type Song } from '../sequencer.ts';
import { hear } from '../walk.ts';
import { Engine } from './engine.ts';
import { packed, wav } from './wav.ts';

const RATE = 48000;
const LEAD_SECONDS = 14;
const SEAM_SECONDS = 0.5;
const MOST_BARS = 64;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const lcm = (a: number, b: number): number => (a * b) / gcd(a, b);

export function audibleLoops(song: Song): number[] {
  return song.loops.flatMap((l, i) => (has(l) && (l.on || song.chain) ? [i] : []));
}

export function roundBars(song: Song): number {
  const loops = audibleLoops(song).map((i) => song.loops[i]?.bars ?? 1);
  if (!loops.length) return 0;
  if (song.chain) return loops.reduce((a, b) => a + b, 0);
  const all = song.roam && song.route.length > 1 ? [...loops, song.routeBars] : loops;
  return Math.min(MOST_BARS, all.reduce(lcm));
}

function chained(song: Song, step: number): { loop: number; local: number } | null {
  let left = step;
  for (const i of audibleLoops(song)) {
    const loop = song.loops[i];
    if (!loop) continue;
    if (left < stepsOf(loop)) return { loop: i, local: left };
    left -= stepsOf(loop);
  }
  return null;
}

export async function bounce(song: Song, stem: number | null = null, progress: (done: number) => void = () => {}): Promise<Blob | null> {
  const bars = roundBars(song);
  if (!bars) return null;
  const stepTime = 60 / song.bpm / 4;
  const barTime = stepTime * STEPS_PER_BAR;
  const lead = Math.min(bars, Math.ceil(LEAD_SECONDS / barTime));
  const seam = Math.min(SEAM_SECONDS, barTime / 2);
  const total = lead + bars + 1;
  const ctx = new OfflineAudioContext(2, Math.ceil((lead + bars) * barTime * RATE + seam * RATE) + 1, RATE);
  const engine = new Engine(ctx, Infinity);
  engine.setVolume(1);
  const loops = audibleLoops(song).filter((i) => stem === null || stem === i);
  for (const i of loops) {
    const loop = song.loops[i];
    if (!loop) continue;
    engine.load(loop.sound.patch, loop.sound.macros, i);
    engine.strip(i).mix(loop.level, loop.pan);
  }

  const playBar = (bar: number): void => {
    for (let s = 0; s < STEPS_PER_BAR; s++) {
      const time = (bar * STEPS_PER_BAR + s) * stepTime;
      const step = ((bar - lead + bars) % bars) * STEPS_PER_BAR + s;
      if (song.roam) {
        const you = youAt(song, step);
        for (const i of loops) {
          const loop = song.loops[i];
          if (!loop) continue;
          const { near, pan } = hear(you, loop.spot);
          engine.strip(i).hear(near, pan, time, bar === 0 && s === 0 ? 0.001 : stepTime);
        }
      }
      const chain = song.chain ? chained(song, step) : null;
      for (const i of loops) {
        const loop = song.loops[i];
        if (!loop || (song.chain && chain?.loop !== i)) continue;
        for (const due of dueAt(song, loop, song.chain ? (chain?.local ?? 0) : step % stepsOf(loop))) {
          engine.playAt(due.note, due.velocity, time, time + due.length * stepTime - 0.008, loop.sound.patch, i);
        }
      }
    }
  };

  playBar(0);
  for (let bar = 1; bar < total; bar++) {
    const at = bar * barTime - 0.05;
    if ('suspend' in ctx && at * RATE < ctx.length - 256) {
      void ctx.suspend(at).then(() => {
        playBar(bar);
        progress(bar / total);
        return ctx.resume();
      });
    } else if (!('suspend' in ctx)) playBar(bar);
  }
  const audio = await ctx.startRendering();
  const start = Math.round(lead * barTime * RATE);
  const length = Math.round(bars * barTime * RATE);
  const fade = Math.floor(seam * RATE);
  const channels = [0, 1].map((ch) => {
    const all = audio.getChannelData(ch);
    const out = all.slice(start, start + length);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      out[i] = (out[i] ?? 0) * t + (all[start + length + i] ?? 0) * (1 - t);
    }
    return out;
  });
  const data = packed(channels);
  return wav([data], data.byteLength, RATE);
}
