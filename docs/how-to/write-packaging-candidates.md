# Write the packaging candidates

The title and thumbnail are decided before the build, not after the cut. `/yt:candidates` runs right after the owner's hook pick (`commands/candidates.md`). It writes `packaging/candidates.json` in the video folder, checks it, has the judge score every candidate cold, shows all 13 candidates to the owner with their scores and records the pick. The check is `yt packaging candidates` (`tools/packaging/lib/candidates.mjs`).

## The order

1. The writer (the lead) writes the 10 titles and 3 thumbnail ideas and fixes what `yt packaging candidates` prints.
2. The `yt:judge` agent (`agents/judge.md`) runs with the step `packaging`, without asking. It reads `candidates.json` cold, never the writer's reasoning, with every batch of `yt rules checklist packaging` (all three groups: strict YouTuber rules, YouTuber notes, Our data), `skills/story-principles` and what the video delivers (the brief, the hook pick, the decisions, the cut, the moments, the voice draft). It scores every title and thumbnail 0 to 10, lists strict YouTuber-rule fails and notes on the YouTuber notes and Our data, rewrites a failing candidate in place when a true version exists or drops it, scores the best 3 title and thumbnail pairs, and writes `judge/packaging.json` and `rules/packaging.json`. Then `yt rules judgment packaging --stamp`.
3. `yt packaging candidates` prints every candidate with its score, fails and notes, and the best pairs. The lead shows the owner all 13 in full with their scores.
4. The owner picks. A change to any candidate after judging (a rewrite, a new title, a ref re-pointed with `--after`) makes the judgment stale, and the judge runs again before the owner sees the set.

## The file

```json
{
  "titles": [ { "text": "...", "angle": "result", "facts": ["planned:the timer rings"] } ],
  "thumbnails": [ { "idea": "a timer at zero, ringing", "moment": "planned:the ring", "words": "IT RANG" } ],
  "pick": null
}
```

- `titles`: 10 or more (`packaging.candidates.titles` in `config/defaults.json`; a title may be added later). Each is under `packaging.titleMax` characters and passes the text rules of the final title: no private word, no stock phrase, no em-dash. Model names are fine.
- Two titles that share 70% or more of their words that matter fail, naming the pair (`sameShare`). The words are folded as the idea score folds them (`tools/packaging/lib/fold.mjs`, pinned to `scout/src/idea/signals.ts` by `fold-cases.json`). Two titles that differ only by case and punctuation are the same title.
- `thumbnails`: exactly 3. `words` is 0 to 5 words. Two ideas with the same `idea` and `moment` fail as the same idea twice. The check cannot see colour, so a colour change is not a new idea.
- `facts` and `moment` use the hook's fact refs (`evidence:<ref>`, `o:<video id>`, `planned:<what will be filmed>`, and after recording `moment:<id>`), checked by the hook's own code (`tools/hook/lib/score.mjs`, with the file loaders in `tools/hook/lib/refs.mjs`). A thumbnail moment must be `planned:` or `moment:`, since a thumbnail shows a real frame.
- `rulesApplied` lists the Packaging rule ids (from the Packaging section of `skills/story-principles/creator-rules.md`) the candidates were written against. `yt packaging candidates` stops without it, prints the Packaging section and says to run `/yt:candidates`. The final `yt packaging check` does not need it.
- `pick` is `null` until the owner picks. Then it holds the title and thumbnail numbers (they start at 1, as `yt packaging candidates` prints them), the owner's words and the date. An agent records the pick and never chooses.

## After recording

Run `yt packaging candidates --after` once `moments/moments.json` exists, after the judge has scored the re-pointed set. A `planned:` ref the agent could not re-point at a real moment marks its candidate stale. It stays in the file, shows as stale, and cannot be picked. A pick on a stale candidate is a problem that says to ask the owner again.

## The judgment

`judge/packaging.json` (schema `schema/judgment.schema.json`) holds one entry per candidate, with the ids `title-1` to `title-10` and `thumbnail-1` to `thumbnail-3`: its score, its verdict (keep, rewritten, dropped), its strict YouTuber-rule fails, its notes (YouTuber notes and Our data), one line of why, and for a rewrite the old words. The judge's model and time are at the top, with up to 3 best pairs. `yt rules judgment packaging --stamp` adds the hash of each candidate as judged and of the whole set; the hash covers the titles and thumbnails only, so writing the pick keeps it fresh.

## What is enforced

- `yt packaging candidates` prints the whole set with the scores and exits 1 on any problem. It never writes the file. A set that is not judged, was changed after judging (the changed candidates are named), was never stamped, or keeps a candidate with a strict YouTuber fail is a problem. So is a pick on such a set or on a dropped candidate. A pick dated before the judgment is a warning that says to show the owner the scores.
- `yt rec preflight` and the final `yt packaging check` only warn about the judgment, so a video picked before the judge existed still records and ships.
- `yt flow` waits for the judge at the title and thumbnail stage before the owner's pick, and `yt flow end candidates` refuses while the judgment or `rules/packaging.json` is not current.
- `yt rec preflight` has a line "packaging candidates checked and picked". It fails when the file is missing, fails its check or has no pick (`tools/rec/lib/preflight.mjs`, `tools/packaging/lib/candidates-run.mjs`).
- The final `yt packaging check` fails when the upload title is not one of the candidate titles (case, spacing and curly quotes do not matter). A new title is added to the list first and passes the same checks. A thumbnail text that is none of the candidates' words is a warning.
- A video folder made before this feature has no `candidatesRequired: true` in its `video.json` (`yt init` writes it now). It gets warnings instead of failures, so earlier videos are not blocked.
