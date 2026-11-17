# Creator rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the audited creator advice into yt by evidence tier: words in the stage files, warnings for the rules a script can decide, and hypotheses with a measure for the rest.

**Architecture:** Tier 0 fixes two config and skill mismatches and adds a self-test that keeps the AGENTS.md brackets true. Tier 1 writes one stage-grouped rule file (`skills/story-principles/creator-rules.md`) and points each stage at its section. Tier 2 adds warnings to the checks that already exist (`analyzeStory`, the packaging checks, `rank.mjs`, `honesty()`), each with its numbers in config and a why. Tier 3 writes the hypotheses, a title test on outlier rows, and `yt measure ledger`.

**Tech Stack:** Node 22 ESM, `node:test` with `node:assert/strict` (run through `tools/core/run-tests.mjs`), JSON Schema in `schema/`, config in `config/defaults.json`. The scout is TypeScript with vitest.

**Spec:** `workspace/features/creator-rules/spec.md`. Inputs: `workspace/features/learning-material/rules/audit.md`, `rules.md`, `surfaces.md`.

## Global Constraints

- Work in `/Users/konstantintsoy/Desktop/web/youtube/yt-worktrees/creator-rules` on branch `feature/creator-rules`. No push.
- Never touch `sample/` or any video folder. Never read `nes-rebuild/research/`.
- No creator rule becomes an error. Every new creator check is a `warn` (story) or a printed `warning:` line (packaging, measure).
- Every new number or word list lives in config with a `why` that cites its cluster ("R15", "gap 9").
- Each story check names the beat by timeline time (`mmss`, from `fmtTimeline`) and says the fix.
- Each check is quiet on its clean fixture: `good()` in `story.test.mjs`, the clean candidates in `candidates.test.mjs`, a clean upload in `check.test.mjs`.
- Outward text (docs, skills, commands, config whys, commit messages): plain short sentences, no em-dashes, no vendor or model name, never the runtime's name. The commit hook refuses those.
- `AGENTS.md` gets exactly one new line (Task 16). Nothing else in it changes.
- No new rubric dimension, no weight change.
- Run one test file with `npm test -- <file>`. The full suite, only at the end of a tier: `taskpolicy -c background env YT_TEST_JOBS=4 npm test`. One heavy job on the machine at a time.
- The Shorts section and the Shorts checks wait for `feature/shorts` on main (Task 20).

## Review Focus

- Curly apostrophes and capitals in voice lines ("Let’s get started", "WELCOME BACK"): the phrase checks still match. Test in Task 7.
- A cut with no voice, or under `readingMinWords` spoken words: the reading checks stay quiet and never print NaN. Test in Task 10.
- A thumbnail with no words (`thumbnailText: ""`): no repeat warning and no phone-size warning. Tests in Tasks 12 and 14.
- A preview beat that starts inside 20 s but ends after it, or a second preview beat: the honesty check names it. Test in Task 16.
- A video with only the 48 h reading, or no `hook/pick.json`: `yt measure ledger` still writes one row, with nulls and a "missing" line, and a rerun replaces the row. Test in Task 19.

---

## Tier 0: housekeeping

### Task 1: Connectives floor and thumbnail words agree

**Status:** Built. Commit 450df0d.

**Files:**
- Modify: `config/defaults.json` (`story`)
- Modify: `schema/video.schema.json` (`properties.story`)
- Modify: `skills/story-principles/SKILL.md:34` and `:83`
- Test: `tools/core/test/project.test.mjs`, `tools/yt/test/skills.test.mjs`

**Interfaces:**
- Produces: `config.story.why`, an object of strings keyed by the setting it explains. Later story tasks add keys to it.

- [ ] **Step 1: Write the failing tests**

In `project.test.mjs`:

```js
test('the story numbers have a why; connectives 15 is a floor under 25 to 35', () => {
  const { config } = loadConfig(null)
  assert.equal(config.story.thresholds.connectivesPer1000, 15)
  assert.match(config.story.why.connectivesPer1000, /floor/)
  assert.match(config.story.why.connectivesPer1000, /25 to 35/)
})
```

In `skills.test.mjs`:

```js
test('story-principles says connectives 15 is a floor and thumbnails carry 3 to 5 words', () => {
  const t = readFileSync(join(skillsDir, 'story-principles', 'SKILL.md'), 'utf8')
  assert.match(t, /15 .*floor/)
  assert.match(t, /Thumbnails: 3 to 5 words/)
  assert.doesNotMatch(t, /3 to 6 words/)
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -- tools/core/test/project.test.mjs tools/yt/test/skills.test.mjs`
Expected: FAIL (`config.story.why` is undefined; SKILL.md says "3 to 6").

- [ ] **Step 3: Make the change**

- `config/defaults.json`: add `story.why.connectivesPer1000`: "15 is a warning floor, not a target: comparable scripts run 25 to 35 per 1,000 words, and a higher floor would flag cuts the owner already approved (call of 2026-11-18)".
- `video.schema.json`: add `"why": { "type": "object" }` under `story.properties` (not under `thresholds`, whose values must be numbers).
- SKILL.md line 34: keep the 25 to 35 evidence and add one sentence: "`yt cut story` warns under 15, a floor under that range."
- SKILL.md line 83: "Thumbnails: 3 to 5 words beat 0 to 2." The check stays at `thumbnailWordsMax` 5 (R49 tests zero words, see Task 17).

- [ ] **Step 4: Run them to see them pass**

Run: `npm test -- tools/core/test/project.test.mjs tools/yt/test/skills.test.mjs`
Expected: PASS, including "defaults alone validate as a config base".

- [ ] **Step 5: Commit**

```bash
git add config/defaults.json schema/video.schema.json skills/story-principles/SKILL.md tools/core/test/project.test.mjs tools/yt/test/skills.test.mjs
git commit -m "Say connectives 15 is a floor and thumbnails carry 3 to 5 words"
```

### Task 2: The AGENTS.md brackets stay true

**Status:** Built. Deviation: a `QA <words>` bracket may name a family of rules (`QA privacy` covers `privacy-leak`), the way a waiver does. Commit 05dc7b0.

**Files:**
- Modify: `tools/roughcut/lib/story.mjs` (new export `STORY_RULES`)
- Create: `tools/yt/test/agents-brackets.test.mjs`

**Interfaces:**
- Produces: `STORY_RULES: string[]` in `story.mjs`, today's 17 ids: `story-missing, bad-field, untagged, artifact-share, artifact-first, built-first, artifact-last, end-card, ends-on-artifact, length, goal-early, peaks, status-line, connectives, number-without-picture, plain-footage-narration, explain-designed, reading-time`. Every later story task appends its id.
- Produces: the bracket test scans `AGENTS.md` and, once it exists, `skills/story-principles/creator-rules.md`. Tier 2 brackets go there.

- [ ] **Step 1: Write the failing test**

`agents-brackets.test.mjs` holds a resolver `known(part, last)` and these tests:

```js
test('every add() id in story.mjs is in STORY_RULES', () => {
  const src = readFileSync(join(FOUNDATION_ROOT, 'tools/roughcut/lib/story.mjs'), 'utf8')
  const ids = new Set([...src.matchAll(/add\('([a-z-]+)'/g)].map(m => m[1]))
  assert.deepEqual([...ids].filter(id => !STORY_RULES.includes(id)), [])
})

test('the resolver refuses what does not exist', () => {
  assert.equal(resolves('yt frob'), false)
  assert.equal(resolves('yt cut lnt'), false)
  assert.equal(resolves('yt build: nosuchrule'), false)
  assert.equal(resolves('QA nosuch'), false)
  assert.equal(resolves('/yt:nosuch'), false)
  assert.equal(resolves('some hook'), false)
})

for (const file of ['AGENTS.md', 'skills/story-principles/creator-rules.md']) {
  test(`every bracket in ${file} names a yt command, a rule id or a known hook`, () => {
    // skip when the file does not exist yet; AGENTS.md must exist
    assert.deepEqual(bracketsIn(text).filter(b => !resolves(b)), [])
  })
}
```

How a bracket resolves (the test's own code, no library):
- `bracketsIn(text)`: every `[...]` on one line not followed by `(` (so markdown links are skipped), and not `[ ]` or `[x]`.
- Split a bracket into parts on `,` and ` and `. Parts are read left to right, and a part without a prefix belongs to the last `yt <tool>` part.
- `yt <tool>`: `tool` is a key of `TOOLS` (`tools/yt/lib/dispatch.mjs`). A following word is a subcommand when `helpText(TOOLS[tool])` contains `yt <tool> <word>`. Any other following word fails, unless the whole part is an alias.
- Names after a colon (`yt build: story`, `yt cut story: hook-phrase`) must each be a known id: the step names of `buildSteps('/x/cut.json', { config, root: '/x', final: true, all: true, resolve: true })` from `tools/roughcut/build.mjs`, plus `STORY_RULES`, plus `RULES` from `tools/roughcut/lib/qa-waivers.mjs`.
- A bare part after a `yt <tool>` part (`preview`, `timeline`) is a subcommand of that tool, or a known id when the earlier part had a colon.
- `QA <words>`: the words joined by `-` are in `RULES` (`QA privacy` gives `privacy`, `QA loudness step` gives `loudness-step`).
- `/yt:<name>`: `commands/<name>.md` exists.
- `ALIASES`, the brackets that name something outside `yt`. Each maps to a file that must exist and a string it must contain:
  - `commit hook`, `hook: raw folders`, `hook: uploads denied`, `git push asks`, `hook: heavy jobs while recording`: `hooks/lib/decide.mjs` (what `hooks/guard.mjs` runs), needles `commitSpecs`, `rawDirs`, `denyCommands`, `push`, `heavyCommands`.
  - `line vs picture`: `tools/roughcut/build.mjs`, needle `name: 'picture'`.
  - `yt tokens shows the folder`: `tools/tokens/tokens.mjs`, needle `handoff`.

- [ ] **Step 2: Run it to see it fail**

Run: `npm test -- tools/yt/test/agents-brackets.test.mjs`
Expected: FAIL with "STORY_RULES is not exported".

- [ ] **Step 3: Add `export const STORY_RULES = [...]` next to `SHOWS` and `PEAKS` in `story.mjs`**

- [ ] **Step 4: Run it to see it pass**

Run: `npm test -- tools/yt/test/agents-brackets.test.mjs`
Expected: PASS. All 21 brackets in today's AGENTS.md resolve. If one does not, fix the resolver, never AGENTS.md.

- [ ] **Step 5: Commit**

```bash
git add tools/roughcut/lib/story.mjs tools/yt/test/agents-brackets.test.mjs
git commit -m "Test that every AGENTS.md bracket names a real command or rule"
```

---

## Tier 1: words in the right place

### Task 3: creator-rules.md from the audit

**Status:** Built. R140 sits in Hook (not Idea), R20 and R103 in Cut (not Idea). Commit 56f4621.

**Files:**
- Create: `skills/story-principles/creator-rules.md`
- Modify: `skills/story-principles/SKILL.md` (pointer lines)
- Create: `tools/yt/test/creator-rules.test.mjs`

**Interfaces:**
- Produces: `auditEntries()` in the test file: `[{ id: number, topic, grade, verdict, kind }]` from `audit.md`, parsed with `/^R(\d+) \((.*)\)\. Grade (\w)\. (\w+)\. Kind: (\w+)\./gm` (greedy, because R25 and R107 have brackets inside the topic). Tasks 17 and 20 add tests to this file.
- Produces: the sections and line formats below. Tier 2 tasks append a bracket to their line.

What goes where:
- Stage sections, in this order: `## Idea`, `## Hook`, `## Script`, `## Cut`, `## Shorts`, `## Packaging`, `## After publish`. Then `## Testing` and `## Rejected`.
- Every ADOPT and ADAPT cluster, any kind (AGENT, GATE, HABIT, SCRIPT, STRATEGY), goes in one stage section, by the topic before the colon: idea, series, channel to Idea; hook to Hook; script, retention to Script; pacing to Cut; thumbnail, title to Packaging; analytics, algorithm, tail to After publish. The builder may move a line to a better stage and says why in the commit message. That is 79 lines.
- The 7 `shorts:` clusters (R28, R84, R95, R114, R118, R120, R134) wait for Task 20. Until then `## Shorts` holds one line: "Shorts rules come in once the Shorts work is on main."
- Every TEST cluster (R44, R46, R49, R54, R69, R70, R72, R111, R121, R135, R145) goes in Testing. Every REJECT (R37, R59, R93, R98, R108, R122, R133, R141, R142, R143, R148) goes in Rejected. ALREADY clusters are left out: the audit says where each is already held.
- One extra line in Script: gap 9, stock phrases and em-dashes on voice lines.
- The file opens with three lines: what it is, that grade A to D comes from audit.md, and that a line moves from Testing to its stage only when two of our videos agree and the owner says yes.

Line formats (exact):
- Stage: `- R<n> (grade <G>, ADOPT): <the rule, one or two short sentences>.` For ADAPT: `- R<n> (grade <G>, ADAPT): <the rule as we hold it, from the audit's Change line>.` A check adds ` [<bracket>]` at the end.
- Gap: `- Gap 9: <the rule>.`
- Testing: `- R<n> (grade <G>): <the claim>. Measure: <what we measure>, in hypotheses.md.`
- Rejected: `- R<n> (grade <G>): <the advice>. Why not: <the audit's reason>.` R142's reason points at R91 (the short spoken preview).
- Each line is 40 words at most, written from the audit's Do, Change or Why line.

SKILL.md: one line per section at most where a stage list exists (hooks, script and cut, packaging, after publish), each "Creator advice for this stage, with grades: `creator-rules.md`, section <Stage>." Rules are never copied into SKILL.md.

- [ ] **Step 1: Write the failing tests** in `creator-rules.test.mjs`

```js
test('audit.md parses into 150 clusters', () => assert.equal(auditEntries().length, 150))

test('every ADOPT and ADAPT cluster outside Shorts has exactly one line in a stage section, at its audit grade', () => {
  const want = auditEntries().filter(e => ['ADOPT', 'ADAPT'].includes(e.verdict) && !e.topic.startsWith('shorts'))
  assert.equal(want.length, 79)
  // stageLines(): lines under the seven stage headings matching /^- R(\d+) \(grade ([A-D]), (ADOPT|ADAPT)\): .+/
  for (const e of want) assert.equal(stageLines().filter(l => l.id === e.id).length, 1, `R${e.id}`)
  for (const l of stageLines()) assert.equal(l.grade, gradeOf(l.id), `R${l.id} grade`)
})

test('every TEST cluster is in Testing with a measure, every REJECT in Rejected with a reason', () => {
  // Testing lines match /^- R(\d+) \(grade [A-D]\): .+ Measure: .+/, Rejected lines /^- R(\d+) \(grade [A-D]\): .+ Why not: .+/
  assert.deepEqual(testingIds(), [44, 46, 49, 54, 69, 70, 72, 111, 121, 135, 145])
  assert.deepEqual(rejectedIds(), [37, 59, 93, 98, 108, 122, 133, 141, 142, 143, 148])
})

test('no ALREADY cluster gets a line, and every list line has a known format', () => { /* ... */ })

test('creator-rules.md reads like a person wrote it, and SKILL.md points at it', () => {
  assert.deepEqual(findEmDashes(text), [])
  assert.deepEqual(findBannedWord(text), [])
  assert.match(readFileSync(join(skillsDir, 'story-principles', 'SKILL.md'), 'utf8'), /creator-rules\.md/)
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -- tools/yt/test/creator-rules.test.mjs`
Expected: FAIL with ENOENT on creator-rules.md.

- [ ] **Step 3: Write `creator-rules.md` and the SKILL.md pointers** from `audit.md` section 1, using the placement and formats above.

- [ ] **Step 4: Run them to see them pass**

Run: `npm test -- tools/yt/test/creator-rules.test.mjs tools/yt/test/agents-brackets.test.mjs tools/yt/test/skills.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add skills/story-principles/creator-rules.md skills/story-principles/SKILL.md tools/yt/test/creator-rules.test.mjs
git commit -m "Write the creator rules by stage, with grades, rejects and open tests"
```

### Task 4: Each stage reads its section; brief and channel get the lane

**Status:** Built. Also fixed `packaging.md` step 2 from 3 to 6 words to 3 to 5. Commit 2ae552f.

**Files:**
- Modify: `commands/idea.md`, `commands/hook.md`, `commands/candidates.md`, `commands/packaging.md`, `commands/build.md`, `commands/after-publish.md`
- Modify: `templates/project/brief.md`, `scout/config/channel.md`
- Test: `tools/yt/test/creator-rules.test.mjs`, `tools/init/test/scaffold.test.mjs`

**Interfaces:**
- Consumes: the section names from Task 3.

- [ ] **Step 1: Write the failing tests**

In `creator-rules.test.mjs`:

```js
const STAGE_OF = { idea: ['Idea'], hook: ['Hook'], candidates: ['Packaging'], packaging: ['Packaging'], build: ['Script', 'Cut'], 'after-publish': ['After publish'] }
for (const [cmd, sections] of Object.entries(STAGE_OF)) {
  test(`commands/${cmd}.md reads its section of creator-rules.md`, () => {
    const t = readFileSync(join(FOUNDATION_ROOT, 'commands', `${cmd}.md`), 'utf8')
    assert.match(t, /creator-rules\.md/)
    for (const s of sections) assert.match(t, new RegExp(`the ${s} section`))
  })
}

test('candidates asks for three truly different thumbnail concepts; packaging shows the phone-size strip', () => {
  assert.match(cmd('candidates'), /R43/)
  assert.match(cmd('packaging'), /R12/)
  assert.match(cmd('packaging'), /R88/)
})

test('channel.md holds the lane sentence, marked as a draft', () => {
  const t = readFileSync(join(FOUNDATION_ROOT, 'scout', 'config', 'channel.md'), 'utf8')
  assert.match(t, /^## Lane$/m)
  assert.match(t, /For curious people who don't code: watch AI agents build a real game or tool from start to finish, struggles included, and see if it works\./)
  assert.match(t, /draft/i)
})
```

In `scaffold.test.mjs`, in the test that lists the scaffolded files: `assert.match(readFileSync(join(dir, 'brief.md'), 'utf8'), /^## Who it is for$/m)`.

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -- tools/yt/test/creator-rules.test.mjs tools/init/test/scaffold.test.mjs`
Expected: FAIL on the new asserts.

- [ ] **Step 3: Write the steps**

- Each command gets one numbered step near its start: "Read the <Stage> section of `$(yt root)/skills/story-principles/creator-rules.md`." It names any rule that changes what the stage makes. `build.md` names both Script and Cut.
- `candidates.md` step 3, thumbnails: each idea says in one line how it differs from the other two (R43: different concepts, not colour swaps).
- `packaging.md` step 7: show the 320x180 thumbnail next to the top 5 thumbnails from `hook/outliers/outliers.json` at the same size (`https://i.ytimg.com/vi/<id>/mqdefault.jpg`), and judge it there (R12, R88). Reads only.
- `brief.md`: a `## Who it is for` section after `## The question`: "One line: who watches and what they get. Start from the lane sentence in `scout/config/channel.md` (R41)."
- `channel.md`: a `## Lane` section after `## Audience`: the draft sentence, then "Draft from the owner's 2026-11-15 audience call, not yet the owner's words. The owner keeps it or rewrites it (R41, R8, R85)."

- [ ] **Step 4: Run them to see them pass**

Run: `npm test -- tools/yt/test/creator-rules.test.mjs tools/init/test/scaffold.test.mjs tools/yt/test/skills.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add commands templates/project/brief.md scout/config/channel.md tools/yt/test/creator-rules.test.mjs tools/init/test/scaffold.test.mjs
git commit -m "Point each stage at its creator rules; add the lane sentence draft"
```

### Task 5: Cold-viewer questions, template version 2

**Status:** Built. Commit 2e4ab40.

**Files:**
- Modify: `skills/story-principles/cold-viewer.md`, `docs/reference/critic-round.md`
- Test: `tools/critic/test/critic.test.mjs:24-28`

- [ ] **Step 1: Change the failing test**

```js
test('the template version in the file matches what the example round uses', () => {
  const t = fs.readFileSync(path.join(FOUNDATION_ROOT, 'skills', 'story-principles', 'cold-viewer.md'), 'utf8')
  assert.match(t, /^Template version: 2$/m)
  assert.match(t, /"template": 2/)
  for (const id of ['R6', 'R40', 'R149', 'R2']) assert.match(t, new RegExp(`\\(${id}\\)`))
})
```

The stored fixtures `round-1.json` and `round-2.json` stay at template 1: old rounds keep the version they were scored with. If a critic CLI test now prints "round used template 1, the file is at 2", assert that line instead of removing it.

- [ ] **Step 2: Run it to see it fail**

Run: `npm test -- tools/critic/test/critic.test.mjs`
Expected: FAIL on "Template version: 2".

- [ ] **Step 3: Add the questions**

Under "Walk it", per beat: "Does the line say what the picture already says? (R40)" and "Do ending words ("to wrap up", "in conclusion") come before the last story beat? (R149)". Under "the whole cut": "In the first 10 seconds, is the picture the thumbnail promised on screen? (R6)" and "Does each part end on a pointer to the next? (R2)". Raise the version to 2 in the header and the example JSON, and in `docs/reference/critic-round.md`.

- [ ] **Step 4: Run it to see it pass**

Run: `npm test -- tools/critic/test/critic.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add skills/story-principles/cold-viewer.md docs/reference/critic-round.md tools/critic/test/critic.test.mjs
git commit -m "Add four cold-viewer questions from the creator rules; template 2"
```

### Task 6: A rough package at the idea pick (R1, R4)

**Status:** Built. `package` is required on `IdeaInput` in the types, but the report skips the card for old evidence that has none. The worktree needed a `scout/node_modules` symlink to the main checkout to run vitest (gitignored). Commit d6c80f2.

**Files:**
- Modify: `scout/src/idea/types.ts` (`IdeaInput`), `scout/src/idea/run.ts:46` (`checkIdea`), `scout/src/idea/report.ts`
- Modify: `commands/idea.md` (the `idea.json` example and the alternatives step)
- Test: `scout/tests/idea/run.test.ts`, `scout/tests/idea/report.test.ts`

**Interfaces:**
- Produces: `IdeaInput.package: { promise: string; title: string; thumbnail: string; outlierWhy: string; twist: string }`. It travels into `evidence.json` as `idea.package`, where the scorer reads it.

- [ ] **Step 1: Write the failing tests**

`run.test.ts`: "gather refuses an idea without its rough package". An idea input with no `package`, and one with `package.twist: ' '`, both throw `/rough package: promise, title, thumbnail, outlierWhy and twist/`. The existing idea fixtures gain a full `package` so the other tests still pass.

`report.test.ts`: "the report shows the rough package". The page contains a `Rough package` heading and the five values, escaped.

- [ ] **Step 2: Run them to see them fail**

Run: `npm --prefix scout test -- tests/idea/run.test.ts tests/idea/report.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `checkIdea`: throw `the idea needs a rough package: promise, title, thumbnail, outlierWhy and twist (see /yt:idea)` when any of the five is not `filled()`. Old `evidence.json` files are never re-checked, because `checkIdea` runs only in `gatherIdea`.
- `report.ts`: one card, "Rough package", next to Strong, Risk and Better.
- `idea.md`: the example gets
  ```json
  "package": {
    "promise": "One line a stranger reads: what they will see happen.",
    "title": "A rough title, under 60 characters",
    "thumbnail": "The picture in one line, from a moment that will be filmed",
    "outlierWhy": "Why the outlier this pitch leans on worked",
    "twist": "What we do differently"
  }
  ```
  with one bullet: an idea whose promise has no visible result is dropped (R1); final art waits for the cut and a real frame. The alternatives step says each alternative rewrites `idea.package` too.

- [ ] **Step 4: Run them to see them pass**

Run: `npm --prefix scout test -- tests/idea`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scout/src/idea scout/tests/idea commands/idea.md
git commit -m "Ask every idea for a rough package: promise, title, thumbnail, why the outlier worked, our twist"
```

---

## Tier 2: checks, as warnings

Every task here ends by adding its bracket to its line in `creator-rules.md`, and (for story rules) its id to `STORY_RULES`. Then `agents-brackets.test.mjs` must pass.

### Task 7: hook-phrase (R15)

**Status:** Built. Commit 49cc274.

**Files:**
- Modify: `tools/roughcut/lib/story.mjs`, `config/defaults.json`, `schema/video.schema.json`, `skills/story-principles/creator-rules.md`
- Test: `tools/roughcut/test/story.test.mjs`

**Interfaces:**
- Produces: `phraseHits(text: string, phrases: string[]): string[]` exported from `story.mjs`. It matches case-insensitive on word edges, with `'` and `’` alike (the same pattern as `stockRe` in `tools/packaging/lib/check.mjs`). Task 9 uses it.
- Produces: `analyzeStory` option `hookPhrases = []`.

- [ ] **Step 1: Write the failing tests**

```js
const withVoice = (n, voice) => { const c = good(); c.beats[n].voice = voice + ' ' + c.beats[n].voice; return c }

test('hook-phrase: throat-clearing in the first 20 s is a warning that names the phrase and the time', () => {
  const r = analyzeStory(withVoice(0, 'Welcome back.'))
  assert.equal(lvl(r, 'hook-phrase'), 'warn')
  assert.match(find(r, 'hook-phrase').detail, /"welcome back" at 0:00/)
  assert.deepEqual(find(r, 'hook-phrase').beats.map(b => b.n), [1])
})

test('hook-phrase: curly apostrophes and capitals still match; after 20 s it is quiet', () => {
  assert.equal(lvl(analyzeStory(withVoice(1, 'LET’S GET STARTED.')), 'hook-phrase'), 'warn')
  assert.ok(!rules(analyzeStory(withVoice(2, 'Welcome back.'))).includes('hook-phrase'))
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -- tools/roughcut/test/story.test.mjs`
Expected: FAIL (no `hook-phrase` finding).

- [ ] **Step 3: Implement**

- Config: `story.hookPhrases`: `welcome back`, `welcome to`, `hey guys`, `in this video`, `like and subscribe`, `don't forget to subscribe`, `let's get started`, `before we start`, `before we begin`. `story.thresholds.hookPhraseSec`: 20. Whys: "R15 (grade B): the first seconds show the thing, not throat-clearing. The audit's 'welcome', 'subscribe' and 'background' are cut to phrases, because single words fire on honest lines" and "R15: the window is the 0:20 opening AGENTS.md already holds".
- Schema: `story.properties.hookPhrases`, string array.
- Rule: for each beat with `start < T.hookPhraseSec`, one `warn` per beat: `"<phrase>" at <mmss(start)> in the opening; cut it and start on the result (R15)`.

- [ ] **Step 4: Run them to see them pass**

Run: `npm test -- tools/roughcut/test/story.test.mjs`
Expected: PASS, and "a good cut has no findings" still passes.

- [ ] **Step 5: Bracket, then commit**

Line R15 in Hook ends with `[yt cut story: hook-phrase]`. Add `hook-phrase` to `STORY_RULES`. Run `npm test -- tools/yt/test/agents-brackets.test.mjs`: PASS.

```bash
git add tools/roughcut/lib/story.mjs tools/roughcut/test/story.test.mjs config/defaults.json schema/video.schema.json skills/story-principles/creator-rules.md
git commit -m "Warn on throat-clearing phrases in the first 20 seconds"
```

### Task 8: promise-first (R6)

**Status:** Built. Commit db79a94.

**Files:** as Task 7.

Spec note: the spec says "keep the 20 s error", but `artifact-first` at 20 s is a `warn` in `story.mjs:283`. It stays a warn.

- [ ] **Step 1: Write the failing tests**

```js
const late = (sec) => ({ ...good(), beats: [clip({ label: 'pre', shows: 'process', dur: sec }), ...good().beats] })

test('promise-first: an artifact first seen between 10 and 20 s is a warning that names the time', () => {
  const r = analyzeStory(late(15))
  assert.equal(lvl(r, 'promise-first'), 'warn')
  assert.match(find(r, 'promise-first').detail, /0:15.*10 s/)
  assert.deepEqual(find(r, 'promise-first').beats.map(b => b.n), [2])
  assert.ok(!rules(r).includes('artifact-first'))
})

test('promise-first: past 20 s only artifact-first fires; a Short never gets it', () => {
  const r = analyzeStory(late(25))
  assert.ok(rules(r).includes('artifact-first') && !rules(r).includes('promise-first'))
  assert.ok(!rules(analyze(late(15), { ...config.story, thresholds: { ...config.story.thresholds, artifactFirstBy: 2 } })).includes('promise-first'))
})
```

- [ ] **Step 2: Run them to see them fail.** `npm test -- tools/roughcut/test/story.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement**

- Config: `story.thresholds.promiseFirstBy`: 10. Why: "R6 (grade B): the first 10 s show the picture the thumbnail promised. A warning only, until our replay curves back it".
- Rule, next to `artifact-first`: warn when `T.promiseFirstBy < firstArtifact.start <= T.artifactFirstBy`: `first artifact beat starts at <mmss>, the promise wanted by <promiseFirstBy> s (R6); move the working thing up`.

- [ ] **Step 4: Run them to see them pass.** Same command. Expected: PASS.

- [ ] **Step 5: Bracket** `[yt cut story: promise-first]` on R6 in Hook, id in `STORY_RULES`, run the bracket test, then commit: `git commit -m "Warn when the promised picture comes after 10 seconds"`.

### Task 9: ending-phrase (R149)

**Status:** Built. Commit 707eb0f.

**Files:** as Task 7.

**Interfaces:**
- Consumes: `phraseHits` from Task 7.

- [ ] **Step 1: Write the failing tests**

```js
test('ending-phrase: ending words before the last story beat are a warning with the time', () => {
  const r = analyzeStory(withVoice(1, 'To wrap up,'))
  assert.equal(lvl(r, 'ending-phrase'), 'warn')
  assert.match(find(r, 'ending-phrase').detail, /"to wrap up" at 0:10/)
})

test('ending-phrase: on the last story beat, or after it, it is quiet', () => {
  assert.ok(!rules(analyzeStory(withVoice(3, 'In conclusion,'))).includes('ending-phrase'))
})
```

The last story beat is the last beat with a `peak` in `PEAKS` or `shows: 'artifact'`. In `good()` that is beat 4 at 0:30.

- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.

- [ ] **Step 3: Implement**

- Config: `story.endingPhrases`: `to wrap up`, `in conclusion`, `to sum up`, `in summary`, `that's it for`, `that's all for`, `at the end of the day`. Why: "R149 (grade C, cheap and plainly right): ending words in the middle tell viewers to leave".
- Schema: `story.properties.endingPhrases`.
- Rule: for beats before the last story beat, one warn per beat: `"<phrase>" at <mmss> comes before the last story beat at <mmss>; save it for the end or cut it (R149)`.

- [ ] **Step 4: Run them to see them pass.** Expected: PASS.

- [ ] **Step 5: Bracket** `[yt cut story: ending-phrase]` on R149 in Script, id in `STORY_RULES`, bracket test, commit: `git commit -m "Warn on ending words before the last story beat"`.

### Task 10: long-sentence and reading-level (R21)

**Status:** Built. Commit ddcddf4.

**Files:** as Task 7.

How it measures: sentence length and long-word share (LIX), not a grade formula, because tech terms skew grades (the audit's R21 change). Sentences split like `status-line` does (`/(?<=[.!?])\s+/`), words counted with `spokenWords`. Sentences that run across beats are measured per beat.

- [ ] **Step 1: Write the failing tests**

```js
const dense = 'Orchestration frameworks coordinate asynchronous processes automatically. '.repeat(12).trim()

test('long-sentence: a sentence over 25 spoken words names its beat and length', () => {
  const r = analyzeStory(withVoice(1, 'So we ' + Array(26).fill('ran').join(' ') + '.'))
  assert.equal(lvl(r, 'long-sentence'), 'warn')
  assert.match(find(r, 'long-sentence').detail, /28 spoken words at 0:10.*25/)
})

test('reading-level: dense voice over 50 words warns with the score and up to 3 beats', () => {
  const c = good(); c.beats[0].voice = dense; c.beats[1].voice = dense
  const f = find(analyzeStory(c), 'reading-level')
  assert.equal(f.level, 'warn')
  assert.match(f.detail, /reading score \d+ .*wanted 45 or lower/)
  assert.ok(f.beats.length >= 1 && f.beats.length <= 3)
})

test('reading-level: quiet under 50 spoken words and on a cut with no voice', () => {
  const c = good(); c.beats.forEach(b => delete b.voice); c.beats[0].voice = dense.slice(0, 80)
  const r = analyzeStory(c)
  assert.ok(!rules(r).includes('reading-level'))
  assert.doesNotMatch(r.findings.map(f => f.detail).join(' '), /NaN/)
})
```

`good()` scores about 22 and stays quiet.

- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.

- [ ] **Step 3: Implement**

- Thresholds: `sentenceWordsMax` 25, `lixMax` 45, `readingMinWords` 50, `longWordLetters` 7. Whys cite R21 (grade B): short sentences for a non-native narrator; LIX = mean words per sentence plus the percent of written words with 7 or more letters; under 50 words a score is noise.
- `long-sentence`: one warn per beat with a sentence over `sentenceWordsMax`: `a sentence of <n> spoken words at <mmss>, wanted <max> or fewer (R21); split it`.
- `reading-level`: cut-level, skipped under `readingMinWords`: `reading score <lix> (<mean> words a sentence, <pct>% long words), wanted <lixMax> or lower (R21); start with the longest sentences in these beats`. `beats`: the 3 with the longest sentence.

- [ ] **Step 4: Run them to see them pass.** Expected: PASS.

- [ ] **Step 5: Bracket** `[yt cut story: long-sentence, reading-level]` on R21 in Script, ids in `STORY_RULES`, bracket test, commit: `git commit -m "Warn on long sentences and a hard reading score in the voice"`.

### Task 11: voice-stock (gap 9)

**Status:** Built. `story.mjs` imports `lineProblems` from the packaging check with no import cycle. Commit 05220b7.

**Files:**
- Modify: `tools/roughcut/lib/story.mjs`, `tools/roughcut/lib/story-inputs.mjs` (`analyzeCut`), `tools/storyboard/lib/timeline.mjs:96`, `config/defaults.json`, `schema/video.schema.json`, `creator-rules.md`
- Test: `tools/roughcut/test/story.test.mjs`

**Interfaces:**
- Consumes: `lineProblems(where, line, { vendors, privacy, stock })` from `tools/packaging/lib/check.mjs`.
- Produces: `storyOptions(config): object` exported from `story.mjs`: `{ ...config.story, stockPhrases }`, where `stockPhrases` is `config.packaging.stockPhrases` without `config.story.voiceStockSkip`. Both `analyzeStory` callers pass it.
- Produces: `analyzeStory` option `stockPhrases = []`.

- [ ] **Step 1: Write the failing tests**

```js
const full = (cut) => analyze(cut, storyOptions(config))

test('voice-stock: an em-dash or a stock phrase in a voice line is a warning at its time', () => {
  const r = full(withVoice(1, 'It was a journey \u2014 truly.'))
  const f = r.findings.filter(x => x.rule === 'voice-stock')
  assert.equal(f.length, 2)
  assert.ok(f.every(x => x.level === 'warn' && /at 0:10/.test(x.detail)))
})

test('voice-stock: "first try" is skipped on voice lines, and good() stays clean with the full options', () => {
  assert.deepEqual(full(good()).findings, [])
})
```

- [ ] **Step 2: Run them to see them fail.** Expected: FAIL (`storyOptions` not exported).

- [ ] **Step 3: Implement**

- Config: `story.voiceStockSkip`: `["first try"]`. Why: "gap 9: the packaging stock list on voice lines, minus phrases an honest narration says ('the first try failed')".
- Rule: per beat, `lineProblems('voice', b.voice, { vendors: [], privacy: [], stock: stockPhrases })`, one warn per problem: `<message> at <mmss>`.
- `analyzeCut` and `storyboard/lib/timeline.mjs` call `analyzeStory(raw, { ...storyOptions(config), starts, ... })`.

- [ ] **Step 4: Run them to see them pass**

Run: `npm test -- tools/roughcut/test/story.test.mjs tools/storyboard/test`
Expected: PASS.

- [ ] **Step 5: Bracket, commit**

The gap 9 line in Script gets `[yt cut story: voice-stock]`. Id in `STORY_RULES`. Bracket test. `git commit -m "Check voice lines for stock phrases and em-dashes"`.

Then run the full suite once for Tier 2 story work: `taskpolicy -c background env YT_TEST_JOBS=4 npm test`. Expected: all pass.

### Task 12: thumbnail-repeat (R10)

**Status:** Built. The candidates warning reads `thumbnail <k> has <pct>% of its words in title <t> (...)` so the plan's test regex matches. Commit 684793b.

**Files:**
- Modify: `tools/packaging/lib/check.mjs`, `tools/packaging/lib/candidates.mjs` (`checkCandidates`), `tools/packaging/lib/candidates-run.mjs` (`runCandidates`), `tools/packaging/packaging.mjs`, `config/defaults.json`, `schema/video.schema.json`, `creator-rules.md`
- Test: `tools/packaging/test/check.test.mjs`, `tools/packaging/test/candidates.test.mjs`

**Interfaces:**
- Produces: `thumbnailRepeat(words: string, title: string, genericWords: string[]): number` in `check.mjs`. It is the share of `foldTerms(words)` found in `foldTerms(title)`, 0 for no words.
- Produces: `packagingWarnings({ upload, config }): string[]` in `check.mjs`. The packaging CLI prints it next to `syntheticWarnings`. Task 13 adds to it.
- Produces: `checkCandidates(...)` returns `{ problems, stale, warnings: string[] }`. `runCandidates` passes `warnings` through, and `yt packaging candidates` prints each as `  warning: <w>`.

`checkPackaging` does not change. Its clean fixture repeats the title on purpose ('ONE PAGE'), and a problem there would fail.

- [ ] **Step 1: Write the failing tests**

```js
test('thumbnailRepeat: the share of thumbnail words already in the title', () => {
  const g = config.packaging.candidates.genericWords
  assert.equal(thumbnailRepeat('ONE PAGE', 'A timer from a one-page spec', g), 1)
  assert.equal(thumbnailRepeat('IT RANG', 'A timer from a one-page spec', g), 0)
  assert.equal(thumbnailRepeat('', 'A timer from a one-page spec', g), 0)
})

test('packagingWarnings: a thumbnail that repeats the title warns; a clean upload is quiet', () => {
  assert.match(packagingWarnings({ upload: { ...UPLOAD, thumbnailText: 'ONE PAGE' }, config }).join('\n'), /thumbnail: .*title.*R10/)
  assert.deepEqual(packagingWarnings({ upload: { ...UPLOAD, thumbnailText: 'IT RANG' }, config }), [])
})
```

In `candidates.test.mjs`: "the picked thumbnail repeating the picked title is a warning, never a problem". With `pick: { title: 1, thumbnail: 1, ... }` and thumbnail 1 words `'ONE PAGE'`, title 1 `'I gave an agent one page and walked away'`, `warnings` has one line matching `/thumbnail 1 .*title 1.*R10/` and `problems` is `[]`. The clean `good()` gives `warnings: []`.

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -- tools/packaging/test/check.test.mjs tools/packaging/test/candidates.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Config: `packaging.candidates.thumbnailRepeatShare`: 0.5. Why: "R10 (grade B): the thumbnail opens the gap and the title closes it; half the thumbnail's words already in the title is one message said twice". Add the key to the `packaging.candidates` schema (it has `additionalProperties: false`).
- Message: `thumbnail <k>: <pct>% of its words are in title <t> (<words>); let the picture say what the title does not (R10)`. In `packagingWarnings` the prefix is `thumbnail:` and the title is `upload.title`.

- [ ] **Step 4: Run them to see them pass**

Run: `npm test -- tools/packaging/test`
Expected: PASS, including "the candidates and rank numbers are in the defaults, each with a why".

- [ ] **Step 5: Bracket, commit**

R10 in Packaging gets `[yt packaging candidates, check]`. Bracket test. `git commit -m "Warn when the thumbnail words repeat the title"`.

### Task 13: Title style (R123)

**Status:** Built. Commit bcbf03b.

**Files:** as Task 12.

**Interfaces:**
- Produces: `titleStyleWarnings(where: string, title: string, candidatesConfig): string[]` in `check.mjs`. It is used in `checkCandidates` for every title (`where` = `title <k>`) and in `packagingWarnings` (`where` = `title`).

- [ ] **Step 1: Write the failing tests**

```js
test('titleStyleWarnings: all-caps words and an exclamation mark warn; short acronyms and allowed words do not', () => {
  const c = config.packaging.candidates
  assert.equal(titleStyleWarnings('title', 'My Agent Built a TIMER!', c).length, 2)
  assert.deepEqual(titleStyleWarnings('title', 'An AI agent writes HTML for an NES game', c), [])
})
```

Plus the clean candidates `good()` still gives `warnings: []`.

- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.

- [ ] **Step 3: Implement**

- Config under `packaging.candidates`: `capsMinLetters` 4 and `capsAllow` `["HTML", "JSON", "HTTP", "YAML"]`, both in the schema. Whys: "R123 (grade C, cheap): no shouting words; acronyms under 4 letters (AI, NES) are fine" and "R123: real names written in capitals".
- Messages: `<where>: "<WORD>" in capitals; write it in normal case (R123)` and `<where>: an exclamation mark; let the words carry it (R123)`.

- [ ] **Step 4: Run them to see them pass.** `npm test -- tools/packaging/test`. Expected: PASS.

- [ ] **Step 5: Bracket, commit.** R123 gets `[yt packaging candidates, check]`. `git commit -m "Warn on capitals and exclamation marks in titles"`.

### Task 14: Thumbnail at phone size (R12)

**Status:** Built. `phoneSizeWarnings` imports `notRead` from `tools/motion/check.mjs`. Commit 772e7cf.

**Files:**
- Modify: `tools/packaging/lib/check.mjs`, `tools/packaging/packaging.mjs` (the `check` path, after the 320x180 copy is written), `tools/roughcut/test/fixtures/fake-ocr.mjs`, `creator-rules.md`
- Test: `tools/packaging/test/check.test.mjs`, `tools/packaging/test/packaging.test.mjs`

**Interfaces:**
- Consumes: `notRead(texts, lines)` from `tools/motion/check.mjs` (it allows one letter slip in eight). The CLI's `thumbnailText(file, config)` returns `{ lines, problem }`.
- Produces: `phoneSizeWarnings(thumbnailText: string, small: { lines: string[] | null, problem: string | null }): string[]` in `check.mjs`.

The audit's R12 says about 168x94. The spec picks the 320x180 copy the check already writes, which is what a phone's list view shows. 320x180 it is.

- [ ] **Step 1: Write the failing tests**

```js
test('phoneSizeWarnings: words OCR cannot read at 320x180 warn; no OCR warns; no words is quiet', () => {
  assert.match(phoneSizeWarnings('IT RANG', { lines: ['IT'], problem: null })[0], /not read at phone size \(320x180\): RANG/)
  assert.deepEqual(phoneSizeWarnings('IT RANG', { lines: ['IT RANG'], problem: null }), [])
  assert.match(phoneSizeWarnings('IT RANG', { lines: null, problem: 'no OCR helper' })[0], /^thumbnail not read at phone size \(no OCR helper\)/)
  assert.deepEqual(phoneSizeWarnings('', { lines: null, problem: 'no OCR helper' }), [])
})
```

`packaging.test.mjs`: "yt packaging check warns when the phone-size thumbnail does not read back". `fake-ocr.mjs` prints `FAKE_OCR_SMALL_TEXT` for an image path containing `320x180` when that variable is set. With `FAKE_OCR_SMALL_TEXT: 'ONE'` and thumbnail text `ONE PAGE`, stdout matches `/warning: thumbnail words not read at phone size \(320x180\): PAGE/`. Without it there is no such line. Skip like the other CLI tests when ffmpeg is missing.

- [ ] **Step 2: Run them to see them fail.** `npm test -- tools/packaging/test`. Expected: FAIL.

- [ ] **Step 3: Implement**

- Split `thumbnailText` on whitespace. The warning names the words not read: `thumbnail words not read at phone size (320x180): <words>; make them bigger or fewer (R12)`.
- In the CLI, after the 320x180 file exists: `warnings.push(...phoneSizeWarnings(upload.thumbnailText ?? '', await thumbnailText(small, config)))`.

- [ ] **Step 4: Run them to see them pass.** Expected: PASS.

- [ ] **Step 5: Bracket, commit.** R12 in Packaging gets `[yt packaging check]`. `git commit -m "Warn when the thumbnail words don't read at phone size"`.

### Task 15: Our own outlier mark (R100)

**Status:** Built. The table header stays `breakout`; the last column prints `breakout`, `outlier` or `-`. Commit fd40324.

`rankOf` in `tools/measure/lib/rank.mjs` already gives each video's ratio to our own median at the same age, and marks a breakout at 5x. Only the audit's 3x flag is new.

**Files:**
- Modify: `tools/measure/lib/rank.mjs` (`rankOf`, `rankLines`, `rankTable`), `config/defaults.json` (`measure.rank`), `schema/video.schema.json` (`measure.rank`, `additionalProperties: false`), `creator-rules.md`
- Test: `tools/measure/test/rank.test.mjs`

**Interfaces:**
- Produces: a ranked `rankOf(...)` result gains `outlier: boolean`, true when `med > 0 && views >= rank.outlierX * med`.

- [ ] **Step 1: Write the failing test**

```js
test('3x our own median is an outlier, 5x is still the breakout', () => {
  const rows = [early(100), early(100), early(100)]
  const at3 = mine({ views: 300 }); const at29 = mine({ views: 290 })
  assert.deepEqual([rankOf(at3, [...rows, at3], rank).outlier, rankOf(at3, [...rows, at3], rank).breakout], [true, false])
  assert.equal(rankOf(at29, [...rows, at29], rank).outlier, false)
  assert.ok(rankLines(at3, rankOf(at3, [...rows, at3], rank), rank).some(l => /^outlier: 3x our own median at 7d \(R100\)/.test(l)))
  assert.match(rankTable([...rows, at3], rank).join('\n'), /outlier/)
})
```

- [ ] **Step 2: Run it to see it fail.** `npm test -- tools/measure/test/rank.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement**

- Config: `measure.rank.outlierX`: 3. Why: "R100 (grade C): 3x our own median at the same age is worth a note on why it worked; the median means little before about 10 videos".
- `rankLines`: when `outlier && !breakout`, add `outlier: <ratio>x our own median at <label> (R100); write down why it worked`. `rankTable`: the last column prints `breakout`, `outlier` or `-`.

- [ ] **Step 4: Run it to see it pass.** `npm test -- tools/measure/test tools/core/test/project.test.mjs`. Expected: PASS.

- [ ] **Step 5: Bracket, commit.** R100 in After publish gets `[yt measure rank]`. `git commit -m "Mark a video at 3x our own median as an outlier"`.

### Task 16: The preview beat (call 2: R91 and R142)

**Status:** Built. Commit a2683ab.

**Files:**
- Modify: `schema/cut.schema.json` (beat `preview`), `tools/roughcut/lib/honesty.mjs`, `config/defaults.json` (`honesty`), `AGENTS.md` ("The story"), `creator-rules.md`
- Test: `tools/roughcut/test/checks.test.mjs`

**Interfaces:**
- Consumes: `rawStarts(beats, fps)` and `beatFrames(span, fps)` from `tools/roughcut/lib/timeline.mjs`. The fps is the same one `rawPlacer` uses.

The preview is an exception to a hard rule (real chronology), so breaking its limits is an honesty problem like the others in `honesty()`. It is not a creator-advice warning.

- [ ] **Step 1: Write the failing tests**

```js
test('honesty: one preview of the end result, inside the first 20 s, 5 s at most, said in the voice', () => {
  const pv = (o) => beat({ label: 'Preview', preview: true, dur: 4, voice: 'This is the end result.', ...o })
  assert.deepEqual(honesty(cut([pv(), beat({ dur: 20 })]), { config }), [])
  assert.match(honesty(cut([pv({ voice: 'Here it runs.' })]), { config })[0], /^beat 1 "Preview" at 0:00\.0.*end result/)
  assert.match(honesty(cut([pv({ dur: 6 })]), { config })[0], /5 s at most/)
  assert.match(honesty(cut([beat({ dur: 18 }), pv()]), { config })[0], /first 20 s/)
  assert.match(honesty(cut([pv(), pv()]), { config }).join('\n'), /one preview/)
})

test('cut schema: preview is a boolean', () => {
  assert.deepEqual(validate('cut', cut([beat({ preview: true })])), [])
  assert.notDeepEqual(validate('cut', cut([beat({ preview: 'yes' })])), [])
})
```

- [ ] **Step 2: Run them to see them fail.** `npm test -- tools/roughcut/test/checks.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement**

- Schema: `"preview": { "type": "boolean", "description": "One short preview of the finished artifact in the opening, said plainly in the voice. yt cut honesty checks its place, length and words." }`.
- Config: `honesty.previewWords` `["end result", "ends up", "finished", "by the end", "at the end"]`, `honesty.previewBySec` 20, `honesty.previewMaxSec` 5, and `honesty.why` for each: "call of 2026-11-18 on R91 and R142: real footage, said honestly, never the order re-cut".
- Problems (with `where(i)` from `rawPlacer`): `a preview starts and ends inside the first <bySec> s (this one ends at <time>)`, `a preview lasts <maxSec> s at most (this one is <len> s)`, `a preview's voice says it is the end result (one of: <words>)`, `only one preview beat is allowed`.
- `AGENTS.md`, right after "Real chronology is kept. Do not reverse it for a better opening.": `- One exception: a single preview of the finished artifact, 5 s at most, inside the first 20 s, with the voice saying plainly it is the end result. Tag the beat \`preview: true\`. [yt cut honesty]`

- [ ] **Step 4: Run them to see them pass**

Run: `npm test -- tools/roughcut/test/checks.test.mjs tools/yt/test/agents-brackets.test.mjs`
Expected: PASS.

- [ ] **Step 5: Bracket, commit**

R91 in Hook gets `[yt cut honesty]`. Then run the full suite once for Tier 2: `taskpolicy -c background env YT_TEST_JOBS=4 npm test`. Expected: all pass.

```bash
git add schema/cut.schema.json tools/roughcut/lib/honesty.mjs tools/roughcut/test/checks.test.mjs config/defaults.json AGENTS.md skills/story-principles/creator-rules.md
git commit -m "Allow one short spoken preview of the end result in the opening"
```

---

## Tier 3: test before rule

### Task 17: hypotheses.md

**Status:** Built. 22 hypotheses. Commit 9b8cff2.

**Files:**
- Create: `workspace/features/creator-rules/hypotheses.md`
- Test: `tools/yt/test/creator-rules.test.mjs`

- [ ] **Step 1: Write the failing test**

```js
test('hypotheses.md holds every TEST cluster and every provisional number, each with a measure and a promote and drop rule', () => {
  // a hypothesis is a "## H<n>: ..." heading followed by lines starting "Cluster:", "Measure:", "Data:", "Promote if:", "Drop if:"
  for (const id of [44, 46, 49, 54, 69, 70, 72, 111, 121, 135, 145]) assert.match(text, new RegExp(`Cluster: R${id}\\b`))
  for (const k of ['promiseFirstBy', 'lixMax', 'sentenceWordsMax', 'thumbnailRepeatShare', 'outlierX', 'connectivesPer1000', 'Shorts']) assert.match(text, new RegExp(k))
  for (const h of hypotheses()) for (const f of ['Measure:', 'Data:', 'Promote if:', 'Drop if:']) assert.ok(h.includes(f), `${h.split('\n')[0]} lacks ${f}`)
})
```

- [ ] **Step 2: Run it to see it fail.** Expected: FAIL (ENOENT).

- [ ] **Step 3: Write the file.** One hypothesis per TEST cluster, then one per provisional number from Tasks 1 and 7 to 15, then the four Shorts numbers of 2026-11-17 (3 s, frame 0, 0.2 s, 0.25 s). Data names the source: `yt measure ledger` rows, `measure/<label>.json`, or the title test. "Promote if" says two of our videos agree and the owner says yes. The file opens with that rule.

- [ ] **Step 4: Run it to see it pass.** Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "Write the creator-rule hypotheses with what would promote or drop each"`.

### Task 18: The title test on outlier rows

**Status:** Built and run on the real rows: 444 unique titles from 51 searches. Commit abf183e.

**Files:**
- Create: `tools/outliers/lib/title-test.mjs`
- Modify: `tools/outliers/outliers.mjs` (new `titles` branch at line 189, and its usage line in the header comment)
- Create: `tools/outliers/test/title-test.test.mjs`
- Create (by running it): `workspace/features/creator-rules/title-test.md`

**Interfaces:**
- Produces: `titleFeatures(title: string): { chars: number, words: number, hasNumber: boolean, firstPerson: boolean, titleCase: boolean }`.
  - `hasNumber`: a digit.
  - `firstPerson`: `I`, `I'm`, `I've` (case-sensitive), or `my`, `me`, `we`, `our` (any case).
  - `titleCase`: every word of 4 or more letters starts with a capital, and the title is not all capitals.
- Produces: `titleTest(rows: { id, title, score }[]): { n, features: { [name]: { with: { n, median }, without: { n, median } } }, length: [{ bucket, n, median }] }`. Rows are deduped by `id`. Length buckets: up to 40, 41 to 60, over 60 characters.
- Produces: `renderTitleTest(result, { date, folders }): string`.
- CLI: `yt outliers titles <finder dir> <out.md>` reads every `<finder dir>/*/outliers.json`. Each is a list of rows with `id`, `title` and `score` (views over the channel's median).

- [ ] **Step 1: Write the failing tests**

```js
test('titleFeatures reads length, a number, first person and Title Case', () => {
  assert.deepEqual(titleFeatures('I Built 3 Games in 1 Hour'), { chars: 25, words: 7, hasNumber: true, firstPerson: true, titleCase: true })
  assert.deepEqual(titleFeatures('making a game with ai'), { chars: 21, words: 5, hasNumber: false, firstPerson: false, titleCase: false })
  assert.equal(titleFeatures('AI WROTE THIS GAME').titleCase, false)
})

test('titleTest dedupes by id and gives the median score with and without each feature', () => {
  const r = titleTest([{ id: 'a', title: 'I made 3 games', score: 10 }, { id: 'b', title: 'a game', score: 2 }, { id: 'a', title: 'I made 3 games', score: 10 }])
  assert.equal(r.n, 2)
  assert.deepEqual(r.features.hasNumber, { with: { n: 1, median: 10 }, without: { n: 1, median: 2 } })
})

test('the report says the rows are winners only and never names a channel', () => {
  const md = renderTitleTest(titleTest(ROWS), { date: '2026-11-18', folders: 2 })
  assert.match(md, /winners only/)
  assert.deepEqual(findEmDashes(md), [])
})
```

- [ ] **Step 2: Run them to see them fail.** `npm test -- tools/outliers/test/title-test.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement** the three functions and the CLI branch. The report holds counts and medians only, plus three caveats: winners only (every row is an outlier), one search per folder, and thumbnails are not stored.

- [ ] **Step 4: Run them to see them pass.** Expected: PASS.

- [ ] **Step 5: Run it on the real rows and commit**

The rows are gitignored and live only in the main checkout:

```bash
node tools/yt/yt.mjs outliers titles /Users/konstantintsoy/Desktop/web/youtube/video-editing/scout/data/finder workspace/features/creator-rules/title-test.md
git add tools/outliers workspace/features/creator-rules/title-test.md
git commit -m "Test title length, numbers, first person and Title Case against outlier scores"
```

Expected: about 51 folders read, a few hundred unique rows.

### Task 19: yt measure ledger

**Status:** Built. Commit 075414a.

**Files:**
- Create: `tools/measure/lib/ledger.mjs`, `tools/measure/test/ledger.test.mjs`
- Modify: `tools/measure/measure.mjs` (an `argv[0] === 'ledger'` branch in `measure()`, a usage line in the header comment), `commands/after-publish.md` (one step), `creator-rules.md`
- Test: `tools/measure/test/measure.test.mjs`

**Interfaces:**
- Produces: `packagingRow({ candidates, hookPick, readings }, { folder }): object`. `readings` is `{ '48h': reading | null, '7d': reading | null }`, the `measure/<label>.json` objects. The row:
  - `videoId`, `folder`, `title`: from the latest reading;
  - `titleAngle`: the angle of the candidate whose `text` equals the title, else null;
  - `thumbnailWords`: `candidates.thumbnails[pick.thumbnail - 1].words`, else null;
  - `hookFamily`: `hookPick.family`, else null;
  - `lengthSec`: the reading's `durationSec`;
  - `impressions`, `ctr`, `averageViewPercentage`: from the latest reading (7d over 48h), as `impressions.value` and `impressions.ctr`;
  - `views48h`, `views7d`;
  - `missing: string[]`: the files that were not there.
- Produces: `mergePackagingRow(text: string, row): string`, one JSON line per `videoId`. A rerun replaces the row.
- The name `ledgerRow` already exists in `rank.mjs`, hence `packagingRow`.

- [ ] **Step 1: Write the failing tests**

```js
const R48 = { videoId: 'abcdefghijk', title: 'I gave an agent one page and walked away', durationSec: 512, views: 300, impressions: { value: 4000, ctr: 0.05 }, averageViewPercentage: 41.2 }
const R7 = { ...R48, views: 1200, impressions: { value: 15000, ctr: 0.061 }, averageViewPercentage: 38.5 }

test('packagingRow joins the pick, the hook family and the readings', () => {
  const row = packagingRow({ candidates: CANDIDATES, hookPick: { family: 'mystery' }, readings: { '48h': R48, '7d': R7 } }, { folder: 'video' })
  assert.deepEqual(row, { videoId: 'abcdefghijk', folder: 'video', title: R48.title, titleAngle: 'result', thumbnailWords: 'IT RANG', hookFamily: 'mystery', lengthSec: 512, impressions: 15000, ctr: 0.061, averageViewPercentage: 38.5, views48h: 300, views7d: 1200, missing: [] })
})

test('only the 48 h reading and no hook pick: nulls and a missing list', () => {
  const row = packagingRow({ candidates: CANDIDATES, hookPick: null, readings: { '48h': R48, '7d': null } }, { folder: 'video' })
  assert.deepEqual([row.views7d, row.hookFamily, row.impressions], [null, null, 4000])
  assert.deepEqual(row.missing, ['hook/pick.json', 'measure/7d.json'])
})

test('mergePackagingRow keeps one line per video', () => {
  const once = mergePackagingRow('', { videoId: 'a', views7d: 1 })
  assert.equal(mergePackagingRow(once, { videoId: 'a', views7d: 2 }).trim().split('\n').length, 1)
})
```

`CANDIDATES` is the candidates shape with `pick: { title: 1, thumbnail: 1, ... }`, title 1 `{ text: R48.title, angle: 'result' }` and thumbnail 1 words `'IT RANG'`.

In `measure.test.mjs`: "yt measure ledger writes one row to packaging-ledger.jsonl and a rerun replaces it". Follow the test at line 230. Write `measure/48h.json` and `packaging/candidates.json` into the temp folder, run `yt measure ledger` twice, and expect one line in `<outputBase>/packaging-ledger.jsonl` and stdout matching `/missing: hook\/pick\.json/`. With no reading at all it exits 1 with `no measure/48h.json or measure/7d.json: run yt measure first`.

- [ ] **Step 2: Run them to see them fail.** `npm test -- tools/measure/test`. Expected: FAIL.

- [ ] **Step 3: Implement** `ledger.mjs` and the `ledger` branch. The branch only reads `packaging/candidates.json`, `hook/pick.json` and `measure/<label>.json`. `after-publish.md` gets a step after the 7 d reading: "Run `yt measure ledger`: one row per video for the creator-rule hypotheses."

- [ ] **Step 4: Run them to see them pass.** Expected: PASS.

- [ ] **Step 5: Bracket, commit.** R62 (the measure loop) in After publish gets `[yt measure ledger]`, if `ledger` is in the `yt measure` help text by now. `git commit -m "Add yt measure ledger: one packaging row per published video"`.

Then run the full suite once: `taskpolicy -c background env YT_TEST_JOBS=4 npm test`.

---

## Blocked

### Task 20: Shorts rules and checks

**Status:** not started, blocked on `feature/shorts`.

**Blocked until `feature/shorts` is merged to main.** Do not start before that. Then rebase this branch on main, and re-read `tools/roughcut/lib/short-lint.mjs`, its test, `commands/shorts.md` and `docs/how-to/make-shorts.md` as they are after the merge. The names below are provisional and follow whatever that code uses.

**Files (expected):**
- Modify: `skills/story-principles/creator-rules.md` (`## Shorts`: R28, R84, R95, R114, R118, R120, R134 in the Task 3 format)
- Modify: the Shorts doc or command (one step: "Read the Shorts section of creator-rules.md")
- Modify: `tools/roughcut/lib/short-lint.mjs`, `config/defaults.json` (`shorts`, with `shorts.why`)
- Test: `tools/roughcut/test/short-lint.test.mjs`, `tools/yt/test/creator-rules.test.mjs`

- [ ] **Step 1: Write the failing tests**
  - `creator-rules.test.mjs`: drop the `!e.topic.startsWith('shorts')` filter. The count becomes 86.
  - `short-lint.test.mjs`, one test each, all warnings:
    - the hook is visual and under 3 s (`hookSec` 3);
    - the title line is on frame 0;
    - motion starts by 0.2 s (`motionBySec` 0.2);
    - the voice starts by 0.25 s (`voiceBySec` 0.25).
  - Each is quiet on the clean Short fixture and names the timeline time.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** The whys cite R28 and the faceless measurement of 2026-11-17, marked provisional (one measurement on other channels).
- [ ] **Step 4: Run them to see them pass**, then the full suite under `taskpolicy -c background env YT_TEST_JOBS=4`.
- [ ] **Step 5: Brackets on the Shorts lines, bracket test, commit:** `git commit -m "Add the Shorts creator rules and four Shorts opening warnings"`.

---

## Self-review

- Spec coverage. Tier 0: items 1 and 2 are Task 1, item 3 is Task 2. Tier 1: the file and SKILL.md are Task 3, the stage steps, brief and channel are Task 4, the critic is Task 5, R1 and R4 are Task 6. Tier 2: R15 is Task 7, R6 is 8, R149 is 9, R21 is 10, gap 9 is 11, R10 is 12, R123 is 13, R12 is 14, R100 is 15. Call 2 is Task 16. Tier 3: hypotheses are Task 17, the title test is 18, the ledger is 19. Shorts is Task 20. Calls 3 (R34) and 4 (connectives) land as lines in Tasks 3 and 1.
- Deviations from the spec, on purpose:
  - `artifact-first` is a warn, not an error (Task 8).
  - The voice stock list skips "first try" (Task 11).
  - R100 adds only the 3x mark (Task 15).
  - `story.why` is new (Task 1).
  - R10 and R123 are warnings beside `checkPackaging`, not inside it (Task 12).
  - The preview limits are honesty problems, not warnings (Task 16).
  - The lane sentence goes in as a marked draft, per call 5, not as an empty field.
- Type consistency:
  - `phraseHits` (Task 7) is used in Task 9.
  - `storyOptions` (Task 11) is used by both `analyzeStory` callers.
  - `packagingWarnings` (Task 12) is extended in Task 13 and fed in Task 14.
  - `checkCandidates` returns `warnings` from Task 12 on.
  - `STORY_RULES` (Task 2) grows in Tasks 7 to 11.
