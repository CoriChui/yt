# Plan: capture switch

Spec: `workspace/features/capture-switch/spec.md`. Everything but the Roll-out section. Each task is test first, then
code, then one commit.

## Tasks

1. Settings. `capture` in `config/defaults.json`, `schema/video.schema.json` (object or the bare string), the channel
   schema by `$ref`, `replayOf` in `schema/cut.schema.json`. `project.mjs` turns a bare string into `{ mode }` in each
   layer before the merge, so a channel's `"final"` and a video's `{ freeze }` combine.
   Tests: tools/core/test/project.test.mjs (short form in video.json, in a channel layer, video object over channel
   string, a bad mode refused).
2. `tools/capture/lib/`: `settings.mjs` (resolved settings, the off line, `exitIfOff`), `store.mjs` (paths, cards.jsonl,
   cards.md, state, prompts.jsonl, flags.jsonl), `freeze.mjs` (copy, static, commit; the signature of the tracked paths).
   Tests: tools/capture/test/store.test.mjs, freeze.test.mjs.
3. Hooks. `guard.mjs prompt` (UserPromptSubmit): logs the prompt, marks it pending, closes an open card that changed.
   `pre-write`: the first edit in a tracked path after a pending prompt opens a card and freezes before. A capture
   failure never denies: it warns and logs a scratchpad row. `tools/install` adds the UserPromptSubmit event.
   Tests: hooks/test/capture.test.mjs, tools/install/test/render.test.mjs.
4. Commands `yt capture status`, `yt freeze before|after`, `yt card list|show|note|beat`, `yt moment flag|yes|list`.
   Dispatch entries. Tests: tools/capture/test/cli.test.mjs, tools/yt/test/dispatch.test.mjs.
5. `yt replay build` (static only, heavy lock, utility priority, refuses while recording) and `yt replay serve` (index
   page in card order). Tests: tools/capture/test/replay.test.mjs.
6. Final mode in `yt rec`, `yt marker`, `yt cast`, `yt moments`: the off line and exit 0 before anything else.
   Tests: tools/capture/test/final.test.mjs.
7. `yt moments` reads cards and flags. Test: tools/moments/test/sources.test.mjs.
8. Coverage reads the card id on Changes rows and names an unknown card. Story check: `replay-unsaid` and
   `replay-order` warnings. Tests: tools/roughcut/test (coverage, story).
9. `yt doctor` capture line; `capture/prompts.jsonl` in the video gitignore template. Tests: tools/doctor/test.
10. Docs: docs/how-to/capture-a-build.md, pointers from record-a-session.md and the scratchpad template, voice notes
    in channels/agent-devlog/voice.md.
11. Full `npm test`.

## Calls the spec left open (builder's call, owner away)

- Commands live in one folder, `tools/capture/`, with one entry file each (`capture.mjs`, `freeze.mjs`, `card.mjs`,
  `replay.mjs`, `moment.mjs`). `yt moment` is singular so it never clashes with `yt moments`.
- Hook state (pending prompts, the open card) is `capture/state.json` next to the freezes in the output folder, not in
  the video folder: it is machine state, never committed.
- Several prompts before the first edit all go on the card, in order, joined by a blank line; `promptAt` is the
  first one's time. The owner's words are never cut down.
- A freeze is `<card>-<side>/freeze.json` plus `files/`, each tracked path copied under its base name (two paths with
  one base name get `-2`, `-3`). The copy clones on APFS (copy-on-write), so it is fast and costs no disk at first.
- `static` freezes leave a `node_modules` link in the frozen copy when the original folder had one, so a build of the
  frozen copy still finds its packages. The build command gets `{src}` (the `files/` folder) and `{out}`, also as
  `YT_FREEZE_SRC` and `YT_FREEZE_OUT`, and runs from the video folder.
- `commit` freezes store, for each repo, the HEAD commit, a patch of the uncommitted tracked changes and a copy of the
  untracked files, so the state is exact even mid-change. `freeze.serve` may hold `{commit}`.
- "Changed since its before-freeze" is a signature of the tracked paths (each file's path, size and mtime). An open
  card with no change when the next prompt comes closes with no after (`after: null`).
- The prompt hook adds one line of context when it closes a card that has no `changed` note yet, and the pre-write hook
  one line when it opens a card, so the agent knows to run `yt card note`.
- Flags: `<video>/capture/flags.jsonl`, ids F1, F2. `yt moment yes F2` records the owner's yes; a `--storyboard` flag
  needs none.
- Coverage: a Changes row whose card id is not a card is a coverage problem (a typo would break the link); rows without
  a card id stay fine.
- Story: `replay-unsaid` (voice has no "replay" or "again") and `replay-order` (replay beats out of card order) are
  warnings; a `replayOf` that names no card is a warning too.
- `yt replay serve` runs in the foreground until Ctrl-C and takes `--port`.
- Doctor: build with no `freeze.paths` warns, a missing tracked path warns, static with no `freeze.build` warns, final
  says off.
