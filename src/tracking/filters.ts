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

  push(m: Pose, now: number): Pose {
    const elapsed = now - this.last;
    const dt = Math.min(0.2, Math.max(0.001, elapsed / 1000));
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
    p.set(this.f[0].filter(m.position.x, dt), this.f[1].filter(m.position.y, dt), this.f[2].filter(m.position.z, dt));
    const speed = turn / dt;
    this.pose.quaternion.slerp(m.quaternion, alpha(1.5 + 2.5 * speed, dt));
    this.pose.scale = this.f[3].filter(m.scale, dt);
    return this.pose;
  }
  age(now: number) { return now - this.lastSeen; }
  reset() { this.pose = null; this.lastSeen = -Infinity; this.outliers = 0; this.f.forEach((f) => f.reset()); }
}
