# Write the packaging candidates

The thumbnail and the title are decided before the build, not after the cut. The thumbnail comes first, right after the idea, then the title, then the hook (owner, 2026-12-09: "I also want thumbnail to be second important in the order after idea, then title"; why: [follow-the-flow.md](follow-the-flow.md#why-the-thumbnail-comes-second)). `/yt:candidates` (`commands/candidates.md`) writes `packaging/candidates.json` in the video folder, checks it, has the judge score every candidate cold, shows the 3 thumbnails to the owner with their scores and records that pick, then does the same for the 10 titles. The check is `yt packaging candidates` (`tools/packaging/lib/candidates.mjs`). The picture work itself is in [make-the-thumbnail.md](make-the-thumbnail.md).

## The order

1. The writer (the lead) writes the 3 thumbnail ideas, with `titles` left empty, and fixes what `yt packaging candidates` prints.
2. The writer runs `yt packaging glance` when any thumbnail has an image (see The glance below). It runs again after any change to a thumbnail's picture.
3. The `yt:judge` agent (`agents/judge.md`) runs with the step `packaging`, without asking. It checks the glance first (`yt packaging glance --check`) and stops when it is missing or stale. It reads `candidates.json` cold, never the writer's reasoning, with every batch of `yt rules checklist packaging` (all three groups: strict YouTuber rules, YouTuber notes, Our data), `skills/story-principles` and what the video delivers (the brief, the hook pick, the decisions, the cut, the moments, the voice draft). It scores every title and thumbnail 0 to 10, lists strict YouTuber-rule fails and notes on the YouTuber notes and Our data, rewrites a failing candidate in place when a true version exists or drops it, scores the best 3 title and thumbnail pairs, and writes `judge/packaging.json` and `rules/packaging.json`. Then `yt rules judgment packaging --stamp`.
4. `yt packaging candidates` prints every candidate with its score, its first-glance answer, fails and notes. The lead shows the owner the 3 thumbnails in full with their scores, and `packaging/glance.png`. The owner picks the thumbnail.
5. The writer adds the 10 titles, the judge runs again, and the owner picks a title from the 10, shown in full with their scores beside the picked thumbnail, and the best pairs.
6. A change to any candidate after judging (a rewrite, a new title, a ref re-pointed with `--after`) makes the judgment stale, and the judge runs again before the owner sees the set. New titles leave the thumbnail's own scores as they were: `yt flow` holds the two stages apart.

## The file

```json
{
  "titles": [ { "text": "...", "angle": "result", "facts": ["planned:the timer rings"] } ],
  "thumbnails": [ { "idea": "a timer at zero, ringing", "moment": "planned:the ring", "words": "IT RANG", "sketch": "packaging/sketches/t1-rang.png" } ],
  "pick": null
}
```

- `titles`: empty until the thumbnail is picked, then 10 or more (`packaging.candidates.titles` in `config/defaults.json`; a title may be added later). Each is under `packaging.titleMax` characters and passes the text rules of the final title: no private word, no stock phrase, no em-dash. Model names are fine.
- Two titles that share 70% or more of their words that matter fail, naming the pair (`sameShare`). The words are folded as the idea score folds them (`tools/packaging/lib/fold.mjs`, pinned to `scout/src/idea/signals.ts` by `fold-cases.json`). Two titles that differ only by case and punctuation are the same title.
- `thumbnails`: exactly 3. `words` is 0 to 5 words. Two ideas with the same `idea` and `moment` fail as the same idea twice. The check cannot see colour, so a colour change is not a new idea.
- `sketch` and `frame` are optional paths in the video folder: the sketch cropped from the real frame, and the frame itself. Add them as soon as a frame exists. An older file that only names the path in `idea` still works: the glance takes an image path in the idea text that is on disk, sketches first, and says to move it into `sketch`.
- `facts` and `moment` use the hook's fact refs (`evidence:<ref>`, `o:<video id>`, `planned:<what will be filmed>`, and after recording `moment:<id>`), checked by the hook's own code (`tools/hook/lib/score.mjs`, with the file loaders in `tools/hook/lib/refs.mjs`). A thumbnail moment must be `planned:` or `moment:`, since a thumbnail shows a real frame.
- `rulesApplied` lists the Packaging rule ids (from the Packaging section of `skills/story-principles/creator-rules.md`) the candidates were written against. `yt packaging candidates` stops without it, prints the Packaging section and says to run `/yt:candidates`. The final `yt packaging check` does not need it.
- `pick` is `null` until the owner picks. Then it holds the thumbnail number, and later the title number too (they start at 1, as `yt packaging candidates` prints them), the owner's words and the date. A pick with only the thumbnail is fine until the titles are written. An agent records the pick and never chooses.

## The glance

```
yt packaging glance [packaging/candidates.json] [--check]
```

It renders every thumbnail candidate's image (its `sketch`, else its `frame`) filled to 16:9, as a phone shows it. The top rows are 320x180, one per candidate, ours first and then three real thumbnails from the same search. The bottom rows are 168x94, ours mixed among them. The real thumbnails come from `yt outliers` (`hook/outliers/thumbs`, ranked by its `outliers.json`; then `packaging/outliers` and `outliers`). With none, it says where it looked and the strip shows ours alone. A candidate with no image gets a grey "no image" tile.

It writes `packaging/glance.png`, each candidate alone at 320x180 in `packaging/glance/thumbnail-<n>.png`, and `packaging/glance.json` with each image's path and hash and a stamp of the set. A changed, added or removed image makes the glance stale. `--check` renders nothing and exits 1 when it is missing or stale. ffmpeg runs at utility priority with 8 threads (`tools/packaging/lib/glance-render.mjs`).

The judge answers the first-glance test (TH90) for every thumbnail with an image: the one thing seen in one second, the feeling, pass or fail. Nothing readable or no single focus fails, and the thumbnail is rewritten or dropped. Image rules may be `na` only for a thumbnail with no image, or for what only the final design decides. `docs/how-to/check-a-video-against-the-rules.md` has the details.

## After recording

Run `yt packaging candidates --after` once `moments/moments.json` exists, after the judge has scored the re-pointed set. Real frames exist now: add each thumbnail's `frame` (and `sketch` when one is made) and run `yt packaging glance` before the judge. A `planned:` ref the agent could not re-point at a real moment marks its candidate stale. It stays in the file, shows as stale, and cannot be picked. A pick on a stale candidate is a problem that says to ask the owner again.

## The judgment

`judge/packaging.json` (schema `schema/judgment.schema.json`) holds one entry per candidate, with the ids `title-1` to `title-10` and `thumbnail-1` to `thumbnail-3`: its score, its verdict (keep, rewritten, dropped), its strict YouTuber-rule fails, its notes (YouTuber notes and Our data), one line of why, for a rewrite the old words, and for a thumbnail with an image its first-glance answer (`glance`). The judge's model and time are at the top, with up to 3 best pairs. `yt rules judgment packaging --stamp` adds the hash of each candidate as judged, of the whole set, and of the glance it was judged on; the hash covers the titles and thumbnails only, so writing the pick keeps it fresh.

## What is enforced

- `yt packaging candidates` prints the whole set with the scores and exits 1 on any problem. A missing or stale glance while a thumbnail has an image is a problem, and so are the first-glance and image-rule refusals above. It never writes the file. A set that is not judged, was changed after judging (the changed candidates are named), was never stamped, or keeps a candidate with a strict YouTuber fail is a problem. So is a pick on such a set or on a dropped candidate. A pick dated before the judgment is a warning that says to show the owner the scores.
- `yt rec preflight` and the final `yt packaging check` only warn about the judgment, so a video picked before the judge existed still records and ships.
- `yt flow` has a thumbnail stage right after the start, then a title stage. It waits for the glance and the judge at the thumbnail stage before the owner's pick (its next step reads "yt packaging glance, then the yt:judge agent" while the glance is missing or stale), and for the judge again at the title stage. Each stage is judged on its own part of `judge/packaging.json` (`packaging:thumbnail`, `packaging:title`), and a strict rule failed in `rules/packaging.json` holds back only the stage its rule is about (title rules the title, thumbnail and brand rules the thumbnail). `yt flow end thumbnail` and `yt flow end title` refuse while their part of the judgment or `rules/packaging.json` is not current.
- `yt rec preflight` has a line "packaging candidates checked and picked". It fails when the file is missing, fails its check, or has no thumbnail pick, no titles or no title pick (`tools/rec/lib/preflight.mjs`, `tools/packaging/lib/candidates-run.mjs`).
- The final `yt packaging check` fails when the upload title is not one of the candidate titles (case, spacing and curly quotes do not matter). A new title is added to the list first and passes the same checks. A thumbnail text that is none of the candidates' words is a warning.
- A video folder made before this feature has no `candidatesRequired: true` in its `video.json` (`yt init` writes it now). It gets warnings instead of failures, so earlier videos are not blocked.
