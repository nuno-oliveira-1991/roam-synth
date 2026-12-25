import assert from 'node:assert/strict';

export default async function phone({ page, step, shot }) {
  const ctx = await page.context().browser().newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true, acceptDownloads: true });
  ctx.setDefaultTimeout(10000);
  const errors = [];
  ctx.on('weberror', (e) => errors.push(e.error().message));
  const tab = await ctx.newPage();
  await tab.addInitScript(() => {
    window.lit = 0;
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
    const request = async () => {
      window.lit++;
      return { released: false, release: async () => void window.lit-- };
    };
    Object.defineProperty(navigator, 'wakeLock', { value: { request } });
  });
  await tab.goto(page.url());
  await tab.waitForFunction(() => window.roam);
  const seen = (sel) => tab.locator(sel).isVisible();

  step('a first visit starts at a place, and play sounds at one tap, past the silent switch');
  assert.equal(await tab.evaluate(() => window.roam.state.placeId), 'desert:first light');
  assert.ok(await tab.evaluate(() => window.roam.seq.loop.notes.some((n) => n.note >= window.roam.state.low && n.note < window.roam.state.low + 25)));
  assert.equal(await tab.evaluate(() => navigator.audioSession.type), 'playback');
  await tab.tap('#play');
  await tab.waitForFunction(() => window.roam.seq.playing && window.roam.engine.level() > 0.001);

  step('the screen stays lit while it plays');
  await tab.waitForFunction(() => window.lit === 1);
  await tab.tap('#play');
  await tab.waitForFunction(() => window.lit === 0);

  step('one panel at a time, each control within reach and nothing scrolling sideways');
  const fits = () => tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight);
  assert.ok(await seen('#side'));
  assert.ok(!(await seen('#stage')));
  assert.ok(await fits());
  await shot('phone-loops');
  for (const [size, shape] of [[{ width: 390, height: 700 }, 'tall'], [{ width: 844, height: 340 }, 'wide'], [{ width: 340, height: 560 }, 'small']]) {
    await tab.setViewportSize(size);
    for (const view of ['roll', 'map', 'world']) {
      await tab.tap(`[data-view="${view}"]`);
      assert.ok((await tab.locator('#view').boundingBox()).height > 110, `${view} ${shape}`);
      assert.ok(await seen('#keyboard'));
      assert.ok(await fits(), `${view} ${shape}`);
    }
    await tab.tap('[data-panel="knobs"]');
    assert.ok(await seen('.knob[data-macro="tone"]'));
    assert.ok(await seen('.knob[data-key="oscA"]'));
    assert.ok(!(await seen('.knob[data-key="room"]')));
    assert.ok(await fits(), `knobs ${shape}`);
  }
  await tab.setViewportSize({ width: 390, height: 700 });
  await tab.tap('#groups [data-group="fx"]');
  assert.ok(await seen('.group[data-group="fx"] .knob >> nth=0'));
  assert.ok(!(await seen('.knob[data-key="oscA"]')));

  step('two octaves of keys, under their columns, and a tap adds a note');
  await tab.tap('[data-view="roll"]');
  assert.equal(await tab.locator('.key').count(), 25);
  await tab.evaluate(() => {
    const { seq, roll, state } = window.roam;
    seq.loop.notes = [];
    seq.song.scale = 'all notes';
    seq.loop.bars = 1;
    roll.set(seq.loop, state.low);
  });
  const low = await tab.evaluate(() => window.roam.state.low);
  const key = await tab.locator(`.key[data-note="${low + 12}"]`).boundingBox();
  const grid = await tab.locator('#roll').boundingBox();
  await tab.touchscreen.tap(key.x + key.width / 2, grid.y + (4.5 * grid.height) / 16);
  assert.deepEqual(await tab.evaluate(() => window.roam.seq.loop.notes.map((n) => [n.note, n.step])), [[low + 12, 4]]);

  step('a second finger does not disturb the first');
  const touch = (type, id, x, y) => tab.locator('#roll').dispatchEvent(type, { pointerId: id, pointerType: 'touch', button: 0, clientX: x, clientY: y, bubbles: true });
  await tab.evaluate(() => (document.querySelector('#roll').setPointerCapture = () => {}));
  await touch('pointerdown', 21, grid.x + 30, grid.y + 20);
  await touch('pointerdown', 22, grid.x + 200, grid.y + 90);
  await touch('pointerup', 22, grid.x + 200, grid.y + 90);
  assert.equal(await tab.evaluate(() => window.roam.seq.loop.notes.length), 2);
  await touch('pointerup', 21, grid.x + 30, grid.y + 20);

  step('long loops turn their pages by button, also while they play');
  assert.ok(!(await seen('#page')));
  await tab.locator('[data-bars="16"]').tap();
  await tab.locator('#page-down').tap();
  assert.ok(await tab.locator('#page-down').isDisabled());
  await tab.tap('#play');
  await tab.waitForFunction(() => (window.roam.seq.clock() ?? 0) > 2);
  assert.ok(await tab.locator('#page-down').isDisabled());
  await tab.locator('#page-up').tap();
  assert.ok(await tab.locator('#page-up').isDisabled());
  await tab.tap('#play');

  step('the panel is kept for the next visit');
  await tab.tap('[data-panel="knobs"]');
  await tab.waitForFunction(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').panel === 'knobs');
  await tab.reload();
  await tab.waitForFunction(() => window.roam);
  assert.ok(await seen('#controls'));
  assert.deepEqual(errors, []);
  await ctx.close();
}
