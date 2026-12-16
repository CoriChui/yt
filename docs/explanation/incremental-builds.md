# Incremental builds: a change costs about the shot it touches

Owner, 2026-12-14: "if we need to change the shot, just replace it. Same as we do in resolve."

Every output yt makes from a cut (the preview, the timeline, the QA state, the focus renders) is put together from cached pieces, one per shot. A piece's cache key holds only what changes that piece's own picture or sound. A change to one beat then makes one new piece, and the rest are reused as they are.

## The rule for new features

- Key a piece on the beat's own content: its source and the source's mtime, in point, length, speed, gain, overlay, label. Never on its place in the cut (its number, its timeline start) unless the picture really depends on it.
- What does depend on the place goes in a layer that is cheap to redo whole, outside the pieces. The preview's "beat 12 at 3:05.7" line is a subtitle track for this reason (`previewSubtitles` in `tools/roughcut/preview.mjs`), and the part's burned label holds only the scene and the label (`burnedLabel`).
- Join pieces with stream copy. Never re-encode a piece that did not change, and don't write a whole-length intermediate that the next step only copies again.
- Something that has to be redone whole each time (a mix over the whole timeline) must be cheap, and that has to be shown with a measured number, not assumed.
- Test it: the incremental result must equal a full rebuild (every frame hash the same, the sound within -60 dB). See `tools/roughcut/test/preview-incremental.test.mjs`.

## Where it stands in yt cut preview

Measured on a made-up 40-beat, 2 min cut at 360p, background priority. A beat trimmed early in the cut:

- before: 38 of 40 parts re-encoded, 23.0 s. Every later part had its timeline time burned into the picture, so each one counted as changed.
- after: 1 part re-encoded, 3.0 s. Most of that is the final pass (2.5 s).

The final pass reads the parts straight from the concat list, copies the picture and mixes the sound in one go. It used to write `joined.mov` (448 MB on the 13 min RA2 cut) and then copy it again.

The sound is mixed again over the whole length every time. On the 13 min RA2 preview, the mix itself (three beds) took 0.8 s and the AAC encode 5.7 s at utility priority. Making it work by time range would save less than it costs, because a trim moves everything after the beat anyway.

## Not incremental yet

- QA `--changed` keys each beat by its number (`collect` in `tools/roughcut/qa.mjs`). After a trim only the trimmed beat is read again. Adding or removing a beat shifts the numbers, though, so every beat after it is read again.
- The final pass still copies the whole picture once into the new mp4. On the RA2 cut that is a few seconds of disk work.
- A Short's part keys on its start on the timeline. Its word captions really do depend on it.

## One ffprobe per file version

`tools/core/lib/probe-cache.mjs` is the only place that runs ffprobe for lengths, sizes, frame rates and colour tags. It probes a file once per version (path, size, mtime), keeps the answer in memory, and writes it to `out/build/probe-cache.json` so the next step and the next build skip it. A changed file has a new size or mtime and is probed again. A failed probe is never cached. `yt cut` sets the folder itself (`context()` in `tools/roughcut/cut.mjs`); delete the json to force fresh probes.

Callers: `fileSeconds` (lint, music), the timeline probe, `probeAudio`, `probeTags` (colour QA, colour copies, preview), `padMedia` and verify's length read.

Why: `yt cut lint` spent about 92 of 115 s (a loaded machine, 167 beats) in ffprobe, one call per clip beat in `durScaleChecks` on the same few recordings. With the cache a warm lint runs in about 5 s.
