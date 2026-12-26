// Meshopt-compress the raw GLB files produced by build_assets.py
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { readdirSync, unlinkSync, statSync } from 'node:fs';

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
for (const f of readdirSync('public/models').filter((n) => n.endsWith('.raw.glb'))) {
  const doc = await io.read(`public/models/${f}`);
  await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14 }));
  const out = `public/models/${f.replace('.raw.glb', '.glb')}`;
  await io.write(out, doc);
  console.log(out, (statSync(out).size / 1e6).toFixed(2), 'MB');
  unlinkSync(`public/models/${f}`);
}
