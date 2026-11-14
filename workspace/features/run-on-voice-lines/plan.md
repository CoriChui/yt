# Run-on voice lines Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the editor mark a voice line that runs on over silent beats (`voiceSpan`) or a sentence split across two beats (`voiceContinues`), and make every voice tool read the line's time the same way.

**Architecture:** One helper, `tools/roughcut/lib/voice-runs.mjs`, turns the raw beats into per-beat arrays (who owns this beat's time, where the line's group ends, which reading it belongs to). readCut checks the fields with the helper's problems list. Every tool (script, estimate, retime, voicePieces, tighten, captions, booth, voice-mix) reads groups and readings only from the helper. A beat that is not part of a run-on takes exactly the old code path, so old cut lists give byte-equal output.

**Tech Stack:** Node 22 ESM, node:test, no new dependencies.

**Spec:** `workspace/features/run-on-voice-lines/spec.md`

## Global Constraints

- No new dependencies. Plain words, no em-dashes, never the vendor word, in code, docs and commits. No attribution lines in commits.
- Without `voiceSpan` and `voiceContinues` every output is byte-equal to today's (golden test, Task 1).
- `cut-hash.mjs` and `picture-sync.mjs` changes stay small and listed (another session owns them).
- New config key `audio.joinGapSec` 0.1 with a why, listed in `schema/video.schema.json`.
- `npm test` green at the end of each task; one commit per task.

## Words used below

- **group** of voiced beat i: beats i .. i + voiceSpan (just i without voiceSpan).
- **reading**: a voiced beat, then every voiced beat that continues it (`voiceContinues`), with their groups. A reading of one beat is the old case.

## Review Focus

1. A pair where only one half was heard (the other line never read): each heard half falls back to the old placement and fit, no crash. Test in Task 4 (voicePieces) and Task 3 (retime).
2. `voiceContinues: false` and a missing field mean the same thing: no change in any output or fingerprint. Tests in Tasks 1 and 8.
3. A reading whose beats are not all footage (a placeholder in the group): retime grows instead of slowing. Test in Task 3.
4. Running retime twice on its own output changes nothing for a group (idempotent). Test in Task 3.
5. A line in a group that the voice-mix warning would flag for running past its first beat: it must compare with the reading's end. Test in Task 4.

---

### Task 1: Golden outputs, the helper, the schema and readCut

**Files:**
- Create: `tools/roughcut/lib/voice-runs.mjs`
- Create: `tools/audio/test/run-on-golden.test.mjs`, `tools/audio/test/fixtures/run-on-golden.json` (made from today's code, before any change)
- Modify: `schema/cut.schema.json` (beat properties), `tools/roughcut/lib/cut.mjs` (readCut)
- Test: `tools/roughcut/test/voice-runs.test.mjs`

**Interfaces:**
- Produces: `voiceRuns(beats) -> { owner: number[], groupEnd: number[], continues: number[], continuedBy: number[], reading: number[], readingEnd: number[], any: boolean }`. All arrays by beat index, -1 for "none". `owner[i]`: the voiced beat whose group holds beat i (i itself for a voiced beat). `groupEnd[v]`: last index of v's group (voiced beats only). `continues[v]` / `continuedBy[v]`: the pair links between voiced beats. `reading[i]`: first voiced beat of the reading that holds beat i. `readingEnd[h]`: last beat index of reading h (set on the head). `any`: some beat uses either field. Never throws; bad values are ignored (readCut reports them).
- Produces: `voiceRunProblems(beats) -> [{ i, message }]`, used by readCut with its usual `where` prefix.
- Produces: `isRunOn(runs, h) -> boolean` (reading h covers more than one beat).

- [ ] Step 1: write `run-on-golden.test.mjs` and its fixture from the current code: on the retime test cut (with a source-length cap, a joined slice and a placeholder) record `voiceoverScript` (text, cues), `estimateVoice`, `retimePlan` (cut, beats, report), `voicePieces` (without `toTimeline`, plus `toTimeline(from)`), `finalCaptions`, `tightenPlan` (motion stubbed), `boothLines` and `beatHashes`. The test compares the new outputs with the fixture with `deepEqual`. It passes now; it is the anti-goal guard for every later task. Add the same cut with `voiceContinues: false` on one beat: same outputs, same hashes.
- [ ] Step 2: failing tests in `voice-runs.test.mjs`:
  - `voiceRuns` on a cut with `voiceSpan: 3` on beat 0 and beats 4/5 a pair: owner `[0,0,0,0,4,5]`, groupEnd `[3,-1,-1,-1,4,5]`, continues of 5 is 4, reading `[0,0,0,0,4,4]`, readingEnd of 4 is 5.
  - readCut errors, each naming both beats: a span over a voiced beat, over an `ownSound` beat, past the last beat; `voiceSpan` on a beat with no voice; `voiceSpan` 0, 9 or 1.5; `voiceContinues` with no voiced beat right before (a silent beat between), on the first beat, on a beat without voice; `voiceContinues` right after a group's last beat is fine.
  - readCut keeps `voiceSpan` and `voiceContinues: true` on the read beat.
- [ ] Step 3: run them, watch them fail.
- [ ] Step 4: implement the helper, call `voiceRunProblems` from readCut, add both fields to the schema (`voiceSpan` integer 1 to 8, `voiceContinues` boolean).
- [ ] Step 5: `npm test` green, commit "Cut list: voiceSpan and voiceContinues, checked by readCut".

### Task 2: The speed check over the group

**Files:** Modify `tools/audio/lib/script.mjs`, `tools/roughcut/lib/voice-estimate.mjs`. Test: `tools/audio/test/script.test.mjs`, `tools/roughcut/test/voice-estimate.test.mjs`.

**Interfaces:** Consumes `voiceRuns`. `voiceoverScript` line rows keep their shape; a voiced line's `length` is its group's length, its `wpm` is the reading's words over the reading's length; a beat inside a group is flagged `runs on` instead of `silent`. `estimateVoice` entries keep their shape; `beatEnd` is the group's end.

- [ ] Step 1: failing tests: a 12-word line over four 1.5 s beats (`voiceSpan: 3`) has wpm 120 and no flag; the same line on one 1.5 s beat is `too fast` (480). A pair "For sound, I asked for things the NES could actually play," / "plus a test screen so I could hear every one of them." over two 2 s beats gets one wpm for both (21 words over 4 s, 315, flagged), and over two 4 s beats passes. `estimateVoice` on the group: `beatEnd` is 6, `over` 0 for a line that ends at 5.
- [ ] Step 2: watch them fail. Step 3: implement. Step 4: `npm test`, commit "Speed check: a line is timed over its group and a pair as one reading".

### Task 3: Retime fits a reading across its beats

**Files:** Modify `tools/audio/lib/retime.mjs` (`retimePlan`). Test: `tools/audio/test/retime-run-on.test.mjs`.

**Interfaces:** Consumes `voiceRuns`, `isRunOn`. A reading of one beat runs the old code unchanged. For a run-on reading with head h (all lines heard):
- need = voiceAt(h) + the sum of its lines' spoken lengths + joinGapSec per join + tail; frames = the sum of the reading's beats' frames. `voiceAt` is set on h only (a continuing line has none).
- extra frames are shared by the beats in proportion to their frames (floor, then the rest to the largest remainders, earliest first).
- slow when `minSpeed < 1`, every beat is a clip, none is `ownSound`, and some beat k of the reading, grown by its share, would replay the opening of beat k + 1 (the old `joined` rule). Each beat gets `speedForFrames(durSec, fps, frames + share)` and `speedBy retime`; if any speed is under `minSpeed`, nothing but voiceAt changes and the report says it needs a hold or a shorter line.
- else grow: each beat by its share, capped by its own source (`sourceLen`), the shortfall reported as held frames.
- `beats` output: the head's entry carries `needFrames`, `reading: [beat numbers]`; every other beat of the reading that changed gets its own entry `{ beat, heard: true, needFrames: 0, addFrames, heldFrames, set, line: h + 1 }`. One report line per reading.
- A run-on reading with an unheard line falls apart: each heard line is fitted alone over its own group.
- joinGapSec read as `config?.audio?.joinGapSec ?? 0.1`.

- [ ] Step 1: failing tests: a 12-word line read in 5.4 s over four 1 s clips from different sources grows them by shares in proportion (needFrames at 30 fps, sum of growth = needFrames - 120, each beat's `dur` changed); four 1.5 s slices of one continuous recording are slowed by one shared factor, each speed within 0.001 of the others; a slow-down under `minSpeed` changes nothing but voiceAt; a placeholder in the group grows instead of slowing; a beat's source cap holds and is reported; a pair over two beats fitted with one need (the gap counted once as 0.1 s); running retime again on the result changes nothing; a pair whose second line was never heard fits the first line alone.
- [ ] Step 2: watch them fail. Step 3: implement. Step 4: `npm test` (golden included), commit "Retime: a run-on line is fitted over its whole group".

### Task 4: voicePieces joins a pair; audio.joinGapSec

**Files:** Modify `tools/audio/lib/retime.mjs` (`voicePieces`), `tools/roughcut/lib/voice-mix.mjs` (overrun warning), `config/defaults.json`, `schema/video.schema.json`, callers that pass lead and tail (`tools/audio/audio.mjs`, `tools/roughcut/lib/qa-transcript.mjs`, `tools/packaging/lib/check.mjs`, `tools/roughcut/lib/voice-mix.mjs`). Test: `tools/audio/test/retime-run-on.test.mjs`.

**Interfaces:** `voicePieces(raw, read, spans, { lead, tail, recordingSec, joinGap = 0.1 })`. For a heard line c that continues heard line p: p's piece ends at its last word (no tail); c's piece starts `min(lead, joinGap)` before its first word, and the first word lands `joinGap` after p's last word on the timeline, wherever the cut is. The midpoint clamps stay. Anything else is placed as today.
- Config: `audio.joinGapSec: 0.1`, and `audio.why.joinGapSec` (schema gets `joinGapSec` number 0 to 2 and `why` object).
- voice-mix warns only when a line runs past its reading's end.

- [ ] Step 1: failing tests: a pair read with a 0.8 s pause: piece 1 `durFrames` ends at its last word, piece 2's first word at `toTimeline(p.to) + 0.1`, piece 2 starts 0.1 s before its first word; the same with `joinGap: 0.2`; a pair whose first half was not heard places the second as today; a group line that runs into its second beat gives no voice-mix warning (pure function test on the warning list helper).
- [ ] Step 2: watch them fail. Step 3: implement, pass `joinGap: config.audio.joinGapSec` from the callers. Step 4: `npm test`, commit "Voice: a split sentence plays as one, 0.1 s between its halves".

### Task 5: Tighten uses the group's end

**Files:** Modify `tools/audio/lib/tighten.mjs`. Test: `tools/audio/test/tighten.test.mjs`.

**Interfaces:** the beat tightened after a line is `groupEnd` of the line's beat (its own beat when there is no group). `tightenPlan` opts gain `joinGap` passed on to `voicePieces`.

- [ ] Step 1: failing test: a line with `voiceSpan: 2` and a long pause after it: the change is on the group's last beat, never the voiced beat; a pair is never tightened between its halves.
- [ ] Steps 2 to 4 as above; commit "Tighten: a run-on line's pause is closed at its group's end".

### Task 6: Captions run on

**Files:** Modify `tools/audio/lib/final-captions.mjs`. Test: `tools/audio/test/final-captions.test.mjs`.

**Interfaces:** `finalCaptions(words, raw, read, spans, { lead, tail, slack, joinGap })`. Words of a run-on reading are grouped by reading (key `r<h>`), not by piece and beat, and a cue ends at most at the reading's end plus slack. Old cuts keep the `${piece}:${beat}` keys.

- [ ] Step 1: failing tests: a short pair gives one cue that starts before the cut and ends after it; a 12-word line over a 4-beat group gives cues that run past the first beat's end; a line without run-on is still clipped at its beat end plus slack.
- [ ] Steps 2 to 4; commit "Captions: a run-on line is captioned across its beats".

### Task 7: The booth gives the group's time and shows a pair as one card

**Files:** Modify `tools/voice/lib/booth-lines.mjs`, `tools/voice/lib/booth-page.html` (the line markup and two CSS rules). Test: `tools/voice/test/booth-lines.test.mjs`.

**Interfaces:** booth lines keep one line per voiced beat (takes, approvals and assemble stay keyed by line). A line's `slotEnd` is its group's end less `tail`; the first half of a pair ends at its group's end (the cut, no tail) and gets `joinsNext: true`; the second half starts at its beat start (the cut, no lead) and gets `continues: true`. The page draws a `continues` line flush under the one before, with a dashed rule and "cut" at the join.

- [ ] Step 1: failing tests: slot over a `voiceSpan: 3` group ends at the group's end minus tail; a pair's slots meet at the cut; the flags are set; `assemblePlan` joins the two lines of one take read in one run into one piece.
- [ ] Steps 2 to 4; commit "Booth: a run-on line gets its group's time, a pair reads as one card".

### Task 8: Fingerprint, and picture-sync pinned

**Files:** Modify `tools/roughcut/lib/cut-hash.mjs` (header comment and `seen`). Test: `tools/roughcut/test/cut-hash.test.mjs`, `tools/audio/test/picture-sync.test.mjs`.

**Interfaces:** `seen()` adds `voiceSpan` when defined and `voiceContinues: true` when true, on footage and placeholder beats. The header lists voiceAt, ownSound, voiceSpan, voiceContinues.

- [ ] Step 1: failing tests: adding, changing and removing `voiceSpan` changes that beat's hash only; same for `voiceContinues: true`; `voiceContinues: false` changes nothing. Picture-sync test: a number said over the third beat of a group is found on that beat's `numbersShown` (this one passes at once; it pins behaviour).
- [ ] Steps 2 to 4; commit "Fingerprint: voiceSpan and voiceContinues make an approval stale".

### Task 9: Docs

**Files:** Modify `docs/how-to/time-the-voice.md` (a section "A line that runs on across beats"), `agents/editor.md` (one rule line).

- [ ] Write both, run `npm test` (the docs rules test), commit "Docs: run-on voice lines".
