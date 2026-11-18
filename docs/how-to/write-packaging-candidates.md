# Write the packaging candidates

The title and thumbnail are decided before the build, not after the cut. `/yt:candidates` runs right after the owner's hook pick (`commands/candidates.md`). It writes `packaging/candidates.json` in the video folder, checks it, shows all 13 candidates to the owner and records the pick. The check is `yt packaging candidates` (`tools/packaging/lib/candidates.mjs`).

## The file

```json
{
  "titles": [ { "text": "...", "angle": "result", "facts": ["planned:the timer rings"] } ],
  "thumbnails": [ { "idea": "a timer at zero, ringing", "moment": "planned:the ring", "words": "IT RANG" } ],
  "pick": null
}
```

- `titles`: 10 or more (`packaging.candidates.titles` in `config/defaults.json`; a title may be added later). Each is under `packaging.titleMax` characters and passes the text rules of the final title: no model or vendor name, no private word, no stock phrase, no em-dash.
- Two titles that share 70% or more of their words that matter fail, naming the pair (`sameShare`). The words are folded as the idea score folds them (`tools/packaging/lib/fold.mjs`, pinned to `scout/src/idea/signals.ts` by `fold-cases.json`). Two titles that differ only by case and punctuation are the same title.
- `thumbnails`: exactly 3. `words` is 0 to 5 words. Two ideas with the same `idea` and `moment` fail as the same idea twice. The check cannot see colour, so a colour change is not a new idea.
- `facts` and `moment` use the hook's fact refs (`evidence:<ref>`, `o:<video id>`, `planned:<what will be filmed>`, and after recording `moment:<id>`), checked by the hook's own code (`tools/hook/lib/score.mjs`, with the file loaders in `tools/hook/lib/refs.mjs`). A thumbnail moment must be `planned:` or `moment:`, since a thumbnail shows a real frame.
- `rulesApplied` lists the Packaging rule ids (from the Packaging section of `skills/story-principles/creator-rules.md`) the candidates were written against. `yt packaging candidates` stops without it, prints the Packaging section and says to run `/yt:candidates`. The final `yt packaging check` does not need it.
- `pick` is `null` until the owner picks. Then it holds the title and thumbnail numbers (they start at 1, as `yt packaging candidates` prints them), the owner's words and the date. An agent records the pick and never chooses.

## After recording

Run `yt packaging candidates --after` once `moments/moments.json` exists. A `planned:` ref the agent could not re-point at a real moment marks its candidate stale. It stays in the file, shows as stale, and cannot be picked. A pick on a stale candidate is a problem that says to ask the owner again.

## What is enforced

- `yt packaging candidates` prints the whole set and exits 1 on any problem. It never writes the file.
- `yt rec preflight` has a line "packaging candidates checked and picked". It fails when the file is missing, fails its check or has no pick (`tools/rec/lib/preflight.mjs`, `tools/packaging/lib/candidates-run.mjs`).
- The final `yt packaging check` fails when the upload title is not one of the candidate titles (case, spacing and curly quotes do not matter). A new title is added to the list first and passes the same checks. A thumbnail text that is none of the candidates' words is a warning.
- A video folder made before this feature has no `candidatesRequired: true` in its `video.json` (`yt init` writes it now). It gets warnings instead of failures, so earlier videos are not blocked.
