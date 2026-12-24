import assert from 'node:assert/strict';

export default async function levels({ page, step }) {
  step('every factory preset sounds and stays below clipping');
  const peaks = await page.evaluate(async () => {
    const { FACTORY } = await import('/src/audio/presets.ts');
    const { Engine } = await import('/src/audio/engine.ts');
    const out = {};
    const queue = [...FACTORY];
    const work = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const ctx = new OfflineAudioContext(2, 44100 * 1.2, 44100);
        const engine = new Engine(ctx);
        engine.load(p.patch, p.macros);
        for (const n of [48, 55, 64]) engine.noteOn(n, 1);
        const audio = await ctx.startRendering();
        out[p.name] = Number(audio.getChannelData(0).reduce((a, b) => Math.max(a, Math.abs(b)), 0).toFixed(3));
      }
    };
    await Promise.all([work(), work()]);
    return out;
  });
  for (const [name, peak] of Object.entries(peaks)) assert.ok(peak > 0.02 && peak < 0.99, `${name} peaks at ${peak}`);

  step('a wide sound is doubled left and right, as loud as a narrow one, and every wave is as loud as the others');
  const sides = await page.evaluate(async () => {
    const { Engine } = await import('/src/audio/engine.ts');
    const { BASE, WAVES } = await import('/src/audio/patch.ts');
    const RATE = 44100;
    const render = async (changes) => {
      const ctx = new OfflineAudioContext(2, RATE, RATE);
      const engine = new Engine(ctx);
      const patch = { ...BASE, noise: 0, drift: 0, sub: 0, mix: 0, detune: 30, sustain: 1, cutoff: 12000, gain: 0.3, ...changes };
      engine.load(patch, { tone: 0.5, space: 0, motion: 0, color: 0.5 });
      engine.playAt(57, 0.8, 0.05, 0.95, patch, 0);
      const audio = await ctx.startRendering();
      const [l, r] = [audio.getChannelData(0), audio.getChannelData(1)];
      const loud = (f) => Math.sqrt(l.reduce((sum, v, i) => sum + f(v, r[i]) ** 2, 0) / l.length);
      return { apart: loud((a, b) => a - b), level: loud((a, b) => Math.hypot(a, b)) };
    };
    const waves = {};
    for (const oscA of WAVES) waves[oscA] = (await render({ oscA })).level;
    return { narrow: await render({ wide: 0 }), wide: await render({ wide: 1 }), waves };
  });
  assert.ok(sides.wide.apart > sides.narrow.apart * 2 && sides.wide.level < sides.narrow.level * 1.5 && sides.wide.level > sides.narrow.level * 0.66, JSON.stringify(sides));
  const waves = Object.values(sides.waves);
  assert.ok(Math.max(...waves) < Math.min(...waves) * 2.6, JSON.stringify(sides.waves));

  step('a note fades the same where the browser cannot hold a level by itself, also when it is let go as it rises');
  const fades = await page.evaluate(async () => {
    const { Engine } = await import('/src/audio/engine.ts');
    const { BASE } = await import('/src/audio/patch.ts');
    const RATE = 44100;
    const patch = { ...BASE, noise: 0, drift: 0, attack: 0.4, decay: 0.6, sustain: 0.5, release: 1 };
    const render = async (end) => {
      const ctx = new OfflineAudioContext(1, RATE * 1.6, RATE);
      const engine = new Engine(ctx);
      engine.load(patch, { tone: 0.5, space: 0, motion: 0, color: 0 });
      engine.playAt(60, 0.8, 0.1, end, patch, 0);
      const data = (await ctx.startRendering()).getChannelData(0);
      return Array.from({ length: 15 }, (_, i) => Math.sqrt(data.slice(i * 0.1 * RATE, (i + 1) * 0.1 * RATE).reduce((sum, v) => sum + v * v, 0) / (0.1 * RATE)));
    };
    const ends = [0.3, 0.5, 0.9];
    const own = AudioParam.prototype.cancelAndHoldAtTime;
    const by = [];
    for (const end of ends) by.push(await render(end));
    delete AudioParam.prototype.cancelAndHoldAtTime;
    const without = [];
    for (const end of ends) without.push(await render(end));
    AudioParam.prototype.cancelAndHoldAtTime = own;
    return ends.map((end, k) => ({ end, loudest: Math.max(...by[k]), apart: Math.max(...by[k].map((v, i) => Math.abs(v - without[k][i]))) }));
  });
  for (const { end, loudest, apart } of fades) assert.ok(loudest > 0.02 && apart < loudest / 50, `let go at ${end}s it is ${apart} apart, of ${loudest}`);

  step('a full place with every loop on stays below clipping');
  const mix = await page.evaluate(async () => {
    const { PLACES } = await import('/src/places.ts');
    const { bounce } = await import('/src/audio/bounce.ts');
    const { songOf } = await import('/src/atlas.ts');
    const song = songOf(PLACES.find((p) => p.name === 'canopy'));
    song.bpm = 140;
    for (const l of song.loops) {
      l.on = true;
      l.bars = Math.min(2, l.bars);
      l.notes = l.notes.map((n) => ({ ...n, step: n.step % (l.bars * 16) }));
    }
    const v = new DataView(await (await bounce(song)).arrayBuffer());
    let peak = 0;
    for (let i = 44; i + 2 < v.byteLength; i += 3) peak = Math.max(peak, Math.abs((v.getInt8(i + 2) << 16) | (v.getUint8(i + 1) << 8) | v.getUint8(i)) / 8388607);
    return peak;
  });
  assert.ok(mix > 0.2 && mix < 0.99, `it peaks at ${mix}`);
}
