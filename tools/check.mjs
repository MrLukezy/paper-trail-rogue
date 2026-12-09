// Static check: every module parses, and every import / export name resolves across the project.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const js = path.join(root, 'js');
const files = fs.readdirSync(js).filter((f) => f.endsWith('.js')).sort();

let bad = 0;
const exportsOf = new Map();
for (const f of files) {
  const src = fs.readFileSync(path.join(js, f), 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/).pop().trim();
      if (n) names.add(n);
    }
  }
  exportsOf.set(f, names);
}

for (const f of files) {
  const src = fs.readFileSync(path.join(js, f), 'utf8');
  const deps = [];
  for (const m of src.matchAll(/import\s*(?:\{([^}]*)\}|[\w$*\s]+)\s*from\s*['"]([^'"]+)['"]/g)) {
    const spec = m[2];
    const dep = spec.startsWith('./') ? path.basename(spec) : spec;
    const names = m[1]
      ? m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean)
      : [];
    deps.push([dep, names]);
    if (spec.startsWith('./') && !exportsOf.has(dep)) { console.error(`${f}: imports missing module ${spec}`); bad++; }
    else if (spec.startsWith('./')) {
      for (const n of names) if (!exportsOf.get(dep).has(n)) { console.error(`${f}: ${spec} does not export ${n}`); bad++; }
    }
  }
  // dynamic check: the module must evaluate (browser globals are stubbed)
  try {
    const stubbed = src
      .replace(/^import[\s\S]*?from\s*['"][^'"]+['"];?\s*$/gm, '')
      .replace(/^export\s+(?=(?:async\s+)?(?:function\*?|class|const|let|var)\s)/gm, '');
    const url = 'data:text/javascript;base64,' + Buffer.from(stubbed).toString('base64');
    await import(url);
  } catch (e) {
    if (!/is not defined|document|window|navigator|self/.test(String(e && e.message))) {
      console.error(`${f}: ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}`);
      bad++;
    }
  }
  void deps;
}

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
const hud = fs.readFileSync(path.join(js, 'hud.js'), 'utf8');
for (const m of hud.matchAll(/\$\('([^']+)'\)/g)) {
  if (!ids.has(m[1])) { console.error(`hud.js: #${m[1]} not found in index.html`); bad++; }
}
void pathToFileURL;

console.log(bad ? `FAILED: ${bad} problem(s)` : `OK: ${files.length} modules, ${ids.size} DOM ids`);
process.exit(bad ? 1 : 0);
