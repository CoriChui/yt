# 06 devices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Section rules, dot leaders, the F row, the owner's block cursor and the terminal-neutral LUT in the shared kit and the Resolve import.

**Architecture:** The devices are plain HTML from the node side of the kit with data-* times that `kit-browser.mjs` already schedules (`data-tween`, `data-show-at`). The section is read from the cut list in `shotProps`. The LUT is a pure Node .cube writer, installed by `yt cut install-resolve` and applied by `yt_import.lua` to the clips the hand-off names.

**Tech Stack:** Node test runner, GSAP (via the kit), HyperFrames, luajit for the import script tests.

**Spec:** `workspace/features/06-devices/spec.md`

## Global Constraints

- Colours only from look variables (`--c-dim`, `--c-fail`, `--c-match`, `--num`, `--owner`, ...); `paletteProblems(hf)` stays empty.
- No new prop changes any existing page: parity tests (`reveal-parity`, `hf-card`, `hf-lines`, `hf-quote`, `hf-06`) are not edited.
- No em-dashes, no vendor name, no instructions filename anywhere.
- Tests never touch the owner's Resolve or home: fake home dirs, fake Resolve under luajit.

## Review Focus

- A cut list with no `section` anywhere: no shot gets `rules` (pinned in Task 2).
- Two shots on beats of the same section: only the earlier beat prints (Task 2).
- A leader line too long for one row: refused with a sentence, not drawn on two rows (Task 3).
- A Lines shot with voice `times` and an F row line: the F row consumes no voice words, the next line still matches its words (Task 3).
- LUT on but no `terminals`: the import grades nothing and reports `lut_graded=0 of 0` without an error (Task 5).

---

### Task 1: Section rules on every kit page

**Files:** Modify `tools/motion/hf/_shared/kit.mjs`, `tools/motion/lib/hf-shot.mjs`. Test `tools/motion/test/hf-devices.test.mjs` (new).

**Interfaces:** Produces `rulesHtml(seconds) -> string` in kit.mjs and `kitPage` drawing it when `ctx.rules === true`. `renderHfShot` passes `rules: t.props.rules === true` in ctx.

- [ ] Test: `kitPage(ctx)` with `rules: true` has two `.tr-rule` divs (top 11 px, bottom 1059 px, left 50, width 1820), drawn with `var(--c-dim)`, each with a data-tween printing `inset(0 100% 0 0)` to `inset(0 0% 0 0)` at 0.05 for 0.4 s and retracting to `inset(0 0% 0 100%)` at `seconds - 0.45` for 0.35 s; through hfFrames the rule is fully shown at 1.0 s and gone on the last frame. Without `rules` the page has no `tr-rule`.
- [ ] Run, see it fail. Implement. Run hf-devices and palette tests: pass. Commit.

### Task 2: Sections from the cut list

**Files:** Modify `tools/motion/lib/shots.mjs`, `tools/motion/render.mjs`, `schema/cut.schema.json`. Test `tools/motion/test/hf-devices.test.mjs`.

**Interfaces:** `firstOfSection(list, shot, cut) -> boolean` exported from shots.mjs; `shotProps` sets `rules: true` exactly then (and drops any `rules` key otherwise). `render.mjs` prepare fails `"<name>: rules comes from the cut list (a beat's section), not from a shot's props"` when `shot.props.rules !== undefined`.

- [ ] Tests: beats 1..5 with `section` on beat 2 and 4, shots on beats 1, 3, 2, 5 and a shot by label: rules on the beat-2 shot and the beat-5 shot only; no sections, no rules; IntoTheScreen never; a shot with own `rules` refused by prepare (unit on the exported check `rulesPropProblem(shot)`). Schema accepts `section` (string, minLength 1).
- [ ] Fail, implement, pass, commit.

### Task 3: Dot leader and F row on Lines

**Files:** Modify `tools/motion/hf/Lines/scene.mjs`, `tools/motion/lib/props.mjs`. Test `hf-devices.test.mjs`.

**Interfaces:** Lines line `{ text, value, valueTone }` and `{ fails }`. `VALUE_TONES = ['number','match','fail','ink','accent']`, `LEADER = { dur: 0.3, after: 0.05 }`, `FAIL_STEP = 0.08`. `linesLayout(props, look) -> { card, boxes }` exported and used by build and the props check.

- [ ] Tests: a leader line has the row (`.tr-l` words, `.tr-d` with a data-tween clip from last word at + 0.05 for 0.3 s, `.tr-v` with `data-show-at` at + 0.35 and `color:var(--num)`); `valueTone: 'match'` gives `var(--c-match)`; a 9-fail line has 9 `.tr-f` with `data-show-at` at start + i * 0.08 and `color:var(--c-fail)`; voice times skip the fails line; revealPlan of a fails line adds no words; checks refuse a bad valueTone, a non-string value, fails outside 1..20 or not whole, fails with text, and a leader too long for one row; old shapes keep their pinned problems.
- [ ] Fail, implement, pass (plus hf-lines, reveal-parity, palette), commit.

### Task 4: The owner's block cursor

**Files:** Modify Card, Lines, Quote scenes, `props.mjs`. Test `hf-devices.test.mjs`.

**Interfaces:** `ownerMarkHtml({ at, blink, seconds }) -> string` in kit.mjs: a `span.owner-mark` 0.5 em by 0.72 em, `background:var(--owner)`, with a data-tween of sets (on at `at`; with blink, off and on every 0.3 s until `seconds - 0.5`, ending on).

- [ ] Tests: Card and Lines put it after line `line` (default last) at that line's last word start; on a leader line after the value at its snap time; Quote after the closing mark at the last word; blink toggles every 0.3 s and ends on; checks refuse a line index out of range and a non-boolean blink.
- [ ] Fail, implement, pass, commit.

### Task 5: Terminal-neutral LUT at import

**Files:** Create `tools/roughcut/lib/lut.mjs`. Modify `tools/roughcut/lib/cut.mjs`, `build-timeline.mjs`, `lib/resolve.mjs`, `lib/resolve-task.mjs`, `lib/resolve-click.mjs`, `resolve/yt_import.lua`, `config/defaults.json`, `schema/cut.schema.json`. Test `tools/roughcut/test/lut.test.mjs`.

**Interfaces:** `neutralTerminalsCube(n = 33) -> string`, `mapRgb([r,g,b]) -> [r,g,b]` (0..255), `LUT_NAME = 'yt/06-neutral-terminals.cube'`, `installLut(home) -> string[]` (paths written, into the LUT dir of each Resolve build present). `readCut` returns `terminals` and tags clip beats `terminal: true`. `lutFilesOf(cut) -> string[]`. `importFile({ ..., lut, lutFiles })`. Report keys `lut`, `lut_graded` ("a of b"); `lutNote(r)`.

- [ ] Tests: `mapRgb([30,30,46])` is within 2 of `[26,26,26]`; pure blue, green, red, white, black and #101010 unchanged within 1; the cube has 33^3 rows in red-fastest order; install writes only under the fake home; readCut refuses an unknown terminal key; lutFilesOf picks the basenames of terminal clip beats only; the Lua under a fake Resolve sets the LUT on listed clips only and logs `lut_graded=1 of 1`, and with lut "" makes no SetLUT call; `lutNote` speaks only when graded < listed.
- [ ] Fail, implement, pass, commit.

### Task 6: Docs and skill

**Files:** `docs/how-to/design-a-motion-shot.md` (or the shot props reference it points to), `docs/how-to/import-into-resolve.md`, `docs/reference/cut-list.md`, `skills/motion-craft/SKILL.md`.

- [ ] Write the props, the section field, the owner-mark rule and the LUT switch. Run the skill and docs tests. Commit.

### Task 7: The sheet

- [ ] Check OBS is not recording. Render 1080p stills and one preview mp4 per device into `~/Movies/yt/_stage-sheet/06-devices/`, plus the LUT before and after on a made-up frame. Run the whole suite. Nothing committed from the sheet.
