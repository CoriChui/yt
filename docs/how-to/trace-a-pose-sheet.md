# Trace a pose sheet

A character shot on the story channel is built by tracing drawn keys, never by inventing poses in code (owner, 2026-12-05). The owner makes a pose sheet with an image model, the tracer fits the rig onto every pose by overlay score, and the shot animates pose to pose. This page covers the three tools for that: `yt prompt sheet` writes the sheet's prompt, `yt trace` fits the rig, `yt trace lint` checks the built shot.

## 1. Write the sheet's prompt

```
yt prompt sheet <video folder> S14-08
```

It reads the shot's block in the video's `scenario.md` (`**S14-08** ...` and its bullets) and prints one prompt to paste into a fresh image-model chat, with the files to attach under it. No model is called: the poses come from fixed rules in `tools/prompt/lib/moments.mjs`.

- Every moment a hand meets, grips, moves or lets go of a prop is its own pose, and so is every change of a prop's state. "0.8 scoops soil from the potted plant into it with the spoon" becomes four: take the spoon, dig, lift out, tip into the cup. A held tool is laid down before the same hand presses or pats, even when the scenario doesn't say so.
- Sounds, murmurs and screen text are left out. The house's line gives its own poses (a spout that swings in, drops that land).
- The character and the style come from the channel's character file, section "Sheet prompt" (`character.file` in the channel's `config.json`; for Dot, `channels/story/dot/CHARACTER.md`). Without that section the "The look" bullets are used.
- The attachments are absolute paths: the canonical art (`character.art`) first, then the video's `trace.prompt.attach` (paths in the video folder, such as the hand sheet). A missing file is a warning.
- The prompt never says where to save the image. The owner drops it in the chat.

Read the poses before sending. The rules cover the verbs the S14 shots use (set, scoop, press, pat, rest, reach, feel, pull out, flick, take, tip, drop, drip, look); a line in other words comes through as one pose in the scenario's wording. `--json` prints the poses with their kinds.

## 2. Fit the rig to the sheet

Settings come from config, never from the code:

- `trace.body.color`: the body colour the poses are found by (the story channel sets Dot's `#F45B32`). `hueTol`, `minSat` and `minVal` set how close a pixel must be.
- `trace.gloves`: the video's hand library, a module that exports `GLOVES` (`{ name: { r: { d, at, crease }, l: {...} } }`).
- `trace.hands`: the module the tracer writes new hands into (`KEY_TRACED`, `KEY_NOTES`). It is merged into the library on every run.

Set the last two in `video.json`, for example `"trace": { "gloves": "scenes/kit/gloves.mjs", "hands": "scenes/kit/gloves-keys.mjs" }`.

The shot's trace config (`<shot>.trace.json`, next to the shot) names the sheet, its grid, the mirror, the registration (sheet px to design px: a scale and one anchor point, every pose aligned on its body blob), the camera scale for the 1080p joint score, and per key the limbs with hint points in sheet px (S shoulder, optional E elbow, W wrist, G glove centre) and the gloves to try. `ik` on a limb takes its arm from another key; `cut` removes prop pixels stuck to a glove; `trace_hand` traces the hand even when a library glove scores well. The ep2 configs in `scenes/trace-shots/*.trace.json` are worked examples.

```
yt trace split shot.trace.json        # pose-<key>.png per pose and poses.json: read hint points off these
yt trace run shot.trace.json          # register, body, fit, polish, hands, score
yt trace run shot.trace.json fit,polish,score --keys=3,4
yt trace eyes shot.trace.json         # every key's eye white and pupil, for eyes that change shape
```

Out, in the config's `out` folder: `reg-<key>.png` (each pose in design px), `body.json` (outline, collar, eye, brow, pupils, legs), `fit.json` (stage 1), `fit2.json` (stage 2, what the shot renders), `score.json` and `overlay.png` (black where rig and drawing agree, blue drawing only, red rig only; green rings the drawing's joints, magenta crosses the rig's). The run ends with how many limbs meet the targets: limb IoU of 0.8 or more and every joint within 6 px at 1080p (a config's `targets` can change both). A hand no library glove fits (glove IoU under `hand_min`, 0.8) is traced off the sheet into `trace.hands`, and its limb is polished again with it.

The fit is a heavy job: it runs at utility priority and takes about half a minute per limb. Two runs must not do their `hands` step at the same time, since both rewrite the hands file.

The rig's maths is in `tools/trace/lib/limb.mjs` (node and the page) and its twin `tools/trace/py/geom.py` (the fitter). A test holds the two to the same numbers. `tools/trace/lib/figure.mjs` builds the figure's markup.

## 3. Check the built shot

```
yt trace lint scenes/trace-shots/s14-08.mjs
```

Every drawing (the shot's `spec.step` a second, 12 by default) is checked: a wrist past the arm's reach (stretched), an arm at 98.5 % or more of its length (a stick), a glove more than 38 degrees off the forearm unless the wrist is hidden inside the body outline, the shot's own `props(t, page)` report, `propLint` when the shot exports `propLint: { anim, contacts }` (every prop in a glove or on a surface every frame), the page's `draw` (a throw in the browser leaves a stale frame with no error), and the legs against the body's height at the shot's framing (stilts, or a leg the frame cuts past canon; see [the proportion check](check-a-shots-motion.md#proportion-are-the-legs-canon)). The first line of its report says what the leg check measured. It exits 1 on any flag.

The shot module exports `spec` (`data`, `page`, `step`, optional `limbs`) and `seconds`. The page module exports `keyed`, `limbAt(track, t, lean, pivot)` and `draw`. A limb track is a list of keys that carry bone lengths `U` and `F`; those are found on their own unless `spec.limbs` names them.

Then check the motion itself: [check a shot's motion](check-a-shots-motion.md).

## Review sheets

```
yt trace contact shot.mp4 contact.png 600,300,1400,800 0.6:1.8 [12] [6] [camera s,cx,cy]
yt trace sil silhouettes.png take=take.png scoop=scoop.png
```

`contact` tiles every drawing between two times, cropped to a box in design px. `sil` puts silhouette stills side by side with their labels.
