/** Types of the results produced by public/vision/core.js (the single inference implementation). */
import type { HandDetection, Point } from './handTracks';

export interface VisionResult {
  ts: number; faceMs: number; handMs: number;
  /** shape: landmarks 234, 454 (face sides), 10, 152 (forehead, chin) */
  face: { matrix: number[]; cx: number; cy: number; w: number; shape?: Point[] } | null;
  hands: HandDetection[];
}
