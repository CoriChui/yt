# Where rules live and fire in the yt foundation

Read only map, made 2026-11-17 from the repo as it stands. Goal: a later step can say, for each new rule, which surface it belongs in. Every path below was read. Names of functions and config keys are real.

Short version of the pattern in this repo: a rule is cheap to add as a threshold or a word list, and costly (script plus test) when it needs a new kind of reading. New QA rules start as warnings. Config numbers sit in `config/defaults.json`, with a `why` next to the number. A `video.json` can override any key (`schema/video.schema.json`).

## 1. The pipeline, in order

Owner gates are marked GATE. The owner is the only one who passes one.

### 1. Idea
- Command: `/yt:idea` (`commands/idea.md`).
- Tools: `yt scout scout`, `yt scout idea-gather`, `yt scout idea-score`, `yt scout idea-compare`, `yt scout verdict` (scout code in `scout/src/idea/`, `scout/src/session/`).
- Agents: a separate scorer agent writes `judge.json` (prompt inside `commands/idea.md`). The lead writes pitches.
- Skills read: `skills/story-principles/SKILL.md`, `scout/config/channel.md`.
- GATE: the owner picks one of the top 3. Recorded with `yt scout verdict <id> taken "<words>"`.
- Next: `/yt:start` (`commands/start.md`, `yt init`, `yt pitch`, `yt doctor`). The owner sets `format` in `video.json` here.

### 2. Hook
- Command: `/yt:hook` (`commands/hook.md`), score mode before recording, `check` mode after.
- Tools: `yt outliers search` (`tools/outliers/`), `yt scout import-outliers`, `yt hook score`, `yt hook pick`, `yt hook check` (`tools/hook/`).
- Agents: the lead writes `hook/candidates.json` and tags `hook/outlier-tags.json`. The `bakeoff` skill judges the sentences (a skill outside this repo; `hook/bakeoff-brief.md` is its input).
- Skills read: `story-principles`.
- GATE: the owner picks. `yt hook pick <id> --words "..."` writes `hook/pick.json` and `hook/picks.jsonl`.

### 3. Story brief
- No command, no tool. `templates/project/brief.md` is the form. `AGENTS.md` says the owner approves it before edit work.
- Skills read: `story-principles`.
- GATE: the story brief. Nothing records the yes and nothing reads `brief.md` except the critic agent.

### 4. Packaging candidates and storyboard
- Packaging candidates (before recording): `/yt:candidates` (`commands/candidates.md`), `yt packaging candidates` (`tools/packaging/lib/candidates.mjs`). GATE: the owner picks a title and a thumbnail idea, written into `packaging/candidates.json` as `pick`.
- Storyboard: `/yt:paper-edit` (`commands/paper-edit.md`), `yt storyboard`, `yt cut paper`, `yt storyboard approve` (`tools/storyboard/`). Agents: a fresh editor takes the owner's notes (`agents/editor.md`). GATE: storyboard approval, kept in `storyboard/approvals.jsonl` with the cut fingerprint (`tools/storyboard/lib/approval.mjs`).
- Early renders of designed shots: `yt motion render --only`. Skills: `motion-craft`, `3d`.

### 5. Recording
- Commands: `/yt:record-prep` (`commands/record-prep.md`), then the owner runs `yt rec start`, `yt rec preflight`, `yt marker`, `yt rec stop`. After: `/yt:moments` (`commands/moments.md`, `yt moments`).
- Tools: `yt doctor`, `yt obs setup`, `yt app open`, `yt session start`, `yt rec test`, `yt rec preflight`, the watchdog (`tools/rec/`, `tools/obs/`, `tools/session/`, `tools/marker/`).
- Hooks: `hooks/guard.mjs` blocks heavy jobs while OBS records and protects raw folders.
- After recording: `/yt:hook check` and `/yt:candidates after` re-point planned facts at real moments.

### 6. Paper edit and cut
- Commands: `/yt:build` (`commands/build.md`), `/yt:paper-edit`, `/yt:memes` (owner's yes is `--apply`), `/yt:music`, `/yt:sfx`.
- Tools: `yt build` runs, in order (`tools/roughcut/build.mjs` `buildSteps`): `yt cut lint`, `yt cut story`, `yt cut coverage`, `yt cut verify`, `yt cut honesty`, `yt cut focus`, captions, `yt audio picture`, `yt audio times`, `yt cut timeline`, `yt cut preview`, `yt cut qa --gate`, then `--resolve` import.
- Agents: `yt:editor` (changes `cut.json`), `yt:critic` (cold read, `yt critic add`), `yt:video-qa` (gate and glitch reports), `yt:sound-designer` (proposes music and effects, never picks).
- Skills: `story-principles` (with `rubric.md`, `cold-viewer.md`), `video-qa`.
- Owner judges on the Resolve timeline. GATE inside: `yt build --final` refuses a cut without a current storyboard approval.

### 7. Motion
- Tools: `yt motion render`, `yt motion check` (phone readability), focus renders (`yt cut focus`), `tools/motion/hf/<Scene>/` scenes, kit in `tools/motion/lib/kit/`.
- Skills: `motion-craft` (`SKILL.md`, `numbers.md`, `known-mistakes.md`, `refs/`), `3d`.
- Checks that fire in `yt build`: the QA families for designed beats and look. `transitionProblems` in `tools/motion/lib/kit/transition-math.mjs` (budget `motion.transitions.budget`).
- Docs: `docs/how-to/design-a-motion-shot.md`, `make-a-motion-scene.md`.

### 8. Voice
- Command: `/yt:voiceover` (`commands/voiceover.md`).
- Tools: `yt audio script`, `yt voice booth`, `yt voice assemble`, `yt voice clone`, `yt audio cleanup|shape|level|loudness|transcribe|script-check|retime|tighten|captions`, `yt voice approve`, `yt voice claims`.
- Owner yeses: recording, `retime --write`, `tighten --write`, clone runs, `yt voice clone mark --write`.
- Music and effects: `/yt:music`, `/yt:sfx`, tools in `tools/audio/`.

### 9. Shorts
- No command. Doc: `docs/how-to/make-shorts.md`. A Short is `shorts/<name>/cut.json` and goes through `yt cut lint`, `yt build`.
- Checks: `shortLint` (`tools/roughcut/lib/short-lint.mjs`), the Shorts story thresholds (`config shorts.story`), `tools/voice/lib/short-guard.mjs` (voice tools refuse a Short).
- The doc says hook testing, picking moments, reframing, captions, export and packaging for Shorts are "later steps".

### 10. Packaging (final) and upload
- Command: `/yt:packaging` (`commands/packaging.md`).
- Tools: `yt packaging chapters`, `yt export check` (`tools/export/`), `yt packaging check` (`tools/packaging/lib/check.mjs`).
- Skills: `story-principles` (packaging section).
- Owner decisions: each field of `packaging/upload.json`, the synthetic answer.
- GATE: upload. Agents never upload. `hooks/guard.mjs` denies upload commands (`guard.denyCommands`) and the `yt youtube set-*` writes.

### 11. After publish
- Commands: `/yt:shipped` (`yt shipped`), `/yt:after-publish` (`commands/after-publish.md`), `/yt:verdict`.
- Tools: `yt measure --label 48h|7d`, `yt measure rank`, `yt measure propose` (`tools/measure/`), `yt youtube retention|reach|stats` (`tools/youtube/`), `yt scout auth-youtube`.
- Owner gate: every config change a proposal suggests lands only on the owner's yes, as its own commit.

## 2. Every rule surface

Format: path. Kind. What it checks today. Who runs it, when. How to add one.

Kinds used: prose, prompt, rubric, config, script, gate, template, schema.

### 2.1 Prose rules and knowledge

**S01. `AGENTS.md`** (prose). The rule book that loads in every video folder. Examples: no invented events, a number is spoken only when shown, no AI-use disclosure, no model name in packaging, hook tested before edit, 3 to 5 peaks. Bracketed names mark which check enforces a rule. Run by: loaded into every session; the agent and critic hold the rules with no bracket; the owner judges. Fires: always.
Add a rule: add one bullet in the right section. If a script can decide it, name the check in brackets and build it (sections 2.5 to 2.7). A rule with no bracket is held by hand. No test reads this file's bullets, so nothing keeps the brackets true (see gaps).

**S02. `templates/project/AGENTS.md`** (prose, template). Per-video notes: pitch, what gets built, owner notes. Run by: copied by `yt init` (`tools/init/lib/scaffold.mjs`). Add: only things specific to one video. Never a general rule.

**S03. `skills/story-principles/SKILL.md`** (prose, evidence). Evidence behind the story rules: hook, three signals, showing the thing, pacing, peaks, shot choices, endings, unfinished work, packaging, "not proven yet". Numbers come from about 300 outliers, 3,000 comments, 25 heatmaps, one rater. Run by: loads by itself in a video folder; critic and lead read it. Add: one bullet with a sample size and a strength. Put thresholds in config too if a script reads them. Test: `tools/yt/test/skills.test.mjs` checks skills and commands stay separate and the outward text rules.

**S04. `skills/motion-craft/`** (prose, numbers). `SKILL.md` (13 rules), `numbers.md` (durations, easing), `known-mistakes.md` (20 numbered mistakes), `refs/*.hyperframes.json` reference strips. Examples: one hero move, no idle drift, hold for `holdFor(words)`, transition needs a cause, one backdrop. Run by: the agent that builds a scene; QA look rules read `refs/`. Add: a repeated owner note becomes one line in `known-mistakes.md`. A number that code reads goes in `tools/motion/lib/kit/tokens.mjs` or `ease.mjs` and `numbers.md` in the same commit (the file says so). Tests: `tools/motion/test/kit.test.mjs`, `ease.test.mjs`.

**S05. `skills/3d/`** (prose). `SKILL.md`, `materials-and-light.md`, `signature-shots.md`. Light rig, materials, camera, determinism. Run by: the agent building a 3D shot. Add: a line in the right file. Test: `tools/motion/test/skill-3d.test.mjs`.

**S06. `skills/video-qa/SKILL.md`** (prose plus index of QA rules). Lists every QA rule family and the glitch loop. Run by: `yt:video-qa` agent. Add: any new QA rule name must appear in backticks here. Test: `tools/roughcut/test/qa-rules-docs.test.mjs` checks listed rules are in this file and in `RULES`.

**S07. `scout/config/channel.md`** (prose). Channel profile and standing rules (no face, no money, no copying, must be built and filmed), audience, angles. Run by: the idea scorer agent reads it; `judge.json` refs may cite `channel.md`. Add: a bullet under "Standing rules". It fires only when the scorer sets `rulesOk: false`.

### 2.2 Prompts

**S08. `agents/critic.md` and `skills/story-principles/cold-viewer.md`** (prompt). The fixed cold-viewer prompt, "Template version: 1". Asks, per beat: still watching, does the line claim more than the picture shows, footage under 1 picture a second not marked `held`, card over 3 lines. Whole cut: first 20 s, one-line constraint, peaks with setup, which line not believed. Run by: the critic agent once per round, given only `cut.json` and `brief.md`. Add: a question in the "Walk it" list. Then raise the version number in the file; `yt critic` warns when rounds used different versions (`templateVersion` in `tools/critic/critic.mjs`, `checkRound` in `tools/critic/lib/rounds.mjs`). Test: `tools/critic/test/critic.test.mjs`.

**S09. `agents/editor.md`** (prompt). Holds the rules the editor applies each round: change only `cut.json` and `motion.json`, idea first for a shot, `voiceSpan` for run-ons, sfx on story moments only, look at frames. Run by: a fresh editor per round (`commands/build.md`). Add: a bullet. No test reads it.

**S10. `agents/video-qa.md`** (prompt). Points at `skills/video-qa/SKILL.md`, asks for a report under 20 lines. Add: edit the skill, not this file.

**S11. `commands/*.md`** (prompt, 16 files: idea, hook, candidates, packaging, paper-edit, build, voiceover, record-prep, moments, memes, music, sfx, shipped, verdict, start, after-publish). Each is a stage procedure, typed by the owner (`disable-model-invocation: true`). They hold gate wording ("wait for the owner's choice", "only on the owner's yes"), the fixed `hook/candidates.json` shape, report formats. Run by: the lead agent. Add: a numbered step. If the step needs a check, add it to the tool the command calls. Test: `tools/yt/test/skills.test.mjs` (frontmatter, outward text rules).

**S12. Scorer prompt inside `commands/idea.md`, "Score one idea"** (prompt). Defines the `judge.json` fields: packaging, impact, feasibility, stranger test (5 checks), grades, rulesOk. Run by: a separate scorer agent. Add: a field here and in `readJudge` in `scout/src/idea/score.ts`, a test in `scout/tests/idea/score.test.ts`.

### 2.3 Rubrics

**S13. `skills/story-principles/rubric.md`** (rubric). Ten weighted dimensions: hook 12, artifact 14, peaks 14, presence 12, explanations 10, clarity 10, voice 8, honesty 10, pacing 6, packaging 4. The same keys and weights are code: `WEIGHTS` in `tools/critic/lib/rounds.mjs`, and the enum in `schema/critic-round.schema.json`. Run by: the critic scores 0 to 10; `yt critic add` computes the total. Fires: once per `/yt:build` round. Add a dimension: row in `rubric.md`, key in `WEIGHTS`, key in the schema `dimensions` (required and properties), a line in `cold-viewer.md`, a case in `critic.test.mjs`. Changing weights breaks comparison with stored rounds in `critic/rounds.jsonl`, so raise the template version.

**S14. Idea judge parts** (rubric). `weights` in `scout/config/idea.yaml` (demand 20, breakout 15, competition 10, trend 10, influence 5 are code; packaging 15, impact 15, feasibility 10 are judge). Verdict cut-offs go 65 and 45. Code in `scout/src/idea/score.ts` (`codeParts`, `judgeParts`, `overall`, `verdictOf`). Add: a weight in `idea.yaml` with a `reason`, a part in `score.ts`, a test in `scout/tests/idea/score.test.ts`. Config tests: `scout/tests/idea/config.test.ts`.

### 2.4 Config thresholds and word lists

All in `config/defaults.json` unless noted. Each has a test that loads defaults (`tools/core/test/project.test.mjs` checks that candidate keys have a `why`; `tools/roughcut/test/qa-rules-docs.test.mjs` checks the QA settings exist). Adding a key: put it with a `why`, add it to `schema/video.schema.json` if a video may override it, read it where the check lives, test both sides of the number.

**S15. `story.*`** (config). `thresholds`: `artifactShareWarn` 30, `artifactShareError` 20, `artifactFirstBy` 20, `goalBy` 30, `minPeaks` 3, `minPeakTypes` 2, `statusMaxWords` 5, `statusSentenceMaxWords` 4, `connectivesPer1000` 15, `plainFootageSec` 6, `endCardSec` 6, `readBaseSec` 2, `readWordsPerSec` 3. Also `connectives`, `numberAllow` (regex list of rates that need no picture), `bannedWords` (empty). Read by `analyzeStory` (`tools/roughcut/lib/story.mjs`) and by the QA word rules. A cut's own `story.thresholds` overrides. Tests: `tools/roughcut/test/story.test.mjs`, `qa-words.test.mjs`. `yt measure propose` can suggest moves to `plainFootageSec` and `endCardSec` only.

**S16. `hook.*`** (config). `families` (lift, n, signals clicks/talk/attention), `aiHeadline` (pattern, lift 0.56), `methodPatterns`, a `source` and `provisional: true`. Read by `scoreCandidates`, `verdictFor`, `isMethodQuestion`, `isAiHeadline` (`tools/hook/lib/score.mjs`). Add a family: key here, `FAMILIES` in `score.mjs`, the `family` enum in `schema/hook-candidates.schema.json`, `commands/hook.md` step 3, tests in `tools/hook/test/score.test.mjs`.

**S17. `packaging.*`** (config). `titleMax` 60, `closeSec` 20, `vendorNames` (list), `stockPhrases` (22 phrases incl. "perfectly", "first try", "fully automated", "journey"), `privacyWordsFile` (null by default, a path outside the repo), and `candidates` (`titles` 10, `thumbnails` 3, `sameShare` 0.7, `thumbnailWordsMax` 5, `genericWords`). `genericWords` is a copy of the list in `scout/config/idea.yaml`; `tools/packaging/test/fold.test.mjs` keeps them equal. Read by `checkPackaging`, `lineProblems`, `checkCandidates`. Add a stock phrase: append it to `stockPhrases`; no code change. A test belongs in `tools/packaging/test/check.test.mjs`.

**S18. `qa.*`** (config). About 30 groups of pixel and plan settings, `qa.severity` (per-rule override to error, warn or info), `qa.illustration.words`. Details in `docs/how-to/tune-qa-rules.md`. A fingerprint (`rulesKey` in `tools/roughcut/lib/qa-state.mjs`) makes `--changed` recheck every beat when settings change. Add a key: under `qa`, then read as `th.<group>.<key>` in the rule's lib file. `qa-rules-docs.test.mjs` fails when code reads a `th.` key that is missing from config.

**S19. `audio.*` and `loudness.*`** (config). `targetLufs` -14, `peakDbtp` -1, `lra` 11, `maxWpm` 180, `mixcheck` (maxJumpLu 6, silenceSec 3), `pictureSync` (beforeSec, afterSec, level "error"), `duckDb`, `clipSound`, `sfx.budget` (`avgPerMin` 4, `maxInAnyMin` 8, `maxFirstMin` 6, `minGapSec` 0.4, `bannedWords` typing, keyboard, tick), `music` (`belowVoiceLu` 18, `overlapWarnSec`, `dynamic`), `tighten`, `fit.minSpeed`, `shape`, `level`. Many carry a `why` with the owner decision (D1 to D5). `loudness.maxStepLu` is null, so the loudness step rule warns on the largest step only. Tests: `tools/audio/test/sfx-budget.test.mjs`, `loudness.test.mjs`, `mixcheck.test.mjs`, `picture-sync.test.mjs`, `tighten.test.mjs`.

**S20. `privacy.*`, `honesty.*`, `picture.*`, `footage.*`** (config). `privacy.blurWords`, `patterns`, `leakWordsFile` (null), `finalScan` (app names, file extensions, title patterns), `honesty.laterWords` (later, re-ran, re-run, demo), `picture.ignoreWords`, `footage.namePatterns`. Read by `qa-leaks.mjs`, `honesty.mjs`, `picture.mjs`, `footage-dates.mjs`. Add a leak word: owner's private list file outside the repo. A word list entry needs no code.

**S21. `outliers.*` and `measure.*`** (config). `outliers`: `minViews` 20000, `minDurationSec` 180, `maxFollowers`, `perQuery`, `skipNewest`. `measure`: `dipPoints` 5, `windowSec` 5, `rank` (`breakoutX` 5, `minOwn` 3, `shortMaxSec` 180, `checkpointDays` 365). Read by `tools/outliers/lib/score.mjs` (`baseline`, `rank`) and `tools/measure/lib/dips.mjs`, `rank.mjs`. Tests: `tools/outliers/test/score.test.mjs`, `tools/measure/test/measure.test.mjs`, `rank.test.mjs`.

**S22. `shorts.*` and `memes.*`** (config). `shorts.size` 1080x1920, `fps` 30, `lengthSec` [15, 40], `shorts.story.thresholds` (`artifactFirstBy` 2, `minPeaks` 1, `endCardSec` 0, `goalRequired` false, `endOnArtifact` true). `memes`: `density`, `maxBelowVoiceDb` 6, `soundMaxSec` 2, `bans`. Read by `listConfig` (`tools/core/lib/short.mjs`), `analyzeStory`, `shortLint`, `tools/meme/`. Tests: `tools/roughcut/test/short-lint.test.mjs`, `tools/core/test/short.test.mjs`.

**S23. `guard.*`, `recording.*`, `doctor.*`, `resolve.*`, `export.*`** (config). `guard.denyCommands`, `askCommands`, `heavyCommands`, `noRecall`. `recording.preflight` and `watch`. `export.lengthTolerance`. Read by `hooks/lib/decide.mjs`, `tools/rec/`, `tools/export/`. Tests: `hooks/test/decide.test.mjs`, `tools/rec/test/preflight.test.mjs`, `tools/export/test/check.test.mjs`.

**S24. `look.*` and `motion.*`** (config). Colours, backdrop, `motion.transitions.budget` 3, `motion.drift` 0, `motion.tokens`. Read by the kit and QA look rules. Tests: `tools/motion/test/palette.test.mjs`, `kit.test.mjs`.

**S25. `scout/config/idea.yaml`** (config). `smallChannel`, `winnerX` 3, `thin`, `tieGap` 5, `trendDays`, `minChecked`, `staleDays`, `genericWords`, `stranger` (`maxWords` 12, `jargon` list of 14 words), `verdict`, `decay`, `subsPer1k`. Every entry has a `reason`. Read by `scout/src/idea/config.ts` and `score.ts`. Add a jargon word: append to `stranger.jargon`; `readJudge` refuses a line that uses it. Tests: `scout/tests/idea/config.test.ts`, `score.test.ts`, `fold-parity.test.ts`.

### 2.5 Script checks on the cut (run inside `yt build`)

Every `yt cut <name>` is dispatched from `tools/roughcut/cut.mjs`. Test files are under `tools/roughcut/test/`.

**S26. `yt cut lint`** (script). Lib: `lint()` in `tools/roughcut/lib/lint.mjs`; schema `schema/cut.schema.json` (600 lines); Short rules in `short-lint.mjs`; sound budget in `tools/audio/lib/sfx-budget.mjs`; clone mark in `tools/voice/lib/clone-mark.mjs`. Errors (exit 1): schema breaks, `fx.chips` not allowed (the `REASONS` table), meme not in vault, a cloned-voice beat with no `synthetic` mark (no waiver), stand-in flag not true or false, sfx budget (`sound-budget`, `sound-moment`, `sound-banned`), Short rules (hook beat is the only `hookEnd`, size and fps, `from` points at a real long beat). Warnings: music under voice without `underVoice`, music track shorter than cue, voice over an `ownSound` beat, sfx role not a house kind, a Short with a 16:9 picture. Who: `yt build`; whoever edits `cut.json`. Add a rule: for a field rule, edit `schema/cut.schema.json` (a message for it goes in `REASONS` in `lint.mjs`). For a cross-field rule, add a function in `lint.mjs` that returns problems or warnings and call it in `lint()`. Test in `lint.test.mjs`, `short-lint.test.mjs` or `checks.test.mjs`.

**S27. `yt cut story`** (script). `analyzeStory` in `tools/roughcut/lib/story.mjs`; inputs gathered in `story-inputs.mjs` (`analyzeCut`). Errors: `bad-field` (a `shows` or `peak` value not in the lists), `artifact-share` under 20%, `goal-early` when no beat has `goal: true`, `number-without-picture`, `explain-designed`, and for Shorts `ends-on-artifact`, `length`. Warnings: `story-missing`, `untagged`, `artifact-share` under 30%, `artifact-first`, `built-first`, `artifact-last`, `end-card`, `goal-early` (late), `peaks`, `status-line`, `connectives`, `plain-footage-narration`, `reading-time`. Who: script, in `yt build` and in the storyboard page. Fires: every build. Add a rule: add a block in `analyzeStory` that calls `add('<rule-id>', 'warn'|'error', detail, beats)`, put its numbers in `story.thresholds` in config, add tests in `story.test.mjs`. The per-beat tags it reads are `shows`, `peak`, `goal`, `built`, `held`, `over`, `numbersShown` (schema `cut.schema.json`).

**S28. `yt cut coverage`** (script). `coverage()` in `tools/roughcut/lib/coverage.mjs`. Every `D<n>` line under `## Decisions` in `scratchpad.md` must be named in a beat's `decisions` or in the cut's `cuts` with a reason. Errors for uncovered and unknown ids. Test: `checks.test.mjs`. Add: only by changing how decisions are written; the parser is `decisionsFrom`.

**S29. `yt cut verify`** (script). `tools/roughcut/verify.mjs` and `lib/verify.mjs` (`judge`, `sightings`). Text a beat names in `verify` must be on screen in its frames (OCR). Config `verify.*`. Test: `verify.test.mjs`.

**S30. `yt cut honesty`** (script). Three parts, one report. (a) `honesty()` in `lib/honesty.mjs`: each beat needs `evidence` (footage, cast, log, report, render, illustration, demo-later); an illustration must say "illustration" in its heading or voice; a demo-later beat must use a word from `honesty.laterWords`. (b) `linePicture()` in `lib/picture.mjs`: a number or named thing in the voice must be on screen (OCR text, `numbersShown`, graphic text). (c) `runClaims()` / `checkClaims()` in `lib/claims.mjs` against `voice-claims.json` (`schema/voice-claims.schema.json`): contradictions are errors, a line with a number or name and no claim is a warning, and first person (`I`, `my`, `me` outside quotes) needs an owner event as source. Also `lib/footage-dates.mjs` (warnings here, errors in packaging). Tests: `checks.test.mjs`, `claims.test.mjs`, `footage-dates.test.mjs`. Add: a new beat field goes in the schema, the check in `honesty.mjs`; a new voice-line rule goes in `claims.mjs` or `picture.mjs`.

**S31. `yt audio picture`** (script). `tools/audio/lib/picture-sync.mjs`. With the real timed voice, each said number and name must be on screen within `audio.pictureSync` (0.5 s before, 1 s after the word). Level comes from config (`error` default); with only a draft voice it is a warning. Test: `picture-sync.test.mjs`. Add: a new "must be on screen" class goes in the same file; its tokenizer shares `numbersIn`, `namesIn`.

**S32. `yt audio script` cue sheet, `script-check`, `retime`, `tighten`** (script). `tools/audio/lib/script.mjs` flags a silent beat and a line over `audio.maxWpm` (180). `retime.mjs` reports lines whose beat would play slower than `audio.fit.minSpeed`. `tighten.mjs` limits speed to `audio.tighten.maxSpeed`. Who: run by the lead in `/yt:voiceover`; owner yes for each `--write`. Tests: `script.test.mjs`, `retime.test.mjs`, `tighten.test.mjs`. Only an upper speed limit exists.

**S33. `yt cut qa --gate`, privacy family** (script). `lib/qa-leaks.mjs`, `lib/qa-pixels.mjs`, `lib/leak-words.mjs`. Rules `privacy-account`, `privacy-path`, `privacy-leak`, `privacy-text`, `privacy-props` (reads every designed shot's props on every build), `privacy-final` (every frame, `--final` only). Errors, never waivable (`isPrivacy` in `qa-waivers.mjs`). Tests: `qa-leaks.test.mjs`, `qa-final-scan.test.mjs`. Add: a pattern or word in config `privacy.*`; a new class of leak goes in `qa-leaks.mjs` with a failing test first.

**S34. QA, plan and camera rules** (script). `qa-plan.mjs`, `qa-camera.mjs`, `qa-focus.mjs`, `qa-marks.mjs`, `qa-glyphs.mjs`, `qa-underline.mjs`. Examples: `spot-flicker`, `camera-drift`, `camera-reversal`, `premature-mark`, `glyph-artifact`, `underline-offset`. Read from plan data and preview frames. Tests: `qa-camera.test.mjs`, `qa-focus.test.mjs`, `qa-underline.test.mjs`, `qa.test.mjs`.

**S35. QA, pixel and footage rules** (script). `qa-pixels.mjs`, `qa-extra.mjs`. Examples: `stuck`, `in-beat-jump`, `source-choppy`, `frame-drops`, `black`, `near-duplicate`, `still-picture`, `replayed-footage`, `edge-cut`, `floating-pane`. Tests: `qa-pooled.test.mjs`, `qa-black-stage.test.mjs`, `qa-replay.test.mjs`.

**S36. QA, designed beats and look** (script). `qa-designed.mjs`, `qa-height.mjs`, `qa-backdrop.mjs`, `qa-heading.mjs`, `qa-layout.mjs`, `qa-look.mjs`, `qa-guards.mjs`. Examples: `camera-move`, `caption-overlap`, `edge-text`, `empty-start`, `empty-end`, `frame-height`, `backdrop-mismatch`, `heading-overlap` (an error), `one-stagger`, `linear-move`, `reference-distance`, `late-element`, `same-graphic`, `card-row`, `real-footage-count` (the last two are off until config names sources). Tests: `qa-designed.test.mjs`, `qa-height.test.mjs`, `qa-look.test.mjs`, `qa-guards.test.mjs`, `qa-layout.test.mjs`.

**S37. QA, words and voice rules** (script). `qa-words.mjs`, `qa-voice.mjs`, `voice-approve.mjs`. `banned-design-word`, `banned-voice-word` (list `story.bannedWords`, empty by default), `illustration-label`, `quote-source` (error), `highlight-voice`, `voice-approved` (voice line must match the owner-approved list in `voice-approved.json`). Tests: `qa-words.test.mjs`, `qa-voice.test.mjs`, `voice-approve.test.mjs`. This is the one place a word list is checked against the voice.

**S38. QA, sound rules** (script). `qa-sound.mjs` (`sound-off`: a cue must start 0 to 100 ms after a visible change), `loudness-step` (warn, or error past `loudness.maxStepLu`), plus the sfx budget in lint (S26). Tests: `qa-sound.test.mjs`, `loudness.test.mjs`.

**S39. QA, final-only rules** (script). `draft-voice-in-final` and `standin-in-final`: errors under `--final`, never waivable (`NEVER_WAIVABLE` in `qa-waivers.mjs`). The timeline step refuses a draft `voice.file` on any build. Tests: `qa-draft-voice.test.mjs`, `qa-standin.test.mjs`.

**S40. QA, Resolve import report and structure** (script). Rules `offline` (error), `markers`, `length`, `hook-audio` (error on fail), `stale-preview` (promoted to error under `--gate`), `structure`, `continuity`, `gap`, `no-render`. In `qa.mjs` and `qa-extra.mjs`. Tests: `qa-gate.test.mjs`, `qa.test.mjs`, `resolve.test.mjs`.

How to add any QA rule (S33 to S40): (1) write the check in the right `qa-*.mjs` as a pure function that returns `{ rule, severity, evidence }`; (2) call it from `qa.mjs` through `flag(...)`; (3) add its name to `RULES` in `tools/roughcut/lib/qa-waivers.mjs` (a waiver naming an unknown rule is itself an error); (4) list it in backticks in `skills/video-qa/SKILL.md`; (5) put its numbers in `config qa.*` with the key read as `th.<group>.<key>`; (6) a test that fails on the old render or plan. A new rule starts as a warning; `qa.severity` promotes it per video.

**S41. `yt motion check`** (script). `tools/motion/check.mjs`. Shrinks frames to 640 px wide, OCRs them, and lists any prop text that cannot be read back, plus lists that reveal unevenly (`lib/reveals.mjs`). Run by: the lead, in the critique pass; not part of `yt build`. Tests: `tools/motion/test/reveals.test.mjs`, `reveal-parity.test.mjs`. `transitionProblems` (`tools/motion/lib/kit/transition-math.mjs`) checks a declared transition has a `cause` and stays in budget.

**S42. `yt build` itself** (script). `buildSteps()` in `tools/roughcut/build.mjs` fixes the order and stops at the first failing step. Adding a step: add an entry to `buildSteps` and a case in `tools/roughcut/test/build.test.mjs`. `yt build --final` also needs a current storyboard approval (`storyboardGate`).

### 2.6 Script checks on the story and packaging paperwork

**S43. `yt hook score | check`** (script). `scoreCandidates`, `factProblems`, `verdictFor` in `tools/hook/lib/score.mjs`; loaders in `refs.mjs`; reports in `report.mjs`; schema `schema/hook-candidates.schema.json`. Checks: every non-skipped candidate has facts whose refs exist (`evidence:`, `o:`, `planned:`, `moment:`), every family has a candidate or a skip reason, sentence and titles have no runtime name and no em-dash, a method question is scored as `context`, an AI headline drops one verdict level. After recording, `check` drops candidates whose `planned:` fact has no moment, and stops if the picked sentence changed. Who: lead runs it; the owner picks. Test: `tools/hook/test/score.test.mjs`, `check.test.mjs`, `hook.test.mjs`. Add a sentence rule: add a function next to `textProblems` in `score.mjs`, push into `problems`, test in `score.test.mjs`. Config for patterns: `hook.methodPatterns`, `hook.aiHeadline.pattern`.

**S44. `yt packaging candidates`** (script). `checkCandidates`, `finalCandidateCheck` in `tools/packaging/lib/candidates.mjs`; folding in `fold.mjs`; runner `candidates-run.mjs`; schema `schema/packaging-candidates.schema.json`. Checks: 10 titles, 3 thumbnail ideas, each title under `packaging.titleMax` (60), `lineProblems` on every title (em-dash, stock phrase, vendor name, private word), fact refs as in the hook, near-duplicate titles (`sameShare` over `candidates.sameShare` 0.7 of non-generic words), thumbnail words at most `thumbnailWordsMax` (5), thumbnail moment must be `planned:` or `moment:`, pick fields. After recording: planned refs become stale and a stale pick fails. Also read by `yt rec preflight`. Tests: `candidates.test.mjs`, `fold.test.mjs`, `candidates-cli.test.mjs`. Add a title rule: add to the `doc.titles.forEach` block; if it is a text rule that should apply to all outward text, add it to `lineProblems` in `check.mjs` instead so title, description, chapters, pinned and thumbnail words all get it.

**S45. `yt packaging check`** (script). `checkPackaging` in `tools/packaging/lib/check.mjs`, chapters in `chapters.mjs`, orchestrated by `packaging.mjs`. Every problem fails. Checks: title empty or over 60, `lineProblems` on title, description, thumbnail text, text OCR'd off the image, chapters and pinned, words on the image not in `thumbnailText`, 1280x720, chapters in the description and in `upload.json`, a pinned question exists, synthetic answer present and not "no" while a beat is marked `synthetic`, footage dates, title is one of the candidates, a fresh passing `yt export check`, model-name exception only from the video's own `video.json`. Warnings: synthetic beats to tick at upload, Epidemic Sound music condition, thumbnail text not among candidate words. Who: lead runs it; the owner uploads. Tests: `check.test.mjs`, `chapters.test.mjs`, `packaging.test.mjs`. Add a rule for all text: `lineProblems`. A rule for one field: a block in `checkPackaging`. A list: `config packaging.*`.

**S46. `yt export check` and `yt audio mixcheck`** (script). `tools/export/lib/check.mjs` (`judgeLength`, `judgeSteps`), `tools/audio/lib/mixcheck.mjs`. Fails: integrated loudness outside `audio.targetLufs` plus or minus `toleranceLu`, true peak over `peakDbtp`, clipping, export length off the timeline by more than `export.lengthTolerance`, silent file. Warns: loudness range, a loud 3 s jump over `mixcheck.maxJumpLu`, silences over 3 s. Subscription music note, fail after `audio.music.subscriptionUntil`. Tests: `tools/export/test/check.test.mjs`, `tools/audio/test/mixcheck.test.mjs`.

**S47. `yt critic check | add | compare`** (script). `checkRound`, `compareRounds`, `rubricTotal` in `tools/critic/lib/rounds.mjs`; schema `schema/critic-round.schema.json`. Checks the round's shape, labels match `cut.json`, warns for unscored beats and template mismatch. Does not check that a round was run. Test: `tools/critic/test/critic.test.mjs`.

**S48. `yt storyboard` approval** (script and gate). `tools/storyboard/lib/approval.mjs`. A yes is stored with words and a cut fingerprint; a changed cut makes it stale and names the changed beats by timeline time. `yt build --final` refuses without a live approval. Test: `tools/storyboard/test/approval.test.mjs`.

### 2.7 Script checks on tools, the machine and the scout

**S49. `hooks/guard.mjs`** (script, hook). `decidePreBash`, `decidePreWrite` in `hooks/lib/decide.mjs`. Denies uploads (`guard.denyCommands`), asks on `git push`, blocks heavy jobs while recording, protects raw folders, refuses commits with the runtime name or em-dashes in the message or added lines of text files, denies channel writes (`yt youtube set-*`) to agents, pins the HyperFrames CLI to render and snapshot. Runs before each shell command or file write in a video folder. Tests: `hooks/test/decide.test.mjs`, `guard.test.mjs`, `bypass.test.mjs`, `raw-gaps.test.mjs`. Add: a regex in `guard.*` config for a command rule; code in `decide.mjs` otherwise.

**S50. `yt doctor`** (script). `tools/doctor/lib/checks.mjs` (about 35 `check*` functions) and `outward.mjs` (the outward text scan of tracked files for the runtime name). FAIL or warn per check. Tests: `tools/doctor/test/checks.test.mjs`, `outward.test.mjs`, `gitignore.test.mjs`. Add: a `checkX` function, call it from `tools/doctor/doctor.mjs`, test in `checks.test.mjs`.

**S51. `yt rec test | preflight`, watchdog** (script). `tools/rec/lib/preflight.mjs` (`runPreflight`: OBS recording, full speed, watchdog, capture live, session, panes, floating panes, no heavy jobs, disk space, packaging candidates checked and picked), `shot-test.mjs` (10 s picture and sound test). Fails block on-camera steps; the candidates line only warns in an old folder. Config `recording.preflight`, `recording.test`. Tests: `tools/rec/test/preflight.test.mjs`, `shot-test.test.mjs`.

**S52. `yt meme` checks** (script). `tools/meme/lib/proposal.mjs` (`checkProposal`), `apply.mjs`, schema `schema/meme-proposal.schema.json`; lint checks vault ids; sfx budget counts memes. `--apply` is the owner's yes. Tests: `tools/meme/test/proposal.test.mjs`, `checks.test.mjs`, `apply-lint.test.mjs`.

**S53. `yt outliers search`** (script, data). `tools/outliers/lib/score.mjs`: `baseline` (channel median of long-form views, skipping newest), `rank` (views over channel median, min views, min duration, max followers), `earliest`. Public data through yt-dlp. A scoring tool, not a rule. Tests: `tools/outliers/test/score.test.mjs`, `search.test.mjs`, `detail.test.mjs`.

**S54. `yt measure`, `yt shipped`** (script). `tools/measure/lib/dips.mjs` (`findDips`, `findReplays`), `retention.mjs` (`buildReading`), `proposals.mjs` (`findingsOf`, `proposalsFrom`, `MOVES`), `rank.mjs` (`rankOf`, `yearCheck`). Advice, never blocks. A proposal needs a kind seen in two videos. Only two kinds have a config move (`MOVES`: `plain-footage` to `story.thresholds.plainFootageSec`, `end-card` to `endCardSec`). Tests: `tools/measure/test/measure.test.mjs`, `proposals.test.mjs`, `rank.test.mjs`. Add a movable threshold: one entry in `MOVES` with the config key and a `value` function, test in `proposals.test.mjs`.

**S55. Scout idea scoring and pitch intake** (script). `scout/src/idea/score.ts` (`readJudge` refuses a `judge.json` with a missing stranger test, a line over 12 words or with a jargon word, or a ref not in the evidence; `refProblem`; `verdictOf` drops an idea that fails any stranger check), `scout/src/session/add.ts` (`addPitches`), `scout/src/pitch/rank.ts` (`passesBar`). Run by: `yt scout idea-score`, `add-pitches`. Tests: `scout/tests/idea/score.test.ts`, `scout/tests/session/add.test.ts`, `scout/tests/pitch/rank.test.ts`. Add a judge check: `readJudge` plus `STRANGER_KEYS`, with the prompt in `commands/idea.md`.

**S56. Repo self-tests** (script). `tools/yt/test/skills.test.mjs` (skills are knowledge, commands are typed stages, no runtime name, no em-dash, scout recipes exist), `tools/roughcut/test/qa-rules-docs.test.mjs`, `tools/core/test/project.test.mjs` (config shape). Fires on `npm test`. Add: a test here when a doc and code must agree.

### 2.8 Owner gates (gate questions)

The wording of the question lives in the command file. The record lives in the video folder.

- **G1 idea pick.** `commands/idea.md` step 5 and 6. Record: `yt scout verdict`, `scout/data/forecasts.jsonl`, the scout `verdicts` table.
- **G2 hook pick.** `commands/hook.md` step 7. Record: `hook/pick.json`, `hook/picks.jsonl`. Check mode after recording asks again if the pick was dropped.
- **G3 story brief.** `AGENTS.md` gate list. No record and no check.
- **G4 storyboard.** `commands/paper-edit.md` step 4. Record: `storyboard/approvals.jsonl`. Enforced by `yt build --final`.
- **G5 packaging pick.** `commands/candidates.md` steps 5 and 6. Record: `pick` in `packaging/candidates.json`. Enforced by `yt rec preflight` and `yt packaging check`.
- **G6 packaging fields and synthetic answer.** `commands/packaging.md`. Record: `packaging/upload.json` (`synthetic.answer`, `synthetic.why` in the owner's words).
- **G7 upload.** Owner only. Denied to agents by the guard hook.
- **G8 per-step yeses.** Voice take (`yt voice booth`), `retime --write`, `tighten --write`, clone runs, `yt voice approve`, memes `--apply`, art and creative calls, destructive steps, every push. The `guard.noRecall` list marks commands the model must not repeat from memory.

### 2.9 Templates and schemas

**T1. `templates/project/brief.md`** (template). Headings: The question, The goal, The artifact, Peaks, What went wrong, Proof and honesty, Ending, Music, Packaging promise. Only `/yt:music` and the critic read it. Add a heading here; nothing parses it.

**T2. `templates/project/scratchpad.md`** (template). The `## Decisions` list, one `- D<n> (date): text` line each. Parsed by `decisionsFrom` and `unreadDecisionLines` in `coverage.mjs`. The `## Log` table is read by people and `yt moments --gaps`.

**T3. `templates/project/packaging/upload.json`** (template). Fields: title, description, thumbnail, thumbnailText, chapters, pinned, synthetic. A new required field means a new problem in `checkPackaging` and an edit here.

**T4. `templates/project/editor-notes.md`** (template). "Banned patterns" with the owner's words and date. Read by the editor each round. No tool checks the list.

**Schemas** (`schema/`, loaded by `tools/core/lib/validate.mjs`): `cut.schema.json` (beat fields: `shows`, `peak`, `goal`, `built`, `held`, `evidence`, `numbersShown`, `decisions`, `synthetic`, `hookEnd`, `qa.allow`, `fx`), `video.schema.json`, `hook-candidates.schema.json`, `packaging-candidates.schema.json`, `critic-round.schema.json`, `voice-claims.schema.json`, `voice-changes.schema.json`, `meme-proposal.schema.json`. Adding a beat field: add it to `cut.schema.json`, read it in the check, and the cut hash (`tools/roughcut/lib/cut-hash.mjs`) decides whether a change makes the storyboard approval stale.

### 2.10 Counts by kind

- prose: 7 (S01 to S07)
- prompt: 5 (S08 to S12; S11 is 16 files)
- rubric: 2 (S13, S14)
- config: 11 (S15 to S25)
- script check: 31 (S26 to S56, with the QA gate split into 8 entries)
- gate question: 8 (G1 to G8)
- template: 4 (T1 to T4)
- schema: 8 files
Total entries: 76 (counting each schema file and gate).

## 3. Errors, warnings and advice

### Blocks a build or an import (errors)
- `yt cut lint` problems (S26), including the cloned voice with no `synthetic` mark (no waiver).
- `yt cut story` errors (S27): `bad-field`, `artifact-share` under 20%, no `goal: true` beat, `number-without-picture`, `explain-designed`. For a Short also `ends-on-artifact` and `length`.
- `yt cut coverage` (S28), `yt cut verify` (S29), `yt cut honesty` errors (S30): missing `evidence`, illustration or demo-later wording, a claim that contradicts its source, a first person word with no owner event.
- `yt audio picture` (S31) at `level: error`, which is the default with a real timed voice.
- QA gate errors (S33 to S40): all privacy rules (never waived), `pane-flicker`, `heading-overlap`, `quote-source`, `offline`, `hook-audio` fail, `stale-preview` under `--gate`, frame drops that the source does not have, `length`, and under `--final` `draft-voice-in-final`, `standin-in-final`, `privacy-final`.
- `yt build --final` without a current storyboard approval (S48).
- The timeline step on a draft `voice.file`.
- `yt packaging check`: every item (S45). `yt rec preflight` failing lines (S51). `yt export check` FAIL (S46). The guard hook, which denies (uploads, raw deletes, heavy jobs while recording, a commit with an em-dash or the runtime name) or asks (`git push`) (S49).
- Hook and candidates problems stop `yt hook score` and `yt packaging candidates` with exit 1 (S43, S44).

### Warns (build continues)
- `yt cut lint` warnings (music overlap, short track, `ownSound` voice, unknown sfx role).
- `yt cut story` warnings: `artifact-share` 20 to 30%, `artifact-first`, `built-first`, `artifact-last`, `end-card`, late goal, `peaks`, `status-line`, `connectives`, `plain-footage-narration`, `reading-time`, `untagged`, `story-missing`.
- All QA rules that are new or provisional: `camera-move`, `caption-overlap`, `edge-text`, `empty-start`, `empty-end`, `frame-height`, `backdrop-mismatch`, `one-stagger`, `linear-move`, `reference-distance`, `sound-off`, `replayed-footage`, `banned-*-word`, `illustration-label`, `underline-offset`, `loudness-step`, `speed-note` (a note). `qa.severity` can promote one to error per video.
- `yt cut honesty`: a number or name with no claim; footage dates (warning here, error at packaging).
- Packaging warnings: synthetic beats to tick, music licence note, thumbnail words not among candidates; in an old folder (no `candidatesRequired`) the whole candidates check is a warning.
- `yt export check` warnings: loudness range, 3 s jump, long silence.

### Advice only (no script reads it)
- Most of `AGENTS.md`: "Look and sound" taste rules, "Talking to the owner", "Working with agents".
- `skills/story-principles/SKILL.md` and `skills/motion-craft/SKILL.md` guidance with no config key (see section 5).
- Critic scores (`yt critic add` stores and compares; no score blocks anything).
- Hook family lifts: they order the list; the bakeoff and the owner decide.
- `yt measure` findings and proposals; the 12-month "change the format" line.
- Idea outlook and verdict (`go`, `change`, `drop`) steer the owner, not a build.

## 4. Data that could test a rule on our own channel

What exists as files, and where. Nothing was opened beyond a listing.

- **Outlier sets (other channels).** `scout/data/finder/<slug>/outliers.json` and `outliers.md`: 51 folders, 516 rows in total (video id, title, channel, views, duration, `score` = views over channel median). A video folder keeps its own `hook/outliers/outliers.json` (gitignored) and `hook/outlier-tags.json` (family per title). The scout keeps rows as `o:<id>` refs in `scout/data/scout.db` (table `packaging_outliers`, plus `videos`, `snapshots`, `channels`). The 310-video set behind `config hook.families` is dated 2026-11-07 in `hook.source`; its raw file is in the older nes-rebuild research folder, which this map did not read.
- **Idea scores.** `scout/data/forecasts.jsonl`: 41 rows (40 `score`, 1 `pick`) with each part's score, total and verdict. Reports: `~/Movies/yt/ideas/<date>-<slug>/` (29 folders) with `evidence.json` and `judge.json`. Good for testing the idea rules against the owner's later picks.
- **Learning material.** `workspace/features/learning-material/data/how-to-youtube.tsv`, local transcripts (`transcripts/`), `rules/rules.md`. External creators, not our channel.
- **Our own retention and reach.** `yt measure --label 48h|7d` writes `measure/<label>.json` in each video folder (curve on the timeline, dips and replays by beat, traffic, impressions, click rate). Shared ledgers: `<outputBase>/measure-notes.jsonl` (findings) and `measure-ranks.jsonl` (views, format, label). Neither ledger file exists yet under `~/Movies/yt` (checked). The scout tables hold the same: `own_analytics`, `own_retention`, `own_traffic`, `own_reach`, `own_videos` (`scout/src/db.ts`).
- **YouTube API tools.** `yt youtube stats | retention | reach | reports` (`tools/youtube/`) read the channel and keep copies at `<output>/build/youtube/<read>.json`. `yt scout video-detail <id>` and `yt scout auth-youtube`. Comments: `comment_requests` and `comment_fetches` tables in the scout, source of the "talk" signal. Quota is counted in `~/Library/Caches/yt/youtube/quota.json`.
- **After-publish records.** `measure/shipped.json` (video id and time, from `yt shipped`), `measure/proposals.md`, and the scratchpad rows where the owner said no to a proposal.
- **Critic rounds.** `critic/rounds.jsonl` in each video folder: one line per round with per-beat scores, ten dimension scores, total and leave points, tied to a cut fingerprint. `docs/how-to/compare-critic-rounds.md`. Useful to test whether a QA or story rule predicts low critic scores, and later whether critic scores predict dips.
- **Build and QA records.** `<output>/build/timings.jsonl` (`yt stats`), `<output>/qa/<cut>-qa.json` (every flag with rule, severity, timeline time, waivers). The join to test a rule: QA flags and story findings by beat against `measure` dips by beat.
- **Packaging picks.** `packaging/candidates.json` (10 titles with angle, 3 thumbnails, the owner's pick and words), `hook/candidates.json` and `hook/picks.jsonl`. These make a title-angle versus click-rate test possible once `reach` rows exist.
- **Video folders on disk now.** `motion-design-comparison`, `infinite-world`, `sample` (not touched). `nes-rebuild` is the first real video; its outputs sit at `~/Movies/yt/nes-rebuild-ep1/`.

What the data cannot do yet: no row ties a video's measured click rate to the candidate title or thumbnail angle that shipped, and the rank ledger needs at least 3 earlier long videos before it ranks anything (`measure.rank.minOwn`).

## 5. Thin or missing

Stages with no rule surface, or where the evidence in the skill has no check.

1. **Shorts hook and Shorts packaging.** No hook test for a Short. `docs/how-to/make-shorts.md` says moment picking, hook test, reframe, captions, export and packaging are later. Today a Short only gets: hook beat is the only `hookEnd` and has a voice line (`shortLint`), artifact by 2 s, 1 peak, ends on the artifact, 15 to 40 s. Nothing checks the Short's first line (length, method question, first 2 seconds), its title or its caption. `yt voice` refuses Shorts.
2. **Title content.** `checkPackaging` and `checkCandidates` check length (60), em-dash, 22 stock phrases (which hold the overclaim words "perfectly", "first try", "fully automated"), vendor names, private words and near duplicates. Nothing checks the evidence rules: the constraint is named, first person for builds, an effort number, a searchable noun, the median 50 character target, or distance from titles of the top outliers. There is a word list for what to avoid, none for what to include. `genericWords` exists only to measure duplicates.
3. **Thumbnail.** Only word count (at most 5; the skill says 3 to 6 beat 0 to 2 and the check has no lower bound), OCR words match `thumbnailText`, size 1280x720. No check for the bottom-right corner clear for the duration badge, dark base with one bright subject, a before/after or identical split, or legibility at phone size (the 320x180 copy is written for the owner to look at, not scored).
4. **Description and pinned question.** Text rules only. No check that the description has no AI-use disclosure sentence (AGENTS.md bans it; only a prose rule holds it), no length or first-line check, no test that the pinned question is one "nice video" cannot answer.
5. **Story brief.** `brief.md` has no check. No tool compares the cut to the brief (the question, the goal, the peaks it names), and no record of the G3 yes. The `story.artifact`, `use`, `claim` fields only raise a `story-missing` warning if empty.
6. **Hook pick against the cut.** `hook/pick.json` is read only by `tools/hook/hook.mjs`. Nothing checks the long cut opens with the picked sentence, or that the first 20 seconds match the candidate's `first20`. The hook test is before edit, with no link into the build.
7. **Story shape rules that exist only in prose.** One peak per third of the video; a setup in the 30 s before each peak; never more than two wins in a row without a risk; setup cap near 35 s; median beat 10 s or less; speak at 150 to 180 words a minute (only the upper limit 180 is checked); a callback is a statement not a question; no bare status lines at the ending; a question to viewers before the sign-off; a wordless tail on a designed image; "I" for decisions and doubts, never admin; no jargon the viewer cannot see. `analyzeStory` checks only the count and kinds of peaks (`minPeaks`, `minPeakTypes`), not spacing. The critic's cold-viewer pass is the only holder of these.
8. **Config out of step with the evidence text.** `connectivesPer1000` is 15 while `SKILL.md` says 25 to 35 for comparable scripts. `thumbnailWordsMax` 5 versus "3 to 6". These are provisional, but nothing flags the gap.
9. **Voice line wording.** Stock phrases and em-dashes are checked on hook sentences, titles and packaging text, not on the voice lines in `cut.json` or on `voiceover.txt`. `story.bannedWords` is empty. The owner's concern about AI-sounding text has no check on the spoken script. Also unchecked: a voice line that writes how something felt (AGENTS.md "never write how something felt").
10. **Capture gap said once, and "never re-run a filmed sequence".** Prose only. `yt moments --gaps` finds gaps, but no build step tests that each gap is said once in the voice or description. Same for "a recording from another day" (this one is checked, by `footage-dates.mjs`).
11. **The "75% real footage" rule.** `qa.realFootage` (`real-footage-count`) is off until config names sources, and it limits raw recordings, not the real share. The story check counts `shows` kinds, not real versus designed.
12. **Effect cue words.** `audio.sfx.budget` checks counts and banned filename words; there is no check that a cue's `moment` text names a real story moment beyond being non-empty.
13. **Critic enforcement.** `yt critic` stores rounds but nothing requires a round before a build or before final. `commands/build.md` says to run one, and no script holds it.
14. **Measure to config loop is narrow.** Only `plainFootageSec` and `endCardSec` can be proposed. A dip at a `peak`-less stretch, a too-long setup, or a weak hook (early drop in the first 3%, which `SKIP_START` skips) produces no proposal. No finding is tied to hook family, title angle or format (only `format` in the rank ledger).
15. **No stored dataset joining packaging choices to results.** To test a title or thumbnail rule you must hand-join `packaging/candidates.json`, `hook/picks.jsonl` and the `own_reach` rows. No script does it.
16. **Rule book to check link.** AGENTS.md brackets name checks (for example "[yt build: story]", "[yt packaging check]", "[yt cut lint]"). No test confirms each named check exists or that each rule with a bracket is still enforced. A rule with no bracket looks the same as one that lost its check.
17. **Hook family table.** Lifts come from one rater and 310 outliers (`hook.source`). There is no tool to recompute them from `scout/data/finder` rows plus tags, and no tool to test them against our own views.
18. **Idea stage thin spots.** `idea.yaml` stranger test depends on the scorer agent answering true or false with a ref; code checks refs exist, not that they support the claim. `channel.md` standing rules are checked only by the scorer setting `rulesOk`.
19. **Docs that say "later".** `docs/how-to/known-problems.md` was not read; it may list more open gaps.

## Where to add a new rule: quick guide

- A word or phrase to forbid in outward text: `packaging.stockPhrases` (config). Test line in `tools/packaging/test/check.test.mjs`. Reaches title, description, chapters, pinned, thumbnail text, candidate titles.
- A word to forbid in voice or designed text: `story.bannedWords` (config), a warning in the QA gate (`qa-words.mjs`). Test: `qa-words.test.mjs`.
- A new number for the story shape: `story.thresholds` plus a block in `analyzeStory`. Test: `story.test.mjs`.
- A rule about a field of the cut list: `schema/cut.schema.json` plus `lint.mjs`. Test: `lint.test.mjs`.
- A rule about the picture or plan: a `qa-*.mjs` file, `RULES` in `qa-waivers.mjs`, `skills/video-qa/SKILL.md`, `config qa.*`, test.
- A rule about a hook sentence: `textProblems` or `factProblems` in `tools/hook/lib/score.mjs`. Test: `score.test.mjs`.
- A rule about a title or thumbnail idea: `checkCandidates` in `candidates.mjs`; for the final upload `checkPackaging` in `check.mjs`.
- A rule about an idea: `scout/config/idea.yaml` plus `scout/src/idea/score.ts`, and the prompt in `commands/idea.md`.
- A judgment a script cannot make: a row in `rubric.md` (also `WEIGHTS` and the schema) or a question in `cold-viewer.md` (raise the template version).
- A decision only the owner can make: a gate. Put the question in the command file, store the answer with words in a file the build reads, and make the later step refuse without it (as `yt storyboard approve` and `yt hook pick` do).
