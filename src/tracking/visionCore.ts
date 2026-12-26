/** MediaPipe inference shared by the worker and the main-thread fallback. */
import { FaceLandmarker, FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { HandDetection } from './handTracks';

export interface VisionResult {
  ts: number; faceMs: number; handMs: number;
  face: { matrix: number[]; cx: number; cy: number; w: number } | null;
  hands: HandDetection[];
}

export async function createVision(base: string, useModule: boolean, delegate: 'GPU' | 'CPU') {
  const fileset = await FilesetResolver.forVisionTasks(new URL('wasm', base).href, useModule);
  const face = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: new URL('tracking/face_landmarker.task', base).href, delegate },
    runningMode: 'VIDEO', numFaces: 1, outputFacialTransformationMatrixes: true,
  });
  const hand = await HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: new URL('tracking/hand_landmarker.task', base).href, delegate },
    runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  return {
    detect(image: TexImageSource, ts: number, runFace: boolean): VisionResult {
      const t0 = performance.now();
      let faceOut: VisionResult['face'] = null;
      if (runFace) {
        const f = face.detectForVideo(image as ImageBitmap, ts);
        const lm = f.faceLandmarks[0];
        const m = f.facialTransformationMatrixes?.[0];
        if (lm && m) faceOut = { matrix: Array.from(m.data), cx: lm[1].x, cy: lm[1].y, w: Math.abs(lm[454].x - lm[234].x) };
      }
      const t1 = performance.now();
      const h = hand.detectForVideo(image as ImageBitmap, ts);
      const hands: HandDetection[] = h.landmarks.map((l, i) => ({
        landmarks: l.map((p) => ({ x: p.x, y: p.y, z: p.z })),
        // MediaPipe labels assume a mirrored (selfie) input; the frames here are unmirrored.
        handedness: h.handedness[i]?.[0]?.categoryName === 'Left' ? 'Right' : 'Left',
        score: h.handedness[i]?.[0]?.score ?? 0,
      }));
      return { ts, faceMs: runFace ? t1 - t0 : -1, handMs: performance.now() - t1, face: faceOut, hands };
    },
    close() { face.close(); hand.close(); },
  };
}
