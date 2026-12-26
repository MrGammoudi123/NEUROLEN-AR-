/** Temporal hand identity: match detections to tracks by wrist proximity, not by classifier label. */
export interface Point { x: number; y: number; z: number }
export interface HandDetection { landmarks: Point[]; handedness: 'Left' | 'Right'; score: number }
export interface HandTrack extends HandDetection { id: string; lastSeen: number; lost: boolean }

export class HandTracker {
  private tracks: HandTrack[] = [];
  private next = 0;
  constructor(private holdMs = 350) {}

  update(detections: HandDetection[], now: number): HandTrack[] {
    const pairs: [number, HandTrack, number][] = [];
    detections.forEach((d, i) => this.tracks.forEach((t) => {
      const palm = dist(d.landmarks[0], d.landmarks[9]);
      const gap = dist(d.landmarks[0], t.landmarks[0]);
      if (gap < Math.max(palm * 2.5, 0.12)) pairs.push([gap, t, i]);
    }));
    pairs.sort((a, b) => a[0] - b[0]);
    const usedD = new Set<number>(), usedT = new Set<HandTrack>();
    for (const [, t, i] of pairs) {
      if (usedD.has(i) || usedT.has(t)) continue;
      usedD.add(i); usedT.add(t);
      // Handedness stays fixed for the lifetime of a track (avoids flicker when hands cross).
      Object.assign(t, detections[i], { handedness: t.handedness, lastSeen: now, lost: false });
    }
    detections.forEach((d, i) => {
      if (!usedD.has(i) && this.tracks.length < 4) this.tracks.push({ ...d, id: `hand${this.next++}`, lastSeen: now, lost: false });
    });
    this.tracks.forEach((t) => { if (t.lastSeen !== now) t.lost = true; });
    this.tracks = this.tracks.filter((t) => now - t.lastSeen <= this.holdMs);
    return this.tracks.slice(0, 2);
  }
  reset() { this.tracks = []; }
}

export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
