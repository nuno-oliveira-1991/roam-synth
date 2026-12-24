import type { Wave } from './patch.ts';

type Plain = Extract<Wave, OscillatorType>;

export type Rich = Exclude<Wave, Plain>;

const HARMONICS = 40;

const LOUDNESS = 0.42;

const harmonics = (level: (h: number) => number): number[] => Array.from({ length: HARMONICS }, (_, i) => level(i + 1));

const only = (levels: Record<number, number>): number[] => harmonics((h) => levels[h] ?? 0);

const PARTIALS: Record<Rich, number[]> = {
  reed: harmonics((h) => ((h % 2 ? 1 : 0.4) / h ** 0.75) * Math.exp(-h / 14)),
  string: harmonics((h) => ((1 + 0.65 * Math.sin(h * 1.7)) / h) * Math.exp(-h / 26)),
  choir: only({ 1: 1, 2: 0.62, 3: 0.3, 4: 0.46, 5: 0.38, 6: 0.14, 7: 0.05, 8: 0.1, 9: 0.12, 10: 0.07, 13: 0.03 }),
  glass: only({ 1: 1, 3: 0.16, 6: 0.3, 11: 0.15, 17: 0.08, 25: 0.03 }),
  organ: only({ 1: 1, 2: 0.7, 3: 0.4, 4: 0.5, 6: 0.2, 8: 0.28, 12: 0.08, 16: 0.1 }),
  pulse: harmonics((h) => Math.sin(Math.PI * h * 0.14) / h),
};

const made = new WeakMap<BaseAudioContext, Map<Rich, PeriodicWave>>();

const plain = (wave: Wave): wave is Plain => !(wave in PARTIALS);

function shape(ctx: BaseAudioContext, wave: Rich): PeriodicWave {
  const known = made.get(ctx) ?? new Map<Rich, PeriodicWave>();
  made.set(ctx, known);
  const there = known.get(wave);
  if (there) return there;
  const partials = PARTIALS[wave];
  const scale = LOUDNESS / Math.sqrt(partials.reduce((sum, v) => sum + v * v, 0) / 2);
  const periodic = ctx.createPeriodicWave(new Float32Array(HARMONICS + 1), Float32Array.from([0, ...partials.map((v) => v * scale)]), { disableNormalization: true });
  known.set(wave, periodic);
  return periodic;
}

export function setWave(osc: OscillatorNode, wave: Wave): void {
  if (plain(wave)) osc.type = wave;
  else osc.setPeriodicWave(shape(osc.context, wave));
}
