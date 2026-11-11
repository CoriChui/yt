# Storyboard Timeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put a playable, honest timeline above the cards of the `yt storyboard` page: lanes on one clock, a status on every beat, a draft video with a temporary voice, and drawn stand-ins.

**Architecture:** A pure `buildTimeline` model (times from `timelineStarts`, numbers from one shared `analyzeStory` helper) feeds a pure `timelineHtml` that draws static SVG lanes, an index list and a side panel. Small pure interaction functions are tested and inlined into the page. A draft MP4 comes from `preview()` with two new off-by-default options and goes to `<output>/storyboard/`, never to `preview/`. Stand-ins are a motion scene flagged `standin: true`.

**Tech Stack:** Node ESM (>=22.12), `node:test`, hand-written SVG and vanilla JS, ffmpeg, macOS `say`, Remotion (scene only). No new dependency.

**Spec:** `workspace/features/storyboard-timeline/spec.md` (approved 2026-11-12, commit 032a95f). Read it with this plan. Branch `feature/storyboard-timeline`.

## Global Constraints

Repo rules every task holds:

- Plain short words in docs, comments, messages and commit text. No em-dashes anywhere. Outward text reads like a person wrote it (no bold mini-headers, no filler).
- The AI vendor's name and its instructions filename never appear in any file or commit message (a commit hook enforces it). No AI attribution lines in commits. Ignore any default that says otherwise.
- Commit with explicit paths: `git add <paths>` for new files, then `git commit -m "..." -- <paths>`. Never `git commit -a`.
- Never write the worktree's absolute path in a git command (it has a dot-folder the hook refuses). Run git from the worktree root with relative paths.
- Never push. Commits on this branch are pre-approved; pushes are not.
- A long job (render, build, full test run) is waited for in the foreground, not backgrounded.
- Before any render or ffmpeg-heavy manual check, run `yt rec status` in a video folder. If OBS records, stop and wait.
- Never touch DaVinci Resolve.
- `/Users/konstantintsoy/Desktop/web/youtube/motion-design-comparison` is read only. Fixtures are copied into `tools/storyboard/test/fixtures/` with placeholder content (invented labels and voice lines, nothing from its research).
- Every glitch found while building becomes a QA rule plus a failing test first.

Values copied from the spec:

- Times are timeline time, `m:ss.s` (`fmtTimeline`, `timelineStarts`). Never sum `placeholder` values by hand.
- Dependencies stay `ajv` and `roughjs`. No CDN, no timeline library, no React. Laptop layout only.
- Everything from the cut list is HTML-escaped. Text reaches the page JS only as a JSON data block with `<` escaped, written with `textContent`.
- Outputs go under `config.paths.output` (`~/Movies/yt/<slug>/`). Nothing is written in the repo.
- Page config under `storyboard.timeline`: `minBlockPx` default 6. Draft: `storyboard.draftHeight` default 1080, `yt storyboard --draft` only (a plain run never makes a draft).
- Temporary voice: `config.preview.voice` (`Samantha`, 165 wpm). Line start is beat start plus `voiceAt ?? audio.lead` (0.25 s). Draft voice never reaches a final, a final preview or a file the gate reads.
- Draft video: `<output>/storyboard/<cut>-draft.mp4`, sidecar `<cut>-draft.json`, plus `.cut-stamp.json`. Page embeds it only when `checkStamp` passes and its length is within `preview.maxLengthDiffSec` (0.5) of the cut.
- Status values: card, stand-in, final. A stand-in says "STAND-IN, illustration" in its own heading and carries no `file:`, `dir:` or `frame:` prop.
- Keys: left and right arrows (previous and next beat), space (play and pause).
- The page must show the same numbers as `yt cut story` and `yt cut lint`.
- AGENTS.md holds: honesty, no invented events, "illustration" on made-up pictures, privacy, nothing public.

## Review Focus

Failure modes the spec implies but its listed tests do not cover, most likely first. Each has a test in the task named.

1. A cut with no voice lines, no scenes, no motion list or no scratchpad (the default for a new video): every lane draws, empty ones say so, nothing throws. (Tasks 4, 6)
2. A beat with zero seconds or a tiny one, and an 80-beat cut: the layout stays monotonic, the playhead and a click map back to the same beat, and a click on a thin block still selects it. (Tasks 5, 6)
3. A voice line that overruns the last beat, a missing `wpm`, or a `voiceAt` past the beat end: the segment is clamped to the lane, flagged, and never produces NaN or a negative width. (Task 3)
4. Broken side files: a malformed `report.json`, a stale or unreadable `retime.json`, a `voice.file` that is missing on disk, a draft sidecar that names a video that is gone. The page falls back, says why in one line, and never crashes the command. (Tasks 4, 9, 13)
5. Paths and text with spaces, `#`, `?`, `%`, quotes and non-Latin script in labels, the video path and frame links; and a draft or early render started while OBS records. (Tasks 6, 12, 13, 15)

## File Structure

New:

- `tools/roughcut/lib/story-inputs.mjs` (shared story assembly: `analyzeCut`)
- `tools/roughcut/lib/voice-estimate.mjs` (shared voice length formula)
- `tools/storyboard/lib/timeline.mjs` (`buildTimeline`, pure)
- `tools/storyboard/lib/timeline-nav.mjs` (pure click, key, playhead functions, plus `navSource()`)
- `tools/storyboard/lib/timeline-html.mjs` (`timelineHtml`, pure)
- `tools/storyboard/lib/draft.mjs` (`makeDraft`, `readDraft`, `draftState`)
- `tools/audio/lib/tts.mjs` (shared per-line `say` to wav, moved out of `sketch.mjs`)
- `tools/motion/src/StandIn.tsx`
- `tools/storyboard/test/fixtures/placeholder-cut.json`, `tools/storyboard/test/helpers.mjs` (fixture loader and `syntheticCut(n, totalSec)`)
- Tests beside each unit.

Modified: `tools/roughcut/cut.mjs` (runStory, preview command), `tools/roughcut/preview.mjs`, `tools/roughcut/sketch.mjs`, `tools/meme/lib/beats.mjs`, `tools/storyboard/storyboard.mjs`, `tools/storyboard/lib/{sheet,frames}.mjs`, `tools/motion/{render.mjs,motion.mjs,lib/props.mjs,src/Root.tsx}`, `tools/roughcut/qa.mjs`, `tools/roughcut/lib/qa-waivers.mjs`, `tools/doctor/lib/checks.mjs`, `config/defaults.json`, `schema/video.schema.json`, `skills/video-qa/SKILL.md`, `commands/paper-edit.md`, `docs/how-to/judge-a-storyboard.md`.

---

## Phase 0: scale check

### Task 1: Fixtures, scale probe, and the three config numbers

Decision (browser check): `minBlockPx` 6, `lanePx` 1100 and `tickBreaks` [300, 900] hold. The lane scrolls sideways when blocks would drop under 6 px; it never wraps. Ticks every 10 s, 30 s and 60 s read fine at 36 and 80 beats.

**Files:**
- Create: `tools/storyboard/test/fixtures/placeholder-cut.json`, `tools/storyboard/test/helpers.mjs`, `tools/storyboard/test/helpers.test.mjs`
- Modify: `config/defaults.json` (add `storyboard.timeline`), `schema/video.schema.json:102` (storyboard block)
- Scratch only (not committed): a probe script in the scratchpad directory

**Interfaces:**
- Produces: `loadFixtureCut(): object` (the trimmed fixture, parsed fresh each call); `syntheticCut(n: number, totalSec: number): object` (n beats, scenes of about 5 beats, `shows` rotating through `SHOWS`, a peak every 12th beat, voice on every 3rd beat, `fps: 30`, all `placeholder`); config keys `storyboard.timeline.{ minBlockPx: 6, tickBreaks: [300, 900], lanePx: 1100 }` (tick every 10 s up to the first break, every 30 s up to the second, else 60 s; `lanePx` is the target page width before scroll). Final values are set by this task's browser check.

- [ ] **Step 1: Write the failing test** `helpers.test.mjs`: `loadFixtureCut()` has 12 beats, at least 3 scenes, 2 peaks of 2 kinds, a `goal` beat, a `decisions` beat, 4 beats with `voice`; `syntheticCut(80, 900)` has 80 beats whose `placeholder` values sum to 900 (within 0.01) and passes `lint` from `tools/roughcut/lib/lint.mjs` with the repo default config. Also assert the fixture text contains none of the words in a deny list you copy from nothing: the labels are invented ("Opening", "Setup", "Demo"), so assert only that the file does not contain the path `motion-design-comparison`.
- [ ] **Step 2: Run** `node --test tools/storyboard/test/helpers.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3: Write the fixture and helpers.** The fixture is a hand-written 12-beat all-placeholder cut in the shape of a real cut list (see the `cut.json` keys: `name`, `fps`, `media`, `beats` with `scene`, `label`, `placeholder`, `note`, `evidence`, `shows`, `voice`, `peak`, `goal`, `decisions`). Invented content only. Include one beat with `meme`, one untagged beat, one `shows: explain` placeholder, and one voice line long enough to overrun at 165 wpm.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Scale probe.** In the scratchpad, write a throwaway script that draws the SVG ruler, scenes and beats lanes by hand for the 36-beat shape (`syntheticCut(36, 272)`) and for `syntheticCut(80, 900)`, using `minBlockPx` 6 and a 1100 px lane. Open both as `file://` pages through the browser agent (screenshots, console clean). Decide: the minimum block width, whether the lane scrolls or wraps, and tick spacing. Wait for the screenshots in the foreground.
- [ ] **Step 6: Write the three numbers** into `config/defaults.json` under `storyboard.timeline` and extend the `storyboard` block of `schema/video.schema.json` to allow `timeline: { minBlockPx (integer 2..40), tickBreaks (array of 2 numbers), lanePx (integer 600..3000) }`, `draftHeight` (integer 240..2160) and `sheetBeats` (integer 1..48). Add a config test in `helpers.test.mjs` that loads defaults, validates them against the schema, and rejects `minBlockPx: 1`. Put a one-line note of the decision at the top of this task in this file.
- [ ] **Step 7: Run** `node --test tools/storyboard/test/helpers.test.mjs tools/core/test/*.test.mjs`. Expected: PASS.
- [ ] **Step 8: Commit** `git add tools/storyboard/test/fixtures/placeholder-cut.json tools/storyboard/test/helpers.mjs tools/storyboard/test/helpers.test.mjs config/defaults.json schema/video.schema.json workspace/features/storyboard-timeline/plan.md` then `git commit -m "Storyboard timeline: fixtures, scale check, timeline config" -- <those paths>`.

---

## Phase 1: the core timeline (no ffmpeg, no draft)

### Task 2: One story helper for `yt cut story` and the page

**Files:**
- Create: `tools/roughcut/lib/story-inputs.mjs`, `tools/roughcut/test/story-inputs.test.mjs`
- Modify: `tools/roughcut/cut.mjs:88-106` (runStory), `:134-145` (motionShots, verifiedText move)

**Interfaces:**
- Consumes: `analyzeStory`, `readCut`, `timelineStarts`, `motionListFor`, `shotText`, `beatReadText`, `verifyDir`.
- Produces: `analyzeCut(raw, { config, file, root, read? }): { result, starts, shots }` where `result` is exactly what `analyzeStory` returns and `starts` is `timelineStarts(read)`. Motion shots come from `motionListFor(file, root)?.list?.shots ?? []`. OCR text comes from `<output>/verify/<cut>/report.json` (`ocrText` rows), `{}` when the file is missing or does not parse.

- [ ] **Step 1: Write the failing tests.** (a) `analyzeCut` on the inline all-placeholder cut equals `analyzeStory` called by hand with the same inputs. (b) A spawned `yt cut story --json` on a temp video folder holding the same cut (use the pattern of `tools/roughcut/test/cut.test.mjs`) gives JSON equal to `analyzeCut(...).result`. (c) A `motion.json` next to the cut is found; a malformed `report.json` gives `{}` text and no throw.
- [ ] **Step 2: Run** `node --test tools/roughcut/test/story-inputs.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement `analyzeCut`** by moving the assembly out of `runStory`. `runStory` calls it and keeps its printing and exit code. Delete `motionShots` and `verifiedText` from `cut.mjs` if nothing else uses them (grep first). Check the new import of `verify.mjs` creates no import cycle.
- [ ] **Step 4: Run** `node --test tools/roughcut/test/story-inputs.test.mjs tools/roughcut/test/story.test.mjs tools/roughcut/test/cut.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `git add tools/roughcut/lib/story-inputs.mjs tools/roughcut/test/story-inputs.test.mjs tools/roughcut/cut.mjs` and `git commit -m "yt cut story: one shared helper for the story numbers" -- tools/roughcut/lib/story-inputs.mjs tools/roughcut/test/story-inputs.test.mjs tools/roughcut/cut.mjs`.

### Task 3: One voice length formula

**Files:**
- Create: `tools/roughcut/lib/voice-estimate.mjs`, `tools/roughcut/test/voice-estimate.test.mjs`
- Modify: `tools/meme/lib/beats.mjs:24-31` (use it)

**Interfaces:**
- Consumes: `spokenWords` (`tools/roughcut/lib/story.mjs`), `timelineStarts`.
- Produces: `voiceEnd(rawBeat, start: number, { wpm, lead }): number | null` (null for no voice line; `start + (voiceAt ?? lead) + spokenWords*60/wpm`); `estimateVoice(raw, read, { config }): Array<null | { n, start, end, lineStart, beatEnd, over: number }>` where `over = max(0, end - beatEnd)`. `wpm` falls back to 165 when missing or not a positive number. No NaN, ever.

- [ ] **Step 1: Write the failing tests.** `voiceEnd` equals the value `memeBeats` computes today for the same beat (copy the case at `tools/meme/test/beats.test.mjs:32`). `estimateVoice` flags overrun by the formula on a hand-made 3-beat cut (a 2 s beat with a 20-word line overruns; a 10 s beat with 5 words does not). Missing `wpm`, `wpm: 0`, `voiceAt` past the beat end, and no voice line all return finite numbers or null.
- [ ] **Step 2: Run** `node --test tools/roughcut/test/voice-estimate.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement both functions;** switch `memeBeats` to `voiceEnd`. Keep the meme tests green.
- [ ] **Step 4: Run** `node --test tools/roughcut/test/voice-estimate.test.mjs tools/meme/test/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** with `git add` of the three new/changed paths plus the test, `git commit -m "Voice length: one formula for the memes and the timeline" -- <paths>`.

### Task 4: `buildTimeline`, the pure model

**Files:**
- Create: `tools/storyboard/lib/timeline.mjs`, `tools/storyboard/test/timeline.test.mjs`

**Interfaces:**
- Consumes: Task 2 `analyzeCut`, Task 3 `estimateVoice`, `readCut`, `timelineStarts`, `fmtTimeline`, `beatHashes` (`tools/roughcut/lib/cut-hash.mjs:47`), `voicePlan`/`loadTiming` (measured voice), `config.story.thresholds`, `config.look.sketch`.
- Produces: `buildTimeline(raw, inputs): Timeline`. `inputs`: `{ config, file, root, motion?, plan?, draft?, verify?, approval?, decisions?, scratchpad? }`, all optional except `config`, `file`. Nothing in it touches the network or spawns a process; file reads are injected (`readFile` default `fs.readFileSync`) so tests pass fakes. `Timeline`:

```
{ title, name, hash8, totalSec, totalLabel, beatCount,
  beats: [{ n, label, scene, start, end, len, time, shows, peak, goal, evidence, note, voice, decisions: [], hash8,
            frame?: {...}, status: null, why: null }],          // status and why filled in Task 8
  scenes: [{ scene, from, to, start, end }],
  voice: { source: 'estimated'|'draft'|'recording', title: string, segments: [{ n, start, end, over }] },
  share: [{ n, start, len, shows: string|null }],               // null = untagged; a meme beat is not untagged
  ticks: [{ sec, label }],
  numbers: { artifact, process, explain, card, person, firstArtifact, goalAt, peaks: [{ at, type, n }], targets },
  findings: [{ level, n: number|null, time: string|null, text }],
  counts: { final: 0, standin: 0, card: 0 } }
```

  Voice source priority: recording (`voicePlan` succeeds), then draft (`inputs.draft.voiceLines`), then estimate. A stale or missing timing falls back to the next source and puts the reason in `voice.title` ("estimated, 165 words a minute; recording timing is out of date"). Titles: `estimated, <wpm> words a minute`, `draft voice, measured`, `recording, measured`.

- [ ] **Step 1: Write the failing tests** with `loadFixtureCut()`: block seconds equal `timelineStarts` ends minus starts; scenes group consecutive equal `scene` (and a scene that recurs later makes a second band); `numbers`, `findings` and peaks deep-equal `analyzeCut(...).result` fields; `share` has the untagged beat as `null` and the `meme` beat tagged; `ticks` follow `config.storyboard.timeline.tickBreaks`; voice estimate flags are the ones `estimateVoice` gives (computed in the test, not hard-coded); a measured timing replaces the estimate (inject a `plan` function returning pieces); a throwing `plan` (stale timing) falls back and names the reason in `voice.title`. Review Focus 1 and 3: a cut with no voice, one scene, and an empty `inputs` gives empty arrays and finite numbers; a last-beat overrun is kept in `segments` with `end > totalSec` clamped only at draw time (assert `over > 0`).
- [ ] **Step 2: Run** `node --test tools/storyboard/test/timeline.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement `buildTimeline`.** Read beats for times, raw beats for story fields (`readCut` drops `shows`, `peak`, `voice`, `goal`, `evidence`, `decisions`). Wrap the measured-voice call in try/catch. Hash is `cutHash(raw, { motion })` first 8 characters, the same as the cards.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Commit** (`git add` the two files; `git commit -m "Storyboard timeline: the model" -- <paths>`).

### Task 5: Pure click, key and playhead functions

**Files:**
- Create: `tools/storyboard/lib/timeline-nav.mjs`, `tools/storyboard/test/timeline-nav.test.mjs`

**Interfaces:**
- Produces (all pure, no imports, no closures over module state, so `Function.prototype.toString` can inline them):
  - `laneLayout(beats: [{start,end}], { pagePx, minBlockPx }): { widthPx, blocks: [{ x, w }] }`. Widths are proportional to seconds on a scale of `pagePx / total`, raised to `minBlockPx`; `x` is the running sum, so the lane is monotonic and `widthPx >= pagePx` only when the minimum forced it.
  - `timeToX(layout, beats, t): number` (inside a block: block `x` plus the fraction of the block; clamped to `[0, widthPx]`).
  - `xToTime(layout, beats, x): number` (inverse; clamped to `[0, total]`).
  - `beatAt(beats, t): number` (0-based; last beat whose start is `<= t`; clamped).
  - `stepBeat(i, dir: -1|1, count): number` (clamped at both ends).
  - `videoToTimeline(draftBeats: [{ start, end, previewStart, previewLen }], v): number` (the beat holding `v` by `previewStart`, then `start + (v - previewStart)` clamped to `[start, end]`).
  - `navSource(): string` returns the JS text of these functions, joined, for the page.

- [ ] **Step 1: Write the failing tests.** Round trip `xToTime(timeToX(t)) ≈ t` on the 12-beat fixture and on `syntheticCut(80, 900)` with `minBlockPx: 6` (lane wider than 1100, blocks monotonic, no overlap). Zero-second beat gets `w = minBlockPx`. `beatAt` and `stepBeat` at both ends. `videoToTimeline` with a one-frame (1/30 s) rounding gap per beat does not drift: after 36 beats the error stays under one frame. Run `navSource()` through `new Function` and assert its results equal the direct calls on 20 sample inputs (the page runs the same code the tests run).
- [ ] **Step 2: Run** `node --test tools/storyboard/test/timeline-nav.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the functions** and `navSource` (join `fn.toString()` of each; each function refers only to its arguments and to the other nav functions by name).
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Commit** (`git add` both; `git commit -m "Storyboard timeline: click, key and playhead maths" -- <paths>`).

### Task 6: `timelineHtml`, the lanes, index list and side panel

**Files:**
- Create: `tools/storyboard/lib/timeline-html.mjs`, `tools/storyboard/test/timeline-html.test.mjs`

**Interfaces:**
- Consumes: Task 4 `Timeline`, Task 5 `laneLayout` and `navSource`, `config.look.sketch` (kinds, peaks colours).
- Produces: `timelineHtml(timeline, { config, draft?: DraftState }): { css: string, body: string, script: string }`. `sheetHtml` puts `css` in its `<style>`, `body` before `<main>`, `script` before `</body>` (Task 7). Page order: header, numbers line, player area, lanes (ruler with finding markers, scenes, beats, voice, picture share, decisions), index list grouped by scene, side panel. Lanes are server-drawn static SVG with `<title>`; blocks are focusable (`tabindex="0"`) with a visible focus ring; status marks (outline and glyph, greyscale-safe) sit in a fixed legend. The data block is `<script type="application/json" id="tl-data">` with `<` written as `<`. The inline JS reads it, writes with `textContent`, wires click, arrows and space, and uses `navSource()`. With no draft video it still selects and moves with arrows; space does nothing. The voice lane title comes from `timeline.voice.title`; an overrun segment uses the warning colour. A segment that ends past the lane end is clamped in the drawing.

- [ ] **Step 1: Write the failing tests.** Escaping (as `sheet.test.mjs` first test): a label, scene, voice line, evidence, note and decision text containing `<`, `"`, `&` and `</script>` never appear unescaped in `body`, `css` or the data block (no literal `</script>` inside the data block; no raw `<b>` anywhere). Structure: one `<rect>` per beat with `data-n`; `width` proportional to seconds when no minimum applies; scene bands equal the model scenes; a peak diamond per peak; ruler ticks equal `timeline.ticks`; the index list has one row per beat. Review Focus 1 and 2: an empty timeline (no voice, no findings, no decisions) renders every lane with a one-line empty note and no `NaN` or `undefined` in the output; an 80-beat `syntheticCut` renders a scroll box (`overflow-x:auto`) and every beat is still in the index list. A Unicode label (Arabic, CJK) passes through unchanged.
- [ ] **Step 2: Run** `node --test tools/storyboard/test/timeline-html.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement `timelineHtml`.** Keep the status mark rendering in one small function so Task 8 only fills `status`. Without status (still null in this phase) draw no mark and no legend entry for it.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Commit** (`git add` both; `git commit -m "Storyboard timeline: the page parts" -- <paths>`).

### Task 7: Wire it into the page and the command, update the how-to

**Files:**
- Modify: `tools/storyboard/lib/sheet.mjs:25` (`sheetHtml` option `timeline`), `tools/storyboard/storyboard.mjs:116-146` (build the model, pass it), `docs/how-to/judge-a-storyboard.md`
- Test: `tools/storyboard/test/sheet.test.mjs`, `tools/storyboard/test/docs.test.mjs`, new `tools/storyboard/test/timeline-wire.test.mjs`

**Interfaces:**
- Consumes: Tasks 4 and 6.
- Produces: `sheetHtml(tiles, { title, htmlDir, hash, timeline = null })`. With `timeline` null the output is byte-identical to today (golden test). `storyboard.mjs` builds `buildTimeline(raw, { config, file, root, motion: motion?.list, ... })` and passes `timelineHtml` output; a throw inside the timeline is caught, printed as one warning line, and the page is written without it (the cards must never be lost to a timeline bug).

- [ ] **Step 1: Write the failing tests.** `sheetHtml` with no `timeline` equals the current output (store the expected string from the unmodified function as the golden before editing). With one, the lanes come before `<main>`. A spawned `yt storyboard` on a temp video folder (pattern from `tools/storyboard/test/frames.test.mjs`; skip without ffmpeg) writes a page containing `id="tl-data"`. When `buildTimeline` is made to throw (injected), the page is still written and the warning is on stderr. Extend `docs.test.mjs`: the how-to names `storyboard.timeline.minBlockPx`, the lanes by name, and still has no em-dashes or banned words.
- [ ] **Step 2: Run** `node --test tools/storyboard/test/sheet.test.mjs tools/storyboard/test/timeline-wire.test.mjs tools/storyboard/test/docs.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the option and the wiring.** Write the how-to section "Read the timeline": what each lane is, that the voice lane says estimated or measured, and the keys.
- [ ] **Step 4: Run** `npm test`. Expected: all pass (about 1484 plus the new ones). Wait for it.
- [ ] **Step 5: Manual check.** Copy nothing from the test case. Run `yt storyboard` in a scratch video folder made from `loadFixtureCut()`, and open the page with the browser agent (screenshot, console clean, click, arrows). Report the screenshots to the lead.
- [ ] **Step 6: Commit** (`git add` all changed and new paths; `git commit -m "Storyboard: the timeline on the page" -- <paths>`).

---

## Phase 2: status and decisions

### Task 8: `status` and `why` from `planFrames`, and the placeholder-with-shot order

**Files:**
- Modify: `tools/storyboard/lib/frames.mjs:58-100`, `tools/storyboard/lib/timeline.mjs` (fill `status`, `why`, `counts`), `tools/storyboard/lib/timeline-html.mjs` (marks and legend)
- Test: `tools/storyboard/test/frames.test.mjs`, `tools/storyboard/test/timeline.test.mjs`

**Interfaces:**
- Produces: every `planFrames` entry gains `status: 'card'|'standin'|'final'` and `why: string`. Rules in the spec's order: (1) placeholder with no shot is card; a missing source is card with `why` naming it and `error: true`. (2) A shot with `standin: true` is stand-in. (3) A fallback to the source frame (no render yet, render out of date, no push-in render yet, stale motion render) is stand-in. (4) Real footage, a current push-in, a current graphic render is final. A graphic with a current draft render is final with `why` ending "draft size". A placeholder with a shot now shows the shot's render (change the order at `frames.mjs:71`); `why`: "real render, not wired into the cut yet". `Timeline.beats[i].status/why` copy these; `counts` sums them; the header text is built in Task 9.

- [ ] **Step 1: Write the failing tests**, one per rule, using the `world()` helper style in `frames.test.mjs`: placeholder alone (card), missing source (card, error), `standin: true` shot on a placeholder and on a non-placeholder (stand-in), no render yet (stand-in), out-of-date render (stand-in), plain footage (final), current push-in (final), current graphic (final, why says draft size), placeholder with a current shot render (shows the render, final, "not wired into the cut yet"). The existing frames tests that expected `kind: 'placeholder'` for a placeholder with a shot are updated and the change is called out in the commit message.
- [ ] **Step 2: Run** `node --test tools/storyboard/test/frames.test.mjs tools/storyboard/test/timeline.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Do not read the `note` text to decide; `planFrames` already knows each branch. Draw the three marks (outline style plus a one-letter glyph: C, S, F) in `timeline-html.mjs` and add the legend.
- [ ] **Step 4: Run** the same two files plus `tools/storyboard/test/sheet.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** (`git commit -m "Storyboard: a status on every beat" -- <paths>`).

### Task 9: Decisions, verify, approval and the header

**Files:**
- Modify: `tools/storyboard/lib/timeline.mjs`, `tools/storyboard/lib/timeline-html.mjs`, `tools/storyboard/storyboard.mjs` (read scratchpad and `report.json`, pass `approvalStatus`), `docs/how-to/judge-a-storyboard.md`
- Test: `tools/storyboard/test/timeline.test.mjs`, `tools/storyboard/test/timeline-html.test.mjs`, `tools/storyboard/test/docs.test.mjs`

**Interfaces:**
- Consumes: `decisionsFrom`, `coverage` (`tools/roughcut/lib/coverage.mjs`), `approvalStatus`, `report.json` rows `{ beat, label, src, status }` matched as `paperEdit` does (`paper.mjs:22-27`).
- Produces: `Timeline.decisions: { ticks: [{ n, ids: [] }], texts: { D1: '...' }, open: [{ id, text }] } | null` (null with no scratchpad: the lane is dropped quietly); `Timeline.beats[i].verify: string|null`; `Timeline.approval: { state: 'none'|'approved'|'stale'|'broken', changed: string[] (timeline times), line: string }`; header counts line `"12 final, 6 stand-in, 18 card"`; the header says the approval line is as of when the page was made.

- [ ] **Step 1: Read a real `report.json`** from any video's output folder on this machine (read only) to confirm the row schema, and write the shape you found into the test as an inline fixture. Spec says this schema is unchecked.
- [ ] **Step 2: Write the failing tests.** Decisions ticks and texts from a scratchpad string; open decisions are those on no beat and in no `cuts` entry; missing scratchpad gives `null` and no lane; verify status matched by number, label and source; a malformed `report.json` gives null statuses and no throw (Review Focus 4); approval states `none`, `approved`, `stale` (changed beats named by timeline time); the header string; side panel shows decision text, hash8, status and why.
- [ ] **Step 3: Run** the three test files. Expected: FAIL.
- [ ] **Step 4: Implement.** Reading files stays in `storyboard.mjs`; the model only gets strings.
- [ ] **Step 5: Run** `npm test`. Expected: PASS. Wait for it.
- [ ] **Step 6: Commit** (`git commit -m "Storyboard timeline: decisions, verify and approval" -- <paths>`).

---

## Phase 3: the draft video and the temporary voice

### Task 10: Shared `tts` module

**Files:**
- Create: `tools/audio/lib/tts.mjs`, `tools/audio/test/tts.test.mjs`
- Modify: `tools/roughcut/sketch.mjs:176-185` (import it)

**Interfaces:**
- Produces: `tts(line: string, voice: { name, wpm }, cache: string, { say = defaultSay, ff = defaultFfmpeg } = {}): Promise<string>` (one 48 kHz stereo wav, cached by text and voice, same file naming as today so the cache stays warm); `wavSec(file): number`; `sayAvailable({ run }): boolean`. `say` and `ff` are injectable so tests spawn nothing (stub style: `tools/audio/test/audio.test.mjs:87`).

- [ ] **Step 1: Write the failing tests:** the cached file is reused (the stub `say` runs once for two calls); `wavSec` on a wav the stub writes; `sayAvailable` false when the runner reports ENOENT. Existing `tools/roughcut/test/sketch.test.mjs` stays green.
- [ ] **Step 2: Run** `node --test tools/audio/test/tts.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Move `tts` and `wavSec`** out of `sketch.mjs` into the module; `sketch.mjs` imports them.
- [ ] **Step 4: Run** `node --test tools/audio/test/tts.test.mjs tools/roughcut/test/sketch.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** (`git commit -m "Draft voice: one shared say wrapper" -- <paths>`).

### Task 11: `preview()` options for per-beat pictures and a voice override

**Files:**
- Modify: `tools/roughcut/preview.mjs:59-121`
- Test: `tools/roughcut/test/preview-draft.test.mjs` (new), `tools/roughcut/test/preview-voice.test.mjs`, `tools/roughcut/test/preview-sfx.test.mjs`

**Interfaces:**
- Produces: `preview(ctx, { out, useFocus, height, pictureFor = null, voiceOverride = null, run = defaultRun })`. `pictureFor(i, beat): { file } | null`: when it returns a file, the part is cut from it as a focused read (`previewInput(b, true)`), and the file's path and mtime are in the segment key. `voiceOverride: { file, pieces, warnings? }` replaces `voicePlan`. `run` replaces the internal ffmpeg runner so tests capture the argument lists. The result gains `partStarts: number[]` and `partLens: number[]` (preview seconds per beat) for the sidecar.

- [ ] **Step 1: Capture a golden first.** On the unmodified code, write a test that calls `preview` with a stub `run` on a 3-beat temp cut (one placeholder with a pre-made slate file, two footage beats; use tiny lavfi clips as `frames.test.mjs` does, skip without ffmpeg) and writes the full argument list to `tools/roughcut/test/fixtures/preview-args.golden.json`. Commit nothing yet.
- [ ] **Step 2: Write the failing tests.** With no new options the argument lists equal the golden exactly. With `pictureFor` returning a render for beat 2, only beat 2's part args change (`-i` is the render, read from 0 for the beat length) and its segment key differs. With `voiceOverride` the voice file and pieces are the override's and `voicePlan` is not called. `partStarts` and `partLens` sum to the preview length.
- [ ] **Step 3: Run** `node --test tools/roughcut/test/preview-draft.test.mjs`. Expected: the new-option tests FAIL, the golden test passes.
- [ ] **Step 4: Implement the options** without changing the code path when they are unset. Add the injectable `run`.
- [ ] **Step 5: Run** `node --test tools/roughcut/test/preview-draft.test.mjs tools/roughcut/test/preview-voice.test.mjs tools/roughcut/test/preview-sfx.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** (`git add` incl. the golden; `git commit -m "yt cut preview: optional per-beat pictures and voice override" -- <paths>`).

### Task 12: The draft step and `yt storyboard --draft`

**Files:**
- Create: `tools/storyboard/lib/draft.mjs`, `tools/storyboard/test/draft.test.mjs`
- Modify: `tools/storyboard/storyboard.mjs` (flag, USAGE, call), `config/defaults.json` and `schema/video.schema.json` only if Task 1 left `draftHeight` out

**Interfaces:**
- Consumes: Tasks 10 and 11, `planFrames` (renders), `slateFile`, `isRecording`, `writeStamp`, `cutStampOf`.
- Produces: `makeDraft(ctx, { say, run, now }): Promise<{ dest, sidecar, notes: string[] }>` writing `<output>/storyboard/<cut>-draft.mp4`, its `.cut-stamp.json`, and `<cut>-draft.json`:
  `{ cutHash, voiceKey: { name, wpm, hash }, draftVoice: true, beats: [{ n, previewStart, previewLen }], voiceLines: [{ n, sec }], notes: [] }`.
  `readDraft(config, file): Draft | null`, and `draftState(draft, { raw, file, root, totalSec, maxDiffSec, readSeconds }): { ok: true } | { ok: false, why: string }` where `why` is "no draft yet" / "the draft is out of date, run yt storyboard --draft" / "the draft video is gone". Draft voice: one wav per voiced line via `tts` at `config.preview.voice`, joined into one file with a pieces list `{ beat, srcFrame, durFrames, startFrame }` that places each line at beat start frame plus `round((voiceAt ?? audio.lead) * fps)`; lines that run long run on into the next beat and the video length does not change. Missing slates are made by the step (call the same function `yt cut timeline` uses) instead of failing. `pictureFor` returns `planFrames` render files for beats with status final or stand-in render, else null. Files go in `<output>/audio/draft-*`, never `voice.file`. No `say`: the draft is made without voice and `notes` holds "no draft voice: say not found". `isRecording` is checked at the top of `makeDraft` and throws the same message as the command.

- [ ] **Step 1: Write the failing tests** (stubs for `say` and `run`; a real ffmpeg only where the test says so and skips without it): recording state file present (as `hooks/test/guard.test.mjs:46` does) makes `makeDraft` throw before any spawn (Review Focus 5); the sidecar fields exist and `beats` has one row per beat with `previewStart` the running sum of `previewLen`; the draft path is under `storyboard/`, never `preview/`, and `builtPreview` (`built.mjs:18`) still reports "no preview" afterwards; no `say` gives a silent draft and the note; the draft voice wav is under `audio/draft-` and is not `config.voice.file`; a one-line change of a voice line changes `voiceKey.hash`; the preview parts live in the shared `preview/parts/` cache at height 1080.
- [ ] **Step 2: Run** `node --test tools/storyboard/test/draft.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `storyboard.mjs` accept `--draft` for the plain command only (not with `--built`, `approve`, `status`), keep the existing recording refusal message, run the page build first, then `makeDraft`, then write the page again with the draft state so one command ends with a current page. A plain `yt storyboard` never calls `makeDraft`; it only reads the sidecar.
- [ ] **Step 4: Run** `node --test tools/storyboard/test/draft.test.mjs tools/storyboard/test/sheet.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** (`git commit -m "yt storyboard --draft: a draft video with a temporary voice" -- <paths>`).

### Task 13: The player, stamp check, playhead and keys on the page

**Files:**
- Modify: `tools/storyboard/lib/timeline-html.mjs`, `tools/storyboard/lib/timeline.mjs` (voice from the sidecar: `voice.source = 'draft'`), `tools/storyboard/storyboard.mjs` (pass `draftState`), `commands/paper-edit.md` (step 1 runs `yt storyboard --draft` once the cut or voice lines change), `docs/how-to/judge-a-storyboard.md`
- Test: `tools/storyboard/test/timeline-html.test.mjs`, `tools/storyboard/test/draft.test.mjs`, `tools/storyboard/test/docs.test.mjs`

**Interfaces:**
- Consumes: Task 12 `draftState`, Task 5 `videoToTimeline`, `href` encoding from `sheet.mjs`.
- Produces: `timelineHtml(timeline, { config, draft })` where `draft` is `{ ok: true, videoHref, beats } | { ok: false, why }`. `ok` embeds `<video controls preload="metadata">`, a time readout in timeline time and the beat name under it; the playhead follows `video.currentTime` through `requestAnimationFrame` using `videoToTimeline`; click and arrows seek by beat start mapped back to `previewStart`. `ok: false` shows `why` plus the command and leaves play off (arrows still move the selection). The voice lane title says "draft voice, measured" when the sidecar supplies lengths. The header says plainly whether the draft is current.

- [ ] **Step 1: Write the failing tests.** Stale stamp (cut changed) gives no `<video>` and the "out of date" line; video length off by more than 0.5 s gives no `<video>`; no draft at all still renders every lane; a sidecar that names a video missing on disk gives "the draft video is gone" and no crash (Review Focus 4); the video `src` is URL-encoded for a path with space, `#`, `?` and `%` (Review Focus 5); the page contains the nav source and no external URL (`http`, `//cdn`); docs test names `yt storyboard --draft`.
- [ ] **Step 2: Run** the three test files. Expected: FAIL.
- [ ] **Step 3: Implement** the player area and the playhead loop. All pointer and key logic calls the Task 5 functions.
- [ ] **Step 4: Run** `npm test`. Expected: PASS. Wait for it.
- [ ] **Step 5: Manual check.** `yt rec status` first. Make a draft for a scratch video folder built from `syntheticCut(12, 90)` (lavfi clips, no research material), open the page through the browser agent: play, seek by click, arrows, console clean, and the overrun segments visible in the voice lane. Also the 80-beat fixture page with no draft. Report the screenshots to the lead.
- [ ] **Step 6: Commit** (`git commit -m "Storyboard timeline: play the draft with a playhead" -- <paths>`).

### Task 14: `draft-voice-in-final` rule and the doctor check

**Files:**
- Modify: `tools/roughcut/qa.mjs` (the `--final` pass near `:936`, and `GLOBAL_RULES` at `:202`), `tools/roughcut/lib/qa-waivers.mjs` (`RULES`, never waivable like the `privacy` family), `tools/doctor/lib/checks.mjs`, `skills/video-qa/SKILL.md`, `tools/audio/audio.mjs:371` (comment now points at the tested rule)
- Test: `tools/roughcut/test/qa-final-scan.test.mjs` or a new `tools/roughcut/test/qa-draft-voice.test.mjs`, `tools/roughcut/test/qa-rules-docs.test.mjs`, `tools/doctor/test/checks.test.mjs`

**Interfaces:**
- Produces: rule `draft-voice-in-final` (error, not waivable): fires under `yt cut qa --final` and `yt build --final` when `voice.file` resolves into `<output>/audio/draft-*` or into the draft cache folder, or when the preview file the gate reads has a sidecar with `draftVoice: true`. `checkDraftVoice(config, root): { ok, message }` in doctor with the same test. A waiver naming the rule is itself a `waiver` error.

- [ ] **Step 1: Write the failing tests.** Build a draft with Task 12's stubs, point `voice.file` at the draft wav, and expect the gate to refuse with the rule name (this is the spec's required test). A preview sidecar with `draftVoice: true` is refused. A normal recording path passes. A waiver for the rule is rejected. `qa-rules-docs.test.mjs`: add `draft-voice-in-final` to `NEW`; the skill lists it. Doctor reports the same problem.
- [ ] **Step 2: Run** the three test files. Expected: FAIL.
- [ ] **Step 3: Implement the rule** in the same place the other final-only checks run; add it to `RULES` and the skill text (plain words, no em-dashes).
- [ ] **Step 4: Run** the three test files plus `tools/roughcut/test/qa-waivers.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** (`git commit -m "QA: a draft voice can never reach a final" -- <paths>`).

### Task 15: Recording-guard gaps

**Files:**
- Modify: `tools/roughcut/cut.mjs:206-227` (preview command path), `tools/motion/render.mjs` and `tools/motion/motion.mjs` (check before rendering), `config/defaults.json` (`guard.heavyCommands`), `tools/roughcut/preview.mjs` (check inside `preview()` too)
- Test: `tools/roughcut/test/preview-guard.test.mjs` (new), `tools/motion/test/record-guard.test.mjs` (new), `hooks/test/guard.test.mjs`

**Interfaces:**
- Produces: `yt cut preview <cut.json>` and `yt motion render` refuse while OBS records, with the same wording as `runSketch` ("OBS is recording; this makes pictures and sound with ffmpeg and would make the recording stutter. Run it after yt rec stop." and the motion equivalent). `heavyCommands` gains `\\byt\\s+motion\\s+render\\b`. `--keys` (prints keys, renders nothing) stays allowed while recording.

- [ ] **Step 1: Write the failing tests:** a fake recording state file (as `hooks/test/guard.test.mjs:46`) makes both commands exit non-zero before any spawn; `--keys` still works; `decidePreBash` denies `yt motion render m.json` while recording and allows it otherwise.
- [ ] **Step 2: Run** the three files. Expected: FAIL.
- [ ] **Step 3: Implement** the checks (call `isRecording(config, root)` first thing in the command path).
- [ ] **Step 4: Run** the three files plus `tools/motion/test/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Run** `npm test` (phase 3 done). Expected: PASS. Wait for it.
- [ ] **Step 6: Commit** (`git commit -m "Recording guard: yt cut preview and yt motion render refuse while OBS records" -- <paths>`).

---

## Phase 4: stand-ins and the early-render routine

### Task 16: The `StandIn` scene, the `standin` flag and its lint

**Files:**
- Create: `tools/motion/src/StandIn.tsx`
- Modify: `tools/motion/src/Root.tsx` (register), `tools/motion/lib/props.mjs:71` (`CHECKS.StandIn`), `docs/how-to/make-a-motion-scene.md` or `design-a-motion-shot.md` (one short section)
- Test: `tools/motion/test/standin.test.mjs`

**Interfaces:**
- Produces: scene `StandIn` built on `tools/motion/src/kit/` (one backdrop, token table). Props: `{ seconds, panes: number (1..6), captions: string[] (one per pane), forWhat: string, line?: string }`. Its heading reads "STAND-IN, illustration: <forWhat>" and passes the `illustration-label` rule. `sceneProblems('StandIn', props)` returns a problem when `panes` is out of range, `captions.length !== panes`, `forWhat` is empty, or any prop holds a `file:`, `dir:` or `frame:` value (at any depth). The same check applies to any shot with `standin: true` regardless of scene: add it where shots are checked (`render.mjs:156` calls `sceneProblems`; pass the shot's flag in a second argument, `sceneProblems(comp, props, { standin })`).

- [ ] **Step 1: Write the failing tests:** `sceneProblems` for each bad prop above and a clean case; a `standin: true` shot of scene `Card` with a `file:` prop is a problem; `StandIn` is in `Root.tsx`'s scene list (read the file as text); the heading string builder (export a pure `standInHeading(forWhat)` from a `.mjs` next to the scene so the test needs no React) contains both "STAND-IN" and "illustration" and passes the `illustration-label` check from `tools/roughcut/lib/qa-heading.mjs` or wherever that rule reads headings (find it first).
- [ ] **Step 2: Run** `node --test tools/motion/test/standin.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the scene** with moving caption text (motion inside the shot, no hold longer than about 4 s). Check it with `yt motion render <list> --only <name> --still` in a scratch folder after `yt rec status`; wait for it in the foreground, look at the PNG.
- [ ] **Step 4: Run** `node --test tools/motion/test/standin.test.mjs tools/motion/test/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** (`git commit -m "Motion: a labelled StandIn scene and the standin flag" -- <paths>`).

### Task 17: Stand-ins never reach a final, and the early-render routine

**Files:**
- Modify: `tools/roughcut/qa.mjs`, `tools/roughcut/lib/qa-waivers.mjs` (`standin-in-final`), `skills/video-qa/SKILL.md`, the places that render or list shots (grep `shots` in `tools/roughcut/build*.mjs`, `tools/roughcut/lib/fcpxml.mjs`, `tools/roughcut/lib/slate.mjs`, `tools/motion/render.mjs`), `commands/paper-edit.md`, `docs/how-to/judge-a-storyboard.md`, `docs/how-to/render-motion-graphics.md`
- Test: `tools/roughcut/test/qa-standin.test.mjs` (new), `tools/roughcut/test/qa-rules-docs.test.mjs`, `tools/storyboard/test/docs.test.mjs`, `tools/roughcut/test/build.test.mjs`

**Interfaces:**
- Produces: rule `standin-in-final` (error, not waivable): `yt cut qa --final` and `yt build --final` refuse when the motion list holds a `standin: true` shot that maps to a beat, or when the cut still has a placeholder. Without `--final`, a build still treats a placeholder as the slate and never renders a stand-in shot into the cut: the FCPXML and the real preview use the slate; only the storyboard draft shows the stand-in.

- [ ] **Step 1: Grep** every place that renders or lists shots and write the list into the task commit message body. For each, decide: skip `standin` shots, or leave (renders for the storyboard only).
- [ ] **Step 2: Write the failing tests:** a final gate with a stand-in shot is refused; with a placeholder is refused; neither is refused without `--final`; a built FCPXML for a cut with a stand-in shot on a placeholder beat still uses the slate (assert no stand-in render path in the XML); `qa-rules-docs` includes the rule; docs test names the early-render command `yt motion render <motion.json> --only <name>` and the `standin` flag.
- [ ] **Step 3: Run** the four test files. Expected: FAIL.
- [ ] **Step 4: Implement** the rule and the skips. Write the process text in `commands/paper-edit.md` (early renders of scenes that need no recording; a stand-in shot is replaced, not kept, when the real scene exists; one shot per beat) and the matching how-to section, in plain short words.
- [ ] **Step 5: Run** `npm test`. Expected: PASS. Wait for it.
- [ ] **Step 6: Commit** (`git commit -m "Stand-ins never reach a final; the early-render routine" -- <paths>`).

The lead renders the first early scenes of the test case as the first use. That work lives in the owner's video folder, which this plan does not touch.

---

## Phase 5: after recording (design only, not built)

No tasks. Built when a recorded video exists, because the test case has none and no example can test it.

- Voice lane from `voicePieces` through `voicePlan`. The stale-timing fallback already exists from Task 4, and the title already says "recording, measured".
- A waveform only if the owner asks once they have seen measured lanes: decode to mono PCM, about 200 min and max pairs per line, one SVG path. Not built blind.
- Tests then: peaks of a known tone, a lane path that stays inside its box, and an escape test for the line text.

## Self-Review

- Spec coverage: header, numbers line, player, six lanes, index list, side panel (Tasks 6, 9, 13); interaction and pure functions (5, 6, 13); data sources and the shared helpers (2, 3, 4); status rules and the placeholder-with-shot order (8); early renders and stand-ins (16, 17); draft video, sidecar, stamp check, where it lives (11, 12, 13); temporary voice and `say` missing (10, 12); enforcement that the draft never reaches a final (14, 17); recording guard and its two gaps (12, 15); config and schema, including `sheetBeats` (1); docs and tests named in the spec's Tests section (7, 9, 13, 14, 17); Phase 0 scale check (1); Phase 5 design only. The spec's "page numbers equal a spawned `yt cut story --json`" test is in Task 2 plus Task 4.
- Known gap by design: the lead's first early renders of the test case are not a task, since that folder is read only here.
- Names checked across tasks: `analyzeCut`, `estimateVoice`/`voiceEnd`, `buildTimeline`, `laneLayout`/`timeToX`/`xToTime`/`beatAt`/`stepBeat`/`videoToTimeline`/`navSource`, `timelineHtml`, `makeDraft`/`readDraft`/`draftState`, `tts`/`wavSec`/`sayAvailable`, `pictureFor`/`voiceOverride`/`partStarts`/`partLens`, `draft-voice-in-final`, `standin-in-final`. Sidecar fields are the same in Tasks 12 and 13.
- Proportion: tasks give signatures, values and test assertions, not bodies. The one place left open on purpose is the exact status marks and the lane colours (spec: builder's call).
