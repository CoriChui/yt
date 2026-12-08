# Check a video against the rules

Each yt step has a checklist of rules from the rules bank (`rules/`). The step checks the video's own files against every line and records a verdict per rule. This is how the bank gets used, not just stored.

## Read the list

Run `yt rules checklist <step>` in the video folder. The steps are idea, hook, storyboard, scenario, script, build, music, sfx, packaging, shorts and after-publish. `rules/steps.json` says which docs run each one.

A line looks like this:

```
HK2 Open on the result, not the setup. (grade B, top)
```

That is the id, the short rule, the evidence grade and the best source tier. A status in brackets after it (for example `[rejected]`) means the rule is not active.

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

The verdict is `pass`, `fail` or `na`. `why` is one plain sentence. `at` is a timeline time where it applies. The report to the owner names the fails.

## Check the file

`yt rules check <step> <file>` checks the file against `schema/rules-check.schema.json` and against the step's checklist as it is now. It prints each problem and exits 1. A problem is an id with no entry, an id that is not on the list, or a bad entry. Ids cut by the cap are not required. When the bank changes, the list changes, so run the check again.
