import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const shots = process.env.SHOTS;

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const bins = ['chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-linux64/chrome', 'chrome-linux/chrome'];
  for (const cache of [path.join(os.homedir(), 'Library/Caches/ms-playwright'), path.join(os.homedir(), '.cache/ms-playwright')]) {
    if (!fs.existsSync(cache)) continue;
    for (const b of fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) for (const bin of bins) if (fs.existsSync(path.join(cache, b, bin))) return path.join(cache, b, bin);
  }
  return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
}

const step = (s) => console.log(`· ${s}`);

const server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 5190, strictPort: false } });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5190/';
const args = ['--autoplay-policy=no-user-gesture-required', ...(process.env.FAKE_AUDIO ? ['--disable-audio-output'] : [])];
const browser = await chromium.launch({ headless: true, args }).catch((e) => {
  const exe = /Executable doesn't exist/.test(e.message) && findChrome();
  if (!exe) throw e;
  return chromium.launch({ headless: true, args, executablePath: exe });
});
const errors = [];
let failed = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  await page.waitForFunction(() => window.roam);

  step('the first preset is on the first loop, and every control explains itself on hover');
  assert.equal(await page.textContent('#preset-name'), 'amber keys');
  const untitled = await page.$$eval('button, .knob, input', (els) => els.filter((e) => !e.title && !e.closest('[title]')).map((e) => e.outerHTML.slice(0, 60)));
  assert.deepEqual(untitled, []);
  assert.equal(await page.locator('.hint, #wake').count(), 0);

  step('a click wakes the sound');
  await page.mouse.click(1000, 30);
  await page.waitForFunction(() => window.roam.engine.awake);

  step('a chord from the computer keys sounds and lights three dots');
  await page.keyboard.down('a');
  await page.keyboard.down('d');
  await page.keyboard.down('g');
  await page.waitForFunction(() => window.roam.engine.sounding === 3);
  assert.equal(await page.locator('.key.on').count(), 3);
  const level = await page.evaluate(async () => {
    const a = window.roam.engine.analyser;
    const buf = new Float32Array(a.fftSize);
    let peak = 0;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 25));
      a.getFloatTimeDomainData(buf);
      for (const s of buf) peak = Math.max(peak, Math.abs(s));
    }
    return peak;
  });
  assert.ok(level > 0.01, `the chord is heard (peak ${level})`);
  if (shots) await page.screenshot({ path: path.join(shots, 'playing.png') });
  await page.keyboard.up('a');
  await page.keyboard.up('d');
  await page.keyboard.up('g');
  assert.equal(await page.locator('.key.on').count(), 0);
  await page.waitForFunction(() => window.roam.engine.sounding === 0, null, { timeout: 5000 });

  step('a dot plays with the mouse, and a glide moves to the next note');
  const keys = page.locator('.key.white');
  const k0 = await keys.nth(0).boundingBox();
  const k1 = await keys.nth(1).boundingBox();
  await page.mouse.move(k0.x + k0.width / 2, k0.y + k0.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => window.roam.engine.activity().some((a) => a.note === 48));
  await page.mouse.move(k1.x + k1.width / 2, k1.y + k1.height / 2, { steps: 4 });
  assert.deepEqual(await page.$$eval('.key.on', (els) => els.map((e) => e.dataset.note)), ['50']);
  await page.mouse.up();
  assert.equal(await page.locator('.key.on').count(), 0);

  step('z and x move the keyboard an octave');
  await page.keyboard.press('x');
  assert.equal(await page.textContent('#octave'), 'c4');
  await page.keyboard.press('z');
  assert.equal(await page.textContent('#octave'), 'c3');

  step('dragging the tone knob up raises tone and marks the sound changed; double-click returns it');
  const before = await page.evaluate(() => window.roam.sound().macros.tone);
  const tone = await page.locator('.knob[data-macro="tone"] svg').boundingBox();
  await page.$eval('#search', (el) => el.blur());
  await page.mouse.move(tone.x + tone.width / 2, tone.y + tone.height / 2);
  await page.mouse.down();
  await page.mouse.move(tone.x + tone.width / 2, tone.y + tone.height / 2 - 40, { steps: 5 });
  await page.mouse.up();
  const after = await page.evaluate(() => window.roam.sound().macros.tone);
  assert.ok(after > before + 0.15, `tone went from ${before} to ${after}`);
  const edited = () => page.$eval('#preset-name', (el) => el.classList.contains('edited'));
  assert.equal(await edited(), true);
  assert.equal(await page.textContent('.loop[data-loop="0"] .loop-sound'), 'amber keys*');
  await page.dblclick('.knob[data-macro="tone"]');
  assert.equal(await page.evaluate(() => window.roam.sound().macros.tone), before);
  assert.equal(await edited(), false);
  assert.equal(await page.textContent('.loop[data-loop="0"] .loop-sound'), 'amber keys');

  step('a preset from the list loads its knobs; arrows step through the list');
  await page.fill('#search', 'fog');
  assert.equal(await page.locator('.preset').count(), 1);
  await page.click('.preset-pick');
  assert.equal(await page.textContent('#preset-name'), 'fog bank');
  assert.equal(await page.getAttribute('.knob[data-macro="space"]', 'aria-valuenow'), '75');
  await page.fill('#search', '');
  await page.$eval('#search', (el) => el.blur());
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.textContent('#preset-name'), 'slow tide');

  step('a starred preset is under ★');
  await page.click('.preset.current .star');
  await page.click('.chip[data-filter="starred"]');
  assert.deepEqual(await page.$$eval('.preset-name', (els) => els.map((e) => e.textContent)), ['slow tide']);
  await page.click('.chip[data-filter="all"]');

  step('every setting has a knob; turning one changes the patch, reaches a held note and marks the preset edited');
  assert.equal(await page.locator('#deck .knob').count(), 25);
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.roam.engine.sounding === 1);
  const heldCutoff = () => page.evaluate(() => window.roam.engine.voices[0].filter.frequency.value);
  const openCutoff = await heldCutoff();
  const cutoff = await page.locator('.knob[data-key="cutoff"] svg').boundingBox();
  await page.mouse.move(cutoff.x + cutoff.width / 2, cutoff.y + cutoff.height / 2);
  await page.mouse.down();
  await page.mouse.move(cutoff.x + cutoff.width / 2, cutoff.y + cutoff.height / 2 + 400, { steps: 6 });
  await page.mouse.up();
  assert.ok((await page.evaluate(() => window.roam.sound().patch.cutoff)) < 300);
  await page.waitForTimeout(200);
  const closedCutoff = await heldCutoff();
  assert.ok(closedCutoff < openCutoff / 3, `the held note's filter went from ${openCutoff} to ${closedCutoff}`);
  await page.keyboard.up('a');
  assert.equal(await page.getAttribute('#preset-name', 'class'), 'edited');
  const filterType = await page.locator('.knob[data-key="filterType"]');
  await filterType.focus();
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => window.roam.sound().patch.filterType), 'bandpass');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => window.roam.sound().patch.filterType), 'lowpass');
  await page.$eval('.knob[data-key="filterType"]', (el) => el.blur());

  step('save as keeps the sound under mine, and it is there after a reload');
  await page.click('#save');
  await page.fill('#save-name', 'Low Fog');
  await page.press('#save-name', 'Enter');
  assert.equal(await page.textContent('#preset-name'), 'low fog');
  await page.waitForFunction(() => (localStorage.getItem('roam:v1') ?? '').includes('low fog'));
  await page.reload();
  await page.waitForFunction(() => window.roam);
  assert.equal(await page.textContent('#preset-name'), 'low fog');
  assert.ok((await page.evaluate(() => window.roam.sound().patch.cutoff)) < 300);
  await page.click('.chip[data-filter="user"]');
  assert.deepEqual(await page.$$eval('.preset-name', (els) => els.map((e) => e.textContent)), ['low fog']);
  await page.click('.chip[data-filter="all"]');

  step('the roll adds a note under its dot, and play sounds it on the loop');
  await page.click('.chip[data-filter="all"]');
  {
    await page.fill('#search', 'amber');
    await page.click('.preset-pick');
    await page.fill('#search', '');
    await page.$eval('#search', (el) => el.blur());
  }
  const roll = await page.locator('#roll').boundingBox();
  const dot = await page.locator('.key[data-note="60"]').boundingBox();
  const rowH = roll.height / 16;
  await page.mouse.click(dot.x + dot.width / 2, roll.y + rowH * 0.5);
  await page.mouse.click(dot.x + dot.width / 2, roll.y + rowH * 8.5);
  assert.deepEqual(await page.evaluate(() => window.roam.seq.loop.notes.map((n) => [n.step, n.note])), [[0, 60], [8, 60]]);
  await page.click('#play');
  await page.waitForFunction(() => window.roam.engine.activity().some((a) => a.note === 60), null, { timeout: 2000 });
  await page.waitForFunction(() => document.querySelector('.key[data-note="60"]')?.classList.contains('on'));
  assert.ok(await page.evaluate(() => window.roam.seq.position() !== null));

  step('a note played while recording lands in the loop, and undo takes the take back');
  await page.keyboard.press('r');
  assert.equal(await page.evaluate(() => window.roam.seq.recording), true);
  await page.keyboard.down('g');
  await page.waitForTimeout(150);
  await page.keyboard.up('g');
  await page.waitForFunction(() => window.roam.seq.loop.notes.some((n) => n.note === 55));
  await page.keyboard.press('r');
  if (shots) await page.screenshot({ path: path.join(shots, 'roll.png') });
  await page.keyboard.press('Meta+z');
  assert.deepEqual(await page.evaluate(() => window.roam.seq.loop.notes.map((n) => n.note)), [60, 60]);

  step('a loop picked while playing waits for the loop to come round');
  await page.click('#dup');
  assert.equal(await page.evaluate(() => window.roam.seq.queued), 1);
  await page.waitForFunction(() => window.roam.seq.song.current === 1, null, { timeout: 4000 });
  assert.deepEqual(await page.$eval('.loop[data-loop="1"]', (b) => ['current', 'has'].map((c) => b.classList.contains(c))), [true, true]);
  await page.click('#bars [data-bars="2"]');
  assert.equal(await page.evaluate(() => window.roam.seq.loop.bars), 2);
  await page.keyboard.press('Space');
  assert.equal(await page.evaluate(() => window.roam.seq.playing), false);
  await page.waitForFunction(() => !document.querySelector('.key.on'));
  await page.keyboard.press('1');
  assert.equal(await page.evaluate(() => window.roam.seq.song.current), 0);

  step('each loop keeps its own sound, and plays with it');
  await page.keyboard.press('2');
  await page.fill('#search', 'fog');
  await page.click('.preset-pick');
  await page.fill('#search', '');
  await page.$eval('#search', (el) => el.blur());
  assert.equal(await page.textContent('.loop[data-loop="1"] .loop-sound'), 'fog bank');
  assert.equal(await page.textContent('.loop[data-loop="0"] .loop-sound'), 'amber keys');
  await page.keyboard.press('1');
  assert.equal(await page.textContent('#preset-name'), 'amber keys');
  assert.equal(await page.evaluate(() => window.roam.engine.getPatch().cutoff), await page.evaluate(() => window.roam.seq.song.loops[0].sound.patch.cutoff));
  const cutoffs = await page.evaluate(() => window.roam.seq.song.loops.slice(0, 2).map((l) => l.sound.patch.cutoff));
  assert.notEqual(cutoffs[0], cutoffs[1]);
  await page.evaluate(() => {
    const { engine } = window.roam;
    const orig = engine.playAt.bind(engine);
    window.played = new Set();
    engine.playAt = (n, v, s, e, p) => {
      window.played.add(p.cutoff);
      orig(n, v, s, e, p);
    };
  });
  await page.click('#chain');
  await page.click('#play');
  await page.waitForFunction((c) => c.every((x) => window.played.has(x)), cutoffs, { timeout: 6000 });
  await page.waitForFunction(() => window.roam.seq.song.current === 1, null, { timeout: 4000 });
  assert.equal(await page.textContent('#preset-name'), 'fog bank');
  await page.click('#play');
  await page.click('#chain');
  await page.keyboard.press('1');

  step('draw remembers the last length; a lasso selects, ⌫ deletes, a right-drag erases, undo brings them back');
  const box = await page.locator('#roll').boundingBox();
  const r16 = box.height / 16;
  const c60 = await page.locator('.key[data-note="60"]').boundingBox();
  const c64 = await page.locator('.key[data-note="64"]').boundingBox();
  const x60 = c60.x + c60.width / 2;
  const x64 = c64.x + c64.width / 2;
  await page.mouse.move(x64, box.y + r16 * 4.5);
  assert.match(await page.textContent('#where'), /^e4 · 1\.2\.1/);
  await page.mouse.down();
  await page.mouse.move(x64, box.y + r16 * 7.5, { steps: 4 });
  await page.mouse.up();
  await page.mouse.click(x64, box.y + r16 * 12.5);
  const drawn = await page.evaluate(() => window.roam.seq.loop.notes.filter((n) => n.note === 64).map((n) => [n.step, n.length]));
  assert.deepEqual(drawn, [[4, 4], [12, 4]]);
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('Meta+z');
  assert.equal(await page.evaluate(() => window.roam.seq.loop.notes.length), 2);
  await page.keyboard.press('v');
  await page.mouse.move(x60 - 30, box.y + 2);
  await page.mouse.down();
  await page.mouse.move(x60 + 30, box.y + 2, { steps: 3 });
  await page.mouse.move(x60 + 30, box.y + r16 * 2, { steps: 3 });
  await page.mouse.move(x60 - 30, box.y + r16 * 2, { steps: 3 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.roam.roll.selection.size), 1);
  assert.equal(await page.textContent('#delete'), 'delete 1');
  if (shots) await page.screenshot({ path: path.join(shots, 'lasso.png') });
  await page.keyboard.press('Backspace');
  assert.deepEqual(await page.evaluate(() => window.roam.seq.loop.notes.map((n) => n.step)), [8]);
  await page.keyboard.press('Meta+z');
  await page.mouse.move(x60, box.y + r16 * 8.5);
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  assert.deepEqual(await page.evaluate(() => window.roam.seq.loop.notes.map((n) => n.step)), [0]);
  await page.keyboard.press('Meta+z');
  assert.equal(await page.evaluate(() => window.roam.seq.loop.notes.length), 2);
  await page.keyboard.press('b');

  step('pasting or dragging notes onto notes replaces them rather than stacking them');
  await page.keyboard.press('Meta+a');
  await page.keyboard.press('Meta+c');
  await page.keyboard.press('Meta+v');
  assert.equal(await page.evaluate(() => window.roam.seq.loop.notes.length), 2);
  assert.equal(await page.evaluate(() => window.roam.roll.selection.size), 2);
  await page.keyboard.press('Escape');
  await page.mouse.move(x60, box.y + r16 * 8.3);
  await page.mouse.down();
  await page.mouse.move(x60, box.y + r16 * 0.3, { steps: 6 });
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => window.roam.seq.loop.notes.map((n) => n.step)), [0]);
  await page.keyboard.press('Meta+z');
  assert.deepEqual(await page.evaluate(() => window.roam.seq.loop.notes.map((n) => n.step).sort((a, b) => a - b)), [0, 8]);

  step('× removes a loop, and undo brings it back');
  await page.hover('.loop[data-loop="1"]');
  await page.click('.loop[data-loop="1"] .loop-remove');
  assert.equal(await page.evaluate(() => window.roam.seq.song.loops[1].notes.length), 0);
  assert.equal(await page.textContent('.loop[data-loop="1"] .loop-sound'), 'fog bank');
  await page.click('#undo');
  assert.equal(await page.evaluate(() => window.roam.seq.song.loops[1].notes.length), 2);

  step('the loops are there after a reload');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('roam:v1') ?? '{}').song?.loops?.[1]?.bars === 2);
  await page.reload();
  await page.waitForFunction(() => window.roam);
  assert.deepEqual(await page.evaluate(() => window.roam.seq.song.loops.slice(0, 2).map((l) => [l.bars, l.notes.length])), [[1, 2], [2, 2]]);

  step('the map draws lines');
  await page.click('[data-view="map"]');
  await page.waitForTimeout(100);
  const inked = await page.$eval('#contour', (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n / (d.length / 4);
  });
  assert.ok(inked > 0.01, `the canvas has lines (${inked})`);
  if (shots) await page.screenshot({ path: path.join(shots, 'map.png') });
  await page.click('[data-view="roll"]');

  step('every factory preset sounds and stays below clipping');
  const peaks = await page.evaluate(async () => {
    const { FACTORY } = await import('/src/audio/presets.ts');
    const { engine } = window.roam;
    const a = engine.analyser;
    const buf = new Float32Array(a.fftSize);
    const out = {};
    for (const p of FACTORY) {
      engine.load(p.patch, p.macros);
      for (const n of [48, 55, 64]) engine.noteOn(n, 1);
      let peak = 0;
      const until = performance.now() + Math.min(1500, 300 + p.patch.attack * 400);
      while (performance.now() < until) {
        await new Promise((r) => setTimeout(r, 20));
        a.getFloatTimeDomainData(buf);
        for (const s of buf) peak = Math.max(peak, Math.abs(s));
      }
      engine.panic();
      await new Promise((r) => setTimeout(r, 80));
      out[p.name] = Number(peak.toFixed(3));
    }
    return out;
  });
  console.log('  peaks', JSON.stringify(peaks));
  for (const [name, peak] of Object.entries(peaks)) assert.ok(peak > 0.02 && peak < 0.99, `${name} peaks at ${peak}`);

  step('a narrow screen stacks the list above the instrument');
  if (shots) {
    await page.click('#play');
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(shots, 'wide.png') });
    await page.click('#play');
    await page.setViewportSize({ width: 420, height: 900 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(shots, 'narrow.png'), fullPage: true });
  }

  assert.deepEqual(errors, []);
  console.log('ok');
} catch (e) {
  failed = true;
  console.error(e);
  if (errors.length) console.error('page errors:', errors);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
