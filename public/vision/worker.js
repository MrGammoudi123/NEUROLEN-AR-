// Module worker: inference off the main thread.
import { createVision } from './core.js';
let vision = null;
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      vision = await createVision({ ...m.options, onStage: (stage) => self.postMessage({ type: 'stage', stage }) });
      self.postMessage({ type: 'ready' });
    } else if (m.type === 'frame') {
      try {
        if (vision) self.postMessage({ type: 'result', result: vision.detect(m.bitmap, m.ts, m.runFace) });
      } finally {
        m.bitmap.close();
      }
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err?.message ?? err) });
  }
};
