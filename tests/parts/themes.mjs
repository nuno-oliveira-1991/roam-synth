import assert from 'node:assert/strict';
import fs from 'node:fs';

export default async function themes({ page, step, shot }) {
  const own = () => page.evaluate(() => structuredClone(window.roam.state.themes[0]));
  const land = () => page.evaluate(() => window.roam.seq.song.land);
  const read = (name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  const colour = (key, value) =>
    page.$eval(
      `[data-colour="${key}"]`,
      (el, v) => {
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      },
      value,
    );
  await page.click('.place[data-id="desert:first light"] .preset-pick');

  step('a new theme starts from the one of the place, and is given to it');
  await page.click('[data-side="themes"]');
  assert.equal(await page.textContent('#theme-of'), 'first light');
  assert.equal(await page.isVisible('#theme-editor'), false);
  await page.click('#theme-new');
  assert.equal(await page.isVisible('#contour'), true);
  const made = await own();
  assert.deepEqual([made.name, made.base, made.items.length, made.colours.bg], ['desert 2', 'desert', 2, '#0e0805']);
  assert.equal(await land(), made.id);
  await page.waitForTimeout(80);
  await shot('theme-new');

  step('its colours change the whole screen, and the text stays readable on any ground');
  for (const [bg, fg] of [['#f4ead8', '#fff0d0'], ['#777777', '#808080'], ['#101020', '#202040']]) {
    await colour('bg', bg);
    await colour('fg', fg);
    const [ground, text, dim] = [await read('--bg'), await read('--fg'), await read('--dim')];
    const ratios = await page.evaluate(async ([g, ...on]) => {
      const { contrast } = await import('/src/colour.ts');
      return on.map((c) => contrast(c, g));
    }, [ground, text, dim]);
    assert.equal(ground, bg);
    assert.ok(ratios.every((r) => r >= 4.4), `${bg} ${fg} ${ratios}`);
  }
  await colour('bg', '#f4ead8');
  await colour('fg', '#402010');
  await colour('high', '#c03010');
  await page.waitForTimeout(80);
  await shot('theme-light');

  step('an item is drawn square by square, rubbed out, taken back and made again');
  await page.click('#item-add');
  const grid = await page.locator('#pixels').boundingBox();
  const cell = (x, y) => [grid.x + ((x + 0.5) * grid.width) / 12, grid.y + ((y + 0.5) * grid.height) / 12];
  const pixels = async () => (await own()).items[2].pixels;
  await page.mouse.move(...cell(1, 2));
  await page.mouse.down();
  await page.mouse.move(...cell(8, 2));
  await page.mouse.up();
  const line = await pixels();
  assert.equal(line.slice(24, 36), '.hhhhhhhh...');
  await page.click('[data-ink="t"]');
  await page.mouse.click(...cell(3, 2));
  assert.equal((await pixels()).slice(24, 36), '.hhthhhhh...');
  await page.mouse.click(...cell(3, 2));
  assert.equal((await pixels()).slice(24, 36), '.hh.hhhhh...');
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('Meta+z');
  assert.equal(await pixels(), line);
  await page.click('#theme-redo');
  assert.equal((await pixels()).slice(24, 36), '.hhthhhhh...');
  await page.click('#item-flip');
  assert.equal((await pixels()).slice(24, 36), '...hhhhhthh.');

  step('items stand on the map, as many and as big as you say');
  const inked = async () => {
    await page.waitForTimeout(150);
    return page.evaluate(async () => {
      const { plant } = await import('/src/ui/terrain.ts');
      return plant(window.roam.state.themes[0], 1000, 600).filter((p) => p.mark.item?.size === 3).length;
    });
  };
  await page.selectOption('#item-ground', 'anywhere');
  await page.locator('#item-size .btn').nth(2).click();
  await page.$eval('#item-often', (el) => {
    el.value = '100';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const many = await inked();
  await page.$eval('#item-often', (el) => {
    el.value = '10';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const few = await inked();
  assert.ok(many > 60 && few > 0 && few < many / 3, `${many} ${few}`);

  step('it is renamed, kept, and still there after a reload');
  await page.click('#theme-rename');
  await page.fill('#theme-input', 'red paper');
  await page.press('#theme-input', 'Enter');
  assert.equal(await page.textContent('#theme-list .current .preset-name'), 'red paper');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').themes?.[0]?.name === 'red paper');
  const before = await own();
  await page.reload();
  await page.waitForFunction(() => window.roam);
  assert.deepEqual(await own(), before);
  assert.equal(await read('--bg'), '#f4ead8');

  step('an exported place takes its theme along');
  await page.click('[data-side="places"]');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#place-export')]);
  const path = await file.path();
  assert.equal(JSON.parse(fs.readFileSync(path, 'utf8')).theme.name, 'red paper');
  await page.click('[data-side="themes"]');
  await page.click('#theme-list .current .remove');
  assert.equal(await read('--bg'), '#000');
  await page.click('[data-side="places"]');
  await page.setInputFiles('#place-file', { name: 'x.roam.json', mimeType: 'application/json', buffer: fs.readFileSync(path) });
  await page.waitForFunction(() => window.roam.state.themes.length === 1);
  assert.deepEqual(await own(), before);
  assert.equal(await read('--bg'), '#f4ead8');

  step('the world takes a theme too, with its items between the places');
  await page.keyboard.press('i');
  await page.click('[data-side="themes"]');
  assert.equal(await page.textContent('#theme-of'), 'the world');
  await page.click(`.theme[data-id="${before.id}"] .preset-pick`);
  assert.equal(await page.evaluate(() => window.roam.state.world), before.id);
  await page.waitForTimeout(80);
  await shot('theme-world');
  await page.keyboard.press('Meta+z');
  assert.equal(await page.evaluate(() => window.roam.state.world), 'plain');
  assert.deepEqual(await page.$$eval('button, input, select, #pixels', (els) => els.filter((e) => !e.title && !e.closest('[title]')).map((e) => e.outerHTML.slice(0, 80))), []);

  step('a theme made or changed in one tab reaches the other, and both keep the ones they made');
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.waitForFunction(() => window.roam);
  const names = (tab) => tab.evaluate(() => window.roam.state.themes.map((t) => t.name).sort().join());
  await other.click('[data-side="themes"]');
  await other.click('.theme[data-id="water"] .preset-pick');
  await other.click('#theme-new');
  await page.waitForFunction(() => window.roam.state.themes.length === 2);
  await page.click(`.theme[data-id="${before.id}"] .preset-pick`);
  await colour('low', '#00aa55');
  await other.waitForFunction((id) => window.roam.state.themes.find((t) => t.id === id)?.colours.low === '#00aa55', before.id);
  assert.deepEqual([await names(page), await names(other)], ['red paper,water 2', 'red paper,water 2']);
  await other.close();

  step('a broken theme in a save or a file does no harm');
  const cleaned = await page.evaluate(async () => {
    const { cleanOwns } = await import('/src/lands.ts');
    const theme = { id: 'own:a', name: 'x', colours: { bg: 'url(x)' }, items: [{ pixels: 'zz' }, null], base: 'moon' };
    return cleanOwns([null, 4, { id: 'x' }, theme, theme]);
  });
  assert.deepEqual(cleaned, [{ id: 'own:a', name: 'x', base: 'plain', colours: { bg: '#000000', fg: '#ffffff', low: '#ffffff', high: '#ffffff' }, items: [] }]);
}
