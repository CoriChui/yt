# Creator rules in yt: design

Status: calls made 2026-11-18, waiting for the owner's approval of the design. Branch `feature/creator-rules`.

## Why

We pulled 970 rules out of 51 how-to-YouTube videos, merged them into 150 clusters (`workspace/features/learning-material/rules/rules.md`) and audited every cluster (`rules/audit.md`). We also mapped where rules fire in yt today (`rules/surfaces.md`). Now the useful part of that advice should reach the places where yt makes decisions: the idea pick, the hook, packaging, the cut, the critic, Shorts and the after-publish loop.

The audit's main finding sets the shape of this work. The evidence is thin. Only 12 clusters reach grade A, and most of those are YouTube staff statements. "Data shown" is usually a client number said aloud with no method. Our own numbers (about 300 outliers, one rater, winners only) are not much stronger. So creator advice comes in by evidence tier, and nothing from it blocks a build until our own channel data backs it.

The owner picked this approach on 2026-11-18 ("go with tiers by evidence"), over adding everything at once or keeping the rule book as reference only.

## Goals

- Every ADOPT and ADAPT cluster lands in exactly one place where it fires at the right stage, with its grade and source next to it.
- Rules a script can decide become checks, as warnings first.
- TEST clusters become written hypotheses with a measure attached, and get promoted only when two of our videos agree (the AGENTS.md rule: "one video's dip is a note; two is a rule").
- REJECT clusters are written down with the reason, so no later session proposes them again.
- The two places where our config disagrees with our own skill text are fixed.
- The biggest gaps the audit found get a first rule set: Shorts, a rough package at the idea pick, the thumbnail at phone size, one sentence on who the channel is for, and the measure loop.

## Non-goals

- No change to the hard rules: honesty, real chronology, no face, no label chips, privacy, disclosure, hard cuts by default. Creator advice that breaks one is rejected, not adapted.
- No new rubric dimension and no weight change. That breaks comparison with stored critic rounds. New judgment goes in as cold-viewer questions.
- No creator rule becomes an error in this work. Promotion to error is a later owner call, per rule.
- Agents still never upload, post or change channel settings. Cadence, upload time and dubbing stay owner strategy calls; we only record the advice.
- The parked packaging-measure proposals (`workspace/features/packaging-measure/proposals.md`) stay parked, except the one join the measure loop needs (Tier 3).
- yt gaps that are not about creator advice stay out: the brief approval record (G3), the link from the hook pick to the cut, critic rounds being required. They are real gaps and get their own feature.

## Anti-goals (failure even if it works)

- Bloat. `AGENTS.md` loads in every session and every helper. If creator advice lands there, every session pays for it. Creator rules go into stage files that load only when that stage runs.
- Warning fatigue. A warning that fires on most good cuts teaches everyone to ignore warnings. Each new check must be quiet on a clean fixture and must name the beat by timeline time and the fix.
- Weak advice turned into law. A grade D rule never becomes a check. A grade C rule does only when the check is cheap and plainly right, and it stays a warning.
- Rules that read as if we invented them. Every added line says where it came from (cluster id, grade).

## Constraints

- Owner gates stay as they are, except where the owner approves a change (R1 below).
- Basic Short lint is already on main (`short-lint.mjs`, `config shorts.*`). The `feature/shorts` branch is 30 commits and 161 files ahead and rewrites the same files, `docs/how-to/make-shorts.md` included. The Shorts checks and the Shorts section start only after `feature/shorts` lands on main, so the two branches don't fight.
- Tests for checks use fixtures. We don't run new checks against other video folders, and never touch `sample/`.
- Outward text rules hold for every file we write: no em-dashes, no vendor or model name, plain short sentences.
- Heavy runs (the full test suite) use `taskpolicy -c background` and `YT_TEST_JOBS=4`, one heavy job at a time.

## The tiers

### Tier 0: housekeeping (no new advice)

1. `story.thresholds.connectivesPer1000` is 15 in `config/defaults.json`, while `skills/story-principles/SKILL.md` says comparable scripts run 25 to 35. Make them agree and write the why. My proposal: keep 15 as the warning floor and say in both places that 15 is a floor under the comparable range of 25 to 35. Raising it would fire on cuts the owner already liked.
2. `packaging.candidates.thumbnailWordsMax` is 5, while SKILL.md says "3 to 6 beat 0 to 2". The audit says keep 3 to 5 and test zero (R49). Change the skill text to 3 to 5, and leave the check as it is.
3. A self-test that every check named in brackets in `AGENTS.md` (for example "[yt cut lint]") still exists as a command or a rule id. The audit found nothing keeps those brackets true (surfaces gap 16). Without that test, Tier 2 can't safely add brackets. My call on what counts as existing: the bracket's first word must be a `yt` subcommand the dispatcher knows, and a rule name after the colon must be a known rule id (QA `RULES`, story rule ids, packaging checks). Brackets that name something outside `yt` ("[commit hook]", "[hook: uploads denied]") go in a small alias table in the test, pointing at `hooks/guard.mjs`. An unknown bracket fails the test.

### Tier 1: words in the right place (judgment rules)

This tier covers the ADOPT and ADAPT clusters whose kind is AGENT, HABIT, GATE or STRATEGY. That's most of the 86.

Where they go:
- A new reference file, `skills/story-principles/creator-rules.md`, holds every adopted creator rule. Each is one line, grouped by stage (idea, hook, script, cut, Shorts, packaging, after publish). Each line carries its cluster id, its grade, and ADOPT or ADAPT with the change. The same file gets a "Rejected" section: each REJECT with its reason. It also gets a "Testing" section: each TEST with what we measure. The skill's own `SKILL.md` gets one or two lines per section at most, pointing at the stage list. It doesn't copy the rules.
- Each stage command reads its section. That means `commands/idea.md`, `hook.md`, `candidates.md`, `packaging.md`, `build.md`, `after-publish.md` and the Shorts doc get one step: "read the `<stage>` section of creator-rules.md". The step names any rule that changes what the stage produces.
- The critic gets new cold-viewer questions only for rules a first-time viewer can judge from the cut, then the template version in `cold-viewer.md` goes from 1 to 2. None of these depend on the open owner calls. Candidates: the first 10 seconds show the promised picture (R6), any line the picture already says (R40), ending words in the middle (R149), and whether each part ends with a pointer to the next (R2).
- Changes to what a stage produces:
  - `/yt:idea`: each pitch gets "why the outlier worked" and "our twist" (R4).
  - `/yt:idea`: a one-line promise and a rough title (R1). This one depends on the owner's call.
  - `/yt:candidates`: three truly different thumbnail concepts, not colour swaps (R43). They get judged at phone size in a strip with competitor thumbnails (R12, R88).
  - `templates/project/brief.md`: a "Who it is for" line (R41).
- `scout/config/channel.md`: a lane sentence. It says who the channel is for and what they get (R41, R8, R85). The owner writes the words. This build only adds the empty field and the prompt to fill it.

### Tier 2: checks, as warnings

These are ADOPT and ADAPT clusters a script can decide, grade B or better, or grade C where the check is cheap and plainly right. The audit lists eight SCRIPT-kind candidates. The first draft:

| Cluster | Check | Surface |
|---|---|---|
| R15 | No throat-clearing in the first beats: a word list ("welcome back", "like and subscribe", "let's get started", "before we start") on the voice lines of the first 20 s | `story.bannedWords`-style list, scoped to the hook, in `analyzeStory` |
| R21 | Plain reading level on voice lines: sentence length and long-word share, with a warning above a set grade | new block in `analyzeStory`, numbers in `story.thresholds` |
| R6 | The first picture the thumbnail promised appears within 10 s: warn when the artifact first shows after 10 s, next to the existing 20 s `artifact-first` warning | `story.thresholds` (add a warn level) |
| R10 | Thumbnail words don't repeat the title: share of thumbnail words found in the title | `checkCandidates` and `checkPackaging` |
| R12 | Thumbnail at phone size: OCR the 320x180 copy and warn when its words don't read back | `yt packaging check`, reusing the `yt motion check` OCR approach |
| R123 | Title style: no all-caps words, no exclamation mark | `lineProblems` scoped to titles |
| R149 | No ending words ("to wrap up", "in conclusion", "that's it for") before the last story beat | `analyzeStory` |
| R100 | Our own outlier score: each of our videos against our own median | `yt measure rank` (already near, check `rank.mjs`) |
| (gap 9) | Stock phrases and em-dashes on voice lines, not only on packaging | `lineProblems` reused on `cut.json` voice lines |

Settled details (my calls):
- R15 and R149 get their own config lists, `story.hookPhrases` and `story.endingPhrases`, each with a `why`, read by new blocks in `analyzeStory`. They stay separate from `story.bannedWords`, which is a different, owner-kept list. For R149, "before the last story beat" means any beat before the last beat tagged `peak` or `shows` the artifact, using the tags `story.mjs` already reads.
- R12 reuses the OCR path `yt motion check` uses. When the OCR tool is missing, the check warns "thumbnail not read at phone size". It never passes silently.
- Where a test pins the output of `/yt:idea` or `/yt:candidates` (the packaging tests do read candidates), the builder updates the test in the same commit.

Each check:
- starts as a warning;
- names the beat by timeline time;
- keeps its numbers in config with a `why` that cites the cluster;
- comes with a test that fails before the check exists;
- gets a bracket in the right stage file.

Shorts checks (after `feature/shorts` merges), from R28 and the faceless measurement on 2026-11-17:
- the hook is visual and under 3 s;
- the title line is on frame 0;
- motion starts by 0.2 s;
- the voice starts by 0.25 s.

All of these are warnings. The 2026-11-17 numbers are one measurement on other channels, so they stay provisional.

### Tier 3: test before rule

The 11 TEST clusters, plus the provisional numbers above, become hypotheses in one file, `workspace/features/creator-rules/hypotheses.md`. Each has the claim, the cluster, what we measure, where the data comes from, and what result would promote it or drop it.

Two kinds of test:
- **Now, on other channels' data we already hold.** The outlier rows in `scout/data/finder/` hold titles and scores. That folder is gitignored and lives only in the main checkout, so the script reads it from there by path and writes its result to `workspace/features/creator-rules/title-test.md`. That's enough to check title claims (length, a number, first person, Title Case) against outlier score, as a cheap first pass. Thumbnail claims can't be checked here, because we don't store thumbnails.
- **Later, on our channel.** The missing piece is the join from what we shipped to how it did. One small tool should write one ledger row per published video:
  - the title angle and the thumbnail words picked;
  - the hook family;
  - the length;
  - impressions, click rate, average view percentage, and views at 48 h and 7 d (from `yt measure`).

  My call: it lives in `tools/measure/` as `yt measure ledger`, writes one JSON line per video to `<outputBase>/packaging-ledger.jsonl` next to the existing measure ledgers, and only reads files that already exist (`packaging/candidates.json`, `hook/pick.json`, `measure/<label>.json`). That is the only part of the packaging-measure proposals this work builds. `yt measure propose` gets new moves only when a hypothesis is promoted.

Promotion rule: two of our videos agree, and the owner says yes. Then the rule moves from "Testing" to its stage section, and may become a check.

## Calls made from the research

The owner handed these back on 2026-11-18: "I don't know, that's why I did a research". So the research decides each one, and each stays open to change once our own data comes in.

1. **R1, a rough package at the idea pick: yes.** Ten creators back it (grade B). It costs a few minutes per pitch and it has no honesty cost. It also serves the broad audience the owner set on 2026-11-15, because a promise a stranger can't read gets caught early. Each pitch at G1 gets a one-line promise, a rough title and a thumbnail sketch. An idea with no visible result is dropped. Final art stays after the cut, made from a real frame.
2. **R142, a preview in the intro: yes, within limits.** Moving later footage into the opening as if it happened first stays rejected, because real chronology is kept. Allowed: one short preview of the finished artifact, 5 s at most, inside the first 20 s, with the voice plainly saying it is the end result. This is real footage, said honestly. It also meets our own rule that the working artifact is on screen by 0:20. The cut gets a `preview: true` beat tag, so the honesty check can see it.
3. **R34, polish or story: story first, polish kept.** Story is the order of work: idea, then promise, then structure, then craft. "Keep it handmade" is rejected. The owner's 2026-11-17 Shorts note asks for more motion craft, not less.
4. **Connectives: 15 stays as the warning floor.** Both sides are weak. Raising it to 25 would flag cuts the owner already approved. The why text in config and in SKILL.md says 15 is a floor under the 25 to 35 range of comparable scripts.
5. **Who the channel is for: a draft from the owner's own words.** `scout/config/channel.md` already holds the 2026-11-15 audience call: "cover broader public, not only tech guys". The draft lane sentence for `channel.md` and `brief.md`: "For curious people who don't code: watch AI agents build a real game or tool from start to finish, struggles included, and see if it works." It is marked as a draft until the owner changes or keeps it.

## Approaches considered

- **Tiers by evidence (picked).** Words first, checks only for well-backed rules, tests for the rest. It's slower to get "all rules in", but nothing weak becomes law, and token cost stays low.
- **Everything at once.** All rules go into `AGENTS.md` and the skills, and every scriptable rule becomes a blocking check. It's fast, but grade D advice gets the same weight as staff statements. It also loads into every session.
- **Reference only.** The rule book is a library the lead and critic consult. It's cheapest, but rules fire only when someone remembers them.

## Left to the builder

- The exact wording of each line in `creator-rules.md`, within the cluster's meaning and the audit's change.
- The exact word lists and number values for the Tier 2 checks, with a `why` for each.
- How the reading-level check measures (sentence length, syllables, long-word share). It must work on short voice lines, and it gets a test.
- The order of tasks inside a tier.
- The first-pass title test on outlier rows: the script, and where its result is written.
