// Lists every runtime file with its size; used by the in-app offline download.
import { readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
const files = [];
for (const dir of ['models', 'volumes', 'tracking', 'wasm', 'licenses'])
  for (const f of readdirSync(`public/${dir}`)) {
    if (dir === 'wasm' && f.includes('module')) continue;
    files.push({ path: `${dir}/${f}`, bytes: statSync(`public/${dir}/${f}`).size });
  }
for (const f of ['index.html', 'sw.js']) {
  const p = existsSync(`dist/${f}`) ? `dist/${f}` : f;
  files.push({ path: f, bytes: statSync(existsSync(p) ? p : `public/${f}`).size });
}
writeFileSync('public/offline-manifest.json', JSON.stringify({ version: '1.0.0', files }, null, 1));
console.log(files.length, 'files', (files.reduce((a, f) => a + f.bytes, 0) / 1e6).toFixed(1), 'MB');
