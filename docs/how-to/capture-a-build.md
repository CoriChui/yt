# Capture a build

For a video whose story is something being built (a game, a city, a page). Capture keeps a card for each request the owner makes, freezes the work before and after it, and can play any old version again later. Then a version nobody filmed can still be recorded at the end, and the edit can put it back where it happened. The spec is `workspace/features/capture-switch/spec.md`.

## Turn it on or off

One switch, `capture`, read like every other setting: `config/defaults.json`, then the channel's `config.json`, then `video.json`.

- `"capture": "build"` (the default): cards, freezes, replays and moment flags are on.
- `"capture": "final"`: all of it is off. A channel whose videos only show the finished thing sets this. Every capture command prints `capture is off for this video (capture: final)` and exits 0, and the hooks log nothing.

The long form sets what gets frozen:

```
"capture": {
  "mode": "build",
  "freeze": { "kind": "static", "paths": ["world"], "exclude": ["node_modules", ".git"], "build": "npx vite build {src} --outDir {out} --base ./" },
  "replay": { "port": 5299 }
}
```

- `freeze.paths`: what the build changes, relative to the video folder or absolute. With none, cards are still made but nothing is frozen.
- `freeze.kind`:
  - `copy`: the files are the state (pictures, renders, docs). The replay page links them as they are.
  - `static`: a web project. The freeze copies the source, and `yt replay build` turns each copy into a page that plays on its own.
  - `commit`: terminal work. The freeze notes the commit of each path's repo and a patch of what was not committed. `freeze.serve` is the command to run it again, with `{commit}` in it.
- `freeze.build` (static only): the build command. Write `{src}` and `{out}` bare; yt quotes them.

`yt doctor` has a capture line. In build mode it warns when `freeze.paths` is empty, a path is not there, a static kind has no `freeze.build`, or the prompt hook is not wired (run `./install` again).

## What happens on its own

The hooks do the work, in a video folder in build mode only (`hooks/lib/capture.mjs`).

1. The owner types a request. It goes to `capture/prompts.jsonl` (untracked: it quotes every prompt) and waits. A message from another session or agent, a task notification or a system note is not the owner's and is skipped.
2. The first Write or Edit inside a tracked path after that opens a card (`R1`, `R2`, ...) with the owner's words as typed and freezes the before state. A request that leads to no edit makes no card.
3. The owner's next request closes the card. If anything changed, the after state is frozen first.

The session doesn't have to stay in the video folder. Any hook that runs there, or an edit to a file inside it, ties the session id to that video (one small file per session in `~/.local/share/yt/sessions`, or `YT_SESSIONS`; ties older than 30 days are dropped, see `hooks/lib/session-video.mjs`). After that, prompts and edits from any folder, say the game folder tracked as `../../build`, still log and open cards for that video. A session that never touched a video folder logs nothing. Only capture follows the tie: the guard's checks still go by the current folder.

Two limits. A message typed while the agent is mid-turn doesn't fire the prompt hook, so it isn't logged. There's no command to add one yet: append the row to `capture/prompts.jsonl`, put it in `state.json`'s `pending`, then run `yt freeze before`. And an edit made through the shell is never seen (`yt capture status` warns).

A freeze never blocks an edit. If one fails, the agent gets a line, the edit goes on and the scratchpad's Log gets a row. Each hook answer is one line in the agent's context.

Cards live in `capture/cards.jsonl` with a readable `capture/cards.md`, both tracked like the scratchpad. Freezes live in the output folder, `<output>/capture/freezes/<card>-before/` and `-after/`, each with a `freeze.json`. Copies clone on APFS, so they are fast.

## By hand

- `yt capture status`: the mode, the freeze kind and paths, the open card, the counts. It warns when the tracked paths changed with no card open, which is what a shell edit looks like (the hooks only see Write and Edit).
- `yt freeze before`: opens a card from the waiting prompt and freezes before, for a change made from the shell. `yt freeze after` freezes the open card's after state and closes it. `--card R3` redoes one side of R3.
- `yt card list`, `yt card show R3`.
- `yt card note R3 --changed "the road is twice as wide" --show "drive from the bridge to the tower"`: what changed and how to see it. The agent writes these. The owner's words on the card are never changed.
- `yt card beat R3 <beat>`: ties the card to the cut beat that shows it.

## Replays

- `yt replay build` (static kind only) builds every frozen version not built yet into `<output>/capture/replays/`. It is a heavy job: it waits for a heavy-job slot, runs at utility priority and refuses while OBS records. Two freezes of the same files are built once and copied. `--card R3` builds one card, `--again` rebuilds.
- `yt replay serve [--port N]` serves them on 127.0.0.1 (`capture.replay.port`) until Ctrl-C. The index lists every card in real time order: the owner's words, the time, before and after, and how to see the difference. Copy and commit freezes are served from their frozen files.

A replay is honest only when the voice says it is one, and only for a version that was never filmed. Old words on a card are never used as if they were said now. In the edit a replay beat gets `"replayOf": "R3"` in `cut.json` and goes where its change happened, even if all replays were filmed at the end. `yt cut story` warns when a replay beat's voice never says "replay" or "again" (back-to-back beats of one card count as one replay), when replays are out of card order, and when `replayOf` names no card.

## Moments worth filming

- `yt moment flag "first drive over the new bridge" [--card R3] [--storyboard]` notes a moment as it comes up. `--storyboard` means the storyboard already holds it, so the recording may start without asking. Any other flag waits for the owner.
- `yt moment yes F2` records the owner's yes. `yt moment list` shows every flag and what it waits for.

Flags live in `capture/flags.jsonl`. `yt moments` reads cards and flags as moments with their ids, next to the casts, transcripts and markers.

## In the scratchpad

The Changes row names the card: `- C4 (2026-11-25, R3): wider road, small`. `yt cut coverage` (part of `yt build`) names a card id that is not a card. A row with no card id is fine.

Recording itself: `docs/how-to/record-a-session.md`.

A capture script you run by hand goes through `yt job run --capture <name> --owner <tag>`, so two helpers never film the same capture. See `run-a-long-job.md`.
