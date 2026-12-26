# Known limitations (V2)

## Not verified
- **No physical webcam, person, phone, tablet or hardware GPU was available.** Camera tests draw AI-generated still images to a canvas that replaces `getUserMedia`. Real jitter, latency, motion blur, lighting, true yaw/pitch, hand crossing and grabbing comfort are untested.
- **Occlusion** was checked only with a composited still hand (`docs/screenshots/v2/occlusion-on.png` vs `-off.png`), not with real fingers wrapping around the skull.
- **GPU delegate in the worker** has never run here (software GL selects CPU).
- Two-hand pitch, rotation, scaling and brain reinsertion: unit tests with synthetic pointers only.
- Safari, Firefox, Android Chrome: not tested. Module workers need Safari 15+ / Firefox 114+; older browsers use the main-thread path, itself untested there.
- No deployed HTTPS host was tested.

## Tracking and interaction
- One camera: all depth is an estimate. Hand depth assumes the palm is roughly facing the camera; a palm seen edge-on is unreliable.
- The occluder is a capsule model: its edges are hard and do not follow skin outline, sleeves or wrists.
- Head registration residual is still **≈ 13 mm RMS** against the canonical face. V2 adds a ±8 % proportion adjustment; it does not reduce that residual in any measured sense.
- Prediction can overshoot slightly on abrupt stops.
- One face is tracked.

## Anatomy and MRI
- One male reference specimen; never the user's anatomy. The source meshes are 99 %-reduced, so sutures, foramina and thin plates are coarse.
- Smooth cut surfaces are a display filter on 1 mm voxels, not added detail; features thinner than a voxel can look slightly narrower. The 2D specimen slice panel still uses nearest-neighbour.
- Voxels between meshes (CSF, soft tissue) are empty. No separately labelled gyrus rectus.
- MNI reference and specimen are **not registered** (no validated registration was attempted) and are never overlaid.
- Educational text has had no expert review. Latin terms are given per structure, not per gyrus.

## Other
- Without a hardware GPU the image is deliberately reduced and AR redraws about 3 times per second.
- If a bundled tracking file is missing or damaged it is fetched from jsDelivr or Google storage (hash-checked).
- Exploded bones can be returned one at a time with a button, not snapped back by gesture.
- Quality changes that affect geometry or materials apply after reload.
