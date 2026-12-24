import assert from 'node:assert/strict';

export default async function long({ page, step, shot }) {
  const notes = () => page.evaluate(() => window.roam.seq.loop.notes.map((n) => ({ ...n })));
  const top = () => page.evaluate(() => window.roam.roll.top);
  await page.mouse.click(1000, 30);
  const box = await page.locator('#roll').boundingBox();
  const row = box.height / 128;
  const key = await page.locator('.key[data-note="60"]').boundingBox();
  const x = key.x + key.width / 2;
  const at = (shown) => box.y + (shown + 0.5) * row;

  step('a loop can be 32 bars long, and the roll scrolls through it');
  await page.click('#bars [data-bars="32"]');
  await page.mouse.move(x, at(8));
  await page.mouse.wheel(0, 100000);
  await page.waitForFunction(() => window.roam.roll.top === 32 * 16 - 128);

  step('notes are drawn, moved and lassoed where the scrolled roll shows them');
  await page.mouse.click(x, at(8));
  const [drawn] = await notes();
  assert.deepEqual([drawn.step, drawn.note], [392, 60]);
  assert.match(await page.textContent('#where'), /c4 · 25\.3\.1/);
  await page.keyboard.press('v');
  await page.mouse.move(x - 30, at(0));
  await page.mouse.down();
  for (const [dx, s] of [[30, 0], [30, 20], [-30, 20]]) await page.mouse.move(x + dx, at(s));
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.roam.roll.selection.size), 1);
  await page.keyboard.press('ArrowDown');
  assert.equal((await notes())[0].step, 393);
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await shot('long');

  step('far notes are kept over a reload, and a shorter loop shows from its start');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').song?.loops[0].notes[0]?.step === 393);
  await page.reload();
  await page.waitForFunction(() => window.roam);
  assert.deepEqual([(await notes())[0].step, await page.evaluate(() => window.roam.seq.loop.bars)], [393, 32]);

  step('while it plays the roll turns the page, unless the pointer is on it');
  await page.evaluate(() => {
    const { seq } = window.roam;
    seq.song.bpm = 2400;
    seq.loop.notes = [{ step: 0, note: 60, length: 1, velocity: 0.5 }];
  });
  await page.mouse.move(1000, 30);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.roam.roll.top === 128);
  await page.mouse.move(x, at(8));
  const held = await top();
  await page.waitForFunction((t) => (window.roam.seq.position()?.step ?? 0) > t + 140, held);
  assert.equal(await top(), held);
  await page.keyboard.press('Space');
  await page.click('#bars [data-bars="4"]');
  assert.equal(await top(), 0);
}
