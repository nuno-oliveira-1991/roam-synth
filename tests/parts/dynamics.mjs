import assert from 'node:assert/strict';

export default async function dynamics({ page, step, shot }) {
  const roll = await page.locator('#roll').boundingBox();
  const keys = await Promise.all([60, 62, 64].map((n) => page.locator(`.key[data-note="${n}"]`).boundingBox()));
  const row = roll.height / 16;
  const at = (i) => [keys[i].x + keys[i].width / 2, roll.y + row * (i * 4 + 0.5)];
  const loud = () => page.evaluate(() => window.roam.seq.loop.notes.map((n) => n.velocity));
  const drag = async (i, by) => {
    const [x, y] = at(i);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + by, { steps: 4 });
    await page.mouse.up();
  };
  for (const i of [0, 1, 2]) await page.mouse.click(...at(i));
  assert.deepEqual(await loud(), [0.8, 0.8, 0.8]);

  step('with dynamics a note is dragged down for softer, and only that one changes');
  await page.keyboard.press('q');
  await drag(0, 65);
  assert.deepEqual(await loud(), [0.3, 0.8, 0.8]);
  assert.match((await page.textContent('#where')) ?? '', /30% loud/);
  assert.equal(await page.evaluate(() => window.roam.seq.loop.notes[0].step), 0);

  step('undo and redo take it back and make it again');
  await page.click('#undo');
  assert.deepEqual(await loud(), [0.8, 0.8, 0.8]);
  await page.click('#redo');
  assert.deepEqual(await loud(), [0.3, 0.8, 0.8]);

  step('selected notes change together, keep their limits, and shift makes a crescendo');
  await page.keyboard.press('Meta+a');
  await drag(1, 400);
  assert.deepEqual(await loud(), [0.05, 0.05, 0.05]);
  const [x, y] = at(0);
  await page.mouse.move(x, y + 1);
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(x, y - 100, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const [first, middle, last] = await loud();
  assert.ok(first === 0.05 && middle > 0.3 && middle < 0.6 && last > 0.75, `${first} ${middle} ${last}`);
  await page.keyboard.press('=');
  assert.equal((await loud())[0], 0.1);
  await page.keyboard.press('-');
  assert.equal((await loud())[0], 0.05);
  await shot('dynamics');

  step('⌥-drag does it with any tool, and the next note drawn is as loud');
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await page.keyboard.down('Alt');
  await drag(2, 400);
  await drag(2, -65);
  await page.keyboard.up('Alt');
  assert.equal((await loud())[2], 0.55);
  await page.mouse.click(at(0)[0], roll.y + row * 13.5);
  assert.equal((await loud())[3], 0.55);
}
