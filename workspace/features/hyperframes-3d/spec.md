# HyperFrames in yt motion render (stage 1: the adapter)

Owner, 2026-11-13: move the motion engine to HyperFrames in stages, keep Remotion side by side; start the adapter now. Background: the blind 4-tool showreel bakeoff (2026-11-11) picked HyperFrames on design; the 3D skills bakeoff (2026-11-13) shows HyperFrames with three.js in this pipeline; research report `2026-11-13-hyperframes-3d-seedance.md` in the owner's reports folder, section A6, stage 1.

## What it is

A shot in `motion.json` can say `"engine": "hyperframes"`. `yt motion render` then builds that shot's scene as a HyperFrames project and renders it headless, writing the same files a Remotion shot writes, so the cut list, the preview, QA and the Resolve import read it with no change. Remotion stays the default; every existing shot and test behaves as today.

## How a HyperFrames scene is written

- A scene lives in `tools/motion/hf/<Scene>/`: `scene.mjs` exports `build(props, ctx) -> { files: { [relPath]: string | Buffer } }`, plus any shared assets it imports from `tools/motion/hf/_shared/`. `build` writes the composition HTML with the props baked in (the pattern nes-rebuild uses in `tools/hyperframes/build*.mjs`, read-only reference). No HyperFrames "variables" feature is needed.
- `ctx` gives the frame (`width`, `height`, `fps`, `seconds`), the look (`look.motion` colours and faces from config, as Remotion scenes get through `useTheme`), and resolved media paths (the existing `file:`, `dir:`, `frame:` props, resolved by the same resolver).
- The scene's props are checked before render the same way (`sceneProblems`), with a per-scene check list; a missing prop stops with a sentence naming it.

## Render

- `render.mjs` builds the project into a temp folder, links media into it, runs the pinned HyperFrames CLI, and moves the result into place: `<name>.draft.mp4` (draft profile) or `<name>.mp4` (`--final`), with `<name>.mp4.key`, `.parts.json`, `.props.json`, exactly as Remotion shots. `--still` and `--at` give PNG stills through HyperFrames' snapshot.
- Profiles match `PROFILES` in `lib/cache.mjs` (draft and final sizes and fps).
- Renders are always muted.
- The render key covers: the scene folder's files and everything it imports under `hf/_shared/`, the props, the profile, media signatures, and the pinned versions of `hyperframes`, `gsap`, `three`, `postprocessing` and `n8ao`, plus the fonts it uses. A change to any of these re-renders; nothing else does.
- Same recording refusal as today (`isRecording`).

## Safety

- Pinned versions in `tools/motion/package.json`: `hyperframes`, `gsap`, `three`, `postprocessing`, `n8ao` (the versions the 3D bakeoff used: hyperframes 0.9.40, three 0.186.0, postprocessing 6.39.6, n8ao 2.0.2, gsap 3.13.0).
- Every HyperFrames call runs with `HYPERFRAMES_NO_TELEMETRY=1`, `DO_NOT_TRACK=1`, `HYPERFRAMES_NO_UPDATE_CHECK=1`, `HYPERFRAMES_SKIP_SKILLS=1`.
- The adapter only ever calls `render` and `snapshot`. A guard rule denies `hyperframes` (or `npx hyperframes`) with `publish`, `share`, `upload`, `deploy`, `tts`, `generate`, `cloud`, `auth`, `login`, `add`, `feedback`, `usage`.
- No HyperFrames agent skills are installed globally; the reviewed copies live in the bakeoff folder until `yt:3d` is written.

## The first scene

`IntoTheScreen`: the "into the screen" 3D shot from the bakeoff, built from the entry the owner picks (my provisional pick: D, the channel-3d entry; replaced if the owner's verdict differs). Props: `clip` (footage, `file:`), `clipStart` (s), `cutAt` (s, the hard cut to full frame), `device` (`crt-grey` first). It ports the bakeoff composition into the scene module shape and takes its colours from `look.motion`.

## Doctor and docs

- `yt doctor` checks that the pinned HyperFrames installs and that Chrome headless is found, with the fix text.
- `docs/how-to/render-motion-graphics.md` gains a "HyperFrames scenes" section; `docs/how-to/make-a-motion-scene.md` says how to write one.

## Not in this stage

Porting the Remotion kit scenes (stage 2), word-timed voice sync for HyperFrames (stage 2), QA rules that read scene props (late-element, heading-overlap, illustration-label, quote-source) for HyperFrames shots (stage 3: until then those checks are skipped for HyperFrames shots and the build says so), flipping the default (stage 4), the `yt:3d` skill (after the owner's 3D verdict).

## Approaches considered

- Bake props into HTML at build time (chosen): no dependence on an engine feature, matches the working nes-rebuild pattern, easy to cache.
- HyperFrames composition variables: less code per scene, but the feature and its CLI flags are less proven here.
- A shell wrapper per scene (nes-rebuild style render-*.sh): rejected; the foundation keeps one renderer and one key format.
