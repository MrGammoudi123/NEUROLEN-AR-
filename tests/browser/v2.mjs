// V2 journeys on the production build: camera lifecycle and failure modes with REAL MediaPipe on a SYNTHETIC camera.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const PORT = 4190, BASE = `http://localhost:${PORT}/`;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = [], measures = {};
const only = process.argv[2];
const face = 'data:image/jpeg;base64,' + readFileSync('tests/fixtures/synthetic_face.jpg').toString('base64');
const fakeCamera = (src) => {
  window.__tracks = []; window.__gum = 0;
  const im = new Image(); im.src = src;
  navigator.mediaDevices.getUserMedia = async () => {
    window.__gum++;
    const c = document.createElement('canvas'); c.width = 960; c.height = 540; const g = c.getContext('2d');
    setInterval(() => g.drawImage(im, 0, 0, 960, 540), 100);
    const s = c.captureStream(10); window.__tracks.push(...s.getTracks()); return s;
  };
};
const check = (v, m) => { if (!v) throw new Error('assertion: ' + m); };
async function journey(name, opts, fn) {
  if (only && !name.includes(only)) return;
  const context = await browser.newContext({ viewport: { width: 1024, height: 576 }, ...opts });
  await context.addInitScript(fakeCamera, face);
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.DEBUG) { page.on('console', (m) => console.log('  c', m.text().slice(0, 200))); context.on('requestfailed', (r) => console.log('  failed', r.url().slice(0, 120))); }
  const t = Date.now();
  try { await fn(page, context); check(!errors.length, errors[0]); results.push({ name, ok: true, ms: Date.now() - t }); }
  catch (e) { results.push({ name, ok: false, error: String(e.message).slice(0, 300) }); }
  console.log(results.at(-1).ok ? 'PASS' : 'FAIL', name, results.at(-1).error ?? '');
  await context.close();
}
const S = (p) => p.evaluate(() => window.__neurolens.getState());
const load = async (p) => { await p.goto(BASE); await p.waitForFunction(() => window.__neurolens?.rt.engine.labelVolume && !window.__neurolens.getState().loading, null, { timeout: 90000 }); };
const wait = (p, fn, t = 150000) => p.waitForFunction(fn, null, { timeout: t });
const start = async (p) => { await p.getByRole('button', { name: /Start AR Lab|Camera on/ }).first().click(); await wait(p, () => ['live', 'error'].includes(window.__neurolens.getState().camera)); };
const tracked = (p) => wait(p, () => window.__neurolens.getState().faceTracked);

await journey('lifecycle: start, track in a worker, stop releases tracks, restart', {}, async (p) => {
  await load(p); await start(p); await tracked(p);
  const d = await p.evaluate(() => window.__neurolens.rt.diag);
  measures.path = d.path; measures.startMs = Math.round(d.startMs);
  check(d.path.startsWith('worker'), 'inference runs in a worker, got ' + d.path);
  await p.evaluate(() => window.__neurolens.setState({ calibrating: false }));
  await p.getByRole('button', { name: 'Camera off' }).click();
  check(await p.evaluate(() => window.__tracks.every((t) => t.readyState === 'ended')), 'all tracks ended');
  await start(p); await tracked(p);
});

await journey('disconnection: one automatic recovery', {}, async (p) => {
  await load(p); await start(p); await tracked(p);
  await p.evaluate(() => { const t = window.__tracks.at(-1); t.stop(); t.dispatchEvent(new Event('ended')); });
  await wait(p, () => window.__gum === 2 && window.__neurolens.getState().camera === 'live');
  await tracked(p);
});

await journey('cancel while loading leaves no camera running', {}, async (p) => {
  await load(p);
  await p.getByRole('button', { name: 'Start AR Lab' }).click();
  await p.getByRole('button', { name: 'Cancel' }).click();
  await p.waitForTimeout(6000);
  check((await S(p)).camera === 'off', 'camera stays off');
  check(await p.evaluate(() => window.__tracks.every((t) => t.readyState === 'ended')), 'all tracks ended');
});

await journey('bundled model answered with HTML (HTTP 200) -> verified public fallback', { serviceWorkers: 'block' }, async (p) => {
  await p.route('**/tracking/face_landmarker.task', (r) => (r.request().url().startsWith(BASE) ? r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }) : r.continue()));
  await load(p); await start(p);
  check((await S(p)).camera === 'live', 'live via fallback: ' + (await S(p)).cameraError);
});

await journey('tracking files unreachable -> clear error, camera released', { serviceWorkers: 'block' }, async (p) => {
  await p.route(/\.task$/, (r) => r.fulfill({ status: 404, body: '' }));
  await load(p); await start(p);
  const s = await S(p);
  check(s.camera === 'error' && /could not be loaded/.test(s.cameraError), s.cameraError);
  await p.waitForTimeout(1000);
  check(await p.evaluate(() => window.__tracks.every((t) => t.readyState === 'ended')), 'camera released');
});

await journey('iframe without camera permission -> standalone link', {}, async (p) => {
  await p.route(BASE + 'host.html', (r) => r.fulfill({ contentType: 'text/html', body: `<iframe allow="camera 'none'" src="${BASE}" style="width:1000px;height:560px"></iframe>` }));
  await p.goto(BASE + 'host.html');
  const f = p.frameLocator('iframe');
  await f.getByRole('button', { name: 'Start AR Lab' }).click({ timeout: 60000 });
  await f.getByRole('alert').filter({ hasText: 'standalone' }).waitFor({ timeout: 30000 });
  await f.getByRole('link', { name: 'Open standalone' }).waitFor();
});

await journey('graphics context loss and restore', {}, async (p) => {
  await load(p);
  await p.getByRole('button', { name: 'Explore without camera' }).click();
  await p.evaluate(async () => { const gl = window.__neurolens.rt.engine.renderer.getContext(); const x = gl.getExtension('WEBGL_lose_context'); x.loseContext(); await new Promise((r) => setTimeout(r, 800)); x.restoreContext(); });
  await wait(p, () => window.__neurolens.getState().message.includes('restored'), 30000);
  await p.waitForTimeout(3000);
  check(await p.evaluate(() => window.__neurolens.rt.engine.stats.triangles > 10000), 'scene drawn again');
  await p.screenshot({ path: 'docs/screenshots/v2/context-restored.png' });
});

await journey('static view stops rendering (battery)', {}, async (p) => {
  await load(p);
  await p.getByRole('button', { name: 'Explore without camera' }).click();
  await p.waitForTimeout(9000);
  const a = await p.evaluate(() => window.__neurolens.rt.diag.renders);
  await p.waitForTimeout(3000);
  const b = await p.evaluate(() => window.__neurolens.rt.diag.renders);
  measures.idleRendersIn3s = b - a;
  check(b === a, `rendered ${b - a} idle frames`);
});

await journey('MRI workstation: click moves the linked planes; T2; close', {}, async (p) => {
  await load(p);
  await p.getByRole('button', { name: 'Explore without camera' }).click();
  await p.getByRole('button', { name: 'MRI ref' }).click();
  await p.getByRole('button', { name: 'MRI workstation' }).click();
  await p.getByText(/MNI RAS/).waitFor({ timeout: 60000 });
  const before = await p.getByText(/MNI RAS/).innerText();
  const box = await p.getByLabel('Axial reference MRI slice').boundingBox();
  await p.mouse.click(box.x + box.width / 2 + 40, box.y + box.height / 2 - 30);
  await p.waitForTimeout(1500);
  check((await p.getByText(/MNI RAS/).innerText()) !== before, 'crosshair moved');
  check((await S(p)).slice.kind === 'axial', '3D plane follows the active view');
  await p.getByRole('button', { name: 'T2', exact: true }).click();
  await p.getByText(/T2 \d+/).waitFor();
  await p.getByRole('button', { name: 'Close', exact: true }).click();
  check(!(await S(p)).workstation, 'closed');
});

await journey('exploded view: one bone returns while others stay apart', {}, async (p) => {
  await load(p);
  await p.getByRole('button', { name: 'Explore without camera' }).click();
  await p.evaluate(() => window.__neurolens.setState({ tool: 'explode', explode: 0.8, selected: 'frontal' }));
  await p.waitForTimeout(4000);
  await p.getByRole('button', { name: 'Put this bone back' }).click();
  await p.waitForTimeout(3000);
  const d = await p.evaluate(() => { const i = window.__neurolens.rt.engine.items; return [i.get('frontal').mesh.position.length(), i.get('occipital').mesh.position.length()]; });
  check(d[0] < 1 && d[1] > 20, 'positions ' + d);
});

await journey('offline: download, disconnect, reload, camera and tracking still start', {}, async (p, ctx) => {
  await load(p);
  await p.getByRole('button', { name: 'Settings' }).click();
  await p.getByRole('button', { name: /Download for offline use/ }).click();
  await p.getByText('All files cached and verified').waitFor({ timeout: 90000 });
  await ctx.setOffline(true);
  await p.reload();
  await wait(p, () => window.__neurolens?.rt.engine.labelVolume && !window.__neurolens.getState().loading, 90000);
  await start(p); await tracked(p);
});

await journey('sustained session: 3 minutes live with mode changes', {}, async (p) => {
  await load(p); await start(p); await tracked(p);
  await p.evaluate(() => window.__neurolens.setState({ calibrating: false }));
  const heap = () => p.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576));
  const samples = [];
  for (let i = 0; i < 18; i++) {
    await p.evaluate((i) => { const { rt, setState } = window.__neurolens; const m = ['realistic', 'atlas', 'xray', 'holo'][i % 4]; rt.setMode(m); setState({ explode: i % 3 === 0 ? 0.5 : 0 }); }, i);
    await p.waitForTimeout(10000);
    samples.push(await heap());
  }
  const s = await S(p);
  measures.sessionHeapMB = samples; measures.sessionRatePerSec = await p.evaluate(() => window.__neurolens.rt.diag.rate);
  check(s.camera === 'live' && s.faceTracked, 'still tracking');
  check(samples.at(-1) - samples[2] < 40, 'heap growth ' + samples);
});

await browser.close(); server.kill();
writeFileSync('docs/test-results-v2.json', JSON.stringify({ environment: 'headless Chromium, SwiftShader, 2 CPU cores, synthetic camera', results, measures }, null, 1));
console.log(JSON.stringify(measures), `${results.filter((r) => r.ok).length}/${results.length} passed`);
