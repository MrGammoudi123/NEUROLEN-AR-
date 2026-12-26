import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { BY_ID, BY_LABEL, STRUCTURES } from '../../src/anatomy';
import { applyAffine, invertAffine, lpsToRas, mirrorX, modelToRas, rasToModel, type Vec3 } from '../../src/registration/transforms';
import { clampOffset, directionLetter, modelToPixel, obliqueNormal, pixelToModel, planeBasis, PLANE_NORMALS, renderSlice, windowLevel, type SliceSpec } from '../../src/slicing/slicer';
import { loadVolume, parseNifti, sampleLinear, sampleNearest, voxelToWorld, worldToVoxel } from '../../src/volumes/nifti';

/** Asymmetric validation volume: anisotropic spacing, flipped first axis, distinct landmarks. */
function makeNifti({ sform = true } = {}) {
  const dims = [21, 16, 11], spacing = [1, 2, 3];
  const buf = new ArrayBuffer(352 + 21 * 16 * 11);
  const v = new DataView(buf);
  v.setInt32(0, 348, true);
  [3, ...dims].forEach((d, i) => v.setInt16(40 + i * 2, d, true));
  v.setInt16(70, 2, true); v.setInt16(72, 8, true);
  [1, ...spacing].forEach((d, i) => v.setFloat32(76 + i * 4, d, true));
  v.setFloat32(108, 352, true);
  if (sform) {
    v.setInt16(254, 1, true);
    [[-1, 0, 0, 10], [0, 2, 0, -15], [0, 0, 3, -15]].flat().forEach((x, i) => v.setFloat32(280 + i * 4, x, true));
  } else {
    v.setInt16(252, 1, true); // identity quaternion
    [-10, -15, -15].forEach((x, i) => v.setFloat32(268 + i * 4, x, true));
  }
  return buf;
}
const set = (buf: ArrayBuffer, ijk: number[], value: number) => { new Uint8Array(buf, 352)[ijk[0] + 21 * (ijk[1] + 16 * ijk[2])] = value; };
function phantom() {
  const buf = makeNifti();
  const vol = parseNifti(buf);
  const mark = (ras: Vec3, value: number) => set(buf, worldToVoxel(vol, ras).map(Math.round), value);
  mark([8, 1, 0], 10); // right
  mark([-6, 1, 0], 20); // left
  mark([0, 11, 0], 30); // anterior
  mark([0, 1, 12], 40); // superior
  return vol;
}
const toModel = (ras: Vec3) => rasToModel(ras, [0, 0, 0]);
const base: Omit<SliceSpec, 'normal' | 'offset'> = { size: 64, mmPerPixel: 0.5, origin: [0, 0, 0] };
const colour = (v: number): [number, number, number, number] => [v, v, v, 1];
function valueAt(spec: SliceSpec, ras: Vec3) {
  const img = renderSlice(spec, [{ volume: phantom(), interpolate: 'nearest', color: colour }]);
  const [x, y] = modelToPixel(spec, toModel(ras)).map(Math.round);
  return { value: img[(y * spec.size + x) * 4], x, y };
}

describe('coordinate transforms', () => {
  it('converts LPS to RAS and model space round trips', () => {
    expect(lpsToRas([5, 6, 7])).toEqual([-5, -6, 7]);
    const p: Vec3 = [12, -34, 56];
    modelToRas(rasToModel(p)).forEach((v, i) => expect(v).toBeCloseTo(p[i]));
  });
  it('model frame: +X is patient left (negative R)', () => {
    expect(modelToRas([10, 0, 0], [0, 0, 0])).toEqual([-10, 0, 0]);
  });
  it('affine and inverse round trip with shear and flips', () => {
    const m = [[-0.9, 0.1, 0, 90], [0, 1.1, 0.2, -126], [0.05, 0, 2, -72], [0, 0, 0, 1]];
    const p: Vec3 = [13, 27, 9];
    applyAffine(invertAffine(m), applyAffine(m, p)).forEach((v, i) => expect(v).toBeCloseTo(p[i], 6));
    expect(() => invertAffine([[1, 0, 0, 0], [1, 0, 0, 0], [0, 0, 1, 0]])).toThrow();
  });
  it('mirroring the display is an involution and never touches anatomy', () => {
    expect(mirrorX(mirrorX(100, 640, true), 640, true)).toBe(100);
    expect(mirrorX(100, 640, false)).toBe(100);
  });
  it('specimen laterality: every left structure lies at R < 0, every right one at R > 0', () => {
    for (const s of STRUCTURES.filter((x) => x.side !== 'midline' && x.id !== 'skin')) {
      const r = modelToRas(s.centroid as Vec3)[0];
      expect(s.side === 'left' ? r < 0 : r > 0, s.id).toBe(true);
    }
  });
});

describe('NIfTI and voxel mapping', () => {
  it('honours sform, spacing and axis flip', () => {
    const vol = parseNifti(makeNifti());
    expect(vol.affineSource).toBe('sform');
    expect(voxelToWorld(vol, [2, 3, 4])).toEqual([8, -9, -3]);
    expect(worldToVoxel(vol, [8, -9, -3])).toEqual([2, 3, 4]);
  });
  it('falls back to qform', () => {
    const vol = parseNifti(makeNifti({ sform: false }));
    expect(vol.affineSource).toBe('qform');
    expect(voxelToWorld(vol, [1, 1, 1])).toEqual([-9, -13, -12]);
  });
  it('uses trilinear for intensity and nearest for labels', () => {
    const buf = makeNifti();
    set(buf, [10, 8, 5], 2); set(buf, [11, 8, 5], 4);
    const vol = parseNifti(buf);
    const half = voxelToWorld(vol, [10.5, 8, 5]);
    expect(sampleLinear(vol, half)).toBeCloseTo(3);
    expect([2, 4]).toContain(sampleNearest(vol, half)); // never an invented label 3
    expect(sampleNearest(vol, [500, 0, 0])).toBe(0);
  });
  it('rejects non-NIfTI and truncated data', () => {
    expect(() => parseNifti(new ArrayBuffer(400))).toThrow();
    expect(() => parseNifti(makeNifti().slice(0, 500))).toThrow(/Truncated/);
  });
  it('recovers after a missing asset instead of caching the failure', async () => {
    const body = makeNifti();
    const f = vi.fn().mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(new Response(body));
    vi.stubGlobal('fetch', f);
    await expect(loadVolume('x.nii')).rejects.toThrow(/404/);
    await expect(loadVolume('x.nii')).resolves.toMatchObject({ dims: [21, 16, 11] });
    vi.unstubAllGlobals();
  });
});

describe('multiplanar reconstruction', () => {
  it('axial: patient left on screen left, anterior up', () => {
    const spec: SliceSpec = { ...base, normal: PLANE_NORMALS.axial, offset: 0 };
    const r = valueAt(spec, [8, 1, 0]), l = valueAt(spec, [-6, 1, 0]), a = valueAt(spec, [0, 11, 0]);
    expect([r.value, l.value, a.value]).toEqual([10, 20, 30]);
    expect(l.x).toBeLessThan(r.x);
    expect(a.y).toBeLessThan(l.y);
  });
  it('coronal: superior up, left on left', () => {
    const spec: SliceSpec = { ...base, normal: PLANE_NORMALS.coronal, offset: 1 };
    const s = valueAt(spec, [0, 1, 12]), l = valueAt(spec, [-6, 1, 0]);
    expect([s.value, l.value]).toEqual([40, 20]);
    expect(s.y).toBeLessThan(l.y);
    expect(l.x).toBeLessThan(32);
  });
  it('sagittal: anterior on screen right', () => {
    const spec: SliceSpec = { ...base, normal: PLANE_NORMALS.sagittal, offset: 0 };
    const a = valueAt(spec, [0, 11, 0]), s = valueAt(spec, [0, 1, 12]);
    expect([a.value, s.value]).toEqual([30, 40]);
    expect(a.x).toBeGreaterThan(s.x);
  });
  it('oblique plane samples exactly the points that satisfy its equation', () => {
    const n = obliqueNormal(0.5, 0.3);
    expect(Math.hypot(...n)).toBeCloseTo(1);
    const spec: SliceSpec = { ...base, normal: n, offset: 7 };
    for (const [x, y] of [[0, 0], [63, 10], [20, 50]]) {
      const p = pixelToModel(spec, x, y);
      expect(p[0] * n[0] + p[1] * n[1] + p[2] * n[2]).toBeCloseTo(7);
    }
    const { u, v } = planeBasis(n);
    expect(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]).toBeCloseTo(0);
    expect(directionLetter(u)).toBe('R');
  });
  it('bounds the slice position and windows intensity', () => {
    expect(clampOffset('axial', 999)).toBe(100);
    expect(clampOffset('sagittal', -999)).toBe(-85);
    expect([windowLevel(0, 100, 100), windowLevel(100, 100, 100), windowLevel(255, 100, 100)]).toEqual([0, 127.5, 255]);
  });
});

describe('shipped data', () => {
  const load = (name: string) => {
    const b = gunzipSync(readFileSync(`public/volumes/${name}.nii.bin`));
    return parseNifti(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
  };
  it('browser sampling of MNI T1 agrees with nibabel + scipy reference values', () => {
    const ref = JSON.parse(readFileSync('tests/fixtures/mni_reference_samples.json', 'utf8'));
    const vol = load('mni_t1');
    expect(vol.dims).toEqual(ref.shape);
    for (const [r, a, s, value] of ref.samples) expect(Math.abs(sampleLinear(vol, [r, a, s]) - value)).toBeLessThan(0.6);
  });
  it('specimen label volume holds known structures on the correct side', () => {
    const vol = load('anatomy_labels');
    const count: Record<number, { n: number; r: number }> = {};
    const [nx, ny] = vol.dims;
    vol.data.forEach((l, idx) => {
      if (!l) return;
      const i = idx % nx, j = Math.floor(idx / nx) % ny, k = Math.floor(idx / (nx * ny));
      (count[l] ??= { n: 0, r: 0 }).n++;
      count[l].r += voxelToWorld(vol, [i, j, k])[0];
    });
    for (const l of Object.keys(count)) expect(BY_LABEL.has(Number(l))).toBe(true);
    for (const id of ['lobe_temporal_l', 'thalamus_l', 'parietal_l', 'hippocampus_l']) expect(count[BY_ID.get(id)!.label].r).toBeLessThan(0);
    for (const id of ['lobe_temporal_r', 'thalamus_r', 'parietal_r', 'hippocampus_r']) expect(count[BY_ID.get(id)!.label].r).toBeGreaterThan(0);
  });
});
