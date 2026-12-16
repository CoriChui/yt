# Add focus moves

A footage beat can push in on a line and underline it. You ask for it with `fx` on the beat. `yt cut focus` finds the line on screen, cuts the clip out of its recording, and renders it with the HyperFrames scene `Focus` (`tools/motion/hf/Focus/scene.mjs`). The clip plays as a video in the page, frame for frame as ffmpeg reads it, and its own sound is laid under the render. The moves come from `tools/motion/lib/focus-move.mjs`. The timeline and the preview then use the render instead of the raw clip.

```json
{ "label": "Result", "src": "A", "in": "1:10:12", "dur": 5, "verify": "6 of 6",
  "fx": { "zoom": true, "isolate": "match", "target": "passed: 6 of 6" } }
```

## The fields

All of them are in `schema/cut.schema.json` under `fx`, and `tools/roughcut/lib/focus.mjs` (`readFx`) checks them. An unknown key is refused. `chips` is refused on purpose: no on-screen label chips.

- `zoom`: `true` picks a scale that frames the target line. A number (1 to 4) sets it. The push-in never cuts a line off. It widens to the text around the target, stays inside the target's pane, and comes down in scale, to no push-in at all if need be.
- `target`: the text to frame. The default is the beat's first `verify` text. A list frames them together. `first: true` takes only the first line that has it, top to bottom.
- `isolate`: `match`, `fail` or `ink`. It draws the highlight under every place the target sits: every target in a list, every line it appears on, and both halves of a target that wraps. The underline is snapped to the words on that frame's pixels. It never starts or ends inside a word. The colour: green for `match`, red for `fail`, amber for `ink`.
- `kind`: the highlight's style: `fail`, `point`, `pass`, `quote` or `number`. The default comes from `isolate`: `fail`, `pass` (for `match`) or `point` (for `ink`). A `quote` needs a `speaker` (`name`, `clock`, `color`). The underline draws as the phrase is spoken.
- `lit`: needs `isolate`. The highlight is already on at the shot's first frame instead of drawing in.
- `hide`: lines that contain these texts get covered.
- `blur`: lines that match these patterns (regular expressions) get blurred. `blurText` blurs just those words wherever they show. `blurUnion` makes one box. `blurGrowLeft` widens it to the left.
- `cropTop`, `topBand`: cover the top of the picture (a title bar, a half line the edge cuts).
- `drift`: a slow push-in over the whole shot, up to 0.1 (10%). Gentle life for a text shot.
- `engine`: leave it out. HyperFrames draws every focus shot. An old `"engine": "remotion"` is read as `hyperframes`: `yt cut focus` prints one note naming those beats, and their storyboard approval goes stale.
- `pop`: a picture card that springs in over the footage and slides out. `stage`: the window sits on a stage backdrop with a soft shadow. `speaker`: see `kind`.

## Screen and pixel-art footage

A recording of a screen or of pixel art usually has a margin around the picture (a window frame, a title bar, a bar of another colour). Say what the picture is, once per source, in the cut list:

```json
"screens": { "A": { "crop": [904, 74, 2304, 2160], "sharp": true } }
```

`crop` is `[x, y, w, h]` in source pixels, w and h even. The clip is cut to that rectangle before anything else reads it, and changing the crop cuts it again. `sharp` scales the picture nearest-neighbour, so square pixels stay crisp. Every beat on that source becomes a focus shot with no `fx` needed: the picture sits alone on the one backdrop at the shot height (92%, `look.motion.backdrop.shotHeight`) with the shot's soft corners and shadow, and no box behind it. If the beat is about the window itself, crop less (keep its menu bar), but cover anything private.

## A highlight is an underline only

Nothing is dimmed. A highlight draws one underline under the phrase and leaves the rest of the picture as it is ([0003](../decisions/0003-highlight-is-an-underline.md)). The one cover that remains is the pane frame: the pane the line sits in stays bright, and a neighbouring pane or a floating pane in front is covered, so no sliver of it shows. Some comments in `lib/focus.mjs` still say "dim"; the code does not. The pane cover is the stage colour, and the old ring (a beat with no `kind`) has no glow, so nothing glows over the footage.

## Private text

Every focus shot hides private text without being asked. `privatePatterns` in `lib/focus.mjs` covers local temp and scratch paths, memory folders, the account name and the shapes local paths take, including OCR misreads such as `/pravate/tmp`. Lines that match are covered with a solid patch in the surrounding colour, because a blur stays readable. Only when the colour cannot be read from the frame does it fall back to a blur. `privacy.patterns` in config adds more. Model names are not hidden (owner, 2026-11-23); a beat that must hide a word names it in `fx.blurText`. The agent app's start banner is covered the same way. The QA rules `privacy-*` check the result and cannot be waived.

## Running it

```
yt cut focus --plan     # find the targets, print what it would do, render nothing
yt cut focus --still    # one frame per shot, 2 s in
yt cut focus            # cut the clips and render drafts (a third size, 1280x720)
yt cut focus --final    # the same at full size
yt cut focus --only 8,14
```

`yt build` runs `focus` for you (`--final` passes through). Render the finals once the cut is locked.

It reads the screen twice a second through each clip (`STEP` in `tools/roughcut/focus.mjs`), so the push-in and the underline follow a line when the terminal scrolls, and a blur stays on a path as it moves. A target that OCR misses in one sample between two that see it at the same place stays lit, so it does not flicker.

Renders go to `<output>/focus/<scene>-<hash>.draft.mp4` (drafts) or `<scene>-<hash>.mp4` (finals), at the beat's speed. The hash is the clip and its `fx`, not the beat number, so inserting or removing a beat does not render the beats after it again. Two beats with the same clip and `fx` are refused, since they would share a file. A render has the engine in its hash, so it never takes the name of an older render a Resolve timeline may point at. The cut clip, its sample frames and the OCR keep the older name. A beat approved on a render from the old engine reads as stale (`tools/roughcut/lib/cut-hash.mjs`), because its picture changed. Drafts and finals never overwrite each other. The timeline and the preview use a current final if there is one, else a current draft. If nothing is current, they use the newest render of that beat and print which beats to refresh.

A beat with a `speed` and no `fx` gets a plain retimed clip instead (`<scene>-speed-<hash>.mp4` in the same folder), so no speed is set by hand in Resolve.

## What is cached

- A render is reused when its `.key` file, next to it, still matches. The key is a hash of the shot's final props, the code of the scene (its folder, the shared stage and what they import from `tools/motion/lib`, read through a minifier so a comment or spacing edit keeps the key), the installed engine and library versions and the size (`tools/motion/lib/cache.mjs`). There is no version number to bump. Change a push-in or the scene's code and only the shots it touches render again.
- The text read from each shot's sample frames is kept next to the clip (`<output>/focus/src/<key>.ocr.json`) until the clip or the OCR program changes. A focus run that changes nothing reads no frames.

Both encode in software (x264). A hardware encoder made near-still pictures refresh in bursts, which showed as uneven pauses. Drafts use the `veryfast` preset (`tools/motion/lib/cache.mjs`).

Do not render while OBS records.

## Checking a few beats

To see the result of one beat without a full build: [fix-one-beat.md](fix-one-beat.md). To see an underline draw frame by frame, the contact sheet has a row for it.

Focus keeps the results of its pixel work on the sample frames (snapping boxes to ink, covers, panes) in `<work>/src/<shot>.ink.json`, next to the OCR cache. The key is the sample frames, the OCR version and the code of `focus.mjs` and `ink.mjs`, so a run that changes nothing decodes no frames and `yt cut focus --plan` is fast. Delete the file to start it again.

## Plain shots go through ffmpeg, and one failure does not stop the batch

A focus shot with nothing designed on it (footage on the backdrop, with the window, its rounded corners and its shadow when `fx.stage` is on) is drawn by ffmpeg, not by HyperFrames. It takes a few seconds instead of 11 to 50. The shot keeps the same file name, key, parts and `.layout.json`, so the timeline, the preview and the cache see no difference. Code: `tools/motion/lib/focus-fast.mjs`, called from `tools/motion/render.mjs`.

A shot stays on HyperFrames when it has a target and push-in, a camera glide or zoom, a spotlight or ring, a cover or blur, a pane dim, a fade, a top band, a drift, a pop card, a tracked ring, a reframe or a Stack panel. If the fast path itself fails on a shot, HyperFrames draws that shot and a warning says so.

- `yt motion render <list> --no-fast` (or `YT_FOCUS_FAST=0`) draws every shot with HyperFrames, for comparing.
- When a shot fails, the run goes on with the next shots. At the end it lists the failed shots and exits nonzero. Run the same command again: shots that rendered are kept, so only the failed ones render.
- `test/focus-fast.test.mjs` compares the first and last frame of a fast render with the HyperFrames render of the same shot.

