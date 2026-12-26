// REAL inference on SYNTHETIC camera input: an AI-generated still is drawn to a canvas stream and
// translated / rolled / scaled. This validates integration, not physical-webcam performance.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const server = spawn('npx', ['vite', 'preview', '--port', '4175', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
const log = [];
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.push(m.text().slice(0, 200)));
page.on('pageerror', (e) => log.push('pageerror: ' + e.message));
const img = (n) => 'data:image/jpeg;base64,' + readFileSync(`tests/fixtures/${n}.jpg`).toString('base64');
await page.addInitScript(() => {
  window.__cam = { src: 'face', dx: 0, dy: 0, roll: 0, zoom: 1, images: {}, tracks: [] };
  navigator.mediaDevices.getUserMedia = async () => {
    const c = document.createElement('canvas'); c.width = 960; c.height = 540;
    const g = c.getContext('2d');
    setInterval(() => {
      const s = window.__cam, im = s.images[s.src];
      g.fillStyle = '#bbb'; g.fillRect(0, 0, 960, 540);
      if (!im?.complete) return;
      g.save(); g.translate(480 + s.dx, 270 + s.dy); g.rotate(s.roll); g.scale(s.zoom, s.zoom);
      const k = Math.max(960 / im.width, 540 / im.height);
      g.drawImage(im, -im.width * k / 2, -im.height * k / 2, im.width * k, im.height * k); g.restore();
    }, 66);
    const stream = c.captureStream(15);
    window.__cam.tracks = stream.getTracks();
    return stream;
  };
});
await page.goto('http://localhost:4175/');
await page.evaluate(([a, b]) => { for (const [k, v] of [['face', a], ['pinch', b]]) { const i = new Image(); i.src = v; window.__cam.images[k] = i; } }, [img('synthetic_face'), img('synthetic_pinch')]);
const report = {};
const S = () => page.evaluate(() => {
  const { rt, getState } = window.__neurolens; const s = getState(); const o = rt.controller.object; const q = o.quaternion;
  const roll = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
  const p = rt.engine.project(o.position);
  return { camera: s.camera, err: s.cameraError, face: s.faceTracked, hands: s.handCount, attach: s.attach, grabbing: s.grabbing, pos: o.position.toArray().map((v) => +v.toFixed(1)), rollDeg: +(roll * 57.3).toFixed(1), scale: +o.scale.toFixed(4), screen: [Math.round(p.x), Math.round(p.y)], diag: rt.diag };
});
const cam = (o) => page.evaluate((o) => Object.assign(window.__cam, o), o);
const settle = (ms = 7000) => page.waitForTimeout(ms);
const t0 = Date.now();
await page.getByRole('button', { name: 'Start AR Lab' }).click();
await page.waitForFunction(() => ['live', 'error'].includes(window.__neurolens.getState().camera), null, { timeout: 150000 });
report.startMs = Date.now() - t0;
console.log('camera', (await S()).camera, (await S()).err, report.startMs, 'ms');
await page.waitForFunction(() => window.__neurolens.getState().faceTracked, null, { timeout: 60000 }).catch(() => console.log('NO FACE'));
await settle(8000);
report.centre = await S(); await page.screenshot({ path: 'docs/screenshots/18-tracking-calibration.jpg' });
await page.evaluate(() => { const { setState, getState } = window.__neurolens; setState({ calibrating: false, opacity: { ...getState().opacity, skull: 0.45, mandible: 0.45 } }); });
await settle(1500); await page.screenshot({ path: 'docs/screenshots/19-tracking-skull.jpg' });
await cam({ dx: 110 }); await settle(); report.shifted = await S();
await cam({ dx: 0, roll: 0.26 }); await settle(); report.rolled = await S();
await page.screenshot({ path: 'docs/screenshots/20-tracking-rolled.jpg' });
await cam({ roll: 0, zoom: 1.2 }); await settle(); report.closer = await S();
await cam({ zoom: 1, src: 'none' }); await settle(7000); report.lost = await S();
await cam({ src: 'face' }); await settle(); report.recovered = await S();
// hands: pinch at both sides, then lean closer (pull) to detach
await cam({ src: 'pinch' }); await settle(7000);
report.hands = await S();
report.ratios = await page.evaluate(() => [...window.__neurolens.rt.hands.values()].map((h) => ({ ratio: +h.feat.pinchRatio.toFixed(2), pinching: h.gesture.pinching, pose: h.gesture.pose, at: [Math.round(h.cursor.x), Math.round(h.cursor.y)] })));
report.anchors = await page.evaluate(() => window.__neurolens.rt.controller.grabAnchors());
await page.screenshot({ path: 'docs/screenshots/21-hands-grab.jpg' });
for (const zoom of [1.08, 1.16, 1.24, 1.3]) { await cam({ zoom }); await settle(900); }
await settle(2500); report.pulled = await S();
await page.screenshot({ path: 'docs/screenshots/22-detached.jpg' });
await cam({ zoom: 1, src: 'face' }); await settle(3000); report.released = await S();
await cam({ dx: -130 }); await settle(); report.headMovedWhileDetached = await S();
await cam({ dx: 0 });
if (await page.getByRole('button', { name: 'Reattach', exact: true }).count()) {
  await page.getByRole('button', { name: 'Reattach', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm reattach' }).click();
  console.log('after confirm', (await S()).attach, await page.evaluate(() => !!window.__neurolens.rt.controller.head));
} else console.log('NOT DETACHED: skipping reattach');
await settle(); report.reattached = await S();
// hands-free UI: open the radial menu, then let two REAL detected pinches land on its buttons
await cam({ zoom: 0.83, src: 'face' }); await settle(3000);
await page.evaluate(() => window.__neurolens.setState({ radial: true, tool: 'explore', brainOut: false }));
await cam({ src: 'pinch' }); await settle(8000);
report.gestureUi = await page.evaluate(() => { const s = window.__neurolens.getState(); return { radialClosed: !s.radial, tool: s.tool, brainOut: s.brainOut }; });
await page.screenshot({ path: 'docs/screenshots/23-gesture-menu-result.jpg' });
await cam({ zoom: 1, src: 'face' }); await settle(2000);
await page.getByRole('button', { name: 'Camera off' }).click(); await settle(500);
report.tracksAfterOff = await page.evaluate(() => window.__cam.tracks.map((t) => t.readyState));
report.log = [...new Set(log)].slice(0, 12);
writeFileSync('docs/camera-test-results.json', JSON.stringify(report, null, 1));
const brief = Object.fromEntries(Object.entries(report).map(([k, v]) => [k, v?.pos ? { ...v, diag: undefined, err: undefined } : v]));
for (const [k, v] of Object.entries(brief)) console.log(k, JSON.stringify(v));
console.log('diag', JSON.stringify(report.hands.diag));
await browser.close(); server.kill();
