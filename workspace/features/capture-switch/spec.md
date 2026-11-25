# Capture switch: build videos and final-only videos

Status: owner picked the approach on 2026-11-26 (handoff from the nes-rebuild session,
`2026-11-26-capture-switch-handoff.md` in the owner's reports folder). The owner then said "implement all autonomously with
your recommendations without blocking", so the calls marked "lead's call" below were made by the lead, not the owner.

## Why

The owner's words:
- "Can we add to yt to track each my requirement with the replayable log so we could rebuild and record the full video history"
- "The idea is to recognize really worthy for recording ideas while working on a video and save it for later rebuilding and recording or record it right away?"
- "I have a second channel where I do animated series, they don't need build recordings and replays"
- "it shouldn't be this video specific rules but general that we feed into yt, also we can switch on / off, since we have 2 kind of videos, building videos and showing final animated character videos"
- Story channel: "all off, with only the finished video mattering"

Episode 2 of nes-rebuild did all of this by hand (`nes-rebuild/video/ep2/world/changes.md`, `changes/`,
`replays-build.vite.mjs`, `replays/`, `play-replays.sh`). The agent forgot to freeze states, so versions 1 to 7 had to be
rebuilt from the session log. The fix makes freezing automatic and the whole bundle one setting.

## Goals

1. One setting, `capture: "build" | "final"`, resolved like every yt setting: `config/defaults.json`, then
   `channels/<id>/config.json`, then `video.json`. Default `build`. Story channel `final`.
2. In `build`: requirement cards, automatic before and after freezes, a replay page and server, moment flags,
   and the always-on logs that already exist.
3. In `final`: every capture command prints `capture is off for this video (capture: final)` and exits 0. The hooks
   do nothing for capture. No prompt log, no cards, no freezes, no replays, no flags. Recording tools (`yt rec`,
   `yt marker`, `yt cast`, `yt moments`) say the same and exit 0 (lead's call: "only the finished video matters").
4. Works for any kind of build, not only games (owner rule). Three freeze kinds, set per video.

## Non-goals

- Voice. `voice.mode` stays its own setting. A final video may still have a voice.
- Testing `yt voice clone revoice` on a free take. That needs the owner's voice, so it is a follow-up line in the
  channel voice file, not part of this build.
- Catching edits made through shell commands (sed, heredocs). Known gap: `yt freeze before` covers it by hand, and
  `yt capture status` warns when the tracked paths changed with no card open.

## Anti-goals

- A freeze that slows every edit. The before-freeze is a plain file copy, done once per owner prompt, never a build.
- Anything that runs while OBS records and is heavy (a static replay build, whisper). Those refuse with the heavy-job reason.
- Grouping replays by theme. The replay page lists cards in real time order.

## How it works (decided)

### Settings

```json
"capture": {
  "mode": "build",
  "freeze": { "kind": "copy", "paths": [], "exclude": ["node_modules", ".git"], "build": null, "serve": null },
  "replay": { "port": 5299 }
}
```

- `capture` may also be the bare string `"build"` or `"final"` (short form for `{ "mode": ... }`).
- `freeze.kind`:
  - `copy`: the frozen files are the state (pictures, renders, docs). The replay page links them.
  - `static`: a web project. The freeze copies the source paths. `yt replay build` later turns each frozen copy into a
    static page with `freeze.build` (a command with `{src}` and `{out}`, e.g. a vite build), so later work can't change
    how an old version plays.
  - `commit`: terminal work. The freeze records the commit of each path's repo plus a copy of untracked files, and
    `freeze.serve` (or the card) says the command to re-run at that commit.
- `freeze.paths` are relative to the video folder or absolute. An empty list means capture logs cards but has
  nothing to freeze, and `yt doctor` warns in build mode.

### Storage (lead's call)

- Cards: `<video>/capture/cards.jsonl` (one JSON per card) and `<video>/capture/cards.md` (written from it, the readable
  log). Tracked in the video folder, like the scratchpad. Card ids `R1`, `R2`, ...
- Owner prompts: `<video>/capture/prompts.jsonl`, untracked (it quotes every prompt). Added to the video's ignore list.
- Frozen states: `<outputBase>/<slug>/capture/freezes/<card>-before/` and `<card>-after/` with a `freeze.json`
  (time, kind, paths, commits, file count, bytes). Replay builds go in `<outputBase>/<slug>/capture/replays/`.

### Card

```json
{ "id": "R3", "promptAt": "2026-11-25T21:45:10+05:00", "words": "the owner's exact words",
  "changed": "what changed, one or two plain sentences", "before": "freezes/R3-before", "after": "freezes/R3-after",
  "show": "keys or steps that show the difference", "beat": null, "flag": null, "state": "open|closed" }
```

The owner's words are copied as typed, never fixed. `changed` and `show` are written by the agent with
`yt card note R3 --changed "..." --show "..."`.

### Hooks (build mode, video folders only)

- New `UserPromptSubmit` hook (`node hooks/guard.mjs prompt`), added to the installed settings by `tools/install`.
  It appends the prompt to `prompts.jsonl` and marks it pending. If the previous card is still open and something
  changed since its before-freeze, it freezes that card's after state first and closes it.
- The existing `pre-write` hook: on the first Write or Edit inside a tracked path after a pending prompt, it opens a
  card from that prompt and freezes before, then lets the edit through. A freeze failure never blocks the edit: it
  warns and logs to the scratchpad.
- Prompts that lead to no edit in a tracked path make no card.
- Both hooks stay silent outside video folders and in `final`.

### Commands

- `yt capture status`: mode, freeze kind, open card, counts, tracked-path changes with no card.
- `yt freeze before|after [--card R3]`: the manual freeze (shell edits, a missed state).
- `yt card list | show R3 | note R3 ... | beat R3 <beat>`: cards; `beat` ties a card to a cut beat.
- `yt replay build`: static kind only, builds every frozen version not yet built. Heavy job: utility priority, the
  heavy lock, refuses while recording.
- `yt replay serve`: serves `capture/replays/` (or the freezes for copy) on 127.0.0.1:`replay.port`, with an index page:
  for each card in time order, the owner's line, the time, before and after links, and how to see the difference.
- `yt moment flag "<what>" [--card R3] [--storyboard]`: a moment worth filming. `--storyboard` means it is already
  on the storyboard (OBS may start without asking). Others wait for the owner's yes; the flag file records it.
- `yt moments` also reads cards and flags as moments, with their ids.
- The scratchpad Changes row gets the card id: `- C4 (2026-11-25, R3): ...`. `yt build: coverage` accepts it.

### Honesty (from the channel rules)

A replay is honest only when the voice calls it a replay, and only for states never filmed. The story check gets a
warning: a beat that shows a replay (`replayOf: "R3"` in cut.json) and whose voice line does not say replay or
again. In the edit each replay sits where its change happened (real order), so the check also warns when replay
beats are out of card order. Owner quotes on cards are not to be used as if fresh (rules.md:8).

### Voice notes

`channels/agent-devlog/voice.md` gets the voice notes from the handoff: free take for build videos, calm non-native
voice and no acted emotion, the same-sound habits, and the untested clone revoice of a free take as a follow-up.

## Roll-out

- `channels/story/config.json`: `"capture": "final"`, with a `why` line like its other per-channel switches.
- `channels/agent-devlog/config.json`: `"capture": "build"` stated explicitly.
- nes-rebuild ep2: `capture.freeze` = static with its vite build; migrate `world/changes.md` entries 001 to 012 into
  cards R1 to R12 and the existing frozen builds into the freeze layout. Copy, never move: the hand-made files stay
  until the nes-rebuild lead says they can go.
- gta6 and motion-design-comparison: their leads set `capture.freeze` (gta6 static, mdc copy of renders). Sent as a
  message with the exact JSON; the lead does not edit another live session's folder.

## Left to the builder

File layout inside `tools/capture/`, the exact index page look (plain, readable, no chips), and the CLI wording,
within the repo's existing style.
