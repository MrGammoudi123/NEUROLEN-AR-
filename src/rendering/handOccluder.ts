/** Depth-only hand proxy. It writes depth but no colour, so virtual anatomy behind a finger is discarded and the
 *  real video shows through the transparent canvas. Depth comes from one camera and is an estimate. */
import * as THREE from 'three';

export interface OccluderHand {
  id?: string;
  /** render-canvas pixels (unmirrored) */
  pts: { x: number; y: number }[];
  /** metric hand-centred landmarks from MediaPipe, metres */
  world: { x: number; y: number; z: number }[];
}

const BONES: [number, number, number][] = [
  // from, to, radius (cm)
  [0, 1, 1.7], [1, 2, 1.35], [2, 3, 1.1], [3, 4, 0.95],
  [5, 6, 0.98], [6, 7, 0.88], [7, 8, 0.78], [9, 10, 1.0], [10, 11, 0.9], [11, 12, 0.8],
  [13, 14, 0.96], [14, 15, 0.86], [15, 16, 0.76], [17, 18, 0.86], [18, 19, 0.76], [19, 20, 0.68],
  // palm
  [0, 5, 1.45], [0, 9, 1.55], [0, 13, 1.5], [0, 17, 1.4], [5, 9, 1.2], [9, 13, 1.2], [13, 17, 1.15], [2, 5, 1.1], [1, 9, 1.3],
];
/** Landmark pairs that are rigid on the palm: used to recover distance from apparent size. */
const RIGID: [number, number][] = [[0, 5], [0, 9], [0, 17], [5, 17], [0, 13], [5, 13]];

/** Pinhole model: depth = focal(px) * real length / image length, with the median over several palm segments. */
export function estimateHandDepth(h: OccluderHand, focalPx: number): number | null {
  const z: number[] = [];
  for (const [a, b] of RIGID) {
    const real = Math.hypot(h.world[a].x - h.world[b].x, h.world[a].y - h.world[b].y) * 100;
    const px = Math.hypot(h.pts[a].x - h.pts[b].x, h.pts[a].y - h.pts[b].y);
    if (px > 8 && real > 2) z.push((focalPx * real) / px);
  }
  if (z.length < 2) return null;
  z.sort((a, b) => a - b);
  return Math.min(200, Math.max(12, z[z.length >> 1]));
}

export class HandOccluder {
  readonly group = new THREE.Group();
  private bones: THREE.InstancedMesh;
  private joints: THREE.InstancedMesh;
  private depth = new Map<string, number>();

  constructor() {
    const material = new THREE.MeshBasicMaterial({ colorWrite: false });
    this.bones = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), material, BONES.length * 2);
    this.joints = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), material, BONES.length * 4);
    for (const m of [this.bones, this.joints]) { m.renderOrder = -100; m.frustumCulled = false; m.count = 0; this.group.add(m); }
  }

  get active() { return this.bones.count > 0; }

  /** unproject(x, y, depth) returns a camera-space point; offset > 0 pushes hands away from the camera. */
  update(hands: OccluderHand[], focalPx: number, unproject: (x: number, y: number, depth: number) => THREE.Vector3, offset = 0) {
    const up = new THREE.Vector3(0, 1, 0), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    let nb = 0, nj = 0;
    hands.slice(0, 2).forEach((h, i) => {
      const raw = estimateHandDepth(h, focalPx);
      if (raw === null) return;
      const key = h.id ?? String(i);
      const prev = this.depth.get(key) ?? raw;
      const z = prev + (raw - prev) * 0.35;
      this.depth.set(key, z);
      const p = h.pts.map((pt, k) => unproject(pt.x, pt.y, Math.max(8, z + h.world[k].z * 100 + offset)));
      for (const [a, b, r] of BONES) {
        const dir = p[b].clone().sub(p[a]);
        const length = dir.length();
        if (length > 1e-4) q.setFromUnitVectors(up, dir.divideScalar(length)); else q.identity();
        this.bones.setMatrixAt(nb++, m.compose(p[a].clone().lerp(p[b], 0.5), q, s.set(r, length, r)));
        this.joints.setMatrixAt(nj++, m.compose(p[a], q, s.setScalar(r)));
        this.joints.setMatrixAt(nj++, m.compose(p[b], q, s.setScalar(r)));
      }
    });
    this.bones.count = nb; this.joints.count = nj;
    this.bones.instanceMatrix.needsUpdate = this.joints.instanceMatrix.needsUpdate = true;
  }
}
