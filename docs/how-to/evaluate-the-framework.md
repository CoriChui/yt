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

`--full` adds preview and qa. That is heavy: it runs ffmpeg, so start it only when OBS is idle and no other heavy job runs. It also runs the replays from `<name>/replays.json`. Each replay is a cut version that once had a glitch: `id`, `cutFile`, `beats`, `expectRule`, and an optional `preview`. The replay passes when qa still flags the expected rule on those beats. A replay with no preview to check is "not run", never a fail.

Every run, light or full, is refused while OBS records or another heavy job runs.

Exit codes:

- 0: same as the baseline, or the baseline was just saved or replaced.
- 1: differences, or a refusal (OBS recording, another heavy job, an unusable cut list). A difference counts as a regression until the lead accepts it. A refusal prints one `yt eval:` line.
- 2: the snapshot is broken (a media file is missing or changed since the freeze; the files are listed), the snapshot does not exist, or there is no baseline yet.

When to run it: a light run before merging any change to a tool that the build uses. Run `--full` after changes to qa, preview or the replayed rules.

## Accept a baseline

The baseline changes only with `--accept "<why>"`. The first run on a new snapshot exits 2 and says so. Read the findings, then run it again with `--accept "first baseline, <what it is>"`. Later, when a difference is wanted, run it with `--accept "<why>"`. The why goes to `history.jsonl`, and an empty why is refused.

If the media on disk changed on purpose, freeze again with `--replace`, then accept a new baseline.

## Agent cases

A case is a folder in `cases/<id>/` with a `case.json` (`schema/eval-case.schema.json`). The right answer of a case is a recorded owner verdict. A case without `record.file` (inside the case folder) and `record.words` or `record.date` is refused, and so is a case with a record file that is not there. Do not write a case from your own opinion.

The kinds are critic, editor, hook and packaging.

```
yt eval agents prepare [--kind <k>] [--only <id,...>]
yt eval agents score <run folder or run name>
yt eval agents due
```

`prepare` makes `runs/<date>-<n>/` with one folder per case: the inputs (never the recorded answer) and a `brief.md`. It runs no agent. Start one fresh helper per case, each reading its brief. The helper writes `output.json` in its case folder, or `output.2.json` for a second try.

`score` reads those files and appends one agents row to `history.jsonl`. It prints how many cases pass, the same for the last run, and a line for each failure. A missing, empty or non-JSON output scores as `no-output`, a fail with that reason, and the other cases still score. There is no judge model: scoring compares the output with the record.

`due` lists the kinds never scored, or whose agent files changed since their last scored run (`AGENT_FILES` in `tools/eval/lib/prepare.mjs`: for example `agents/critic.md` for critic, `agents/editor.md` for editor). When `due` lists a kind, prepare and score that kind.

## Log a glitch

```
yt eval glitch [<video folder>] "<m:ss.s>" "<what>" [--owner "<words>"] [--rule <id>]
```

It adds one row to `glitches.jsonl` in the video folder. The folder defaults to the current video folder. The time is a timeline time like `1:02.5`. A bad time, a missing description or a folder with no `video.json` is refused with one line and nothing is written. Use `--owner` for the owner's own words, kept as typed, and `--rule` for the qa rule that should have caught it.

## Related

- `docs/how-to/compare-critic-rounds.md` stores and compares critic rounds.
- `docs/how-to/measure-a-video.md` takes the readings after an upload.
