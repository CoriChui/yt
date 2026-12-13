# Source the voice lines

Before drafting, put what the picture shows in `voice-facts.json` with `yt voice facts picture`. This is the writer's evidence file. It is separate from `voice-claims.json`, which checks claims in the finished cut. See [Add picture facts](picture-facts.md).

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

- first person: an "I", "I'm", "I've", "I'd", "I'll", "my", "me", "mine" or "myself" outside quotes, with no claim over those words whose source is an owner event (see below);
- a claim that has an owner source for the wrong reason is still wrong: the error names why the source is not an owner event.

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

## First person

"I" in the voice is the owner only. Each first-person word outside quotes needs a claim whose `says` covers those words and whose source is one of these:

- a moment of kind `prompt` (a prompt the owner typed), `marker` or `hand-marker` (an OBS marker). An agent turn, a correction, a long run, a commit or a recording event is not the owner.
- a `file` source on `voice-changes.json` with a `quote` that is inside an entry's `words` (the owner's own words).
- a claim the owner approved: `approved: true` with `words`.

Words inside quotes ("..." or curly quotes) are not checked. They are on-screen text or someone's typed words. If the voice reads a typed prompt aloud, the quote stays free, and the `I` around it still needs a source. Without `moments.json` a cited moment is not judged (the usual warning stays).

It is an error, not a warning: the rule is about honesty.
