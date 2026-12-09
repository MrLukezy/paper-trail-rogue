// Screenshots + asset sanity for the rogue: title art, in-run HUD, the relic card offer.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, '..', '_ptq_test', 'package.json'));
const puppeteer = require('puppeteer-core');
const outDir = path.join(root, '_shots');
fs.mkdirSync(outDir, { recursive: true });
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('requestfailed', (r) => problems.push('requestfailed: ' + r.url()));
page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });

await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction('window.__rogue', { timeout: 40000 });
await new Promise((r) => setTimeout(r, 1800));
await page.screenshot({ path: path.join(outDir, '01-title.png') });

// the generated art must actually decode, not just be referenced
const art = await page.evaluate(async () => {
  const probe = (src) => new Promise((res) => {
    const i = new Image();
    i.onload = () => res({ src, w: i.naturalWidth, h: i.naturalHeight });
    i.onerror = () => res({ src, w: 0, h: 0 });
    i.src = src;
  });
  const ids = ['edge', 'reach', 'feather', 'paper', 'quill', 'tumble', 'blood', 'burst', 'scrap'];
  const out = await Promise.all([...ids.map((i) => probe(`assets/relic-${i}.png`)), probe('assets/keyart.png')]);
  const title = getComputedStyle(document.getElementById('title'), '::before').backgroundImage;
  return { files: out, titleArt: title };
});
for (const f of art.files) if (!f.w) problems.push('asset failed to load: ' + f.src);
if (!/keyart/.test(art.titleArt)) problems.push('title key art is not applied via CSS');

await page.keyboard.press('Enter');
await new Promise((r) => setTimeout(r, 1600));
// walk a little so tiles are alive
await page.keyboard.down('d');
await new Promise((r) => setTimeout(r, 2500));
await page.keyboard.up('d');
await page.screenshot({ path: path.join(outDir, '02-play.png') });

// push the current floor to completion to photograph the card offer
await page.evaluate(() => {
  const g = window.__rogue;
  g.kills = g.quota;
});
await new Promise((r) => setTimeout(r, 1200));
await page.screenshot({ path: path.join(outDir, '03-cards.png') });

const stat = await page.evaluate(() => {
  const g = window.__rogue;
  return {
    state: g.state, floor: g.floor, tiles: g.world.tiles.size,
    cards: document.querySelectorAll('#picks .pick').length,
    iconsLoaded: [...document.querySelectorAll('#picks img')].every((i) => i.naturalWidth > 0),
  };
});

await page.setViewport({ width: 1280, height: 720 });
await new Promise((r) => setTimeout(r, 700));
await page.screenshot({ path: path.join(outDir, '04-720p.png') });

console.log(JSON.stringify({ art: art.files.map((f) => `${f.src} ${f.w}x${f.h}`), stat }, null, 1));
console.log(problems.length ? 'PROBLEMS:\n' + problems.map((p) => ' - ' + p).join('\n') : 'shots: PASS');
await browser.close();
server.close();
process.exit(problems.length ? 2 : 0);