// MediaPipe inference shared by the module worker and the main-thread fallback (one implementation, one WASM build).
import { FaceLandmarker, HandLandmarker } from './vision_bundle.js';

/**
 * The ES-module WASM loader is imported once and `ModuleFactory` is re-assigned before every task:
 * MediaPipe clears the global after each creation, and a cached module import will not set it again.
 */
export async function createVision({ loaderUrl, wasmUrl, faceModel, handModel, delegate, onStage }) {
  const factory = (await import(loaderUrl)).default;
  const fileset = { wasmLoaderPath: '', wasmBinaryPath: wasmUrl };
  const make = (Task, model, options) => {
    self.ModuleFactory = factory;
    // copy: MediaPipe may take ownership of the buffer, and a CPU retry needs it again
    return Task.createFromOptions(fileset, { baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'VIDEO', ...options });
  };
  onStage?.('Starting face tracker');
  const face = await make(FaceLandmarker, faceModel, { numFaces: 1, outputFacialTransformationMatrixes: true });
  onStage?.('Starting hand tracker');
  const hand = await make(HandLandmarker, handModel, { numHands: 2, minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
  const points = (l) => l.map((p) => ({ x: p.x, y: p.y, z: p.z }));
  let lastTs = 0;
  return {
    detect(image, ts, runFace) {
      // VIDEO mode requires strictly increasing timestamps
      const stamp = (lastTs = Math.max(lastTs + 1, Math.round(ts)));
      const t0 = performance.now();
      let faceOut = null;
      if (runFace) {
        const f = face.detectForVideo(image, stamp);
        const lm = f.faceLandmarks[0];
        const m = f.facialTransformationMatrixes?.[0];
        if (lm && m) {
          const pick = (i) => ({ x: lm[i].x, y: lm[i].y, z: lm[i].z });
          faceOut = { matrix: Array.from(m.data), cx: lm[1].x, cy: lm[1].y, w: Math.abs(lm[454].x - lm[234].x), shape: [pick(234), pick(454), pick(10), pick(152)] };
        }
      }
      const t1 = performance.now();
      const h = hand.detectForVideo(image, stamp);
      const hands = h.landmarks.map((l, i) => ({
        landmarks: points(l),
        world: h.worldLandmarks[i] ? points(h.worldLandmarks[i]) : undefined,
        // MediaPipe labels assume a mirrored (selfie) input; the frames here are unmirrored.
        handedness: h.handedness[i]?.[0]?.categoryName === 'Left' ? 'Right' : 'Left',
        score: h.handedness[i]?.[0]?.score ?? 0,
      }));
      return { ts, faceMs: runFace ? t1 - t0 : -1, handMs: performance.now() - t1, face: faceOut, hands };
    },
    close() { face.close(); hand.close(); },
  };
}
