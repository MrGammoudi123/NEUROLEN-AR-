export function cameraErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  const embedded = typeof window !== 'undefined' && window.self !== window.top;
  if (name === 'InsecureContext') return 'Camera access needs a secure (HTTPS or localhost) page.';
  if (name === 'Unsupported') return 'This browser does not provide camera access or WebAssembly. Try a current Chrome, Edge, Firefox or Safari.';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return embedded
      ? 'Camera access was blocked. This page is embedded in a frame that may not allow the camera: open it as a standalone page.'
      : 'Camera permission was denied. Allow it in the browser address bar, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No suitable camera was found.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The camera is busy. Close other applications using it and retry.';
  return `Camera or tracking could not start: ${(e as Error)?.message ?? e}`;
}

export async function openCamera(front: boolean): Promise<MediaStream> {
  if (!window.isSecureContext) throw { name: 'InsecureContext' };
  if (!navigator.mediaDevices?.getUserMedia || typeof WebAssembly === 'undefined') throw { name: 'Unsupported' };
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: front ? 'user' : 'environment', width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 30 } },
  });
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}
