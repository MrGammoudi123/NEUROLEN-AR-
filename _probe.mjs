// Same probe for V1 and V2: synthetic camera, measures start time, inference, fps, main-thread blocking.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
const [dir, port] = [process.argv[2], +process.argv[3]];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
const srv = createServer((q, r) => { let f = path.join(dir, decodeURIComponent(q.url.split('?')[0])); if (!existsSync(f) || statSync(f).isDirectory()) f = path.join(dir, 'index.html'); r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(port);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });

page.on('pageerror', (e) => console.log('pageerror', e.message));
const img = 'data:image/jpeg;base64,' + readFileSync('/home/user/sandbox/tests/fixtures/synthetic_face.jpg').toString('base64');
await page.addInitScript((src) => {
  const im = new Image(); im.src = src;
  navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.width = 960; c.height = 540; const g = c.getContext('2d'); setInterval(() => im.complete && g.drawImage(im, 0, 0, 960, 540), 66); return c.captureStream(15); };
  window.__long = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__long += e.duration))).observe({ entryTypes: ['longtask'] });
}, img);
await page.goto(`http://localhost:${port}/`);
await page.waitForTimeout(4000);
// studio: continuously rotating model, so both versions redraw
await page.getByRole('button', { name: 'Explore without camera' }).click();
await page.waitForTimeout(6000);
const studioFps = await page.evaluate(() => new Promise((res) => { const rt = window.__neurolens.rt, e = rt.engine, orig = e.render.bind(e); let n = 0, on = true; e.render = () => { n++; orig(); }; const spin = () => { if (!on) return; rt.controller.rotate(0.02, 0); requestAnimationFrame(spin); }; spin(); setTimeout(() => { on = false; e.render = orig; res(n / 10); }, 10000); }));
await page.reload();
await page.waitForTimeout(4000);
const t0 = Date.now();
await page.getByRole('button', { name: 'Start AR Lab' }).click();
await page.waitForFunction(() => ['live', 'error'].includes(window.__neurolens.getState().camera), null, { timeout: 150000 });
const startMs = Date.now() - t0;
await page.waitForFunction(() => window.__neurolens.getState().faceTracked, null, { timeout: 90000 }).catch(() => console.log('NO FACE'));
await page.waitForTimeout(3000);
await page.evaluate(() => { window.__long = 0; const rt = window.__neurolens.rt, v = rt.vision, old = v.onResult; window.__m = { n: 0, f: 0, fn: 0, h: 0 }; v.onResult = (x) => { const m = window.__m; m.n++; m.h += x.handMs; if (x.faceMs >= 0) { m.f += x.faceMs; m.fn++; } old(x); }; });
await page.waitForTimeout(12000);
console.log(JSON.stringify({ studioFps, ...await page.evaluate((startMs) => ({ startMs, camera: window.__neurolens.getState().camera, err: window.__neurolens.getState().cameraError, mainThreadBlockedPct: +(window.__long / 120).toFixed(0), updatesPerSec: +(window.__m.n / 12).toFixed(2), faceMs: Math.round(window.__m.f / window.__m.fn), handMs: Math.round(window.__m.h / window.__m.n), path: window.__neurolens.rt.diag.path }), startMs) }));
await browser.close(); srv.close();
