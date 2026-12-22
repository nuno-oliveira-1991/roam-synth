import assert from 'node:assert/strict';

export default async function places({ page, step }) {
  const at = () => page.evaluate(() => window.roam.state.placeId);
  const visit = (name) => page.locator('.place', { hasText: name }).first().locator('.preset-pick').click();
  const count = await page.locator('.place').count();
  await page.mouse.click(1000, 30);

  step('every factory place is in its scale, and its notes fit their loops');
  const wrong = await page.evaluate(async () => {
    const { PLACES } = await import('/src/places.ts');
    const { inScale } = await import('/src/scales.ts');
    return PLACES.flatMap(({ name, song }) => song.loops.flatMap((l, i) => l.notes.filter((n) => !inScale(n.note, song.root, song.scale) || n.step + n.length > l.bars * 16).map((n) => `${name} loop ${i + 1} step ${n.step}`)));
  });
  assert.deepEqual(wrong, []);

  step('a place brings its loops, tempo and scale, and every control still explains itself');
  await visit('salt road');
  assert.equal(await page.textContent('#place-name'), 'salt road');
  assert.equal(await page.inputValue('#bpm'), '84');
  assert.equal(await page.inputValue('#scale'), 'byzantine');
  assert.ok((await page.locator('.loop.on').count()) >= 5);
  await page.locator('.place').first().locator('.star').click();
  const untitled = await page.$$eval('button, .knob, input, select, canvas#contour', (els) => els.filter((e) => !e.title && !e.closest('[title]')).map((e) => e.outerHTML.slice(0, 80)));
  assert.deepEqual(untitled, []);
  await page.locator('.stop .remove').click();

  step('leaving a factory place as it was keeps nothing');
  await visit('canopy');
  assert.equal(await page.locator('.place').count(), count);

  step('leaving a changed place keeps it under a new name, and the factory place is as before');
  await page.keyboard.press('1');
  await page.evaluate(() => (window.before = window.roam.seq.loop.notes.length));
  await page.keyboard.press('Meta+a');
  await page.keyboard.press('Backspace');
  await page.waitForFunction(() => document.querySelector('#place-name')?.classList.contains('edited'));
  await visit('low orbit');
  assert.equal(await page.locator('.place').count(), count + 1);
  assert.equal(await page.locator('.place').first().locator('.preset-name').textContent(), 'canopy 2');
  await page.locator('.place[data-id="jungle:canopy"] .preset-pick').click();
  assert.equal(await page.evaluate(() => window.roam.seq.song.loops[0].notes.length === window.before), true);
  await page.keyboard.press('Meta+z');
  assert.equal(await page.evaluate(() => window.roam.seq.song.loops[0].notes.length === window.before), true);

  step('save as makes a place that keeps its changes by itself, also over a reload');
  await page.click('#place-save');
  await page.fill('#place-input', 'My Oasis');
  await page.press('#place-input', 'Enter');
  assert.equal(await page.textContent('#place-name'), 'my oasis');
  await page.fill('#bpm', '77');
  await page.press('#bpm', 'Enter');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').places?.some((p) => p.name === 'my oasis' && p.song.bpm === 77));
  await page.reload();
  await page.waitForFunction(() => window.roam);
  assert.equal(await page.textContent('#place-name'), 'my oasis');
  await visit('low orbit');
  await visit('my oasis');
  assert.equal(await page.inputValue('#bpm'), '77');
  assert.equal(await page.locator('.place').count(), count + 2);

  step('rename, export, import and delete');
  await page.click('#place-rename');
  await page.fill('#place-input', 'far oasis');
  await page.press('#place-input', 'Enter');
  assert.equal(await page.textContent('#place-name'), 'far oasis');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#place-export')]);
  assert.equal(file.suggestedFilename(), 'far-oasis.roam.json');
  await page.setInputFiles('#place-file', await file.path().then(async (p) => ({ name: 'far-oasis.roam.json', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(p) })));
  await page.waitForFunction(() => document.querySelector('#place-name')?.textContent === 'far oasis 2');
  assert.equal(await page.inputValue('#bpm'), '77');
  page.on('dialog', (d) => d.accept());
  await page.locator('.place.current .remove').click();
  await page.waitForFunction(() => window.roam.state.placeId === '');
  assert.equal(await page.locator('.place').count(), count + 2);

  step('hopping between silent places leaves no strips behind');
  await page.keyboard.press('Escape');
  for (let i = 0; i < 6; i++) await page.keyboard.press('.');
  assert.equal(await page.evaluate(() => window.roam.engine.leaving.length), 0);

  step('while playing, the next place waits for the bar, and the old one rings out');
  await visit('far station');
  await page.fill('#bpm', '240');
  await page.press('#bpm', 'Enter');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => (window.roam.seq.clock() ?? 0) > 2);
  await page.keyboard.press('.');
  assert.match(await page.textContent('#place-name'), /→ tide cave/);
  assert.equal(await at(), 'space:far station');
  await page.waitForFunction(() => window.roam.state.placeId === 'water:tide cave', null, { timeout: 4000 });
  assert.equal(await page.evaluate(() => window.roam.seq.playing && window.roam.engine.leaving.length > 0), true);
  assert.equal(await page.inputValue('#bpm'), '56');
  await page.keyboard.press('Space');

  step('a trip plays its places in order and comes round');
  await page.keyboard.press('Escape');
  for (const id of ['space:low orbit', 'desert:mirage']) await page.click(`.place[data-id="${id}"] .star`);
  await page.locator('.stop').first().locator('.stop-bars').click();
  assert.deepEqual(await page.evaluate(() => window.roam.state.trip.map((s) => s.bars)), [16, 8]);
  await page.evaluate(() => {
    for (const s of window.roam.state.trip) s.bars = 1;
  });
  await page.click('#travel');
  await page.waitForFunction(() => window.roam.state.placeId === 'space:low orbit');
  assert.equal(await page.evaluate(() => window.roam.seq.playing), true);
  const hurry = () => page.evaluate(() => (window.roam.seq.song.bpm = 240));
  await hurry();
  await page.waitForFunction(() => window.roam.state.placeId === 'desert:mirage', null, { timeout: 8000 });
  await hurry();
  await page.waitForFunction(() => window.roam.state.placeId === 'space:low orbit', null, { timeout: 8000 });
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.roam.atlas.travelling || window.roam.seq.playing), false);

  step('a save from before places still loads, with only its current loop on');
  await page.goto('about:blank');
  await page.goBack();
  await page.waitForFunction(() => window.roam);
  const old = await page.evaluate(async () => {
    const { cleanSong } = await import('/src/sequencer.ts');
    const { FIRST } = await import('/src/store.ts');
    const note = { step: 0, note: 60, length: 1, velocity: 0.8 };
    const song = cleanSong({ bpm: 90, current: 1, loops: [{ bars: 1, notes: [note] }, { bars: 2, notes: [note] }] }, FIRST);
    return song.loops.slice(0, 3).map((l) => [l.on, l.level, l.chance]);
  });
  assert.deepEqual(old, [[false, 0.7, 1], [true, 0.7, 1], [true, 0.7, 1]]);
}
