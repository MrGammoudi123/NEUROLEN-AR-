import { createVision } from '../tracking/visionCore';

let vision: Awaited<ReturnType<typeof createVision>> | null = null;
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      // Production workers are classic scripts, so MediaPipe loads its WASM with importScripts.
      vision = await createVision(m.base, m.useModule, m.delegate);
      post({ type: 'ready' });
    } else if (m.type === 'frame' && vision) {
      const result = vision.detect(m.bitmap, m.ts, m.runFace);
      m.bitmap.close();
      post({ type: 'result', result });
    }
  } catch (err) {
    m.bitmap?.close();
    post({ type: 'error', message: String((err as Error)?.message ?? err) });
  }
};
