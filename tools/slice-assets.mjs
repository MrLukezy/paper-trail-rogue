// Slice the generated 3x3 icon sheet into nine relic icons, and copy the key art into assets/.
// Usage: node tools/slice-assets.mjs <sheet.png> <keyart.png>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, '..', '_ptq_test', 'package.json'));
const puppeteer = require('puppeteer-core');

const [sheet, keyart] = process.argv.slice(2);
if (!sheet) {
  console.error('usage: node tools/slice-assets.mjs <sheet.png> [keyart.png]');
  process.exit(1);
}
const outDir = path.join(root, 'assets');
fs.mkdirSync(outDir, { recursive: true });

// reading order of the sheet -> relic ids (the tenth relic keeps its drawn glyph)
const IDS = ['edge', 'reach', 'feather', 'paper', 'quill', 'tumble', 'blood', 'burst', 'scrap'];
const SIZE = 256;
const INSET = 0.055;   // trim a little of each cell so neighbouring edges never leak in

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage();
const toUrl = (p) => 'file:///' + path.resolve(p).replace(/\\/g, '/');
await page.goto(toUrl(sheet));

const crops = await page.evaluate(async ([ids, size, inset]) => {
  const img = document.querySelector('img');
  await img.decode();
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const cw = W / 3;
  const ch = H / 3;
  const out = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      const sx = c * cw + cw * inset;
      const sy = r * ch + ch * inset;
      const sw = cw * (1 - inset * 2);
      const sh = ch * (1 - inset * 2);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);
      out.push({ id: ids[r * 3 + c], data: canvas.toDataURL('image/png') });
    }
  }
  return out;
}, [IDS, SIZE, INSET]);

for (const { id, data } of crops) {
  const file = path.join(outDir, `relic-${id}.png`);
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
  console.log('wrote', path.relative(root, file), `${SIZE}x${SIZE}`);
}

if (keyart) {
  const dest = path.join(outDir, 'keyart.png');
  fs.copyFileSync(keyart, dest);
  const kb = Math.round(fs.statSync(dest).size / 1024);
  console.log('wrote', path.relative(root, dest), `${kb} KB`);
}
await browser.close();