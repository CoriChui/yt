# Find moments after a recording

`yt moments` (or the `/yt:moments` command, which hands the work to the moments-miner agent) turns a recording into a list of moments for the edit. Run it in the video folder after `yt rec stop`.

```
yt moments --gaps
yt moments --since 10:00 --until 11:30
```

## What it reads

The sources are in `tools/moments/lib/sources.mjs`:

- The session transcript of every agent pane in `recording.panes` (`agent: true`): prompts, the end of each agent turn, self-corrections, tool errors, long tool runs, and permission waits (a tool call that sat waiting for a person to answer its prompt, told apart from a long run by the transcript's permission decision). Only interactive sessions count (`moments.entrypoints`). The runtime's log folder is found from the pane's working folder; `moments.sessionLogs` points somewhere else.
- `<out>/state/markers.jsonl`, without the markers `yt marker undo` voided.
- `<out>/state/rec.log`: stalls, render lag, recording start and stop.
- Commits in the git repos the agent panes work in.

The transcript format belongs to the runtime and can change. Lines the reader doesn't know are skipped and counted, and the count is printed. A sudden jump there is the first sign the format moved.

## What it writes

- `moments/moments.json`: a list of `{ id, at, side, kind, text, where }`. The id comes from what the moment is, so a rerun keeps every id. Old moments stay when you mine a new window. `/yt:hook` in check mode reads these ids.
- `moments/moments.md`: the same list to read.
- `where` lists every OBS file (in `moments.footageDirs`, named by OBS's start time) and cast that covers the moment, with the offset. OBS offsets marked approx are in a file that lost time; cast offsets are exact.

`moments/` is untracked in every video folder, because it quotes transcripts.

## Gaps

A moment with no footage or cast covering it is a gap. `--gaps` adds one row per gap to the scratchpad's Log table, once per moment id. A gap is said once in the voice or the description, never covered with other footage.
