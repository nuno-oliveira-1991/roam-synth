import assert from 'node:assert/strict';

export default async function lands({ page, step, shot }) {
  const visit = (id) => page.click(`.place[data-id="${id}"] .preset-pick`);
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const saved = (fn, arg) => page.waitForFunction(fn, arg);
  const reload = async () => {
    await page.reload();
    await page.waitForFunction(() => window.roam);
  };
  await page.mouse.click(1000, 30);

  step('an empty place is black and white, and the colours follow the land of a place');
  assert.deepEqual([await theme(), await ground()], ['plain', 'rgb(0, 0, 0)']);
  await page.keyboard.press('m');
  const seen = new Set([await ground()]);
  for (const id of ['desert:first light', 'jungle:canopy', 'ancient:stone temple', 'space:low orbit', 'water:tide cave']) {
    await visit(id);
    assert.equal(await theme(), id.split(':')[0]);
    assert.equal(await page.inputValue('#land'), id.split(':')[0]);
    seen.add(await ground());
    await page.waitForTimeout(80);
    await shot(`land-${id.split(':')[0]}`);
  }
  assert.equal(seen.size, 6);

  step('the text of every theme is easy to read');
  const contrast = await page.evaluate(async () => {
    const { LANDS } = await import('/src/lands.ts');
    const light = (hex) => {
      const full = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const root = document.documentElement;
    const was = root.dataset.theme;
    const out = LANDS.map((land) => {
      root.dataset.theme = land;
      const read = (name) => light(getComputedStyle(root).getPropertyValue(name).trim());
      return { land, fg: (read('--fg') + 0.05) / (read('--bg') + 0.05), dim: (read('--dim') + 0.05) / (read('--bg') + 0.05) };
    });
    root.dataset.theme = was;
    return out;
  });
  for (const { land, fg, dim } of contrast) assert.ok(fg > 12 && dim > 4.5, `${land} ${fg} ${dim}`);

  step('a theme you pick stays at every place and after a reload');
  await page.selectOption('#theme', 'plain');
  assert.equal(await ground(), 'rgb(0, 0, 0)');
  await visit('desert:first light');
  assert.equal(await theme(), 'plain');
  await saved(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').theme === 'plain');
  await reload();
  assert.equal(await theme(), 'plain');
  await page.selectOption('#theme', 'place');
  assert.equal(await theme(), 'desert');

  step('the land is a change to a place: it is kept with it, and the factory place stays as it was');
  await page.selectOption('#land', 'water');
  assert.equal(await theme(), 'water');
  await saved(() => document.querySelector('#place-name')?.classList.contains('edited'));
  await visit('jungle:canopy');
  assert.equal(await theme(), 'jungle');
  await page.click('.place[data-id^="mine:"] .preset-pick');
  assert.equal(await theme(), 'water');
  await visit('desert:first light');
  assert.equal(await theme(), 'desert');

  step('a place saved before there were lands gets the one it has now');
  await page.fill('#bpm', '71');
  await page.press('#bpm', 'Enter');
  await saved(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').song?.bpm === 71);
  await page.evaluate(() => {
    const before = JSON.parse(localStorage.getItem('roam:v1'));
    delete before.song.land;
    delete before.theme;
    localStorage.setItem('roam:v1', JSON.stringify(before));
  });
  await reload();
  assert.deepEqual([await theme(), await page.inputValue('#bpm'), await page.inputValue('#theme')], ['desert', '71', 'place']);

  step('sounds are found by their land');
  await page.click('[data-side="sounds"]');
  await page.fill('#search', 'jungle');
  const names = await page.$$eval('#presets .preset-name', (els) => els.map((e) => e.textContent));
  assert.ok(names.length > 8 && names.includes('vine harp') && names.includes('tree frogs') && !names.includes('desert hum'), names.join());
}
