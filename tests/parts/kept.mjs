import assert from 'node:assert/strict';

export default async function kept({ page, step }) {
  const url = page.url();
  const run = (fn, arg) => page.evaluate(fn, arg);
  const ready = (p) => p.waitForFunction(() => window.roam);
  const visit = (id) => page.click(`.place[data-id="${id}"] .preset-pick`);
  const mine = () => page.$$eval('.place[data-id^="mine:"] .preset-name', (els) => els.map((e) => e.textContent));
  const tempo = async () => [await page.inputValue('#bpm'), await page.$eval('#place-name', (el) => el.classList.contains('edited'))];
  const saveAs = async (p, name) => {
    await p.click('#place-save');
    await p.fill('#place-input', name);
    await p.press('#place-input', 'Enter');
  };
  const asked = [];
  page.on('dialog', (d) => {
    asked.push(d.type());
    return d.accept();
  });
  await page.mouse.click(1000, 30);

  step('an empty place is kept once its sounds were shaped, and not when it was left as it was');
  await visit('jungle:canopy');
  await page.click('#place-new');
  await visit('jungle:canopy');
  assert.deepEqual(await mine(), []);
  await page.click('#place-new');
  await page.focus('.knob[data-key="cutoff"]');
  await page.keyboard.press('End');
  await page.waitForFunction(() => document.querySelector('#place-name')?.classList.contains('edited'));
  await visit('jungle:canopy');
  assert.deepEqual(await mine(), ['untitled 1']);
  await page.click('.place[data-id^="mine:"] .preset-pick');
  assert.equal(await run(() => window.roam.sound().patch.cutoff), 12000);

  step('what you change after picking the place you are at is still there at the next bar');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.roam.seq.playing);
  const waiting = await run(() => {
    window.roam.seq.song.bpm = 240;
    document.querySelector('.place.current .preset-pick').click();
    const scale = document.querySelector('#scale');
    scale.value = 'hijaz';
    scale.dispatchEvent(new Event('change'));
    return window.roam.atlas.heading !== null;
  });
  assert.equal(waiting, true);
  await page.waitForFunction(() => window.roam.atlas.heading === null);
  assert.equal(await page.inputValue('#scale'), 'hijaz');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').places?.[0]?.song.scale === 'hijaz');

  step('deleting the place you are heading for calls the journey off');
  await saveAs(page, 'oasis');
  assert.deepEqual(await mine(), ['oasis', 'untitled 1']);
  const bar = await run(() => {
    const there = () => [...document.querySelectorAll('.place')].find((li) => li.textContent.includes('untitled 1'));
    there().querySelector('.preset-pick').click();
    const heading = document.querySelector('#place-name').textContent;
    there().querySelector('.remove').click();
    return { heading, next: Math.ceil(window.roam.seq.clock() / 16) * 16 };
  });
  assert.equal(bar.heading, 'oasis → untitled 1');
  await page.waitForFunction((next) => window.roam.seq.clock() > next + 1, bar.next);
  assert.equal(await page.textContent('#place-name'), 'oasis');
  assert.deepEqual(await mine(), ['oasis']);
  await page.keyboard.press('Space');

  step('a factory place reworked since the last visit is not taken for changed, and one you changed just before closing is');
  await visit('space:low orbit');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').placeId === 'space:low orbit');
  await run(() => {
    const before = JSON.parse(localStorage.getItem('roam:v1'));
    before.song.bpm = 59;
    before.song.loops[0].notes = [];
    localStorage.setItem('roam:v1', JSON.stringify(before));
  });
  await page.reload();
  await ready(page);
  assert.deepEqual(await tempo(), ['60', false]);
  await page.fill('#bpm', '77');
  await page.press('#bpm', 'Enter');
  await page.reload();
  await ready(page);
  assert.deepEqual(await tempo(), ['77', true]);

  step('closing a tab with nothing new in it leaves the work of another alone');
  await page.waitForTimeout(250);
  const other = await page.context().newPage();
  await other.goto(url);
  await ready(other);
  await saveAs(other, 'elsewhere');
  await other.waitForFunction(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').places?.some((p) => p.name === 'elsewhere'));
  await other.close();
  await page.goto('about:blank');
  await page.goto(url);
  await ready(page);
  assert.deepEqual(await mine(), ['elsewhere', 'oasis']);

  step('when the browser has no room left a sign says so, closing the tab asks first, and it goes once there is room');
  const sign = page.locator('#unsaved');
  const inStorage = (name) => run((n) => (localStorage.getItem('roam:v1') ?? '').includes(n), name);
  assert.equal(await sign.isVisible(), false);
  await run(() => {
    let filler = '';
    for (let size = 2 ** 23; size >= 1; size /= 2) {
      try {
        localStorage.setItem('filler', filler + ' '.repeat(size));
        filler += ' '.repeat(size);
      } catch {
        continue;
      }
    }
  });
  await saveAs(page, 'no room for this one');
  await sign.waitFor();
  assert.match(await sign.getAttribute('title'), /only in this tab.*export/);
  asked.length = 0;
  await page.reload();
  await ready(page);
  assert.deepEqual(asked, ['beforeunload']);
  assert.deepEqual([await sign.isVisible(), await mine()], [false, ['elsewhere', 'oasis']]);
  await saveAs(page, 'room for this one');
  await sign.waitFor();
  await run(() => localStorage.removeItem('filler'));
  await page.fill('#bpm', '111');
  await page.press('#bpm', 'Enter');
  await sign.waitFor({ state: 'hidden' });
  assert.equal(await inStorage('room for this one'), true);
  asked.length = 0;
  await page.reload();
  await ready(page);
  assert.deepEqual([asked, await mine()], [[], ['room for this one', 'elsewhere', 'oasis']]);
}
