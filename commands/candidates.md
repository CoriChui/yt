---
name: candidates
description: Draft 10 title candidates and 3 thumbnail ideas for this video from the owner's hook pick, check them, have the judge score them cold, show all 13 in full with their scores and record the owner's pick. Run it right after the hook pick, before recording. After recording, run it again to mark candidates whose planned moments never happened.
argument-hint: "[after]"
disable-model-invocation: true
---

# The candidates stage

Mode: $ARGUMENTS

Run this in a video folder (one with `video.json`). Use after mode when the owner says "after" or when `moments/moments.json` exists and recording is done. Otherwise use the default mode. Say which mode in one line before starting.

The packaging is decided before the build. The tools never write a title; you write the candidates, `yt packaging candidates` checks them, the judge agent scores them cold, and the owner picks from the scored set. The details are in `$(yt root)/docs/how-to/write-packaging-candidates.md`. Read the Packaging section of `$(yt root)/skills/story-principles/creator-rules.md` too.

Run `yt rules checklist packaging` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/packaging.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary packaging`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note. The judge (step 5) reads the same checklist cold and writes `rules/packaging.json` again from its own reading; its file is the one that counts.

## Before recording

1. `hook/pick.json` must exist (the owner's hook pick). If it does not, say the next step is `/yt:hook` and stop.
2. Read `video.json`, the picked hook (`hook/candidates.json`, the entry named in `hook/pick.json`) and `yt pitch <pitch id>`. Note the evidence refs and the outliers a fact can point at.
3. Write `packaging/candidates.json` (schema: `$(yt root)/schema/packaging-candidates.schema.json`):
   - `titles`: exactly 10, each under 60 characters, each a different angle or a clearly different wording. `angle` names what makes it different (result, stake, versus, number, question). `facts` lists the planned facts or moments the title claims, as refs: `evidence:<ref>`, `o:<video id>` or `planned:<what will be filmed>`. It can be empty when the title claims no fact. Name the build and the constraint, use a searchable noun, never overclaim. A model name is fine when that model does the work on screen.
   - `thumbnails`: exactly 3. `idea` is the picture in one line. `sketch` and `frame` are the paths of its sketch and its real frame, once they exist. `moment` is the real moment it comes from, `planned:<what will be filmed>` before recording and `moment:<id>` after. `words` is 0 to 5 words of thumbnail text. Three different pictures, not one picture in three colours: each idea says in one line how it differs from the other two (R43).
   - `rulesApplied`: the Packaging rule ids from the section you just read that the candidates were written against (for example R10, R43 and R123). `yt packaging candidates` refuses a file without them and prints the section.
   - `pick`: `null`.
   Never invent an event, a number or a quote. Every candidate points at something that will really be on screen.
4. Run `yt packaging candidates` (add `--fixture <pitch.json>` when the pitch came from a file). Fix every problem it prints without inventing a ref, except "the packaging options are not judged" and a missing or stale glance: step 5 settles those. It never writes the file.
5. When any thumbnail has an image (a `sketch` or `frame`; after recording they all should), run `yt packaging glance`. It puts each one at phone size among real thumbnails from the same search, in `packaging/glance.png`. Do it without asking, and again after any change to a thumbnail's picture. The judge refuses to start without a fresh glance, and `yt packaging candidates` reports a missing or stale one as a problem.
   Then start the `yt:judge` agent with the video folder and the step `packaging`, and nothing of your reasoning. It answers the first-glance test (TH90) for every thumbnail with an image from the strip, scores every title and thumbnail 0 to 10 against every line of the checklist (all batches, all three groups) and `skills/story-principles`, lists strict YouTuber-rule fails and notes on the YouTuber notes and Our data, rewrites a failing candidate in `packaging/candidates.json` when a true version exists or drops it, scores the best 3 title and thumbnail pairs, and writes `judge/packaging.json` and `rules/packaging.json`, stamped with `yt rules judgment packaging --stamp`. This is not an owner gate: do it without asking.
6. Run `yt packaging candidates` again. It prints each candidate with its score, its fails and notes, and the best pairs, and fails while the set is not judged or was changed after judging. Fix what it prints; a change to any candidate (yours, or one the owner asks for) means the judge again before the owner sees it, and a change to a thumbnail's picture means `yt packaging glance` first.
7. Show the owner all 13 in the chat, in full, each with its score: the 10 titles with their angle, and the 3 thumbnail ideas with their moment, words and first-glance answer, with the path of `packaging/glance.png`, a dropped one with the rule it broke, a rewritten one with what it was. Then the judge's best pairs. Never ask for an id the owner has not seen. Wait for the owner's choice.
8. Write the owner's choice into `pick` as `{ "title": <number>, "thumbnail": <number>, "words": "<the owner's words>", "date": "YYYY-MM-DD" }`. The numbers are the ones the check prints (they start at 1). Only the owner's words go in `words`; never pick for them. A dropped candidate can't be picked. Run `yt packaging candidates` again and show that it passes.

## After recording

1. `moments/moments.json` must exist and be current. If it is missing or older than the last recording stop, start the moments-miner agent (see `skills/moments/SKILL.md`), then go on. Running the miner is not an owner gate.
2. Re-point each `planned:` ref at the `moment:<id>` that really shows it, where one does. Leave it as it is when no moment shows it. Never stretch a moment to fit.
3. The re-pointed refs changed the set, so the judgment is stale. Add each thumbnail's `frame` (the real frame of its moment) and `sketch` where one is made, run `yt packaging glance`, and start the `yt:judge` agent again (step `packaging`), as in step 5 above: the scores must hold for what was really filmed.
4. Run `yt packaging candidates --after`. A candidate with a `planned:` ref left is marked stale: it stays in the file, shows as stale and can never be picked. Tell the owner plainly if their pick went stale or was dropped, and ask again with every candidate and its score; do not choose for them.
5. The final title in `packaging/upload.json` must be one of the candidate titles (`/yt:packaging` checks it). A new title is added to the list first, passes the same checks and is judged before the owner sees it.

`moments/` quotes transcripts and is never committed. Do not copy moment text into `packaging/candidates.json`.
