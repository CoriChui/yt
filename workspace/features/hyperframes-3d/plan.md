# HyperFrames Adapter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `yt motion render` renders a shot with `"engine": "hyperframes"` through a pinned HyperFrames build, writing the same files, keys and stills as a Remotion shot, with Remotion unchanged as the default.

**Architecture:** A scene module (`tools/motion/hf/<Scene>/scene.mjs`) builds a HyperFrames project from props; `tools/motion/lib/hf.mjs` writes it to a temp folder, runs the pinned CLI with telemetry off, and returns the file; `render.mjs` dispatches by engine and reuses its caching and file layout. A guard rule blocks every HyperFrames command except render and snapshot.

**Tech Stack:** Node ESM, node:test, HyperFrames CLI (Chrome headless + ffmpeg), GSAP, three.js, postprocessing, n8ao.

**Spec:** `workspace/features/hyperframes-3d/spec.md`

## Global Constraints

- Remotion stays the default; a shot without `engine` behaves exactly as today. Every existing test passes unchanged.
- Pinned: hyperframes 0.9.40, gsap 3.13.0, three 0.186.0, postprocessing 6.39.6, n8ao 2.0.2 (exact versions in `tools/motion/package.json`, lockfile updated).
- Every HyperFrames process gets `HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1 HYPERFRAMES_SKIP_SKILLS=1`. Only `render` and `snapshot` are ever called. Renders are muted.
- Output files and names are the Remotion ones: `<name>.draft.mp4` / `<name>.mp4`, `.key`, `.parts.json`, `.props.json`; stills `<name>.png`, `<name>@<sec>.png`. Profiles from `PROFILES` in `lib/cache.mjs`.
- Same recording refusal as today.
- Text: plain words, no em-dashes, the vendor word never appears (commit hook enforces).
- Tests with `npm test -- <file>`; full suite once per task. A test that needs a real HyperFrames render skips with a reason when Chrome headless is missing.
- Never touch nes-rebuild (read-only reference allowed: `tools/hyperframes/build*.mjs`, `tools/roughcut/hyperframes.mjs`, `docs/how-to/use-a-hyperframes-piece.md`) or `~/Movies/yt` except the bakeoff folder (read-only).

## Review Focus

1. **A Remotion shot next to a HyperFrames shot in one list**: both render, `--only` and caching work per shot, keys differ by engine. Test in Task 2.
2. **A scene change in `hf/_shared/`**: every scene importing it re-renders; one that does not stays cached. Test in Task 2.
3. **A HyperFrames render that fails mid-way** (bad HTML, missing media): no partial `.mp4` or `.key` left, the message names the shot and the first lines of the engine error. Test in Task 2.
4. **A media path with spaces or non-Latin letters** passed to a scene: linked into the temp project and found. Test in Task 2.
5. **A guarded command sneaked through npx or a path** (`npx hyperframes share`, `node_modules/.bin/hyperframes publish`): denied. Test in Task 1.

---

### Task 1: Engine install, the HyperFrames runner, and the guard

**Files:**
- Modify: `tools/motion/package.json`, `tools/motion/package-lock.json`
- Create: `tools/motion/lib/hf.mjs`
- Modify: `config/defaults.json` (`guard` deny rule for HyperFrames subcommands), `hooks/test/decide.test.mjs`
- Modify: `tools/doctor/lib/checks.mjs`, `tools/doctor/doctor.mjs`, `tools/doctor/test/checks.test.mjs`
- Test: `tools/motion/test/hf.test.mjs`

**Interfaces:**
- Produces in `lib/hf.mjs`: `HF_ENV` (the four env vars), `HF_VERSIONS` (read from `tools/motion/package.json`: hyperframes, gsap, three, postprocessing, n8ao), `hfBin() -> string` (the local CLI path), `writeProject(dir, files)`, `renderProject({ dir, out, width, height, fps, seconds, still = null, run = spawnSync }) -> void` (throws `MotionError` with the first 5 lines of stderr; writes to `out.part.<ext>` then renames), `checkEngine({ run }) -> { ok, version, chrome, problems }`.
- Produces: a guard rule (find how `guard` denies commands in `config/defaults.json` and `hooks/lib/decide.mjs`) that denies `hyperframes` / `npx hyperframes` / a path ending in `bin/hyperframes` with any of `publish share upload deploy tts generate cloud auth login add feedback usage telemetry`.
- Doctor: `checkHyperframes` warns with the fix (`cd tools/motion && npm ci`) when the pinned CLI or Chrome headless is missing.

- [ ] Step 1: failing tests: `HF_ENV` has the four keys; `renderProject` calls the CLI with `render`, the frame args and `HF_ENV` merged into the env (injected `run` records the call); a failing `run` leaves no `out` file and throws naming stderr; `checkEngine` reports a missing CLI; decide tests deny the five guarded forms in Review Focus 5 and allow `hyperframes render` and `hyperframes snapshot`; doctor check warns without the CLI.
- [ ] Step 2: run them, expect failures.
- [ ] Step 3: install the pinned packages (`npm install --save-exact` in `tools/motion`), implement `hf.mjs`, the guard rule, the doctor check. Find the real CLI flags for size, fps, length, mute and still output in the installed package (`node_modules/hyperframes`, its docs) and in the bakeoff's `B/engine/render.sh` (`~/Movies/yt/bakeoff/2026-11-13-3d-skills/engine/`, read-only).
- [ ] Step 4: one real smoke test (skipped without Chrome): a 1 s two-colour composition renders to an mp4 of the right size and frame count.
- [ ] Step 5: focused tests, full `npm test`, commit `yt motion: a pinned HyperFrames engine with telemetry off and only render and snapshot allowed`.

### Task 2: `"engine": "hyperframes"` in render.mjs, keys and stills

**Files:**
- Modify: `tools/motion/render.mjs`, `tools/motion/lib/cache.mjs` (scene hash for an HF scene folder and its `_shared` imports), `tools/motion/lib/props.mjs` (per-scene checks for HF scenes)
- Create: `tools/motion/hf/_shared/` (empty stage: backdrop and look helpers used by the test scene), `tools/motion/hf/TestCard/scene.mjs` (a tiny scene for tests: a heading and a colour from `look.motion`)
- Test: `tools/motion/test/render-hf.test.mjs`

**Interfaces:**
- Consumes: Task 1's `writeProject`, `renderProject`, `HF_VERSIONS`.
- Produces: `hfSceneHash(hfDir, scene) -> string` (scene folder files plus imported `_shared` files, by content); `renderKey` gains an `engine` part and, for HF, `HF_VERSIONS` instead of the Remotion version; a scene module contract `build(props, ctx) -> { files }` where `ctx = { width, height, fps, seconds, look, media }`.
- `render.mjs`: shots group by engine; Remotion shots go through today's bundle path untouched; HF shots go through `writeProject` + `renderProject` in a temp dir, media resolved by the existing resolver and linked into the project; same skip-if-current, `--only`, `--force`, `--keys`, `--still`, `--at`, timings record.

- [ ] Step 1: failing tests (Review Focus 1 to 4): a list with one Remotion `Card` and one HF `TestCard`; `--keys` gives both keys and they differ in the engine part; an HF shot renders (smoke, skip without Chrome) to `<name>.draft.mp4` with `.key`/`.parts.json`/`.props.json`; second run keeps it; editing a `_shared` file it imports re-renders it and not a scene that does not import it; `--still --at 0.5` writes `<name>@0.5.png`; a scene whose `build` throws or whose render fails leaves no `.mp4`/`.key` and names the shot; a `file:` prop with spaces and Cyrillic is found.
- [ ] Step 2: run, expect failures.
- [ ] Step 3: implement.
- [ ] Step 4: focused tests, full `npm test` (Remotion tests unchanged), commit `yt motion render: shots can use HyperFrames, with the same files, keys and stills`.

### Task 3: The IntoTheScreen scene and the docs

**Files:**
- Create: `tools/motion/hf/IntoTheScreen/scene.mjs` (+ any assets), shared 3D stage parts in `tools/motion/hf/_shared/three-stage.js` if the ported entry has them
- Modify: `tools/motion/lib/props.mjs` (IntoTheScreen checks), `docs/how-to/render-motion-graphics.md`, `docs/how-to/make-a-motion-scene.md`
- Test: `tools/motion/test/into-the-screen.test.mjs`

**Interfaces:**
- Consumes: Task 2's scene contract.
- Produces: scene `IntoTheScreen` with props `clip` (`file:` video), `clipStart` (s, default 0), `cutAt` (s, default 85% of the length), `device` (`crt-grey`). Colours from `ctx.look`. Owner's verdict (2026-11-13): keep entry D's framing, camera and taste (`~/Movies/yt/bakeoff/2026-11-13-3d-skills/entries/e4/`) and take entry A's surfaces, materials and lighting (`entries/e2/`). Both read-only; copy code into the scene module shape, no runtime reference to the bakeoff folder. The light rig, tone mapping, environment, grain and material helpers go into `tools/motion/hf/_shared/three-stage.js` so later 3D scenes share them.

- [ ] Step 1: failing tests: missing `clip` stops with `IntoTheScreen: needs clip`; `cutAt` outside 0..seconds stops; `build` output contains no absolute path outside the temp project; smoke render (skip without Chrome) of a 3 s shot from a lavfi clip: right size, frame count, and the frame after `cutAt` is the clip at full frame (compare a downscaled frame with the clip frame, PSNR above a threshold).
- [ ] Step 2: run, expect failures.
- [ ] Step 3: port the scene; write the docs (how to write an HF scene: `build`, `ctx`, `_shared`, stills, what QA skips for now).
- [ ] Step 4: render it once on the real episode-1 bakeoff clip (`~/Movies/yt/bakeoff/2026-11-13-3d-skills/input/gameplay.mp4`) from a scratch `motion.json` in the scratchpad, at draft and final, and look at stills at 1, 5 and just after the cut. Check OBS is not recording first.
- [ ] Step 5: focused tests, full `npm test`, commit `IntoTheScreen: the first HyperFrames scene, the game on a 3D screen`.

### Task 4: The `yt:3d` skill

Owner, 2026-11-13: "build yt:3d on our channel rules plus HyperFrames, and borrow the material and lighting craft from threejs-skills. Combining them should keep D's framing and taste and add A's surfaces."

**Files:**
- Create: `skills/3d/SKILL.md` (plus reference files beside it if it grows past one page), following the layout of the other yt skills in `skills/` (read two of them first, for example `skills/motion-craft/`).
- Modify: `docs/how-to/make-a-motion-scene.md` (point to the skill for 3D scenes), the skills index if the repo has one.
- Test: `tools/motion/test/skill-3d.test.mjs` (the skill's file references exist; it names no file outside the repo; text rules).

**Content:**
- The channel rules from the bakeoff's `channel-3d` skill (`~/Movies/yt/bakeoff/2026-11-13-3d-skills/skills/set-hf-channel/channel-3d/SKILL.md`, read-only): one key light plus a soft fill and an environment, ACES or AgX tone mapping, one depth-of-field focus pull, gentle selective bloom, ambient occlusion, fine grain from a frame seed, a camera move with a cause landing on a hard cut, no idle drift, real pixels as the hero, no lens flares, nothing that reads as stock tech promo, the channel palette.
- Material and lighting craft from `threejs-skills` (CloudAI-X, MIT; reviewed copy in `~/Movies/yt/bakeoff/2026-11-13-3d-skills/skills/set-hf-threejs/`): rewrite the useful parts in our own words (PBR material settings for plastic, glass, metal; environment maps; shadow settings; colour management), and credit the source with its licence in a short "Sources" line. Do not copy its text verbatim.
- How to build in this framework: a HyperFrames scene in `tools/motion/hf/<Scene>/scene.mjs`, the shared stage in `hf/_shared/three-stage.js`, deterministic rendering (timeline-driven progress, `preserveDrawingBuffer`), stills before the final render, the render command, and what QA skips for HyperFrames shots in this stage.
- The four other signature shots from the research report (commit city, the line that mattered, the world as a miniature, the cursor ident) as short recipes, marked "not built yet".
- Text: plain short English, no em-dashes, the vendor word and the runtime folder name never appear.

- [ ] Step 1: failing test (references exist, text rules); Step 2: run, expect failure; Step 3: write the skill; Step 4: test and full suite; Step 5: commit `yt:3d skill: channel 3D rules with HyperFrames, three.js materials and lighting`.
