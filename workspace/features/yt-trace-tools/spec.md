# yt trace tools: trace, shot checks, sheet prompts, sound effects

On 2026-12-05 the ep2 story video (100-days-smart-home) built its Dot shots by tracing the owner's ChatGPT pose sheets. Each shot took about an hour, and most of that hour was hand-rolled checks and fix rounds: a cause strip cut by hand, legs measured by eye, a cut checked by stepping frames, a prompt rewritten per shot, sound effects fetched by a one-off script and bundles unpacked by hand. The working code lives in the video folder (`scenes/kit/trace/`, `scenes/trace-shots/`). This feature moves it into the foundation, so any story video gets it, and adds the checks that would have caught the fix rounds first.

## Goals

1. `yt trace`: the trace pipeline as a foundation tool. Split a sheet into poses on its body blobs, register each on the anchor's blob, fit two-joint limbs (stage 1), polish (stage 2), score (limb IoU, joint px at 1080p), trace hands the library can't match, write the overlay sheet and the fit JSON. Plus the shot lint: the trace rig's limb rules (reach, locked straight, wrist bend), the shot's prop report, the generic `propLint`, and the page's draw run on every drawing. Character specifics come from config: the body colour (`trace.body.color`), the glove library module (`trace.gloves`), the file traced hands are written to (`trace.hands`). Nothing about Dot is hard-coded.
2. `yt motion cause <mp4> --from S --to S [--crop x:y:w:h] [--step 0.05]`: a tiled strip of one moment with a time label per tile, cropped to the action (the box of what changes, when no crop is given).
3. `yt motion proportion <mp4|png> [--at t...]`: the body found by colour, the legs as thin dark limbs below it, leg length against body height per sampled frame. FLAG a ratio over the canon (`trace.proportion`, Dot about 1.0) and a frame that stretches its legs well past the others. Legs that run out of frame are "cropped", never stilts.
4. `yt motion continuity a.mp4 b.mp4`: the last frame of a against the first of b. A side-by-side and a difference image, the changed-pixel share, and the body blob's position, size and colour shares compared. FLAG past the thresholds.
5. `yt prompt sheet <video> <shot-id>`: a stand-alone ChatGPT pose-sheet prompt filled from the shot's text in scenario.md (pose-tracer method step 1, the S14 prompts). The character and style come from the channel's character file. Every moment a hand meets, grips, moves or lets go of a prop, and every prop state change, is its own numbered pose. Plain white background, numbers under the poses, attachments by absolute path (the canonical art always), no save location. A deterministic template fill, no model call.
6. `yt audio sfx gen "<prompt>" [--seconds N] [--loop] [--influence 0.5] [--name x]`: one sound from the ElevenLabs sound generation API (model `eleven_text_to_sound_v3`, mp3 192k, 128k on refusal), key from the Keychain (`elevenlabs-api-key`), filed into the sfx inbox with a manifest record (source, prompt, model, date, licence and its URL), then indexed.
7. `yt audio sfx inbox <zip|folder>`: a sound bundle (Sonniss GDC and the like) into the inbox. Names decoded right (no UTF-8 flag: cp437 to utf-8, NFC, U+FFFD to '-'), files already there at the same size skipped, a manifest record per audio file with the bundle name, the licence text, URL and proof (the licence PDF in the bundle). The zip is kept in `raw/<bundle>/`, then the index runs. Without an argument the command still files browser downloads, as before.

## Non-goals

- No change to the video folder. Its kit keeps its own copy and its imports.
- No HyperFrames render of traced shots in the foundation (render.mjs is tied to the Dot scene stack; the video keeps it).
- The ep1 rig's `limbLint` stays in the video kit: it measures the ep1 quadratic rig, not the trace rig.
- No model call in the prompt tool. No network in tests.

## Anti-goals

- A tool that only works for Dot: any orange or Dot literal in foundation code.
- A test that reads or writes the real sound library, the real Keychain or the network.
- A prompt that names a save path or leaves the character undescribed.

## Config

```json
"trace": {
  "body": { "color": "#F45B32", "hueTol": 18, "minSat": 0.45, "minVal": 0.55 },
  "gloves": "scenes/kit/gloves.mjs",
  "hands": "scenes/kit/gloves-keys.mjs",
  "proportion": { "canonLegRatio": 1.0, "tolerance": 0.08, "stretch": 0.15 },
  "continuity": { "maxChanged": 0.06, "maxShiftPx": 12, "maxSizeChange": 0.1 },
  "prompt": { "attach": ["dot-set/1-turnaround.png"] }
},
"character": { "name": "Dot", "file": "dot/CHARACTER.md", "art": "dot/dot-canonical.png" }
```

`trace.body`, `trace.proportion` and `trace.continuity` sit in the channel config with the defaults in `config/defaults.json`; `gloves`, `hands` and `prompt.attach` are paths in the video folder, set in video.json. `character` paths are relative to the channel folder.

## Acceptance

- Each tool has tests; the full suite passes.
- The body classifier agrees with the old hard-coded one on a real sheet crop (a fixture).
- The moment heuristics give the expected ordered poses on the real S14-06, S14-08 and S14-09 text.
- One how-to per family: trace a pose sheet; check a shot's motion; make sound effects.
