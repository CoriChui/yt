# Fix one beat

`yt cut beat` checks and renders a few beats and nothing else. No timeline, no preview, no Resolve. Use it to fix one shot in seconds. Run `yt build` once the fixes are done.

```
cd <video folder>
yt cut beat --beats 6,24
yt cut beat --beats 6 --stills
```

`--beats` takes beat numbers from 1, as `yt cut qa --beats` does. The cut list is `cut.json` unless you name another.

## What it does

1. Plans the beats (the focus layout data) and runs QA on that data. This is exact and takes milliseconds. If QA fails, it says so and renders nothing. A preview is not needed, and an old one is not a fault here.
2. With `--stills`: renders 3 stills of each beat (at 0.4, 2 and 4 seconds), prints where they are and stops. Look at them, then run again without the flag.
3. Renders the beats as drafts. A designed beat (`type: graphic`) is the motion shot in `motion.json` that names it. A footage beat with `fx` is a focus render. Renders whose inputs did not change are kept.
4. Writes the contact sheet.

## The contact sheet

One PNG, one strip per beat, 4 pictures to a row: the start, the middle, the end, then the underline drawing in four steps (only when the beat has a highlight). A footage beat with no effects is read straight from its recording. A beat whose render is out of date is left out and named; run `yt cut focus --only <n>` for it.

## Where things land

- Sheet: `<output>/qa/beats/<cut>-<beats>.png`, for example `cut-2_5.png`. A new run removes the old sheet first.
- Stills: next to the renders, in `<output>/focus` and the motion folder, as `name@seconds.draft.png`.
- Each sheet and still has a stamp beside it, `<file>.cut-stamp.json`, with the fingerprint of the cut list it came from (see "Which cut list a file was made from" in [make-a-rough-cut.md](make-a-rough-cut.md)).
- One line per run goes to `<output>/build/timings.jsonl` (kind `beat`, with the seconds of plan, qa, stills, video and sheet). `yt stats` reads it.

Do not run it while OBS records: the renders are heavy.
