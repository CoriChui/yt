# Source the voice lines

Every fact in a voice line should point at where it came from, once. Then no one checks it by hand each round. The facts go in `voice-claims.json` in the video folder. `yt voice claims` and the `honesty` step of `yt build` check them. The format is in [voice-claims.md](../reference/voice-claims.md).

## Write a claim

Fill it when you write the line. Add an entry under the beat's label for each fact: a number, a name, a time, who did what.

```json
{
  "The timer counts down": [
    { "says": "one second at a time", "basis": "observed",
      "source": { "file": "timer-spec.md", "quote": "prints the time left once a second" } }
  ]
}
```

- `says` is the part of the line the claim covers. It must be in the line word for word.
- `basis` is `observed` when the source shows it as it is said. It is `derived` when you worked it out from sources (a difference of two times, a count). A derived claim also needs `how`.
- The source is a moment id from `moments/moments.json` (`yt moments`), a file in the video folder with a `quote`, or a timestamp. A derived claim can list several.
- Add `approved: true` and the owner's words in `words` when the owner approved the claim.

Write a clock time with two digits ("22:18"), so the check reads it as a time of day. All times are the machine's local zone. `yt moments` prints local times; the ids carry the exact instant.

## What fails

A contradiction is an error and stops the build:

- a moment id that is not in `moments.json`, a missing file, or a quote that is not in the file;
- a number or a name in `says` that is not in the cited text (the moment's text, or the quote, or the whole file when there is no quote);
- a clock time in `says` that is more than 60 s (HH:MM) or 2 s (HH:MM:SS) from the cited moment or timestamp;
- a `kind` or `side` named in the source that the moment does not have;
- `says` that is not in the line, or a claim for a beat with no voice line.

A derived claim skips the number and name match, because the number is worked out. Its sources must still exist, and it needs `how`.

## What only warns

- A number or name in a line with no claim for it. Plain rates from `story.numberAllow` are left out. It is a warning, not an error, because many numbers are shown on screen and the line-vs-picture check already holds those. A forced source would push junk into the file. Read the list before a gate.
- A derived claim the owner has not approved.
- No `moments.json` when a claim cites a moment (the folder `moments/` is not committed). The ids are not checked then.

## Run it

```
yt voice claims
yt voice claims --cut cut.v3.json
```

`yt cut honesty` runs the same check, so `yt build` holds it. The names and the time limits are config (`voice.claims`, `voice.claimTol` in `video.json`).

What it does not check: whether the quote means what the line says. It matches numbers, names and times. A person still reads the quote once, when the claim is written.
