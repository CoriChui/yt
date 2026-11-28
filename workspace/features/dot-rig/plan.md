# Dot Rig Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dot, the story channel's host, as a HyperFrames scene (`"composition": "Dot"`) with expressions and ten moves, plus a 60 to 90 s showcase the owner judges.

**Architecture:** Dot's pose at any time is a pure function of the shot's action list and the seek time (`poseAt(plan, t)`), stepped to 12 fps. A small browser script draws that pose into SVG parts cut from `channels/story/dot/dot-canonical.svg` on every seek. Colours are CSS variables from the story channel's look.

**Tech Stack:** HyperFrames 0.9.40 (pinned in `tools/motion/package.json`), GSAP 3.13.0, SVG, Node `node:test`.

**Spec:** `workspace/features/dot-rig/spec.md`. Character rules: `channels/story/dot/CHARACTER.md`.

## Global Constraints

- Scene folder `tools/motion/hf/Dot/`; `scene.mjs` exports `build(props, ctx)` returning `{ files }` with `index.html`.
- Drawing depends only on the seek time. No `requestAnimationFrame`, timers, clock reads or unseeded `Math.random`.
- No colour literals in any `.mjs`, `.js`, `.html`, `.css` under `tools/motion/hf/` (`tools/motion/lib/palette.mjs`). Comment lines are skipped.
- Colours: Dot `#F45B32`, ink `#252525`, paper `#F7F5EF`, grey `#A6A6A6`, written only in `channels/story/config.json`.
- Dot's pose steps at `step` fps (default 12); the video renders at `ctx.fps`.
- Line boil: `feTurbulence` + `feDisplacementMap`, scale about 5 at canonical size, seed changes every step from a seeded list.
- `_shared/` is not edited. Dot code stays in `hf/Dot/`.
- Every new Dot shape (expressions on the final Dot, mug to mouth, walk poses, melt) is approved by the owner on a still sheet before it goes into the rig (Task 3 gate).
- Renders: `taskpolicy -c utility`, one at a time; drafts at 1280x720. Tests: `YT_TEST_JOBS=6`.
- Commits: plain messages, no Co-Authored-By line, and only after the owner says yes (owner's rule).

## Review Focus

1. Two Dots in one shot: ids, clip paths and filters must not collide (`dot-a-body`, `dot-b-body`). Test in Task 4.
2. A frame rendered alone (out of order) must equal the same frame in an in-order run. Test in Task 1 and Task 5.
3. Overlapping actions on the same part (a blink during an eye roll, talk during drinkCoffee): the later-started action wins on the parts it owns; the rest blend through. Test in Task 6.
4. An action that runs past the shot's end, or starts before 0: refused by the props check with a sentence. Test in Task 5.
5. The story look on a kit shot: the `look.motion.hf` overlay (the dark 06 stage) must not paint the story channel dark. Test in Task 2.

---

### Task 1: Seek spike (how a 2D page redraws per seek)

**Files:**
- Create: `tools/motion/test/hf-dot-seek.test.mjs`
- Create: `tools/motion/test/fixtures/dot-seek/` (a tiny page made with `page()` from `_shared/stage.mjs`)

**Interfaces:**
- Produces: a one-paragraph finding at the top of the test file: the hook the page uses to run `draw(t)` on every seek (a GSAP `tl` `onUpdate` callback with `tl.time()`, or whatever the spike proves). Task 5 uses exactly this hook.

- [ ] **Step 1:** Write the test: a 1 s page whose `draw(t)` sets one path's `d` from `t` and a text node to `Math.floor(t*12)`. Render frames 27 and 3 alone with `hyperframes snapshot`, then the same frames in an in-order render. Assert the pixels of each pair are equal. Skip when the engine or ffmpeg is missing, like `hf-alpha.test.mjs`.
- [ ] **Step 2:** Run `node --test tools/motion/test/hf-dot-seek.test.mjs`. Expected: FAIL until the page has a working hook.
- [ ] **Step 3:** Try the `tl` `onUpdate` hook first; if a lone snapshot does not fire it, find the hook that does (read `stage.mjs` and the engine's seek path in `node_modules/hyperframes`). Write the finding in the file header.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit (after the owner's yes): `Dot rig: prove how a 2D HyperFrames page redraws on every seek`.

### Task 2: The story channel's look

**Files:**
- Modify: `channels/story/config.json` (add `look.motion`, including an `hf` overlay)
- Test: `tools/motion/test/hf-dot-look.test.mjs`

**Interfaces:**
- Produces: CSS variables Dot's page reads: `--c-accent` (Dot orange), `--c-ink`, `--c-bg` (paper), `--c-dim` (grey), `--paper-sheet`, `--paper-ink`, `--paper-graphite`.

- [ ] **Step 1:** Write the tests, loading the channel config the way `tools/core/lib/project.mjs:181` does:
  - `lookProblems(story.look.motion)` is `[]`.
  - `lookFor(kitShot, 'Card', story.look.motion).colors` has `bg === '#F7F5EF'`, `ink === '#252525'`, `dim === '#A6A6A6'`, `accent === '#F45B32'`.
  - No colour in the story look other than `colors.accent` is `#F45B32`.
  - agent-devlog's resolved look is unchanged (deep-equal to the look before this task, saved as a fixture).
- [ ] **Step 2:** Run it. Expected: FAIL (no story look).
- [ ] **Step 3:** Add the look with the spec's mapping (spec, "The look"). Set the `hf` overlay's colours to the same paper and ink values, so the 06 dark stage never applies on this channel. `light`, `glow`, `shadow`: null.
- [ ] **Step 4:** Run it, then the look tests (`hf-look.test.mjs`, `hf-06.test.mjs`). Expected: PASS.
- [ ] **Step 5:** Commit: `Story channel look: paper, ink, grey and Dot orange`.

### Task 3: Owner gate: the new Dot drawings

**Files:**
- Create: `channels/story/dot/sheets/expressions.svg` and `.png` (six expressions on the final Dot: neutral, sceptical, shocked, eye roll, exhausted, awkward smile)
- Create: `channels/story/dot/sheets/moves.svg` and `.png` (mug at the mouth; walk: contact, passing, other contact; melt at 0, 0.5 and 1; mouth shapes for talk: closed, small open, wide open)

Every drawing starts from `dot-canonical.svg` and changes only the parts the pose needs. The expression drafts in `explorations/eyes-compare.png` (row 2, flat-top eyes) are the starting point.

- [ ] **Step 1:** Draw both sheets, each panel next to the canonical Dot at the same size.
- [ ] **Step 2:** Show the owner both PNGs. Expected: the owner's yes, or notes. Redraw on notes. Nothing in Tasks 4 to 7 uses a shape the owner has not approved.
- [ ] **Step 3:** Record the approval and date in `CHARACTER.md` ("Approved shapes").
- [ ] **Step 4:** Commit: `Dot: owner-approved expression and move sheets`.

### Task 4: Dot's parts

**Files:**
- Create: `tools/motion/hf/Dot/parts.mjs`
- Test: `tools/motion/test/hf-dot-parts.test.mjs`

**Interfaces:**
- Consumes: the approved sheets (Task 3), the CSS variables (Task 2).
- Produces: `CANON` (the neutral geometry as numbers: body path, eye centres and radii, lid heights, brow paths, mouth shapes by name, collar, tie, mug, shoulder and hip points, hand and foot rest points, in the canonical drawing's coordinates); `MOUTHS` (`closed`, `small`, `wide`, plus each expression's mouth); `dotMarkup(id: string): string`, one `<g id="${id}">` holding parts with ids `${id}-body`, `${id}-eye-l`, `${id}-lid-l`, `${id}-pupil-l`, `${id}-brow-l` (and `-r`), `${id}-mouth`, `${id}-collar`, `${id}-tie`, `${id}-arm-l`, `${id}-arm-r`, `${id}-leg-l`, `${id}-leg-r`, `${id}-mug`, and its own filter `${id}-boil` and clip paths `${id}-clip-*`.

- [ ] **Step 1:** Write the tests:
  - `dotMarkup('dot')` holds the body path of `dot-canonical.svg` exactly, and the eye, brow, collar, tie and mug shapes at the canonical numbers.
  - `dotMarkup('a') + dotMarkup('b')`: no id appears twice.
  - The palette check (`tools/motion/lib/palette.mjs`) finds nothing in `hf/Dot/`.
  - Fills and strokes are only `var(--c-accent)`, `var(--c-ink)`, `var(--paper-sheet)` or `var(--c-dim)`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Flat-top eyes are drawn as in `CHARACTER.md`: the white is the shape under the lid line, and the outline is only the lower arc plus the lid line.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `Dot scene: the canonical parts with per-instance ids`.

### Task 5: Pose, draw and the scene

**Files:**
- Create: `tools/motion/hf/Dot/pose.js` (shipped to the page and imported by tests; plain ES module, no Node APIs)
- Create: `tools/motion/hf/Dot/draw.js` (browser only)
- Create: `tools/motion/hf/Dot/scene.mjs`
- Create: `tools/motion/hf/Dot/moves.js` with `export const MOVES = {}` and `tools/motion/hf/Dot/expressions.js` with `neutral` only (Task 6 fills both)
- Modify: `tools/motion/lib/props.mjs` (add `Dot` to `HF_CHECKS`; export `dotPropProblems` from `scene.mjs`)
- Test: `tools/motion/test/hf-dot-scene.test.mjs`

**Interfaces:**
- Consumes: `CANON`, `MOUTHS`, `dotMarkup` (Task 4); the seek hook (Task 1).
- Produces:
  - Props: `{ dots: [{ id: string, x: number, y: number, size: number, expression?: string, actions: [{ at: number, do: string, ...options }] }], step?: number (default 12), backdrop?: string (a file in hf/Dot/backdrops/, no extension), camera?: { at: number, seconds: number, scale: number, x: number, y: number } }`. `x`, `y` are the design box (1920 x 1080) position of Dot's feet; `size` is the body height in design px.
  - `poseAt(dot, t: number, step: number): Pose`, with `Pose = { x, y, size, expression, lids: { l, r }, pupils: { l: { dx, dy }, r: { dx, dy } }, brows: { l, r }, mouth, arms: { l: { elbow, hand }, r: { elbow, hand } }, legs: { l: { knee, foot }, r: { knee, foot } }, mug: { x, y, rot, visible }, melt: number, boil: number }`. It first steps `t` to `Math.floor(t * step) / step`.
  - `limbPath(from, bend, to): string` in `pose.js`: an SVG path through three points with the slight wobble of the drawings.
  - `drawDot(root: Element, id: string, pose: Pose): void` in `draw.js`.
  - `dotPropProblems(props, seconds): string[]`.

- [ ] **Step 1:** Write the tests:
  - `build()` with one Dot and no actions returns `index.html` holding `dotMarkup('dot')` and the page root at `ctx.width` x `ctx.height`.
  - `poseAt(dot, 1.03, 12)` deep-equals `poseAt(dot, 1.0, 12)` (same step); `poseAt(dot, 1.09, 12)` may differ.
  - `boil` is the same number for the same step in two runs, and differs between neighbouring steps.
  - `dotPropProblems`: an unknown `do` gives `dots[0].actions[2]: unknown move "jump"`; an action starting before 0 or ending after the shot gives a sentence naming it; two dots with the same `id` are refused; a missing `x`, `y` or `size` is refused.
  - The scene's render of frame 20 alone equals frame 20 of an in-order render (engine test, skipped without the engine).
  - A pixel check: the neutral pose rendered at 1080p with boil off matches `dot-canonical.svg` rendered with boil off, within a small tolerance the builder sets and writes in the test.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. `scene.mjs` builds with `page()` or `kitPage()` (builder's choice), ships `pose.js`, `draw.js` and `moves.js` (Task 6) as project files, and wires `drawDot` to the Task 1 hook. With no actions, `poseAt` returns the neutral pose.
- [ ] **Step 4:** Run it, then `node --test tools/motion/test/hf-*.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit: `Dot scene: pose as a function of time, drawn on every seek`.

### Task 6: The moves and expressions

**Files:**
- Modify: `tools/motion/hf/Dot/moves.js` (plain ES module, shipped to the page)
- Modify: `tools/motion/hf/Dot/expressions.js`
- Test: `tools/motion/test/hf-dot-moves.test.mjs`

**Interfaces:**
- Consumes: `Pose`, `poseAt` (Task 5), the approved shapes (Task 3).
- Produces: `EXPRESSIONS` (neutral, sceptical, shocked, eyeRoll, exhausted, awkward), each a set of lids, pupils, brows and mouth; `MOVES`, keyed `blink`, `lookAt`, `setExpression`, `talk`, `point`, `shrug`, `eyeRoll`, `drinkCoffee`, `walkTo`, `melt`; each `{ seconds(options): number, parts: string[], apply(pose, u: number, options): Pose }` with `u` from 0 to 1 over the move. `poseAt` applies the moves in start order; a later move owns the parts it lists.

Options per move: `blink {}`; `lookAt { x, y }` (pupils toward a design point); `setExpression { name }` (snaps, holds until the next one); `talk { seconds }` (mouth `closed`/`small`/`wide` from a seeded rhythm); `point { x, y }`; `shrug {}`; `eyeRoll {}`; `drinkCoffee {}`; `walkTo { x, seconds }` (the walk poses on steps, feet planted, body bob); `melt { seconds }` (the approved melt shapes from 0 to 1).

- [ ] **Step 1:** Write the tests, one per move, checking the pose at the start, middle and end, for example:
  - `blink`: lids closed at u = 0.5, back to the expression's lids at u = 1. Default 0.15 s.
  - `walkTo { x: 1200, seconds: 2 }` from x 600: `pose.x` is 600 at 0, 1200 at 2 s, and one foot is planted on every step.
  - `talk { seconds: 3 }`: the mouth is never the same shape for more than 4 steps running, and is `closed` at the end.
  - `setExpression { name: 'shocked' }` at 2: before 2 the expression is the dot's `expression`, from 2 on it is `shocked`, with no in-between step.
  - Overlap (Review Focus 3): `blink` at 1 during `eyeRoll` at 0.8: lids follow the blink while it runs; pupils follow the eye roll.
  - Every name in `MOVES` is accepted by `dotPropProblems`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Snaps and stepped holds over smooth tweens wherever the brief's "abrupt reactions" apply (expressions, mouths); short ease-outs for arm moves.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `Dot: ten moves and six expressions`.

### Task 7: The showcase

**Files:**
- Create: `tools/motion/hf/Dot/backdrops/room.svg`, `street.svg` (ink and grey on transparent, using `var(--c-ink)` and `var(--c-dim)`)
- Create: `channels/story/dot/showcase/motion.json`

- [ ] **Step 1:** Check how `yt motion render <motion.json>` finds the channel outside a video folder. If it needs a video folder, make a scratch one under `~/Movies/yt/scratch/dot-showcase/` (never in `~/Desktop/web/youtube/animated-story/`) and say so in the motion.json's note.
- [ ] **Step 2:** Write the motion.json: 60 to 90 s in all, in the spec's order (appear, idle and blinks, talk, walk across the room, drink coffee, sceptical and eye roll, shock, all six expressions, melt, a camera push, a cut to the street). The backdrops are hand-drawn, and Dot is the only orange thing.
- [ ] **Step 3:** Render stills: `taskpolicy -c utility yt motion render channels/story/dot/showcase/motion.json --still --at <start, middle, end of each move>`. Look at every still against `dot-canonical.png`. Fix what is off.
- [ ] **Step 4:** Render the draft (1280x720). Look at a contact sheet.
- [ ] **Step 5:** Show the owner the stills and the draft. Expected: the owner's verdict. Notes go back to Tasks 4 to 6.
- [ ] **Step 6:** Commit: `Dot showcase: 60 to 90 s of the rig's moves`.

### Task 8: Docs

**Files:**
- Create: `docs/how-to/animate-dot.md`
- Modify: `docs/how-to/render-motion-graphics.md` (add Dot to the scene list)
- Modify: `channels/story/dot/CHARACTER.md` (point to the scene)

- [ ] **Step 1:** Write the how-to: the props, every move with its options, how to add a move (a new `MOVES` entry, its test, an owner-approved sheet for any new shape), and the rule: never redraw or generate Dot.
- [ ] **Step 2:** Run the full suite: `YT_TEST_JOBS=6 taskpolicy -c utility npm test`. Expected: all pass.
- [ ] **Step 3:** Commit: `Docs: animate Dot`.
