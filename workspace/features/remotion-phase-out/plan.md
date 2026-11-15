# Remotion phase-out, part A: helpers move, shared stage, Card, Lines and Quote. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Scope:** part A only (spec stages 1 and 2, up to and including the owner's stage sheet); stages 3 to 7 get a second plan after the owner's yes, because the shared stage's API is decided here.

**Goal:** Move the pure helpers out of `tools/motion/src/`, build the HyperFrames shared stage (fonts, look, palette check, kit), port Card, Lines and Quote with reveal-time parity, and stop at the stage sheet for the owner.

**Architecture:** Pure helpers live in `tools/motion/lib/` and serve both engines. The shared stage in `tools/motion/hf/_shared/` builds plain HTML in node (positions from the same geometry helpers as Remotion, start times written as `data-*` attributes), and one browser script turns those attributes into GSAP tweens. Parity tests measure the real Remotion scene in node and the HyperFrames page's attributes, frame by frame.

**Tech Stack:** Node ESM, `node:test`, HyperFrames 0.9.40, GSAP 3.13.0, esbuild 0.28.1, React 19 server render (test probe only), ffmpeg, fontTools in the user's Python (one-off font measurement).

**Spec:** `workspace/features/remotion-phase-out/spec.md`. Inventory: `2026-11-13-remotion-phase-out-inventory.md` in the owner's reports folder. Channel rules: `AGENTS.md`, "Look and sound".

## Global Constraints

Copied from the spec's Constraints section:
- The pinned versions stay: hyperframes 0.9.40, gsap 3.13.0, three 0.186.0, postprocessing 6.39.6, n8ao 2.0.2, esbuild 0.28.1. No new runtime dependencies.
- The HyperFrames guard, telemetry env and render-only calls from stage 1 stay as they are.
- Each stage keeps `npm test` green, and Remotion shots keep working until stage 7.
- No heavy job while OBS records. Renders refuse while OBS records, as today.
- Text in code, docs and commits uses plain words, no em-dashes, and never the vendor word. No attribution lines.
- Nothing in nes-rebuild, the owner's Resolve project or `sample/` is touched, except the stage 6 re-render of `sample/motion.json` through `yt motion render`.

For this plan: every task ends with `npm test` green and one commit (commits are pre-approved in this repo, pushes are not). Renders go through `tools/motion/render.mjs` only. If `tools/motion/node_modules` is missing, run `npm ci --prefix tools/motion` once (the lockfile, no new packages).

## Review Focus

1. Text outside the embedded fonts (the full upstream fonts; an emoji or a rare symbol) in a Card, Lines or Quote shot: the HyperFrames render stops before drawing, naming the shot, the prop path and the character. Never a silent system-font glyph. (Tasks 3, 8, 9, 10.)
2. A config whose `look.motion.font` or `mono` puts a system face first, or a shot with its own partial `theme`: the system face stops the render with a sentence naming the key and the embedded faces; a partial theme is merged over `look.motion` and never loses colours or faces. (Tasks 3, 4.)
3. Text with HTML characters (`<`, `&`, quotes, apostrophes) in a heading, a line, a quote or `who`: shown as typed, same word count, same reveal frames as Remotion. (Tasks 6, 8, 10.)
4. The same shot at draft (1280x720), 1080p and final (3840x2160): the same design-box HTML, only the scale differs. (Tasks 6, 8.)
5. Voice word times that only partly match the text (a word not heard, a repeated word, punctuation, a word at 0): every word reveals on the same frame as on Remotion. (Tasks 7, 9, 10.)

---

## Decisions this plan makes

The spec left these to the builder, or the code forced them:
- **Where the helpers go.** The nine helpers go to `tools/motion/lib/<name>.mjs`; the five kit files go to `tools/motion/lib/kit/<name>.mjs`. Their own relative imports keep working at the new depth (`lib/kit/timing.mjs` still reaches `tools/core/lib/reading.mjs` by `../../../core/lib/reading.mjs`).
- **`ease.mjs` is not pure today.** It imports `Easing` and `interpolate` from `remotion`. Task 2 rewrites it with plain maths, checked against Remotion's curves.
- **Render keys in stage 1.** Every Remotion key (all ten compositions, video and still, draft and final) changes its `code` part: the scenes' import paths change (Task 1) and `ease.mjs` is rewritten (Task 2). Props, media, profile and version parts do not change. HyperFrames keys do not change in stage 1. Proof of no behaviour change: identical esbuild bundles per composition before and after Task 1, and Task 2's curve parity test.
- **Render keys in stage 2.** Every Remotion key changes once more (the theme prop gains `light`, `glow`, `shadow` and the font stacks change), with the same picture. `IntoTheScreen` and `TestCard` keys change because `hf/_shared/` changes, with the same picture.
- **Fonts and Remotion.** `look.motion.font` defaults to `Inter, -apple-system, 'Helvetica Neue', Arial, sans-serif` and `mono` to `'JetBrains Mono', Menlo, monospace`. HyperFrames draws only the first family and refuses one that is not embedded. Remotion, which has no embedded fonts, falls through to today's system face (Inter is not installed here), so its picture stays the same.
- **Width ratios.** `layout.mjs` gains `FONT_RATIO`, measured once from the embedded faces; HyperFrames scenes pass it to `stack` and `fitSize`. `RATIO` stays for Remotion's system faces until stage 7 folds the two. So the sheet shows today's Remotion wraps next to the new ones.
- **A HyperFrames shot's own theme** is merged over `look.motion` in `shotProps`, so the HyperFrames look never needs fallback colours of its own (which the palette check would refuse). Remotion shots keep today's behaviour.
- **Not ported in part A:** Wire, Mark, the transitions and exit moves. Only KitPreview (retired in stage 6) uses Wire, Mark and the transitions; exits belong to Doodle and Focus (part B). The Remotion `Enter`'s directional motion blur is not ported: on Card's 24 px rise it stays under 1 px.
- **Reveal parity is measured by frame.** A word is visible on the first frame whose fade is past `VISIBLE = 0.002`. Remotion is measured by server-rendering the real `.tsx` at every frame; HyperFrames by the `data-at` the page schedules from, with a unit test that the page schedules exactly those times.
- **The look upgrade values** (light direction, layer shades, shadow sizes, glow size and strength) live in `DEPTH` in `hf/_shared/look.mjs`; their colours live in the new `look.motion` keys in `config/defaults.json`. The builder sets them in Task 6 and may tune them in Task 11; the owner judges them on the sheet.

## File map

Stage 1:
- `tools/motion/lib/{backdrop,heading,standin,popMotion,deck,layout,quoteMarks,notesText,loop}.mjs` (moved from `src/`)
- `tools/motion/lib/kit/{tokens,ease,timing,transition-math,colors}.mjs` (moved from `src/kit/`; `ease.mjs` rewritten)

Stage 2 (new unless marked):
- `tools/motion/hf/_shared/fonts/` (two woff2, two licence texts, `fonts.json`) and `fonts.mjs`: embedded faces
- `tools/motion/hf/_shared/look.mjs`: the look on HyperFrames, `DEPTH`
- `tools/motion/hf/_shared/kit.mjs`: page, words, heading, surface, entrances (node side)
- `tools/motion/hf/_shared/kit-browser.mjs`: the one browser script that schedules tweens from attributes
- `tools/motion/hf/_shared/stage.mjs` (modified): no colour literals, a `backdrop` option
- `tools/motion/lib/palette.mjs`: the palette check
- `tools/motion/hf/{Card,Lines,Quote}/scene.mjs`: the three ported scenes
- `tools/motion/lib/props.mjs`, `lib/shots.mjs`, `lib/cache.mjs`, `lib/layout.mjs`, `config/defaults.json` (modified)
- `tools/motion/test/helpers/reveal-parity.mjs`: the parity probe (test-only, not matched by the test glob)

---

### Task 1: Move the pure helpers to `tools/motion/lib`

**Files:**
- Move with `git mv`: `tools/motion/src/{backdrop,heading,standin,popMotion,deck,layout,quoteMarks,notesText,loop}.mjs` to `tools/motion/lib/`; `tools/motion/src/kit/{tokens,ease,timing,transition-math,colors}.mjs` to `tools/motion/lib/kit/`
- Modify imports in Remotion code: `src/{Card,Deck,Doodle,Focus,Lines,Notes,Picture,Quote,StandIn}.tsx`, `src/{parts,sceneKit}.tsx` (`./x.mjs` to `../lib/x.mjs`); `src/kit/{kit.tsx,transitions.tsx,index.ts}` (`./x.mjs` to `../../lib/kit/x.mjs`)
- Modify imports elsewhere: `tools/motion/render.mjs:37`; `tools/motion/lib/props.mjs:5-7` (now `./quoteMarks.mjs`, `./notesText.mjs`, `./standin.mjs`); `tools/motion/lib/shots.mjs:8` (`./kit/tokens.mjs`); `tools/roughcut/focus.mjs:21`, `tools/roughcut/preview.mjs:29`, `tools/roughcut/lib/slate.mjs:10`, `tools/roughcut/lib/qa-height.mjs:8`, `tools/roughcut/lib/qa-heading.mjs:5`, `tools/roughcut/lib/qa-standin.mjs:3`, `tools/roughcut/lib/lint.mjs:8`, `tools/roughcut/lib/qa-words.mjs:10`, `tools/storyboard/lib/frames.mjs:18`
- Modify test imports: `tools/motion/test/{scene-parts,kit,standin,times,backdrop}.test.mjs`; `tools/roughcut/test/{qa-backdrop-height,qa-heading,focus,card-height}.test.mjs` (including the dynamic `import()` at `qa-heading.test.mjs:56-57` and `focus.test.mjs:382`)
- Modify path mentions: header comment of `tools/motion/lib/cache.mjs` (a scene's code is its file plus what it imports from `src/` and `lib/`); comments in `tools/roughcut/lib/{qa-heading,qa-height,focus}.mjs`; `docs/how-to/make-a-motion-scene.md:29`, `docs/how-to/design-a-motion-shot.md:45`, `docs/how-to/add-focus-moves.md:63`; `skills/motion-craft/SKILL.md:16-20`, `skills/motion-craft/numbers.md:3`. Old feature specs under `workspace/features/` stay as written.
- Test: `tools/motion/test/scenes.test.mjs`, `tools/motion/test/cache.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: every moved module keeps its exports, at `tools/motion/lib/<name>.mjs` and `tools/motion/lib/kit/<name>.mjs`. Later tasks import from there only.

- [ ] **Step 1: Record the before state.** In the session scratchpad write `bundle-hashes.mjs`: for each of `Card, Lines, Quote, Picture, Doodle, Deck, Notes, StandIn, Focus, KitPreview`, take `sceneFile(srcDir, comp)` from `lib/cache.mjs` as the entry, bundle it with esbuild `{ bundle: true, minify: true, format: 'esm', write: false, legalComments: 'none', external: ['react', 'react-dom', 'remotion', '@remotion/*'] }` and print `{ comp: sha256 }`. Save its output as `before.json`. Save `node tools/motion/render.mjs sample/motion.json --keys` as `keys-before.json` (keys only, renders nothing).

- [ ] **Step 2: Write the failing test** in `tools/motion/test/scenes.test.mjs`:

```js
test('src/ holds only Remotion code: no .mjs helper is left in src/ or src/kit/', () => {
  assert.deepEqual(files(src).filter(f => f.endsWith('.mjs')), [])
})
```

And the guard in `tools/motion/test/cache.test.mjs` (passes before and after; it pins the key rule the move relies on):

```js
test('scene code: a helper the scene imports from outside src/ counts in its key', () => {
  // temp tree: src/A.tsx imports '../lib/h.mjs'; editing h.mjs changes sceneHash(src, 'A')
})
```

- [ ] **Step 3: Run** `npm test -- tools/motion/test/scenes.test.mjs`. Expected: FAIL, listing the 14 `.mjs` files.

- [ ] **Step 4: Move and rewire.** `git mv` each file, then fix every import in the Files list. Check none is left: `grep -rnE "src/(kit/)?(backdrop|heading|standin|popMotion|deck|layout|quoteMarks|notesText|loop|tokens|ease|timing|transition-math|colors)\.mjs" tools hooks skills docs` prints nothing.

- [ ] **Step 5: Run** `npm test -- tools/motion/test tools/roughcut/test tools/storyboard/test`. Expected: PASS, with the helper tests' only diff being import lines (`git diff -U0 -- '*.test.mjs' | grep '^[-+][^-+]' | grep -v import` prints nothing).

- [ ] **Step 6: Prove no behaviour change.** Run `bundle-hashes.mjs` again into `after.json`. Expected: identical to `before.json` for all ten compositions. If one differs, diff the two bundles and stop with the diff in the report. Run `--keys` into `keys-after.json`: every Remotion key differs (the `code` part, moved paths), as the Decisions section says.

- [ ] **Step 7: Run** `npm test`. Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add -A tools/motion tools/roughcut tools/storyboard docs skills
git commit -m "Move the pure motion helpers from src/ to lib/" -m "Every Remotion render key changes its code part because the scenes import the helpers from new paths. The esbuild bundle of each composition is byte-identical before and after."
```

### Task 2: Easing without Remotion

**Files:**
- Modify: `tools/motion/lib/kit/ease.mjs`
- Create: `tools/motion/test/ease.test.mjs`
- Modify: `tools/motion/test/scenes.test.mjs`

**Interfaces:**
- Consumes: Task 1's `lib/kit/ease.mjs`.
- Produces: `clamp01`, `ramp`, `lerp(t, a, b, from, to)`, `EASE`, `mv(t, at, dur, ease = 'out')` with unchanged signatures and no import; new export `cubicBezier(x1, y1, x2, y2): (x: number) => number`.

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/ease.test.mjs` (the comparison imports `remotion` from `tools/motion/node_modules`; it goes away with Remotion in stage 7):

```js
test('every EASE curve matches the Remotion curve it replaces at 1001 points', () => {
  // inOut: Easing.inOut(Easing.cubic), out: Easing.out(Easing.cubic), wipe: Easing.in(Easing.poly(2.2)),
  // slide (0.15,0,0.25,1), draw (0.3,0.3,0.2,1), fan (0.35,0.5,0.55,1), dolly (0.25,0.5,0.35,1): Easing.bezier
  // polynomials within 1e-12, beziers within 1e-6, linear exact
})
test('lerp matches interpolate with both sides clamped', () => { /* 200 random t, a < b, within 1e-12 */ })
```

In `scenes.test.mjs`:

```js
test('nothing in tools/motion/lib imports remotion, react or a .tsx file', () => { /* scan lib/**/*.mjs import specifiers */ })
```

- [ ] **Step 2: Run** `npm test -- tools/motion/test/ease.test.mjs tools/motion/test/scenes.test.mjs`. Expected: the purity test FAILS on `lib/kit/ease.mjs`.

- [ ] **Step 3: Rewrite `lib/kit/ease.mjs`.** Polynomial curves as plain maths (`in(f) = f`, `out(f) = t => 1 - f(1 - t)`, `inOut(f) = t => t < 0.5 ? f(2t) / 2 : 1 - f(2(1 - t)) / 2`). `cubicBezier` written from the published bezier-easing method (Newton-Raphson on a sample table, binary subdivision fallback), not copied from Remotion's source. `lerp` clamps on both sides.

- [ ] **Step 4: Run** `npm test -- tools/motion/test`. Expected: PASS (`kit.test.mjs` unchanged and green).

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/motion/lib/kit/ease.mjs tools/motion/test/ease.test.mjs tools/motion/test/scenes.test.mjs
git commit -m "Write the easing curves without Remotion, so lib/ serves both engines" -m "Every Remotion render key changes its code part once more. The curves match Remotion's to 1e-6."
```

### Task 3: Embedded fonts

**Files:**
- Create: `tools/motion/hf/_shared/fonts/Inter.woff2` (the full variable font `InterVariable.woff2` from the latest official `rsms/inter` GitHub release) and `tools/motion/hf/_shared/fonts/JetBrainsMono.woff2` (the full variable `JetBrainsMono[wght].woff2` from the latest official `JetBrains/JetBrainsMono` GitHub release). Download each release archive into a new empty folder, extract there, copy only the woff2. Ruling (lead, 2026-11-13): not the nes-rebuild Latin-1 subsets, so arrows, Cyrillic and other common text draw and old lists need no edit; the glyph check below still stops on anything the full fonts lack (emoji).
- Create: `tools/motion/hf/_shared/fonts/OFL-Inter.txt`, `OFL-JetBrainsMono.txt` (the licence text from each upstream repo, `rsms/inter` `LICENSE.txt` and `JetBrains/JetBrainsMono` `OFL.txt`, at the tag matching the font's version where one exists; download into a new empty folder first)
- Create: `tools/motion/hf/_shared/fonts/fonts.json`, `tools/motion/hf/_shared/fonts.mjs`
- Modify: `tools/motion/lib/layout.mjs` (add `FONT_RATIO`), `config/defaults.json` (`look.motion.font`, `look.motion.mono`)
- Modify: `docs/how-to/render-motion-graphics.md` (a short "Fonts on HyperFrames" section: the two faces, the licence files, the font stack rule, what the faces do not cover)
- Test: `tools/motion/test/hf-fonts.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces, in `hf/_shared/fonts.mjs`:
  - `FACES: Face[]`, where `Face = { family, file, weight: [min, max], version, copyright, licence, licenceUrl, source, sha256, covers: [first, last][], ratio, ratioWeight }`
  - `faceOf(stack: string, key: 'font' | 'mono'): Face`, throws `Error` with the sentence below
  - `fontFiles(): Record<string, Buffer>` keyed `fonts/Inter.woff2`, `fonts/JetBrainsMono.woff2`
  - `fontCss(): string` (one `@font-face` a face, `font-weight: <min> <max>`, `font-display: block`, `src: url(./fonts/<file>)`)
  - `missingGlyphs(text: string, face: Face): string[]` (each missing character once, in order; whitespace ignored)
- Produces, in `lib/layout.mjs`: `FONT_RATIO = { sans, mono }`.

What `fonts.json` holds is measured once with fontTools (`python3`, user site, 4.63), never typed by hand: `version` and `copyright` from the name table (whatever the downloaded release files say), `weight` from the `wght` axis (Inter 100 to 900, JetBrains Mono 400 to 800), `covers` from `getBestCmap()` as code point ranges, and `ratio`: the mean advance in em of the characters of `ratioSample` at `ratioWeight` (Inter at 600, the weight Card and Lines use; JetBrains Mono at 400), instanced with `fontTools.varLib.instancer`, rounded to 3 decimals. `ratioSample` is `"The quick brown fox jumps over the lazy dog, and 24 more tests passed."`. `source` names the release URL, its tag and the download date.

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/hf-fonts.test.mjs`:

```js
test('every embedded face is listed with its sha256, licence file and source, and nothing else is in fonts/', () => {
  // sha256 of each woff2 equals face.sha256; licence file includes 'SIL OPEN FONT LICENSE' and face.copyright
})
test('faceOf takes the first family of a stack and refuses one that is not embedded', () => {
  assert.equal(faceOf("Inter, -apple-system, sans-serif", 'font').family, 'Inter')
  assert.equal(faceOf("'JetBrains Mono', Menlo, monospace", 'mono').family, 'JetBrains Mono')
  assert.throws(() => faceOf('Georgia, serif', 'font'), { message: 'look.motion.font is "Georgia, serif": a HyperFrames shot draws only the embedded faces (Inter, JetBrains Mono). Put one of them first.' })
})
test('the default stacks start with the embedded faces and keep the old system faces after them', () => {
  assert.equal(config.look.motion.font, "Inter, -apple-system, 'Helvetica Neue', Arial, sans-serif")
  assert.equal(config.look.motion.mono, "'JetBrains Mono', Menlo, monospace")
})
test('missingGlyphs lists what a face does not draw', () => {
  assert.deepEqual(missingGlyphs('ship it 🚀', inter), ['🚀'])
  assert.deepEqual(missingGlyphs('Café, “quoted” × 2 at 15:04 → Привет', inter), [])
})
test('fontCss declares each face from its file with its weight range and font-display block', () => {})
test('FONT_RATIO is the ratio measured from the embedded faces, and mono is wider than sans', () => {})
test('a font file under _shared counts in a HyperFrames key', () => { /* temp hfDir, change one byte of fonts/x.woff2, hfSceneHash changes */ })
```

- [ ] **Step 2: Run** `npm test -- tools/motion/test/hf-fonts.test.mjs`. Expected: FAIL (`fonts.mjs` not found).

- [ ] **Step 3: Copy the fonts, fetch the licences, measure and write `fonts.json`.** Implement `fonts.mjs` (reads `fonts.json` through `new URL('./fonts/fonts.json', import.meta.url)`), add `FONT_RATIO` to `layout.mjs` with the measured values, change the two config defaults, write the doc section.

- [ ] **Step 4: Run** `npm test -- tools/motion/test`. Expected: PASS.

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/motion/hf/_shared/fonts tools/motion/hf/_shared/fonts.mjs tools/motion/lib/layout.mjs config/defaults.json docs/how-to/render-motion-graphics.md tools/motion/test/hf-fonts.test.mjs
git commit -m "Embed Inter and JetBrains Mono for HyperFrames shots, with their OFL licences" -m "Copied from nes-rebuild tools/hyperframes/fonts. The font stacks keep today's system faces after the embedded ones, so Remotion draws what it drew."
```

### Task 4: The look on HyperFrames

**Files:**
- Create: `tools/motion/hf/_shared/look.mjs`
- Modify: `config/defaults.json` (`look.motion.light: "#ffffff"`, `look.motion.glow: "#ffffff"`, `look.motion.shadow: "#000000"`: today's highlight and shadow colours as starting values)
- Modify: `tools/motion/lib/shots.mjs` (a HyperFrames shot's own `theme` is deep-merged over `config.look.motion`; a Remotion shot keeps `shot.props.theme ?? config.look.motion`)
- Modify: `tools/motion/hf/_shared/stage.mjs` (no colour literal: the `backdropCss` fallbacks come from `lib/backdrop.mjs` `DEFAULT_BACKDROP`, and `html,body` take the backdrop's edge colour; new option `page(ctx, { ..., backdrop })`, a CSS background that replaces the root's)
- Modify: `tools/motion/hf/TestCard/scene.mjs` (its colour comes from `lookOf(ctx.look)`, no literal fallback)
- Test: `tools/motion/test/hf-look.test.mjs`, `tools/motion/test/times.test.mjs`

**Interfaces:**
- Consumes: `faceOf`, `FACES` (Task 3); `backdropOf` (`lib/backdrop.mjs`).
- Produces, in `hf/_shared/look.mjs`:
  - `lookProblems(look: object): string[]`: a missing `colors.*` or `highlight.*` key, a `light`, `glow` or `shadow` that is not `#rrggbb` (`look.motion.glow "red": a colour like #1a1b1e`), and `faceOf`'s sentence for `font` and `mono`
  - `lookOf(look: object): Look`, throws `Error(lookProblems(look).join('; '))`. `Look` is the look with `backdrop` resolved by `backdropOf`, plus `face: Face` and `monoFace: Face`
  - `cssVars(look: Look): string`: one `:root{...}` rule with `--c-<key>` per `colors` key, `--h-<key>` per `highlight` key, `--light`, `--glow`, `--shadow`, `--edge`, every value taken from the look
  - `DEPTH`: the frozen look-upgrade numbers, read only inside `_shared/`
- Produces, in `hf/_shared/stage.mjs`: `page(ctx, { head, css, body, script, backdrop })`.

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/hf-look.test.mjs`:

```js
test('lookOf on the config look gives Inter, JetBrains Mono, the backdrop and the three new colours', () => {})
test('lookProblems names a missing colour, a bad light, glow or shadow, and a face that is not embedded', () => {})
test('cssVars writes only values from the look', () => {
  // for the config look: includes '--c-ink:#ece6da', '--h-quote:#f2b33d', '--shadow:#000000'
})
test('page keeps the IntoTheScreen backdrop for a config look, and the page behind the root is the edge colour', () => {
  // root style includes 'radial-gradient(ellipse at 50% 45%, #26272b 0%, #151618 100%)'; html,body background #151618
})
test('page({ backdrop }) replaces the root background', () => {})
```

In `times.test.mjs`:

```js
test('shotProps: a HyperFrames shot with a partial theme gets it merged over look.motion; a Remotion shot keeps its theme as given', () => {
  // hf: theme { colors: { ink: '#ffffff' } } gives config look with colors.ink '#ffffff' and every other key; remotion: the partial object as is
})
```

- [ ] **Step 2: Run** `npm test -- tools/motion/test/hf-look.test.mjs tools/motion/test/times.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement** `look.mjs` (with a first `DEPTH`: light from the top left as today, three soft shadow layers, a faint glow; the builder's values), the config keys, the `shotProps` merge, the `stage.mjs` and `TestCard` changes.

- [ ] **Step 4: Run** `npm test -- tools/motion/test`. Expected: PASS, `into-the-screen.test.mjs` and `render-hf.test.mjs` included.

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/motion/hf/_shared/look.mjs tools/motion/hf/_shared/stage.mjs tools/motion/hf/TestCard/scene.mjs tools/motion/lib/shots.mjs config/defaults.json tools/motion/test/hf-look.test.mjs tools/motion/test/times.test.mjs
git commit -m "Give HyperFrames shots the config look, with light, glow and shadow colours"
```

### Task 5: The palette check

**Files:**
- Create: `tools/motion/lib/palette.mjs`
- Modify: `docs/how-to/make-a-motion-scene.md` (one paragraph: HyperFrames scene code takes colours from the look; the check and its exempt list)
- Test: `tools/motion/test/palette.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `PALETTE_EXEMPT = Object.freeze(['IntoTheScreen/', '_shared/three-stage.js'])` (paths relative to the hf folder; `IntoTheScreen` and its 3D stage, per the spec's non-goals)
  - `colourLiterals(text: string): { line: number, literal: string }[]`: `#` plus 3, 4, 6 or 8 hex digits not followed by a word character and not preceded by `&`; `rgb(`, `rgba(`, `hsl(`, `hsla(` whose first argument starts with a digit or a dot. Lines whose trimmed text starts with `//`, `*` or `/*` are skipped.
  - `paletteProblems(hfDir: string, exempt = PALETTE_EXEMPT): string[]`: every `.mjs`, `.js`, `.html` and `.css` file under `hfDir` (hidden files and exempt paths skipped), one sentence a literal: `<rel>:<line> <literal>: take colours from the look (hf/_shared/look.mjs), never a literal`

Scope: everything under `tools/motion/hf/` except the exempt list, so every scene ported later is checked without a list to update. An id that reads as hex (`#face`) is flagged; rename it.

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/palette.test.mjs`:

```js
test('the HyperFrames scenes and the shared stage write no colour literal', () => {
  assert.deepEqual(paletteProblems(realHfDir), [])
})
test('the exempt list is IntoTheScreen and its 3D stage, nothing else', () => {
  assert.deepEqual([...PALETTE_EXEMPT], ['IntoTheScreen/', '_shared/three-stage.js'])
})
test('colourLiterals finds hex, rgb, rgba, hsl and hsla literals', () => {
  // '#f00', '#ff0000', '#ff000080', 'rgb(1, 2, 3)', 'rgba(0,0,0,.5)', 'hsl(0 0% 0%)' each found with its line
})
test('an id selector, an HTML entity, a comment and a computed rgba are not literals', () => {
  assert.deepEqual(colourLiterals("#root{}\n'&#39;'\n// #ff0000\n`rgba(${r}, ${g}, ${b}, ${a})`"), [])
})
test('a stray literal in a scene folder fails with its file, line and the fix', () => {
  // temp hf dir Foo/scene.mjs, line 2 holds '#123456'
  // -> ['Foo/scene.mjs:2 #123456: take colours from the look (hf/_shared/look.mjs), never a literal']
})
```

- [ ] **Step 2: Run** `npm test -- tools/motion/test/palette.test.mjs`. Expected: FAIL (`palette.mjs` not found).

- [ ] **Step 3: Implement** `palette.mjs` and the doc paragraph.

- [ ] **Step 4: Run** `npm test -- tools/motion/test/palette.test.mjs`. Expected: PASS (the real hf folder is clean after Task 4).

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/motion/lib/palette.mjs tools/motion/test/palette.test.mjs docs/how-to/make-a-motion-scene.md
git commit -m "Fail the tests on a colour literal in HyperFrames scene code"
```

### Task 6: The shared stage kit

**Files:**
- Create: `tools/motion/hf/_shared/kit.mjs`, `tools/motion/hf/_shared/kit-browser.mjs`
- Modify: `tools/motion/lib/cache.mjs` (split the file list out of `hfSceneHash` as `hfSceneFiles`)
- Test: `tools/motion/test/hf-kit.test.mjs`

**Interfaces:**
- Consumes: `lookOf`, `cssVars`, `DEPTH` (Task 4); `fontFiles`, `fontCss` (Task 3); `page`, `vendor`, `esc` (`stage.mjs`); `backdropOf`, `backdropCss`, `edgeCss`, `gridStyle` (`lib/backdrop.mjs`); `HEADING`, `headingBox` (`lib/heading.mjs`); `EASE` (`lib/kit/ease.mjs`); `grainStep`, `driftScale` (`lib/kit/timing.mjs`); `driftRate`, `mergeTokens` (`lib/kit/tokens.mjs`).
- Produces, in `hf/_shared/kit.mjs`:
  - `DESIGN = { w: 1920, h: 1080 }`
  - `kitFiles(): Promise<Record<string, Buffer>>`: `vendor()`, `fontFiles()`, and `vendor/yt-kit.js` (an esbuild IIFE bundle of `kit-browser.mjs`, once a process, like `three.mjs`). `kit.mjs` names `kit-browser.mjs` through `new URL('./kit-browser.mjs', import.meta.url)`, so the render key follows its imports into `lib/`.
  - `kitPage(ctx, { tokens, body, css = '', script = '' }): string`: `page()` with `fontCss()`, `cssVars(look)`, the lib backdrop (same CSS as Remotion's `Backdrop`, grid included), `#design` (1920 x 1080, placed at the frame centre and scaled by `s = min(w / 1920, h / 1080)` about its centre, as the Remotion `Stage`), `#grain` when `tokens.grain > 0`, the design box drift only when `driftRate(tokens) > 0` (the Remotion formula), `font-family` set to the look's face only, a `buildReady` promise that loads both faces and throws when `document.fonts.check` fails, then `YtKit.schedule(tl, root, TOKENS, { fps, seconds })` and the scene's `script`. Throws `lookOf`'s sentence.
  - `wordsHtml(text: string, { at = 0, starts, step = 0.07 } = {}): string`: one `<span class="w" data-at="s">word</span>` a word, text escaped, `s = starts?.[i] ?? at + i * step` (the Remotion `Words` rule)
  - `headingHtml(heading?: string, { at = 0.1 } = {}): string`: `''` for no heading or a blank one; else the Remotion `Heading` (top `HEADING.top`, `HEADING.size`, uppercase, tracked, centred between 160 and 1760, a label entrance with `dy` 10, words at `at`, step 0.05)
  - `surfaceHtml(box: { x, y, w, h }, { level = 2, radius = 20, hero = false, enter } = {}): string`: one element at exactly the box, depth by shading only (layered gradients from one light direction, an edge highlight, soft shadows in `--shadow`); `hero` adds the faint glow in `--glow` behind it; `enter` takes the options of `enterAttrs` and adds its attributes
  - `enterAttrs({ kind = 'card', at, dx = 0, dy = 30, scale = 1 }): string`: `data-enter`, `data-at`, `data-dx`, `data-dy`, `data-scale`
  - The attribute contract `kit-browser.mjs` reads: `.w[data-at]` (word reveal), `[data-enter]` (entrance), `[data-fade-at]` (opacity only, linear over `text.opacitySec`), `[data-show-at]` (visible from that time, a step), `[data-dim-at]` (opacity to `tokens.dim`, linear over 0.3 s), `[data-lit-at]` with `data-lit="--h-quote"` (colour switch to that variable at `lit-at + 1e-6`, so it fires on the first frame after, like Remotion's `lit > 0`)
- Produces, in `hf/_shared/kit-browser.mjs`: `schedule(tl, root, tokens, { fps, seconds }): void`, and `window.YtKit = { schedule }` when a `window` exists. A word: opacity 0 to 1 linear over `text.opacitySec`; blur `text.blur` to 0 over `text.blurSec`; tracking `text.trackEm` to 0 over `text.trackSec` on `EASE.out` with the `marginRight` compensation; rise `text.rise` to 0 over 0.3 s on `EASE.out`. An entrance: opacity over `fade[kind]`, move and scale over `dur[kind]` on the kind's curve (tile out, label out, card inOut, big dolly, strip slide, layout fan), soft blur `soft[kind]` clearing over `fade[kind] * 1.15`. Grain: one `set` every 2 frames with `grainStep`. GSAP takes the `EASE` functions as its `ease`.
- Produces, in `lib/cache.mjs`: `hfSceneFiles(hfDir: string, scene: string): string[]` (absolute paths, sorted); `hfSceneHash` hashes exactly these.

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/hf-kit.test.mjs` (`schedule` runs in node against a fake `tl` that records `fromTo`, `to` and `set` calls, and a fake root whose `querySelectorAll` returns elements with `dataset`):

```js
test('kitPage writes the frame size, fps and length, and scales the design box to fit', () => {
  // 1280x720 -> scale(0.6666666666666666); 1920x1080 -> scale(1); 3840x2160 -> scale(2)
})
test('every font-family in the page is an embedded face', () => {})
test('kitPage stops with the look sentence for a system face', () => {})
test('wordsHtml: one span per word with its start, escaped, stepping where no start is given', () => {
  // wordsHtml('a <b> & "c"', { at: 1, step: 0.5 }) -> 4 spans, data-at 1, 1.5, 2, 2.5, texts 'a', '&lt;b&gt;', '&amp;', '&quot;c&quot;'
})
test('headingHtml is empty for no heading or a blank one, and sits at HEADING.top in HEADING.size', () => {})
test('surfaceHtml keeps the box: left, top, width and height are the box, and no transform moves it', () => {
  // hero adds a glow layer, a plain surface has none
})
test('schedule: a word fades in at its data-at over text.opacitySec, linear, and clears blur, tracking and rise', () => {})
test('schedule: an entrance uses its kind duration, fade, soft blur and curve', () => {
  // card: dur.card 0.57, fade.card 0.27, soft.card 7, ease === EASE.inOut
})
test('schedule: a dim goes to tokens.dim over 0.3 s; a lit colour switches at lit-at + 1e-6; a show is a step', () => {})
test('a hold stays still: after the last reveal only grain steps are scheduled, and nothing drifts with the default tokens', () => {})
test('grain steps every 2 frames by grainStep, and nothing is drawn at grain 0', () => {})
```

- [ ] **Step 2: Run** `npm test -- tools/motion/test/hf-kit.test.mjs`. Expected: FAIL (`kit.mjs` not found).

- [ ] **Step 3: Implement** `kit.mjs`, `kit-browser.mjs` and `hfSceneFiles`. Set the `DEPTH` values and look colours you want the owner to see.

- [ ] **Step 4: Run** `npm test -- tools/motion/test`. Expected: PASS (`render-hf.test.mjs` hash tests unchanged and green).

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/motion/hf/_shared/kit.mjs tools/motion/hf/_shared/kit-browser.mjs tools/motion/hf/_shared/look.mjs tools/motion/lib/cache.mjs tools/motion/test/hf-kit.test.mjs
git commit -m "Build the HyperFrames shared stage: page, words, heading, surface and entrances"
```

### Task 7: The reveal-parity probe

**Files:**
- Create: `tools/motion/test/helpers/reveal-parity.mjs`
- Test: `tools/motion/test/reveal-parity.test.mjs`

**Interfaces:**
- Consumes: `tokensFromConfig` (`lib/kit/tokens.mjs`), `loadConfig` (`tools/core/lib/project.mjs`), esbuild, `react`, `react-dom/server`, `remotion` (all installed).
- Produces:
  - `VISIBLE = 0.002`
  - `firstVisibleFrame(at: number, fps: number, fadeSec: number): number`: the smallest whole `f >= 0` with `(f / fps - at) / fadeSec > VISIBLE`
  - `sceneProps(props: object, { fps = 30, seconds }): object`: props plus `tokens` (`tokensFromConfig(config.motion)`), `theme` (`config.look.motion`), `format` (1920 x 1080 at `fps`) and `seconds`
  - `remotionReveals(comp: 'Card' | 'Lines' | 'Quote', props: object, { fps, seconds }): Promise<{ words: { text: string, frame: number }[], litFrame: number | null }>`: esbuild bundles `src/<comp>.tsx` for node once a process, with `remotion` swapped for a stub that re-exports the real package and overrides `useCurrentFrame` and `useVideoConfig` from a global; `renderToStaticMarkup` at every frame; a word is a leaf `display:inline-block` span, in page order; its frame is the first whose own opacity is over `VISIBLE`; `litFrame` is the first frame a highlighted word carries a colour
  - `hfReveals(html: string, { fps, tokens }): { words: { text, frame }[], litFrame: number | null }`: reads `.w[data-at]` spans in page order (text unescaped) with `firstVisibleFrame(at, fps, tokens.text.opacitySec)`, and the first `data-lit-at` as `litFrame = smallest f with f / fps > litAt`

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/reveal-parity.test.mjs`:

```js
test('firstVisibleFrame is the first frame whose fade is past VISIBLE', () => {
  assert.equal(firstVisibleFrame(0.1, 30, 0.3), 4)
  assert.equal(firstVisibleFrame(0.25 - 0.15, 30, 0.3), 4)
  assert.equal(firstVisibleFrame(0, 30, 0.3), 1)
})
test('the probe reads a Remotion Lines line with its own at', async () => {
  const r = await remotionReveals('Lines', sceneProps({ lines: [{ text: 'Two words', at: 1 }] }, { seconds: 2 }), { fps: 30, seconds: 2 })
  assert.deepEqual(r.words.map(w => [w.text, w.frame]), [['Two', 31], ['words', 32]])
})
test('the probe reads when a Remotion Quote lights its phrase', async () => {
  // { text: 'one two', who: 'A', source: 's', highlight: ['two'], wps: 4 }: words [['one', 13], ['two', 20]], litFrame 29
})
test('hfReveals reads data-at words and the lit time the same way', () => {})
```

- [ ] **Step 2: Run** `npm test -- tools/motion/test/reveal-parity.test.mjs`. Expected: FAIL (helper not found).

- [ ] **Step 3: Implement** `reveal-parity.mjs`. Temp bundles go in `os.tmpdir()` and are removed at exit.

- [ ] **Step 4: Run** `npm test -- tools/motion/test/reveal-parity.test.mjs`. Expected: PASS.

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/motion/test/helpers/reveal-parity.mjs tools/motion/test/reveal-parity.test.mjs
git commit -m "Measure Remotion reveal frames in node, for the HyperFrames parity tests"
```

### Task 8: Card on HyperFrames

**Files:**
- Create: `tools/motion/hf/Card/scene.mjs`
- Modify: `tools/motion/lib/props.mjs` (`HF_CHECKS.Card`, `glyphProblems`)
- Test: `tools/motion/test/hf-card.test.mjs`, `tools/motion/test/hf-scenes-render.test.mjs` (new)

**Interfaces:**
- Consumes: `kitPage`, `kitFiles`, `wordsHtml`, `headingHtml`, `surfaceHtml`, `enterAttrs` (Task 6); `contentArea` (`lib/heading.mjs`); `stack`, `FONT_RATIO` (`lib/layout.mjs`); `faceOf`, `missingGlyphs` (Task 3); `remotionReveals`, `hfReveals`, `sceneProps` (Task 7); `hfSceneFiles` (Task 6).
- Produces:
  - `hf/Card/scene.mjs`: `build(props, ctx): Promise<{ files }>` and `revealPlan(props, tokens): { words: { text: string, at: number }[] }` (heading words, then each line's words; `build` writes exactly these as `data-at`)
  - `lib/props.mjs`: `glyphProblems(props: object, texts: [where: string, text: string, key: 'font' | 'mono'][]): string[]`, sentence `lines[1].text has "🚀", which Inter does not draw: use another character`; a stack that is not embedded gives `faceOf`'s sentence once. `HF_CHECKS.Card`: `lines` is a list of one or more, each with `text`, `at` a number when given, `tone` one of `ink, dim, match, fail, accent` when given, `heading` text when given, then `glyphProblems`. Remotion `CHECKS` stays without a Card entry, so no old list stops rendering.

The Card copies `src/Card.tsx` one to one: the card at `{ x: 160, y: area.y0, w: 1600, h: area.h }` (radius 28, level 2, the hero glow, a card entrance at 0.05 with `dy` 24 and scale 0.97); the lines `class="line"` at left `card.x + 80`, width `card.w - 160`, top and font size from `stack(texts, { w: card.w - 160, h: card.h - 160, margin: 0, grow: true, ratio: FONT_RATIO.sans })` moved down by `card.y + 80`, line height 1.25, weight 600, colour `var(--c-<tone ?? 'ink'>)`; words at `l.at ?? 0.25 + i * step` (step 0.8 by default), 0.06 apart.

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/hf-card.test.mjs`:

```js
test('HF_CHECKS.Card: a good Card has no problems; no lines, a line with no text, a bad at or an unknown tone is named', () => {})
test('HF_CHECKS.Card: a character the embedded face does not draw stops the shot with its path', () => {
  // lines[1].text 'ship it 🚀' and heading '🎮 Start' each give the glyph sentence
})
test('Card on HyperFrames reveals every word on the frame the Remotion Card does', async () => {
  // cases: the sample/motion.json Card props; a heading and 3 lines with step 0.5; a line with at 1.234 at 60 fps
  // assert.deepEqual(hfReveals(html, ...).words, (await remotionReveals('Card', props, ...)).words)
})
test('Card places the card and each line where contentArea and stack put them, with and without a heading', () => {})
test('Card text with <, & and quotes is shown as typed and keeps its reveal frames', async () => {})
test('Card at 1280x720 and 3840x2160 gives the same design box, only the scale differs', async () => {})
test('the Card key covers the fonts, the browser kit and the lib helpers it reaches', () => {
  // hfSceneFiles(realHfDir, 'Card') includes _shared/fonts/Inter.woff2, _shared/kit-browser.mjs, lib/kit/ease.mjs, lib/layout.mjs
})
```

In `tools/motion/test/hf-scenes-render.test.mjs` (skipped when the engine is not ready, the same way `render-hf.test.mjs` skips):

```js
test('Card renders a still on HyperFrames from neutral props, and its text keeps off the frame edges', () => {
  // render.mjs main([list, '--still']) with engine 'hyperframes'; edge ink under 1% (the scenes-render.test.mjs measure)
})
```

- [ ] **Step 2: Run** `npm test -- tools/motion/test/hf-card.test.mjs`. Expected: FAIL (no Card scene).

- [ ] **Step 3: Implement** `hf/Card/scene.mjs`, `HF_CHECKS.Card` and `glyphProblems`.

- [ ] **Step 4: Run** `npm test -- tools/motion/test/hf-card.test.mjs tools/motion/test/hf-scenes-render.test.mjs tools/motion/test/palette.test.mjs`. Expected: PASS.

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/motion/hf/Card tools/motion/lib/props.mjs tools/motion/test/hf-card.test.mjs tools/motion/test/hf-scenes-render.test.mjs
git commit -m "Port Card to HyperFrames with the same props and reveal frames"
```

### Task 9: Lines on HyperFrames

**Files:**
- Create: `tools/motion/hf/Lines/scene.mjs`
- Modify: `tools/motion/lib/props.mjs` (`HF_CHECKS.Lines`)
- Test: `tools/motion/test/hf-lines.test.mjs`, `tools/motion/test/hf-scenes-render.test.mjs`

**Interfaces:**
- Consumes: as Task 8, plus `startsFor`, `onVoice` (`lib/kit/timing.mjs`), `glyphProblems` (Task 8).
- Produces: `hf/Lines/scene.mjs` `build(props, ctx)` and `revealPlan(props, tokens): { words }`; `HF_CHECKS.Lines`: runs `CHECKS.Lines` (the same function, so the same props pass and fail), then `glyphProblems` on the heading and each line.

The Lines copies `src/Lines.tsx`: lines at left 200, width 1520, top and size from `stack(texts, { w: 1520, h: area.h, margin: 0, grow: true, ratio: FONT_RATIO.sans })` moved down by `area.y0`; one `startsFor` pass through `times` for all lines in order; a line starts at `l.at`, else `onVoice(first heard word, tokens.stagger.voiceLead)`, else `0.25 + i * step`; its words take their own voice starts only when no `at` is set and every word was heard, else they step 0.06 from the line start.

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/hf-lines.test.mjs`:

```js
test('HF_CHECKS.Lines gives the same problems as CHECKS.Lines, plus missing glyphs', () => {})
test('Lines on HyperFrames reveals every word on the frame the Remotion Lines does', async () => {
  // cases: no times; every word heard; one word not heard; a repeated word ('go go go' with two heard);
  // punctuation ('Done.' heard as 'done'); a word heard at 0; a line with its own at; six lines; a heading
})
test('Lines places each line where contentArea and stack put them', () => {})
```

In `hf-scenes-render.test.mjs`: `test('Lines renders a still on HyperFrames from neutral props, and its text keeps off the frame edges', ...)`.

- [ ] **Step 2: Run** `npm test -- tools/motion/test/hf-lines.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement** the scene and the check.

- [ ] **Step 4: Run** `npm test -- tools/motion/test/hf-lines.test.mjs tools/motion/test/hf-scenes-render.test.mjs tools/motion/test/palette.test.mjs`. Expected: PASS.

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/motion/hf/Lines tools/motion/lib/props.mjs tools/motion/test/hf-lines.test.mjs tools/motion/test/hf-scenes-render.test.mjs
git commit -m "Port Lines to HyperFrames, on the voice word times like the Remotion scene"
```

### Task 10: Quote on HyperFrames

**Files:**
- Create: `tools/motion/hf/Quote/scene.mjs`
- Modify: `tools/motion/lib/props.mjs` (`HF_CHECKS.Quote`)
- Test: `tools/motion/test/hf-quote.test.mjs`, `tools/motion/test/hf-scenes-render.test.mjs`

**Interfaces:**
- Consumes: as Task 9, plus `fitSize` (`lib/layout.mjs`), `doneAt`, `markedWords` (`lib/quoteMarks.mjs`).
- Produces: `hf/Quote/scene.mjs` `build(props, ctx)` and `revealPlan(props, tokens): { words: { text, at }[], litAt: number }`; `HF_CHECKS.Quote`: runs `CHECKS.Quote`, then `glyphProblems` on `text` (with `mono` when `face` is `mono`), `who` (`font`) and `time` (`mono`).

The Quote copies `src/Quote.tsx`: a flex column at left 200, width 1520, full height, centred, gap 48; the `who` and `time` row (40 px, `who` in ink at 600, `time` in the mono face) with a label entrance at 0, `dy` 10; the words at `fitSize(text, { w: 1500, h: 760, max: 132, min: 40, lh: 1.35, ratio: FONT_RATIO[face] })`; word `i` starts at `onVoice(voice[i], lead)` when heard, else `0.4 + i / wps` (`wps` 6 by default); `litAt = max(doneAt(n, { start: 0.4, wps }), ...starts) + 0.3`. The open quote mark uses `data-fade-at` at the first word's start, the close mark `data-show-at` at the last word's start. A dimmed word is an outer span with `data-dim-at` around its reveal span, because two tweens on one opacity would fight. Marked words switch to `var(--c-<tone>)`, or `var(--h-quote)` with no tone, by `data-lit-at`.

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/hf-quote.test.mjs`:

```js
test('HF_CHECKS.Quote gives the same problems as CHECKS.Quote, plus missing glyphs in text, who and time', () => {})
test('Quote on HyperFrames reveals every word and lights its phrases on the frames the Remotion Quote does', async () => {
  // cases: no times at wps 6; wps 4; every word heard; one word not heard; a highlight that occurs twice;
  // face mono; text with <, & and quotes in text and who; assert words and litFrame both equal
})
test('Quote sets its size by fitSize with the embedded ratio of its face', () => {})
test('a dimmed word dims on its outer span and reveals on its inner one', () => {})
```

In `hf-scenes-render.test.mjs`: `test('Quote renders a still on HyperFrames from neutral props, and its text keeps off the frame edges', ...)`.

- [ ] **Step 2: Run** `npm test -- tools/motion/test/hf-quote.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement** the scene and the check.

- [ ] **Step 4: Run** `npm test -- tools/motion/test/hf-quote.test.mjs tools/motion/test/hf-scenes-render.test.mjs tools/motion/test/palette.test.mjs`. Expected: PASS.

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/motion/hf/Quote tools/motion/lib/props.mjs tools/motion/test/hf-quote.test.mjs tools/motion/test/hf-scenes-render.test.mjs
git commit -m "Port Quote to HyperFrames, with the lit phrases on the same frame"
```

### Task 11: Render the stage sheet and stop for the owner

**Files:**
- Write outside the repo only: `~/Movies/yt/_stage-sheet/` (create it). Nothing goes in `sample/` or anywhere in the repo.
- Read only: `sample/motion.json` (the Card's props), `~/Movies/yt/sample/focus/shots.json` and `~/Movies/yt/sample/focus/src/S02-96aaaa12.mp4` (the Focus shot and its clip).
- Modify, only if a look value is tuned: `tools/motion/hf/_shared/look.mjs` (`DEPTH`), `config/defaults.json` (`light`, `glow`, `shadow`); then the tests, then a commit.

**Interfaces:**
- Consumes: `render.mjs` (`--still`, `--final`, `--at`, `--only`, `--why`); `kitPage`, `kitFiles`, `headingHtml` (Task 6); `writeProject`, `renderProject` (`lib/hf.mjs`); `backdropOf`, `shotBox` (`lib/backdrop.mjs`); `contentArea` (`lib/heading.mjs`); `stack`, `rowsOf`, `RATIO`, `FONT_RATIO` (`lib/layout.mjs`).
- Produces: the sheet folder below, and a report to the lead.

The sheet folder, exactly:
- `cut.json`: `{ "fps": 30, "width": 1920, "height": 1080, "beats": [] }`, so `--final` renders at 1080p
- `motion.json`: `out: "renders"`, `cut: "cut.json"`, six shots, each pair with the same props:
  - `card-remotion` and `card-hf`: Card, `seconds` 3, `lines: [{ "text": "One page, one timer" }, { "text": "built by one agent", "tone": "dim" }]` (the props of `sample/motion.json`)
  - `lines-remotion` and `lines-hf`: Lines, `seconds` 4, `heading: "What happened"`, `lines: [{ "text": "Three tries" }, { "text": "Two failed", "tone": "fail" }, { "text": "One worked", "tone": "match" }]`
  - `quote-remotion` and `quote-hf`: Quote, `seconds` 5, `who: "Agent"`, `time: "15:04"`, `source: "a log"`, `text: "The fix is one line: check the length first."`, `highlight: ["one line"]`
  - the `-hf` shots carry `"engine": "hyperframes"`
- `renders/<name>.png`: the last frame of each of the six shots at 1920 x 1080
- `renders/card-hf.mp4`, `lines-hf.mp4`, `quote-hf.mp4`: the three HyperFrames shots at 1080p
- `focus/remotion@2.png`: the Remotion Focus still at 2 s, rendered from a copy of `~/Movies/yt/sample/focus/shots.json` with its `out` set to the `focus/` folder
- `focus/clip@2.png`: the source clip's frame at 2 s (`ffmpeg -ss 2`)
- `focus/illustration.png`: a HyperFrames stage frame at 1920 x 1080 with `focus/clip@2.png` placed at `shotBox(backdropOf(look.backdrop), 1920, 1080, clipW, clipH, contentArea(heading))` on the new stage, footage frame shading and glow around the picture, never over it; its own heading reads `Illustration: footage on the new stage`. Built by `focus/illustration.mjs` in this folder, which imports the repo's `kit.mjs` and `lib/hf.mjs` by absolute path and renders one still.
- `sheet.png`: four rows by two columns of 960 x 540 tiles (left: today on Remotion; right: the new stage on HyperFrames), each row under a 60 px label band drawn with `look.slateFont`: `Card`, `Lines`, `Quote`, and `Focus: illustration only, the real Focus port comes in stage 5`
- `preview.mp4`: `card-hf.mp4`, `lines-hf.mp4` and `quote-hf.mp4` back to back with hard cuts, 1920 x 1080 at 30 fps, 12 s, muted
- `notes.txt`: the props of each pair, the frame (the last one, and 2 s for Focus), the look colours and `DEPTH` values used, every line whose row count differs between `RATIO` and `FONT_RATIO` for these props (wrap points that move), and the line `Focus: illustration; the real Focus port comes in stage 5.`

- [ ] **Step 1: Write the lists.** Create the folder, `cut.json` and `motion.json` as above, and the Focus list copy.

- [ ] **Step 2: Render the stills.** `node tools/motion/render.mjs ~/Movies/yt/_stage-sheet/motion.json --still --final --why "stage sheet"`. It refuses while OBS records; if it does, stop and report that. Expected: six PNGs at 1920 x 1080 (`ffprobe`).

- [ ] **Step 3: Render the HyperFrames videos.** `node tools/motion/render.mjs ~/Movies/yt/_stage-sheet/motion.json --final --only card-hf,lines-hf,quote-hf --why "stage sheet"`. Expected: three mp4s, 1920 x 1080 at 30 fps, 90, 120 and 150 frames.

- [ ] **Step 4: Make the Focus pair.** Render the Remotion Focus still with `--still --at 2 --final`, take the clip frame, write and run `focus/illustration.mjs`. Expected: three PNGs at 1920 x 1080.

- [ ] **Step 5: Compose `sheet.png`, `preview.mp4` and `notes.txt`.** Expected: `ffprobe preview.mp4` gives 1920 x 1080, 30 fps, 12 s, no audio stream.

- [ ] **Step 6: Look at every pair yourself** (read the PNGs). Check: each HyperFrames element sits where its Remotion twin sits, except for moved wraps listed in `notes.txt`; nothing is clipped or touches the frame edge; the glow is faint and behind the hero only; the Focus illustration says "illustration" in its own heading. If a look value needs tuning, change `DEPTH` or the look colours, run `npm test`, commit (`git commit -m "Tune the shared stage look for the stage sheet"`), and render again with `--force`.

- [ ] **Step 7: Stop for the owner.** Report to the lead: the paths of `sheet.png`, the six stills, the Focus pair, `preview.mp4` and `notes.txt`; the look values used; the wrap changes; and that no other shot type is ported. The owner says yes, or gives notes. Record no approval yourself. Remotion stays meanwhile, and part B is planned only after the owner's yes.

---

# Part A2: the blue stage (spec stage 2b)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this part task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Task numbers go on from part A.

**Goal:** Put the look the owner picked on 2026-11-14 ("A blue stage") on the HyperFrames shared stage, so Card, Lines and Quote render on it with the same props and reveal times, then stop at one real-render sheet for the owner.

**Architecture:** The blue stage is one overlay, `look.motion.hf`, that `shotProps` merges over `look.motion` for HyperFrames shots only (then the shot's own `theme` on top, as today). Remotion never reads it, so Remotion shots look exactly as before until stage 7 folds the overlay into `look.motion`. Scenes keep reading CSS variables; the overlay changes their values and adds the serif face, the number colour and the stage-text colour. Lines and Quote get a card behind their text, so every coloured word sits on white.

**Tech Stack:** as part A. fontTools in the user's Python for the one-off measure of the two new font files.

**Spec:** `workspace/features/remotion-phase-out/spec.md` ("The shared stage", "Owner gate", stage 2b). The sketch the owner picked from: `~/Movies/yt/_stage-sheet/themes/` (`themes.html`, theme A; tokens in `notes.txt`). Channel rules: `AGENTS.md`, "Look and sound".

## Global Constraints

As part A, plus:
- Remotion output does not change: every Remotion render key stays byte-identical (test it, as Task 1 did).
- Reveal times do not change: the `hf-card`, `hf-lines` and `hf-quote` parity tests pass unedited.
- Colours come only from the look. The palette check stays green with no new exemption.

## Review Focus

1. A video.json or shot `theme` that overrides `look.motion.colors.ink` (written for the dark Remotion look): on HyperFrames the `hf` overlay wins over the config's `colors`, the shot's own `theme` still wins over the overlay, and a video-level `look.motion.colors` change reaches Remotion only. (Task 12.)
2. A Lines shot with one very long line or five lines, and a Quote at the 40 px floor: the card stays inside the frame with a 64 px margin and never overlaps the heading band. (Task 14.)
3. A Quote `highlight` phrase that wraps across two rows: every marked word is in the serif italic from its first frame, so no row reflows at the lit time. (Task 14.)
4. A Card or Lines line with `tone: "accent"` and a character outside Instrument Serif's coverage (Cyrillic, arrows): the render stops naming the shot, the prop path and the character, as part A does for Inter. (Tasks 13, 14.)
5. A config that sets `look.motion.hf` to `{}` or deletes it: HyperFrames shots render the part A dark look, with no error. (Task 12.)

## Decisions this part makes

- **One overlay, not new top-level keys.** `look.motion.hf` holds only what differs on HyperFrames. Stage 7 (delete Remotion) folds it into `look.motion` and drops the key; part B's plan carries that task.
- **Text sits on white, the stage holds headings.** On the blue stage, red and dim words lack contrast (the sketch notes say so). So Lines and Quote get a card behind their text, like Card. The only text straight on the stage is the heading (white, `--on-stage`). The cards are siblings behind the text, never ancestors, so the parity probe's ancestor-opacity product is unchanged.
- **The Lines card costs a little size.** Lines now stacks inside its card's inner box (the content area less the card padding), so sizes and wraps may shift a few px from Remotion. Positions still come from `contentArea` and `stack`. The sheet lists any wrap that moves.
- **The accent word is in the serif from its first frame.** Quote's marked words and a line with `tone: "accent"` are Instrument Serif italic from the start; at the lit time only the colour changes. A font switch at the lit time would reflow the text mid-shot.
- **Grain and drift stay as the tokens set them.** The sketch's grain is not ported in this part.

## Colours (`look.motion.hf` defaults, from the sketch's theme A)

- `colors`: `bg #1f45e0`, `panel #ffffff`, `line #c9d3f5`, `ink #0b1440`, `dim #5d6694`, `match #0f9a52`, `fail #e8333f`, `accent #2148f0`
- `highlight`: `fail #e8333f`, `point #ffd23a`, `pass #0f9a52`, `quote #2148f0`, `number #ffd23a`
- `onStage #ffffff` (words straight on the stage), `number #ffd23a`, `panelFade #eef2ff` (the card's bottom)
- `light #ffffff`, `glow #9fb6ff`, `shadow #061048`
- `backdrop`: `centre #1f45e0`, `edge #0b1a6b`, `lit #3d6dff`, `mid #1736c4` (the lit spot above centre, then the sketch's four stops)
- `serif`: `"'Instrument Serif', Georgia, serif"`

### Task 12: The `hf` overlay

**Files:**
- Modify: `config/defaults.json` (`look.motion.hf` as listed above, without `serif`, which Task 13 adds)
- Modify: `tools/motion/lib/shots.mjs` (HyperFrames: `mergeDeep(mergeDeep(lookWithoutHf, look.motion.hf ?? {}), shot.props.theme ?? {})`; Remotion unchanged)
- Modify: `tools/motion/hf/_shared/look.mjs` (`lookProblems` checks `onStage`, `number` and `panelFade` as `#rrggbb` when present; `cssVars` also writes `--on-stage`, `--num` and `--panel-fade`, falling back to `colors.ink`, `highlight.number` and `colors.panel` when they are absent)
- Modify: `tools/motion/hf/_shared/stage.mjs` (`backdropCss`: with `lit` and `mid`, `radial-gradient(ellipse at 50% <cy>%, <lit> 0%, <centre> 30%, <mid> 62%, <edge> 100%)`; without them, today's two-stop gradient)
- Modify: `tools/motion/hf/_shared/kit.mjs` (`surfaceHtml`'s background ends in `linear-gradient(180deg, var(--c-panel), var(--panel-fade))` instead of `var(--c-panel)`; `headingHtml` colour `var(--on-stage)`)
- Test: `tools/motion/test/hf-look.test.mjs`, `tools/motion/test/times.test.mjs`

**Interfaces:**
- Produces: CSS variables `--on-stage`, `--num` and `--panel-fade` beside part A's `--c-*`, `--h-*`, `--light`, `--glow`, `--shadow` and `--edge`. `lookOf` returns the merged look; no scene reads an `hf` key.

- [ ] **Step 1: Write the failing tests**

```js
test('a HyperFrames shot gets look.motion.hf over look.motion, then its own theme on top', () => {
  // config look: the hf shot's theme.colors.ink === '#0b1440'; with theme { colors: { ink: '#000000' } } it is '#000000'
  // the merged look has no `hf` key
})
test('a Remotion shot never sees look.motion.hf', () => {
  // the remotion shot's theme.colors.ink === '#ece6da'
})
test('without look.motion.hf a HyperFrames shot gets the part A look', () => {
  // hf: {} and hf deleted: colors.ink '#ece6da', no error
})
test('cssVars writes --on-stage, --num and --panel-fade, with fallbacks when the overlay is absent', () => {
  // config: '--on-stage:#ffffff', '--num:#ffd23a', '--panel-fade:#eef2ff'
  // without hf: '--on-stage:#ece6da', '--num:#f2b33d', '--panel-fade:#26263a'
})
test('lookProblems names an onStage, number or panelFade that is not #rrggbb', () => {})
test('the blue backdrop has four stops; a look without lit and mid keeps the two-stop gradient', () => {
  // 'radial-gradient(ellipse at 50% 45%, #3d6dff 0%, #1f45e0 30%, #1736c4 62%, #0b1a6b 100%)'
})
test('Remotion render keys are unchanged by the overlay', () => {
  // the render key of the sample Card on Remotion equals its value on main before this task (pin the string)
})
```

- [ ] **Step 2: Run** `npm test -- tools/motion/test/hf-look.test.mjs tools/motion/test/times.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the overlay, the merge, the three variables, the backdrop and the two kit changes.
- [ ] **Step 4: Run** `npm test`. Expected: PASS, the palette check included.
- [ ] **Step 5: Commit** `git commit -m "HyperFrames shots take the blue stage overlay (look.motion.hf); Remotion keeps its look"`

### Task 13: Instrument Serif and the accent

**Files:**
- Create: `tools/motion/hf/_shared/fonts/InstrumentSerif-Regular.woff2`, `InstrumentSerif-Italic.woff2` and `OFL-InstrumentSerif.txt`, from github.com/Instrument/instrument-serif at commit `65c0ef225f386a3c7e87570a4aa9cc0262c2fd81`, folder `fonts/webfonts/`. Check each sha256 against the copies in `~/Movies/yt/_stage-sheet/themes/fonts/`.
- Modify: `tools/motion/hf/_shared/fonts/fonts.json` (the two faces, measured with fontTools like the others; a new `style` field, `"normal"` or `"italic"`, on every face)
- Modify: `tools/motion/hf/_shared/fonts.mjs` (`fontCss` writes each face's own `font-style`; `faceOf(stack, key, style = 'normal')` matches family and style)
- Modify: `tools/motion/hf/_shared/look.mjs` (`lookProblems` checks `serif` with `faceOf(l.serif, 'serif', 'italic')` when present; `lookOf` adds `serifFace`; `cssVars` writes `--serif`)
- Modify: `tools/motion/hf/_shared/kit.mjs` (two rules in every kit page: `.accent{font-family:var(--serif);font-style:italic;font-weight:400;color:var(--c-accent)}` and `.serif{font-family:var(--serif);font-style:italic;font-weight:400}`)
- Modify: `config/defaults.json` (`look.motion.hf.serif`)
- Test: the part A font test file, `hf-look.test.mjs`

**Interfaces:**
- Produces: `faceOf(stack: string, key: string, style?: 'normal' | 'italic'): Face`; `Face.style`; `Look.serifFace: Face | undefined`; the classes `.accent` and `.serif` in every kit page; `--serif`.

- [ ] **Step 1: Write the failing tests**

```js
test('FACES has Instrument Serif in normal and italic, each with its licence, sha256 and measured ratio', () => {})
test('fontCss writes font-style italic for the italic face and normal for the rest', () => {})
test('faceOf finds the italic serif, and names the embedded faces when the style is missing', () => {})
test('missingGlyphs on the serif face names a character it does not draw', () => {
  // take one from a gap in its `covers`
})
test('cssVars writes --serif for the config look; a look with no serif writes none', () => {})
test('a kit page carries the .accent and .serif rules and ships the two serif files', () => {})
```

- [ ] **Step 2: Run** the two test files. Expected: FAIL.
- [ ] **Step 3: Implement.** Measure with fontTools the way part A measured Inter (name table, cmap ranges, mean advance of `RATIO_SAMPLE`).
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Embed Instrument Serif and add the accent style to the shared stage"`

### Task 14: Card, Lines and Quote on the blue stage

**Files:**
- Modify: `tools/motion/hf/Card/scene.mjs` (a line with `tone: "accent"` gets `class="line accent"` and no inline colour; its glyphs are checked against `serifFace`)
- Modify: `tools/motion/hf/Lines/scene.mjs` (a card behind the text: `surfaceHtml(card, { level: 2, radius: 28, hero: true, enter: { kind: 'card', at: 0.05, dy: 24, scale: 0.97 } })` with `card = { x: LEFT - PAD, y: area.y0, w: WIDTH + 2 * PAD, h: area.h }` and `PAD = 64`; the lines stack in `{ w: WIDTH, h: area.h - 2 * PAD }` and start `PAD` below the card top; `tone: "accent"` as in Card)
- Modify: `tools/motion/hf/Quote/scene.mjs` (a card behind the column, sized in node: rows from `rowsOf(text, size, TEXT_W, ratio)`, height `rows * size * 1.35 + 40 * 1.2 + 48 + 2 * PAD`, centred on y 540, x from `LEFT - PAD` to `LEFT + WIDTH + PAD`, entering at 0; marked words get `class="w serif"`; the quote marks stay `--c-dim`)
- Test: `tools/motion/test/hf-card.test.mjs`, `hf-lines.test.mjs`, `hf-quote.test.mjs`

**Interfaces:**
- Consumes: Task 12's variables; Task 13's `.accent`, `.serif` and `serifFace`.

- [ ] **Step 1: Write the failing tests**

```js
test('Card: an accent line is in the serif and takes no inline colour', () => {})
test('Lines: one card behind all lines, inside the frame with 64 px to spare, below the heading band', () => {
  // 1 line, 3 lines, 5 lines and one 120-character line: the card within x 64..1856, y area.y0..1016; every line box inside it
})
test('Quote: the card holds the column with PAD all round and stays inside the frame at 132 px and at the 40 px floor', () => {})
test('Quote: every marked word carries the serif class from its first frame; data-lit still switches to --h-quote', () => {
  // highlight ["one line"] wrapped over two rows: both words have class serif
})
test('the card is a sibling of the text, never an ancestor', () => {
  // Lines and Quote: no .w element has a .surface ancestor
})
```

- [ ] **Step 2: Run** the three test files. Expected: the new tests FAIL, the parity tests PASS.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS, with the parity tests unedited.
- [ ] **Step 5: Commit** `git commit -m "Card, Lines and Quote on the blue stage, with cards behind Lines and Quote"`

### Task 15: Render the blue-stage sheet and stop for the owner

**Files:**
- Write outside the repo only: `~/Movies/yt/_stage-sheet/blue/`. Reuse the part A Remotion stills in `~/Movies/yt/_stage-sheet/renders/`; do not re-render them.
- Read only: `~/Movies/yt/_stage-sheet/motion.json` (the props).
- Modify, only if a look value is tuned: `DEPTH` or `look.motion.hf`; then the tests, then a commit.

The folder, exactly:
- `motion.json`: the three `-hf` shots of the part A list, `out: "renders"`, `cut: "../cut.json"`
- `renders/<name>.png` (the last frame, 1920 x 1080) and `renders/<name>.mp4` (1080p) for `card-hf`, `lines-hf` and `quote-hf`
- `sheet.png`: three rows by two columns of 960 x 540 tiles, today on Remotion on the left (`../renders/*-remotion.png`), the blue stage on the right; row labels in a 60 px band drawn with `look.slateFont`: `Card`, `Lines`, `Quote`
- `preview.mp4`: the three mp4s back to back with hard cuts, 1920 x 1080, 30 fps, 12 s, muted
- `notes.txt`: the overlay values and `DEPTH` used, the fonts, and any wrap or size that moved against Remotion

- [ ] **Step 1:** Run `yt rec status`. If OBS records, stop and report.
- [ ] **Step 2:** Render with `node tools/motion/render.mjs ~/Movies/yt/_stage-sheet/blue/motion.json --still --final --why "blue stage sheet"`, then again without `--still`. Expected: three PNGs and three mp4s at 1920 x 1080 (`ffprobe`), with 90, 120 and 150 frames.
- [ ] **Step 3:** Compose `sheet.png`, `preview.mp4` and `notes.txt`.
- [ ] **Step 4: Look at every tile yourself**, next to `~/Movies/yt/_stage-sheet/themes/A/`. Check: the same feel as the sketch (blue gradient, white cards with navy shadow, yellow only for numbers, the accent in the serif); nothing clipped or touching the frame edge; every word readable. Tune `DEPTH` or the overlay if needed, test, commit, and render again with `--force`.
- [ ] **Step 5: Stop for the owner.** Report the paths, the values used and the wraps that moved. Record no approval yourself. Stage 3 starts only after the owner's yes.

---

# Part A3: the 06 stage

The owner dropped the blue stage for the "06 Test run" look as ep1 shipped it (2026-11-15). Part A2's mechanism stays: the `look.motion.hf` overlay, `--on-stage`, `--num`, the font metadata and the palette check. Its blue values, the gradient stops, the card fade and the serif default are replaced. Spec: "The shared stage" and stage 2b.

## Global Constraints

As part A2, plus:
- Reference only, never edited: nes-rebuild `tools/hyperframes/palette.mjs`, `fonts/`, `pieces/`.
- Card, Lines and Quote keep their props, layout and reveal times. The parity tests stay unedited.
- Remotion render keys stay as they are: the overlay and the new keys never reach a Remotion shot.
- No em-dashes in anything written.

## Decisions this part makes

- **Flat means keys off, not keys deleted.** `light`, `glow` and `shadow` are `null` in the `hf` defaults (a colour written #rrggbb still turns them on). With them off, a surface is a flat fill, with no rim, no sheen, no shadow, no glow; the heading has no text shadow.
- **New optional colour keys:** `colors.muted` (labels and units, falls back to `dim`), `colors.panelHi` (the second layer, falls back to `panel`), `owner` (the owner's mark, `--owner`). The backdrop is `centre` equal to `edge`, so every stop is the same colour. `lit` and `mid` go.
- **Grain is a token, so it is set where tokens are made.** `hf.grain` (0 in the defaults) replaces the tokens' grain for a HyperFrames kit shot that has no tokens of its own. Remotion keeps 0.02.
- **One face at 112.5% width.** In the hf look `font` and `mono` are Martian Mono. The page sets `font-stretch:112.5%` on the root. Line text is 500, names and the who row 700, the accent line is colour only.
- **Ratios are measured, not guessed.** `FONT_RATIO` gets Martian Mono's ratio at width 112.5% from fontTools (variable instance), and the HF scenes pick the ratio from the look's face. Remotion keeps `RATIO`.

## Colours (`look.motion.hf` defaults)

`colors`: `bg #101010`, `panel #1a1a1a`, `panelHi #222222`, `line #2a2a2a`, `ink #f2f2f2`, `muted #8c8c8c`, `dim #4a4a4a`, `match #00cc66`, `fail #ff3b30`, `accent #3ad6ff`. `highlight`: `fail #ff3b30`, `point #3ad6ff`, `pass #00cc66`, `quote #3ad6ff`, `number #ffd60a`. `onStage #f2f2f2`, `number #ffd60a`, `owner #ffffff`. `backdrop`: `centre #101010`, `edge #101010`. `light`, `glow`, `shadow` null. `grain` 0. `font` and `mono`: Martian Mono.

### Task 16: The 06 values and the flat surface

**Files:** `config/defaults.json`, `tools/motion/lib/shots.mjs` (grain), `tools/motion/hf/_shared/{look,kit,stage}.mjs`, scenes (pass `look` to `surfaceHtml` and `headingHtml`), tests `hf-look`, `hf-kit`, `times`, `hf-card`, `hf-lines`, `hf-quote`.

- [ ] **Step 1: failing tests.** The hf defaults are the 06 values and the `why` note names 06. `lookOf` takes `light`, `glow`, `shadow` as null. `cssVars` writes `--c-muted`, `--c-panel-hi` (with fallbacks) and `--owner`, and no `--light`, `--glow`, `--shadow` for null. A surface given a look with no light, glow and shadow has no rim, sheen, shadow or glow; its background is the panel colour; layer 2 is `--c-panel-hi`. The heading has no text shadow. A HyperFrames kit shot's tokens have grain 0, a Remotion shot's 0.02.
- [ ] **Step 2:** run them, watch them fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test`, fix the tests that pin blue values.
- [ ] **Step 5: commit** `The 06 colours and a flat surface on the shared stage`

### Task 17: Martian Mono

**Files:** `tools/motion/hf/_shared/fonts/{MartianMono-VF.ttf,OFL-MartianMono.txt,fonts.json}`, `look.mjs`, `kit.mjs`, `config/defaults.json`, tests `hf-fonts`, `hf-look`, `hf-kit`, scene tests.

- [ ] **Step 1: failing tests.** FACES has Martian Mono 1.000 with its licence, sha256, wght 100-800, wdth 75-112.5. The hf defaults draw with it. The page sets `font-stretch:112.5%` and weights 400, 500 and 700 only. Without a serif an accent line and Quote highlight words are the accent colour in the same face and size. Inter and JetBrains Mono still load.
- [ ] **Step 2-3:** run, implement (copy the files from nes-rebuild, measure with fontTools, add the `stretch` field).
- [ ] **Step 4:** `npm test`. **Step 5: commit** `Embed Martian Mono and make it the face of the 06 look`

### Task 18: Width ratios for Martian Mono

**Files:** `tools/motion/lib/layout.mjs`, the three scenes, `fonts.json`, tests `layout`, scene tests.

- [ ] **Step 1: failing tests.** The ratio in fonts.json for Martian Mono equals the measured mean advance at 112.5%. A line that fitted at the Inter ratio and no longer fits shrinks or wraps. No row of Card, Lines or Quote is wider than its box in the browser.
- [ ] **Step 2-4:** measure, wire, run `npm test`. **Step 5: commit** `Measure the width ratios for Martian Mono at 112.5%`

### Task 19: Black-frame check and the 06 sheet

**Files:** a black-frame test under `tools/roughcut/test/`, possibly `config/defaults.json` (`qa.pixels.blackPix`); outside the repo `~/Movies/yt/_stage-sheet/06/`.

- [ ] **Step 1: failing test.** A plain #101010 frame is not black; a #000000 frame still is.
- [ ] **Step 2-3:** adjust only if the test says so, with a ledger ruling.
- [ ] **Step 4:** `yt rec status` (OBS must not record), render Card, Lines and Quote (still and mp4), compose `sheet.png`, `preview.mp4` and `notes.txt` (every wrap that moved). **Step 5: commit** any config change, report.

---

# Part B: stage 3, Picture, Doodle, Deck, Notes and StandIn on the 06 stage

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the lead chose inline execution). Steps use checkbox syntax. Task numbers go on from part A3.

**Goal:** Port the five remaining designed shot types to HyperFrames on the shared 06 stage, each copied one to one from its Remotion scene (props, layout, reveal order and times), with its `HF_CHECKS` entry, then render one check sheet.

**Architecture:** Same as parts A to A3. A scene builds plain HTML in node with every start time as a `data-*` attribute; `kit-browser.mjs` turns them into GSAP tweens. Task 20 adds the three generic hooks the five scenes need (`data-tween`, `data-frames`, a clip canvas) and the frame-pixel layer, so no scene writes its own browser script. Parity is measured per frame: the real Remotion scene is server-rendered at every frame, the HyperFrames page is run through real GSAP on fake elements, and the numbers are compared.

**Spec:** `workspace/features/remotion-phase-out/spec.md`, stage 3. Rules: `AGENTS.md`.

## Global Constraints

As part A3, plus:
- Props, layout, reveal order and times are copied. A copy that would change the look beyond the 06 stage (a new prop, a different layout) stops that type and goes in the ledger.
- Colours only from the look and tokens (palette check). Text in Martian Mono via the look, weights 400, 500, 700. No glow, vignette or grain in the defaults. Footage and pictures keep their own colours.
- No system font. Remotion is not deleted and the default engine does not flip.
- Parity tests for Card, Lines and Quote stay unedited.

## Review Focus

1. Text that no longer fits in Martian Mono (a Deck title, a StandIn caption, a Notes page, a heading): refused with a sentence naming the path, never drawn over a neighbour. (Tasks 21, 23, 24, 25.)
2. A picture that is not a PNG or is missing: the render stops naming the file, never a blank frame. (Tasks 20, 21.)
3. A frame size other than 1080p (draft 1280x720, final 4K, a non-16:9 cut): frame-pixel layers keep the Remotion geometry. (Task 21.)
4. A Deck with a video card, a card `at` closer than the 0.4 s move, or a clip shorter than the shot. (Task 23.)
5. A Doodle with no `hold`, `exit: "fade"`, or an unknown exit. (Task 22.)

## Decisions this part makes

- **Generic hooks, not per-scene scripts.** `data-tween` (a list of tweens or sets on one element), `data-frames` (the changed properties at given frames, set half a frame early like the grain), `canvas[data-clip]` (a muted clip drawn from frame PNGs on every `hf-seek`), and `kitPage({ layers })` (HTML in frame pixels under the design box, for a picture that fills any frame).
- **Flat surfaces.** A surface with no light, glow or shadow in the look is a flat fill. Picture's shadow and Doodle's drop shadow appear only when the look has a shadow colour.
- **Weights.** 06 embeds 400, 500, 700: Deck title 700 (was 800), other text 500 (was 600). Letter spacing of -0.02em on the Deck title is dropped (the width ratio is measured without it).
- **Secondary text** (a Deck card's `line`, a StandIn `line`) is muted, as the Card's dim line is.
- **Paper** (Notes sheets) keeps `look.motion.paper`; the look writes `--paper-*` variables. Documents are pictures, not stage.
- **No hand font.** No scene reads `look.motion.hand`, so nothing is embedded for it.
- **Sizes use `ratioOf(look, 'font')`**, not `RATIO`. Shared `lib/` helpers that Remotion scenes import are not edited, so Remotion render keys do not change.

### Task 20: Generic stage hooks

**Files:** `hf/_shared/kit-browser.mjs`, `hf/_shared/kit.mjs`, `hf/_shared/look.mjs`, `hf/_shared/clip.mjs`, tests `hf-kit.test.mjs`, `hf-look.test.mjs`, helper `test/helpers/hf-frames.mjs`.

**Interfaces:**
- Produces: `[data-tween]` JSON list of `{ at, dur, ease, from, to }` or `{ at, set }` (ease is an `EASE` name or `reveal`, the 0.16,1,0.3,1 curve); `[data-frames]` JSON list of `[frame, props]` (a `tl.set` at `(frame - 0.5) / fps`); `canvas[data-clip]` with `data-dir`, `data-start`, `data-count`, `data-fps`; `kitPage(ctx, { layers })`; `surfaceHtml(box, { inner, attrs, cls, accent, dashed, overflow, extraStyle })`; `lookOf(...).paper` and `--paper-sheet|ink|graphite|rule`; `pictureInfo(file)` in `clip.mjs`; test helper `hfFrames(html, { tokens, fps, seconds })` running real GSAP on fake elements.

- [ ] **Step 1: failing tests.** A tween list schedules `fromTo` and `set` calls with the right ease and times; a bad ease or bad JSON throws a sentence; frames schedule half a frame early and only changed props; `layers` land under `#design`; a kit page waits for every `<img>` decode and names a picture that fails; `paper` vars are written and a bad paper colour is named; `surfaceHtml` with `inner` and `accent`/`dashed` keeps the box.
- [ ] **Step 2:** run, watch fail. **Step 3:** implement. **Step 4:** `npm test -- tools/motion/test/hf-kit.test.mjs tools/motion/test/hf-look.test.mjs tools/motion/test/palette.test.mjs`. **Step 5:** commit.

### Task 21: Picture

**Files:** `hf/Picture/scene.mjs`, `lib/props.mjs` (`HF_CHECKS.Picture`), `test/helpers/reveal-parity.mjs` (all five comps, Img and video stubs, `remotionFrames`), tests `hf-picture.test.mjs`, `hf-scenes-render.test.mjs`.

**Interfaces:** `build(props, ctx)`, `revealPlan(props, tokens): { words, marks: [{ what: 'loop', at }] }`. `HF_CHECKS.Picture` runs `CHECKS.Picture`, then the heading rules and glyph check.

- [ ] **Step 1: failing tests.** Check parity with `CHECKS.Picture`, plus heading too long and missing glyph. Heading words reveal on the Remotion frames. Per frame, the push scale, the loop's first frame and its dash offsets equal Remotion's (cover, contain with a picture size, with a heading). Frame-pixel geometry at 1280x720, 1920x1080 and 3840x2160.
- [ ] **Step 2-4:** run, implement (image in a push wrapper in `layers`, loop as an SVG with `data-tween`, heading in the design box), run targeted tests. **Step 5:** commit.

### Task 22: Doodle

**Files:** `hf/Doodle/scene.mjs`, `lib/props.mjs`, tests `hf-doodle.test.mjs`, render test.

**Interfaces:** `build`, `revealPlan(props, tokens)` with marks `card` (at) and `exit` (start).

- [ ] **Step 1: failing tests.** Check parity plus heading rules. Heading words on the same frames. Per frame the card's fade, move, scale, the exit slide and the fade exit equal Remotion's, for hold set, hold left out, `exit: "fade"`, and an unknown exit (card stays). Without a look shadow the card has no drop shadow.
- [ ] **Step 2-4:** implement (fit wrapper, exit wrapper with `data-tween`, card with `data-enter`), test. **Step 5:** commit.

### Task 23: Deck

**Files:** `hf/Deck/scene.mjs`, `lib/props.mjs`, tests `hf-deck.test.mjs`, render test.

**Interfaces:** `build`, `revealPlan` (heading words, marks per card `at`), `deckFitProblems(props, look): string[]`.

- [ ] **Step 1: failing tests.** Check parity plus heading, glyphs, and a title or line that cannot fit at its smallest size (sentence with the path). Heading words on the same frames. Per frame every card's x, y, rotation, opacity and shade equal Remotion's, for explicit `at`, voice `times`, default step, and `at` closer than 0.4 s. The pulse starts on the Remotion frame. A video card starts at the Remotion `Sequence` frame.
- [ ] **Step 2-4:** implement (poses and pulse through `data-frames`, clip canvas), test. **Step 5:** commit.

### Task 24: Notes

**Files:** `hf/Notes/scene.mjs`, `lib/props.mjs`, tests `hf-notes.test.mjs`, render test.

**Interfaces:** `build`, `revealPlan` (heading words, marks per sheet `at`, `glowAt`), `notesFitProblems(props, look)`.

- [ ] **Step 1: failing tests.** Check parity plus a page that holds more rows in Martian Mono than the sheet (sentence with the path), glyphs. Per frame each sheet's tilt, slide, fade and the marker size, and the divider fade equal Remotion's, one sheet and two, with `glow`, with `cover` (the covered text draws transparent on the sheet colour).
- [ ] **Step 2-4:** implement, test. **Step 5:** commit.

### Task 25: StandIn

**Files:** `hf/StandIn/scene.mjs`, `lib/props.mjs`, tests `hf-standin.test.mjs`, render test.

**Interfaces:** `build`, `revealPlan` (heading words, caption words, line words), `standInFitProblems(props, look)`.

- [ ] **Step 1: failing tests.** Check parity (including the footage-ref refusal) plus heading length, glyphs, a caption that cannot fit its pane, a line too long. All words on the Remotion frames for 1 to 6 panes, with and without `line`. Per frame the bars, the sweep and the pane entrances equal Remotion's. The heading starts with `STAND-IN, illustration`.
- [ ] **Step 2-4:** implement, test. **Step 5:** commit.

### Task 26: Check sheet

Outside the repo only: `~/Movies/yt/_stage-sheet/06-stage3/`. Run `yt rec status` or the render guard first; if OBS records, skip and say so. Each type's Remotion still next to its HyperFrames still (same props, same frame), a 1080p `preview.mp4`, and `notes.txt` with every wrap or size that changed. Then `npm test` green and the ledger.

---

# Part C: stage 4, QA at full strength on HyperFrames shots

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the lead chose inline execution). Steps use checkbox syntax. Task numbers go on from part B.

**Goal:** `heading-overlap`, `card-row`, `late-element` and `one-stagger` judge a HyperFrames shot as they judge a Remotion shot; reveal times come from the HyperFrames scene's own timing; the glyph-outline lint reads HyperFrames sources; the reference strips are cut from HyperFrames renders; no `hf-props` note and no engine skip is left.

**Architecture:** Each of Card, Lines, Deck and Notes exports `itemTimes(props, tokens)`, the start of each of its items as the scene schedules it. `lib/hf-times.mjs` maps a composition to that function. `revealedItems` (qa-guards) uses it for a shot that says `engine: hyperframes`, so late-element, the text view and picture-sync (through `shotTexts`) all read the scene's own times. A shot view (`roughcut/lib/shot-view.mjs`) carries a HyperFrames shot's resolved `tokens`, `times` and look beside its props. Rules that read props directly (card-row, one-stagger) need nothing engine-specific and just stop skipping. heading-overlap measures the heading in the shot's face.

**Spec:** `workspace/features/remotion-phase-out/spec.md`, stage 4 and the anti-goal "a QA rule that catches a fault on a Remotion shot misses the same fault on the HyperFrames version". Rules: `AGENTS.md`.

## Global Constraints

As parts A to B, plus: Remotion QA keeps working unchanged (its tests are not edited). No new runtime dependency. For each rule enabled on HyperFrames, one test that a HyperFrames shot with the fault is caught and a clean one passes, mirroring the Remotion test.

## Review Focus

1. A HyperFrames Lines shot with voice `times`: late-element reads the voice start, not the 0.25 + i step Remotion's QA assumed. (Task 27.)
2. A Deck card pushed later by the "never earlier than the card before" rule: the QA time is the pushed time. (Task 27.)
3. A heading that wraps in Martian Mono when the props check was skipped: heading-overlap flags it (taller box). (Task 29.)
4. A cut with a Remotion and a HyperFrames shot of the same scene: each gets its own strip and its own timing. (Tasks 27, 31.)
5. An old waiver that names `hf-props`: not an error. (Task 32.)

## Decisions this part makes

- **Engine test.** A shot is HyperFrames when `shot.engine === 'hyperframes'`, as in render.mjs. One helper (`isHf` in qa-guards) says it; no rule skips on it.
- **Scene timing, not a copy of it.** The four scenes' schedules are the exported `itemTimes`; qa-guards does not repeat their defaults.
- **Strips are per engine.** HyperFrames strips live beside the old ones as `<scene>.hyperframes.json`; a Remotion shot keeps `<scene>.json`. The 06 stage is #101010 flat, so a Remotion strip would flag every HyperFrames shot. Stage 7 deletes the Remotion strips.
- **Glyph lint source.** A HyperFrames shot's lint reads `hfSceneFiles(hfDir, comp)` (scene plus `_shared`), the same files the render key hashes.

### Task 27: Scene timing and `revealedItems`

**Files:** `hf/{Card,Lines,Deck,Notes}/scene.mjs`, `lib/hf-times.mjs` (new), `roughcut/lib/qa-guards.mjs`, tests `motion/test/hf-times.test.mjs`, `roughcut/test/qa-guards.test.mjs`.

**Interfaces:** each scene: `itemTimes(props, tokens): number[]` (one start per item of `lines`, `lines`, `cards`, `pages`; for Deck the first card is 0). `hfItemTimes(composition, props, tokens): { key: 'lines' | 'cards' | 'pages', times: number[] } | null`. `revealedItems(shot, th)` for a shot with `engine: 'hyperframes'` takes its Card, Lines, Deck and Notes default times from `hfItemTimes(shot.composition, { ...shot.props, times: shot.times ?? shot.props.times }, shot.tokens)`.

- [ ] Failing tests: `itemTimes` equals the `marks`/`words` starts of `revealPlan` for the same props (Card with `step`, Lines with voice `times`, Deck with voice and overlapping `at`, Notes); a HyperFrames Lines shot with `times` gives the voice start in `revealedItems`; the same shot as Remotion gives 0.25 + i step; a HyperFrames Deck's pushed time is read.
- [ ] Implement, run `npm test -- tools/motion/test/hf-times.test.mjs tools/roughcut/test/qa-guards.test.mjs`, commit.

### Task 28: late-element, one-stagger, text view and picture-sync on HyperFrames

**Files:** `roughcut/lib/shot-view.mjs` (new), `roughcut/qa.mjs`, `audio/audio.mjs`, tests `roughcut/test/qa-gate.test.mjs`, `roughcut/test/qa-look.test.mjs`, `audio/test/picture-sync.test.mjs`.

**Interfaces:** `shotView(list, shot, { config, cut }): shot` is `{ ...shot, props: defaults + props }`, and for a HyperFrames shot also `tokens`, `times` and `look` from `shotProps`. qa.mjs's late-element loop, `staggerChecks`, `writeTextView` and audio.mjs's `shotsOf` use it. The `isHfShot` skip and the `hf-props` note are removed.

- [ ] Failing tests: the gate test that expected one `hf-props` note now expects late-element on the HyperFrames beat and no note; a HyperFrames Card with 7 equal-gap lines gets one-stagger like Remotion; `shotTexts` of a HyperFrames Lines shot with voice times puts each line at its voice start.
- [ ] Implement, run the three test files, commit.

### Task 29: heading-overlap with the real heading box, card-row

**Files:** `lib/heading.mjs` (`headingRows`), `roughcut/lib/qa-heading.mjs`, `roughcut/qa.mjs`, tests `roughcut/test/qa-heading.test.mjs`, `roughcut/test/qa-layout.test.mjs`, `roughcut/test/qa-gate.test.mjs`.

**Interfaces:** `headingRows(heading, look): number` (rows the uppercase heading takes across 1600 px in the look's face with 0.08 em tracking, at least 1). `checkHeadingOverlap(items, { layoutOf, look })`: for a HyperFrames shot the heading box is `rows` rows tall (`HEADING.line` high each) and the content boxes are the scene's: Card and Lines start at `max(contentArea.y0, 64)`; the others as Remotion. `look` for a shot is `shot.look` from the shot view, else the default face. card-row runs on every shot.

- [ ] Failing tests: HyperFrames Picture/Card/Lines/Deck/Notes/Doodle with a one-row heading pass; a heading of 120 characters in Martian Mono (two rows) overlaps and is flagged with its row count; a HyperFrames shot whose layout puts content on the heading is flagged like Remotion; card-row flags a HyperFrames Deck row that is off centre like Remotion; the gate flags a HyperFrames beat. Remotion tests unedited.
- [ ] Implement, remove `notHf`, run the three test files, commit.

### Task 30: Glyph-outline lint on HyperFrames sources

**Files:** `roughcut/qa.mjs` (motionChecks), `roughcut/lib/qa-glyphs.mjs` if the pattern needs the DOM forms, tests `roughcut/test/qa-glyphs.test.mjs`.

**Interfaces:** `lintOutlines(files)` is unchanged in signature. For a HyperFrames shot qa.mjs passes `hfSceneFiles(hfDir, comp)` instead of `closure(sceneFile(...))`.

- [ ] Failing tests: a temp HyperFrames scene folder with an outlined SVG `<text fill="none" stroke=...>` and no mask is reported; one with `mask=` is not; a `-webkit-text-stroke` on transparent fill in a scene `.mjs` string is reported; `lintOutlines` run on the real `hf/` tree finds nothing.
- [ ] Implement, run the file, commit.

### Task 31: Reference strips from HyperFrames renders

**Files:** `roughcut/lib/ref-strip.mjs` (`stripFile(scene, { engine })`), `roughcut/qa.mjs`, `skills/motion-craft/refs/<scene>.hyperframes.json|png` (new, from real renders), tests `roughcut/test/qa-look.test.mjs`.

- [ ] Failing tests: `stripFile('Lines', { engine: 'hyperframes' })` finds `lines.hyperframes.json`, the default finds `lines.json`; a HyperFrames strip of every strip scene is committed and valid; a HyperFrames shot that matches its strip is not flagged and one far from it is.
- [ ] Check no recording (`isRecording`), render the six scenes (Deck, Doodle, Lines, Notes, Picture, Quote) as 6 s draft stills of the same made-up props the old strips used, cut with `ref-strip.mjs`, set `source` to the HyperFrames render and today's commit. Run, commit.

### Task 32: Waivers, docs and sweep

**Files:** `roughcut/lib/qa-waivers.mjs`, `docs` and `skills/video-qa` mentions of `hf-props`, tests `roughcut/test/qa-waivers.test.mjs`, `roughcut/test/qa-rules-docs.test.mjs`.

- [ ] `hf-props` leaves the rule list and joins the retired names (a waiver naming it is ignored, not an error). `grep -rn "hf-props\|notHf\|isHfShot" tools docs skills` prints nothing outside the retired-name list and its test. `npm test` green. Commit.

# Part D: stage 5, Focus on HyperFrames

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the lead chose inline execution). Steps use checkbox syntax. Task numbers go on from part C.

**Goal:** `yt cut focus` and `yt cut beat` render Focus shots on HyperFrames, with the footage as a `<video>` in the page, frame-exact, at most twice the Remotion 4K render time, the same moves and timing as the Remotion Focus, and approvals and files that never mix the two engines.

**Architecture:** The Focus maths (camera, push-in, drift, spot boxes, underline draw, pane dim, covers, blurs, pop card) moves out of `src/Focus.tsx` into a pure `lib/focus-move.mjs` that answers "what is on screen at time t". `hf/Focus/scene.mjs` evaluates it at every frame in node and writes the changes as `data-frames` lists (as the Deck does), so each HyperFrames frame is the frame the Remotion scene computes. The clip is a muted `<video>` with `data-start`, `data-duration` and `data-playback-rate`; the engine decodes and injects its frames. The clip's sound is muxed after the render by ffmpeg (atempo for the rate), through an optional `sound` the scene returns. `focus.mjs` marks its shots `engine: hyperframes`, puts the engine in the render file name, and `cut-hash.mjs` puts a Focus engine marker in a footage beat's fingerprint.

**Tech Stack:** HyperFrames 0.9.40, GSAP 3.13.0, ffmpeg, node:test.

**Spec:** `workspace/features/remotion-phase-out/spec.md`, stage 5, "Focus approvals and files" and "Focus on the sheet".

## Spike (2026-11-15, before the plan)

- Footage: a synthetic 2560x1440 60 fps clip, 5 s, frame number burned in, bt709 tagged. Page: `<video>` in a camera div, 3840x2160 at 60 fps.
- Frame-exact: every one of 300 frames of the render matches its own source frame (mean abs difference 0.43 grey levels, the neighbours 2.9 or more). Stills from `hyperframes snapshot` at frames 0, 1, 37, 151, 299 also match their own frames. At `data-playback-rate` 0.5, render frame n shows source frame floor(n / 2).
- Colour: an untagged clip is read as bt709 by both engines (same values), ffmpeg reads it as bt601. Tests use a bt709 tagged clip.
- 4K time, same shot with a 0.7 s push-in: HyperFrames 9.1 s, Remotion 16.0 to 22.0 s (concurrency 6). Ratio about 0.5, the limit is 2.

## Global Constraints

As parts A to C, plus: no Remotion Focus file is written over; the Remotion Focus (`src/Focus.tsx`) and its tests are not edited until stage 7; a `fx` that worked before needs no edit.

## Review Focus

1. A beat with `speed` 0.5: render frame n shows clip frame floor(n / 2) and the sound is retimed to the same length. (Task 35.)
2. A private line under a blur box: the HyperFrames render really blurs the video under it (backdrop-filter over injected frames). (Task 35.)
3. A draft render: the third-size proxy clip and the 1/3 frame give the same layout as the final. (Tasks 34, 35.)
4. Two runs, one before and one after the change: the old Remotion file stays and Resolve keeps pointing at it; the new file has another name. (Task 36.)
5. A footage beat with no fx: its fingerprint does not change. (Task 36.)

## Decisions this part makes

- **Per-frame data, not tweens.** Focus moves depend on sample switches, spring pops and clamped curves; the scene writes per-frame values (only where they change), so parity is exact by construction and testable on every frame.
- **Sound outside the engine.** `renderProject` keeps dropping the engine's sound. The scene may return `sound: { media, rate }` and `renderHfShot` muxes it with ffmpeg (aac 192k, atempo chain, cut to the shot length), only when the media has an audio stream and the shot is not muted.
- **Colours.** The pane dim is the stage colour (`--c-bg`) at the Remotion opacity, the blur tint is the panel colour at 0.35, a cover with no colour of its own is `--c-bg`, spot rings and underlines take `--c-<spot>` and `--h-<kind>`. The ring's glow is dropped (spec: no glow over the picture). The window shadow and the pop's drop shadow show only when the look has a shadow colour.
- **Escape hatch.** `fx.engine: "remotion"` keeps a Focus beat on Remotion until stage 7. Any other value but `hyperframes` is refused by `readFx`.
- **Work files are shared.** The cut clip, OCR and ink caches keep their engine-free name; only the render file name carries the engine.

### Task 33: The Focus move without Remotion

**Files:** `tools/motion/lib/focus-move.mjs` (new), `tools/motion/lib/kit/spring.mjs` (new), test `tools/motion/test/focus-move.test.mjs`, `tools/motion/test/helpers/reveal-parity.mjs` (add Focus to its scene list).

**Interfaces:**
- `spring(frame, fps, { damping, stiffness, mass }): number`, 0 to 1, the damped oscillator Remotion's `spring` steps through, as a closed form.
- `focusAt(props, t, { width, height }): { dz, cam: { s, tx, ty }, target, spots: Rect[], sp, draw, frame: Rect | null, fr, blur: Rect[], hide: (Rect & { color? })[] }` with `width`, `height` the cut frame (`props.format`).
- `popAt(pop, t, { width, height, fps }): null | { left, top, height, opacity, dx, dy, rot, scale }`.
- `FOCUS_PAD(r)`, `litBox(r)`: the pads around a spot box.

- [ ] Failing tests: `spring` equals `remotion`'s `spring` within 1e-9 on frames 0 to 60 and fractional frames, for the pop config and the default; `focusAt` per frame, 30 fps, matches the Remotion markup (`remotionFrames('Focus', ...)`) for: a camera glide from `camFrom`, two samples with a scroll `switchAt`, a sample change with a different spot count, `frame` with `frameDim`, `spot` with and without `kind`, `kindAt`, `spotAt` below 0 with `camFrom`, `drift`, blur and hide boxes from both samples; `popAt` matches the Remotion pop for the default pop, `enter: 'rise'`, `exit: 'fade'` and `exit: 'slide-right'`.
- [ ] Implement, run `node --test tools/motion/test/focus-move.test.mjs`, commit.

### Task 34: The Focus scene on HyperFrames

**Files:** `tools/motion/hf/Focus/scene.mjs` (new), `tools/motion/lib/props.mjs` (`HF_CHECKS.Focus`), test `tools/motion/test/hf-focus.test.mjs`.

**Interfaces:** `build(props, ctx) -> { files, sound }`. Everything sits in one `#frame` layer of `props.format` size scaled by `ctx.width / props.format.width` from 0 0: `#drift` (scale about the centre), `#cam` (x, y, scale from 0 0), the `<video id="clip">` at `fit` (muted, playsinline, `data-start="0"`, `data-duration` = seconds, `data-track-index="0"`, `data-playback-rate` = rate, radius when `stage`, `image-rendering: pixelated` when `sharp`), blur boxes `#blur<i>`, covers `#hide<i>`, the pane dim `#pane` (svg path, `attr.d` and opacity), the spot boxes `#spot<i>` (underline or ring), then `fade`, `topBand` and `#pop` outside the camera. `sound` is `{ media: props.video, rate }` unless `mute`. `HF_CHECKS.Focus`: needs `video`, `fit` with x, y, w, h, `samples` a list, `rate` from 0.1 to 10, `kind` one of the highlight kinds.

- [ ] Failing tests: on every frame of the Task 33 cases the page read by `hfFrames` gives the `focusAt` and `popAt` values (camera, drift, boxes, underline scaleX, spot and pane opacity); the video tag carries the start, length and rate; draft and final pages differ only in the `#frame` scale; `paletteProblems` stays empty; `HF_CHECKS.Focus` names a missing `video`, a rate of 20 and a bad `kind`.
- [ ] Implement, run the file and `palette.test.mjs`, commit.

### Task 35: Sound, frame-exact render, blur and pixel art

**Files:** `tools/motion/lib/hf-shot.mjs` (mux `sound`), test `tools/motion/test/hf-focus-render.test.mjs` (real renders, skipped without ffmpeg or the engine).

**Interfaces:** `muxSound({ video, media, rate, seconds, out, run })` in hf-shot.mjs; `renderHfShot` calls it for a video job when the scene returned `sound` and the media has an audio stream.

- [ ] Failing tests (one bt709 counter clip with a tone, 320x180 at 30 fps, rendered through `render.mjs main` with `engine: 'hyperframes'`): stills at frames 0, 1, 17, 44 match their own source frames from ffmpeg better than the neighbours; the video render matches frame for frame; at rate 0.5 frame n matches source frame floor(n / 2); the render has an audio stream of the shot's length, none with `mute`; a blur box over the counter makes it unreadable (the box area differs from the source by more than a threshold, the rest does not); `sharp` keeps hard pixel edges on an upscaled checker.
- [ ] Check OBS is not recording, implement, run the file, commit.

### Task 36: `yt cut focus` and `yt cut beat` on HyperFrames, names and fingerprints

**Files:** `tools/roughcut/focus.mjs`, `tools/roughcut/lib/focus.mjs` (`readFx` engine), `tools/roughcut/lib/cut-hash.mjs`, `tools/motion/lib/shots.mjs` (export `shotLook`), `schema/cut.schema.json` (fx.engine), tests `tools/roughcut/test/focus.test.mjs`, `tools/roughcut/test/cut-hash.test.mjs`.

**Interfaces:** `focusEngine(fx): 'hyperframes' | 'remotion'`. `focusFile(dir, beat)` adds `'hyperframes'` to the hashed list for a HyperFrames beat (a Remotion beat's name is unchanged). `workKey(beat)` is the old name, used for `src/` clips and caches. Shots get `engine` when HyperFrames; `fit` and `fade` read the backdrop of `shotLook({ engine }, 'Focus', config.look.motion)`. The fingerprint of a beat with fx carries `focusEngine`.

- [ ] Failing tests: a HyperFrames beat's file name differs from the Remotion name of the same beat and the Remotion name is what it was before (pinned hash); `fx.engine: 'remotion'` gives the old name and no engine on the shot; `fx.engine: 'x'` is refused; the work clip path is the same for both; the planned shot list carries `engine: 'hyperframes'` and a fade colour of the 06 edge; a beat with fx has a new fingerprint, a beat without fx keeps its old one (pinned), switching `fx.engine` changes it.
- [ ] Implement, run the two files and `npm test`, commit.

### Task 37: Speed check, sheet still, docs

**Files:** `docs/how-to/add-focus-moves.md`, skill and doc lines that say Focus is Remotion only, the ledger.

- [ ] Check OBS is not recording. Render the real sample Focus shot (sample output `focus/S02-96aaaa12`, read only) as a 4K 60 fps final on both engines and the synthetic clip with blur boxes; record times; fail the stage if HyperFrames is over twice Remotion.
- [ ] Render one 4K still at 2 s on both engines into `~/Movies/yt/_stage-sheet/06-focus/` beside each other (sheet.png, notes.txt).
- [ ] Docs say Focus renders on HyperFrames, how `fx.engine` works and that old Remotion files keep their names. `npm test` green, commit.

---

# Remotion phase-out, part E: flip the default (stage 6)

**Scope:** spec stage 6 only. Stage 7 (delete Remotion) is not in this part.

**Goal:** A shot with no `engine` renders on HyperFrames. An explicit `"engine": "remotion"` still renders on Remotion. The fingerprint treats a missing engine as `hyperframes`, so every approval on a beat with a motion shot goes stale once, and never shows approved on a changed picture. KitPreview is retired. `sample/motion.json` is re-rendered through `yt motion render`. The release video's 3 StandIn drafts and the motion-design-comparison list are checked against the HyperFrames fit refusals, read only.

**Architecture:** One helper, `shotEngine(shot)` in `tools/motion/lib/engine.mjs`, answers `'remotion'` for an explicit remotion and `'hyperframes'` for everything else. Every reader of `shot.engine` (render.mjs, shots.mjs, the QA guards, the glyph lint, the strip lookup, cut-hash.mjs) goes through it, so the default lives in one place. Render keys do not change: a Remotion key is what it was, a HyperFrames key already names its engine.

**Spec:** `workspace/features/remotion-phase-out/spec.md`, stage 6 and "Calls made for the builder" (`"engine": "remotion"`).

## Global Constraints

As parts A to D, plus: nothing in `sample/` is touched except the one re-render of `sample/motion.json` through `yt motion render`; the release video and motion-design-comparison folders are read only; no StandIn draft is re-rendered; nes-rebuild is not edited.

## Review Focus

1. A motion list written before engines existed (no `engine` anywhere) renders with no edit, and every shot comes out on HyperFrames. (Task 38.)
2. The fingerprint of a beat with a motion shot and no engine differs from the one it had on Remotion, an explicit `"engine": "remotion"` keeps the old fingerprint, and a beat with no shot keeps its fingerprint. A stored approval made before the flip reads as stale. (Task 39.)
3. QA picks the HyperFrames path for a shot with no engine (late-element, heading-overlap, glyph lint, reference strip) and the Remotion path only for an explicit remotion. (Task 38.)

## Decisions this part makes

- **Fingerprint.** `engine: 'hyperframes'` is written into the shot part of a beat's hash whenever the shot resolves to HyperFrames (missing or explicit). An explicit `remotion` writes nothing, as before. So a list with no engine and an old approval goes stale, a list that says `"engine": "remotion"` keeps its approval (the picture did not change), and `"engine": "hyperframes"` written out keeps the hash it had.
- **Unknown engine.** Still refused by render.mjs with the same sentence. The helper does not judge it; it passes the value on so the refusal stays in one place.
- **Retiring KitPreview.** `src/kit/Preview.tsx`, its Root entry and the two doc lines go. The kit pieces it showed (Wire, Mark, the transitions) stay until stage 7 removes `src/`.

### Task 38: The default flips

**Files:** `tools/motion/lib/engine.mjs` (new), `tools/motion/render.mjs`, `tools/motion/lib/shots.mjs`, `tools/roughcut/lib/qa-guards.mjs`, `tools/roughcut/lib/qa-glyphs.mjs`, `tools/roughcut/qa.mjs`, tests `tools/motion/test/engine.test.mjs` (new) and the existing tests that took Remotion as the default.

**Interfaces:** `shotEngine(shot): 'hyperframes' | 'remotion' | <any other string, as written>`; `isHfShot(shot): boolean`.

- [ ] Failing tests: `shotEngine` of `{}`, `{engine: undefined}`, `{engine: 'hyperframes'}` is hyperframes, of `{engine: 'remotion'}` is remotion; `lookFor` and `shotProps` give a shot with no engine the 06 overlay; `qa-guards` `isHf` is true for a shot with no engine and false for explicit remotion; `outlineSources` reads the scene folder for a shot with no engine; `render.mjs --keys` on a list with no engine gives keys that name `hyperframes`, and an explicit remotion gives the key it had before (pinned); a bad engine is refused with the old sentence.
- [ ] Implement, then run `npm test`: every other test that relied on a Remotion default gets `"engine": "remotion"` written in (it is testing Remotion), never a changed expectation. Commit.

### Task 39: The fingerprint

**Files:** `tools/roughcut/lib/cut-hash.mjs`, test `tools/roughcut/test/cut-hash.test.mjs`, the header comment of `cut-hash.mjs`.

- [ ] Failing tests, both ways: (a) a beat whose picture changes goes stale: no engine now differs from the old no-engine hash (pinned), explicit remotion equals the old hash, explicit hyperframes equals no engine; (b) nothing shows approved on a changed picture: an approval file written with the old hashes, checked against the same list now, names the beats with a motion shot as stale and keeps the beats with no shot current; run it through the real approval check used by the storyboard and the build, not only `beatHashes`.
- [ ] Implement, run the two files, commit.

### Task 40: KitPreview retired

**Files:** `tools/motion/src/kit/Preview.tsx` (delete), `tools/motion/src/Root.tsx`, `tools/motion/test/scenes.test.mjs`, `docs/how-to/make-a-motion-scene.md`, `skills/motion-craft/SKILL.md`.

- [ ] Failing test: the Remotion composition list has no `KitPreview`. Remove the file, the Root entry and the doc lines. `npm test` green, commit.

### Task 41: Docs, schema and skills

**Files:** `docs/how-to/render-motion-graphics.md`, `docs/how-to/make-a-motion-scene.md`, `skills/motion-craft/SKILL.md`, `skills/video-qa/SKILL.md`, `skills/3d/SKILL.md`, any line that says a shot without `engine` is Remotion.

- [ ] Docs say: no `engine` means HyperFrames; `"engine": "remotion"` is the way back until Remotion is removed; approvals on beats with a motion shot go stale once at the flip. Grep for "without `engine`", "Remotion shot, as before" and similar. `npm test` green, commit.

### Task 42: Sample re-render and the two read-only checks

**Files:** none changed except `sample/motion.json`'s own render output through `yt motion render`; the ledger.

- [ ] Check OBS is not recording. Run `yt motion render` on `sample/motion.json` (1 Card). Check `git status` shows no changed or deleted tracked file under `sample/` (the render output is ignored output) and name what it wrote.
- [ ] Copy the release video's `motion.json` and the motion-design-comparison motion lists to the scratchpad (read only), run `render.mjs --keys` there (no render) and report every refusal per shot. Do not render the three StandIn drafts.
- [ ] Ledger line for each result. Commit.

# Remotion phase-out, part F: delete Remotion (stage 7)

**Scope:** spec stage 7 only. Nothing else changes in behaviour except the one escape hatch below.

**Goal:** Remotion is gone from the repo: no dependency, no scenes, no render branch, no skills fetch, no doctor check, no heavy-command entry, no docs. An explicit `"engine": "remotion"` (shot or Focus `fx.engine`) renders on HyperFrames with one printed note, and is hashed as `hyperframes`, so an approval made on a Remotion render goes stale. A case-insensitive grep for "remotion" finds only the allowed set below.

**Spec:** `workspace/features/remotion-phase-out/spec.md`, stage 7 and "Calls made for the builder".

## Global Constraints

As parts A to E, plus: delete only `skills/remotion-*` outside the worktree (the main checkout's skills folder, owner's yes 2026-11-13); sample/, nes-rebuild, raw recordings and Resolve are not touched; no new dependencies, lockfiles are regenerated with npm only.

## Review Focus

1. `shotEngine` answers `hyperframes` for a missing engine, `hyperframes` and `remotion`; any other value passes through and render.mjs refuses it. The retired value prints one note per run naming the shots, never on `--keys` stdout.
2. The fingerprint of a beat with an explicit `remotion` shot equals the one with no engine. Focus `fx.engine: "remotion"` makes a HyperFrames Focus shot.
3. Nothing the HyperFrames engine uses went with Remotion: pure helpers, media resolver, parity data (pinned values replace the Remotion side).
4. The grep is clean outside the allowed set.

## Decisions this part makes

- **Media resolver kept.** `makeMedia`, `public/_assets` and `assetSignature` are how HyperFrames shots get `file:`, `dir:` and `frame:` media (hf-shot.mjs `mediaNames`), so they stay. Only the Remotion wording and the Remotion-only `pictureSize` go.
- **Props checks kept.** The shape checks in `props.mjs` (once the Remotion list) are the base of the HyperFrames checks, so they stay as the base; `sceneProblems` always uses the HyperFrames list.
- **Parity tests.** A test that compared a HyperFrames scene's reveal times with the Remotion scene's pins the values recorded from the last passing run, and says so in its header.
- **Allowed "remotion" text.** Only the retired engine value for an old list: the note and the mapping in `tools/motion/lib/engine.mjs`, the comment in `tools/motion/render.mjs`, the Focus fx handling in `tools/roughcut/focus.mjs`, `tools/roughcut/lib/focus.mjs` and `tools/roughcut/lib/cut-hash.mjs`, the cut schema description, one line each in `docs/how-to/render-motion-graphics.md` and `docs/how-to/add-focus-moves.md`, the tests of that handling (`engine`, `times`, `cut-hash`, `focus`, `shot-beats`, `shot-view`, `qa-extra`, `qa-guards`, `qa-layout`, `approval`), and the feature specs and plans under `workspace/features/`. Nothing else, including the parity fixtures.
- **Shot checks.** `sceneProblems` always uses the HyperFrames list. The old base list stays inside `props.mjs` as `BASE`; its messages are pinned per shape in `tools/motion/test/fixtures/shape-pins-*.json`.
- **Pins.** `tools/motion/test/fixtures/parity/` holds the old scene markup at every frame of 118 shots (gzip, 742 KB), `ease-pins.json` the 7 easing curves at 201 points, and `spring-pins.json` the spring at 6 settings. All were recorded on 2026-11-15 from the last passing run before deletion. A prop or look change that moves a pinned case fails with "no pinned frames".
- **Dead fallbacks.** The Card, Lines, Deck and Notes step fallbacks in `qa-guards.mjs` and the `layoutOf` option of `qa-heading.mjs` only served a shot that was not HyperFrames, so they go. The config keys `qa.guards.cardStartSec` and `cardStepSec` stay (a video may set them), unused.
- **Strips.** The six old `<scene>.json` and `.png` reference strips go; the `.hyperframes` ones stay under their names, and `ref-strip.mjs` loses `--engine`.

### Task 43: Source and dependencies

- [ ] Failing tests: engine remotion renders HyperFrames with a note, hashes as hyperframes (`--keys` equal to no engine); Focus `fx.engine: "remotion"` gives a HyperFrames shot.
- [ ] Delete `src/`, the Remotion branch, `sceneHash`, `sceneFile`, `closure`, `encodeOptions`, the Remotion dependencies and the studio script, `checkRemotion`, the install fetch, `motion.skillsRepo`, `skillsCommit`, the `remotion render` heavy command, the skills gitignore lines. Regenerate the lockfile.

### Task 44: Tests, docs, skills

- [ ] Remove Remotion tests, pin parity values, rewrite the docs and skills for HyperFrames only.
- [ ] Delete `skills/remotion-*` in the worktree and the main checkout. `npm test`, grep, commit.
