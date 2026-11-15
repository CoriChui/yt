# Export check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Master settings applied by the Resolve import, `yt export check` on the owner's export, and a record that `yt packaging check` reads (W10).

**Architecture:** `runTimeline` writes `<output>/build/last-timeline.json` (name, frames, fps, beat spans, cut stamp). A new tool, `tools/export/export.mjs`, picks the newest export, runs mixcheck's two ffmpeg scans once (`measureMix`, which now also returns the ebur128 frames), judges the mix (`judgeMix`), the length against the timeline record and the loudness steps between beats (`loudnessSteps`), prints the lines and writes `<output>/build/export-check.json`. `yt packaging check` reads that record. The import file carries `masterPreset`; `yt_import.lua` applies it in a `pcall` and reports `master_preset=applied|refused|missing|off`.

**Tech Stack:** Node 22 ESM, node:test, ffmpeg (tiny lavfi fixtures), luajit for the Lua stub tests.

**Spec:** `workspace/features/export-check/spec.md`

## Global Constraints

- No new dependencies. Reuse mixcheck's ffmpeg arguments; no third scan.
- Config keys added only under `audio`, `export` and `resolve`, each with a `why`.
- Plain words, no em-dashes, never the vendor word of the assistant runtime or its instructions filename.
- Nothing writes, re-muxes or normalizes an export. The check never runs inside `yt build`.
- `loudness.maxStepLu` stays null.
- Never drive Resolve from a test or a tool here; the Lua is tested under luajit with a stubbed Resolve.

## Review Focus

- An export folder holding a half-written file or a dotfile: only `.mp4`/`.mov` that are not dotfiles count (test in Task 3).
- The export replaced after a pass (same name, new bytes): packaging compares size and mtime, so it errors (test in Task 5).
- A newer export added after the check: packaging names the newer file as unchecked (test in Task 5).
- A cut list edited after the export: the record's cut stamp no longer matches, packaging errors (test in Task 5).
- Resolve without the preset call, or the call throwing: the import goes on and the build prints one reminder line (test in Task 2).

---

### Task 1: Config keys and the timeline record

**Files:**
- Modify: `config/defaults.json` (add `export: { dir: "export", why }`, `resolve.masterPreset: "yt master"` and `resolve.why.masterPreset`)
- Create: `tools/export/lib/records.mjs`
- Modify: `tools/roughcut/build-timeline.mjs` (write the record for the main cut)
- Test: `tools/export/test/records.test.mjs`

**Interfaces:**
- Produces: `exportDir(config) -> string` (absolute; `export.dir` resolved against `paths.output`, `~` expanded); `lastTimelineFile(config)`, `exportCheckFile(config)` -> `<output>/build/last-timeline.json`, `<output>/build/export-check.json`; `timelineRecord({ timelineName, fps, beatFrames, labels, cutHash, list, now }) -> { timelineName, fps, frames, totalSec, beats: [{ n, label, start, end }], cutHash, list, builtAt }`; `readRecord(file) -> object|null` (null when missing; throws a plain Error naming the file when unreadable); `writeRecord(file, obj)`.

- [ ] Step 1: tests: defaults hold `export.dir === 'export'` and `resolve.masterPreset === 'yt master'` with a why each; `exportDir` for `export`, an absolute path and `~/x`; `timelineRecord` with beatFrames `[60, 90]` at 30 fps gives frames 150, totalSec 5, beats `[{n:1,start:0,end:2},{n:2,start:2,end:5}]`; a runTimeline build (placeholders, `gaps: true`, skipped without ffmpeg/DTD) writes last-timeline.json with the timeline name it returns and `cutStampOf` of the list, and a list other than cut.json does not write it.
- [ ] Step 2: run, see them fail.
- [ ] Step 3: implement; runTimeline writes the record only when `importFileName(file, root) === 'next-import.lua'`, using the whole-frame beat lengths it already computes (`beatSec * fps`).
- [ ] Step 4: `npm test` green.
- [ ] Step 5: commit.

### Task 2: The master preset in the import

**Files:**
- Modify: `tools/roughcut/lib/resolve.mjs` (`importFile` takes `masterPreset`), `tools/roughcut/build-timeline.mjs` (passes `config.resolve.masterPreset`), `tools/roughcut/resolve/yt_import.lua`, `tools/roughcut/lib/resolve-click.mjs` (`parseReport` reads `master_preset`; `masterPresetNote(r, name)`; `runResolve` appends the note to a good import's output)
- Test: `tools/roughcut/test/resolve.test.mjs`, `tools/roughcut/test/resolve-click.test.mjs` (or the file that already tests `runResolve`)

**Interfaces:**
- Produces: `importFile({ ..., masterPreset = null })` writes `masterPreset = "<name>"` or `masterPreset = ""`; report key `master_preset` in `applied | refused | missing | off`, plus `master_preset_error` when the call threw; `parseReport(text).masterPreset`; `masterPresetNote(r) -> string|null`.

Lua, after `SetCurrentTimeline`: off when the name is empty; else `pcall(function() return proj:ApplyFairlightPresetToCurrentTimeline(name) end)`; error -> `missing`, false -> `refused`, true -> `applied`. Never `error()`; the import goes on.

- [ ] Step 1: tests: `importFile` carries the name and `""` for null; luajit stub runs for applied, refused (returns false), missing (the stub has no method, so the call errors) and off, each leaving `hook_check` and `timeline` in the report; `masterPresetNote` is null for applied/off/absent and one line naming the preset and the how-to for refused/missing; `runResolve` output on a good import ends with that line.
- [ ] Step 2: run, fail. Step 3: implement. Step 4: `npm test`. Step 5: commit.

### Task 3: The export judgements

**Files:**
- Modify: `tools/audio/lib/mixcheck.mjs` (`measureMix` also returns `frames: parseEbur128(scanLog)`)
- Create: `tools/export/lib/check.mjs`
- Test: `tools/export/test/check.test.mjs`

**Interfaces:**
- Consumes: `timelineRecord` shape (Task 1), `parseEbur128`/`beatLoudness` (`tools/roughcut/lib/loudness.mjs`), `loudnessSteps`.
- Produces: `newestExport(dir) -> { file } | { error }` (errors: folder missing, no .mp4/.mov in it; dotfiles skipped; newest by mtime); `judgeLength(durationSec, timeline) -> check` (`name: 'length'`, fail when `|d - totalSec| > 1/fps + 1e-6`, text names both lengths in m:ss.s and frames); `judgeSteps(frames, timeline, maxStepLu, windowSec) -> check` (`name: 'steps'`; ok "none", warn for the largest step while the limit is null, fail above a set limit, beat times as timeline times); `summary({ checks, file, timelineName }) -> string` (`export check: PASS (2 warnings) for <file>, timeline "<name>"`, or FAIL).

- [ ] Step 1: tests: one frame off passes, two frames off fails with both lengths; a step of 8 LU with limit null warns naming beat 2 at its timeline time, with limit 6 fails, flat audio is ok; `newestExport` picks the newer of two, skips `.x.mov` and `.wav`, names a missing folder and an empty one; `summary` wording for pass, pass with warnings, fail; `judgeMix` on `{ i: -14, tp: -1.5 }` is all ok (pure).
- [ ] Step 2: fail. Step 3: implement. Step 4: `npm test`. Step 5: commit.

### Task 4: `yt export check`

**Files:**
- Create: `tools/export/export.mjs` (usage comment first), Modify: `tools/yt/lib/dispatch.mjs` (`export: 'export/export.mjs'`), `config/defaults.json` (`guard.heavyCommands` gets `\byt\s+export\s+check\b`)
- Test: `tools/export/test/export-cli.test.mjs`

**Interfaces:**
- Consumes: Tasks 1 and 3, `measureMix`, `judgeMix`, `isRecording`.
- Produces: the record `{ file, size, mtimeMs, cutHash, timelineName, pass, warnings, checkedAt, checks }` in `exportCheckFile(config)`. Refusals (OBS, no timeline record, no export, no audio stream, unreadable file) print one line to stderr, exit 1 and write no record.

- [ ] Step 1: tests with lavfi `.mov` fixtures (64x36 video, pcm audio): -14 LUFS passes and prints the summary with the timeline name and writes a passing record with size, mtime and cut stamp; -10 LUFS fails integrated and exit 1 with a failing record; volume 12 fails clipping; no file argument picks the newest in `<output>/export/`; a video-only file, no timeline record, a missing export folder and OBS recording each give their one line and no record; `--json` prints `{ file, pass, timeline, checks }`; `yt export check` matches a heavy command.
- [ ] Step 2: fail. Step 3: implement. Step 4: `npm test`. Step 5: commit.

### Task 5: Packaging reads the record

**Files:**
- Modify: `tools/export/lib/records.mjs` (`exportRecordProblem`), `tools/packaging/packaging.mjs`
- Test: `tools/export/test/records.test.mjs`, `tools/packaging/test/packaging.test.mjs` (existing passing tests write a fresh record)

**Interfaces:**
- Produces: `exportRecordProblem({ record, cutHash, stat, newest }) -> string|null`. stat: `{ size, mtimeMs }` of the recorded file or null; newest: the newest export path or null. Each message ends with the one command: `run yt export check`.

- [ ] Step 1: tests: no record, a failing record, a record for an older cut stamp, a record whose file changed (size or mtime) or is gone, a newer unchecked export: each a problem naming the cause; a fresh passing record: null. Packaging CLI: no record -> exit 1 with `export:` line; fresh passing record -> passes.
- [ ] Step 2: fail. Step 3: implement. Step 4: `npm test`. Step 5: commit.

### Task 6: Docs

**Files:**
- Modify: `docs/how-to/check-the-final-mix.md` (the export how-to: save the `yt master` preset by hand, export into `<output>/export/`, run `yt export check`, read the lines; `yt audio mixcheck` stays the plain measurement; the owner's one live check of the preset call), `commands/packaging.md` (one line), `tools/export/export.mjs` usage comment already done.

- [ ] Step 1: write; grep for em-dashes and the vendor word. Step 2: `npm test`. Step 3: commit.
