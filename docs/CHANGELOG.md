# Changelog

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
