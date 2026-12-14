# Pick the voice lines automatically

Owner, 2026-12-15: "I want it to pick lines automatically without me". yt picks every voice line on its own, any time, not only at night. Then: "Whatever fits better proved by subagents. Run at least 3 codex subagents that would judge by different rubric and decide." So the owner's own picks are not frozen: they compete.

## Run it

In a video folder (lines mode):

    yt voice auto --dry-run                 # the plan, nothing called or written
    yt voice auto [--beats a,b | --all-unpicked | --restyle-off-style] [--writer-model <id>] [--judge-model <id>] [--judges 3|rules,picture,spoken] [--margin 1.0] [--jobs 4] [--apply]
    yt voice auto --undo-auto <beat>        # put the owner's pick back

Code: `tools/voice/auto.mjs` (the command), `tools/voice/lib/auto.mjs` (the decisions, tested with the model calls mocked in `tools/voice/test/auto.test.mjs`).

## Steps

1. Writer. Beats with no versions get 2 to 3 from `yt voice live --redo --beats ...`, in batches of 10, run in parallel (`--jobs`) in scratch copies of the folder, then merged into `voice-draft.json`.
2. Lint gate. `yt voice lint` findings (too fast for the room, direct speech, owner word rules) and off-style versions drop a version before judging.
3. Panel. At least 3 Codex judges (`yt codex ask`, in parallel), each with its own rubric (`rules`, `picture`, `spoken`; also `facts`, `brevity`), each scoring every candidate 0 to 10, blind to the others and to which line is the owner's. A strict fail from any judge puts a candidate out.
4. Decide. The winner has the highest mean score (tie: higher minimum, then the shorter line). The owner's existing pick is one more candidate. It stays unless another version is better by a clear margin: mean higher by `--margin` (default 1.0) and no judge scores it lower. A swap moves the owner's pick to the beat's `history`, with all scores, and `--undo-auto <beat>` puts it back.
5. Write. The pick goes in `voice-draft.json` as `night: { source: "auto", ... }` with the score, every judge's score and reason (`panel`), the writer and judge models, and the judge file `judge/voice-auto.json`. Night picks keep working, and `yt voice picks --night` lists auto picks too.
6. `--apply` puts the lines into `cut.json` (the old cut is kept as `cut.before-auto-*.json`) and runs `yt voice clone apply`. It never runs the build.

## What it never touches

- The owner's own words: an edited line, or a line marked "keep my words". Skipped, and said so.
- Silent beats, beats another line runs over, and open `[...]` placeholders.

## Cache

`voice-auto.json` holds a hash per beat of its picture span, facts, room, style, the owner's current line and the judges. An unchanged hash with a recorded result is skipped.
