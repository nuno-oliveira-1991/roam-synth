import assert from 'node:assert/strict';

export default async function world({ page, step, shot }) {
  const trip = () => page.evaluate(() => window.roam.state.trip.map((s) => s.id));
  await page.mouse.click(1000, 30);
  await page.keyboard.press('i');
  assert.equal(await page.isVisible('#world'), true);
  const box = await page.locator('#world').boundingBox();
  const site = (id) =>
    page.evaluate(async (wanted) => {
      const { sitesOf } = await import('/src/world.ts');
      const { x, y } = sitesOf(window.roam.atlas.all(), () => 'plain').find((s) => s.place.id === wanted);
      return { x, y };
    }, id).then(({ x, y }) => [box.x + x * box.width, box.y + y * box.height]);

  step('a line drawn through places makes a trip of them, in order');
  const ids = ['desert:first light', 'desert:salt road', 'jungle:night rain', 'water:tide cave'];
  await page.mouse.move(...(await site(ids[0])));
  await page.mouse.down();
  for (const id of ids.slice(1)) await page.mouse.move(...(await site(id)), { steps: 3 });
  await page.mouse.up();
  assert.deepEqual(await trip(), ids);
  assert.equal(await page.locator('#trip-list .stop').count(), 4);

  step('another line goes on from there, and a drag over open country adds nothing');
  await page.mouse.move(...(await site('space:low orbit')));
  await page.mouse.down();
  await page.mouse.move(...(await site('space:far station')), { steps: 2 });
  await page.mouse.up();
  assert.deepEqual(await trip(), [...ids, 'space:low orbit', 'space:far station']);
  await page.mouse.move(box.x + box.width * 0.97, box.y + box.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.97, box.y + box.height * 0.55, { steps: 3 });
  await page.mouse.up();
  assert.equal((await trip()).length, 6);

  step('a click travels there, and the trip is kept over a reload');
  await page.mouse.click(...(await site('jungle:canopy')));
  assert.equal(await page.evaluate(() => window.roam.state.placeId), 'jungle:canopy');
  assert.equal((await trip()).length, 6);
  await page.waitForTimeout(150);
  await shot('world');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').trip?.length === 6);
  await page.reload();
  await page.waitForFunction(() => window.roam);
  assert.equal(await page.isVisible('#world'), true);
  assert.equal((await trip()).length, 6);

  step('the line of the trip is dragged onto a place to add it there, or to move a stop');
  const bend = async (id) => {
    const was = await trip();
    const [a, b] = [await site(was[2]), await site(was[3])];
    await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    assert.match(await page.getAttribute('#world', 'title'), /drag the line/);
    await page.mouse.down();
    await page.mouse.move(...(await site(id)), { steps: 4 });
    await page.waitForTimeout(60);
    await shot('bend');
    await page.mouse.up();
  };
  await bend('ancient:last ember');
  assert.deepEqual(await trip(), [...ids.slice(0, 3), 'ancient:last ember', ids[3], 'space:low orbit', 'space:far station']);
  await bend('space:far station');
  assert.deepEqual(await trip(), [...ids.slice(0, 3), 'space:far station', 'ancient:last ember', ids[3], 'space:low orbit']);
  await page.evaluate((list) => {
    window.roam.state.trip = list.map((id) => ({ id, bars: 8 }));
  }, [...ids, 'space:low orbit', 'space:far station']);

  step('travelling blends: the old place plays on and fades out while the new one fades in, and a trip shows how far it is');
  await page.click('#world-tools [data-blend="1"]');
  await page.evaluate(() => {
    const { engine, seq } = window.roam;
    window.trails = [];
    const leave = engine.leave.bind(engine);
    engine.leave = (at, until) => {
      const strips = [...engine.strips.values()];
      const play = leave(at, until);
      return (...args) => {
        window.trails.push({ start: args[2], at, until, out: strips[0].fader.gain.value, in: engine.strip(0).fader.gain.value });
        play(...args);
      };
    };
    seq.song.bpm = 200;
  });
  await page.keyboard.press('Space');
  await page.mouse.click(...(await site('water:tide cave')));
  await page.waitForFunction(() => window.trails.length > 4 && window.roam.engine.strip(0).fader.gain.value === 1 && window.roam.engine.ctx.currentTime > window.trails[0].until);
  const trails = await page.evaluate(() => window.trails);
  assert.ok(trails.every((t) => Math.abs(t.until - t.at - 1.2) < 0.01 && t.start >= t.at - 0.001 && t.start < t.until), JSON.stringify(trails));
  const last = trails[trails.length - 1];
  assert.ok(last.out < 0.8 && last.in > 0.4, JSON.stringify(last));

  step('the fade takes all of the blend, a part of it, or none');
  const gains = await page.evaluate(async () => {
    const { Engine } = await import('/src/audio/engine.ts');
    const { BASE } = await import('/src/audio/patch.ts');
    const out = {};
    for (const share of [0, 0.25, 0.5, 1]) {
      const ctx = new OfflineAudioContext(2, 48000 * 4, 48000);
      const engine = new Engine(ctx);
      const sound = [{ ...BASE, noise: 0, drift: 0, sustain: 1, attack: 0.002 }, { tone: 0.5, space: 0, motion: 0, color: 0 }];
      const levels = { old: [], new: [] };
      engine.load(...sound, 0);
      const before = engine.strip(0);
      engine.leave(0, 4, share);
      engine.load(...sound, 0);
      engine.enter(0, 4, share);
      const now = engine.strip(0);
      const tap = (strip, i) => {
        const one = ctx.createConstantSource();
        one.connect(strip.fader);
        one.start();
        strip.fader.connect(merge, 0, i);
      };
      const merge = ctx.createChannelMerger(2);
      ctx.destination.disconnect();
      engine.volume.disconnect();
      merge.connect(ctx.destination);
      tap(before, 0);
      tap(now, 1);
      const audio = await ctx.startRendering();
      for (const t of [0.1, 0.5, 2, 3.5, 3.9]) {
        levels.old.push(Number(audio.getChannelData(0)[t * 48000].toFixed(2)));
        levels.new.push(Number(audio.getChannelData(1)[t * 48000].toFixed(2)));
      }
      out[share] = levels;
    }
    return out;
  });
  assert.deepEqual(gains[0], { old: [1, 1, 1, 1, 1], new: [1, 1, 1, 1, 1] });
  assert.deepEqual(gains[0.25], { old: [1, 1, 1, 0.71, 0.31], new: [0.31, 0.71, 1, 1, 1] });
  assert.deepEqual([gains[0.5].old[2], gains[0.5].new[2]], [1, 1]);
  assert.deepEqual([gains[1].old[2], gains[1].new[2]], [0.71, 0.71]);
  await page.click('[data-fade="short"]');
  assert.equal(await page.evaluate(() => window.roam.state.fade), 0.25);
  await page.click('#world-tools [data-blend="0"]');
  assert.equal(await page.isDisabled('[data-fade="long"]'), true);
  await page.mouse.click(...(await site('jungle:canopy')));
  const count = trails.length;
  await page.waitForFunction(() => window.roam.state.placeId === 'jungle:canopy');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.trails.length), count);
  await page.keyboard.down('Shift');
  await page.mouse.click(...(await site('space:far station')));
  await page.keyboard.up('Shift');
  assert.equal(await page.evaluate(() => window.roam.state.trip[5].bars), 16);
  await page.keyboard.down('Alt');
  for (let i = 0; i < 3; i++) await page.mouse.click(...(await site('space:far station')));
  await page.keyboard.up('Alt');
  assert.equal(await page.evaluate(() => window.roam.state.trip[5].bars), 128);
  await page.click('#world-travel');
  await page.waitForFunction(() => window.roam.atlas.stop === 0);
  await page.waitForTimeout(400);
  await shot('travel');
  await page.keyboard.press('Escape');

  step('places of your own have a spot apart from the others');
  const closest = await page.evaluate(async () => {
    const { sitesOf } = await import('/src/world.ts');
    const { songOf } = await import('/src/atlas.ts');
    const { away } = await import('/src/walk.ts');
    const all = window.roam.atlas.all();
    const mine = Array.from({ length: 6 }, (_, i) => ({ id: `mine:${i}`, name: `mine ${i}`, kind: 'mine', song: songOf(all[0]) }));
    const sites = sitesOf([...mine, ...all], () => 'plain');
    return Math.min(...sites.flatMap((a, i) => sites.slice(i + 1).map((b) => away(a, b))));
  });
  assert.ok(closest > 0.1, `${closest}`);

  step('clear trip empties it, and every control explains itself');
  await page.click('#trip-clear');
  assert.deepEqual(await trip(), []);
  assert.equal(await page.isDisabled('#trip-clear'), true);
  const untitled = await page.$$eval('button, .knob, input, select, canvas', (els) => els.filter((e) => e.id !== 'roll' && !e.title && !e.closest('[title]')).map((e) => e.outerHTML.slice(0, 80)));
  assert.deepEqual(untitled, []);
  await page.keyboard.press('i');
  assert.equal(await page.isVisible('#roll'), true);
}
