# Handoff: capture switch build

The first builder compacted, so a fresh one takes over here. Read `spec.md` and `plan.md` in this folder first. The plan's
"Calls the spec left open" list holds every decision made so far; keep to it.

## Rules from the lead's brief

- Work only in this worktree (`yt-worktrees/capture-switch`, branch `feature/capture-switch`). Never edit or cd into the
  main checkout `video-editing/`: another session has uncommitted work there. Use absolute paths.
- The nes-rebuild ep2 `world/` folder is read only (it is the model for `replays/` and the cards).
- Build all of the spec except Roll-out (the lead does that). Don't touch `channels/story` or
  `channels/agent-devlog/config.json`.
- Owner is away: where the spec leaves a choice, make it, add it to the plan's list, go on.
- Keep edits to `config/defaults.json` and `schema/video.schema.json` small (one key, no reflow): others edit them too.
- Tests use temp folders and `YT_*` overrides, never real video folders, the real output folder or OBS. Heavy runs:
  `taskpolicy -c utility`, `--test-concurrency=6`.
- Commits: plain, like `git log --oneline -15`. No attribution lines, no em-dashes, never the vendor or runtime names in
  a commit or a committed file (the hook event name in code is the one exception). `tools/core/test/foundation.test.mjs`
  fails on the runtime's dot-folder name anywhere in the repo. Don't merge or push.
- Final report to the lead under 15 lines: the video.json JSON for each freeze kind, the commands, what the hooks do,
  what final turns off, the commits, test counts, the open calls made, anything not done. Say a handoff was written.

## Done

- Task 1 (8fc5e86): `capture` in defaults, video and channel schemas; `replayOf` on cut beats; `widenCapture` in
  `tools/core/lib/project.mjs` turns the bare string into `{ mode }` in the defaults, channel and video layers.
  `tools/channel/test/parity.test.mjs` now allows the new `capture` key.
- Task 2, first half (a1fdd67): `tools/capture/lib/settings.mjs` (`captureSettings`, `isFinal`, `OFF_LINE`,
  `exitIfOff`) and `tools/capture/lib/store.mjs` (`capturePaths`, cards.jsonl and cards.md, state.json, prompts.jsonl,
  flags.jsonl, `takeLock`, `localIso`). Tests: `tools/capture/test/store.test.mjs`.

- Task 2, second half (9019a3b): `tools/capture/lib/freeze.mjs` (`freezeState`, `signature`, `trackedPaths`,
  `isTracked`, `readFreeze`). Test: `tools/capture/test/freeze.test.mjs`.
- Task 3 (10ef8b6): `tools/capture/lib/flow.mjs` (`captureContext`, `openCard`, `closeCard`, `freezeCard`,
  `changedSinceBefore`, `addLogRow`) and `hooks/lib/capture.mjs` (`capturePrompt`, `capturePreWrite`), wired in
  `hooks/guard.mjs` (`prompt` event; pre-write runs capture only after `decidePreWrite` allows). Install renders
  `UserPromptSubmit`. Tests: `hooks/test/capture.test.mjs`, `tools/install/test/render.test.mjs`.
  Measured: an edit with no waiting prompt costs the same as main (147 ms against 145 ms, bare node 15 ms). The first
  edit after a prompt adds about 25 ms for 200 files and 180 ms for 2000 files of 2 KB.
- Task 4 without `yt moment` (e9a8831): `tools/capture/capture.mjs`, `freeze.mjs`, `card.mjs`, shared bits in
  `tools/capture/lib/cli.mjs`; dispatch entries `capture`, `freeze`, `card`. Test: `tools/capture/test/cli.test.mjs`.
- Task 6 (74441a6): `exitIfOff()` in rec, marker, cast, moments. Test: `tools/capture/test/final.test.mjs`.
- The calls made are in plan.md under "Second builder's calls".
- Tests run: hooks, install, rec, marker, cast, moments, capture, yt, core foundation and project: 548, 547 pass. The
  one fail is the known one, "yt rec status with OBS out of reach says why and exits 1": OBS is running on this
  machine, so status exits 0. Not ours.

## Next

1. Task 4, the rest: `yt moment flag "<what>" [--card R3] [--storyboard]`, `yt moment yes F2`, `yt moment list` as
   `tools/capture/moment.mjs` (dispatch name `moment`). Store: `readFlags`, `nextFlagId`, `writeFlags` in
   `tools/capture/lib/store.mjs`. Call `exitIfOff()` first, like the other capture entries, and set `card.flag` when
   `--card` is given (take the lock with `takeLock`, release before any `process.exit`). Add it to
   `tools/capture/test/final.test.mjs`'s list of capture commands.
2. Tasks 5 and 7 to 11 as in the plan. Pointers:
   - Replay: freezes are `<out>/capture/freezes/<id>-<side>/` with `files/<base name>` and `freeze.json`
     (`paths[].as`, `nodeModules`, `commits[].head|patch`). `captureContext(config, root)` in `flow.mjs` gives
     `{ settings, paths }`; `paths.replays` is the build folder. Heavy lock: `tools/core/lib/heavy-lock.mjs`
     (`withHeavy`); recording: `isRecording` in `hooks/lib/context.mjs`.
   - Moments: `tools/moments/lib/sources.mjs` `collectMoments`, ids from `momentId`; cards from `readCards`, flags
     from `readFlags`.
   - Coverage: `tools/roughcut/lib/coverage.mjs`, run from `runCoverage` in `tools/roughcut/cut.mjs`. Story:
     `analyzeStory` in `tools/roughcut/lib/story.mjs`, called from `tools/roughcut/lib/story-inputs.mjs` `analyzeCut`.
   - Doctor: `tools/doctor/lib/checks.mjs`, video checks pushed in `tools/doctor/doctor.mjs`; gitignore template
     `templates/project/gitignore` (add `capture/prompts.jsonl`). The doctor's hook wiring check reads
     `hooks/hooks.json`; it could also check the `UserPromptSubmit` entry is there.
   - Docs: `docs/how-to/capture-a-build.md` is already named in the headers of every capture file, so it must exist.
     Pointer in `docs/how-to/record-a-session.md`, Changes row format in `templates/project/scratchpad.md`, voice
     notes in `channels/agent-devlog/voice.md`.
3. Full `taskpolicy -c utility npm test` at 6 workers.
4. For the lead after the merge: `hooks/hooks.json` is generated and untracked, so `yt install` must run again for the
   prompt event to fire.

## Open question for the lead

Teammate sessions in a video folder may get the lead's messages as prompts, and those would land on cards as the
owner's words. Not checked. If it happens, the prompt hook could skip sessions other than the owner's (the session id
is already logged with each prompt).
