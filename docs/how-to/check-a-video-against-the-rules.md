# Check a video against the rules

Each yt step has a checklist of rules from the rules bank (`rules/`). The step checks the video's own files against every line and records a verdict per rule. This is how the bank gets used, not just stored.

## Read the list

Run `yt rules checklist <step>` in the video folder. The steps are idea, hook, style, storyboard, scenario, script, build, music, sfx, packaging, shorts and after-publish. `rules/steps.json` says which docs run each one.

The list holds every active rule of the step's concepts that fits the video's format and that our data does not contradict. Nothing is cut to fit a size (owner, 2026-12-09: "2, apply this to all rules sections"). It has three groups:

- **YouTuber rules** come from what the top creators teach, with a staff or top-tier source, grade A or B, or support in our data. They are strict: a fail gets fixed, or the owner waives it.
- **YouTuber notes** are the rest of what the creators teach: only other-tier sources, grade C or D, no support in our data. They are judged like the strict ones, but a fail is a note and never blocks.
- **Our data** comes from our own view studies (the success-formula study of 2026-12-08, in the owner's reports folder). None passed correction, so these are hints and a fail is a note.

```
packaging: 161 lines for build (135 strict, 20 notes, 6 our data), batch 1 of 3
YouTuber rules (strict: fix a fail, or the owner waives it):
TI2 Title and thumbnail promise something the video delivers; accurate, not baiting. (grade A, staff)
...
batch 1 of 3: every line in every batch needs an entry in rules/packaging.json; next: yt rules checklist packaging --batch 2
```

A later batch carries on where the last one stopped, under its group heading:

```
YouTuber notes (weaker tier or grade: judged, a fail is a note):
TH22 One subject, a plain background, half the frame empty, two colours at most. (grade C, other)
...
Our data (hints from our view studies: a fail is a note):
TH86 Commentary, character: a face or character with one strong emotion. (our data: commentary 1.6x, character 2.2x, p 0.02)
```

A YouTuber line is the id, the short rule, the evidence grade and the best source tier. An our-data line ends with its numbers. A study rule sets `"origin": "study"` and a `stat` in its bank file. Rules that are not active (rejected, merged, testing) are never on the list.

The list depends on the video. The channel sets the format (build, commentary or character), and a rule whose fit for that format is "no" is left out. A video with a voice style leaves out the voice-style rules in the script step.

## Batches

A printed batch is at most 6,000 characters (`cap` in `rules/steps.json`), so an agent can read the list in parts. The strongest lines come first (tier, then grade, then source count), strict before notes before our data. The first line says how many batches there are and the last line names the next one. `yt rules checklist <step> --batch 2` prints the second, `--all` prints them all at once, and `--json` gives every line with the three groups apart (`strictLines`, `noteLines`, `studyLines`). The batches split the printing only: every line of every batch needs its entry.

## Read one rule

`yt rules show <id>` prints the rule in full: detail, why it holds, sources, what our own data says. Use it only when a line is not enough. Old R ids work too.

## Write the verdict

Write `rules/<step>.json` in the video folder. One entry per id on the list, in every batch and all three groups:

```json
[
  { "id": "HK2", "verdict": "pass", "why": "The first line names the result." },
  { "id": "HK3", "verdict": "fail", "why": "Throat-clearing before the first fact.", "at": "0:04" },
  { "id": "HK5", "verdict": "na", "why": "No intro card in this cut." }
]
```

The verdict is `pass`, `fail`, `na` or `waived`. `waived` is a fail the owner let go, and `why` then holds the owner's words in quotes, like `owner, 2026-12-09: "fine for this one"`. A waiver with no quoted words counts as a fail. `why` is one plain sentence. `at` is a timeline time where it applies.

Who writes it: in a step that shows the owner options, the judge agent writes it last, from its own cold reading (next section). In the build step the critic writes `rules/build.json`, in after-publish the analyst writes `rules/after-publish.json`. When one of these agents, the scenario checker, the script writer or the sound designer ends without its file, the agent stop hook says so in one line, with or without the flow, and the lead sends it back (`tools/rules/lib/agent-rules.mjs`).

## Show what failed

End every step's report with `yt rules summary <step>` (it reads `rules/<step>.json`; pass another file as a second argument). It prints what failed in the three groups (the notes group only when the file has a YouTuber note):

```
packaging rules: YouTuber rules 1 failed of 135; YouTuber notes 1 failed of 20; Our data 2 failed of 6
YouTuber rules failed (strict: fix a fail, or the owner waives it):
- TI2 at 0:00: the title promises a result the video never shows (rule: Title and thumbnail promise something the video delivers; accurate, not baiting)
YouTuber notes failed (weaker tier or grade: judged, a fail is a note):
- TH22: three subjects on a busy map (rule: One subject, a plain background, half the frame empty, two colours at most)
Our data failed (hints from our view studies: a fail is a note):
- TH88: no number in the thumbnail (rule: A number in the thumbnail)
- TH89: dark at phone size (rule: Bright, high-contrast thumbnail at phone size)
```

`yt flow` warns about a step with failed strict YouTuber rules until each is fixed or waived. A failed YouTuber note or our-data rule gives no warning and never blocks.

## Options are judged before the owner sees them

Every step that shows the owner a choice runs the `yt:judge` agent (`agents/judge.md`) first, with the step as its input: idea, hook, style, storyboard (the brief with the storyboard), script (the voice lines), music, sfx, shorts and packaging. The judge gets the options and what the video delivers, never the writer's reasoning. It scores each option 0 to 10 against every line of `yt rules checklist <step>` (every batch, all three groups) and `skills/story-principles`, and lists its fails on the strict YouTuber rules and its notes on the YouTuber notes and Our data. An option that fails a strict YouTuber rule is rewritten in its file when a true version exists, else dropped: it stays in the file, the owner still sees it with its score, and it can't be picked. A YouTuber note or an Our-data miss is a note on the option, never a drop.

The scores go in `judge/<step>.json` (schema `schema/judgment.schema.json`): per option its id, score, verdict (keep, rewritten, dropped), fails, notes and one line of why, the judge's model and time, and up to 3 best combinations. `yt rules judgment <step> --stamp` adds the hash of each option and of the whole set as they are then. What counts as an option comes from the step's own file (`tools/rules/lib/options.mjs`): a title or a thumbnail idea, a hook candidate, a voice style, a version of a beat's line, a candidate track for a music spot, a candidate sound for a cue, a Short, an idea file. A pick and the owner's words are never part of an option, so recording a pick keeps the judgment fresh.

`yt rules judgment <step>` prints every option with its score and reason, and exits 1 when the options are not judged, changed after judging (it names which), the judgment was never stamped, a kept option has a strict YouTuber fail, or a YouTuber note or our-data rule sits under `fails` instead of `notes`. It also prints the step's rules check problems. The lead shows the owner every option in full with its score from this output.

### Thumbnails are judged on the picture

A thumbnail idea in words can read well and still be green specks at phone size. So in the packaging step the judge looks at the picture first. `yt packaging glance` puts every thumbnail candidate's image (its `sketch`, else its `frame`) at 320x180 and 168x94 among real thumbnails from the same search, in `packaging/glance.png`, and records each image's hash in `packaging/glance.json` (`tools/packaging/lib/glance.mjs`). The judge answers the first-glance test (TH90) for each thumbnail with an image, in its entry's `glance`: the one thing seen in one second, the feeling, and pass or fail. Nothing readable, or no single focus, is a strict fail.

The thumbnail rules carry `image` in the bank. `picture` rules (TH29, TH32, TH33, TH34, TH39, TH41, TH89, SB15 and others) are judged on the strip: `na` is allowed only when no thumbnail has an image. `final` rules (TH42, TH48: exact colours, the typeface) may stay `na` until the final design. `yt rules judgment packaging` (`firstGlanceProblems` in `tools/rules/lib/judgment.mjs`) refuses a picture-rule `na` in `rules/packaging.json` while a thumbnail has an image, a thumbnail with an image and no first-glance answer, a pass with "nothing" seen, and a fail without TH90 under `fails`. A missing glance, an image changed after the glance, or a judgment stamped on an older glance makes the judgment stale; `--stamp` refuses until `yt packaging glance` has run. A thumbnail with no image yet (a planned moment before recording) needs no glance.

`yt packaging candidates` prints the scores next to each candidate and fails on the same problems, and refuses a pick on an unjudged, stale or dropped candidate. `yt hook pick` and `yt voice style pick` refuse a dropped option and warn when the options are not judged.

## What the flow does with it

With `flow` on, a done stage whose rules work does not stand is reopened (`reopenUnruled` in `tools/flow/lib/rules-check.mjs`): its `rules/<step>.json` is missing, written for other ids because the bank changed, or holds a strict YouTuber fail without the owner's waiver, or its options were never judged or changed after judging. The stage reads stale, names the agent that writes the file (the judge, the scenario checker, the critic, the analyst) or, for a fail, the owner, and becomes the next step. So a stage finished before a rule or the judge existed comes back by itself, and a bank change brings back the stages it touches. A stage settled before the flow was switched on (an exported video) is left alone. `yt flow end` of a reopened stage still asks for the rules check first.

A stage that waits for the owner's pick waits for the judge first (`missing` or `stale` with the judge as the next step), and a stage whose options changed after judging goes stale. `yt flow end <stage>` of a stage that reads as done, and `yt flow accept <stage>`, refuse while the stage's rules check is missing, older than the step's files (or, in a step with options, its judgment is stale), written for other ids, or has a strict YouTuber fail without the owner's waiver in their words (`tools/flow/lib/rules-check.mjs`, `stageBlockers`). A missing entry for a YouTuber note or an our-data rule makes the check stale too; their fails never block. The stages and their steps are in `rules/steps.json` (`flowStages`) plus the judged stages: hook, title and thumbnail, voice style, voice lines, storyboard, music and effects. `yt flow end <stage> --failed` is never held back.

A video without `flow` has no stage to block. There the step's own command reports the same problems (`yt rules judgment <step>`, `yt packaging candidates`), the pick commands refuse a dropped option, the agent stop hook names a missing verdict file, and `yt rec preflight` and the final `yt packaging check` warn about an unjudged title set.

## Check the file

`yt rules check <step> <file>` checks the file against `schema/rules-check.schema.json` and against the step's checklist as it is now, every batch and all three groups. It prints each problem and exits 1. A clean file prints the count per group, the verdict counts and the summary. A problem is an id with no entry (it says which group the id is in), an id that is not on the list, or a bad entry. When the bank changes, the list changes, so run the check again.
