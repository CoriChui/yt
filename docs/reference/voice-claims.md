# voice-claims.json

The claim manifest of a video. How to fill it: [source-the-voice-lines.md](../how-to/source-the-voice-lines.md). The schema is `schema/voice-claims.schema.json`; the check is `tools/roughcut/lib/claims.mjs`.

One writer: a person or an agent edits this file by hand. No tool writes it. Approval of whole lines stays in [voice-changes.json](voice-changes.md); this file holds the owner's approval of single claims only.

## Shape

`{ beat label: [claim] }`. The label is the beat's `label` in the cut.

A claim:

- `says` (required): words from the line, inside it.
- `basis` (required): `observed` or `derived`.
- `how`: required when `basis` is `derived`.
- `source` (required): one source, or a list of them.
- `approved`: `true` when the owner approved the claim. Needs `words`.
- `words`: the owner's own words.

A source has at least one of:

- `moment`: an id from `moments/moments.json`. Optional `side` (`obs`, `agent`) and `kind` (`prompt`, `marker`, `turn-done`, ...) must equal the moment's.
- `file`: a path in the video folder (`~` works). Optional `quote`, text that must be in the file (case and line breaks ignored).
- `at`: a timestamp, `YYYY-MM-DD HH:MM:SS` in local time, or an ISO time with a zone.

No other keys are allowed.

## Time

One zone: the machine's local zone. Moment ids hold an exact instant (UTC in `moments.json`); the check turns it into local time. A clock time in `says` is read as a time of day when it has two-digit hours (`22:18`, `22:18:29`). `1:30` is a length and is not checked as a time. The limits are `voice.claimTol` in config: `minuteSec` 60 for `HH:MM`, `secondSec` 2 for `HH:MM:SS`.

## What the check does

For an `observed` claim, the cited text is the moment's text plus each file's quote (or the whole file when there is no quote). Every number in `says` must be in it. Every name must be in it. Every clock time must be near a cited instant, or, with no instant, be in the text. A claim with a number and a source that has no text is an error.

For a `derived` claim only the sources are checked (ids, files, quotes, timestamps). An unapproved one is a warning.

## First person

Every `I`, `I'm`, `I've`, `I'd`, `I'll`, `my`, `me`, `mine` and `myself` in a line, outside double quotes, must sit inside the `says` of a claim with an owner source: a moment of kind `prompt`, `marker` or `hand-marker`; the file named by `voice.changes` with a `quote` found in an entry's `words`; or a claim with `approved: true` and `words`. Otherwise it is an error. The check is `firstPersonIn` and `checkClaims` in `tools/roughcut/lib/claims.mjs`.

Errors fail `yt voice claims` and the `honesty` step. Warnings are printed and do not: a number or name in a line that no claim covers, a derived claim that is not approved, no `moments.json`.

Names the folder with `voice.claims` in `video.json` (default `voice-claims.json`).
