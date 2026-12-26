/** Latest-frame-only inference with backpressure: at most one frame is ever in flight. */
import VisionWorker from '../workers/vision.worker.ts?worker&inline';
import { createVision, type VisionResult } from './visionCore';

export class VisionClient {
  private worker: Worker | null = null;
  private local: Awaited<ReturnType<typeof createVision>> | null = null;
  private busy = false;
  private closed = false;
  private errors = 0;
  dropped = 0;
  path = '';
  onResult: (r: VisionResult) => void = () => {};
  onFailure: (message: string) => void = () => {};

  async init() {
    const base = document.baseURI;
    // Warm the HTTP cache first so that download time does not count against the worker start-up limit.
    await Promise.all(['wasm/vision_wasm_internal.wasm', 'tracking/face_landmarker.task', 'tracking/hand_landmarker.task']
      .map((p) => fetch(new URL(p, base).href).then((r) => { if (!r.ok) throw new Error(`Missing ${p} (HTTP ${r.status})`); return r.arrayBuffer(); })));
    // (the dev server serves module workers, which would need a second WASM build: production only)
    if (!import.meta.env.DEV && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
      // One bounded attempt: some browsers hang while creating MediaPipe inside a worker.
      try { await this.initWorker(base, softwareGl() ? 'CPU' : 'GPU'); this.path = `worker · ${softwareGl() ? 'CPU' : 'GPU'}`; return; }
      catch (e) { console.warn('Vision worker unavailable, using main thread', e); this.worker?.terminate(); this.worker = null; }
    }
    // A software-emulated "GPU" is far slower than the CPU (XNNPACK) path.
    const delegate = softwareGl() ? 'CPU' : 'GPU';
    try { this.local = await createVision(base, false, delegate); this.path = `main thread · ${delegate}`; }
    catch { this.local = await createVision(base, false, 'CPU'); this.path = 'main thread · CPU'; }
  }

  private initWorker(base: string, delegate: 'GPU' | 'CPU') {
    return new Promise<void>((resolve, reject) => {
      const w = (this.worker = new VisionWorker());
      const timer = setTimeout(() => reject(new Error('Vision worker timed out')), 12000);
      w.onerror = (e) => { clearTimeout(timer); reject(new Error(e.message)); };
      w.onmessage = (e) => {
        if (e.data.type === 'ready') { clearTimeout(timer); w.onmessage = (ev) => this.receive(ev.data); resolve(); }
        else if (e.data.type === 'error') { clearTimeout(timer); reject(new Error(e.data.message)); }
      };
      w.postMessage({ type: 'init', base, delegate, useModule: false });
    });
  }

  private receive(m: { type: string; result?: VisionResult; message?: string }) {
    this.busy = false;
    if (m.type === 'result') { this.errors = 0; this.onResult(m.result!); }
    else if (++this.errors > 5) this.onFailure(m.message ?? 'Inference failed');
  }

  async submit(video: HTMLVideoElement, ts: number, runFace: boolean) {
    if (this.closed) return;
    if (this.busy) { this.dropped++; return; }
    if (this.local) {
      try { this.onResult(this.local.detect(video, ts, runFace)); }
      catch (e) { if (++this.errors > 5) this.onFailure(String(e)); }
      return;
    }
    if (!this.worker) return;
    this.busy = true;
    try {
      const width = Math.min(640, video.videoWidth);
      const bitmap = await createImageBitmap(video, { resizeWidth: width, resizeHeight: Math.round((width * video.videoHeight) / video.videoWidth) });
      if (this.closed) { bitmap.close(); return; }
      this.worker!.postMessage({ type: 'frame', bitmap, ts, runFace }, [bitmap]);
    } catch { this.busy = false; }
  }

  close() {
    this.closed = true;
    this.worker?.terminate();
    this.worker = null;
    this.local?.close();
    this.local = null;
  }
}

function softwareGl(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return !gl || /swiftshader|llvmpipe|software/i.test(name);
}
