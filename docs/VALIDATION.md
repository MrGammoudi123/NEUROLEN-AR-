# Validation and performance report

Environment: Linux VM, 2 CPU cores, 2 GB RAM, **no GPU** (Chromium renders with SwiftShader in software), no camera. Production build.

## 1. Unit tests: `npx vitest run`: 39 / 39 passed
Gesture thresholds, hysteresis, dwell and cooldown; hand identity; pose outlier rejection; attach/detach/reattach and transform preservation; scale bounds; 1↔2-hand transitions; LPS/RAS/model/voxel transforms; sform and qform; asymmetric anisotropic phantom for axial, coronal, sagittal and oblique slicing; nearest vs trilinear; MNI sampling against 200 nibabel/scipy reference points; laterality of the shipped label volume; quiz data; camera shutdown; missing-asset retry; offline completeness.

## 2. Browser journeys: `journeys.mjs`: 10 / 10 passed (`test-results-browser.json`)
Permission denied → camera-free; failed model download → retry; select/isolate/opacity/explode/reassemble/rotate; four slice planes and rotation invariance; MRI modality and level; tour and quiz; magnifier; emulated 390×844 touch; offline download, network off, reload.

## 3. Real inference on synthetic camera input
AI-generated stills drawn to a canvas stream that replaces `getUserMedia`; MediaPipe runs unmodified. **This is not physical webcam testing.**

`camera.mjs` (`camera-test-results.json`):
| Step | Observed |
| --- | --- |
| Face acquired, skull aligned | yes |
| Image shifted 110 px | skull moved 8.6 cm in camera space and stayed on the face |
| Image rolled 15° | skull rolled 15° |
| Image enlarged 1.2× | skull 5.7 cm nearer |
| Face removed / restored | pose held, then recovered |
| Two pinching hands beside head | 2 hands, pinch ratios 0.21 / 0.15, armed |
| Enlarging (stands in for a pull) | detached, two-hand manipulation |
| Image moved while detached | skull unchanged |
| Reattach + confirm | attached again |
| Pinches over radial-menu buttons | both buttons activated |
| Camera off | track state `ended` |

`gestures-camera.mjs` (`camera-gesture-results.json`): a real open palm opened the radial menu; two real fists reset the scene.

## 4. Performance (measured, software rendering only)
| Measure | Value |
| --- | --- |
| Anatomy ready (localhost) | about 4 s |
| Studio rendering, 1025×576, 42 draw calls, 224 574 triangles | 1.1 fps |
| Face inference (CPU, main thread) | about 460–490 ms |
| Hand inference | about 70–530 ms |
| Camera start, including the failed 12 s worker attempt | about 28–33 s |
| JS heap (`performance.memory`) | 26–36 MB |

These numbers describe a CPU emulating a GPU and say **nothing reliable about laptop or phone performance**. The 30/60 fps, 20–30 Hz tracking and <100 ms latency targets are **unmeasured**. To measure on your hardware enable Settings → Diagnostics.

Optimisation applied and measured: not drawing enclosed internal anatomy reduced 345 698 → 224 574 triangles and 63 → 42 draw calls.

## 5. Payload
`index.html` 1.43 MB (0.41 MB gzip); offline set about 42 MB, mostly MediaPipe WASM (14 MB) and models (12 MB); anatomy meshes 0.4–1 MB each; volumes 10 MB.

## 6. Visual review
Screenshots in `screenshots/` were inspected: startup, viewer, transparency, atlas, X-ray, holographic, exploded, slices, MRI, quiz, extraction, radial menu, lens, mobile, tablet, and tracking states. Suggested sizes 1920×1080 and 1280×720 were not separately captured.

## Not tested
Physical webcam or person, hardware GPU, real phone, Safari, Firefox, a deployed HTTPS host, iframe permission behaviour, long-session memory behaviour, flat-hand slicing and two-hand rotation with real landmarks.
