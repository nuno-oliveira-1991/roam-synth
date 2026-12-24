import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function read(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWAVE');
  const rate = b.readUInt32LE(24);
  const frames = (b.length - 44) / 6;
  assert.equal(b.readUInt32LE(40), b.length - 44);
  const at = (i) => b.readIntLE(44 + i * 6, 3) / 8388607;
  let peak = 0;
  for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(at(i)));
  return { seconds: frames / rate, peak, at, frames };
}

export default async function exports({ page, step }) {
  await page.mouse.click(1000, 30);
  await page.evaluate(() => {
    const { seq } = window.roam;
    seq.song.bpm = 120;
    seq.song.loops[0].notes = [{ step: 0, length: 14, note: 48, velocity: 0.8 }];
    seq.song.loops[1].notes = [{ step: 4, length: 4, note: 60, velocity: 0.8 }];
    seq.song.loops[1].bars = 2;
  });
  const save = async (click) => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), click()]);
    return { name: d.suggestedFilename(), ...read(await d.path()) };
  };

  step('tape records what is heard to a wav');
  await page.click('#tape');
  await page.waitForFunction(() => window.roam.tape.running);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.roam.tape.seconds > 1.5);
  const taped = await save(() => page.click('#tape'));
  await page.keyboard.press('Space');
  assert.match(taped.name, /^roam-untitled-.*\.wav$/);
  assert.ok(taped.seconds > 1.3 && taped.seconds < 6 && taped.peak > 0.05, `${taped.seconds}s, peak ${taped.peak}`);

  step('wav makes one whole round of the loops, and its end runs into its start');
  const round = await save(() => page.click('#wav'));
  assert.equal(round.name, 'untitled-120bpm.wav');
  assert.ok(Math.abs(round.seconds - 4) < 0.001, `${round.seconds}s`);
  assert.ok(round.peak > 0.1 && round.peak < 1);
  let jump = 0;
  for (let i = 1; i < round.frames; i++) jump = Math.max(jump, Math.abs(round.at(i) - round.at(i - 1)));
  const seam = Math.abs(round.at(0) - round.at(round.frames - 1));
  assert.ok(seam <= jump, `the seam jumps ${seam}, the most inside is ${jump}`);

  step('stems makes a file of each loop, all as long as the round');
  await page.waitForFunction(() => !document.querySelector('#stems')?.disabled);
  const stems = [];
  page.on('download', (d) => stems.push(d));
  await page.click('#stems');
  await page.waitForFunction(() => !document.querySelector('#stems')?.disabled, null, { timeout: 40000 });
  while (stems.length < 2) await page.waitForTimeout(50);
  for (const d of stems) {
    const stem = read(await d.path());
    assert.match(d.suggestedFilename(), /^untitled-120bpm-[12]-amber-keys\.wav$/);
    assert.ok(Math.abs(stem.seconds - 4) < 0.001 && stem.peak > 0.05);
  }

  step('export trip makes a zip with a loop for each place, and a list of the stops');
  await page.keyboard.press('i');
  assert.equal(await page.isDisabled('#trip-export'), true);
  await page.evaluate(() => {
    const { atlas, seq, state } = window.roam;
    const made = (name, bpm) => {
      const song = structuredClone(seq.song);
      song.bpm = bpm;
      return atlas.add(name, song).id;
    };
    const [a, b] = [made('été one', 120), made('two', 240)];
    for (const id of [a, b, a]) atlas.addStop(id);
    state.trip[1].bars = 64;
    document.querySelector('[data-blend="4"]').click();
    document.querySelector('[data-fade="short"]').click();
    document.querySelector('#place-new').click();
  });
  const [zipped] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), page.click('#trip-export')]);
  assert.equal(zipped.suggestedFilename(), 'roam-trip.zip');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roam-trip-'));
  try {
    const file = await zipped.path();
    assert.match(execFileSync('unzip', ['-t', file], { encoding: 'utf8' }), /No errors detected/);
    execFileSync('unzip', ['-q', file, '-d', dir]);
    const plan = JSON.parse(fs.readFileSync(path.join(dir, 'trip.json'), 'utf8'));
    const [one, two] = ['01-ete-one-120bpm.wav', '02-two-240bpm.wav'];
    assert.deepEqual([plan.blendBars, plan.fadeShare, plan.stops.map((s) => s.file)], [4, 0.25, [one, two, one]]);
    assert.deepEqual([plan.stops[1].stayBars, plan.stops[1].staySeconds, plan.stops[1].loopBars, plan.stops[1].loopSeconds], [64, 64, 2, 2]);
    assert.equal(fs.readdirSync(dir).length, 3);
    for (const [name, seconds] of [[one, 4], [two, 2]]) {
      const song = read(path.join(dir, name));
      assert.ok(Math.abs(song.seconds - seconds) < 0.001 && song.peak > 0.05, `${name} ${song.seconds}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
  await page.waitForFunction(() => document.querySelector('#trip-export')?.textContent === 'export trip' && !document.querySelector('#trip-export').disabled);
}
