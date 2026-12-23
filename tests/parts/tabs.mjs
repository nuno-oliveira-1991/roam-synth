import assert from 'node:assert/strict';

export default async function tabs({ page, step }) {
  const open = async () => {
    const tab = await page.context().newPage();
    await tab.goto(page.url());
    await tab.waitForFunction(() => window.roam);
    tab.on('dialog', (d) => d.accept());
    return tab;
  };
  const saveAs = async (tab, name) => {
    await tab.click('#place-save');
    await tab.fill('#place-input', name);
    await tab.press('#place-input', 'Enter');
  };
  const tempo = async (tab, bpm) => {
    await tab.fill('#bpm', String(bpm));
    await tab.press('#bpm', 'Enter');
  };
  const place = (tab, name) => tab.locator('.place', { has: tab.getByText(name, { exact: true }) });
  const visit = (tab, name) => place(tab, name).locator('.preset-pick').click();
  const mine = (tab) => tab.evaluate(() => window.roam.state.places.map((p) => `${p.name} ${p.song.bpm}`).sort());
  const settled = (tab, places) => tab.waitForFunction((want) => window.roam.state.places.map((p) => `${p.name} ${p.song.bpm}`).sort().join() === want, [...places].sort().join());
  const kept = (test, arg) => page.waitForFunction(([source, value]) => new Function('saved', 'value', `return ${source}`)(JSON.parse(localStorage.getItem('roam:v1') ?? '{}'), value), [test, arg]);
  page.on('dialog', (d) => d.accept());
  const other = await open();

  step('places, sounds, stars and a trip made in two tabs are all in both, and still there after a reload');
  await saveAs(page, 'harbour');
  await saveAs(other, 'reef');
  for (const tab of [page, other]) await settled(tab, ['harbour 96', 'reef 96']);
  await place(page, 'mirage').locator('.star').click();
  await other.click('[data-side="sounds"]');
  await other.click('#presets .preset .star');
  await other.click('#save');
  await other.fill('#save-name', 'low hum');
  await other.press('#save-name', 'Enter');
  const rest = (tab) => tab.evaluate(() => [window.roam.state.user.map((p) => p.name), window.roam.state.starred.length, window.roam.state.trip.map((s) => s.id)]);
  await page.waitForFunction(() => window.roam.state.user.length === 1);
  await other.waitForFunction(() => window.roam.state.trip.length === 1);
  for (const tab of [page, other]) assert.deepEqual(await rest(tab), [['low hum'], 1, ['desert:mirage']]);
  assert.equal(await other.locator('.stop').count(), 1);
  await page.reload();
  await page.waitForFunction(() => window.roam);
  assert.deepEqual([await mine(page), await rest(page)], [['harbour 96', 'reef 96'], [['low hum'], 1, ['desert:mirage']]]);

  step('a change to a place reaches the other tab that is there, which plays on with its own loops on');
  await page.click('[data-side="places"]');
  await visit(page, 'mirage');
  await saveAs(page, 'dunes');
  await settled(other, ['dunes 66', 'harbour 96', 'reef 96']);
  await other.click('[data-side="places"]');
  await visit(other, 'dunes');
  await other.keyboard.press('Shift+Digit1');
  await other.keyboard.press('Space');
  await other.waitForFunction(() => window.roam.seq.playing);
  await other.evaluate(() => window.roam.seq.remember());
  await tempo(page, 131);
  await page.evaluate(() => {
    window.roam.seq.loop.notes = [{ step: 0, note: 60, length: 1, velocity: 0.8 }];
  });
  await other.waitForFunction(() => window.roam.seq.song.bpm === 131 && window.roam.seq.loop.notes.length === 1);
  const followed = await other.evaluate(() => {
    const { seq, state, atlas } = window.roam;
    return { shown: document.querySelector('#bpm').value, playing: seq.playing, on: seq.song.loops[0].on, bound: atlas.mine.song === seq.song && state.song === seq.song };
  });
  assert.deepEqual(followed, { shown: '131', playing: true, on: false, bound: true });
  assert.equal(await page.evaluate(() => window.roam.seq.song.loops[0].on), true);
  await other.keyboard.press('Meta+z');
  assert.equal(await other.evaluate(() => window.roam.seq.loop.notes.length), 1);
  await other.keyboard.press('Space');

  step('a place renamed or deleted in one tab is so in the other');
  await page.click('#place-rename');
  await page.fill('#place-input', 'far dunes');
  await page.press('#place-input', 'Enter');
  await other.waitForFunction(() => document.querySelector('#place-name').textContent === 'far dunes');
  await place(other, 'reef').locator('.remove').click();
  for (const tab of [page, other]) await settled(tab, ['far dunes 131', 'harbour 96']);

  step('a changed factory place outlives its tab, and is kept once however many tabs know of it');
  await visit(other, 'canopy');
  await tempo(other, 88);
  await kept('saved.edited && saved.song.bpm === 88');
  const third = await open();
  assert.equal(await third.inputValue('#bpm'), '88');
  await other.close();
  await visit(third, 'salt road');
  await third.waitForFunction(() => window.roam.state.placeId === 'desert:salt road');
  await tempo(page, 132);
  for (const tab of [page, third]) await settled(tab, ['canopy 2 88', 'far dunes 132', 'harbour 96']);
  await kept('saved.places.length === 3');
  await visit(third, 'night rain');
  await tempo(third, 89);
  await kept('saved.edited && saved.song.bpm === 89');
  await tempo(page, 133);
  await kept('saved.song.bpm === 133 && saved.places.some((p) => p.name === "night rain 2" && p.song.bpm === 89)');

  step('a place changed in both before they hear of each other is kept twice');
  await visit(third, 'far dunes');
  await third.waitForFunction(() => window.roam.atlas.mine?.name === 'far dunes');
  await page.waitForTimeout(300);
  await Promise.all([tempo(page, 60), tempo(third, 70)]);
  for (const tab of [page, third]) await tab.waitForFunction(() => window.roam.state.places.length === 5);
  await kept('saved.places.length === 5');
  const both = await mine(page);
  assert.deepEqual(both.map((p) => p.split(' ').pop()).sort(), ['60', '70', '88', '89', '96']);
  assert.deepEqual(await mine(third), both);
  assert.deepEqual([await page.inputValue('#bpm'), await third.inputValue('#bpm')], ['60', '70']);

  step('a save made without having seen the last one does not undo it');
  await page.waitForTimeout(300);
  const before = await third.evaluate(() => localStorage.getItem('roam:v1'));
  await saveAs(page, 'cove');
  await kept('saved.places.some((p) => p.name === "cove")');
  await third.evaluate((text) => {
    const late = JSON.parse(text);
    localStorage.setItem('roam:v1', JSON.stringify({ ...late, trail: [...late.trail, 'late'] }));
  }, before);
  await kept('saved.trail.includes("late") && saved.places.some((p) => p.name === "cove")');
  assert.ok((await mine(page)).includes('cove 60'));

  step('a save another tab made a moment ago is taken in before the next one, not written over');
  await third.close();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('roam:v1'));
    saved.places.push({ ...saved.places[0], id: 'mine:unheard', name: 'inlet' });
    localStorage.setItem('roam:v1', JSON.stringify({ ...saved, trail: [...saved.trail, 'unheard'] }));
  });
  await tempo(page, 61);
  await kept('saved.song.bpm === 61 && saved.places.some((p) => p.name === "inlet")');

  step('after a save by an older version, which knows of no visit, every place still has an id of its own');
  await page.waitForTimeout(300);
  const first = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('roam:v1'));
    localStorage.setItem('roam:v1', JSON.stringify({ ...saved, visit: undefined, trail: undefined }));
    return saved.places.find((p) => p.id === 'mine:0')?.name;
  });
  assert.equal(first, 'canopy 2');
  await page.reload();
  await page.waitForFunction(() => window.roam);
  await visit(page, 'canopy');
  await tempo(page, 90);
  await visit(page, 'salt road');
  const ids = await page.evaluate(() => window.roam.state.places.map((p) => p.id));
  assert.deepEqual([ids.length, new Set(ids).size], [8, 8]);
}
