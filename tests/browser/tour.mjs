// Drives the production build through the main journeys with mouse input and captures screenshots.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const server = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const only = process.argv[2]?.split(',');
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const log = [];
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.push(m.text()));
page.on('pageerror', (e) => log.push('pageerror: ' + e.message));
await page.goto('http://localhost:4174/');
const ready = () => page.waitForFunction(() => window.__neurolens?.rt.engine.labelVolume && !window.__neurolens.getState().loading, null, { timeout: 60000 });
await ready();
const shot = (n) => page.screenshot({ path: `docs/screenshots/${n}.jpg` });
const run = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms = 1600) => page.waitForTimeout(ms);
const reset = (yaw = 0) => run((yaw) => { const { rt } = window.__neurolens; rt.restore(); rt.controller.recenter(); rt.controller.rotate(yaw, 0); }, yaw);
const step = async (name, fn) => { if (only && !only.some((o) => name.startsWith(o))) return; await fn(); await shot(name); console.log('captured', name); };
await step('01-startup', async () => wait(800));
await page.getByRole('button', { name: 'Explore without camera' }).click();
await wait(600);
await step('02-anatomy-viewer', async () => { await reset(-0.55); await wait(); });
await step('03-transparent-skull', async () => { await reset(-1.0); await run(() => window.__neurolens.rt.preset('Transparent skull')); await run(() => window.__neurolens.setState({ tool: 'opacity' })); await wait(2500); });
await step('04-brain-atlas', async () => { await reset(-1.45); await run(() => { const { rt } = window.__neurolens; rt.preset('Brain only'); rt.setMode('atlas'); rt.select('lobe_temporal_l'); window.__neurolens.setState({ labels: true }); }); await wait(2500); });
await step('05-xray', async () => { await reset(-1.55); await run(() => window.__neurolens.rt.setMode('xray')); await wait(2500); });
await step('06-holographic', async () => { await reset(-0.7); await run(() => { const { rt } = window.__neurolens; rt.preset('Skull + brain'); rt.setMode('holo'); }); await wait(2500); });
await step('07-exploded', async () => { await reset(-0.4); await run(() => { window.__neurolens.rt.setTool('explode'); window.__neurolens.setState({ explode: 0.85 }); window.__neurolens.rt.controller.zoom(0.66); window.__neurolens.rt.select('sphenoid'); }); await wait(3500); });
await step('08-slicing', async () => { await reset(-0.75); await run(() => { const { rt, getState, setState } = window.__neurolens; rt.setTool('slice'); setState({ slice: { ...getState().slice, offset: 18 } }); rt.controller.rotate(0, 0.65); }); await wait(3000); });
await step('09-slice-coronal', async () => { await run(() => { const { rt, getState, setState } = window.__neurolens; rt.controller.recenter(); rt.controller.rotate(-0.35, 0); setState({ slice: { ...getState().slice, kind: 'coronal', offset: 2 } }); }); await wait(3000); });
await step('10-reference-mri', async () => { await reset(-0.6); await run(() => window.__neurolens.rt.setMode('mri')); await wait(2000); await run(() => window.__neurolens.rt.controller.rotate(0, 0.5)); await wait(5000); });
await step('11-quiz', async () => { await reset(-1.1); await run(() => window.__neurolens.rt.startQuiz()); await wait(1500); await run(() => { const { rt, getState } = window.__neurolens; rt.select('frontal'); }); await wait(2000); });
await step('12-brain-extracted', async () => { await reset(-0.3); await page.getByRole('button', { name: 'Extract brain' }).click(); await wait(3000); });
await step('13-radial-menu', async () => { await reset(); await page.getByRole('button', { name: 'Menu' }).click(); await wait(800); });
await run(() => window.__neurolens.setState({ radial: false }));
await step('14-magnifier', async () => { await reset(-0.5); await run(() => window.__neurolens.rt.setTool('magnifier')); await page.mouse.move(690, 320); await wait(2000); });
for (const [n, w, h] of [['15-mobile-portrait', 390, 844], ['16-mobile-slice', 360, 800], ['17-tablet', 1024, 768]]) {
  await step(n, async () => {
    await page.setViewportSize({ width: w, height: h }); await wait(500); await reset(-0.5);
    if (n === '16-mobile-slice') await run(() => window.__neurolens.rt.setTool('slice'));
    await wait(2500);
  });
}
await page.setViewportSize({ width: 1366, height: 768 });
console.log([...new Set(log)].slice(0, 15).join('\n') || 'no console errors');
await browser.close(); server.kill();
