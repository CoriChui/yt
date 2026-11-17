# Framework evaluation implementation plan

> For agentic workers: use superpowers:subagent-driven-development (or superpowers:executing-plans) to build this task by task. Steps use checkboxes.

Goal: `yt eval` checks the whole yt chain on a frozen copy of episode 1, scores the helper agents on cases taken from the owner's recorded verdicts, and keeps a scorecard row per video.

Architecture: one new tool, `tools/eval/`, with pure libraries (manifest, compare, cases, scoring, history, glitches, scorecard) and a thin entry `eval.mjs`. The golden run reuses `buildSteps()` from `tools/roughcut/build.mjs`, filtered by step name, on a snapshot folder under `~/Movies/yt/_eval/`. The script never starts a helper agent: it prepares case folders and scores what the helpers wrote.

Tech: Node ESM (.mjs), node:test, `node tools/core/run-tests.mjs`. No new dependencies.

Spec: `workspace/features/framework-evaluation/spec.md` (approved by the owner 2026-11-18).

## Global constraints

- Nothing committed names the AI vendor or its instructions filename. No em-dashes in code text, docs or commits. Commit messages plain, no attribution lines.
- The real episode 1 folder (`~/Desktop/web/youtube/nes-rebuild`), its media and `sample/` are read only. Never read `nes-rebuild/research/`. The snapshot never copies or moves a recording or render.
- Tests use fixtures and the hermetic test home only. No test reads `~/Movies`, the nes-rebuild repo, runs a render, or starts an agent.
- Heavy work (`--full`): `taskpolicy -c background`, ffmpeg `-threads 6`, refused while OBS records (`isRecording` from `hooks/lib/context.mjs`) and while another heavy job runs (`heavyOutsiders` in `tools/rec/lib/session.mjs`).
- Every report uses timeline times (`m:ss.s`), never source times.
- Exit codes for `yt eval pipeline`: 0 same as baseline, 1 differences (a regression until the lead accepts), 2 snapshot broken or no baseline.
- No Resolve import, no motion render, no voice synthesis, no upload anywhere in `yt eval`.
- The baseline changes only with `--accept "<why>"`; the why goes to `history.jsonl`.
- A case's right answer is a recorded owner verdict. `case.json` without `record.file` and `record.words` or `record.date` is refused.
- Full suite: `YT_TEST_JOBS=4 taskpolicy -c background npm test`. Check first that OBS is not recording: `cd ~/Desktop/web/youtube/video-editing/sample && yt rec status` (the only command ever run in sample).

## Review Focus

1. A media file is moved or re-rendered after the snapshot: the run says "snapshot broken" with the file and exits 2, never prints a regression list. Test in Task 1.
2. Two light runs in a row on unchanged code differ only in volatile text (timeline names with a time, temp paths, timestamps, durations of steps): the compare must report no difference. Test in Task 2.
3. A helper's `output.json` is missing, empty or not JSON: that case scores as `no-output` (a fail with its reason), and the other cases still score. Test in Task 4.
4. `yt eval glitch` run outside a video folder, or with a time not in `m:ss.s`: refused with one line, nothing written. Test in Task 6.
5. A scorecard source is absent (no critic rounds, no timings, no measure row yet): the field is `null` with a reason, and the row is still written. Test in Task 7.

## Files

- Create `tools/eval/eval.mjs` (entry; usage comment at the top is the help text), `tools/eval/lib/{paths,manifest,snapshot,pipeline,timeline-clips,cases,score,history,prepare,glitch,card}.mjs`, `tools/eval/test/*.test.mjs`, `tools/eval/test/fixtures/`.
- Create `schema/eval-case.schema.json`.
- Modify `tools/yt/lib/dispatch.mjs` (`eval: 'eval/eval.mjs'`), `skills/video-qa/SKILL.md` (step 8), and create `docs/how-to/evaluate-the-framework.md`.

---

### Task 1: The probe, the snapshot and the manifest

The probe comes first and decides how much of episode 1 needs mapping. It is run by the implementer on a scratch copy, read only against the real files.

**Files:** create `tools/eval/lib/paths.mjs`, `lib/manifest.mjs`, `lib/snapshot.mjs`, `eval.mjs` (snapshot subcommand), tests `test/manifest.test.mjs`, `test/snapshot.test.mjs`; modify `tools/yt/lib/dispatch.mjs`.

**Interfaces (produces):**
- `evalRoot(config): string`: `<config.paths.outputBase>/_eval` (resolves to `~/Movies/yt/_eval`).
- `buildManifest(files: string[], { stat, hash }): { files: [{ path, size, mtimeMs, hash, full: boolean }] }`. Files under 50 MB (`FULL_HASH_LIMIT = 50 * 1024 * 1024`) get a full sha256; bigger ones get sha256 of the first and last 1 MB.
- `checkManifest(manifest, { stat, hash }): { missing: string[], changed: string[] }`.
- `mediaFiles(cut, { root }): string[]`: every path the cut list uses (media entries, motion renders resolved the way the timeline resolves them, music).
- `mapOldCut(cut): { cut, mapped: string[] }`: field renames from the old tool copy, only if the probe finds any. Returns the input unchanged and `mapped: []` otherwise.
- `snapshot({ name, cutFile, videoFile, audioDir, ocrCache, packagingDir, dest }): { written: string[], manifest }`. The packaging folder's text files (upload.json, description, candidates) are copied; its thumbnail goes in the manifest, not the copy.

- [ ] Step 1: Probe. Copy `nes-rebuild/video/scripts/ep1-cut.json` and `nes-rebuild/video/ep1/video.json` into a scratch folder, set the scratch video.json `output` to a scratch output folder, and run `yt cut lint`, `story`, `coverage`, `honesty` and `timeline` there. Then run `yt cut qa --beats 1 --gate` only if a preview exists already (do not render one). Write what failed and why into the task report. If a failure needs a change to how a foundation tool behaves (not a field rename in the copy), stop and report BLOCKED with the failures: the lead asks the owner.
- [ ] Step 2: Tests in `test/manifest.test.mjs`:
  - `small file gets a full hash, big file gets edge hashes` (fake `stat` with sizes 10 MB and 60 MB; assert `full` true and false).
  - `a missing file is listed as missing, a re-render with the same name as changed` (Review Focus 1).
  - `checkManifest on an unchanged set returns empty lists`.
- [ ] Step 3: Tests in `test/snapshot.test.mjs` on a fixture cut with two media files and one motion render: `snapshot copies the cut, the config, the voice folder and the OCR cache, and never a media file`; `mapOldCut leaves a current cut unchanged`; plus one test per rename the probe found.
- [ ] Step 4: Implement. `eval.mjs snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>]` writes `<evalRoot>/<name>/` with `cut.json`, `video.json` (its `output` pointed at `<evalRoot>/<name>/out`), `audio/`, `verify/ocr-cache.json`, `manifest.json`, and `notes.md` (what was mapped). It refuses to write over an existing snapshot unless `--replace`.
- [ ] Step 5: Run `node tools/core/run-tests.mjs 'tools/eval/test/*.test.mjs'` (the runner takes files or a quoted glob, not a folder) (expect all pass). Commit: "yt eval snapshot: a frozen copy of a video's cut with a manifest of its media".

### Task 2: The light golden run and the compare

**Files:** create `lib/pipeline.mjs`, `lib/timeline-clips.mjs`, `lib/history.mjs`, tests `test/pipeline.test.mjs`, `test/history.test.mjs`; modify `eval.mjs` (pipeline subcommand).

**Interfaces:**
- Consumes: `checkManifest`, `evalRoot` (Task 1); `buildSteps(cutFile, opts)` from `tools/roughcut/build.mjs`.
- Produces:
  - `LIGHT_STEPS = ['lint','story','coverage','verify','honesty','picture','timeline']`, `FULL_STEPS = [...LIGHT_STEPS, 'preview', 'qa']` (qa with `--all`).
  - `evalSteps(allSteps, { full, packaging }): Step[]` (filters `buildSteps` output by name, keeps order, and appends `{ name: 'packaging', argv: ['packaging', 'check', cutFile] }` when the snapshot has `packaging/upload.json`).
  - `normalize(text): string[]`: drops volatile parts (ISO times, `HH:MM` in timeline names, absolute temp paths under the run folder, step durations), trims, drops empty lines.
  - `timelineClips(file): [{ name, offset, start, duration }]` in seconds, rounded to the cut's frame rate.
  - `runResult({ steps: [{ name, ok, lines }], findings: [{ rule, beat, level }], clips, gate })`.
  - `compareRuns(baseline, current): Diff[]`, where a Diff is `{ kind: 'step'|'finding'|'clip'|'gate', what: string, at?: 'm:ss.s' }`.
  - `formatDiff(diffs): string`.
  - `appendHistory(file, row)`, `readHistory(file): Row[]`. Rows: `{ at, type: 'pipeline'|'agents'|'accept', ... }`.

- [ ] Step 1: Tests in `test/pipeline.test.mjs`:
  - `two runs with the same output and different times and temp paths compare equal` (Review Focus 2).
  - `a finding that appears is reported with its rule and timeline time`.
  - `a clip one frame longer is a difference; half a frame is not` (fps 60).
  - `a step that went from ok to failed is reported first`.
  - `evalSteps light drops focus, captions, times, preview and qa`.
  - `evalSteps adds the packaging check only when the snapshot has packaging/upload.json`.
- [ ] Step 2: Test in `test/history.test.mjs`: `accept appends its why and the next compare uses the new baseline`.
- [ ] Step 3: Implement `yt eval pipeline [<name>] [--full] [--accept "<why>"]` (name defaults to `ep1`): check the manifest (exit 2 with the list when broken), run the steps with cwd at the snapshot and output into `<snapshot>/runs/<stamp>/`, collect findings from `yt cut story --json` and from the QA report file when qa ran, read the timeline clips, compare with `<snapshot>/baseline/result.json`. No baseline: write nothing, exit 2 with "no baseline yet: run with --accept". `--accept` copies this run's `result.json` to `baseline/` and appends `{ type: 'accept', why }` to `<evalRoot>/history.jsonl`. Every run appends `{ type: 'pipeline', name, full, diffs: n, exit }`.
- [ ] Step 4: Run the eval tests (expect pass). Commit: "yt eval pipeline: the light golden run, compared with a saved good run".

### Task 3: Full mode and the escape replays

**Files:** modify `lib/pipeline.mjs`, `eval.mjs`; test `test/full.test.mjs`.

**Interfaces:**
- `heavyGuard({ recording, heavy }): string | null`: the refusal line, or null.
- `replays(snapshotDir): [{ id, cutFile, beats: number[], expectRule: string }]` read from `<snapshot>/replays.json`; an empty or absent file means no replays.

**Files also:** modify `tools/roughcut/preview.mjs` (ffmpeg args near line 48) and its test.

- [ ] Step 1: Tests: `full refuses while recording`; `full refuses while another heavy job runs and names it` (`heavyOutsiders` from `tools/rec/lib/session.mjs` on a fake `ps` text); `a replay passes when its rule fires on its beats and fails naming the rule when it does not` (fake QA report); `no replays file means no replays, not an error`; in the preview test, `preview ffmpeg args carry -threads 6`.
- [ ] Step 2: Implement: the preview's ffmpeg call gets `-threads 6` (no tool caps threads today; the owner's machine rule asks for it on every encode). `--full` runs the full steps under `taskpolicy -c background`, then each replay as `yt cut qa <cutFile> --beats <list> --gate` in the snapshot, recording pass or fail per replay in the result. Replay results are compared like findings.
- [ ] Step 3: Run the eval tests (`node tools/core/run-tests.mjs 'tools/eval/test/*.test.mjs'`). Commit: "yt eval pipeline --full: the preview and QA gate, and replays of glitches the owner found".

### Task 4: Cases and scoring

**Files:** create `schema/eval-case.schema.json`, `lib/cases.mjs`, `lib/score.mjs`, tests `test/cases.test.mjs`, `test/score.test.mjs`, fixtures `test/fixtures/cases/{critic,editor,hook,packaging}-1/`.

**Interfaces (produces):**
- `case.json`: `{ id, kind: 'critic'|'editor'|'hook'|'packaging', record: { file, date?, line?, words? }, inputs: string[], expect }`, refused unless `record.file` and one of `date` or `words` is set.
  - critic `expect`: `{ beats: string[] (labels), within: 3 }`. Output: a critic round (`schema/critic-round.schema.json`).
  - editor `expect`: `{ beat: string (label), change: 'removed'|'shorter'|'source', reach: 1 }`. Output: `cut.json`.
  - hook `expect`: `{ pick: string, within: 2 }`. Output: `{ ranked: string[] }`.
  - packaging `expect`: `{ pick: string, field: 'title'|'thumbnailText', within: 3 }`. Output: `{ ranked: string[] }`.
- `readCase(dir): { case, problems: string[] }`.
- `scoreCase(kase, outputs: (object|null)[], { before, checksOk, lineProblems }): { pass: boolean, results: [{ output: 1|2, pass, why }] }`. A case passes when any output passes. A null output is `{ pass: false, why: 'no-output' }`.
- Scoring rules:
  - critic passes when an expected label is among the `within` lowest scores, or named in `leaves`.
  - editor passes when the named beat changed the asked way (matched by label), no beat farther than `reach` from it changed, and `checksOk` is true.
  - hook passes when `pick` is in the first `within` of `ranked` (compared after trimming and lower-casing).
  - packaging passes the same way, and none of the top `within` has a `lineProblems` error.

- [ ] Step 1: Tests in `test/cases.test.mjs`: `a case without a record is refused`; `a case with an unknown kind is refused`; the four fixtures read clean.
- [ ] Step 2: Tests in `test/score.test.mjs`: one pass and one fail per kind; `editor fails when a beat two away changed`; `a missing or unparsable output scores no-output and the second output can still pass` (Review Focus 3); `packaging fails when a top-three title names the vendor` (inject `lineProblems`).
- [ ] Step 3: Implement. Run the eval tests (`node tools/core/run-tests.mjs 'tools/eval/test/*.test.mjs'`). Commit: "yt eval cases: the case format and scoring, no judge model".

### Task 5: Preparing and scoring an agent run

**Files:** create `lib/prepare.mjs`; modify `lib/history.mjs`, `eval.mjs`; test `test/agents.test.mjs`.

**Interfaces:**
- Consumes: `readCase`, `scoreCase` (Task 4); `appendHistory`, `readHistory` (Task 2); `lineProblems` from `tools/packaging/lib/check.mjs`.
- Produces:
  - `AGENT_FILES = { critic: ['agents/critic.md', 'skills/story-principles/cold-viewer.md'], editor: ['agents/editor.md'], hook: ['skills/story-principles'], packaging: ['skills/story-principles', 'tools/packaging'] }`.
  - `briefFor(kase, caseDir): string`: a fixed template per kind naming the input files, the agent file to follow, and the output file (`output.json`, or `output.2.json` for a re-run).
  - `prepareRun(cases, runDir): string[]` (case folders written, inputs copied, `brief.md` in each).
  - `dueKinds(history, changedSince: (paths, isoDate) => boolean): string[]`.

- [ ] Step 1: Tests: `prepare writes one folder per case with its inputs and a brief that names the output file`; `score reads output.json and output.2.json and appends one agents row with per-case results`; `the compare with the last run lists cases that went from pass to fail first`; `a kind never scored is due`; `a kind is due when its agent files changed after its last scored run` (fake `changedSince`).
- [ ] Step 2: Implement `yt eval agents prepare [--kind <k>] [--only <id,...>]` (cases from `<evalRoot>/cases/`, run folder `<evalRoot>/runs/<YYYY-MM-DD>-<n>/`; it prints each brief path for the lead), `yt eval agents score <run>` (editor cases: copy the snapshot to a temp folder, put the output cut in, run `yt cut lint` and `yt cut story`, `checksOk` when both exit 0), and `yt eval agents due` (`changedSince` uses `git log --since`).
- [ ] Step 3: Run the eval tests (`node tools/core/run-tests.mjs 'tools/eval/test/*.test.mjs'`). Commit: "yt eval agents: prepare case folders, score the helpers' answers, say which kinds are due".

### Task 6: The glitch log

**Files:** create `lib/glitch.mjs`; modify `eval.mjs`, `skills/video-qa/SKILL.md`; test `test/glitch.test.mjs`.

**Interfaces (produces):** `glitchRow({ time, what, owner, rule, now }): { at, time, what, owner?, rule? }`, `readGlitches(file): Row[]`. The file is `<video folder>/glitches.jsonl`.

- [ ] Step 1: Tests: `a row keeps the owner's words as given`; `a time not in m:ss.s is refused and nothing is written`; `outside a video folder the command refuses with one line` (Review Focus 4).
- [ ] Step 2: Implement `yt eval glitch "<m:ss.s>" "<what>" [--owner "<words>"] [--rule <id>]` in the current video folder.
- [ ] Step 3: Skill: in step 8 of `skills/video-qa/SKILL.md`, add after the scratchpad sentence: "Then count it: `yt eval glitch \"<timeline time>\" \"<what>\" --owner \"<the owner's words>\" --rule <rule id>`. Only glitches the owner found go in, never QA's own catches."
- [ ] Step 4: Run the eval tests (`node tools/core/run-tests.mjs 'tools/eval/test/*.test.mjs'`). Commit: "yt eval glitch: every glitch the owner reports is counted per video".

### Task 7: The scorecard

Starts only after `feature/channel-profiles` is merged into main and this branch is rebased on it. If it is not merged when this task comes up, park the task in the ledger and go on to Task 8.

**Files:** create `lib/card.mjs`; modify `eval.mjs`; test `test/card.test.mjs`.

**Interfaces:**
- Consumes: `channelPaths(config)` from `tools/core/lib/channel.mjs` (its `.ranks` path; the scorecard sits next to it as `scorecard.jsonl`), `readGlitches` (Task 6), `parseStore` from `tools/critic/lib/rounds.mjs`, `timingsFile(config, env)` from `tools/core/lib/timings.mjs` (gate rounds = build runs whose qa step ran, counted up to the lock), `readHistory` (Task 2), the measure ledger row and the scout forecast for the video's pitch id.
- Produces:
  - `workingHours(timestamps: string[], gapMin = 30): number`.
  - `cardRow(sources): { video, channel, at, glitches: { n, list }|null, gateRounds, criticRounds: { n, first, last }|null, tokens, hours, forecast, views48h, eval: { pipeline, agentsRun }, why: { [field]: string } }`.
  - `formatCards(rows): string` (one line per video).

- [ ] Step 1: Tests: `a missing source gives null with a reason and the row is still written` (Review Focus 5); `workingHours drops gaps over 30 minutes`; `gate rounds count only builds whose qa step ran`; `the row carries the channel id`.
- [ ] Step 2: Implement `yt eval card [<video folder>]`: with a folder, build and append its row and print it; without one, print `formatCards` for the channel. Tokens and session times come from the tokens tool's reader (export a small reader from `tools/tokens/tokens.mjs` if none fits; do not duplicate its parsing).
- [ ] Step 3: Run the eval tests (`node tools/core/run-tests.mjs 'tools/eval/test/*.test.mjs'`). Commit: "yt eval card: one scorecard row per video, nulls with reasons".

### Task 8: Docs, help and the full suite

**Files:** create `docs/how-to/evaluate-the-framework.md`; check the usage comment in `eval.mjs`.

- [ ] Step 1: The how-to, in plain short sentences: what each command does, when the lead runs it (golden run before merging tool changes, agent cases when `due` lists a kind, card at lock and after the 48-hour measure), what exit 1 and 2 mean, how to accept a baseline, where the data lives (`~/Movies/yt/_eval/`), and that cases need a recorded owner verdict. Link `compare-critic-rounds.md` and `measure-a-video.md`.
- [ ] Step 2: `yt help eval` prints the usage comment. Check it lists every subcommand and flag.
- [ ] Step 3: Full suite (see Global constraints). Expect 0 failures. Grep the branch diff for the vendor name and for em-dashes as separate commands; expect none.
- [ ] Step 4: Commit: "Docs: how to evaluate the framework".

---

## Lead steps after the tasks (not for an implementer)

1. Snapshot episode 1 for real: `yt eval snapshot ep1 --cut ~/Desktop/web/youtube/nes-rebuild/video/scripts/ep1-cut.json --video ~/Desktop/web/youtube/nes-rebuild/video/ep1/video.json --audio ~/Movies/yt/nes-rebuild-ep1/audio --ocr ~/Movies/yt/nes-rebuild-ep1/verify/ocr-cache.json` (plus `--packaging` if episode 1 has a packaging folder; check first).
2. First light run, read every finding, then `--accept "first baseline, episode 1 as shipped"`. One `--full` run when OBS is idle and no other heavy job runs, then accept it the same way.
3. Replays: check each episode 1 glitch row (scratchpad 2026-11-06 and 2026-11-08) for a cut version and a render that still exist; write `replays.json` for the ones that can be made, and list the rest with reasons in `notes.md`.
4. Cases: a helper drafts the inventory from the episode 1 records (bakeoffs, scratchpad, cut versions) into `~/Movies/yt/_eval/cases/`; the lead checks every record pointer against the record before keeping a case.
5. First agent run (one helper per case, fresh each), then `yt eval agents score`.
6. Episode 1 card: `yt eval glitch` rows backfilled from its scratchpad, then `yt eval card` on the episode 1 snapshot. Nulls stay nulls.
7. Report to the owner: golden run result, case count per kind and the first scores, the episode 1 row.
