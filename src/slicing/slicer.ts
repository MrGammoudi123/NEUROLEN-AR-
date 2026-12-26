/** Plane definitions (model space) and CPU multiplanar resampling. */
import { modelToRas, BP3D_ORIGIN_RAS, type Vec3 } from '../registration/transforms';
import { sampleLinear, sampleNearest, type Volume } from '../volumes/nifti';

export type PlaneKind = 'axial' | 'coronal' | 'sagittal' | 'oblique';

export const PLANE_NORMALS: Record<Exclude<PlaneKind, 'oblique'>, Vec3> = {
  axial: [0, 1, 0], // superior
  coronal: [0, 0, 1], // anterior
  sagittal: [-1, 0, 0], // patient's right
};

/** Slider limits in mm along the normal, relative to the model origin. */
export const SLICE_RANGE: Record<PlaneKind, [number, number]> = {
  axial: [-125, 100], coronal: [-135, 105], sagittal: [-85, 85], oblique: [-110, 110],
};
export const clampOffset = (kind: PlaneKind, v: number) => Math.min(SLICE_RANGE[kind][1], Math.max(SLICE_RANGE[kind][0], v));

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Oblique normal from two tilt angles (radians), starting from axial. */
export function obliqueNormal(pitch: number, roll: number): Vec3 {
  return normalize([-Math.sin(roll), Math.cos(roll) * Math.cos(pitch), Math.cos(roll) * Math.sin(pitch)]);
}

/** In-plane basis. u = screen right, v = screen up. Neurological convention (patient's left on screen left). */
export function planeBasis(normal: Vec3): { u: Vec3; v: Vec3 } {
  const n = normalize(normal);
  if (Math.abs(n[0]) > 0.999) return { u: [0, 0, 1], v: [0, 1, 0] };
  const hint: Vec3 = Math.abs(n[1]) > 0.7 ? [0, 0, 1] : [0, 1, 0];
  const d = dot(hint, n);
  const v = normalize([hint[0] - d * n[0], hint[1] - d * n[1], hint[2] - d * n[2]]);
  let u = normalize(cross(v, n));
  if (u[0] > 0) u = [-u[0], -u[1], -u[2]];
  return { u, v };
}

const LETTERS: [Vec3, string][] = [
  [[1, 0, 0], 'L'], [[-1, 0, 0], 'R'], [[0, 1, 0], 'S'], [[0, -1, 0], 'I'], [[0, 0, 1], 'A'], [[0, 0, -1], 'P'],
];
export function directionLetter(d: Vec3): string {
  return LETTERS.reduce((best, c) => (dot(c[0], d) > dot(best[0], d) ? c : best))[1];
}

export interface SliceSpec {
  normal: Vec3;
  offset: number;
  size: number;
  mmPerPixel: number;
  /** model-space point at the panel centre before projection onto the plane */
  center?: Vec3;
  origin?: Vec3;
}

export function pixelToModel(spec: SliceSpec, px: number, py: number): Vec3 {
  const n = normalize(spec.normal);
  const c = spec.center ?? [0, 0, 0];
  const k = spec.offset - dot(c, n);
  const { u, v } = planeBasis(n);
  const a = (px + 0.5 - spec.size / 2) * spec.mmPerPixel;
  const b = (spec.size / 2 - py - 0.5) * spec.mmPerPixel;
  return [0, 1, 2].map((i) => c[i] + k * n[i] + a * u[i] + b * v[i]) as Vec3;
}

export function modelToPixel(spec: SliceSpec, p: Vec3): [number, number] {
  const c = spec.center ?? [0, 0, 0];
  const { u, v } = planeBasis(spec.normal);
  const q: Vec3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  return [dot(q, u) / spec.mmPerPixel + spec.size / 2 - 0.5, spec.size / 2 - 0.5 - dot(q, v) / spec.mmPerPixel];
}

export interface Layer {
  volume: Volume;
  interpolate: 'linear' | 'nearest';
  /** returns RGBA with alpha 0..1 */
  color: (value: number) => [number, number, number, number];
}

export function renderSlice(spec: SliceSpec, layers: Layer[]): Uint8ClampedArray<ArrayBuffer> {
  const { size } = spec;
  const out = new Uint8ClampedArray(size * size * 4);
  const origin = spec.origin ?? BP3D_ORIGIN_RAS;
  const p0 = pixelToModel(spec, 0, 0);
  const px = pixelToModel(spec, 1, 0);
  const py = pixelToModel(spec, 0, 1);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = [0, 1, 2].map((i) => p0[i] + x * (px[i] - p0[i]) + y * (py[i] - p0[i])) as Vec3;
      const ras = modelToRas(p, origin);
      let r = 0, g = 0, b = 0;
      for (const l of layers) {
        const val = l.interpolate === 'linear' ? sampleLinear(l.volume, ras) : sampleNearest(l.volume, ras);
        const [cr, cg, cb, a] = l.color(val);
        r += (cr - r) * a; g += (cg - g) * a; b += (cb - b) * a;
      }
      const o = (y * size + x) * 4;
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
    }
  }
  return out;
}

/** Window / level mapping of an 8-bit intensity to grey. */
export function windowLevel(value: number, window: number, level: number): number {
  return Math.min(255, Math.max(0, ((value - (level - window / 2)) / Math.max(1, window)) * 255));
}
