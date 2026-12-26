/** Latest-frame-only inference with backpressure: at most one frame is ever in flight.
 *  Order of preference: module worker (GPU, then CPU) → main thread. */
import { asset } from '../utilities/asset';
import { loadTracking } from './assets';
import type { VisionResult } from './visionCore';

type Delegate = 'GPU' | 'CPU';
type Local = { detect(v: HTMLVideoElement, ts: number, runFace: boolean): VisionResult; close(): void };
const STAGE_TIMEOUT = 20000;
const FRAME_TIMEOUT = 10000;
/** the first inference compiles shaders and kernels and can be far slower */
const FIRST_FRAME_TIMEOUT = 60000;

export class VisionClient {
  private worker: Worker | null = null;
  private local: Local | null = null;
  private files: Awaited<ReturnType<typeof loadTracking>> | null = null;
  private busy = false;
  private busySince = 0;
  private closed = false;
  private errors = 0;
  private answered = false;
  private ready = false;
  dropped = 0;
  path = '';
  initMs = 0;
  onResult: (r: VisionResult) => void = () => {};
  onFailure: (message: string) => void = () => {};
  onProgress: (label: string) => void = () => {};

  async init() {
    const t0 = performance.now();
    let pct = -1;
    this.files = await loadTracking((done, total) => {
      const next = Math.floor((done / total) * 100);
      if (next !== pct) this.onProgress(`Loading tracking files ${(pct = next)}%`);
    });
    if (this.closed) return this.close(); // cancelled while downloading: release the blob URLs
    // A software-emulated "GPU" is far slower than the CPU (XNNPACK) path.
    const delegates: Delegate[] = softwareGl() ? ['CPU'] : ['GPU', 'CPU'];
    if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
      for (const delegate of delegates) {
        try {
          await this.initWorker(delegate);
          this.path = `worker · ${delegate}`;
          this.ready = true;
          this.initMs = performance.now() - t0;
          return;
        } catch (e) {
          console.warn(`Vision worker (${delegate}) unavailable`, e);
          this.worker?.terminate(); this.worker = null;
          if (this.closed) return;
        }
      }
    }
    this.onProgress('Starting tracking (compatibility mode)');
    const { createVision } = await import(/* @vite-ignore */ asset('vision/core.js'));
    for (const delegate of delegates) {
      try { this.local = await createVision(this.options(delegate)); this.path = `main thread · ${delegate}`; break; }
      catch (e) { if (delegate === 'CPU') throw e; }
    }
    this.initMs = performance.now() - t0;
    this.ready = true;
    if (this.closed) this.close();
  }

  private options(delegate: Delegate) {
    const f = this.files!;
    return { loaderUrl: f.loaderUrl, wasmUrl: f.wasmUrl, faceModel: f.faceModel, handModel: f.handModel, delegate };
  }

  private initWorker(delegate: Delegate) {
    return new Promise<void>((resolve, reject) => {
      const w = (this.worker = new Worker(asset('vision/worker.js'), { type: 'module' }));
      let timer = 0;
      const arm = () => { clearTimeout(timer); timer = window.setTimeout(() => reject(new Error('Vision worker stopped responding')), STAGE_TIMEOUT); };
      arm();
      w.onerror = (e) => { clearTimeout(timer); reject(new Error(e.message || 'Module workers are not supported')); };
      w.onmessage = (e) => {
        if (e.data.type === 'stage') { this.onProgress(e.data.stage); arm(); }
        else if (e.data.type === 'ready') { clearTimeout(timer); w.onmessage = (ev) => this.receive(ev.data); w.onerror = (ev) => this.onFailure(ev.message || 'Tracking worker crashed'); resolve(); }
        else if (e.data.type === 'error') { clearTimeout(timer); reject(new Error(e.data.message)); }
      };
      w.postMessage({ type: 'init', options: this.options(delegate) });
    });
  }

  private receive(m: { type: string; result?: VisionResult; message?: string }) {
    this.busy = false;
    if (this.closed) return;
    if (m.type === 'result') { if (!this.answered) console.info(`first inference after ${Math.round(performance.now() - this.busySince)} ms`); this.answered = true; this.errors = 0; this.onResult(m.result!); }
    else if (++this.errors > 5) this.onFailure(m.message ?? 'Inference failed');
  }

  /** Forget a frame that will never be answered (tab suspended) so tracking can continue. */
  resume() { this.busy = false; }

  async submit(video: HTMLVideoElement, ts: number, runFace: boolean) {
    // nothing may be queued before the model exists: an unanswered frame would block the single slot
    if (this.closed || !this.ready) return;
    if (this.busy) {
      if (ts - this.busySince > (this.answered ? FRAME_TIMEOUT : FIRST_FRAME_TIMEOUT)) { this.busy = false; this.onFailure('Tracking stopped responding'); }
      this.dropped++;
      return;
    }
    if (this.local) {
      try { this.onResult(this.local.detect(video, ts, runFace)); this.errors = 0; }
      catch (e) { if (++this.errors > 5) this.onFailure(String(e)); }
      return;
    }
    if (!this.worker) return;
    this.busy = true;
    this.busySince = ts;
    try {
      const width = Math.min(640, video.videoWidth);
      const bitmap = await createImageBitmap(video, { resizeWidth: width, resizeHeight: Math.round((width * video.videoHeight) / video.videoWidth) });
      if (this.closed || !this.worker) { bitmap.close(); return; }
      this.worker.postMessage({ type: 'frame', bitmap, ts, runFace }, [bitmap]);
    } catch { this.busy = false; }
  }

  close() {
    this.closed = true;
    this.worker?.terminate();
    this.worker = null;
    this.local?.close();
    this.local = null;
    if (this.files) { URL.revokeObjectURL(this.files.loaderUrl); URL.revokeObjectURL(this.files.wasmUrl); this.files = null; }
  }
}

function softwareGl(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return !gl || /swiftshader|llvmpipe|software/i.test(name);
}
