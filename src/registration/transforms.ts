/** Explicit coordinate spaces.
 *  camera image  : normalised [0..1], origin top-left, unmirrored sensor frame
 *  display / HUD : CSS pixels; may be horizontally mirrored relative to the render canvas
 *  world         : centimetres, camera at origin looking down -Z (MediaPipe metric space)
 *  model         : millimetres, X = patient's left, Y = superior, Z = anterior
 *  reference RAS : millimetres, NIfTI convention (+R, +A, +S)
 *  voxel         : (i, j, k) indices of a volume
 */
export type Vec3 = [number, number, number];

/** RAS of the model origin in the BodyParts3D frame (must match build_assets.py). */
export const BP3D_ORIGIN_RAS: Vec3 = [0, 100, 1540];
/** MNI space keeps its own origin (anterior commissure). */
export const MNI_ORIGIN_RAS: Vec3 = [0, 0, 0];

export const lpsToRas = ([l, p, s]: Vec3): Vec3 => [-l, -p, s];
export const rasToLps = lpsToRas;

export const modelToRas = ([x, y, z]: Vec3, o: Vec3 = BP3D_ORIGIN_RAS): Vec3 => [o[0] - x, o[1] + z, o[2] + y];
export const rasToModel = ([r, a, s]: Vec3, o: Vec3 = BP3D_ORIGIN_RAS): Vec3 => [o[0] - r, s - o[2], a - o[1]];

/** 4x4 row-major affine. */
export type Affine = number[][];

export function applyAffine(m: Affine, [x, y, z]: Vec3): Vec3 {
  return [0, 1, 2].map((r) => m[r][0] * x + m[r][1] * y + m[r][2] * z + m[r][3]) as Vec3;
}

export function invertAffine(m: Affine): Affine {
  const [a, b, c] = m[0];
  const [d, e, f] = m[1];
  const [g, h, i] = m[2];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new Error('Singular affine');
  const inv = [
    [A / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [C / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
  const t = [m[0][3], m[1][3], m[2][3]];
  return [
    ...inv.map((r) => [...r, -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2])]),
    [0, 0, 0, 1],
  ];
}

/** Display x <-> render-canvas x when the preview is mirrored (involution). */
export const mirrorX = (x: number, width: number, mirrored: boolean) => (mirrored ? width - x : x);
