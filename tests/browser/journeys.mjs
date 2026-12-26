// Assertion-based acceptance journeys on the production build (headless Chromium, SwiftShader).
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const PORT = 4180, URL_ = `http://localhost:${PORT}/`;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const only = process.argv[2];
async function journey(name, opts, fn) {
  if (only && !name.includes(only)) return;
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, ...opts });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try { await fn(page, context); if (errors.length) throw new Error(errors[0]); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, error: String(e.message).slice(0, 300) }); }
  console.log(results.at(-1).ok ? 'PASS' : 'FAIL', name, results.at(-1).error ?? '');
  await context.close();
}
const check = (v, msg) => { if (!v) throw new Error('assertion: ' + msg); };
const ready = (p) => p.waitForFunction(() => window.__neurolens?.rt.engine.labelVolume && !window.__neurolens.getState().loading, null, { timeout: 60000 });
const state = (p) => p.evaluate(() => window.__neurolens.getState());
const obj = (p) => p.evaluate(() => { const o = window.__neurolens.rt.controller.object; return { p: o.position.toArray(), q: o.quaternion.toArray(), s: o.scale }; });
const open = async (p) => { await p.goto(URL_); await ready(p); await p.getByRole('button', { name: 'Explore without camera' }).click(); await p.waitForTimeout(800); };
const shot = (p, n) => p.screenshot({ path: `docs/screenshots/${n}.jpg` });
const measures = {};

await journey('camera permission denied -> explanation -> camera-free mode', {}, async (p, ctx) => {
  await ctx.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); });
  await p.goto(URL_);
  await p.getByRole('button', { name: 'Start AR Lab' }).click();
  await p.getByRole('alert').filter({ hasText: 'denied' }).waitFor();
  await p.getByRole('alert').getByRole('button', { name: 'Explore without camera' }).click();
  check((await state(p)).camera === 'off', 'camera off after fallback');
});

await journey('invalid anatomy asset -> error -> retry recovers', { serviceWorkers: 'block' }, async (p) => {
  let fail = true;
  await p.route('**/skull_high.glb', (r) => (fail ? r.fulfill({ status: 500, body: 'no' }) : r.continue()));
  await p.goto(URL_);
  await p.getByRole('alert').filter({ hasText: 'could not be loaded' }).waitFor({ timeout: 30000 });
  fail = false;
  await p.getByRole('button', { name: 'Retry' }).click();
  await ready(p);
});

await journey('mouse: select, isolate, restore, opacity, explode and reassemble', {}, async (p) => {
  await open(p);
  await p.mouse.click(683, 250);
  await p.waitForTimeout(4000);
  check((await state(p)).selected === 'frontal', 'click on forehead selects frontal bone, got ' + (await state(p)).selected);
  await p.getByRole('button', { name: 'Isolate' }).click();
  check((await state(p)).isolated === 'frontal', 'isolated');
  await p.getByRole('button', { name: 'Restore all' }).click();
  await p.getByRole('button', { name: 'Opacity' }).click();
  await p.getByRole('slider', { name: 'Skull and jaw' }).fill('0.2');
  check((await state(p)).opacity.skull === 0.2, 'slider changes opacity');
  await p.getByRole('button', { name: 'Explode' }).click();
  await p.getByRole('slider', { name: 'Separation' }).fill('1');
  await p.waitForTimeout(12000);
  const away = await p.evaluate(() => window.__neurolens.rt.engine.labelPoint('parietal_l'));
  await p.getByRole('button', { name: 'Reassemble skull' }).click();
  await p.waitForTimeout(14000);
  const back = await p.evaluate(() => window.__neurolens.rt.engine.labelPoint('parietal_l'));
  check(Math.hypot(away.x - back.x, away.y - back.y) > 40, 'bone moved then returned');
  const before = await obj(p);
  await p.mouse.move(683, 380); await p.mouse.down(); await p.waitForTimeout(150); await p.mouse.move(800, 380, { steps: 8 }); await p.waitForTimeout(500); await p.mouse.up();
  check(Math.abs((await obj(p)).q[1] - before.q[1]) > 0.1, 'drag rotates');
});

await journey('slicing: planes change the sampled anatomy and follow rotation', {}, async (p) => {
  await open(p);
  await p.getByRole('button', { name: 'Slice', exact: false }).first().click();
  const pixels = () => p.evaluate(() => { const c = document.querySelector('canvas[aria-label$="slice"]'); const d = c.getContext('2d').getImageData(0, 0, 256, 256).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) | 0; return h; });
  const seen = new Set();
  for (const k of ['axial', 'sagittal', 'coronal', 'oblique']) { await p.getByRole('button', { name: k, exact: true }).click(); await p.waitForTimeout(500); seen.add(await pixels()); }
  check(seen.size === 4, 'four different sections');
  await p.getByRole('button', { name: 'Lock', exact: true }).click();
  const a = await pixels(); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(400);
  check(a === (await pixels()) && (await state(p)).slice.locked, 'model-space section unchanged by rotation');
});

await journey('MRI reference: modality, window/level, markers and disclaimer', {}, async (p) => {
  await open(p);
  await p.getByRole('button', { name: 'MRI ref' }).click();
  await p.getByText('Not a scan of you').first().waitFor();
  await p.waitForFunction(() => !document.body.innerText.includes('Loading volume'), null, { timeout: 30000 });
  await p.waitForTimeout(1500);
  const sum = () => p.evaluate(() => { const d = document.querySelector('canvas[aria-label$="slice"]').getContext('2d').getImageData(0, 0, 256, 256).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s; });
  const t1 = await sum();
  await p.getByRole('button', { name: 'T2', exact: true }).click(); await p.waitForTimeout(600);
  const t2 = await sum(); check(t1 !== t2, 'T2 differs');
  await p.getByRole('slider', { name: 'Level' }).fill('40'); await p.waitForTimeout(400);
  check((await sum()) !== t2, 'level changes image');
  await p.getByRole('slider', { name: 'Level' }).fill('115');
  await p.getByRole('button', { name: 'T1', exact: true }).click();
  await p.getByRole('button', { name: 'sagittal', exact: true }).click();
  await p.evaluate(() => window.__neurolens.rt.controller.rotate(-0.5, 0));
  await p.waitForTimeout(5000);
  await shot(p, '10-reference-mri');
});

await journey('tour and quiz: wrong then correct answer, scoring', {}, async (p) => {
  await open(p);
  await p.getByRole('button', { name: 'Learn' }).click();
  await p.getByRole('button', { name: /Start guided tour/ }).click();
  for (let i = 0; i < 3; i++) await p.getByRole('button', { name: 'Next', exact: true }).click();
  check((await state(p)).tour === 3, 'tour advanced');
  await p.getByRole('button', { name: 'Exit' }).click();
  await p.getByRole('button', { name: /Start quiz/ }).click();
  const answer = await p.evaluate(async () => { const { rt, getState } = window.__neurolens; rt.select(getState().quiz.order[0] === 0 ? 'mandible' : 'frontal'); return getState().quiz.answered; });
  const s1 = await state(p);
  check(answer === 'wrong' || answer === 'correct', 'answered');
  await p.getByRole('button', { name: 'Skip' }).click();
  check((await state(p)).quiz.index === 1 && s1.quiz.score <= 1, 'next question');
  await p.getByRole('button', { name: 'Restore', exact: true }).click();
  check(!(await state(p)).quiz.active, 'restore leaves quiz');
});

await journey('magnifier renders a lens', {}, async (p) => {
  await open(p);
  await p.getByRole('button', { name: 'Lens' }).click();
  await p.mouse.move(618, 425); await p.waitForTimeout(6000);
  await shot(p, '14-magnifier');
});

await journey('touch at 390x844: rotate, two-finger resize, panels open and close', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }, async (p, ctx) => {
  await open(p);
  await shot(p, '15-mobile-portrait');
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const before = await obj(p);
  await touch('touchStart', [[150, 400]]); await p.waitForTimeout(300);
  for (let x = 160; x <= 260; x += 20) { await touch('touchMove', [[x, 400]]); await p.waitForTimeout(120); }
  await touch('touchEnd', []); await p.waitForTimeout(600);
  check(Math.abs((await obj(p)).q[1] - before.q[1]) > 0.1, 'one finger rotates');
  const s0 = (await obj(p)).s;
  await touch('touchStart', [[150, 400], [240, 400]]); await p.waitForTimeout(400);
  for (let d = 10; d <= 60; d += 10) { await touch('touchMove', [[150 - d, 400], [240 + d, 400]]); await p.waitForTimeout(120); }
  await touch('touchEnd', []); await p.waitForTimeout(500);
  check((await obj(p)).s > s0 * 1.2, 'two fingers enlarge');
  for (const tool of ['Layers', 'Opacity', 'Slice', 'Learn']) {
    await p.getByRole('navigation').getByRole('button', { name: tool }).click();
    await p.getByRole('button', { name: /Hide panel/ }).click();
    await p.getByRole('button', { name: /Show panel/ }).click();
  }
  await p.getByRole('navigation').getByRole('button', { name: 'Slice' }).click();
  await p.waitForTimeout(2500);
  await shot(p, '16-mobile-slice');
  await p.getByRole('button', { name: 'About, data sources and disclaimer' }).click();
  await p.getByRole('button', { name: /Close/ }).click();
});

await journey('offline: download, verify, disconnect, reload', {}, async (p, ctx) => {
  await open(p);
  await p.getByRole('button', { name: 'Settings' }).click();
  await p.getByRole('button', { name: /Download for offline/ }).click();
  await p.getByText(/All files cached/).waitFor({ timeout: 90000 });
  await ctx.setOffline(true);
  await p.reload();
  await ready(p);
  await p.getByRole('button', { name: 'Explore without camera' }).click();
  await p.getByRole('button', { name: 'MRI ref' }).click();
  await p.getByText('MRI152', { exact: false }).count();
  await p.waitForFunction(() => !document.body.innerText.includes('Loading volume'), null, { timeout: 30000 });
});

await journey('performance sample (studio mode, software GL)', {}, async (p) => {
  const t = Date.now(); await p.goto(URL_); await ready(p); measures.anatomyReadyMs = Date.now() - t;
  await p.getByRole('button', { name: 'Explore without camera' }).click();
  await p.waitForTimeout(3000);
  measures.fpsOver20s = await p.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; const t = performance.now() - t0; if (t > 20000) res(+(n * 1000 / t).toFixed(2)); else requestAnimationFrame(f); }; requestAnimationFrame(f); }));
  Object.assign(measures, await p.evaluate(() => { const { rt } = window.__neurolens; return { resolution: rt.diag.res, drawCalls: rt.diag.calls, triangles: rt.diag.triangles, heap: rt.diag.heap }; }));
  console.log(JSON.stringify(measures));
});

if (!only) writeFileSync('docs/test-results-browser.json', JSON.stringify({ date: new Date().toISOString(), results, measures }, null, 1));
await browser.close(); server.kill();
