# Smooth slow motion with RIFE

Slowed footage used to repeat frames, which looks like stutter. `yt rife` makes the in-between frames with a model instead.

## When it runs

- `yt build`: a footage beat with `speed` under 1 gets a RIFE clip (cached in `<output>/rife/`). If RIFE fails or is missing, the build warns and falls back to the plain slowed clip.
- The cache is keyed on the source file (size and hash of its first and last MB), the in point, the speed, the frame rate and the model, not on the beat's length. A piece is made a little longer than asked (a quarter of the beat, at least 0.5 s of source). When a beat gets shorter, or a bit longer, the piece is cut from the cached one in a few seconds and the model does not run. A beat that grows past the margin, or a new in point or speed, makes a new piece (about 3 min). Old `.rife-*` work folders from killed runs are removed after 6 hours.
- Focus shots: a slowed beat plays a RIFE copy of its cut clip at rate 1 (`tools/roughcut/focus.mjs`).
- Preview: uses the cached RIFE clip when one exists. It never makes one.
- QA: `slow-mo-held-frames` (error) names the first held run and says what to do. `footage-repeated-frames` (warn) flags footage at speed 1 or more that repeats more frames than its source frame rate explains.

## Install

```
yt rife install
yt rife status
```

`yt doctor` warns when the pinned install is missing.

## Commands

```
yt rife retime <src> <out.mp4> --in <sec> --dur <sec> --speed 0.5
yt rife fill <src> <out.mp4>
yt rife count <file>
```

`retime` slows a piece. `fill` finds repeated frames in a clip played at normal speed and fills them. `count` reports repeated frames. Each takes a heavy slot unless you pass `--no-lock`.

## Turn it off

- One beat: `"rife": false` in the cut list.
- The whole video: `"rife": { "enabled": false }` in `video.json`.

Other settings (`model`, `jumpDiff`, `workers`, `repeatLevel`, `repeatPx`, `maxGapFrames`) are in `config/defaults.json` under `rife`.

## What it can't fix

- Stack bottom panels in focus shots are not smoothed yet.
- Camera jumps and hard cuts inside a clip are held, not blended (the `jumpDiff` guard). Blending across a cut would look worse than a hold.
- A picture that is still all the way through is `still-picture`'s, not a RIFE job.

## Tests

Set `YT_RIFE_BIN` to a stub binary to run the tests without the model. A stub counts as unpinned, so doctor still warns.
