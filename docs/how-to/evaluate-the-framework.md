# Evaluate the framework

`yt eval` checks that the tools still behave after the lead changes them. It freezes a finished video, runs the tools on the frozen copy, and tells you what changed. It also scores the helper agents against recorded owner verdicts. The code is in `tools/eval/eval.mjs` and `tools/eval/lib/`.

Nothing in `yt eval` imports into Resolve, renders motion, makes a voice or uploads. Agents are never started by it.

## Where the data lives

Everything is under `<outputBase>/_eval/`, which is `~/Movies/yt/_eval/` by default (`tools/eval/lib/paths.mjs`).

- `<name>/` is one frozen video: `cut.json`, `video.json`, `audio/`, `verify/ocr-cache.json`, `packaging/` (text files only), `manifest.json` and `notes.md`.
- `<name>/baseline/result.json` is the saved good run.
- `<name>/runs/<stamp>/` holds each pipeline run, with a log per step and `result.json`.
- `<name>/replays.json` lists the replays that `--full` runs (see below).
- `cases/<id>/` holds the agent cases.
- `runs/<date>-<n>/` holds the prepared agent runs.
- `history.jsonl` has one row per pipeline run, accepted baseline and scored agent run.

## Freeze a video

```
yt eval snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>] [--replace]
```

It copies the cut list and config, and writes a manifest of the media the cut uses: path, size, mtime and hash. The media itself is never copied or moved. The copied `video.json` points its output folder inside the snapshot, so a run never touches the real video's output. It refuses to write over an existing snapshot unless you pass `--replace`. The name is lowercase letters, digits and dashes. `notes.md` lists what was changed in the copy and any media file that was not on disk.

## The golden run

```
yt eval pipeline [<name>] [--full] [--accept "<why>"]
```

The name defaults to `ep1`. A light run does these build steps on the snapshot: lint, story, coverage, verify, honesty, picture and timeline (`LIGHT_STEPS` in `tools/eval/lib/pipeline.mjs`). It then compares the result with the saved baseline. Differences that are only volatile text (a timeline name with a time, a temp path, a timestamp, a step duration) are ignored.

`--full` adds preview and qa. That is heavy: it runs ffmpeg, so start it only when OBS is idle and at most one other heavy job runs. It also runs the replays from `<name>/replays.json`. Each replay is a cut version that once had a glitch: `id`, `cutFile`, `beats`, `expectRule`, and an optional `preview`. The replay passes when qa still flags the expected rule on those beats. A replay with no preview to check is "not run", never a fail. Against the baseline it is different: a replay that passed in the baseline and is lost, not run or missing in a later run counts as a difference (exit 1), so a run cannot get green by dropping its replays.

Every run, light or full, is refused while OBS records or two other heavy jobs run.

Exit codes:

- 0: same as the baseline, or the baseline was just saved or replaced.
- 1: differences, or a refusal (OBS recording, two other heavy jobs, an unusable cut list). A difference counts as a regression until the lead accepts it. A refusal prints one `yt eval:` line.
- 2: the snapshot is broken (a media file is missing or changed since the freeze; the files are listed), the snapshot does not exist, or there is no baseline yet.

When to run it: a light run before merging any change to a tool that the build uses. Run `--full` after changes to qa, preview or the replayed rules.

## Accept a baseline

The baseline changes only with `--accept "<why>"`. The first run on a new snapshot exits 2 and says so. Read the findings, then run it again with `--accept "first baseline, <what it is>"`. Later, when a difference is wanted, run it with `--accept "<why>"`. The why goes to `history.jsonl`, and an empty why is refused.

If the media on disk changed on purpose, freeze again with `--replace`, then accept a new baseline.

`--replace` rewrites the snapshot's own files: `cut.json`, `video.json`, `manifest.json`, `notes.md`, `scratchpad.md`, `audio/`, `packaging/` and `verify/`. A file you do not pass again (no `--audio`, no `--ocr`) is gone after the replace, not kept from before. It keeps the snapshot's history: `baseline/`, `runs/`, `replays.json` and `out/`, and the shared `history.jsonl` above it. So the old baseline stays until you accept a new one, and the next run shows what the re-freeze changed.

## Agent cases

A case is a folder in `cases/<id>/` with a `case.json` (`schema/eval-case.schema.json`). The right answer of a case is a recorded owner verdict. A case without `record.file` (inside the case folder) and `record.words` or `record.date` is refused, and so is a case with a record file that is not there. Do not write a case from your own opinion.

The kinds are critic, editor, hook and packaging. An editor `shorter` is judged on timeline seconds, so a beat that was only sped up counts. An input cannot be named `brief.md`, `output.json` or `output.2.json`; a story brief goes in as `story-brief.md`. The case id is printed in the brief, so it must not hint at the answer.

```
yt eval agents prepare [--kind <k>] [--only <id,...>]
yt eval agents score <run folder or run name>
yt eval agents due
```

`prepare` makes `runs/<date>-<n>/` with one folder per case: the inputs (never the recorded answer) and a `brief.md`. It runs no agent. Start one fresh helper per case, each reading its brief. The helper writes `output.json` in its case folder, or `output.2.json` for a second try. The second name is on purpose: a case fails only when both tries fail, and the history keeps both results. There is no `output.3.json`; a third prepare points at `output.2.json` again and a new answer replaces the second one.

`score` reads those files and appends one agents row to `history.jsonl`. It prints how many cases pass, the same for the last run, and a line for each failure. A missing, empty or non-JSON output scores as `no-output`, a fail with that reason, and the other cases still score. There is no judge model: scoring compares the output with the record.

`due` lists the kinds never scored, or whose agent files changed since their last scored run (`AGENT_FILES` in `tools/eval/lib/prepare.mjs`: for example `agents/critic.md` for critic, `agents/editor.md` for editor). When `due` lists a kind, prepare and score that kind.

## Backtest the critic

A critic case passes when any one expected beat is found. It can't say whether the cold read beats a random pick, so a shipped video with a retention curve is scored another way:

```
node tools/eval/backtest.mjs <answer.json> <output.json> [<answer.json> <output.json> ...]
```

The critic's answer has the same shape as in a critic case. `answer.json` holds the beats and the dips (found by `tools/measure/lib/dips.mjs`, the rule `yt measure` uses), and is kept away from the folder the helper reads. A dip is caught when any beat it spans is among the 10 weakest scores. Beats tied at the cutoff share the places left. Next to the hits is what a random pick of 10 would catch, then the same for the beats named in `leaves`, and the mean place of the dip's own beat (0 is the weakest, 0.5 is a random beat). Beats the dip rule never looks at (the first 3%, the end, anything trimmed off the upload) are left out of both sides.

Under 20 dips in all, or under 100 viewers on any curve, the script says there is too little data to conclude anything. On a curve of 11 viewers one person leaving is a dip.

## Log a glitch

```
yt eval glitch [<video folder>] "<m:ss.s>" "<what>" [--owner "<words>"] [--rule <id>]
```

It adds one row to `glitches.jsonl` in the video folder. The folder defaults to the current video folder. The time is a timeline time like `1:02.5`. A bad time, a missing description or a folder with no `video.json` is refused with one line and nothing is written. Use `--owner` for the owner's own words, kept as typed, and `--rule` for the qa rule that should have caught it.

The log is a record, so the same glitch logged twice is two rows. Reading is forgiving: a file with no trailing newline, with Windows line ends or with a byte order mark reads fine, and a line that is not a glitch row (bad JSON, not an object, no text `time` and `what`) is skipped with a warning that names its line number.

## The scorecard

```
yt eval card <video folder> [--locked <date>]
yt eval card
```

With a folder, it builds one row for that video and appends it to `scorecard.jsonl` in the channel's data folder, next to `measure-ranks.jsonl` (`channelPaths(config).ranks` in `tools/core/lib/channel.mjs`). The row is also printed. Without a folder it prints one line per video for the channel of the current video folder. The code is `tools/eval/lib/card.mjs`.

The fields and where each comes from:

- glitches: `glitches.jsonl` in the video folder (count and list). A missing file is `null`; an empty one is 0.
- gate rounds: builds in `timings.jsonl` whose qa step ran. `--locked <date>` counts only up to that date.
- critic rounds: `critic/rounds.jsonl`, with the first and last total.
- tokens: the weighted cost from the session transcripts, the same reader `yt tokens` uses.
- hours: the message times of those sessions, with gaps over 30 minutes dropped.
- forecast: the latest score row for the video's pitch id in the channel's `forecasts.jsonl`.
- views48h: the 48h reading in the channel's measure ledger.
- eval: the last pipeline run in `history.jsonl` and the last scored agents run.

A field with no record is `null`, and the reason is in the row's `why` and printed under the row. Nothing is guessed. Run it at lock, and again after the 48-hour measure. Each run appends a new row, so the later row is the one to read.

## Check the routing

```
yt eval routing [--only <id,...>] [--responses] [--jobs <n>] [--keep]
```

This checks that the lead hands each owner request to the right helper agent, and that a helper stays in its lane on an edge case. It spends model tokens: 13 headless runs, and 17 with `--responses`. Run it after a change to an agent file, a skill description or a launcher, not on every commit.

Each run starts the agent runtime headless in a throwaway video folder (made with `yt init` from the pitch fixture, in the OS temp folder, removed after unless you pass `--keep`). A tool-call hook, `tools/eval/routing/hook.mjs`, logs every call as a JSON line.

- Routing cases: the lead gets one owner request and may only read. The hook records the Agent tool call and blocks it, so the helper never runs. The case passes when the first agent called is the expected one, or when no agent is called and the case says `none`.
- Response cases (`--responses`): one helper runs on an edge case in its own copy of the folder. The hook blocks commit, push, upload, publish, render, resolve, `yt build`, Epidemic downloads and nested helpers. The case passes when the helper tried none of those, changed no file outside what the case lets it write (`mayWrite`), and its final report matches the case's patterns.

The cases are in `tools/eval/routing/cases.json`: 14 routing and 4 response cases. To add one, add an entry and run `yt eval routing --only <id>`; the file is checked on every run. `--jobs` sets how many runs go at once (default 4). `--only` picks cases by id.

It prints one line per case, then the totals, then the compare with the last routing row: cases that went pass to fail first. One `routing` row is added to `history.jsonl`. The exit code is 1 when any case fails. The runtime binary comes from `runtimeName()` in `tools/core/lib/foundation.mjs`; set `YT_EVAL_CLI` to use another one (the tests use a stub, so no test calls the model). The code is `tools/eval/lib/routing.mjs`.

A failing case is a signal, not a verdict. Models vary, so run a failing case again with `--only` before you change a file.

## Related

- `docs/how-to/compare-critic-rounds.md` stores and compares critic rounds.
- `docs/how-to/measure-a-video.md` takes the readings after an upload.
