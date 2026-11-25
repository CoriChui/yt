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

## Next

1. Task 2, second half: `tools/capture/lib/freeze.mjs` with `tools/capture/test/freeze.test.mjs`. Copy with
   `COPYFILE_FICLONE`, honour `exclude`, base-name collisions get `-2`; static leaves a node_modules link; commit kind
   stores HEAD, a patch and the untracked files; a `signature(paths)` of path, size and mtime. Write `freeze.json`.
   The guard hook loads this, so only node built-ins and fast work.
2. Tasks 3 to 11 as in the plan. Pointers already found:
   - Hooks: `hooks/guard.mjs` (exceptions in a video folder deny pre-write, so capture code needs its own try/catch and
     runs after `decidePreWrite` allows), `hooks/lib/context.mjs` (`isRecording`), `hooks/lib/decide.mjs`.
     UserPromptSubmit input has `prompt`; context goes out as
     `{ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } }`.
   - Install: `tools/install/lib/render.mjs` `renderHooks`; `tools/install/test/render.test.mjs` asserts the event
     keys, so update it.
   - Dispatch: `TOOLS` in `tools/yt/lib/dispatch.mjs`, help from the entry's top comment; tests in
     `tools/yt/test/dispatch.test.mjs`.
   - Final gates: call `exitIfOff()` at the top of `tools/rec/rec.mjs`, `tools/marker/marker.mjs`,
     `tools/cast/cast.mjs`, `tools/moments/moments.mjs`, before argument parsing and any OBS call.
   - Heavy lock: `tools/core/lib/heavy-lock.mjs` (`withHeavy`). Rec state: `tools/rec/lib/state.mjs` `statePaths`.
   - Moments: `tools/moments/lib/sources.mjs` `collectMoments`, ids from `momentId`.
   - Coverage: `tools/roughcut/lib/coverage.mjs`, run from `runCoverage` in `tools/roughcut/cut.mjs`. Story:
     `analyzeStory` in `tools/roughcut/lib/story.mjs`, called from `tools/roughcut/lib/story-inputs.mjs` `analyzeCut`.
   - Doctor: `tools/doctor/lib/checks.mjs`, video checks pushed in `tools/doctor/doctor.mjs`; gitignore template
     `templates/project/gitignore`.
   - Docs: new `docs/how-to/capture-a-build.md`, pointer in `docs/how-to/record-a-session.md`, Changes row format in
     `templates/project/scratchpad.md`, voice notes in `channels/agent-devlog/voice.md`.
3. Full `taskpolicy -c utility npm test` at 6 workers. "yt rec status with OBS out of reach says why and exits 1" is a
   known flaky test; a failure that also fails on main is not ours, name it.
