# The voice-change files

Three files in the video folder hold the voice lines the owner approved. The how-to is [approve-voice-lines.md](../how-to/approve-voice-lines.md). This page is the format.

## voice-base.json

A frozen copy of the cut list from the moment tracking starts. `yt voice approve` reads only each beat's `label` and `voice` (`baseLines` in `tools/roughcut/lib/voice-approve.mjs`). Beats with no voice are left out. Never edit it.

## voice-changes.json

A list of changes, applied in order to the lines of the base. The format is `schema/voice-changes.schema.json`. Every entry has `v` (the cut version it was made in, a number or a string) and `words` (what the owner said, in their own words, not empty). Five kinds:

- Replace a line: `from`, `to`.
- Replace part of a line: `from`, `sub: true`, `to`. `from` must be inside the line.
- A new beat's line: `add: true`, `label`, `to`, `why`.
- An owner cut: `cut: true`, `from`, `why`. Optional `to` and `label`; `label` says which beat when the same text sits in more than one.
- A line kept under a new label: `relabel: { from, to }`, `why`.

`why` is optional for the two replace kinds and required for the other three. No other keys are allowed.

## voice-approved.json

`{ beat label: line }`, built by `yt voice approve`. Never edit it by hand. Commit it with the changes file. The QA rule `voice-approved` compares every beat's `voice` against it.

## Names

`voice.base`, `voice.changes` and `voice.approved` in `video.json` rename the three files. `yt voice approve` takes `--base`, `--changes` and `--out` for one run (`tools/voice/voice.mjs`).
