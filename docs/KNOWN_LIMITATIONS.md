# Known limitations

## Not verified
- **No physical webcam, person or hardware GPU was available.** Camera tests used AI-generated still images moved on a canvas. Real-world jitter, latency, motion blur, lighting, true yaw/pitch, hand crossing and occlusion are untested.
- **Gestures not exercised with real landmarks:** flat hand, single fist, and two-hand rotation/scaling (synthetic pointer fixtures only). Verified with real landmarks: two-hand pinch, detach pull, pinch on buttons, open palm, two fists.
- **No physical phone or tablet**; mobile results are Chromium emulation. Safari and Firefox were not tested.
- **Web Worker inference** hung while creating MediaPipe in headless Chromium (classic and module workers). The app tries it once for 12 s and falls back to the main thread. Whether the worker succeeds on real hardware is unknown; on the main thread, inference shares time with rendering and camera start-up takes up to ~12 s longer when the worker fails.
- Embedded-frame permission behaviour of any particular host was not tested.

## Anatomy
- One male reference specimen; not the user's anatomy.
- No separate orbital gyri / gyrus rectus in the source, so the underside of the frontal lobes is open and shows white matter. This is visible from the front through a transparent skull.
- Small structures (sutures, foramina, thin orbital plates) are limited by the 99 %-reduced source, decimation and 1 mm voxels. Cut surfaces look stair-stepped close up.
- White matter comprises the source's cerebral white matter and internal capsule meshes only. Voxels between meshes (CSF, soft tissue) are empty.
- Head fit residual ≈ 13 mm RMS against the canonical face; adjust size/height/depth in Settings.
- Educational text has not had expert review. No Latin names for individual gyri (gyri are merged into lobes).

## Interaction
- Depth from one camera is approximate; yaw from palm size is coarse; pitch requires the Turn tool.
- One face is tracked. After a long loss, a different person who stays in view will eventually be adopted.
- Occlusion: your real hands are always drawn *behind* the virtual anatomy (no hand segmentation).
- No separate "MRI-style simulation" mode (optional in the brief; deliberately omitted).
- Individual exploded bones can be restored only all together ("Reassemble skull").
- Geometry detail changes (quality setting) apply after reload. No KTX2 textures (the models have none). IndexedDB is not used; Cache Storage holds offline data.
