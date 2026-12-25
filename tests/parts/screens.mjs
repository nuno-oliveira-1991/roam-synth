import assert from 'node:assert/strict';

export default async function screens({ page, step, shot }) {
  step('a wide screen shows it all, playing, as roll, map and sounds');
  await page.click('.place[data-id="jungle:canopy"] .preset-pick');
  await page.keyboard.press('Space');
  await page.keyboard.press('2');
  await page.waitForFunction(() => (window.roam.seq.clock() ?? 0) > 6);
  await shot('wide');
  for (const id of ['desert:salt road', 'space:low orbit']) await page.click(`.place[data-id="${id}"] .star`);
  await page.keyboard.press('m');
  await page.keyboard.press('n');
  await page.waitForTimeout(500);
  await shot('map');
  await page.click('[data-side="sounds"]');
  await shot('sounds');
  await page.click('[data-side="places"]');

  step('a narrow screen shows one panel at a time and scrolls neither way');
  await page.setViewportSize({ width: 420, height: 900 });
  await page.waitForTimeout(200);
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 420);
  assert.ok((await page.evaluate(() => document.documentElement.scrollHeight)) <= 900);
  for (const panel of ['loops', 'knobs']) {
    await page.click(`[data-panel="${panel}"]`);
    await shot(`narrow-${panel}`);
  }
}
