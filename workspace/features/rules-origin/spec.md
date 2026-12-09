# Two groups of rules: YouTuber rules and our data

Owner, 2026-12-09: "we should tell the youtubers rules from the analysis rules. The yt main youtubers rules should be stricter", then "in each step i need them as a summary what failed in 2 groups".

## What it does

- Every principle in the bank has an origin. `creator` (the default) is what the YouTubers teach. `study` is a finding from our own view studies, with a `stat` (its numbers in a few words) and `ourData`.
- The 15 study rules come from rounds 1 and 2 of the success-formula study of 2026-12-08 (owner reports folder): the pre-registered results with a lean in at least one format, and the exploratory hints. A study rule fits only the formats where it leaned the right way.
- `yt rules checklist` prints two groups. YouTuber rules come first and the cap cuts the weakest of them. Our data comes after and is never cut.
- `yt rules summary <step>` reads `rules/<step>.json` and prints what failed in the two groups. `yt rules check` prints the same after a clean file.
- YouTuber rules are the strict group. A fail is fixed or the owner waives it (verdict `waived`, why holds the owner's words). `yt flow` warns about each step with failed YouTuber rules. A failed our-data rule is a note and gives no warning.
- Every step doc ends its report with `yt rules summary <step>`.
- `creator-rules.md` keeps the study rules out of the stage sections and lists them under "Our data".

## Not in scope

- Blocking a step or a build on a failed rule. Warnings only, like the rest of the rules check.
- Changing which YouTuber rules reach a checklist.
- House rules with no YouTuber source (AU46, FS19, SH11, VS36, VS37) stay in the YouTuber group.
