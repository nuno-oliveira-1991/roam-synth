import assert from 'node:assert/strict';

export default async function layers({ page, step }) {
  const seq = (fn, arg) => page.evaluate(fn, arg);
  await page.mouse.click(1000, 30);
  await page.waitForFunction(() => window.roam.engine.awake);
  await seq(() => {
    const { seq: s, engine } = window.roam;
    s.song.bpm = 240;
    [48, 60, 64].forEach((note, i) => {
      s.song.loops[i].notes = [0, 4, 8, 12].map((at) => ({ step: at, length: 2, note, velocity: 0.8 }));
      s.song.loops[i].on = i < 2;
    });
    s.song.loops[1].bars = 3;
    window.heard = [];
    const play = engine.playAt.bind(engine);
    engine.playAt = (n, v, start, end, p, g) => {
      window.heard.push({ n, g, start });
      play(n, v, start, end, p, g);
    };
  });
  const heardIn = () => seq(() => [...new Set(window.heard.map((h) => h.g))].sort());

  step('loops that are on play together, each at its own length, and one that is off is silent');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.heard.some((h) => h.g === 0) && window.heard.some((h) => h.g === 1));
  await page.waitForFunction(() => (window.roam.seq.clock() ?? 0) > 20);
  assert.deepEqual(await heardIn(), [0, 1]);
  const together = await seq(() => window.heard.filter((h) => h.g === 0).some((a) => window.heard.some((b) => b.g === 1 && a.start === b.start)));
  assert.equal(together, true);
  const steps = await seq(() => [window.roam.seq.position(0).step, window.roam.seq.position(1).step]);
  assert.ok(steps[0] < 16 && steps[1] >= 16, `loop 1 is at ${steps[0]}, loop 2 at ${steps[1]}`);

  step('shift and a number turns a loop on or off, and it waits for the bar');
  await page.keyboard.press('Shift+Digit3');
  assert.equal(await seq(() => window.roam.seq.song.loops[2].on), true);
  await page.waitForFunction(() => window.heard.some((h) => h.g === 2), null, { timeout: 4000 });
  const late = await seq(() => {
    const all = window.heard;
    const first = all.find((h) => h.g === 2).start;
    const zero = all[0].start;
    return ((first - zero) / window.roam.seq.stepTime) % 16;
  });
  assert.ok(Math.min(late, 16 - late) < 0.01, `it came in ${late} steps after a bar`);
  await page.click('.loop[data-loop="0"] .loop-on');
  await page.waitForFunction(() => !window.roam.seq.sounds(0), null, { timeout: 4000 });
  assert.equal(await page.$eval('.loop[data-loop="0"]', (l) => l.classList.contains('on')), false);

  step('option and a number leaves only that loop on');
  await page.keyboard.press('Alt+Digit1');
  assert.deepEqual(await seq(() => window.roam.seq.song.loops.slice(0, 3).map((l) => l.on)), [true, false, false]);
  await page.keyboard.press('Space');

  step('picking another loop to edit does not change what plays');
  await page.keyboard.press('2');
  assert.deepEqual(await seq(() => [window.roam.seq.song.current, window.roam.seq.song.loops[0].on]), [1, true]);

  step('each loop has its own macros in its own strip');
  await seq(() => {
    window.roam.seq.song.loops[0].sound.macros.tone = 0.5;
  });
  await page.locator('.knob[data-macro="tone"]').focus();
  await page.keyboard.press('Home');
  assert.deepEqual(await seq(() => [0, 1].map((i) => window.roam.engine.strip(i).macros.tone === 0)), [false, true]);

  step('level by the slider and the knob are the same thing, and note keys still play after the slider');
  await page.locator('.loop[data-loop="1"] .loop-level').fill('30');
  assert.equal(await page.getAttribute('.knob[data-mix="level"]', 'aria-valuenow'), '30');
  await page.keyboard.press('a');
  assert.equal(await seq(() => window.roam.seq.song.loops[1].level), 0.3);

  step('chance at 0 silences the notes, and wander stays in the scale');
  const due = await seq(async () => {
    const { dueAt } = await import('/src/sequencer.ts');
    const { inScale } = await import('/src/scales.ts');
    const song = structuredClone(window.roam.seq.song);
    song.scale = 'hijaz';
    const loop = song.loops[0];
    const never = Array.from({ length: 50 }, () => dueAt(song, { ...loop, chance: 0 }, 0).length).reduce((a, b) => a + b);
    const strays = Array.from({ length: 200 }, () => dueAt(song, { ...loop, wander: 1 }, 0)[0].note);
    return { never, inside: strays.every((n) => inScale(n, 0, 'hijaz')), kinds: new Set(strays).size };
  });
  assert.equal(due.never, 0);
  assert.equal(due.inside, true);
  assert.ok(due.kinds > 3);

  step('a scale moves what is played to its nearest note, and the rest of the keyboard is small');
  await page.selectOption('#scale', 'minor five');
  assert.ok((await page.locator('.key.out').count()) > 10);
  await page.keyboard.down('d');
  await page.waitForFunction(() => window.roam.engine.activity().some((a) => a.note === 51));
  assert.deepEqual(await page.$$eval('.key.on', (els) => els.map((e) => e.dataset.note)), ['51']);
  await page.keyboard.up('d');
  assert.equal(await page.locator('.key.on').count(), 0);
}
