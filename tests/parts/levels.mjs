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
