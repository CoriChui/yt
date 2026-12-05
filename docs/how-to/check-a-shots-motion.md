# Check a shot's motion

Three checks that caught most of the fix rounds on the ep2 Dot shots (2026-12-05): a cause that isn't on screen, legs that turned into stilts, and a jump across a cut. Run them on a render before the owner sees it. Code: `tools/motion/shotcheck.mjs` and `tools/motion/py/shotcheck.py`.

## Cause: does every change show its cause?

```
yt motion cause S14-08.mp4 --from 0.7 --to 1.8
yt motion cause S14-08.mp4 --from 0.7 --to 1.8 --crop 600:300:640:360 --step 0.05 --cols 6
```

A strip of the moment, one tile per step (0.05 s by default) with the real frame time on each tile. Without `--crop` it crops to what moves: the box of every pixel that changes between the tiles, padded. Line boil moves every line by a few pixels each drawing, so changes thinner than about W/400 px are ignored. With `--crop x:y:w:h` (render pixels) it uses that box. The strip goes next to the render as `<shot>-cause-<from>-<to>.png`, or to `--out`.

Make one strip per change of a prop's state (soil reaching the cup, water landing, a dust bunny flying off) covering source, transfer and arrival, then look at it. Nothing may pop in.

## Proportion: are the legs canon?

For a traced shot, check the pose data first. Pixels can't see dark ink legs on a night plate: they call them "cropped", and S14-08 v1 (rejected for stilt legs) passed that way.

```
yt motion proportion --shot scenes/trace-shots/s14-08.mjs
```

It reads the legs and the body outline from the shot's data at every drawing, and the frame from `spec.camera`. Leg length runs from the bottom of the body to the sole, along the leg, against the body's height. The canon is `trace.proportion.canonLegRatio` (Dot 0.78, measured on the turnaround sheet: all eight views agree).

- FLAG a leg whose sole is in frame and that is longer than canon by more than `tolerance` (8 %): stilts.
- FLAG a leg the frame's bottom edge cuts when the part in frame is longer than `cutLegRatio` (Dot 0.6; canon when unset). No foot shows and the rest of the leg is longer still, so a long footless leg reads as stilts before it reaches canon. S14-08 v1 shows 0.80 to 0.81 body heights this way. The approved S14-08 shows 0.22 and S14-09 shows 0.37: they pass.
- A leg that runs more sideways than down (lying, trailing, sitting toward the camera) isn't measured. S14-06 passes this way.
- Leg data, first match: the shot exports `legs(t, page)` returning `{ outline, legs: [{ hip, sole }] }`; or `spec.data.LEGS` (`hip`, `sole` or `sole.c`) with the outline from the page's `bodyAt(D, t)` or `data.body.outline`; or `data.body.legs` (`top`, `bottom`) drawn down to `data.legBottom`. A shot with none of these says so, and the pixel check is all there is.

`yt trace lint` runs the same check. For a plain render with no shot module, use pixels:

```
yt motion proportion S14-08.mp4
yt motion proportion S14-08.mp4 --at 0.4 1.2 2.0
yt motion proportion still.png --json
```

It finds the body by colour (`trace.body.color`, or `--color #rrggbb`) and its legs as thin dark limbs hanging below it, and reports the longest leg's length against the body's height per frame (five frames spread over a video unless `--at` names times).

- FLAG when a leg is longer than the canon (`trace.proportion.canonLegRatio`, Dot 0.78) by more than `tolerance` (8 %): stilts. Fix the framing or the placement, not the limb.
- FLAG when a frame's legs are `stretch` (15 %) longer than the shot's median: a leg stretched to reach.
- "cropped" when a leg or the body runs off the bottom of the frame, or when the ground under the body is dark and the frame ends less than a canon leg below it. A cropped leg is never called stilts, so a frame full of "cropped" on a traced shot means: run `--shot`. The report says so.
- "unclear" when the ground under the body is mostly dark and there's room for the legs: the legs can't be told from it. Look by eye.
- "no legs" when nothing thin hangs from the body (a seated rear view over a dark chair, a body lying down).

Exit 1 on any FLAG.

## Continuity: does the cut match?

```
yt motion continuity S14-08.mp4 S14-09.mp4
```

The last frame of the first render against the first frame of the second. It writes a sheet (a's last frame, b's first, the changed pixels in red) next to b as `<a>-to-<b>-continuity.png`, and reports the share of pixels that change by more than `pixelDelta`, the body's move in px at 1080p, its change in size, and the shares of body colour and ink in each frame.

FLAG when more than `trace.continuity.maxChanged` (6 %) of the pixels change, when the body jumps more than `maxShiftPx` (12 px), when it changes size by more than `maxSizeChange` (10 %), or when it is in one frame only. These limits are for a cut inside the same set-up. A planned reframe (a wider shot of the same moment) flags by design: then read the numbers, not the verdict.

All three take `--channel <id>` to use a channel's settings outside a video folder. Settings live in `config/defaults.json` under `trace`, with a why for each.
