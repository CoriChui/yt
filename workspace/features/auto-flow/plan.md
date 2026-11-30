# Automatic flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A video folder that has `flow` in its `video.json` tells every session where it stands, and, with `flow.drive`, sends the session on to the next agent step until an owner stop.

**Architecture:** A pure stage reader in `tools/flow/lib` turns the files of a video folder into a list of stages. `yt flow` prints it and records runs. The existing `hooks/guard.mjs` calls the same reader on new and old hook events. Every hook part fails open, and a folder without `flow` behaves as today.

**Tech Stack:** Node ESM, node:test, the existing core, storyboard, rec, tokens and voice libraries. No new dependency.

**Spec:** workspace/features/auto-flow/spec.md

## Global Constraints

- `flow` absent from `video.json` means today's output and exit codes exactly, gates included.
- Session start at most 1,500 characters with today's summary inside, prompt line 200, Stop reason 600.
- Hooks never run `yt rec status`, never spawn a process, and never write outside `flow/` and `scratchpad.md`.
- Caps in weighted units: 10,000,000 between two owner messages, 150,000,000 for the video. `flow.cap` overrides them as `{ between, video }`.
- No gate here has a waiver an agent can write. The voice mode of a video is never switched by a tool.
- No runtime or vendor name in foundation files, no em-dashes, no attribution lines in commits.
- Every commit message plain, one line. Heavy test runs under `taskpolicy -c utility` with `YT_TEST_JOBS=6`.

## Review Focus

- A finished video switched on: nothing already done is ever driven again (Task 2, baseline tests on the gta6 and motion-design-comparison fixtures).
- A half-written or broken JSON file (`flow/state.json`, `hook/pick.json`, `voice-draft.json`): the reader names the file and a hook stays silent (Tasks 1 and 3).
- Two sessions in one folder: only the lease holder is sent back, and a lease is never stolen while live (Task 6).
- The owner's own question, pause or "no" ending a turn: the session is never sent back (Task 6).
- A folder path with spaces, or a video folder nested in another repo: the right root is read, nothing outside it is written (Tasks 1 and 3).

## Files

- `tools/flow/flow.mjs`: the command.
- `tools/flow/lib/config.mjs`: `flowOf(config)`. `inputs.mjs`: hashes and the beats source. `stages.mjs`: the reader. `state.mjs`: state, runs, baseline, pause. `text.mjs`: the printed text. `spend.mjs`: the cap. `lease.mjs`, `turn.mjs`, `drive.mjs`: the Stop decision. `agent-files.mjs`: agent front matter and the start and stop checks.
- `hooks/lib/flow-hooks.mjs`: the only file `guard.mjs` imports for the flow.
- `tools/flow/fixtures/{ep2,gta6,mdc}`: trimmed copies. Test titles and lines are shortened, no private text.
- `tools/roughcut/lib/voice-source.mjs`: where a voice line comes from.
- `agents/beat-checker.md`: the beat check's own agent.

---

### Task 1: the stage reader

**Files:** create `tools/flow/lib/{config,inputs,stages}.mjs`, `tools/flow/fixtures/*`, `tools/flow/test/stages.test.mjs`; modify `config/defaults.json` (`"flow": null`), `schema/video.schema.json`, `tools/channel/test/parity.test.mjs` (normalize, allowed).

**Interfaces, produced:**
- `flowOf(config)` -> null when off, else `{ beats, drive, cap: { between, video } }`.
- `beatsSource(root, config)` -> `{ kind: 'planned'|'cut'|'none', file, beats: [{ label, text }], hash }`. Planned while `flow.beats` is set and `cut.json` is not newer than the last stopped recording. A planned beat's label is `label`, else `title`.
- `lastStop(stateDir)` -> ms or null, moved out of `momentsNote`.
- `readStages({ root, config, state, now, env })` -> `[{ id, state, why, by, how, evidence, hash, doneAt }]`. `state` is one of done, stale, missing, failed, owner, skipped. `by` is agent or owner.
- `nextStep(stages)` -> the first stage that is not done or skipped, or null.
- Ids in order: start, hook, candidates, brief, data, record, moments, cut, draft, lines, storyboard, voice, sound, build, readings. With planned beats in lines mode, draft and lines come before record.

**Rules the tests pin:**
- [ ] hook: no candidates -> missing, by agent; no pick -> owner; pick id not in candidates -> stale.
- [ ] candidates: no file -> missing; `pick` null -> owner; the hook pick changed after the recorded hash -> stale; no record and older than `hook/pick.json` -> stale, why ends `by time`.
- [ ] brief: the untouched template -> missing, why names the sections; a draft in another file does not count.
- [ ] data: no `outliers.md` -> missing; an `o:` ref of the picked hook in none of the `hook/outliers*/outliers.md` -> missing and named; refs spread over two folders -> found; before recording a `flow/data-check.json` whose `beats` is another hash -> stale; no beats yet -> done on the outliers alone; after recording `hook/check.json` newer than the pick and the beats.
- [ ] record: owner until a recording stopped after the pick. moments: missing or older than that stop -> missing or stale, by agent.
- [ ] draft: lines mode without facts or a draft -> missing; labels in the draft that are no beat's, or beats with no entry -> stale and named; facts with no beat and beats with no facts named in `why`; free mode wants `<output>/audio/voice-sheet.md`. Free mode with a draft file, or planned beats that carry voice lines -> owner, why says it is a conflict and that nobody switches the mode.
- [ ] lines: an unpicked beat -> owner. storyboard: no sheet for the cut -> missing; sheet and no live approval -> owner; approved -> done with `doneAt` the approval's time.
- [ ] sound: proposal stamp not current -> stale; no picks -> owner; a cut with music or effects and no proposal counts as done.
- [ ] build: no green build on this cut -> missing; green and imported -> owner (final watch); a passing export check of this cut or `measure/shipped.json` -> done.
- [ ] readings: nothing before upload -> owner; 48 h or 7 d past due with no file -> missing, by agent yt:analyst.
- [ ] a stage with a `state.mismatch` -> failed; two failed runs on the same hash -> failed.
- [ ] a broken JSON file -> that stage is owner, why names the file, no throw.
- [ ] fixtures: ep2's next step is the brief, gta6 and mdc stages as listed in the test, root path with a space.

Run `taskpolicy -c utility node --import ./tools/core/test/hermetic.mjs --test tools/flow/test/*.test.mjs tools/channel/test/parity.test.mjs`. Commit `yt flow: the stage reader`.

### Task 2: `yt flow`, its state and the baseline

**Files:** create `tools/flow/flow.mjs`, `tools/flow/lib/{state,text,spend}.mjs`, `tools/flow/test/{state,spend,cli}.test.mjs`; modify `tools/yt/lib/dispatch.mjs`, `templates/project/gitignore` (`flow/state.json`, `flow/lease.json`), the scaffold (`"flow": {}` for new videos), docs `docs/how-to/follow-the-flow.md`.

**Interfaces, produced:**
- `readState(root)` / `writeState(root, fn)` (temp file and rename): `{ runs: [{ stage, hash, start, end, ok, why, session, spent }], paused, mismatch, crossed, printed, ownerAt, sent }`.
- `ensureBaseline({ root, stages, rawCut })` -> writes tracked `flow/baseline.json` once: `{ at, skipped, accepted: { id: hash }, lines }` and pauses the flow when `skipped` or `lines` is not empty, so the owner sees it first. `yt flow resume` starts it.
- Skipped: no evidence and before the furthest stage with evidence. brief and data are skipped only when a storyboard approval exists.
- `flowText(stages, opts)` (1,500), `promptLine(before, after)` (200 or null), `stopReason(stage)` (600).
- `spent({ root, state, since })` -> weighted units of the runs' windows; `overCap(flow, state, totals)` -> null or the sentence. `windowUsage(files, from, to)` scans message times with tokens' WEIGHTS, each message id once, main and helper logs, the folder's project and the foundation worktrees' ones.
- Commands: `yt flow [--json]`, `start <stage>`, `end <stage> [--failed "<why>"]`, `pause "<words>"`, `resume`, `accept <stage> "<owner's words>"` (a mismatch or failure the owner took).

**Tests:** off folder: `yt flow` says off, exit 0, writes nothing. start then end stores hashes and `spent`. end on a stage still missing is a failed run. Third start on the same inputs after two failures refuses. pause without words refuses. gta6 and mdc baselines skip moments and the draft, accept the rest and leave `nextStep` at an owner stage or null. A window counts a repeated message id once and nothing before start. A cap of 10 stops with the number in the sentence. Text limits hold on a fixture with 60 scratchpad items. Commit `yt flow: commands, baseline and the token cap`.

### Task 3: session start and prompt

**Files:** create `hooks/lib/flow-hooks.mjs`, `hooks/test/flow.test.mjs`; modify `hooks/guard.mjs`.

**Interfaces, produced:** `flowSessionStart(ctx, input, summary)` -> text (today's summary when off); `flowFolders(cwd, env)` -> lines for flow-on unshipped folders up to three levels down (skips home, `/`, dot folders and node_modules, at most 400 folders read); `flowPrompt(ctx, input)` -> line or null.

**Tests:** off output is byte for byte today's. On: at most 1,500, slug line and open items kept, stages after them. A `startup` or `clear` start records `crossed` for a done boundary stage (storyboard, build); `compact` and `resume` do not. Prompt: null when nothing changed, at most 200 once when it did, merged with the capture note in one JSON; a human prompt sets `ownerAt`, a wrapped one does not. Started in a parent folder: one line per folder. A broken state file: no flow text, exit 0. Commit `Flow lines at session start and on a prompt`.

### Task 4: agent start and stop checks, the hook wiring

**Files:** create `tools/flow/lib/agent-files.mjs`, `tools/flow/test/agent-files.test.mjs`; modify `hooks/guard.mjs`, `tools/install/lib/render.mjs` (Agent matcher -> pre-agent, SubagentStop -> agent-stop, Stop -> stop), `tools/doctor/lib/checks.mjs` (`checkFlow`: flow on and a hook missing -> "run ./install again").

**Interfaces, produced:** `agentFile(name)` -> `{ name, model, effort }`; `actsAs(prompt)` -> agent name or null; `startNote(toolInput)` -> line or null; `stopCheck(input)` -> `{ agent, wanted, got, line }` or null. Type from `agent-*.meta.json` `spawnedAgentType ?? agentType`, effort from `input.effort.level`, then meta, then the log; model from the log. Stage of an agent: script-writer draft, moments-miner moments, sound-designer sound, beat-checker data, analyst readings.

**Tests:** a general agent with "agents/script-writer.md" in its prompt gets the note, our own type and an unrelated prompt get none, the call is never refused. script-writer at medium: line, scratchpad row, `mismatch`; at high: nothing and an older mismatch cleared. No effort anywhere: only type checked, no mismatch. Folder off: nothing. New events fail open in a video folder with a broken config. Doctor warns. Commit `Check which agent runs a step, and at what effort`.

### Task 5: gates, the beat checker, skills and rules

**Files:** create `tools/roughcut/lib/voice-source.mjs`, `agents/beat-checker.md`, tests beside; modify `tools/storyboard/storyboard.mjs` (approve), `tools/roughcut/build.mjs` (draft warning, final refusal), `tools/voice/lib/sheet.mjs` (a fact whose beat is gone stays out, named in the warning as today), `tools/voice/lib/draft.mjs` (version id used by an older pick), `skills/{build,paper-edit,shorts}/SKILL.md`, `commands/hook.md`, `agents/editor.md`, `AGENTS.md` (gate bullet: brief with the storyboard, the flow bullets), `tools/yt/test/rules-split.test.mjs`, `docs/how-to/`.

**Interfaces, produced:** `unsourcedLines({ raw, draft, owner, baseline })` -> `[{ label, line }]`; `ownerLines(root, config)` -> the normalized owner lines (facts of kind owner, `voice-changes.json` words, the free take's transcript); `storyboardInputsGate(root, config)` -> `{ ok, message }`.

**Tests:** approve refuses a blank brief and a missing data check, passes when skipped, unchanged when off. A picked line, an edited line and an owner line are sourced; spaces and curly quotes don't matter; one changed word is unsourced. Final build refuses before any step and names the beat by timeline time; draft build warns. Baseline lines pass, a changed one doesn't. Lines mode and free mode both. Skill and rules tests pass. Commit `Gates: brief, data check and the source of every voice line`.

### Task 6: the Stop hook, behind `flow.drive`

**Files:** create `tools/flow/lib/{lease,turn,drive}.mjs`, `tools/flow/test/{lease,turn,drive}.test.mjs`; modify `hooks/lib/flow-hooks.mjs`, `hooks/guard.mjs`.

**Interfaces, produced:** `takeLease(root, session, now)` -> bool, 30 quiet minutes; `readTurn(transcriptPath, root)` -> `{ startedBy: 'owner'|'task'|'peer'|'unknown', touched, asked, denied, plan }` from the last 4 MB, unknown when the turn's start is not inside it; `decide(facts)` -> `{ block: stage }` or `{ stop: reason }`, pure; heavy and render locks read by owner.json and pid only.

**Tests:** one per condition in the spec's list, each flipping only that condition from a blocking base case. Also: a message ending in a question, a question in the middle of the last paragraph, a denied tool call, AskUserQuestion open, ExitPlanMode open, a background task, a peer-started turn, a task-started turn that blocks, the same stage and hash twice, drive off, over cap (says what it spent once), past a boundary with and without a newer handoff, a live lease of another session, an expired one, a recording running, a stale lock with a dead pid, a missing transcript. Commit `The Stop hook sends a session on, behind flow.drive`.

### Task 7: whole branch

- [ ] `YT_TEST_JOBS=6 taskpolicy -c utility npm test`; only the two known failures of main.
- [ ] `yt flow` by hand on copies of ep2, gta6 and motion-design-comparison with flow switched on in the copy.
- [ ] One fresh reviewer (opus) on the whole branch with the spec and this plan; fix what it finds with a test each.
- [ ] Merge to main, remove nothing else, report: `./install` once, a fresh session, ep2's one-line edit is the owner's.

## My calls in this plan

- "Cut locked" has no file that shows it, so the boundaries the reader sees are after the storyboard and after the build.
- Only flow-on folders are listed from a parent folder.
- A baseline pauses the flow until `yt flow resume`, which is how the owner sees it before the first drive.
- brief and data are not skipped while nothing is approved, so ep2's blank brief is still caught.
