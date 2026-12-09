# Rules bank: design

Status: draft, 2026-12-09, waiting for the owner's approval. Branch `feature/rules-bank`, worktree `~/Desktop/web/youtube/yt-worktrees/rules-bank`.

## Why

The owner wants every craft principle from the how-to-YouTube videos we have studied, in depth, as a data bank for yt, and each yt step to check the video against the principles that matter for it, as a checklist.

Two things went wrong before. The November study (51 videos, 970 rules, 150 clusters, `workspace/features/learning-material/rules/`) was grouped by stage and cut down to about 100 one-line rules in `skills/story-principles/creator-rules.md`. The December study (72 videos, `<reports>/2026-12-08-creator-lessons/`) was merged into a 45-rule playbook, and a 30-minute thumbnail masterclass shrank to three lines. The owner noticed ("there is more for thumbnails ... psychology, content, composition, main character"). Depth was lost both times at the merge step.

The owner is also worried that weaker creators put misleading advice in. Checked: most of the old 51 speakers are top strategists or YouTube staff, and a handful are smaller channels. So sources are kept but weighted by who speaks.

Owner decisions so far (2026-12-09): one bank rebuilt from all videos, replacing the stage rule file as the source ("1"); separate files, with care for agent context ("we don't want to overload the agent context"); order of work "first verify, then research, plan, build in the worktree, verify again, test".

## Goals

- One file per concept, holding every principle from all 113 videos (51 + 72, 10 shared), with no depth lost: what is said, the example, the speaker, the video and timestamp, the evidence.
- Each principle exactly once, with a stable id. A principle that belongs to two concepts lives in one and is linked from the other.
- Each principle carries a source tier and an evidence grade, and what our own data says about it.
- Each yt step gets a short checklist built by a script from the concepts it needs, under a fixed size cap, and an instruction to check the video's own data against every line and record the verdict.
- Nothing that works today breaks: the idea, hook and packaging steps keep refusing output that cites no rule ids, and the old R ids keep working.

## Non-goals

- No change to the hard rules in AGENTS.md (honesty, real chronology, privacy, no face, no label chips, the cue budget, owner gates). Advice that breaks one is kept in the bank as rejected, with the reason.
- No new blocking checks. A checklist verdict is advice for the step and the owner. Only the existing citation refusals stay as they are.
- No new script checks for principles in this feature. A principle can be marked "a script could check this" for later.
- The success-formula study is not changed. When it reports, its results update the "our data" field of the principles it tested; that is a later small task.

## Anti-goals (failure even if it works)

- Context bloat: a step agent loading a whole bank file, or a checklist that grows every time the bank grows.
- Depth lost again: a bank file that reads like a summary of a summary.
- Weak advice dressed as law: a principle backed only by a small channel's opinion showing up in a checklist.
- Invented citations: a quote, a number or a timestamp that is not in the transcript.

## Constraints

- `<reports>` below is the owner's reports folder in the agent runtime's user folder (outside the repo).

- Transcripts are other creators' words and stay local and gitignored, as today. The bank holds short quotes (a sentence at most) and timestamps, like the existing notes files.
- AGENTS.md loads in every session, so nothing from the bank goes there. Step docs get one short instruction each.
- Token budget rules: subagents on the default model unless the task is hard, at most 4 at once, a fresh agent per batch, a handoff at 150k context.
- Outward-text rules: no em-dashes, no stock phrases, short plain lines.
- Voice styles (`feature/voice-styles`, from the ai-vs-ai-rts session, merging first, likely 2026-12-09). It adds `voice-styles/<id>/` (rules, moves, patterns, lexicon, measured from real videos of one kind), a "voice style" flow stage before the voice draft, and changes `skills/script`, `agents/script-writer.md` and `tools/flow`. So:
  - Who owns what: a voice style owns measurable narration style (speed, sentence length, joke rate, softeners, day and round markers, the wording of endings). The bank's voice-script concept owns general craft (clarity by ear, explaining at the moment of need, a question before an explanation). A bank principle that states a number or habit a style also sets is marked `owner: voice-style` and is left out of the script checklist when the video has a style. On a conflict, the picked style wins.
  - The script step's checklist runs after `yt voice style show`, never in its place.
  - This branch is rebased on main after voice-styles merges, before any change to `tools/flow`, `skills/script` or `agents/script-writer.md`.

## Approaches

1. Rebuild one bank from all 113 videos, with source tiers, and generate the stage file from it. Picked by the owner.
2. Keep `creator-rules.md` and add a concept bank beside it. Cheaper, but two rule sets that can disagree, and the weaker sources stay mixed in. Not picked.

## Design

### Concepts (14 files)

ideas, formats-series, titles, thumbnails, hooks (the first 30 s), stakes-escalation, story-structure (including endings), pacing-retention, voice-script (narration, viewer psychology), editing, sound-music, style-brand, shorts, after-upload (analytics, strategy, testing).

A principle goes to the concept where a viewer meets it first. "The first shot shows the thumbnail's subject" lives in hooks, and thumbnails links to it.

### Files

- `rules/bank/<concept>.json`: the source of truth, checked by `schema/rules-bank.schema.json`.
- `rules/bank/<concept>.md`: made from the JSON by a script, for people to read. Never edited by hand.
- `rules/sources.json`: every video (id, title, channel, date, views, length) and every speaker with a tier.
- `rules/steps.json`: which concepts each yt step checks, and the size cap.
- `rules/aliases.json`: old R id to new id.
- `skills/story-principles/creator-rules.md`: becomes a generated file, rebuilt from the bank in the same section layout (Idea to After publish, Testing, Rejected, the line shape `- <id> (grade X, ADOPT|ADAPT): ...`, the 40-word cap), so the code that reads its sections keeps working. A line shows the R id when the principle has one, otherwise the new id.
- The tool: `tools/rules/rules.mjs`, registered in `tools/yt/lib/dispatch.mjs`.

### One principle

- `id`: concept prefix and number, for example `TH14` (thumbnails), `HK3` (hooks). Stable: a merged or dropped id stays in the file as `merged into` or `dropped`, never reused.
- `rule`: one plain sentence.
- `why`: why the rule exists, what it does for the viewer or the algorithm, with its basis: the creator's stated reason, YouTube staff, our data, or our inference (owner, 2026-12-09: "add not only the rule but explanation why the rule exists"). Cited like the rule. Not in the checklist line; `yt rules show` prints it.
- `short`: the checklist line, 15 words at most.
- `detail`: what the speakers say, in full, in plain words, with their examples. As long as it needs to be.
- `sources`: each with video id, speaker, timestamp (m:ss) and an optional short quote. A citation must be findable in the transcript.
- `evidence`: grade A to D as in the November audit (A numbers from two creators or YouTube staff, B numbers from one creator or named examples, C experience, D opinion).
- `tiers`: the best speaker tier among its sources (staff, top, other) and the count per tier.
- `ourData`: supported, contradicted or untested, with the numbers and the report it comes from.
- `formats`: build, commentary, character, each yes, adapt (with how) or no (with why).
- `status`: active, testing, rejected (with the reason, for example an AGENTS.md hard rule), merged, dropped.
- `related`: ids in other concepts.
- `checkable`: script, judge or none: whether a later script could decide it.
- `alias`: the old R id when the principle comes from a November cluster. Old ids stay valid for good.
- `enforced`: the bracket text of a check that already enforces it (for example `[yt cut story: hook-phrase]`), carried into the generated `creator-rules.md` so the bracket test keeps holding.
- `measure` (status testing) and `whyNot` (status rejected): the texts the Testing and Rejected sections need today.
- `ourData` carries the date of the reading it quotes.

### Source tiers (by speaker, not by channel)

- staff: YouTube employees (Creator Insider, YouTube Creators, the YouTube channel).
- top: strategists and creators with a public record at the top: Paddy Galloway, MrBeast and his team, Film Booth (Ed Lawrence), Aprilynne Alter, Colin and Samir, Hayden Hillier-Smith, Jenny Hoyos, Johnny Harris, Mark Rober, Marques Brownlee, Kallaway.
- other: everyone else (for example Ali Abdaal, Learn By Leo, Nate Black, Logan Smith, Philipp Humm, Cutting Concepts, Think Media, vidIQ, Channel Makers, Jake Trinder, Jon Dorman, interview hosts speaking for themselves).

The research step writes the speaker list into `rules/sources.json`. The owner can move anyone between tiers; that is one edit, and checklists follow.

### What reaches a checklist

A principle is eligible when its status is active and at least one holds: a staff or top source, grade A or B, or our data supports it. Contradicted by our data means it is shown as "our data says no" or left out, never as a rule to follow. Principles backed only by "other" sources stay in the bank and never reach a checklist.

### Checklists and context

- `yt rules checklist <step> [--format build|commentary|character]` prints the step's eligible principles, one line each: id, the `short` line, grade, tier. Shared ids appear once. The format comes from the channel when run in a video folder.
- Cap: about 1,500 tokens (counted as 6,000 characters) per checklist. When there are more lines, it keeps the strongest (tier, then grade, then source count) and ends with "N more in the bank: yt rules list <concept>".
- `yt rules show <id>` prints one principle in full. A step agent reads detail only this way, one id at a time.
- `yt rules list <concept>` prints all ids and short lines of one concept.
- `yt rules lint`: schema, unique ids, every `related` and alias resolves, every step's concepts exist, the md files match the JSON, the generated `creator-rules.md` matches, no em-dashes, every citation's video is in `sources.json`.
- `yt rules render --write`: writes the md files and `creator-rules.md` from the JSON. Lint only compares, so a hand edit to a generated file fails lint.
- `yt rules cite-check`: the citation check against the transcripts. Separate from lint, because the transcripts are gitignored and live only in the main checkout and the reports folder.
- Lint also checks that every R id in the November audit (150 clusters) resolves through the aliases, so the merge cannot silently drop an old rule.

### Steps

`rules/steps.json` maps steps to concepts. First cut (the plan may refine it):

- idea: ideas, formats-series, titles, thumbnails (the rough package at the idea gate)
- hook: hooks, titles, thumbnails
- brief and storyboard: story-structure, stakes-escalation, hooks
- scenario (animated): story-structure, stakes-escalation, pacing-retention
- script (voice draft): voice-script, story-structure
- build (editor and critic): editing, pacing-retention, story-structure, stakes-escalation
- music and sfx: sound-music
- packaging: titles, thumbnails, style-brand
- shorts: shorts, hooks
- after-publish: after-upload

Each of these commands or skills gets one step near its start: run `yt rules checklist <step>`, check the video's own files against every line, and write `rules/<step>.json` in the video folder: one entry per id with pass, fail or n/a, the reason, and a timeline time where it applies. The report to the owner names the fails. A missing or stale checklist file is a warning in `yt flow`, not a stop.

The idea, hook and packaging steps keep their `rulesApplied` refusal. It now accepts new ids and old R ids (through the alias file). Both section parsers (`tools/core/lib/creator-rules.mjs` and `scout/src/idea/rules.ts`) accept both id shapes. The scout's code checks keyed on R1, R4, R35 and R41 look their principle up through the alias, so they keep running if a principle is renumbered or merged. Docs and tests that name R ids (`commands/candidates.md`, `commands/packaging.md`, `agents/analyst.md`, the step tests) keep working through the aliases.

### Research (how the bank is filled)

Inputs: the 52 November transcripts in the main checkout (`~/Desktop/web/youtube/video-editing/workspace/features/learning-material/transcripts/`, with `data/how-to-youtube.tsv`) and the 72 December caption files (`<reports>/2026-12-08-creator-lessons/data/<creator>/`). Agents get absolute paths.

1. Extract, by video. Fresh agents, about 9 transcripts each (about 13 agents, at most 4 at once). Each reads every transcript in full and writes every principle it finds as raw entries (concept, rule, detail, speaker, timestamp, quote, backing) to `workspace/features/rules-bank/raw/<batch>.jsonl`. No merging at this step. The November notes and December reports are not used as input, so depth comes from the transcripts.
2. Merge, by concept. A fresh agent per concept (14) reads only its raw entries and the existing rules that map to it, merges duplicates into principles, keeps all distinct detail, assigns ids and grades, maps old R ids, and writes `rules/bank/<concept>.json`.
3. Check, by script. Every citation: the video exists, the timestamp is inside the video, and the quote (when given) is found in the transcript near that time. Failures go back to the concept agent once.
4. Cross-concept pass. One agent reads all short lines and the related links, finds principles that ended up in two concepts, and keeps each in one.
5. Our data. One agent fills `ourData` from the round 1 and round 2 reports, the Agent Devlog readings and the niche benchmark.

### Switching over

The bank becomes the source in one commit: the generated `creator-rules.md` replaces the hand-written one, with the parsers and tests changed in the same commit. Until then the old file stays the source and the bank is unused.

## Calls made (not the owner's, open to change)

- Old R ids stay valid for good, through the aliases.
- The generated `creator-rules.md` keeps today's layout, so the existing tests mostly keep their shape. The test that reads counts from the November `audit.md` changes to read them from the bank.
- Tiers: Jenny Hoyos and Kallaway are top (proven results in Shorts and hooks); Ali Abdaal is other (he sells courses on the topic). The owner can move anyone.
- Bracket tags move into the bank (`enforced`), so no enforcement tag is lost.

## Left to the builder

- The exact JSON field names and the schema details.
- How the token count is estimated (characters per token).
- The id prefixes for each concept.
- Where in each command doc the checklist step goes, and its wording.
- Batch sizes and which transcripts go together.

## Done means

- 14 bank files, every principle cited and passing the citation check, md files generated.
- `yt rules checklist` for every step under the cap, with real content.
- `creator-rules.md` generated, and all existing tests pass (scout idea rules, hook cites, packaging, creator-rules tests, brackets).
- Each step doc has its checklist step, and one real video folder has been run through two steps as a check.
- A thumbnail spot check: every concept in the thumbnail deep dive (`<reports>/2026-12-09-thumbnail-deep-dive.md`, 48 concepts) is in the bank.
