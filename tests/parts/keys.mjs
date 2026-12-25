import assert from 'node:assert/strict';

export default async function keys({ page, step, shot }) {
  step('the first preset is on the first loop, and every control explains itself on hover');
  assert.equal(await page.textContent('#preset-name'), 'amber keys');
  const untitled = await page.$$eval('button, .knob, input', (els) => els.filter((e) => !e.title && !e.closest('[title]')).map((e) => e.outerHTML.slice(0, 60)));
  assert.deepEqual(untitled, []);
  assert.equal(await page.locator('.hint, #wake').count(), 0);

  step('a click wakes the sound');
  await page.mouse.click(1000, 30);
  await page.waitForFunction(() => window.roam.engine.awake);

  step('a chord from the computer keys sounds and lights three dots');
  await page.keyboard.down('a');
  await page.keyboard.down('d');
  await page.keyboard.down('g');
  await page.waitForFunction(() => window.roam.engine.sounding === 3);
  assert.equal(await page.locator('.key.on').count(), 3);
  const level = await page.evaluate(async () => {
    const a = window.roam.engine.analyser;
    const buf = new Float32Array(a.fftSize);
    let peak = 0;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 25));
      a.getFloatTimeDomainData(buf);
      for (const s of buf) peak = Math.max(peak, Math.abs(s));
    }
    return peak;
  });
  assert.ok(level > 0.01, `the chord is heard (peak ${level})`);
  await shot('playing');
  await page.keyboard.up('a');
  await page.keyboard.up('d');
  await page.keyboard.up('g');
  assert.equal(await page.locator('.key.on').count(), 0);
  await page.waitForFunction(() => window.roam.engine.sounding === 0, null, { timeout: 5000 });

  step('a dot plays with the mouse, and a glide moves to the next note');
  const keys = page.locator('.key.white');
  const k0 = await keys.nth(0).boundingBox();
  const k1 = await keys.nth(1).boundingBox();
  await page.mouse.move(k0.x + k0.width / 2, k0.y + k0.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => window.roam.engine.activity().some((a) => a.note === 48));
  await page.mouse.move(k1.x + k1.width / 2, k1.y + k1.height / 2, { steps: 4 });
  assert.deepEqual(await page.$$eval('.key.on', (els) => els.map((e) => e.dataset.note)), ['50']);
  await page.mouse.up();
  assert.equal(await page.locator('.key.on').count(), 0);

  step('z and x move the keyboard an octave');
  await page.keyboard.press('x');
  assert.equal(await page.textContent('#octave'), 'c4');
  await page.keyboard.press('z');
  assert.equal(await page.textContent('#octave'), 'c3');

  step('esc in the tempo field puts the tempo back, and enter keeps the new one');
  const tempo = async (typed, key) => {
    await page.click('#bpm');
    await page.keyboard.press('Meta+a');
    await page.keyboard.type(typed);
    await page.keyboard.press(key);
    return [await page.inputValue('#bpm'), await page.evaluate(() => window.roam.seq.song.bpm)];
  };
  assert.deepEqual(await tempo('200', 'Escape'), ['96', 96]);
  assert.deepEqual(await tempo('120', 'Enter'), ['120', 120]);

  step('dragging the tone knob up raises tone and marks the sound changed; double-click returns it');
  const before = await page.evaluate(() => window.roam.sound().macros.tone);
  const tone = await page.locator('.knob[data-macro="tone"] svg').boundingBox();
  await page.$eval('#search', (el) => el.blur());
  await page.mouse.move(tone.x + tone.width / 2, tone.y + tone.height / 2);
  await page.mouse.down();
  await page.mouse.move(tone.x + tone.width / 2, tone.y + tone.height / 2 - 40, { steps: 5 });
  await page.mouse.up();
  const after = await page.evaluate(() => window.roam.sound().macros.tone);
  assert.ok(after > before + 0.15, `tone went from ${before} to ${after}`);
  const edited = () => page.$eval('#preset-name', (el) => el.classList.contains('edited'));
  assert.equal(await edited(), true);
  assert.equal(await page.textContent('.loop[data-loop="0"] .loop-sound'), 'amber keys*');
  await page.dblclick('.knob[data-macro="tone"]');
  assert.equal(await page.evaluate(() => window.roam.sound().macros.tone), before);
  assert.equal(await edited(), false);
  assert.equal(await page.textContent('.loop[data-loop="0"] .loop-sound'), 'amber keys');

  await page.click('[data-side="sounds"]');

  step('a preset from the list loads its knobs; arrows step through the list');
  await page.fill('#search', 'fog');
  assert.equal(await page.locator('#presets .preset').count(), 1);
  await page.click('#presets .preset-pick');
  assert.equal(await page.textContent('#preset-name'), 'fog bank');
  assert.equal(await page.getAttribute('.knob[data-macro="space"]', 'aria-valuenow'), '75');
  await page.fill('#search', '');
  await page.$eval('#search', (el) => el.blur());
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.textContent('#preset-name'), 'slow tide');

  step('a starred preset is under ★');
  await page.click('#presets .preset.current .star');
  await page.click('.chip[data-filter="starred"]');
  assert.deepEqual(await page.$$eval('#presets .preset-name', (els) => els.map((e) => e.textContent)), ['slow tide']);
  await page.click('.chip[data-filter="all"]');

  step('every setting has a knob; turning one changes the patch, reaches a held note and marks the preset edited');
  assert.equal(await page.locator('#deck .knob').count(), 33);
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.roam.engine.sounding === 1);
  const heldCutoff = () => page.evaluate(() => window.roam.engine.voices[0].filter.frequency.value);
  const openCutoff = await heldCutoff();
  const cutoff = await page.locator('.knob[data-key="cutoff"] svg').boundingBox();
  await page.mouse.move(cutoff.x + cutoff.width / 2, cutoff.y + cutoff.height / 2);
  await page.mouse.down();
  await page.mouse.move(cutoff.x + cutoff.width / 2, cutoff.y + cutoff.height / 2 + 400, { steps: 6 });
  await page.mouse.up();
  assert.ok((await page.evaluate(() => window.roam.sound().patch.cutoff)) < 300);
  await page.waitForTimeout(200);
  const closedCutoff = await heldCutoff();
  assert.ok(closedCutoff < openCutoff / 3, `the held note's filter went from ${openCutoff} to ${closedCutoff}`);
  await page.keyboard.up('a');
  assert.equal(await page.getAttribute('#preset-name', 'class'), 'edited');
  const filterType = await page.locator('.knob[data-key="filterType"]');
  await filterType.focus();
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => window.roam.sound().patch.filterType), 'bandpass');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => window.roam.sound().patch.filterType), 'lowpass');
  await page.$eval('.knob[data-key="filterType"]', (el) => el.blur());

  step('a double-click brings every setting of every preset back exactly');
  const off = await page.evaluate(async () => {
    const { FACTORY } = await import('/src/audio/presets.ts');
    const { Deck } = await import('/src/ui/deck.ts');
    const root = document.createElement('div');
    let now = FACTORY[0].patch;
    const deck = new Deck(root, document.createElement('div'), now, (patch) => (now = patch));
    const knobs = [...root.querySelectorAll('.knob')];
    return FACTORY.flatMap(({ name, patch }) => {
      now = patch;
      deck.set(patch, patch);
      for (const knob of knobs) {
        for (const key of ['Home', 'End']) knob.dispatchEvent(new KeyboardEvent('keydown', { key }));
        knob.dispatchEvent(new MouseEvent('dblclick'));
      }
      return Object.keys(patch).flatMap((k) => (now[k] === patch[k] ? [] : [`${name} ${k} ${patch[k]} came back as ${now[k]}`]));
    });
  });
  assert.deepEqual(off, []);

  step('save as keeps the sound under mine, and it is there after a reload');
  await page.click('#save');
  await page.fill('#save-name', 'Low Fog');
  await page.press('#save-name', 'Enter');
  assert.equal(await page.textContent('#preset-name'), 'low fog');
  await page.waitForFunction(() => (localStorage.getItem('roam:v1') ?? '').includes('low fog'));
  await page.reload();
  await page.waitForFunction(() => window.roam);
  assert.equal(await page.textContent('#preset-name'), 'low fog');
  assert.ok((await page.evaluate(() => window.roam.sound().patch.cutoff)) < 300);
  await page.click('.chip[data-filter="user"]');
  assert.deepEqual(await page.$$eval('#presets .preset-name', (els) => els.map((e) => e.textContent)), ['low fog']);
  await page.click('.chip[data-filter="all"]');
}
