# Implementation checklist

Verification key: **U** unit test · **B** browser journey · **C** real inference on synthetic camera · **S** screenshot review · **–** implemented, not separately verified.

| Feature | Status | Verified |
| --- | --- | --- |
| Start screen, permission handling, camera-free fallback | done | B, S |
| Calibration (8 measured steps, skippable) | done | C (steps 1–3 only) |
| Head following, loss and recovery | done | C, U |
| Two-hand tracking and overlay | done | C, U |
| Detach / independent stability / reattach | done | C, U |
| One/two-hand move, scale, roll | done | U (C: grab only) |
| Gesture-operated UI and radial menu | done | C (pinch on buttons) |
| Open palm, two-fist reset | done | C |
| Flat hand, single-fist gestures | done | U (flat); fist not separately |
| Layer opacity and presets | done | B, S |
| Anatomy, X-ray, atlas, holographic, MRI reference modes | done | S, B |
| Axial/sagittal/coronal/oblique slicing with registered caps | done | U, B, S |
| MRI T1/T2, window/level, tissue overlay | done (overlay –) | U, B |
| Selection, info cards, isolate, hide, labels | done | B, S |
| Exploded skull, per-part manipulation | done | B, S |
| Brain extraction | done | S, C |
| Spotlight, magnifier, freeze, presentation mode | done (spotlight, presentation –) | S |
| Guided tour, quiz with scoring and retry | done | B |
| Sounds, mute, volume | done | – |
| Accessibility settings, keyboard, touch | done | B (touch) |
| Diagnostics panel | done | – |
| Offline download and reopen | done | B |
| Preprocessing pipeline, manifest, credits | done | run |
| Physical webcam / hardware GPU / real phone | **not tested** | |
| MRI-style simulation mode (optional) | not built | |
