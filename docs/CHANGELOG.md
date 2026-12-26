# Changelog

## 2.0.0
### Camera and inference (root causes found and fixed)
- The GitHub repository did not contain `face_landmarker.task`, `hand_landmarker.task` or the WASM binary: a clone or deploy could not start the camera. Restored automatically before every build and verified by SHA-256.
- A missing file answered with HTML and HTTP 200 passed V1's check. Files are now verified by size and SHA-256, with a pinned public fallback.
- The worker hang: V1 used a classic worker and classic loader. V2 uses a module worker with the ES-module loader; inference leaves the main thread.
- First-frame watchdog, GPU → CPU → main-thread fallback, cancel button, download progress.
- Camera: constraint fallback, first-frame check (no silent black screen), frozen/disconnect recovery (one automatic restart), camera switching, frame-policy detection, session guard against start/stop races.

### Tracking and interaction
- Depth-only, finger-shaped hand occlusion with metric depth estimate and manual correction.
- Constant-velocity prediction between results; slow devices no longer converge sluggishly.
- Face-proportion adaptation (±8 %).
- Pinch release debounce, velocity-aware hand identity, uncertain detections cannot start a pinch, open-palm menu requires a still hand.
- Two-hand pitch; drag the brain back onto the skull to reinsert it.
- Armed / accepted / rejected banner and per-hand pose label.

### Anatomy, MRI, graphics, education
- Orbital gyri, optic chiasm, mammillary bodies added.
- Smooth categorical (B-spline vote) cut surfaces with contour lines.
- Linked three-plane MRI workstation; specimen vs MNI brain comparison; put a single exploded bone back.
- Rim light and soft-tissue approximation.

### Performance, offline, quality
- Low-power profile for software GL; render-on-demand; adaptive resolution.
- Offline: resumable, size-verified download; `ignoreVary` so module scripts load offline; cache v2.
- WebGL context restore; view rotation survives resizes; status messages no longer hidden by hints; DOM listeners removed on dispose.
- Quiz accepts the orbital gyrus as frontal lobe. Vite 7.3.8 (dev-server advisory).

## 1.0.0
First release: BodyParts3D specimen pipeline, MNI reference MRI viewer, head and hand tracking, gesture interaction, slicing, five view modes, exploded view, tour, 18-question quiz, offline download.

Defects found and fixed during validation:
- Lobe and bone structure IDs collided in the asset pipeline.
- Skull overexposed; model clipped by the bottom bar; hidden behind the panel on phones.
- Two-hand frame depended on detector order (rotation could be silently lost).
- Grab regions too small for natural hand positions.
- Stall, face-loss and outlier timeouts assumed fast inference and broke on slow devices.
- Software GL used the very slow emulated-GPU delegate.
- Click/tap selection failed below about 1.5 fps.
- Reattach confirmation could expire on slow devices.
- Restore did not leave quiz or tour.
- Vision worker initialisation hang delayed start by ~90 s (now one bounded attempt).
