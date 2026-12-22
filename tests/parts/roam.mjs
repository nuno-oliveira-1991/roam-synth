import assert from 'node:assert/strict';

export default async function roam({ page, step }) {
  await page.click('.place[data-id="desert:first light"] .preset-pick');
  const near = (i) => page.evaluate((k) => window.roam.engine.strip(k).near, i);

  step('the map draws lines');
  await page.keyboard.press('m');
  await page.waitForTimeout(100);
  const inked = await page.$eval('#contour', (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n / (d.length / 4);
  });
  assert.ok(inked > 0.01, `the canvas has lines (${inked})`);
  const box = await page.locator('#contour').boundingBox();
  const to = (x, y) => [box.x + x * box.width, box.y + y * box.height];

  step('walking on the map turns roam on, and what is near is louder than what is far');
  assert.equal(await near(1), 1);
  await page.click('#route-clear');
  await page.mouse.click(...to(0.2, 0.4));
  assert.equal(await page.evaluate(() => window.roam.seq.song.roam), true);
  assert.ok((await near(1)) > 0.8 && (await near(4)) < 0.1, `wind ${await near(1)}, tide ${await near(4)}`);
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.roam.seq.song.you.x > 0.4, null, { timeout: 5000 });
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('n');
  assert.equal(await near(4), 1);

  step('a loop is dragged to a new spot, clicked to edit it, shift-clicked on or off');
  await page.mouse.move(...to(0.68, 0.3));
  assert.match(await page.getAttribute('#contour', 'title'), /loop 3 · clay flute/);
  await page.mouse.down();
  await page.mouse.move(...to(0.9, 0.2), { steps: 4 });
  await page.mouse.up();
  assert.ok((await page.evaluate(() => window.roam.seq.song.loops[2].spot.x)) > 0.85);
  await page.mouse.click(...to(0.9, 0.2));
  assert.equal(await page.evaluate(() => window.roam.seq.song.current), 2);
  await page.keyboard.down('Shift');
  await page.mouse.click(...to(0.9, 0.2));
  await page.keyboard.up('Shift');
  assert.equal(await page.evaluate(() => window.roam.seq.song.loops[2].on), false);

  step('a drawn route is walked in time while the loops play');
  await page.keyboard.press('v');
  await page.mouse.move(...to(0.1, 0.9));
  await page.mouse.down();
  await page.mouse.move(...to(0.5, 0.85), { steps: 8 });
  await page.mouse.move(...to(0.92, 0.9), { steps: 8 });
  await page.mouse.up();
  assert.ok((await page.evaluate(() => window.roam.seq.song.route.length)) > 5);
  await page.locator('#route-bars .btn').first().click();
  await page.evaluate(() => (window.roam.seq.song.bpm = 200));
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.roam.you().x > 0.6, null, { timeout: 6000 });
  assert.ok((await near(1)) < 0.2);
  await page.waitForFunction(() => window.roam.you().x < 0.4, null, { timeout: 6000 });
  await page.keyboard.press('Space');
  await page.keyboard.press('m');
  assert.equal(await page.isVisible('#roll'), true);
}
