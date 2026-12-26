// Machine-readable asset manifest with checksums of every shipped binary asset.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const base = JSON.parse(readFileSync('src/anatomy/asset-manifest.json', 'utf8'));
const origin = (p) => p.startsWith('tracking/') || p.startsWith('wasm/') ? 'MediaPipe' : p.includes('mni') ? 'MNI ICBM152' : 'BodyParts3D';
const files = ['models', 'volumes', 'tracking', 'wasm'].flatMap((d) => readdirSync(`public/${d}`).map((f) => {
  const path = `${d}/${f}`, data = readFileSync(`public/${path}`);
  return { path, asset: origin(path), bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
}));
mkdirSync('public/data', { recursive: true });
writeFileSync('public/data/asset-manifest.json', JSON.stringify({
  downloadDate: '2026-12-26 (sandbox clock)',
  sourceArchives: [
    { file: 'isa_BP3D_4.0_obj_99.zip', sha256: 'ac7d9ab0b3d75b4c75445f0f39e3782f309bbb321d2191f449773107ae504793' },
    { file: 'partof_BP3D_4.0_obj_99.zip', sha256: '1fba9424c85fafa28ccebf939fd4a6b36cce216f51ae5936f790b0419cccee11' },
    { file: 'mni_icbm152_nlin_sym_09c_nifti.zip', sha256: 'ed981b4611ddd797a22f539035979723ecb1badebd06dcd85df149b5ef00890d' },
  ],
  assets: base.assets, files,
}, null, 1));
console.log('manifest:', files.length, 'files');
