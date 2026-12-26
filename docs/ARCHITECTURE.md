# Architecture

```
camera.ts ─► <video> ─► VisionClient ── ImageBitmap ──► public/vision/worker.js ─► core.js (MediaPipe)
                │  assets.ts: verified bytes (size + SHA-256, fallback)        └─ same core.js on the main thread if no worker
                ▼ face matrix + shape · 2×21 landmarks (image + metric)
   PoseSmoother (predict) / FaceShape / HandTracker ─► HandGesture + Dwell ─► Pointer[] ─► Controller
                                                                                              │ pose
   store ◄─► React panels, Workstation                Engine (three.js) ◄──────────────────────┘
                                                        ├─ HandOccluder (depth-only, from metric landmarks)
                                                        └─ overlay canvas (skeleton, labels)
```

One frame is in flight at most and nothing is queued before the model is ready. `public/vision/vision_bundle.js` is a verbatim copy of `@mediapipe/tasks-vision` 1.5.0 `vision_bundle.mjs`: update it together with `public/wasm` and the hashes in `src/tracking/assets.ts`.

| Folder | Responsibility |
| --- | --- |
| `src/app` | store, frame loop and input adapters (`runtime.ts`) |
| `src/camera`, `src/tracking`, `public/vision` | capture, inference, smoothing, hand identity |
| `src/gestures`, `src/interaction` | pure recognition and manipulation logic (no DOM) |
| `src/registration`, `src/volumes`, `src/slicing` | coordinate spaces, NIfTI, multiplanar resampling |
| `src/rendering` | scene, materials/shaders, picking |
| `src/anatomy`, `src/education` | structure records and teaching content, separate from UI |
| `src/ui` | React components |

## Coordinate spaces
| Space | Definition |
| --- | --- |
| Camera image | normalised, unmirrored sensor frame |
| Display | CSS px; video and 3D canvas are CSS-mirrored together. Pointer x is un-mirrored before reaching the controller |
| World | cm, camera at origin looking −Z; vertical FOV 63° in AR (MediaPipe face geometry), 35° in studio |
| Model | mm, X patient left, Y superior, Z anterior |
| Reference RAS | NIfTI convention; `rasToModel` / `modelToRas` |
| Voxel | `inverse(sform or qform) · RAS` |

Mirroring is purely presentational: geometry is never reflected, so laterality cannot invert.

## Head registration
`world = faceMatrix · userCalibration · faceFit · model`. `faceFit` is a weighted Umeyama similarity fit of bony landmarks (plus assumed soft-tissue offsets) to the MediaPipe canonical face; residual ≈ 13 mm RMS. It is a population-level visual alignment, not a measurement.

## Rendering
- Translucency: per-layer depth prepass, so only the nearest surface of a translucent structure blends over what is inside.
- Simulated X-ray: signed view distance is accumulated additively in a half-float target (path length through closed meshes), then Beer–Lambert mapping.
- Cross-sections: GPU clipping plane (System A) plus a plane sampling the label volume as a 3D texture with nearest filtering (System B). An extracted brain is sampled through its inverse transform; bone caps are suppressed while exploded.
- Picking: BVH ray casting; cut surfaces are picked from the label voxel.
- Internal anatomy is not drawn while the skull is opaque and uncut.

## Interaction states
`BOOT, CAMERA_PERMISSION, CALIBRATION, HEAD_ATTACHED, DETACH_ARMED, REATTACHING, FREE_OBJECT, ONE_HAND_GRAB, TWO_HAND_MANIPULATION, ANATOMY_SELECTION, TRANSPARENCY_CONTROL, EXPLODED_VIEW, SLICE_CONTROL, MAGNIFIER, GUIDED_LEARNING, QUIZ, TRACKING_LOST, PAUSED, ERROR_RECOVERY`. The authoritative mechanics are `attach` (attached → armed → free → returning) and the grab count; the named state is derived from them (`interactionState`).

## Technology choices
MediaPipe Tasks was chosen for face transformation matrices plus two-hand landmarks in one Apache-2.0 runtime. three.js on WebGL 2 is sufficient; WebGPU was not adopted (no measured benefit for this load). A ~150-line NIfTI reader and resampler replaces NiiVue so that the 3D scene, 2D panel and tests share one transform chain.

## V2 rendering additions
- **Hand occlusion:** instanced capsules written to depth only, drawn first. Depth = focal × real palm segment (MediaPipe world landmarks) ÷ pixel length, median of six segments, plus per-landmark relative depth. In X-ray mode the hand pixels are erased in a final pass.
- **Cut surfaces:** each fragment takes the label with the largest quadratic B-spline weight over 27 voxels.
- **Low power** (software GL, unless Quality = high): 0.5 pixel ratio, lite meshes, Lambert materials, ≤ 3.3 renders/s with a live camera.
- **On demand:** a static camera-free view is not re-rendered.
