/** Pure gesture recognition: classification, hysteresis, dwell and cooldown. No DOM, no camera. */
import { dist, type Point } from '../tracking/handTracks';

export type Pose = 'point' | 'open' | 'flat' | 'fist' | 'pinch' | 'other';

export interface HandFeatures {
  pinchRatio: number;
  extended: boolean[]; // thumb, index, middle, ring, little
  palm: number;
  spread: number;
  roll: number;
  tilt: number;
  centre: { x: number; y: number };
  pinchPoint: { x: number; y: number };
  indexTip: { x: number; y: number };
}

/** Landmarks must be in an isotropic (pixel) coordinate system. */
export function features(l: Point[]): HandFeatures {
  const palm = Math.max(1e-6, (dist(l[0], l[9]) + dist(l[5], l[17]) * 1.3) / 2);
  const ext = (tip: number, pip: number) => dist(l[tip], l[0]) > dist(l[pip], l[0]) * 1.12;
  const extended = [dist(l[4], l[17]) > dist(l[2], l[17]) * 1.15, ext(8, 6), ext(12, 10), ext(16, 14), ext(20, 18)];
  const mid = (a: number, b: number) => ({ x: (l[a].x + l[b].x) / 2, y: (l[a].y + l[b].y) / 2 });
  return {
    pinchRatio: dist(l[4], l[8]) / palm,
    extended,
    palm,
    spread: (dist(l[8], l[12]) + dist(l[12], l[16]) + dist(l[16], l[20])) / 3 / palm,
    roll: Math.atan2(l[9].x - l[0].x, -(l[9].y - l[0].y)),
    tilt: Math.atan2(l[9].z - l[0].z, palm),
    centre: mid(0, 9),
    pinchPoint: mid(4, 8),
    indexTip: { x: l[8].x, y: l[8].y },
  };
}

export function classifyPose(f: HandFeatures): Exclude<Pose, 'pinch'> {
  const [, i, m, r, p] = f.extended;
  if (i && m && r && p) return f.spread < 0.42 ? 'flat' : 'open';
  if (!i && !m && !r && !p) return 'fist';
  if (i && !m && !r && !p) return 'point';
  return 'other';
}

export interface Thresholds { pinchEnter: number; pinchExit: number; pinchHoldMs: number; poseHoldMs: number }
export const thresholds = (sensitivity = 1): Thresholds => ({
  pinchEnter: 0.3 * sensitivity, pinchExit: 0.48 * sensitivity, pinchHoldMs: 70, poseHoldMs: 140,
});

/** Per-hand debounced state: pinch uses hysteresis; poses must persist before switching. */
export class HandGesture {
  pinching = false;
  pose: Pose = 'other';
  private pinchSince: number | null = null;
  private releaseSince: number | null = null;
  private candidate: Pose = 'other';
  private candidateSince = 0;

  update(f: HandFeatures, now: number, t: Thresholds = thresholds()): { started: boolean; ended: boolean } {
    let started = false, ended = false;
    // A closed fist also brings thumb and index together: it is not a pinch.
    const fist = classifyPose(f) === 'fist' && !f.extended[0] && f.pinchRatio > t.pinchEnter * 0.6;
    if (!this.pinching) {
      if (f.pinchRatio < t.pinchEnter && !fist) {
        this.pinchSince ??= now;
        if (now - this.pinchSince >= t.pinchHoldMs) { this.pinching = true; started = true; }
      } else this.pinchSince = null;
    } else if (f.pinchRatio > t.pinchExit) {
      // a clearly open hand releases at once; a marginal reading must persist, so one noisy frame cannot drop the skull
      this.releaseSince ??= now;
      if (f.pinchRatio > t.pinchExit * 1.6 || now - this.releaseSince >= 90) { this.pinching = false; this.pinchSince = null; this.releaseSince = null; ended = true; }
    } else this.releaseSince = null;
    const raw: Pose = this.pinching ? 'pinch' : classifyPose(f);
    if (raw !== this.candidate) { this.candidate = raw; this.candidateSince = now; }
    if (raw === 'pinch' || now - this.candidateSince >= t.poseHoldMs) this.pose = raw;
    return { started, ended };
  }
  /** Tracking lost: release without emitting a click. */
  cancel() { this.releaseSince = null; this.pinching = false; this.pinchSince = null; this.pose = 'other'; this.candidate = 'other'; }
}

/** Hold-to-activate with a progress value. Fires once, then needs release plus a cooldown. */
export class Dwell {
  private key: string | null = null;
  private since = 0;
  private fired = false;
  private blockedUntil = 0;
  progress = 0;
  constructor(public ms = 900, public cooldownMs = 700) {}

  update(key: string | null, now: number): boolean {
    if (key !== this.key) {
      if (this.fired) this.blockedUntil = now + this.cooldownMs;
      this.key = key; this.since = now; this.fired = false;
    }
    if (key === null || this.fired) { this.progress = 0; return false; }
    if (now < this.blockedUntil) { this.since = now; this.progress = 0; return false; }
    this.progress = Math.min(1, (now - this.since) / this.ms);
    if (this.progress >= 1) { this.fired = true; this.progress = 0; return true; }
    return false;
  }
}
