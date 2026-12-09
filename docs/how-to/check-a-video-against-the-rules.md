# Check a video against the rules

Each yt step has a checklist of rules from the rules bank (`rules/`). The step checks the video's own files against every line and records a verdict per rule. This is how the bank gets used, not just stored.

## Read the list

Run `yt rules checklist <step>` in the video folder. The steps are idea, hook, storyboard, scenario, script, build, music, sfx, packaging, shorts and after-publish. `rules/steps.json` says which docs run each one.

The list has two groups:

- **YouTuber rules** come from what the top creators teach. They are strict: a fail gets fixed, or the owner waives it.
- **Our data** comes from our own view studies (the success-formula study of 2026-12-08, in the owner's reports folder). None passed correction, so these are hints and a fail is a note. They are few and never cut by the cap.

```
packaging: 60 of 141 lines for character
YouTuber rules (strict: fix a fail, or the owner waives it):
HK2 Open on the result, not the setup. (grade B, top)
...
Our data (hints from our view studies: a fail is a note):
TH86 Commentary, character: a face or character with one strong emotion. (our data: commentary 1.6x, character 2.2x, p 0.02)
```

A YouTuber line is the id, the short rule, the evidence grade and the best source tier. An our-data line ends with its numbers. A status in brackets after a line (for example `[rejected]`) means the rule is not active. A study rule sets `"origin": "study"` and a `stat` in its bank file.

The list depends on the video. The channel sets the format (build, commentary or character). A video with a voice style leaves out the voice-style rules in the script step.

## The cap

A list is capped at 6,000 characters. The weakest lines are cut first (tier, then grade, then source count). A cut list ends with a line like `12 more in the bank: yt rules list hooks`. Those rules are not required. Run the `yt rules list` command to read them.

## Read one rule

`yt rules show <id>` prints the rule in full: detail, why it holds, sources, what our own data says. Use it only when a line is not enough. Old R ids work too.

## Write the verdict

Write `rules/<step>.json` in the video folder. One entry per id on the list:

```json
[
  { "id": "HK2", "verdict": "pass", "why": "The first line names the result." },
  { "id": "HK3", "verdict": "fail", "why": "Throat-clearing before the first fact.", "at": "0:04" },
  { "id": "HK5", "verdict": "na", "why": "No intro card in this cut." }
]
```

The verdict is `pass`, `fail`, `na` or `waived`. `waived` is a fail the owner let go, and `why` then holds the owner's words. `why` is one plain sentence. `at` is a timeline time where it applies.

## Show what failed

End every step's report with `yt rules summary <step>` (it reads `rules/<step>.json`; pass another file as a second argument). It prints what failed in the two groups:

```
packaging rules: YouTuber rules 1 failed of 53; Our data 2 failed of 7
YouTuber rules failed (strict: fix a fail, or the owner waives it):
- TI2 at 0:00: the title promises a result the video never shows (rule: Title and thumbnail promise something the video delivers; accurate, not baiting)
Our data failed (hints from our view studies: a fail is a note):
- TH88: no number in the thumbnail (rule: A number in the thumbnail)
- TH89: dark at phone size (rule: Bright, high-contrast thumbnail at phone size)
```

`yt flow` warns about a step with failed YouTuber rules until each is fixed or waived. A failed our-data rule gives no warning.

## Check the file

`yt rules check <step> <file>` checks the file against `schema/rules-check.schema.json` and against the step's checklist as it is now. It prints each problem and exits 1. A clean file prints the counts and the summary. A problem is an id with no entry, an id that is not on the list, or a bad entry. Ids cut by the cap are not required. When the bank changes, the list changes, so run the check again.
