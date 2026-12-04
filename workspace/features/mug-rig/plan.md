# Mug Rig Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Mug, the ai-stories channel's host, as a HyperFrames scene (`"composition": "Mug"`) with six expressions, eleven moves and talking without a mouth, plus a 45 to 75 s showcase the owner judges.

**Architecture:** Same shape as the Dot rig (`tools/motion/hf/Dot/`). The pose at any time is a pure function of the shot's actions and the seek time (`poseAt`), stepped to 12 fps, drawn by a small browser script into SVG parts cut from an owner-approved vector drawing, through the setter hook Dot proved (`tools/motion/test/hf-dot-seek.test.mjs` header). Colours are CSS variables from the ai-stories look.

**Tech Stack:** HyperFrames 0.9.40 (pinned in `tools/motion/package.json`), GSAP 3.13.0, SVG, esbuild (page bundle, as Dot), Node `node:test`.

**Spec:** `workspace/features/mug-rig/spec.md`. References: `channels/ai-stories/mug/reference/parts-v1.png` (main), `expressions-v1.png`, `moves-v2.png`.

## Global Constraints

- Scene folder `tools/motion/hf/Mug/`; `scene.mjs` exports `build(props, ctx)` returning `{ files }` with `index.html`.
- Drawing depends only on the seek time. No `requestAnimationFrame`, timers, clock reads or unseeded `Math.random`.
- No colour literals in any `.mjs`, `.js`, `.html`, `.css` under `tools/motion/hf/` (`tools/motion/lib/palette.mjs`). Colours live only in `channels/ai-stories/config.json`.
- No file in `tools/motion/hf/Dot/` changes. Mug imports `hf/Dot/geom.js` (pure: `fmt`, `limbPath`, `ellipsePath`, `eyeShapes`) read-only and nothing else from Dot; its own `stepped` and boil seed list are a few lines in `hf/Mug/pose.js`.
- Eyes are open half-moons (spec, Parts): no outline above the lid, ever. Wide-open shock is a full circle.
- No mouth while the mug is up. The mouth layer shows only when the mug is lowered or tipped away from the face.
- The mug is one rigid object; the hands are fixed to it; the arms bend to reach it.
- Pose steps at `step` fps (default 12); line boil on every outline, one seeded `feTurbulence` + `feDisplacementMap` filter per instance, seed from a fixed list, changing at `boilRate` (default 8).
- No generated image in the rig or the scene. The reference PNGs are never shipped to a page.
- Every new shape is on an owner-approved sheet before rig code uses it (Task 2 and Task 3 gates).
- Renders: `taskpolicy -c utility`, one at a time; drafts at 1280x720. Tests: `YT_TEST_JOBS=6`.
- Commits: plain messages, no Co-Authored-By line, no AI tool names, and only after the owner says yes.

## Review Focus

1. Two Mugs in one shot: ids, clip paths and filters must not collide (`a-mug`, `b-mug`). Test in Task 4.
2. A frame rendered alone (out of order) equals the same frame in an in-order render. Test in Task 5.
3. `talk` during `sip` or `lowerMug`: the move that started later owns the mug; talk's bob is dropped while it does, but its brow lift and steam puff still play. Test in Task 6.
4. An expression set while the mug is up, then `lowerMug`: the face shows that expression's mouth, not a default one; raising the mug hides the mouth again. Test in Task 6.
5. An action that starts before 0 or ends after the shot, or a `talk` beat outside its own `seconds`: refused by the props check with a sentence. Test in Task 5.

---

### Task 1: The ai-stories look, from the picked sheets

**Files:**
- Modify: `channels/ai-stories/config.json` (`look.motion` and its `hf` overlay)
- Test: `tools/motion/test/hf-mug-look.test.mjs`

**Interfaces:**
- Produces: CSS variables the Mug page reads: `--c-ink`, `--c-bg`, `--c-dim`, `--c-accent` (tie red), `--paper-sheet`, `--paper-ink`, plus character colours as new `colors` keys: `suit`, `skin`, `mug`, `hair`, `shirt`, `coffee`. `cssVars` in `_shared/look.mjs:93` writes every `colors` key as `--c-<kebab-key>`, so no `_shared/` change. Add them to both `look.motion.colors` and `look.motion.hf.colors`.

- [ ] **Step 1:** Sample the colours from `reference/parts-v1.png` (suit, tie, mug, skin, hair, shirt, ink, background). Write them with the sampled values in the test file's header comment.
- [ ] **Step 2:** Write the tests, loading the config with `loadChannelConfig('ai-stories')` (`tools/core/lib/project.mjs`):
  - `lookProblems(look)` is `[]`.
  - `lookFor({ engine: 'hyperframes' }, 'Mug', look).colors` has `ink`, `bg`, `accent` and every character key above, each equal to the sampled value.
  - No colour in the ai-stories look is Dot orange `#F45B32`.
  - The story channel's resolved look is unchanged (deep-equal to a fixture saved before this task).
- [ ] **Step 3:** Run `node --test tools/motion/test/hf-mug-look.test.mjs`. Expected: FAIL.
- [ ] **Step 4:** Update the config; update every `why` with the date and the source sheet. Fill `channels/ai-stories/mug/CHARACTER.md` colours.
- [ ] **Step 5:** Run it, then `hf-look.test.mjs` and `hf-dot-look.test.mjs`. Expected: PASS. Run `yt channel list` and `yt doctor` from the worktree; `ai-stories` shows with no failure (warnings for sign-in are fine).
- [ ] **Step 6:** Commit (owner's yes): `ai-stories look: colours from the Mug's picked sheets`.

### Task 2: Owner gate: the canonical drawing

**Files:**
- Create: `channels/ai-stories/mug/mug-canonical.svg` and `.png` (front view, neutral, mug up)
- Create: `channels/ai-stories/mug/sheets/canonical-compare.png` (the canonical next to `reference/parts-v1.png`'s left figure, same height)

The SVG is written as clean paths, one `<g id>` per part: `hair`, `head` (ears, face, the whole lower face: nose, closed flat mouth, chin, neck), `eye-l`, `eye-r`, `pupil-l`, `pupil-r`, `brow-l`, `brow-r`, `collar`, `torso` (jacket, shirt, tie, belt), `arm-l`, `arm-r`, `hand-l`, `hand-r`, `mug-up` (body, handle, rim), `steam-1..3`, `legs`, `shoes`. Draw order: legs, torso, arms, head, hair, eyes, brows, mug, hands, steam. Colours as the look's hex values (the SVG is a drawing, not scene code). One ink stroke weight throughout, round caps and joins, a boil filter with a fixed seed. A second file `mug-canonical-face.png` renders the same SVG with `mug-up` and the hands hidden, to show the face behind it.

- [ ] **Step 1:** Draw it from `parts-v1.png`: proportions, hair silhouette, ears, mug size against the head, hands on the mug's sides, wide stance with rolled cuffs.
- [ ] **Step 2:** Render both PNGs and the compare sheet. Look at them against the reference; fix proportions that are off.
- [ ] **Step 3:** Show the owner the compare sheet and the face PNG. Expected: the owner's yes, or notes; redraw on notes. Tasks 3 to 7 wait for the yes.
- [ ] **Step 4:** Record the approval and date in `CHARACTER.md`: the SVG is the source of truth; never redesign or regenerate.
- [ ] **Step 5:** Commit (owner's yes): `The Mug: owner-approved canonical drawing`.

### Task 3: Owner gate: expressions and moves sheets

**Files:**
- Create: `channels/ai-stories/mug/sheets/expressions.svg` and `.png`: two rows of six (mug up, mug lowered), in the spec's order: deadpan, sceptical, worried, shocked, smug, exhausted, after `reference/expressions-v1.png`.
- Create: `channels/ai-stories/mug/sheets/moves.svg` and `.png`: sip, lowered, shrug, sigh, walk contact, passing, other contact, after `reference/moves-v2.png`; plus the `mug-lowered` drawing (seen slightly from above, coffee showing) and the marks: sweat drop, shock lines, eye bags, sigh puff, a steam puff for `talk`.

Every panel starts from `mug-canonical.svg` and changes only the parts the pose needs.

- [ ] **Step 1:** Draw both sheets.
- [ ] **Step 2:** Show the owner both PNGs. Expected: yes or notes; redraw on notes.
- [ ] **Step 3:** Record the approval and date in `CHARACTER.md` ("Approved shapes").
- [ ] **Step 4:** Commit (owner's yes): `The Mug: owner-approved expression and move sheets`.

### Task 4: The parts

**Files:**
- Create: `tools/motion/hf/Mug/parts.mjs`
- Test: `tools/motion/test/hf-mug-parts.test.mjs`

**Interfaces:**
- Consumes: `mug-canonical.svg` and the sheets (Tasks 2, 3); CSS variables (Task 1); `eyeShapes`, `ellipsePath`, `limbPath`, `fmt` from `../Dot/geom.js`.
- Produces: `CANON` (frozen, in the canonical drawing's units: `box`, `feet`, `stroke`, the paths of every part, eye `{ cx, cy, r, lid, pupil }` for `l` and `r`, brow paths, `shoulders { l, r }`, `hips { l, r }`, `grips { l, r }` (hand points relative to the mug's origin), `mugUp`, `mugLowered`, `steam` (3 paths), `mouths` by name, `marks` by name); `mugMarkup(id: string): string`, one `<g id="${id}">` holding every part as `${id}-<part>` (parts as Task 2 names them, plus `${id}-mouth`, `${id}-marks`, `${id}-mug-lowered`), its own filter `${id}-boil` and clip paths `${id}-clip-*`.

- [ ] **Step 1:** Write the tests:
  - `mugMarkup('mug')` holds the hair, head, torso and mug-up paths of `mug-canonical.svg` exactly.
  - `mugMarkup('a') + mugMarkup('b')`: no id appears twice; no `url(#...)` points at another instance's id.
  - The eye parts never draw a stroke above the lid line (the rim path from `eyeShapes` only; assert no full-circle rim unless `lid` is null).
  - Fills and strokes are only `var(--c-*)` or `var(--paper-*)`; the palette check finds nothing in `hf/Mug/`.
- [ ] **Step 2:** Run `node --test tools/motion/test/hf-mug-parts.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement. The mouth and lower-mug layers are present but hidden in the neutral pose.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit (owner's yes): `Mug scene: the canonical parts with per-instance ids`.

### Task 5: Pose, draw and the scene

**Files:**
- Create: `tools/motion/hf/Mug/pose.js` (plain ES module, bundled into the page and imported by tests)
- Create: `tools/motion/hf/Mug/draw.js` (browser only)
- Create: `tools/motion/hf/Mug/scene.mjs`
- Create: `tools/motion/hf/Mug/moves.js` (`export const MOVES = {}`) and `tools/motion/hf/Mug/expressions.js` (`deadpan` only); Task 6 fills both
- Modify: `tools/motion/lib/props.mjs` (add `Mug(p, bad) { for (const m of mugPropProblems(p)) bad(m) }` to `HF_CHECKS`, next to `Dot`)
- Test: `tools/motion/test/hf-mug-scene.test.mjs`

**Interfaces:**
- Consumes: `CANON`, `mugMarkup` (Task 4); the setter hook as Dot's `scene.mjs` uses it.
- Produces:
  - Props: `{ mugs: [{ id, x, y, size, expression?, mug?: 'up' | 'lowered', line?, actions: [{ at, do, ...options }] }], step?, boilRate?, boil?, grain?, backdrop? }`. `x`, `y`: where the feet stand in the 1920 x 1080 design box; `size`: the figure's height in design px; `line`: 0.2 to 3; `backdrop`: a file in `hf/Mug/backdrops/`, no extension.
  - `stepped(t: number, step: number): number` and `poseAt(mug, t: number, opts: { step, boilRate }): Pose` in `pose.js`, with `Pose = { x, y, size, expression, lids: { l, r }, pupils: { l: { dx, dy }, r: { dx, dy } }, brows: { l, r }, mouth: string | null, mugState: 'up' | 'tip' | 'lowered', mugAt: { dx, dy, rot }, shoulders: number, lift: number, arms: { l: { elbow, hand }, r: { elbow, hand } }, legs: { l: { knee, foot }, r: { knee, foot } }, marks: string[], steam: { phase: number, puff: number }, boil: number }`. Hands come from `mugAt` plus `CANON.grips`; elbows bend to reach them.
  - `drawMug(root: Element, id: string, pose: Pose): void` in `draw.js`.
  - `mugPropProblems(props, seconds = Infinity): string[]`, sentences like Dot's (`mugs[0].actions[2]: unknown move "jump" (known: ...)`).

- [ ] **Step 1:** Write the tests (model them on `hf-dot-scene.test.mjs`; engine tests skip without ffmpeg or the engine):
  - `build()` with one Mug and no actions returns `index.html` holding `mugMarkup('mug')`.
  - `poseAt(m, 1.03, …)` deep-equals `poseAt(m, 1.0, …)`; `boil` is equal for the same step across two runs and differs between neighbouring boil steps.
  - With no actions, `mouth` is `null` and `mugState` is `'up'`; with `mug: 'lowered'`, `mouth` is the expression's mouth.
  - `mugPropProblems`: no mugs; an unknown `do`; `at` < 0; an action ending after `seconds`; two mugs with one `id`; missing `x`, `y` or `size`; `line` 4; an unknown `expression` or `backdrop`. Each gives one sentence naming the place.
  - Frame 20 rendered alone equals frame 20 of an in-order render.
  - Neutral pose at 1080p with boil off matches `mug-canonical.svg` rendered with boil off, within a tolerance the builder sets and writes in the test.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. `scene.mjs` follows Dot's: `page()` from `_shared/stage.mjs`, bundle `pose.js` + `draw.js` + `moves.js` with esbuild into `vendor/mug.js`, wire `drawMug` to the setter hook, paper backdrop with the look's grain.
- [ ] **Step 4:** Run it, then `node --test tools/motion/test/hf-*.test.mjs`. Expected: PASS (Dot's tests untouched and green).
- [ ] **Step 5:** Commit (owner's yes): `Mug scene: pose as a function of time, drawn on every seek`.

### Task 6: Expressions, marks and moves

**Files:**
- Modify: `tools/motion/hf/Mug/expressions.js`, `tools/motion/hf/Mug/moves.js`
- Create: `tools/motion/hf/Mug/marks.js` (sweat, shock lines, eye bags, sigh puff, talk puff)
- Test: `tools/motion/test/hf-mug-moves.test.mjs`

**Interfaces:**
- Consumes: `Pose`, `poseAt` (Task 5); the approved shapes (Task 3).
- Produces: `EXPRESSIONS` keyed `deadpan`, `sceptical`, `worried`, `shocked`, `smug`, `exhausted`, each `{ lids, pupils, brows, mouth, marks, mugDrop?: number }` (`shocked` drops the mug a little below the eyes, per the sheet). `MOVES` keyed `blink`, `lookAt`, `setExpression`, `sip`, `lowerMug`, `raiseMug`, `sigh`, `eyeRoll`, `shrug`, `walkTo`, `talk`; each `{ seconds(a): number, parts: string[], problems?(a): string[], apply(pose, u: number, a): Pose }`, `u` 0 to 1. `poseAt` applies moves in start order; a later move owns the parts it lists.

Options: `blink {}`; `lookAt { x, y }`; `setExpression { name }` (snaps on a step, holds); `sip { seconds? }` (mug tips to the face, eyes close, back); `lowerMug {}` / `raiseMug {}` (mugState and the mouth layer); `sigh {}` (shoulders drop, sigh puff); `eyeRoll {}`; `shrug {}` (shoulders up to the ears, mug held); `walkTo { x, seconds }` (the three approved leg poses on steps, a body bob, the mug steady); `talk { seconds, beats: number[] }` (beats in seconds from the action's start; on each, a mug bob, a brow lift and a steam puff, each a few steps long; still between beats).

- [ ] **Step 1:** Write the tests, one per move at its start, middle and end, and:
  - `blink`: lids at the bottom at u = 0.5, back at u = 1; default 0.15 s.
  - `walkTo { x: 1200, seconds: 2 }` from 600: x is 600 at 0 and 1200 at 2 s; the mug's height above the feet changes by at most the bob.
  - `talk { seconds: 3, beats: [0.4, 1.1, 2.2] }`: `mugAt.dy`, the brows and `steam.puff` differ from rest only in the few steps after each beat; `mouth` stays `null`.
  - `talk` with a beat at 3.5 and `seconds: 3`: `problems` names it (Review Focus 5).
  - `setExpression { name: 'worried' }` at 1 then `lowerMug` at 2: `mouth` is worried's from 2 on; `raiseMug` at 3: `mouth` is `null` again (Review Focus 4).
  - `sip` at 1 with `talk` at 0.5: during the sip `mugAt` follows the sip, the brows still lift on beats (Review Focus 3).
  - `shocked`: pupils small, eyes full circles (`lid` null), the shock-lines mark on, `mugAt.dy` > 0.
  - Every key of `MOVES` and `EXPRESSIONS` is accepted by `mugPropProblems`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Expressions and marks snap; arm and mug moves use short ease-outs on steps.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit (owner's yes): `Mug: six expressions, marks and eleven moves`.

### Task 7: The showcase

**Files:**
- Create: `tools/motion/hf/Mug/backdrops/office.svg` (ink and grey only, `var(--c-ink)`, `var(--c-dim)`: a desk edge, a window, a wall clock)
- Create: `channels/ai-stories/mug/showcase/motion.json`

- [ ] **Step 1:** Render the way Dot's showcase does (its `note` in `channels/story/dot/showcase/motion.json`: no video folder yet, so render the shots with the scene directly through `tools/motion/lib/hf.mjs` `writeProject` / `renderProject`). Output under `~/Movies/yt/scratch/mug-showcase/`, never under `~/Desktop/web/youtube/ai-stories/`.
- [ ] **Step 2:** Write the motion.json, 45 to 75 s, one Mug: walk in, idle with blinks and steam, talk on a few beats, sip, sceptical and an eye roll, worried, lower the mug (smug), raise it, shrug, sigh, shocked, all six expressions with the mug up then lowered, walk out.
- [ ] **Step 3:** Render stills at the start, middle and end of each move (`taskpolicy -c utility`). Look at each against `mug-canonical.png` and the sheets; fix what is off.
- [ ] **Step 4:** Render the draft at 1280x720 and look at a contact sheet.
- [ ] **Step 5:** Show the owner the stills and the draft. Expected: the owner's verdict; notes go back to Tasks 4 to 6.
- [ ] **Step 6:** Commit (owner's yes): `Mug showcase: the rig's moves and expressions`.

### Task 8: Docs and the full suite

**Files:**
- Create: `docs/how-to/animate-the-mug.md`
- Modify: `docs/how-to/render-motion-graphics.md` (add Mug to the scene list)
- Modify: `channels/ai-stories/mug/CHARACTER.md` (point to the scene and the how-to)

- [ ] **Step 1:** Write the how-to: the props, every move and expression with its options, how `talk` beats work, how to add a move (a `MOVES` entry, its test, an owner-approved sheet for any new shape), and the rule: never redraw or generate the Mug.
- [ ] **Step 2:** Run `YT_TEST_JOBS=6 taskpolicy -c utility npm test` from the worktree root. Expected: all pass.
- [ ] **Step 3:** Commit (owner's yes): `Docs: animate the Mug`.
