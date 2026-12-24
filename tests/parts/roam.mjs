import assert from 'node:assert/strict';

export default async function roam({ page, step, shot }) {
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

  step('a line is drawn wherever the land crosses its height, and nowhere else');
  const lands = await page.evaluate(async () => {
    const { LANDS } = await import('/src/lands.ts');
    const { Contour } = await import('/src/ui/contour.ts');
    const survey = async (land) => {
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:fixed;width:300px;height:200px';
      document.body.append(canvas);
      const hills = [{ x: 0.3, y: 0.4, height: 1.4, width: 0.42 }, { x: 0.8, y: 0.7, height: 0.5, width: 0.16 }];
      let shaped = 0;
      let painted = 0;
      const read = () => {
        shaped++;
        return { macros: { tone: 0.5, space: 0.5, motion: 0.5, color: 0.5 }, level: 0.2, hills, land };
      };
      const contour = new Contour(canvas, read, () => painted++);
      await new Promise((r) => setTimeout(r, 600));
      contour.setAnimated(false);
      const { field, cols, rows, lines } = contour;
      const at = (x, y) => {
        const [i, j] = [Math.floor(x + 1e-6), Math.floor(y + 1e-6)];
        const [u, v] = [Math.max(0, x - i), Math.max(0, y - j)];
        const h = (a, b) => field[Math.min(rows - 1, b) * cols + Math.min(cols - 1, a)];
        return u > 1e-4 ? h(i, j) * (1 - u) + h(i + 1, j) * u : h(i, j) * (1 - v) + h(i, j + 1) * v;
      };
      let off = 0;
      let missing = 0;
      for (const { height, points, used } of lines) {
        for (let n = 0; n < used; n += 2) off = Math.max(off, Math.abs(at(points[n] / 7, points[n + 1] / 7) - height));
        let crossings = 0;
        const cross = (a, b, edge) => (crossings += a > height !== b > height ? (edge ? 1 : 2) : 0);
        for (let j = 0; j < rows; j++) for (let i = 0; i + 1 < cols; i++) cross(field[j * cols + i], field[j * cols + i + 1], j === 0 || j === rows - 1);
        for (let j = 0; j + 1 < rows; j++) for (let i = 0; i < cols; i++) cross(field[j * cols + i], field[(j + 1) * cols + i], i === 0 || i === cols - 1);
        missing += Math.abs(crossings - used / 2);
      }
      canvas.remove();
      return { land, off, missing, bare: lines.filter((l) => !l.used).length, ends: lines.reduce((sum, l) => sum + l.used / 2, 0), shaped, painted };
    };
    const out = [];
    for (const land of LANDS) out.push(await survey(land));
    return out;
  });
  for (const land of lands) assert.ok(land.ends > 200 && land.missing === 0 && land.off < 0.001, JSON.stringify(land));
  assert.equal(new Set(lands.map((l) => l.ends)).size, lands.length);
  const land = lands[0];
  assert.equal(land.bare, 0);

  step('the land is shaped at most some thirty times a second, and drawn on every frame');
  assert.ok(lands.every((l) => l.shaped > 5 && l.shaped < 25 && l.painted > l.shaped * 1.5), JSON.stringify(lands));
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
  assert.ok((await page.evaluate(() => window.roam.seq.song.route.length)) >= 3);
  const path = () => page.evaluate(() => window.roam.seq.song.route.map((p) => ({ ...p })));
  const drawn = await path();
  const [onx, ony] = await page.evaluate(async () => {
    const { x, y } = (await import('/src/sequencer.ts')).wayOf(window.roam.seq.song)[6];
    return [x, y];
  });
  await page.mouse.move(...to(onx, ony));
  assert.match(await page.getAttribute('#contour', 'title'), /pull it into shape/);
  await page.mouse.down();
  await page.mouse.move(...to(onx + 0.03, 0.6), { steps: 5 });
  await page.mouse.up();
  const pulled = await path();
  const highest = (r) => Math.min(...r.map((p) => p.y));
  assert.ok(Math.abs(highest(pulled) - 0.6) < 0.05 && highest(drawn) > 0.8, `${highest(drawn)} ${highest(pulled)}`);
  assert.ok(pulled.length === drawn.length + 1 && drawn.every((p) => pulled.some((q) => q.x === p.x && q.y === p.y)));
  await page.waitForTimeout(80);
  await shot('path');
  await page.click('#path-undo');
  assert.deepEqual(await path(), drawn);
  await page.click('#route-clear');
  assert.deepEqual(await path(), []);
  await page.keyboard.press('Meta+z');
  assert.deepEqual(await path(), drawn);
  await page.keyboard.press('Meta+Shift+z');
  assert.deepEqual(await path(), []);
  assert.equal(await page.isDisabled('#path-redo'), true);

  step('a path is built point by point: points land on the loops and line up, and come out again');
  const spots = await page.evaluate(() => window.roam.seq.song.loops.map((l) => ({ ...l.spot })));
  await page.mouse.click(...to(spots[1].x + 0.008, spots[1].y + 0.01));
  await page.mouse.click(...to(0.5, 0.9));
  await page.mouse.click(...to(0.8, 0.903));
  const built = await path();
  assert.deepEqual(built[0], spots[1]);
  assert.equal(built.length, 3);
  assert.equal(built[1].y, built[2].y);
  assert.equal(await page.evaluate(() => window.roam.seq.song.round), true);
  const way = () => page.evaluate(async () => (await import('/src/sequencer.ts')).wayOf(window.roam.seq.song).length);
  assert.ok((await way()) > 30);
  await page.waitForTimeout(80);
  await shot('points');
  await page.click('#round');
  assert.equal(await way(), 3);
  await page.keyboard.press('q');
  await page.mouse.click(...to(0.3, 0.907));
  assert.notEqual((await path())[3].y, built[1].y);
  await page.keyboard.press('Backspace');
  assert.deepEqual(await path(), built);
  assert.equal(await page.isDisabled('#point-remove'), true);
  await page.mouse.click(...to(0.5, 0.9), { button: 'right' });
  assert.equal((await path()).length, 2);
  await page.keyboard.press('Meta+z');
  assert.deepEqual(await path(), built);
  await page.keyboard.press('q');

  step('a loop dragged to a new spot comes back with undo');
  await page.keyboard.press('b');
  await page.mouse.move(...to(spots[1].x, spots[1].y));
  await page.mouse.down();
  await page.mouse.move(...to(0.4, 0.5), { steps: 4 });
  await page.mouse.up();
  assert.ok((await page.evaluate(() => window.roam.seq.song.loops[1].spot.x)) > 0.38);
  await page.keyboard.press('Meta+z');
  assert.deepEqual(await page.evaluate(() => ({ ...window.roam.seq.song.loops[1].spot })), spots[1]);

  step('the path is walked round and round while the loops play');
  await page.evaluate((route) => Object.assign(window.roam.seq.song, { route }), drawn);
  const worn = await page.evaluate(async () => {
    const { thin } = await import('/src/walk.ts');
    return [30, 62].map((slow) => {
      const route = thin(Array.from({ length: 300 }, (_, i) => ({ x: 0.5 + 0.4 * Math.sin(i / slow), y: 0.5 + 0.4 * Math.cos(i / (slow + 8)) })));
      return route.length - thin(route).length;
    });
  });
  assert.deepEqual(worn, [0, 0]);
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
