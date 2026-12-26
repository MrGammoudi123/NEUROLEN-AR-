/** Minimal NIfTI-1 reader (single file, uint8) with sform / qform affine handling. */
import type { Affine, Vec3 } from '../registration/transforms';
import { applyAffine, invertAffine } from '../registration/transforms';

export interface Volume {
  dims: Vec3;
  spacing: Vec3;
  /** voxel index -> RAS mm */
  affine: Affine;
  inverse: Affine;
  data: Uint8Array;
  affineSource: 'sform' | 'qform' | 'pixdim';
}

export function parseNifti(buffer: ArrayBuffer): Volume {
  const v = new DataView(buffer);
  let le = true;
  if (v.getInt32(0, true) !== 348) {
    le = false;
    if (v.getInt32(0, false) !== 348) throw new Error('Not a NIfTI-1 file');
  }
  const i16 = (o: number) => v.getInt16(o, le);
  const f32 = (o: number) => v.getFloat32(o, le);
  const dims: Vec3 = [i16(42), i16(44), i16(46)];
  if (i16(70) !== 2) throw new Error(`Unsupported NIfTI datatype ${i16(70)} (expected uint8)`);
  const spacing: Vec3 = [f32(80), f32(84), f32(88)];
  const qform = i16(252);
  const sform = i16(254);
  let affine: Affine;
  let affineSource: Volume['affineSource'];
  if (sform > 0) {
    affine = [280, 296, 312].map((o) => [f32(o), f32(o + 4), f32(o + 8), f32(o + 12)]);
    affineSource = 'sform';
  } else if (qform > 0) {
    affine = qformAffine([f32(256), f32(260), f32(264)], [f32(268), f32(272), f32(276)], spacing, f32(76) < 0 ? -1 : 1);
    affineSource = 'qform';
  } else {
    affine = [[spacing[0], 0, 0, 0], [0, spacing[1], 0, 0], [0, 0, spacing[2], 0]];
    affineSource = 'pixdim';
  }
  affine = [...affine.slice(0, 3), [0, 0, 0, 1]];
  const offset = Math.round(f32(108));
  const n = dims[0] * dims[1] * dims[2];
  if (offset + n > buffer.byteLength) throw new Error('Truncated NIfTI file');
  return { dims, spacing, affine, inverse: invertAffine(affine), data: new Uint8Array(buffer, offset, n), affineSource };
}

export function qformAffine([b, c, d]: Vec3, t: Vec3, p: Vec3, qfac: number): Affine {
  const a = Math.sqrt(Math.max(0, 1 - (b * b + c * c + d * d)));
  const R = [
    [a * a + b * b - c * c - d * d, 2 * (b * c - a * d), 2 * (b * d + a * c)],
    [2 * (b * c + a * d), a * a + c * c - b * b - d * d, 2 * (c * d - a * b)],
    [2 * (b * d - a * c), 2 * (c * d + a * b), a * a + d * d - c * c - b * b],
  ];
  const s = [p[0], p[1], p[2] * qfac];
  return [...R.map((r, i) => [r[0] * s[0], r[1] * s[1], r[2] * s[2], t[i]]), [0, 0, 0, 1]];
}

export const worldToVoxel = (vol: Volume, ras: Vec3): Vec3 => applyAffine(vol.inverse, ras);
export const voxelToWorld = (vol: Volume, ijk: Vec3): Vec3 => applyAffine(vol.affine, ijk);

export function voxelAt(vol: Volume, i: number, j: number, k: number): number {
  const [x, y, z] = vol.dims;
  if (i < 0 || j < 0 || k < 0 || i >= x || j >= y || k >= z) return 0;
  return vol.data[i + x * (j + y * k)];
}

/** Nearest neighbour: the only valid interpolation for discrete labels. */
export function sampleNearest(vol: Volume, ras: Vec3): number {
  const p = worldToVoxel(vol, ras);
  return voxelAt(vol, Math.round(p[0]), Math.round(p[1]), Math.round(p[2]));
}

/** Trilinear: for continuous intensity data. */
export function sampleLinear(vol: Volume, ras: Vec3): number {
  const [x, y, z] = worldToVoxel(vol, ras);
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const fx = x - i, fy = y - j, fz = z - k;
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const di = c & 1, dj = (c >> 1) & 1, dk = c >> 2;
    const w = (di ? fx : 1 - fx) * (dj ? fy : 1 - fy) * (dk ? fz : 1 - fz);
    if (w) sum += w * voxelAt(vol, i + di, j + dj, k + dk);
  }
  return sum;
}

export async function gunzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buffer, 0, 2);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buffer; // server already decoded it
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

const cache = new Map<string, Promise<Volume>>();
export function loadVolume(url: string): Promise<Volume> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`Volume ${url}: HTTP ${r.status}`);
      return parseNifti(await gunzip(await r.arrayBuffer()));
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}
