import assert from 'node:assert/strict';

export default async function sleep({ page, step }) {
  const tab = await page.context().newPage();
  await tab.clock.install();
  await tab.addInitScript(() => {
    const input = { name: 'little keys', onmidimessage: null };
    window.midi = (...data) => input.onmidimessage({ data });
    navigator.requestMIDIAccess = async () => ({ inputs: new Map([['1', input]]), onstatechange: null });
  });
  await tab.goto(page.url());
  await tab.waitForFunction(() => window.roam);
  const audio = () => tab.evaluate(() => window.roam.engine.ctx.state);
  const later = async (seconds) => {
    await tab.clock.fastForward(seconds * 1000);
    await page.waitForTimeout(50);
    return audio();
  };
  await tab.mouse.click(1000, 30);
  await tab.waitForFunction(() => window.roam.engine.awake);
  await tab.evaluate(() => window.roam.engine.setMacro('space', 0));

  step('the audio sleeps after a minute of silence, and a key wakes it and sounds');
  assert.equal(await later(50), 'running');
  assert.equal(await later(15), 'suspended');
  await tab.keyboard.down('a');
  await tab.waitForFunction(() => window.roam.engine.awake && window.roam.engine.level() > 0.005);

  step('it stays awake while a note is held, the loops play or the tape runs');
  assert.equal(await later(130), 'running');
  await tab.keyboard.up('a');
  await tab.waitForFunction(() => window.roam.engine.sounding === 0 && window.roam.engine.level() < 0.0001);
  await tab.keyboard.press('Space');
  await tab.waitForFunction(() => window.roam.seq.playing);
  assert.equal(await later(130), 'running');
  await tab.keyboard.press('Space');
  await tab.click('#tape');
  await tab.waitForFunction(() => window.roam.tape.running);
  assert.equal(await later(130), 'running');
  await Promise.all([tab.waitForEvent('download'), tab.click('#tape')]);

  step('moving the pointer wakes it, and so does a midi note');
  await tab.waitForFunction(() => !window.roam.tape.running);
  assert.equal(await later(65), 'suspended');
  await tab.mouse.move(700, 300);
  await tab.waitForFunction(() => window.roam.engine.awake);
  assert.equal(await later(65), 'suspended');
  assert.equal(await tab.textContent('#midi'), 'midi little keys');
  await tab.evaluate(() => window.midi(0x90, 60, 100));
  await tab.waitForFunction(() => window.roam.engine.awake && window.roam.engine.level() > 0.005);
  await tab.evaluate(() => window.midi(0x80, 60, 0));
  await tab.waitForFunction(() => window.roam.engine.sounding === 0);
}
