---
name: hook
description: Write and test the hook sentence for this video across the channel's angle families (when it has a table), run a bakeoff on it, have the judge score every candidate cold, and record the owner's pick. After recording, run it again to drop hooks whose facts did not happen.
argument-hint: "[check]"
disable-model-invocation: true
---

# The hook stage

Mode: $ARGUMENTS

Run this in a video folder (one with `video.json`). Use check mode when the owner says "check" or when `moments/moments.json` exists and recording is done. Otherwise use score mode. Say which mode in one line before starting.

The tools never write a sentence. You write the candidates; `yt hook score` checks, ranks and reports them. The angle table in config is provisional and only orders the list. The bakeoff judges the sentences, and the owner picks.

Read the channel's voice file first: `yt channel path voice` prints `voice.md` (a channel without one exits 1, and has no voice file to follow). Start from the owner's own words, spoken aloud, not from a template. The hook sentence is the claim being tested. The first line the viewer hears is a voice line like any other: the owner's own words, or the version they picked from the script writer (`/yt:script`), and one sentence that says the thing on screen. `yt hook score` only warns, about a hello, a subscribe ask, "in this video", a sponsor mention or a very long opening; it never refuses.

Read the Hook section of `$(yt root)/skills/story-principles/creator-rules.md` first. Two rules matter most: no throat-clearing in the first 20 seconds (R15), and the first 10 seconds show the picture the thumbnail promised (R6).

Run `yt rules checklist hook` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/hook.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary hook`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note.

## Score mode (before recording)

1. Read `video.json` and run `yt pitch <pitch id>`. The pitch's search is `packaging.query`. Note its `evidence` refs and `packaging.outliers` refs: a fact can point at those.
2. If `video.json` has `idea.report`, the idea was scored with `/yt:idea`: run `yt channel report <that path>` (it prints the path as it is now, in case the ideas folder was moved) and read `evidence.json` next to the printed report. Start from its `idea.searches`. Write `hook/outliers.config.json`: the pitch's search plus 2 to 4 searches a stranger would type to find the same result, with `"out": "outliers"`. Run `yt outliers search hook/outliers.config.json` (1 to 3 minutes a search, cached for 7 days). Then run `yt scout --channel <id> import-outliers hook/outliers/outliers.json` (the id is the first word of `yt channel` in this folder; without it the rows go to Agent Devlog's data) so later pitches can cite the rows.
3. Run `yt hook families`: it prints this channel's angle families, one a line (Agent Devlog: `mystery`, `result-show`, `how-to`, `warning`, `personal-stake`). If it prints none, the channel has no angle table: skip this step, and write the candidates with no `family`. Otherwise, when `refs/` has a study, `yt refs code` writes `hook/outlier-tags.json` for you from the coded angle families (rows `{ "id", "family", "from": "refs" }`): run it, do not tag by hand, and keep any row it wrote. Only a video with no study gets title-only tagging: tag the top 20 titles in `hook/outliers/outliers.md` by those families from the title words alone, into `hook/outlier-tags.json` as `[{ "id": "<video id>", "family": "<family>" }]`. Leave out titles that fit no family.
4. Write `hook/candidates.json` (schema: `$(yt root)/schema/hook-candidates.schema.json`). It starts with `"rulesApplied"`: the Hook rule ids from the section you just read that the candidates were written against (for example R6 and R15). `yt hook score` refuses a file without them. With a table: one candidate per family at least, or `{ "id", "family", "skipped": "<why>" }` when no honest one exists. With no table: as many candidates as there are honest angles, each without a `family`. Each candidate has:
   - `sentence`: the line a stranger hears in the first 20 seconds. It names a question about the result, a person or a mystery, in plain words. A method question ("how do you do X?") may be written, and is scored as context, never as the stake.
   - `facts`: every claim the sentence rests on, each with a `ref`: `evidence:<ref>` (the pitch's evidence), `o:<video id>` (an outlier row or a pitch outlier), `planned:<what will be filmed>`, or, when `refs/report.json` exists, `refs:<field>` (a line of the report) or `refs:<video id>#<field>` (one reference video). A `refs:` fact backs only a claim like "the references do X", never a claim about our video. A planned fact is a promise the recording must keep.
   - `titles`: 2 or 3, covering the angle.
   - `first20`: what the picture shows in the first 20 seconds. The artifact working or the odd thing happening comes first.
   Never invent an event, a number or a quote.
5. Run `yt hook score`. It puts the Hook section in `hook/bakeoff-brief.md`, so the bakeoff judges against the same rules. If it prints problems, fix the candidates. Never fix a problem by inventing a ref.
6. Run the bakeoff skill on `hook/bakeoff-brief.md` as a round of its own, about the sentence only. Save its report to `hook/bakeoff.md`.
   Then start the `yt:judge` agent with the video folder and the step `hook`, and none of the bakeoff's or your reasoning. It scores each candidate 0 to 10 against `yt rules checklist hook` and story-principles, rewrites one that fails a YouTuber rule when a true version exists, drops it otherwise, and writes `judge/hook.json` and `rules/hook.json`. Not an owner gate: do it without asking. `yt rules judgment hook` must pass before the owner sees anything; a change to any candidate after it means the judge again.
7. Show the owner every candidate in the chat, not just ids or a file path. For each one: the full sentence, its family, its bakeoff score, its judge score from `yt rules judgment hook` (a dropped one with the rule it broke), and one short line on its weak spot (a skipped family gets one line with the reason). Put the bakeoff's pick first with its one reason, then the runner-up, then the rest in score order. Add one line saying the angle table is provisional. Never ask the owner to pick an id they haven't seen the sentence for. Wait for the owner's choice. Record it with their words:

   ```sh
   yt hook pick <id> --words "<the owner's words>"
   ```

   It prints the undo command; pass that on. Every pick and clear also stays in `hook/picks.jsonl`.
8. The thumbnail and the title come before the hook in the order of work (owner, 2026-12-09). If `packaging/candidates.json` has no picked thumbnail and title yet, the next step is `/yt:candidates`; otherwise it is the story brief.

## Check mode (after recording)

1. `moments/moments.json` must exist and be current. If it is missing or older than the last recording stop, start the moments-miner agent (see `skills/moments/SKILL.md`), then go on. Running the miner is not an owner gate.
2. For each candidate that is not skipped, re-point each `planned:` fact at the `moment:<id>` that really shows it. Leave it as it is when no moment shows it: the candidate is then dropped. Never stretch a moment to fit. Facts that point at the pitch's evidence or an outlier row stay as they are; they are records that already exist. Change only refs, never a sentence: the owner picked the words, and `yt hook check` stops if the picked sentence changed.
3. Run `yt hook check` (add `--fixture <pitch.json>` when the pitch came from a file). It writes `hook/check.md` and `hook/check.json`.
4. Tell the owner plainly whether the pick held. If it was dropped, list the facts that did not happen and offer the best kept candidate. The owner decides, and a new choice is recorded with `yt hook pick`.

`moments/` quotes transcripts and is never committed. Do not copy moment text into anything under `hook/`.
