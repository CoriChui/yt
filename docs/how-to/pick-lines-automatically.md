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

## How the writing and the picking work now

Owner, 2026-12-15. These rules apply to `yt voice auto` and `yt voice live`.

- Eight versions per beat. `--versions N` (1 to 26, default 8) runs N scratch takes of `yt voice live --redo`, each told to write its own way in, and merges them. Version ids run `1a` to `1z`.
- The writer talks a stretch through as one monologue, then it is cut onto the beats. It is on by default; `--no-monologue` turns it off. `yt voice live --monologue` does the same on its own.
- The facts are the truth, not the wording. The fact check tests meaning and never puts the exact words back.
- A funny pass on the frames. After the writer's last check, `yt voice live` makes one more call per moment that has picture frames: it sees up to 3 frames, the line and the facts, and writes one other version with a funny, true observation of what is visible (owner, 2026-12-15: "we need more lines more about funny observation, instead of technical explanation"). It invents no event, number or feeling, goes through the same fact check, and is dropped if it repeats the line, runs over the word cap or loses a must-say line. It joins the beat's versions next to the main line (the next free id, a note says "Funny pass") when the beat has room (3 versions at most); the judges score it like any other version and it never replaces a pick on its own. `--no-funny` turns it off; a moment with no frames is skipped. Code: `FUNNY_SYSTEM` and the funny block in `tools/voice/lib/live.mjs`, tests in `tools/voice/test/live.test.mjs`.
- A restyle starts from the line in the cut, not the old draft line.
- Room is enforced. Every version has a word cap from the beat's seconds, and a line still over the cap is cut at a sentence end.
- The writer sees the frames of the moment, not only the facts list.
- A silent beat is skipped with a note and never blocks a run.
- The panel is 3 Codex judges. The owner's pick is replaced only when another version is better by the margin (1.0) with no judge lower. "Keep my words" and an edited line are never replaced.
- Verdicts. `yt voice verdict <beat|"line"> like|reject "<owner words>"` stores a gold or reject line (video file and channel file). unclear and untrue are hard rejects: the line never comes back. flat and funny are one vote, worth half a point on the panel mean. A pick on the page is a like, and the pick it replaced is a reject. `yt voice verdict --seed` reads the scratchpad, `--list` shows them. The writer gets them as examples and the judges score against them.
- The gold set (owner: "how do we get real golden sets"). `yt voice gold build` takes the videos in `hook/outliers/outliers.json` and the style's `research/videos.json`, fetches each one's info json (YouTube's Most Replayed heatmap) and auto captions with yt-dlp, and cuts the talk around the replay peaks (gold) and the lowest dips (reject) into `<outputBase>/voice-gold/gold.json`. The cache is `voice-gold/cache`: a video already fetched is not asked again, a video with no heatmap or no captions is marked and skipped, and a caption fetch that YouTube rate-limited (429) is retried on the next run. `yt voice gold list [--kind gold|reject]` and `yt voice gold show [moment]` read it.
- Blind check. With `--apply`, a sample of the new lines is mixed with real passages and read by a model that is not told which is which. A line it calls model-written gets one more rewrite and a new panel pass. What it still calls model-written is reported.
- The rules judge does not fail a line for skipping facts (owner: the facts are truth, not wording). The listed facts are what a line may say, not a checklist. Only a must-say fact can fail for being missing; a line that states something the facts do not hold (an invented action or feeling) still fails.
- `--beats` tops a beat up: a named beat with fewer than `--versions` versions gets new takes written and appended (the owner's pick and the old versions stay), then the panel judges all of them. Without `--beats`, only beats with no versions get a writer pass.

## Read-aloud check (`--read-aloud`)

Off by default. With the flag, the top 2 versions of each beat are read by the channel's voice clone (`voice.clone` in video.json, key from the Keychain as in `yt voice clone read`), transcribed back with whisper, and checked: the words come back (85% in order, and every name or number is heard), the reading fits the beat's room (plus 1 s), and no pause inside the line is longer than 0.9 s. A version that fails goes behind the other one. A reading that can't be made (no key, no network) changes nothing and shows in the table. The owner's own pick and own words are never read. Readings are cached by line, voice and model in the clone cache folder (`readaloud/`), so a line is paid for once. The check does not use the pronunciation dictionary, so a name the dictionary fixes may be flagged; that only reorders the two.

## Which writer model writes better lines

    yt voice bakeoff [--beats 20 | a,b] [--writers codex,<runtime>] [--versions 4] [--dry-run]

A blind bakeoff of the writer models. For N beats (default 20, spread over the cut) each writer writes versions from the same facts, frames and style (`yt voice live --redo` in a scratch copy, so `voice-draft.json` is never touched; the writer is set by `models.scriptWriter` in the scratch copy). The versions are pooled, shuffled and renamed, the lint gate drops what it drops, and the same Codex panel as `yt voice auto` scores them without the writer names. The ranked report (mean per writer, mean of each beat's best line, wins per beat, lint drops and judge fails) goes to `bakeoffs/<date>-writer-bakeoff.md` in the video folder, and the judge answers to `judge/voice-bakeoff.json`. It informs the default `--writer-model`. It picks no line.

Writers can be pinned to a model and an effort: `--writers <runtime>:<model>@low,codex:gpt-6.3-sol@high` (`<runtime>:<model>[@effort]` or `codex:<model>[@effort]`; the plain names keep the config's own). A model the plan refuses is skipped and named in the report. `--judge-model` fixes the panel's model (it is not a contestant). The table has mean, min, wins, words per line, seconds per line and fails per writer.

## Keeping picks that are off style

    yt voice keep --all-picked --words "<the owner's words>" [--except <beat,...>]
    yt voice keep --beats a,b --words "<the owner's words>"

Writes `keep: { version, words, date }` on each beat whose current pick is off style. The style gate (lint, flow, build, clone) then lets that pick through, and `yt voice lint` says "kept by the owner". The keep covers only the version that is the pick: pick another version and the keep is gone, and the unpicked off-style versions on the beat still count. `--words` is required, it is the owner's call.

A line the owner typed straight into `cut.json` has no version in `voice-draft.json`, so there is no pick to keep. `yt voice keep --beats a,b --words "..."` keeps it too: it writes `cutKeeps: [{ label, text, words, date }]` in the draft, holding the exact line. The gate lets the beat through only while the cut's line stays word for word the same (case and punctuation do not count). Change the line and the keep is gone. `--all-picked` keeps picks only; name the beats to keep cut lines. Lint says "kept by the owner" for these too.
