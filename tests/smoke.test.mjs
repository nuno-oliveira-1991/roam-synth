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

const server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 5190, strictPort: false } });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5190/';
const args = ['--autoplay-policy=no-user-gesture-required', ...(process.env.FAKE_AUDIO ? ['--disable-audio-output'] : [])];
const browser = await chromium.launch({ headless: true, args }).catch((e) => {
  const exe = /Executable doesn't exist/.test(e.message) && findChrome();
  if (!exe) throw e;
  return chromium.launch({ headless: true, args, executablePath: exe });
});
const names = ['keys', 'loops', 'long', 'dynamics', 'layers', 'places', 'kept', 'tabs', 'trips', 'roam', 'lands', 'themes', 'world', 'export', 'levels', 'sleep', 'screens', 'phone'];
const asked = process.argv.slice(2);
const parts = asked.length ? asked : names;
const AT_ONCE = Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 3)));

async function play(name) {
  const { default: part } = await import(`./parts/${name}.mjs`);
  const lines = [];
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  ctx.setDefaultTimeout(10000);
  ctx.on('weberror', (e) => errors.push(e.error().message));
  ctx.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await ctx.addInitScript(() => {
    if (location.protocol === 'about:' || localStorage.getItem('roam:v1') || localStorage.getItem('loam:v1')) return;
    localStorage.setItem('roam:v1', '{"edited":false}');
  });
  const page = await ctx.newPage();
  const since = Date.now();
  let failure = null;
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.roam);
    await part({
      page,
      step: (s) => lines.push(`  · ${s}`),
      shot: async (file, options = {}) => {
        if (shots) await page.screenshot({ path: path.join(shots, `${file}.png`), ...options });
      },
    });
    if (errors.length) throw new Error('page errors');
  } catch (e) {
    failure = e;
  }
  await ctx.close();
  console.log(`${name} ${failure ? 'failed' : 'ok'} · ${((Date.now() - since) / 1000).toFixed(1)}s`);
  for (const l of lines) console.log(l);
  if (failure) console.error(failure, errors);
  return !failure;
}

const unknown = parts.filter((p) => !names.includes(p));
if (unknown.length) console.error(`no such part: ${unknown.join(', ')}`);
const queue = parts.filter((p) => names.includes(p));
let passed = !unknown.length;
try {
  const warm = await browser.newPage();
  await warm.goto(url);
  await warm.waitForFunction(() => window.roam);
  await warm.close();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let name = queue.shift(); name; name = queue.shift()) if (!(await play(name))) passed = false;
    }),
  );
} finally {
  await browser.close();
  await server.close();
}
console.log(passed ? 'ok' : 'failed');
process.exit(passed ? 0 : 1);
