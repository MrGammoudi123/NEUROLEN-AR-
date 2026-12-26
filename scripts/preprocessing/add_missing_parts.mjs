// Adds BodyParts3D parts that the original pipeline omitted (orbital gyri, optic chiasm, mammillary bodies).
// Run once after build_assets.py: node scripts/preprocessing/add_missing_parts.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const DIR = new URL('./extra/', import.meta.url).pathname;
const ORIGIN = [0, 100, 1540];
const PARTS = [
  ['orbital_', 'orbital gyri', 'Gyri orbitales', 'cortex', 'Cerebral hemisphere', 'FMA256194', ['FJ1793', 'FJ1794'], ['#5b8fbd', '#74a6cf'], 'Gyri on the underside of the frontal lobe, resting on the orbital roof. Orbitofrontal cortex takes part in networks for reward evaluation and decision making.'],
  ['chiasm_', 'optic chiasm (half)', 'Chiasma opticum', 'deep', 'Diencephalon', 'optic chiasm', ['FJ1771', 'FJ1818'], ['#e6d36b', '#f0df80'], 'Where fibres from the nasal halves of both retinas cross, anterior to the pituitary stalk.'],
  ['mammillary_', 'mammillary body', 'Corpus mamillare', 'deep', 'Diencephalon', 'mammillary body', ['FJ1768', 'FJ1815'], ['#d17b9f', '#de8fb0'], 'A small rounded nucleus of the hypothalamus that receives fibres from the fornix and takes part in memory circuits.'],
];

const toModel = ([x, y, z]) => { const r = -x, a = -y, s = z; return [ORIGIN[0] - r, s - ORIGIN[2], a - ORIGIN[1]]; }; // LPS -> RAS -> model
function readObj(id) {
  const v = [], f = [];
  for (const line of readFileSync(`${DIR}${id}.obj`, 'utf8').split('\n')) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'v') v.push(toModel(t.slice(1, 4).map(Number)));
    else if (t[0] === 'f') { const i = t.slice(1).map((s) => parseInt(s, 10) - 1); for (let k = 2; k < i.length; k++) f.push(i[0], i[k - 1], i[k]); }
  }
  // weld identical vertices so normals are smooth
  const map = new Map(), pos = [], remap = v.map((p) => { const key = p.map((n) => n.toFixed(3)).join(); if (!map.has(key)) { map.set(key, pos.length); pos.push(p); } return map.get(key); });
  return { pos, idx: f.map((i) => remap[i]) };
}
function orient(m) { // outward winding (positive signed volume) after the handedness changes above
  let vol = 0;
  for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => m.pos[m.idx[i + k]]); vol += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
  if (vol < 0) for (let i = 0; i < m.idx.length; i += 3) [m.idx[i + 1], m.idx[i + 2]] = [m.idx[i + 2], m.idx[i + 1]];
  return m;
}
function normals(m) {
  const n = m.pos.map(() => [0, 0, 0]);
  for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.pos[m.idx[i + k]]);
    const u = b.map((q, k) => q - a[k]), w = c.map((q, k) => q - a[k]);
    const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) n[m.idx[i + k]][j] += x[j];
  }
  return n.map((v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); });
}

// ---- label volume
const file = 'public/volumes/anatomy_labels.nii.bin';
const nii = gunzipSync(readFileSync(file));
const dv = new DataView(nii.buffer, nii.byteOffset);
const offset = dv.getFloat32(108, true), dims = [dv.getInt16(42, true), dv.getInt16(44, true), dv.getInt16(46, true)];
const data = nii.subarray(offset);
const LO = [-86, -54, 1410];
function voxelise(m, label) { // parity along S, same method as build_assets.py
  const ras = m.pos.map(([x, y, z]) => [ORIGIN[0] - x - LO[0] + 0.000137, ORIGIN[1] + z - LO[1] + 0.000291, ORIGIN[2] + y - LO[2]]);
  const columns = new Map();
  for (let t = 0; t < m.idx.length; t += 3) {
    const [p, q, r] = [0, 1, 2].map((k) => ras[m.idx[t + k]]);
    const den = (q[1] - r[1]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[1] - r[1]);
    if (Math.abs(den) < 1e-12) continue;
    for (let x = Math.ceil(Math.min(p[0], q[0], r[0])); x <= Math.floor(Math.max(p[0], q[0], r[0])); x++)
      for (let y = Math.ceil(Math.min(p[1], q[1], r[1])); y <= Math.floor(Math.max(p[1], q[1], r[1])); y++) {
        const a = ((q[1] - r[1]) * (x - r[0]) + (r[0] - q[0]) * (y - r[1])) / den, b = ((r[1] - p[1]) * (x - r[0]) + (p[0] - r[0]) * (y - r[1])) / den, c = 1 - a - b;
        if (a < 0 || b < 0 || c < 0) continue;
        const key = x * dims[1] + y;
        if (!columns.has(key)) columns.set(key, []);
        columns.get(key).push(a * p[2] + b * q[2] + c * r[2]);
      }
  }
  let count = 0;
  for (const [key, zs] of columns) {
    zs.sort((a, b) => a - b);
    const x = Math.floor(key / dims[1]), y = key % dims[1];
    for (let k = 0; k + 1 < zs.length; k += 2)
      for (let z = Math.max(0, Math.ceil(zs[k])); z <= Math.min(dims[2] - 1, Math.floor(zs[k + 1])); z++) {
        const i = x + dims[0] * (y + dims[1] * z);
        if (!data[i]) { data[i] = label; count++; } // never overwrite an existing structure
      }
  }
  return count;
}
const occupied = ([x, y, z]) => {
  const i = Math.round(ORIGIN[0] - x - LO[0]), j = Math.round(ORIGIN[1] + z - LO[1]), k = Math.round(ORIGIN[2] + y - LO[2]);
  return i >= 0 && j >= 0 && k >= 0 && i < dims[0] && j < dims[1] && k < dims[2] && data[i + dims[0] * (j + dims[1] * k)] > 0;
};

// ---- build
const json = 'src/anatomy/structures.json';
const records = JSON.parse(readFileSync(json, 'utf8'));
const list = Array.isArray(records) ? records : records.structures;
if (list.some((s) => s.id.startsWith('orbital_'))) { console.log('already added'); process.exit(0); }
let label = Math.max(...list.map((s) => s.label));
const meshes = [];
for (const [prefix, name, latin, group, parent, concept, ids, colors, description] of PARTS) {
  for (const id of ids) {
    const m = orient(readObj(id));
    const c = [0, 1, 2].map((k) => m.pos.reduce((a, p) => a + p[k], 0) / m.pos.length);
    const side = c[0] > 0 ? 'left' : 'right';
    const s = { id: prefix + side[0], name: `${side[0].toUpperCase()}${side.slice(1)} ${name}`, latin, group, side, parent, color: colors[side === 'left' ? 0 : 1], label: ++label, description,
      source: `BodyParts3D 4.0 · ${concept.startsWith('FMA') ? concept : concept} · elements ${id}`,
      centroid: c.map((v) => +v.toFixed(2)), min: [0, 1, 2].map((k) => +Math.min(...m.pos.map((p) => p[k])).toFixed(2)), max: [0, 1, 2].map((k) => +Math.max(...m.pos.map((p) => p[k])).toFixed(2)), voxels: 0 };
    s.voxels = voxelise(m, s.label);
    list.push(s);
    meshes.push({ s, m });
  }
}
writeFileSync(file, gzipSync(nii, { level: 9 }));
writeFileSync(json, JSON.stringify(records, null, 1));

await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
for (const lod of ['high', 'lite']) {
  const path = `public/models/brain_${lod}.glb`;
  const doc = await io.read(path);
  const root = doc.getRoot(), scene = root.listScenes()[0], buffer = root.listBuffers()[0];
  const material = root.listMaterials()[0] ?? null;
  for (const { s, m } of meshes) {
    let idx = Uint32Array.from(m.idx);
    if (lod === 'lite') idx = MeshoptSimplifier.simplify(idx, Float32Array.from(m.pos.flat()), 3, Math.floor(idx.length * 0.45 / 3) * 3, 0.02)[0];
    const n = normals(m);
    // vertex colour carries baked occlusion, estimated from neighbouring occupancy
    const color = new Uint8Array(m.pos.length * 4);
    m.pos.forEach((p, i) => {
      let blocked = 0;
      for (const d of [2.5, 5, 9]) if (occupied(p.map((q, k) => q + n[i][k] * d))) blocked++;
      const v = Math.round(255 * (1 - blocked * 0.17));
      color.set([v, v, v, 255], i * 4);
    });
    const acc = (type, array, normalized = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
    const prim = doc.createPrimitive().setIndices(acc('SCALAR', idx)).setAttribute('POSITION', acc('VEC3', Float32Array.from(m.pos.flat())))
      .setAttribute('NORMAL', acc('VEC3', Float32Array.from(n.flat()))).setAttribute('COLOR_0', acc('VEC4', color, true));
    if (material) prim.setMaterial(material);
    scene.addChild(doc.createNode(s.id).setMesh(doc.createMesh(s.id).addPrimitive(prim)));
  }
  await io.write(path, doc);
}
for (const { s } of meshes) console.log(s.id, s.voxels, 'voxels', s.centroid);
