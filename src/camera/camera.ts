export function isEmbedded() { return typeof window !== 'undefined' && window.self !== window.top; }

/** False when the hosting frame's permissions policy forbids the camera (only Chromium exposes this). */
export function cameraAllowedByPolicy(doc: unknown = typeof document === 'undefined' ? null : document): boolean {
  const d = doc as { permissionsPolicy?: { allowsFeature(f: string): boolean }; featurePolicy?: { allowsFeature(f: string): boolean } } | null;
  return (d?.permissionsPolicy ?? d?.featurePolicy)?.allowsFeature('camera') ?? true;
}

export function cameraErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  const embedded = isEmbedded();
  if (name === 'InsecureContext') return 'Camera access needs a secure (HTTPS or localhost) page.';
  if (name === 'Unsupported') return 'This browser does not provide camera access or WebAssembly. Try a current Chrome, Edge, Firefox or Safari.';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return embedded
      ? 'Camera access was blocked. This page is embedded in a frame that may not allow the camera: open it as a standalone page.'
      : 'Camera permission was denied. Click the camera or lock icon in the address bar, allow the camera, then retry. On phones, also check the browser app permission.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No suitable camera was found. Connect one and retry.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The camera is busy. Close other applications using it and retry.';
  if (name === 'NoFrames') return 'The camera opened but sent no picture (black or frozen video). Close other camera apps, check the privacy shutter, or switch camera.';
  return `Camera or tracking could not start: ${(e as Error)?.message ?? e}`;
}

const SIZE = { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 30 } };

export async function openCamera(front: boolean, deviceId?: string): Promise<MediaStream> {
  if (!window.isSecureContext) throw { name: 'InsecureContext' };
  if (!navigator.mediaDevices?.getUserMedia || typeof WebAssembly === 'undefined') throw { name: 'Unsupported' };
  if (!cameraAllowedByPolicy()) throw { name: 'SecurityError' };
  // Some drivers reject preferred constraints or a remembered device: fall back step by step.
  const attempts: MediaTrackConstraints[] = [
    ...(deviceId ? [{ ...SIZE, deviceId: { exact: deviceId } }] : []),
    { ...SIZE, facingMode: front ? 'user' : 'environment' },
    {},
  ];
  let last: unknown;
  for (const video of attempts) {
    try { return await navigator.mediaDevices.getUserMedia({ audio: false, video: Object.keys(video).length ? video : true }); }
    catch (e) {
      last = e;
      const name = (e as { name?: string }).name;
      if (name === 'NotAllowedError' || name === 'SecurityError') break;
    }
  }
  throw last;
}

/** Attach the stream and wait until a real frame exists, instead of showing a black view forever. */
export async function startVideo(video: HTMLVideoElement, stream: MediaStream, timeoutMs = 10000) {
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  const start = performance.now();
  // play() itself can stay pending when no frames arrive
  void video.play().catch(() => {});
  while (video.readyState < 2 || !video.videoWidth) {
    if (performance.now() - start > timeoutMs) throw { name: 'NoFrames' };
    await new Promise((r) => setTimeout(r, 50));
  }
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}
