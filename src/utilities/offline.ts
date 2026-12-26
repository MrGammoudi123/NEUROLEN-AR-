/** Explicit offline download with progress and verification. */
export const CACHE_NAME = 'neurolens-v2';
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
  const estimate = await navigator.storage?.estimate?.();
  if (estimate?.quota && estimate.quota - (estimate.usage ?? 0) < total)
    throw new Error(`Not enough browser storage: ${(total / 1e6).toFixed(0)} MB needed.`);
  let done = 0;
  for (const f of manifest.files) {
    const url = new URL(f.path, base).href;
    // resume: data files already stored with the right size are not downloaded again
    const app = /^(index\.html|sw\.js|vision\/)/.test(f.path);
    const have = app ? undefined : await cache.match(url);
    if (!have || (await have.blob()).size !== f.bytes) {
      const res = await fetch(url, { cache: 'reload' });
      if (!res.ok) throw new Error(`Download failed: ${f.path} (HTTP ${res.status})`);
      const body = await res.blob();
      // a truncated file or an HTML fallback page must not count as downloaded (the app shell may differ per build)
      if (!app && body.size !== f.bytes) throw new Error(`Download failed: ${f.path} is incomplete or missing`);
      await cache.put(url, new Response(body, { headers: res.headers }));
    }
    done += f.bytes;
    onProgress(done, total);
  }
  await navigator.storage?.persist?.().catch(() => false);
  const missing = await missingFiles(manifest, cache, base);
  if (missing.length) throw new Error(`Incomplete download: ${missing.join(', ')}`);
}
