// Lists every runtime file with its size; used by the in-app offline download. Run after `npm run build`, then build again.
import { readdirSync, statSync, writeFileSync } from 'node:fs';
const files = [];
for (const dir of ['models', 'volumes', 'tracking', 'wasm', 'vision', 'licenses'])
  for (const f of readdirSync(`public/${dir}`).sort()) files.push({ path: `${dir}/${f}`, bytes: statSync(`public/${dir}/${f}`).size });
files.push({ path: 'index.html', bytes: statSync('dist/index.html').size }, { path: 'sw.js', bytes: statSync('public/sw.js').size });
writeFileSync('public/offline-manifest.json', JSON.stringify({ version: '2.0.0', files }, null, 1));
console.log(files.length, 'files', (files.reduce((a, f) => a + f.bytes, 0) / 1e6).toFixed(1), 'MB');
