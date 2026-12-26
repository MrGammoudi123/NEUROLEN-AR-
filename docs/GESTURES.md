# Gesture reference

Distances are normalised by palm size (mean of wrist→middle knuckle and 1.3 × knuckle width). Thresholds scale with the *Pinch sensitivity* setting. "Scene" means the pointer is not over a UI control.

| Gesture | Activation | Exit / release | Dwell | Cooldown | Where / priority | Cancellation |
| --- | --- | --- | --- | --- | --- | --- |
| Point / hover | cursor = index tip (pinch midpoint when fingers approach) | — | button: 0.9 s (adjustable) | 0.7 s, must leave the button | UI controls | leaving the control |
| Pinch | thumb–index < 0.30 | > 0.48 (hysteresis) | 70 ms | — | UI first: a pinch starting on a control belongs to it until release | tracking loss releases with no click |
| Tap select | pinch with < 14 px travel and < 0.7 s | release | — | — | scene | second hand joining |
| One-hand drag | scene pinch, > 6 px | release | — | — | free object: move; Turn tool: rotate; Slice tool: move plane; exploded/extracted part: move it | freeze |
| Two-hand grab (attached) | both pinches inside the two side regions | release either → attached again | — | — | highest priority | release |
| Detach pull | while armed: midpoint moves > 9 % of height, or hands separate > 18 %, or palms grow > 18 % | — | — | — | attached | release before pulling |
| Two-hand manipulate | two scene pinches | release | — | — | move; scale 0.45–2.6×; roll from hand line; yaw from relative palm size (dead zone 8 %, approximate) | crossing hands suppresses roll |
| Open palm | all fingers extended, spread | closing | 0.9 s | 1.5 s | opens radial menu; disabled while grabbing, calibrating or slicing with the Slice tool | move or close hand |
| Flat hand | fingers extended and together (Slice tool) | change pose | 140 ms pose debounce | — | moves plane relatively; palm roll/tilt steers oblique | Lock |
| Slice lock | short pinch in the scene (Slice tool), or fist | repeat | fist 0.7 s | 1.2 s | Slice tool | — |
| Freeze | one fist (Turn tool) | fist again / Freeze button | 0.7 s | 1.2 s | only Turn and Slice tools | — |
| Reset scene | both fists | — | 1.5 s | 2 s | global | open either hand |

Reattach is always a two-step action (*Reattach* → *Confirm reattach*, 10 s window). Progress rings show every dwell. Hands are identified by wrist position over time, so crossing or classifier flicker does not swap them; a lost hand is held for 0.35 s.

Pitch is not derived from two hands (two points cannot determine it): use the Turn tool.
