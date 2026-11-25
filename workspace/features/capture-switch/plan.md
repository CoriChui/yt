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

Second builder's calls (tasks 2 to 4 and 6):
- The prompt hook logs every non-empty prompt as it arrives (pasted text included), with the session id. An empty
  prompt is skipped.
- The hooks' card lock waits 1 s on a prompt and 0.5 s on an edit. A lock that stays busy opens no card: the agent
  gets one context line and the edit or prompt goes on.
- Capture lines reach the agent as `additionalContext`, never with a `permissionDecision`, so capture can't allow or
  deny anything. A raw-folder deny still wins: capture only runs after `decidePreWrite` allows.
- A freeze is written to `<dest>.part-<pid>` and renamed into place, so a half freeze never looks finished. A second
  freeze of the same side replaces the first.
- The signature is a 16-character sha1 of each tracked file's path, size and mtime. A tracked path that is a link is
  followed; links inside it are copied as links.
- commit kind: the plain copy (untracked and ignored files come with it), plus per repo HEAD and
  `git diff HEAD --binary` of the tracked paths as `repos/<n>.patch`.
- `yt freeze before` with no `--card` opens a card from the waiting prompts and refuses when none wait or a card is
  open; `--card R3` redoes R3's before. `yt freeze after` always freezes (even with no change) and closes the card.
  A good manual freeze clears that side's `freezeError`.
- The capture commands print the off line before any usage error. The recording tools call `exitIfOff()` right after
  their imports. Its test only uses calls that stop at a usage error without the gate, so a broken gate can't reach OBS.
- `yt card beat` takes a beat number (from 1) or a label and warns when cut.json has neither. `yt card list` shows the
  first line of the words cut at 70 characters; `show` and cards.md keep them whole.

Third builder's calls (the honesty fix, tasks 4 to 11):
- The prompt hook skips a prompt the owner did not type: one that starts (after blanks) with a known wrapper tag
  (`<cross-session-message`, `<teammate-message`, `<task-notification`, `<system-reminder`), any tag whose name has a
  hyphen or underscore (plain html never has one, so `<div> is too wide` still counts), or a `[SYSTEM NOTIFICATION`
  line, also after a lead line like "Another ... session sent a message:" (the real shape of a cross-session message).
  Only the start counts. A skipped prompt is not logged and opens or closes no card.
- A flag is `{ id, at, what, card, storyboard, yesAt }`. `yt moment yes` on a storyboard flag says it needs none and
  changes nothing. `--card R3` sets `card.flag`; a second flag on the same card replaces the first there (both stay in
  flags.jsonl) and the command says so.
- `yt replay build` builds `<card>-<side>` into `replays/<card>-<side>/` through a `.part-<pid>` folder renamed into
  place, with `.yt-built.json` holding the freeze signature: a version is built when that matches, so a redone freeze
  builds again. Two freezes with the same signature (R3's after is often R4's before) build once and the second is a
  clone copy. Only the build command runs under `taskpolicy -c utility` (the copying is cheap); the whole run holds
  one heavy slot. It checks recording before it starts and before each build, and stops if OBS started. `--card R3`
  and `--again` limit and redo. On copy or commit it says it is not needed and exits 0. `{src}` and `{out}` are
  written bare in the setting; yt quotes them.
- `yt replay serve` serves `/<card>-<side>/` from the build (static) or the frozen `files/` (copy, commit), a plain
  listing where a folder has no index.html, and the index at `/`, written fresh on every visit so new cards show.
  Cards are sorted by `promptAt`. A commit card shows its commit, whether it had uncommitted changes, and
  `freeze.serve` with `{commit}` filled in. No new settings: the entry page of a version is its folder's index.html.
- `yt moments`: a card is a moment at its `promptAt` (side `owner`, kind `card`, `card: "R3"`, text `R3: <the
  words on one line, cut at 120>`), a flag one at its time (side `capture`, kind `flag`, `flag`, and `card` when tied).
  The text holds only what never changes, so the moment id stays when a card gets its note or a flag its yes.
- Coverage reads `## Changes` rows `- C4 (date, R3): ...`. Card ids are the `R<n>` parts in the brackets, so one row
  may name two cards. Only a card id that is not in `capture/cards.jsonl` is a problem; a row with none is fine.
- Story: `replay-unsaid`, `replay-order` and `replay-card` are warnings. Back-to-back beats with the same `replayOf`
  are one replay, and one voice line in it saying "replay" or "again" (word edges, so "replayable" does not count)
  is enough. Card order is the cards' id order; with no card list (no root) it falls back to the id number and no
  card is called unknown. analyzeCut reads the cards only when a beat has `replayOf`.
- yt doctor: one `capture` line from `checkCapture` in tools/doctor/lib/checks.mjs. Final is ok "off". Build warns,
  all problems in one line: no paths, missing paths, static with no build, and the prompt hook not wired (read from
  the installed hooks/hooks.json; none counts as not wired).
- The voice notes went into channels/agent-devlog/voice.md as "In a build video", from the session's handoff report.
