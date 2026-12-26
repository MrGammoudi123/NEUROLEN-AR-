import { Quaternion, Vector3 } from 'three';

const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

/** One Euro filter (Casiez et al., CHI 2012). */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  constructor(public minCutoff = 1.2, public beta = 0.02, private dCutoff = 1) {}
  filter(value: number, dt: number): number {
    if (this.x === null || dt <= 0) return (this.x = value);
    const d = (value - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (d - this.dx);
    this.x += alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (value - this.x);
    return this.x;
  }
  reset() { this.x = null; this.dx = 0; }
}

export interface Pose { position: Vector3; quaternion: Quaternion; scale: number }
export const clonePose = (p: Pose): Pose => ({ position: p.position.clone(), quaternion: p.quaternion.clone(), scale: p.scale });

/** Adaptive pose smoothing with outlier rejection and loss handling. */
export class PoseSmoother {
  pose: Pose | null = null;
  lastSeen = -Infinity;
  private f = [new OneEuro(1.2, 0.12), new OneEuro(1.2, 0.12), new OneEuro(0.8, 0.08), new OneEuro(1, 0.02)];
  private last = 0;
  private outliers = 0;
  private velocity = new Vector3();

  push(m: Pose, now: number): Pose {
    const elapsed = now - this.last;
    // slow devices deliver results seconds apart: capping dt too low would make the skull crawl after the head
    const dt = Math.min(1, Math.max(0.001, elapsed / 1000));
    this.last = now;
    if (!this.pose) {
      this.pose = clonePose(m);
      this.lastSeen = now;
      return this.pose;
    }
    const jump = m.position.distanceTo(this.pose.position);
    const turn = m.quaternion.angleTo(this.pose.quaternion);
    const gap = now - this.lastSeen;
    // A sudden implausible jump (flip or a different person) must persist before it is believed.
    // 'long gap' is relative to the measured update interval so slow devices are not penalised
    const needed = gap > Math.max(500, elapsed * 4.5) ? 8 : 3;
    if ((jump > 14 || turn > 0.9) && this.outliers < needed) {
      this.outliers++;
      return this.pose;
    }
    this.outliers = 0;
    this.lastSeen = now;
    const p = this.pose.position;
    const before = p.clone();
    p.set(this.f[0].filter(m.position.x, dt), this.f[1].filter(m.position.y, dt), this.f[2].filter(m.position.z, dt));
    const speed = turn / dt;
    this.pose.quaternion.slerp(m.quaternion, alpha(1.5 + 2.5 * speed, dt));
    this.pose.scale = this.f[3].filter(m.scale, dt);
    // still heads must not wobble: ignore velocities below 2 cm/s
    const v = p.clone().sub(before).divideScalar(dt);
    this.velocity.lerp(v.length() < 2 ? new Vector3() : v.clampLength(0, 60), 0.5);
    return this.pose;
  }
  age(now: number) { return now - this.lastSeen; }

  /** Render-rate estimate between inference results: constant-velocity extrapolation, capped so it cannot run away. */
  predict(now: number, maxMs = 90): Pose | null {
    if (!this.pose) return null;
    const ahead = Math.min(maxMs, Math.max(0, now - this.lastSeen)) / 1000;
    const out = clonePose(this.pose);
    if (now - this.lastSeen > 250) return out;
    out.position.addScaledVector(this.velocity, ahead);
    return out;
  }
  reset() { this.pose = null; this.lastSeen = -Infinity; this.outliers = 0; this.velocity.set(0, 0, 0); this.f.forEach((f) => f.reset()); }
}

/** Canonical MediaPipe face: width (234-454) / height (10-152). */
export const CANONICAL_FACE_ASPECT = 0.8677;

/** Slow running estimate of how much wider or narrower this face is than the canonical one.
 *  Only near-frontal frames count, and the correction is limited to +-8 %: it adapts the look, it does not measure anatomy. */
export class FaceShape {
  private ratio = 0;
  private n = 0;
  push(shape: { x: number; y: number; z: number }[], videoW: number, videoH: number, yaw: number, pitch: number) {
    if (Math.abs(yaw) > 0.2 || Math.abs(pitch) > 0.3) return;
    const d = (a: number, b: number) => Math.hypot((shape[a].x - shape[b].x) * videoW, (shape[a].y - shape[b].y) * videoH, (shape[a].z - shape[b].z) * videoW);
    const height = d(2, 3);
    if (height < 20) return;
    this.n = Math.min(120, this.n + 1);
    this.ratio += (d(0, 1) / height - this.ratio) / this.n;
  }
  /** Non-uniform model scale (x = width, y = height). */
  scale(): [number, number] {
    if (this.n < 5) return [1, 1];
    const k = Math.min(1.08, Math.max(0.92, Math.sqrt(this.ratio / CANONICAL_FACE_ASPECT)));
    return [k, 1 / k];
  }
  reset() { this.ratio = 0; this.n = 0; }
}
