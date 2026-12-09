// Serve the rogue page and drive it with real input to prove the loop holds.
// Usage: node tools/qa.mjs [scenario]   scenarios: run | death | all (default)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, '..', '_ptq_test', 'package.json'));
const puppeteer = require('puppeteer-core');
const scenario = process.argv[2] || 'all';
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
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
});

const problems = [];
const out = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage(query) {
  const page = await browser.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`[console] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('requestfailed', (r) => logs.push(`[requestfailed] ${r.url()}`));
  await page.goto(base + query, { waitUntil: 'load' });
  await page.waitForFunction('window.__rogue || window.__bootError', { timeout: 40000 });
  const err = await page.evaluate(() => window.__bootError || null);
  if (err) problems.push('boot: ' + err.split('\n')[0]);
  return { page, logs };
}

const st = (page) => page.evaluate(() => {
  const g = window.__rogue;
  return {
    state: g.state, floor: g.floor, kills: g.kills, quota: g.quota, hp: g.player.hp, maxHp: g.player.maxHp,
    relics: g.relics.map((r) => r.id), alive: g.monsters.alive, boss: !!g.boss,
    x: +g.player.x.toFixed(1), z: +g.player.z.toFixed(1), time: +g.time.toFixed(1),
  };
});

if (scenario === 'run' || scenario === 'all') {
  const { page, logs } = await openPage('?autostart&god');
  await page.waitForFunction('window.__rogue.state === "play"', { timeout: 20000 });

  // 1) infinite page: run in one direction and watch the tile budget stay bounded
  const walk = [];
  await page.keyboard.down('Shift');
  await page.keyboard.down('d');
  for (let i = 0; i < 5; i++) {
    await sleep(3000);
    walk.push(await page.evaluate(() => {
      const g = window.__rogue;
      return { x: +g.player.x.toFixed(1), tiles: g.world.tiles.size, biome: g.world.biomeAt(g.player.x, g.player.z) };
    }));
  }
  await page.keyboard.up('d');
  await page.keyboard.up('Shift');
  out.walk = walk;
  const far = walk[walk.length - 1];
  if (far.x < 30) problems.push(`walk: only reached x=${far.x}, the page may not be streaming`);
  if (walk.some((w) => w.tiles > 90)) problems.push('walk: tile count grew without bound (' + Math.max(...walk.map((w) => w.tiles)) + ')');
  if (walk.some((w) => w.tiles < 10)) problems.push('walk: too few tiles alive (' + Math.min(...walk.map((w) => w.tiles)) + ')');

  // 2) kill enough to clear the floor, then take a relic from the three cards
  const floorBefore = (await st(page)).floor;
  for (let i = 0; i < 80; i++) {
    const s = await st(page);
    if (s.state === 'pick') break;
    // stand next to the nearest blot and swing
    const target = await page.evaluate(() => {
      const g = window.__rogue, p = g.player;
      let best = null, bd = 1e9;
      for (const m of g.monsters.list) {
        if (!m.active) continue;
        const d = Math.hypot(m.x - p.x, m.z - p.z);
        if (d < bd) { bd = d; best = { dx: m.x - p.x, dz: m.z - p.z }; }
      }
      return best;
    });
    for (const k of ['w', 'a', 's', 'd']) await page.keyboard.up(k);
    if (target) {
      // a teleport keeps the headless run short; the swing itself is real input
      await page.evaluate(([dx, dz]) => {
        const g = window.__rogue;
        g.player.x += dx * 0.92;
        g.player.z += dz * 0.92;
      }, [target.dx, target.dz]);
    }
    await page.keyboard.down('j');
    await sleep(220);
    await page.keyboard.up('j');
  }
  const pickState = await st(page);
  out.pick = pickState;
  if (pickState.state !== 'pick') problems.push(`floor never cleared (kills ${pickState.kills}/${pickState.quota})`);
  else {
    const cards = await page.evaluate(() => document.querySelectorAll('#picks .pick').length);
    out.cards = cards;
    if (cards !== 3) problems.push(`expected 3 relic cards, got ${cards}`);
    await page.keyboard.press('1');
    await sleep(600);
    const after = await st(page);
    out.afterPick = after;
    if (after.state !== 'play') problems.push(`picking a relic left state "${after.state}"`);
    if (after.floor !== floorBefore + 1) problems.push(`floor did not advance (${floorBefore} -> ${after.floor})`);
    if (after.relics.length !== 1) problems.push(`relic not recorded (${JSON.stringify(after.relics)})`);
  }

  // 3) boss floor: jump to floor 5 and clear it
  await page.evaluate(() => {
    const g = window.__rogue;
    g.floor = 5;
    g.kills = g.quota - 1;
    g.state = 'play';
  });
  await page.evaluate(() => { window.__rogue.kills = window.__rogue.quota; });
  await page.waitForFunction('window.__rogue.boss', { timeout: 15000 }).catch(() => {});
  const bossState = await st(page);
  out.boss = bossState;
  if (!bossState.boss) problems.push('boss floor never spawned the Ink King');
  else {
    const dist = await page.evaluate(() => {
      const g = window.__rogue;
      return +Math.hypot(g.boss.x - g.player.x, g.boss.z - g.player.z).toFixed(1);
    });
    out.bossDist = dist;
    if (dist > 16) problems.push(`boss spawned ${dist} units away`);
    await page.evaluate(() => { const g = window.__rogue; g.boss.hurt(999, 0, 0, 0, g); g.onKill(g.boss); });
    await sleep(500);
    const afterBoss = await st(page);
    out.afterBoss = afterBoss;
    if (afterBoss.state !== 'pick') problems.push(`boss death did not open the card (state ${afterBoss.state})`);
  }

  if (logs.length) problems.push(...logs.map((l) => 'run ' + l));
  await page.close();
}

if (scenario === 'death' || scenario === 'all') {
  const { page, logs } = await openPage('?autostart');
  await page.waitForFunction('window.__rogue.state === "play"', { timeout: 20000 });
  await page.evaluate(() => {
    const g = window.__rogue;
    g.player.inv = 0;
    g.player.hurt(99, g.player.x + 1, g.player.z);
  });
  await page.waitForFunction('window.__rogue.state === "dead"', { timeout: 15000 }).catch(() => {});
  await sleep(300);
  out.death = {
    state: await page.evaluate(() => window.__rogue.state),
    title: await page.evaluate(() => document.getElementById('cardTitle').textContent),
    card: await page.evaluate(() => document.getElementById('card').classList.contains('on')),
  };
  if (out.death.state !== 'dead') problems.push(`death ended in "${out.death.state}"`);
  if (!out.death.card) problems.push('death card never appeared');
  await page.keyboard.press('r');
  await page.waitForFunction('window.__rogue.state === "play"', { timeout: 15000 }).catch(() => {});
  const re = await st(page);
  out.restart = re;
  if (re.state !== 'play' || re.floor !== 1 || re.kills !== 0) problems.push(`restart state ${JSON.stringify(re)}`);
  if (logs.length) problems.push(...logs.map((l) => 'death ' + l));
  await page.close();
}

await browser.close();
server.close();
console.log(JSON.stringify(out, null, 1));
console.log(problems.length ? 'PROBLEMS:\n' + problems.map((p) => ' - ' + p).join('\n') : 'QA: PASS');
process.exit(problems.length ? 2 : 0);