# NeuroLens V2: Interactive AR Anatomy Lab

A browser lab that places a reference skull and brain on your head and lets you detach, turn, fade, explode and section it with your hands. Everything runs locally; no accounts, APIs or backend.

> Educational anatomy visualization. The displayed anatomy is a reference model aligned approximately to your face. It is not a medical scan and cannot be used for diagnosis.

## Install and run
Requires Node 20+.
```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npx vite preview   # serve dist/
```
Runtime assets are served from `public/`. The three large tracking binaries are restored automatically before dev/build from pinned official sources, with exact byte-length and SHA-256 verification.

## Tests
```bash
npx vitest run                      # unit tests
npx playwright install chromium     # once
npm run build
node tests/browser/journeys.mjs     # acceptance journeys
node tests/browser/camera.mjs       # real MediaPipe on a synthetic camera feed
node tests/browser/v2.mjs           # camera lifecycle, failures, workstation, offline, 3-minute session
node tests/browser/gestures-camera.mjs
node tests/browser/tour.mjs         # screenshots
```

## Deployment
Any static host (Netlify, Vercel, GitHub Pages…): publish `dist/`. Asset paths are relative, so sub-paths work. Requirements: **HTTPS** (or localhost) for the camera and service worker; `.wasm` served as `application/wasm`. If the app is embedded in an iframe, the frame needs `allow="camera"`; otherwise open it as a standalone page (the app offers a link).

## Browser requirements
WebGL 2, WebAssembly (SIMD), `DecompressionStream`: current Chrome, Edge, Firefox or Safari. Module workers are used for tracking. Only Chromium (headless, software GL) was tested.

## Using the camera
Press **Start AR Lab** and allow the camera. Follow the 8-step calibration (skippable). Then:
1. Move your head; the skull follows.
2. Raise both hands beside the skull, pinch with both, and pull apart or toward the camera to detach.
3. One pinch moves it; two pinches move, resize and roll it.
4. Fingers held in front of the skull cover it. Drag an extracted brain back onto the skull to reinsert it.
5. Hold an open palm for the radial menu (opacity, slice, explode, learn…).
6. **Reattach → Confirm reattach** returns it to your head.

Every button and slider can be operated by pointing (hold to click) or pinching. Full table: [docs/GESTURES.md](docs/GESTURES.md). Fit can be adjusted under Settings.

## Camera-free use
**MRI ref → MRI workstation** shows linked axial, coronal and sagittal views. **Compare brains** sets the specimen beside the MNI average.

**Explore without camera**: drag to turn, Shift/right-drag to move, wheel or two-finger pinch to resize, click/tap to select. Keys: arrows, `+`/`-`, `[` `]` (slice), `L` labels, `F` freeze, `C` recenter, `R` reset, `P` presentation, `Esc`.

## Offline
Settings → **Download for offline use**. The button shows the size, progress and reports ready only after every file is verified in the cache. An interrupted download resumes. Updates: change the cache name in `public/sw.js` and `src/utilities/offline.ts`.

## Troubleshooting
| Problem | Try |
| --- | --- |
| Camera blocked | allow in the address bar; open the standalone page if embedded |
| Camera busy | close other video applications |
| Start-up takes long | first run downloads ~26 MB of tracking files (progress is shown) |
| Skull offset or small | Settings → Head fit |
| Slow | Settings → Quality: performance, hide hand skeleton |
| Poor tracking | even front light, plain background, whole hands in view |

## Documentation
[Architecture](docs/ARCHITECTURE.md) · [Gestures](docs/GESTURES.md) · [Data and licences](ASSET_SOURCES.md) · [Third-party licences](THIRD_PARTY_LICENSES.md) · [Validation and performance](docs/VALIDATION.md) · [Deployment](docs/DEPLOYMENT.md) · [Known limitations](docs/KNOWN_LIMITATIONS.md) · [Changelog](docs/CHANGELOG.md)

Rebuild the in-app source download with `python3 scripts/optimization/package_source.py`.
