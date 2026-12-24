import assert from 'node:assert/strict';

export default async function trips({ page, step }) {
  const run = (fn, arg) => page.evaluate(fn, arg);
  const names = (sel) => page.$$eval(`${sel} .preset-name`, (els) => els.map((e) => e.textContent));
  const mine = () => names('.place[data-id^="mine:"]');
  const place = (name) => page.locator('.place', { has: page.getByText(name, { exact: true }) });
  const visit = (name) => place(name).locator('.preset-pick').click();
  const stopped = async () => {
    await run(() => window.roam.seq.playing && document.querySelector('#play').click());
    await page.waitForFunction(() => !window.roam.seq.playing);
  };
  const play = () =>
    run(() => {
      window.been = [];
      document.querySelector('#play').click();
    });
  const been = async (count) => {
    await page.waitForFunction((n) => window.been.length >= n, count);
    return run((n) => window.been.slice(0, n), count);
  };
  const lay = (stops, bars) =>
    run(
      ([list, length]) => {
        const { atlas, state } = window.roam;
        state.trip = list.map((name) => ({ id: atlas.all().find((p) => p.name === name).id, bars: length }));
      },
      [stops, bars],
    );
  page.on('dialog', (d) => d.accept());
  await page.mouse.click(1000, 30);
  await run(() => {
    const { atlas } = window.roam;
    const arrive = atlas.arrive.bind(atlas);
    window.been = [];
    atlas.arrive = (left) => {
      const song = arrive(left);
      song.bpm = 960;
      window.been.push(atlas.name);
      return song;
    };
  });

  step('a trip plays its places in order, and comes round to your version of the ones you changed');
  for (const id of ['space:low orbit', 'desert:mirage']) await page.click(`.place[data-id="${id}"] .star`);
  await page.locator('.stop').first().locator('.stop-bars').click();
  assert.deepEqual(await run(() => window.roam.state.trip.map((s) => s.bars)), [16, 8]);
  await run(() => {
    for (const s of window.roam.state.trip) s.bars = 1;
  });
  await page.click('#travel');
  assert.deepEqual(await been(5), ['low orbit', 'mirage', 'low orbit 2', 'mirage 2', 'low orbit 2']);
  assert.equal(await run(() => window.roam.seq.playing), true);
  assert.deepEqual(await names('.stop'), ['low orbit 2', 'mirage 2']);
  assert.deepEqual(await mine(), ['mirage 2', 'low orbit 2']);
  await page.keyboard.press('Escape');
  assert.equal(await run(() => window.roam.atlas.travelling || window.roam.seq.playing), false);

  step('saving a factory place under a name of its own on a trip puts yours in the trip');
  await visit('tide cave');
  await lay(['tide cave', 'mirage 2'], 8);
  await page.click('#travel');
  await stopped();
  await page.click('#place-save');
  await page.fill('#place-input', 'my cave');
  await page.press('#place-input', 'Enter');
  assert.deepEqual([await names('.stop'), await names('.stop.current')], [['my cave', 'mirage 2'], ['my cave']]);
  await page.keyboard.press('Escape');

  step('going back to the original of a place you changed leaves it in the trip');
  await visit('canopy');
  await lay(['canopy'], 8);
  await page.click('#travel');
  await visit('canopy');
  await stopped();
  assert.deepEqual([await names('.stop'), await page.textContent('#place-name'), (await mine())[0]], [['canopy'], 'canopy', 'canopy 2']);

  step('deleting the place of an earlier stop, or taking out the stop you are at, skips none of the others');
  await run(async () => {
    const { songOf } = await import('/src/atlas.ts');
    const { PLACES } = await import('/src/places.ts');
    for (const name of ['d', 'c', 'b', 'a']) window.roam.atlas.add(name, songOf(PLACES[0]));
  });
  await lay(['a', 'b', 'c', 'd'], 1);
  await visit('b');
  await place('a').locator('.remove').click();
  assert.deepEqual([await names('.stop'), await names('.stop.current')], [['b', 'c', 'd'], ['b']]);
  await play();
  assert.deepEqual(await been(3), ['c', 'd', 'b']);
  await stopped();
  await visit('b');
  await page.locator('.stop .remove').first().click();
  assert.deepEqual([await names('.stop'), await names('.stop.current')], [['c', 'd'], []]);
  await play();
  assert.deepEqual(await been(2), ['c', 'd']);
  await stopped();

  step('dropping an earlier stop while heading for a later one does not stall the trip');
  await lay(['b', 'c', 'd'], 8);
  await visit('c');
  await play();
  await page.waitForFunction(() => window.roam.seq.playing);
  const heading = await run(() => {
    document.querySelectorAll('.stop .preset-pick')[2].click();
    document.querySelectorAll('.stop .remove')[0].click();
    for (const s of window.roam.state.trip) s.bars = 1;
    return document.querySelector('#place-name').textContent;
  });
  assert.equal(heading, 'c → d');
  assert.deepEqual(await been(3), ['d', 'c', 'd']);

  step('taking out the stop you are heading for, or ending the trip before it moves on, stays where you are');
  await stopped();
  await lay(['b', 'c'], 8);
  await visit('d');
  await play();
  await page.waitForFunction(() => window.roam.seq.playing);
  const after = await run(() => {
    const title = () => document.querySelector('#place-name').textContent;
    const travel = document.querySelector('#travel');
    const seen = [];
    document.querySelectorAll('.stop .preset-pick')[1].click();
    seen.push(title());
    document.querySelectorAll('.stop .remove')[1].click();
    seen.push(title());
    document.querySelector('.stop .preset-pick').click();
    seen.push(title());
    travel.click();
    seen.push(title());
    return seen;
  });
  assert.deepEqual(after, ['d → c', 'd', 'd → b', 'd']);
  await stopped();

  step('a name typed while the trip moves on goes to the place it was meant for');
  const nameWhileMoving = async (button, name) => {
    await page.click(button);
    await page.fill('#place-input', name);
    await play();
    await been(1);
    await page.press('#place-input', 'Enter');
    await stopped();
    await page.waitForTimeout(200);
  };
  await lay(['c', 'd'], 1);
  await visit('c');
  await page.click('#travel');
  await stopped();
  await visit('c');
  await nameWhileMoving('#place-rename', 'harbour');
  assert.deepEqual(await names('.stop'), ['harbour', 'd']);
  await visit('harbour');
  await nameWhileMoving('#place-save', 'harbour at night');
  assert.deepEqual(await names('.stop'), ['harbour', 'd']);
  assert.ok((await mine()).includes('harbour at night'));
  await lay(['night rain', 'd'], 1);
  await visit('night rain');
  await nameWhileMoving('#place-save', 'my rain');
  assert.deepEqual(await names('.stop'), ['my rain', 'd']);
  assert.ok(!(await mine()).includes('night rain 2'));
  assert.equal(await run(() => window.roam.state.places.find((p) => p.name === 'my rain').song.loops[0].sound.name), 'night crickets');

  step('a sound named while the trip moves on is the one you were naming');
  await visit('my rain');
  await page.click('[data-side="sounds"]');
  await page.click('#save');
  await play();
  await been(1);
  await page.fill('#save-name', 'my crickets');
  await page.press('#save-name', 'Enter');
  await stopped();
  const sounds = await run(async () => {
    const { FACTORY } = await import('/src/audio/presets.ts');
    const { state, atlas, seq } = window.roam;
    const loops = (song) => song.loops.map((l) => l.sound.name);
    return {
      at: atlas.name,
      here: loops(seq.song).includes('my crickets'),
      there: loops(state.places.find((p) => p.name === 'my rain').song)[0],
      saved: JSON.stringify(state.user[0].patch) === JSON.stringify(FACTORY.find((p) => p.name === 'night crickets').patch),
    };
  });
  assert.deepEqual(sounds, { at: 'd', here: false, there: 'my crickets', saved: true });

  step('stops are dragged into another order in the list, the trip goes on from where it is, and it says how long it takes');
  await stopped();
  await page.keyboard.press('Escape');
  await run(() => {
    const { atlas, state } = window.roam;
    atlas.end();
    state.trip = ['desert:mirage', 'jungle:canopy', 'space:low orbit', 'water:tide cave'].map((id) => ({ id, bars: 32 }));
  });
  await page.click('[data-side="places"]');
  await page.click('.place[data-id="jungle:canopy"] .preset-pick');
  const order = async () => (await run(() => window.roam.state.trip.map((s) => s.id.split(':')[1]))).join();
  const drag = async (from, to, below) => {
    const [a, b] = [await page.locator('.stop').nth(from).boundingBox(), await page.locator('.stop').nth(to).boundingBox()];
    await page.mouse.move(a.x + 60, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 60, b.y + b.height * (below ? 0.8 : 0.2), { steps: 5 });
    await page.mouse.up();
  };
  await page.click('#travel');
  assert.equal(await run(() => window.roam.atlas.stop), 1);
  await drag(3, 0, false);
  assert.equal(await order(), 'tide cave,mirage,canopy,low orbit');
  assert.deepEqual(await run(() => [window.roam.atlas.stop, window.roam.atlas.heading]), [2, null]);
  await drag(0, 3, true);
  assert.equal(await order(), 'mirage,canopy,low orbit,tide cave');
  await drag(2, 1, false);
  assert.equal(await order(), 'mirage,low orbit,canopy,tide cave');
  assert.equal(await run(() => window.roam.atlas.ahead.id), 'water:tide cave');
  await stopped();
  assert.match(await page.locator('.stop-bars').first().getAttribute('title'), /32 bars, 1:56 at 66 bpm/);
  assert.match(await page.textContent('#trip-length'), /^\d+:\d\d$/);
}
