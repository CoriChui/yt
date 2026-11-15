# Motion in numbers

Measured on 15 moments of four reference videos (30, 60, 30 and 25 fps) and on one reference kit. Frame-grid error is one frame (17 to 40 ms). Sizes are shares of the frame, so they hold at any canvas. Not measured on this channel: every number is a start value until the channel's own data replaces it. The same numbers, in code, are in `tools/motion/lib/kit/tokens.mjs` and `ease.mjs`. If this file and the code disagree, fix one of them in the same commit.

## Duration by kind of move

A move gets longer with the share of the frame it covers: about 200 ms for 5 percent, 450 ms for 30 percent, 900 ms for a layout change (`durFor(frac) = 0.2 + 0.85 * frac`).

| Kind | Seconds | Token |
|---|---|---|
| Small tile or icon rises 6 to 8 percent of height | 0.20 (fade 0.10) | `dur.tile` |
| Word or short line (blur 0.35, tracking 0.25, opacity 0.30) | 0.35 | `dur.label` |
| Strip slide (a third of the width) | 0.42 | `dur.strip` |
| Block shrinks to close a gap | 0.43 | `dur.gap` |
| Line draw | 0.48 | `dur.draw` |
| Card collapse or grow (size changes 5x or more) | 0.57 | `dur.card` |
| Big card arrives with a dolly | 0.67 (opacity 0.27) | `dur.dolly` |
| Fan or layout reshuffle | 0.88 | `dur.layout` |
| Dim and brighten crossfade | 0.27 to 0.33 | `dur.dim` |
| Iris or wipe, small distance to full frame | 0.20 to 0.43 | `dur.wipe` (0.34) |
| Crowd of more than 20 items, whole crowd | 1.0 | `stagger.crowdTotal` |

## Easing

| Kind of move | Curve | Name in `EASE` |
|---|---|---|
| Wipe, disc grow, fly-off | ease-in, no ease-out, ends on flat colour: `Easing.in(Easing.poly(2.2))` | `wipe` |
| Morph, resize, card to chip | in-out cubic | `inOut` |
| Collapse, close a gap, label arrival | ease-out cubic | `out` |
| Pan or slide with blur | `bezier(0.15, 0, 0.25, 1)`, full speed in frame 1 (peak 1.8 times the mean) | `slide` |
| Line draw | `bezier(0.3, 0.3, 0.2, 1)`, near linear, 3-frame brake | `draw` |
| Fan or layout reshuffle | `bezier(0.35, 0.5, 0.55, 1)`, hard start, long ease-out | `fan` |
| Big card with a dolly | `bezier(0.25, 0.5, 0.35, 1)`, near linear, short tail | `dolly` |
| Slow drift | linear | `linear` |
| Opacity | linear, clamped, never a spring | `ramp` |

The fan curve: the reference kit's own bezier (0.2, 0.6, 0.3, 1) reaches 0.89 at half time, but the measured fan is at about 0.73. The curve above was fitted to the measured per-frame travel (0, 31, 31, 31, 31, 27, 24, 20, 14, 9, 5, 1 px per 2 frames).

## Springs

Only small tiles bounce.

- `tile`: mass 1, stiffness 300, damping 22. Damping ratio 0.65, 6 to 7 percent overshoot.
- `calm`: mass 1, stiffness 170, damping 28. Over-damped, lands flat. Use it for anything else that springs at all.

## Stagger

- Letters in a word: one frame apart (about 16 ms at 60 fps). Use letters on one or two words only; on a sentence it reads as a template.
- Words: follow the voice, not a fixed step. `onVoice(wordTime)` leads the word by 0.15 s.
- Three to five siblings that arrive one by one: 0.33 s apart, each on its own spring.
- A crowd of more than 20: about 11 ms an item at 87 items, the whole crowd done in 1.0 s. A fixed 90 ms an item would take 8 s.
- Things that dim and brighten together: the same frame, no stagger.
- Secondary things (caption, shadow, pulse): 0.1 to 0.2 s after the main move. The shadow lags by 4 frames.
- Overlap: the next move starts when the previous is about 65 percent done (`chain`). Give each move its own duration so the rhythm is uneven.

## Blur, scale, tilt, glow

| Property | Value |
|---|---|
| Word entrance blur | starts at about 94 percent blurred, clears over 0.35 s, 15 percent slower than the opacity |
| Tracking on text entrance | letter-spacing 0.09 em wider (about 36 percent at body size), contracts to 0 in 0.25 s |
| Tracking on text exit | spreads wider while it fades and blurs, 0.5 s |
| Motion blur on a slide | horizontal, on for the whole move, off for the hold; sharpness drops about 40 percent. Blur px = speed (px a second) times `motionBlur.k`, capped at `motionBlur.max` |
| Fan or fly-in blur | resolves over 1.0 s while position settles in 0.88 s |
| Scale on arrival | 1.07 to 1.0 for big cards, 1.27 at the extreme |
| Distance of a small arrival | 8 percent of frame height |
| Overshoot | 6 to 7 percent on small tiles only; none on morphs, wipes, slides or text |
| Dim level | the old thing to 25 to 30 percent (`dim` 0.3) |
| Perspective | skew 3 percent, static. A screen does not tilt in; only its content moves |
| Hold creep | 1.5 percent of the width in 0.64 s while holding |
| Wipe seed | a disc starts at the cause, radius about 3 px |
| Glow | one object in a frame at most |

## Drift (off by default)

- A plain designed hold: `drift.rate` is 0. A story peak: `drift.peak` is 0. The owner ruled out idle drift.
- A channel may set a cap in config (`motion.drift`, `motion.peakDrift`). The scene may ask for less, never more than the cap (`driftRate`).
- The backdrop stays put. Only the content would drift.
- Reference holds were measured creeping 2.3 percent of the width a second; the cap is lower on purpose.

## Surface (the finishing layer)

Three levels, each a step lighter than the theme's panel colour. A 1 px inner highlight (`rgba(255,255,255,0.09)`) and a hairline edge (`rgba(255,255,255,0.075)`). Three stacked shadows, black at 0.25, 0.3 and 0.35, that grow while the thing arrives. Light from the top left, always. A seeded grain at about 2 percent (`grain` 0.02), moved by whole pixels every two frames. Colour for emphasis: neutral for 90 percent of the pixels, one accent for the thing being talked about.

## Hold times

Text the viewer has to read: `holdFor(words)`, which is `readBaseSec + words / readWordsPerSec` from config `story.thresholds` (2 s plus 1 s per 3 words today). One number for the whole framework. The reference reels hold text for 0.4 s plus 0.33 s a word; that is how long it sits in a fast showcase reel, not how long a first-time viewer needs, and the kit never uses it.

## Transitions

Hard cut by default. At most 3 non-cut transitions a video (`motion.transitions.budget`), each with a cause.

| Recipe | When | Length | Notes |
|---|---|---|---|
| Iris from a point (click wipe) | the thing at the point caused the next scene | 0.2 to 0.43 s, ease-in t^2.2 | seed 3 px, thin lit ring, ends on the new scene full frame |
| Push | a run of peers (step 1, step 2) | 0.5 s on the slide curve | forward is left; old fades over 70 percent, new from 25 percent, overlap hidden at peak speed |
| Carry | the same object is the subject on both sides | 0.57 s, in-out cubic | old content out over the first 45 percent, new in from 35 percent |
| Camera over one canvas | 4 or more beats that belong to one map | 0.6 s per leg, hold at least 1.5 s | blur up to 3 px at peak speed; parallax layers |
| Grow-and-cut | a small inset becomes the whole frame | 0.2 s ease-in, 0.13 s hold, hard cut | |
| Dark gap | a hard cut with one dark frame between | 2 frames at 60 fps | |
| Dim and mark | inside one scene, no cut at all | 0.27 to 0.33 s | designed text holds only |

## Limits

- The pill chain and one selector-card exit were read by eye, not measured.
- The sound was not measured.
- Values come from 25, 30 and 60 fps sources.
