/** Explicit offline download with progress and verification. */
export const CACHE_NAME = 'neurolens-v1';
export interface OfflineManifest { version: string; files: { path: string; bytes: number }[] }

export async function readManifest(fetcher: typeof fetch = fetch, base = document.baseURI): Promise<OfflineManifest> {
  const r = await fetcher(new URL('offline-manifest.json', base).href, { cache: 'no-store' });
  if (!r.ok) throw new Error('Offline manifest unavailable');
  return r.json();
}

/** Returns paths that are still missing or incomplete. */
export async function missingFiles(m: OfflineManifest, cache: Pick<Cache, 'match'>, base: string): Promise<string[]> {
  const out: string[] = [];
  for (const f of m.files) if (!(await cache.match(new URL(f.path, base).href))) out.push(f.path);
  return out;
}

export async function downloadForOffline(onProgress: (done: number, total: number) => void, base = document.baseURI) {
  if (!('serviceWorker' in navigator) || !('caches' in window)) throw new Error('Offline storage is not supported in this context.');
  await navigator.serviceWorker.register(new URL('sw.js', base).href);
  await navigator.serviceWorker.ready;
  const manifest = await readManifest(fetch, base);
  const cache = await caches.open(CACHE_NAME);
  const total = manifest.files.reduce((a, f) => a + f.bytes, 0);
  let done = 0;
  for (const f of manifest.files) {
    const url = new URL(f.path, base).href;
    const res = await fetch(url, { cache: 'reload' });
    if (!res.ok) throw new Error(`Download failed: ${f.path} (HTTP ${res.status})`);
    await cache.put(url, res);
    done += f.bytes;
    onProgress(done, total);
  }
  const missing = await missingFiles(manifest, cache, base);
  if (missing.length) throw new Error(`Incomplete download: ${missing.join(', ')}`);
}
