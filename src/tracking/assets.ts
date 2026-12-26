/** Verified loading of the tracking runtime: bundled copy first, pinned public copy only if the bundled one is absent or damaged. */
import { asset } from '../utilities/asset';

export interface TrackingFile { key: 'loader' | 'wasm' | 'face' | 'hand'; path: string; bytes: number; sha256: string; fallback: string }

const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm/';
const GCS = 'https://storage.googleapis.com/mediapipe-models/';

export const TRACKING_FILES: TrackingFile[] = [
  { key: 'loader', path: 'wasm/vision_wasm_module_internal.js', bytes: 345266, sha256: '359a23ccd39f2f4184bc5938d5788c859eff7f0760c36dc29b5facc3522210c8', fallback: CDN + 'vision_wasm_module_internal.js' },
  { key: 'wasm', path: 'wasm/vision_wasm_module_internal.wasm', bytes: 13793942, sha256: '9551169cf8ba633aef26ce709ec4fc9084540b119706440f66ce8f967418cf1a', fallback: CDN + 'vision_wasm_module_internal.wasm' },
  { key: 'face', path: 'tracking/face_landmarker.task', bytes: 3758596, sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff', fallback: GCS + 'face_landmarker/face_landmarker/float16/1/face_landmarker.task' },
  { key: 'hand', path: 'tracking/hand_landmarker.task', bytes: 7819105, sha256: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1', fallback: GCS + 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task' },
];

/** A static host may answer a missing file with index.html and HTTP 200, so size and hash are checked, not just the status. */
export async function verify(data: ArrayBuffer, f: Pick<TrackingFile, 'bytes' | 'sha256'>): Promise<boolean> {
  if (data.byteLength !== f.bytes) return false;
  if (!globalThis.crypto?.subtle) return true;
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hash === f.sha256;
}

async function read(url: string, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const stall = new AbortController();
  let timer = setTimeout(() => stall.abort(), 20000);
  try {
    const res = await fetch(url, { signal: stall.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!res.body) return await res.arrayBuffer();
    const reader = res.body.getReader(), chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // the watchdog measures silence, not total time: slow connections are fine
      clearTimeout(timer);
      timer = setTimeout(() => stall.abort(), 20000);
      chunks.push(value); size += value.length; onBytes(value.length);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out.buffer;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadTrackingFile(f: TrackingFile, onBytes: (n: number) => void = () => {}, sources = [asset(f.path), f.fallback]) {
  let reason = '';
  for (const url of sources) {
    try {
      const data = await read(url, onBytes);
      if (await verify(data, f)) return { data, url };
      reason = 'file is missing or damaged';
    } catch (e) { reason = (e as Error).message; }
  }
  throw new Error(`Tracking file ${f.path} could not be loaded (${reason}). Check the connection and retry.`);
}

export async function loadTracking(progress: (done: number, total: number) => void) {
  const total = TRACKING_FILES.reduce((a, f) => a + f.bytes, 0);
  let done = 0;
  const files = await Promise.all(TRACKING_FILES.map((f) => loadTrackingFile(f, (n) => progress(Math.min(total, (done += n)), total))));
  const [loader, wasm, face, hand] = files;
  return {
    // blob URLs: the verified bytes are used (no second download, no dependency on the host's MIME types)
    loaderUrl: URL.createObjectURL(new Blob([loader.data], { type: 'text/javascript' })),
    wasmUrl: URL.createObjectURL(new Blob([wasm.data], { type: 'application/wasm' })),
    faceModel: new Uint8Array(face.data),
    handModel: new Uint8Array(hand.data),
    usedFallback: files.some((f, i) => f.url === TRACKING_FILES[i].fallback),
  };
}
