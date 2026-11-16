# Breakout Odds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put three breakout habits into the tools: a stranger test that gates the idea verdict, checked packaging candidates before recording, and each upload ranked against the channel's own long videos.

**Architecture:** Approach A from the spec. The stranger test is a new required part of the scorer's judge.json in the scout (TypeScript). The candidates are `packaging/candidates.json` in the video folder, checked by a new pure lib in tools/packaging that reuses the hook's fact-ref code, and enforced by `yt packaging candidates`, `yt rec preflight` and the final `yt packaging check`. The ranking is a shared ledger `<outputBase>/measure-ranks.jsonl` written by `yt measure`, with a pure rank lib and a `yt measure rank` table.

**Tech Stack:** scout: TypeScript, vitest, yaml. tools: Node 22 .mjs, node:test, ajv (JSON Schema).

**Spec:** `workspace/features/breakout-odds/spec.md`

## Global Constraints

- No em-dashes and no stock phrases in any text the tools print or write, in docs, in commands, or in commit messages.
- The vendor's product name and its instructions filename never appear in anything committed (code, comments, tests, docs, commit messages).
- Config numbers live in config files with a reason (`reason` in scout/config/idea.yaml, a `why` object in config/defaults.json). The owner approves every change to them.
- The only network reads are the existing read-only ones (scout recipes, `yt youtube stats`). Keys stay in the Keychain; none in files or command lines.
- Commands in commands/*.md change in the same commit as the code they describe.
- scout code: TypeScript with vitest, tests in scout/tests/idea/. Run from the worktree: `cd scout && npx vitest run <file>`. tools code: .mjs with node:test, tests in tools/<tool>/test/. Run from the worktree root: `npm test -- <file>` (the hermetic runner in tools/core/run-tests.mjs).
- A check never invents or fills in a number. A missing reading stays missing and says so.
- Only the owner picks. An agent records the owner's words in `pick`, never chooses.
- Commits: plain one-line messages, no attribution lines. Never push.

## Review Focus

1. A stranger `line` with plurals, capitals or hyphens ("APIs", "Terminal", "back-end api"): the jargon check folds case and plurals the same way the idea matching does, so "APIs" and "Terminal" fail; the word count counts space-separated words that hold a letter or digit, so "one-line" is one word. Test in Task 1.
2. Saved ideas scored before this feature (scored.json with no `judge.stranger`): `idea-compare` and the report still render and say "not tested", never crash; scoring that folder again refuses the old judge.json with a reason that says to run the scorer again. Tests in Tasks 1 and 2.
3. A hand-edited candidates.json: a `pick` index of 0 or past the end, a pick on a stale candidate, or two titles that differ only by case and punctuation. Each is a named problem, never a crash or a silent pass. Tests in Task 4.
4. The final title typed with curly quotes, a trailing space or different case from its candidate still counts as that candidate (same `flat` folding the packaging check already uses); a title that is really new fails with the fix. Test in Task 5.
5. Rank arithmetic edges: an earlier video with 0 views making the median 0, a reading whose `views` is null, a video with no `publishedAt`. None divides by zero, prints NaN or Infinity, or sets a breakout mark; each says why it is not ranked. Tests in Task 7.

---

### Task 1: Stranger test in judge parsing and the verdict (scout)

**Files:**
- Modify: `scout/src/idea/types.ts` (Judge gains `stranger`)
- Modify: `scout/src/idea/config.ts` (IdeaConfig.stranger, NEEDS_REASON)
- Modify: `scout/config/idea.yaml` (new `stranger` section)
- Modify: `scout/src/idea/signals.ts` (export the folding tokenizer)
- Modify: `scout/src/idea/score.ts` (readJudge, refProblem, verdictOf, strangerFail)
- Modify: `scout/src/idea/run.ts:171` (pass cfg to readJudge)
- Modify: `scout/src/idea/ledger.ts:72-76` (configVersion ignores `stranger`)
- Test: `scout/tests/idea/score.test.ts`, `scout/tests/idea/config.test.ts`, `scout/tests/idea/ledger.test.ts`, `scout/tests/idea/run.test.ts` (fixtures gain a valid `stranger`), `scout/tests/idea/report.test.ts` (fixture only)

**Interfaces:**
- Produces (types.ts):
  - `export type StrangerKey = 'oneLine' | 'familiar' | 'stake' | 'visual' | 'filmable'`
  - `export interface StrangerCheck { pass: boolean; why: string; refs: string[] }`
  - `export interface Stranger { line: string; checks: Record<StrangerKey, StrangerCheck> }`
  - `Judge` gains `stranger: Stranger`. In `ScoredIdea` read back from an old scored.json it may be absent, so readers in Task 2 treat `judge.stranger` as optional.
- Produces (score.ts):
  - `export const STRANGER_KEYS: StrangerKey[]` in the order oneLine, familiar, stake, visual, filmable
  - `export function readJudge(raw: unknown, cfg: IdeaConfig): Judge | string` (new required cfg)
  - `export function strangerFail(j: Judge): { key: StrangerKey; why: string } | null` (first failed check in STRANGER_KEYS order)
  - `verdictOf` signature unchanged
- Produces (config.ts): `IdeaConfig.stranger: { maxWords: number; jargon: string[]; reason: string }`
- Produces (signals.ts): `export function foldedWords(text: string): string[]` (the existing private `words`, renamed and exported: lowercase, split on non letters/digits, plurals folded by `stem`)

- [ ] **Step 1: Write the failing tests**

In score.test.ts, add a `stranger` object to the `judge()` fixture (all five checks `pass: true`, each with a `why` and refs `['o:abc']`, line `'Three AIs build the same game. One cheats.'`). Pass `cfg` to every `readJudge` call. New tests:

```ts
describe('stranger test', () => {
  it('refuses a judge.json without stranger, saying the scorer must run again', () => {
    const { stranger, ...old } = judge();
    expect(readJudge(old, cfg)).toMatch(/stranger is missing.*scorer/);
  });
  it('refuses a missing check, naming it', () => {
    // delete checks.visual
    expect(readJudge(withoutCheck('visual'), cfg)).toMatch(/stranger\.checks\.visual/);
  });
  it('refuses a check with no refs or no why', () => { /* familiar.refs = [] -> /stranger\.checks\.familiar/ */ });
  it('refuses a line over 12 words, with the count', () => {
    expect(readJudge(withLine('one two three four five six seven eight nine ten eleven twelve thirteen'), cfg)).toMatch(/13 words.*at most 12/);
  });
  it('counts a hyphenated word once', () => { /* a 12-word line with "one-line" in it is accepted */ });
  it('refuses jargon after folding case and plurals', () => {
    expect(readJudge(withLine('Two APIs fight in a Terminal'), cfg)).toMatch(/jargon.*"api"/);
    expect(readJudge(withLine('My terminal wins'), cfg)).toMatch(/"terminal"/);
  });
});
describe('refProblem', () => {
  it('names a stranger check ref that is not in the evidence', () => {
    // stranger.checks.stake.refs = ['o:nope'] -> /stranger\.stake ref "o:nope" is not in the evidence/
  });
});
describe('verdictOf', () => {
  it('a failed stranger check makes the verdict at best change, naming the first failed check and its why', () => {
    const v = verdictOf(90, failing('stake', 'nothing can go wrong'), cfg);
    expect(v).toEqual({ word: 'change', reason: 'fails the stranger test: stake: nothing can go wrong' });
    expect(verdictOf(40, failing('stake', 'x'), cfg).word).toBe('drop');
  });
  it('a broken channel rule still drops first', () => { /* rulesOk false + failed stranger -> word 'drop', reason names the rule */ });
  it('the stranger test does not change the total', () => { /* overall() of the same parts is equal with pass and fail */ });
});
```

In config.test.ts: `it('loads stranger: 12 words and the jargon list')` asserting `cfg.stranger.maxWords === 12` and the list equals `['api','cli','mcp','repo','sdk','llm','prompt','token','deploy','backend','frontend','framework','refactor','terminal']`; extend the existing "a number without its reason" test so a `stranger` without `reason` throws `/stranger has no reason/`.

In ledger.test.ts: `it('the stranger list does not change the config version')`: `configVersion({ ...c, stranger: { ...c.stranger, jargon: ['x'] } })` equals `configVersion(c)`.

In run.test.ts and report.test.ts: add the same valid `stranger` to the `judge` fixtures; add to run.test.ts `it('refuses an old judge.json without stranger and writes nothing')` expecting `scoreIdea(...)` to match `/^judge\.json: stranger is missing/` and no report.html.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd scout && npx vitest run tests/idea/score.test.ts tests/idea/config.test.ts tests/idea/ledger.test.ts tests/idea/run.test.ts`
Expected: FAIL, the stranger tests fail (readJudge accepts files without `stranger`, no `stranger` in config).

- [ ] **Step 3: Add the config section to `scout/config/idea.yaml` and `IdeaConfig`**

```yaml
stranger:
  maxWords: 12
  jargon: [api, cli, mcp, repo, sdk, llm, prompt, token, deploy, backend, frontend, framework, refactor, terminal]
  reason: "the stranger line is the idea for someone who has never opened a terminal: at most 12 words and none of these. Owner approved 2026-11-16"
```

Add `'stranger'` to NEEDS_REASON. In ledger.ts `numbers()`, also drop the key `stranger` (it gates the verdict, it changes no number a forecast row stores).

- [ ] **Step 4: Implement the stranger parts of score.ts**

`readJudge(raw, cfg)`: after the existing checks, refuse with these reasons, in this order:
- no `stranger` object: `stranger is missing: this judge.json was written before the stranger test; have the scorer write it again (see /yt:idea)`
- `line` not text: `stranger.line is missing`
- each key in STRANGER_KEYS without boolean `pass`, text `why` and at least one non-empty ref: `stranger.checks.<key> needs pass true or false, a why, and at least one ref`
- word count over `cfg.stranger.maxWords`: `stranger.line has <n> words; at most <max>` (count = whitespace-split tokens containing a letter or digit)
- jargon: fold `line` with `foldedWords`, fold each jargon word with `stem`; first hit gives `stranger.line uses jargon a stranger does not know: "<word>"`

`refProblem`: after the three parts, check each stranger check's refs with the same `known` set; message `stranger.<key> ref "<ref>" is not in the evidence: <REF_HELP>`.

`verdictOf`: after the feasibility gate and before the score thresholds, `const s = strangerFail(j)`; when set, `word = total < cfg.verdict.change ? 'drop' : 'change'`, reason `fails the stranger test: <key>: <why>`.

run.ts: `readJudge(raw, cfg)`.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd scout && npx vitest run tests/idea && npm run check-types`
Expected: all idea tests PASS; `tsc --noEmit` prints nothing.

- [ ] **Step 6: Commit**

```bash
git add scout/src/idea scout/config/idea.yaml scout/tests/idea
git commit -m "Idea score: the scorer's stranger test, refused when missing, and a failed check caps the verdict at change"
```

---

### Task 2: Stranger test on the report, the compare page and /yt:idea

**Files:**
- Modify: `scout/src/idea/report.ts` (`details()` gains a stranger card; `renderCompare` cards show the line)
- Modify: `scout/src/index.ts:150` (the printed summary leads with the line)
- Modify: `commands/idea.md` (scorer brief, summary)
- Modify: `docs/how-to/find-an-idea.md` (the stranger test, the verdict gate)
- Test: `scout/tests/idea/report.test.ts`

**Interfaces:**
- Consumes: `Stranger`, `StrangerKey`, `STRANGER_KEYS` from Task 1. `judge.stranger` may be absent in an old scored.json.
- Produces: `export const STRANGER_LABELS: Record<StrangerKey, string>` in report.ts: oneLine "Gets it from one line", familiar "Leans on something people know", stake "Something to win or lose", visual "The payoff can be seen", filmable "Can be filmed for real".

- [ ] **Step 1: Write the failing tests** (report.test.ts)

- `it('shows the stranger line and the five checks with pass or fail and why')`: renderReport output contains the line, each STRANGER_LABELS value, and the why of a failed check next to "fails".
- `it('an idea scored before the stranger test says not tested, and does not crash')`: judge without `stranger`; output matches `/Not tested: scored before the stranger test/`, and has no "undefined".
- `it('the compare page shows each idea\'s stranger line, or that it was not tested')`.
- The existing "has no em-dash, NaN or undefined" test runs over a report with a failed stranger check too.

- [ ] **Step 2: Run to verify they fail**

Run: `cd scout && npx vitest run tests/idea/report.test.ts`
Expected: FAIL on the three new tests.

- [ ] **Step 3: Implement the card and the compare line in report.ts**

A `stranger(s: ScoredIdea): string` card placed first in `details()` output, heading "Stranger test", the line as the card's lead, then a `kv` row per check (label, `passes`/`fails`, why). In `renderCompare` add `<div class="meta">"<line>"</div>` under the `<h3>`, or `no stranger line: scored before the test`. All text through `esc`.

index.ts `--idea-score` output: print `"<line>"` on its own line before the verdict line when present.

- [ ] **Step 4: Update commands/idea.md and docs/how-to/find-an-idea.md**

commands/idea.md, "Score one idea": add `stranger` to the judge.json example (the spec's shape) and a bullet per check with the spec's wording: `line` at most 12 words, none of `stranger.jargon` in idea.yaml; `familiar` cites an `o:` or `q:` ref; `filmable` cites `effortDays` or `channel.md`; any failed check makes the verdict at best "change". Add that an old judge.json without `stranger` is refused and the scorer writes it again. In both summaries (scout step 5, owner's idea step 5) the stranger line comes first.

find-an-idea.md: a short "Stranger test" section after the parts list: what the five checks mean, that it is a gate and not a weighted part, and the 12-word and jargon rules with where the list lives.

- [ ] **Step 5: Run the tests**

Run: `cd scout && npx vitest run tests/idea && npm run check-types`
Expected: PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add scout/src/idea/report.ts scout/src/index.ts scout/tests/idea/report.test.ts commands/idea.md docs/how-to/find-an-idea.md
git commit -m "Idea report and compare page show the stranger line and its checks; /yt:idea briefs the scorer on it"
```

---

### Task 3: Config, schema and yt init for candidates and ranking

**Files:**
- Modify: `config/defaults.json` (`packaging.candidates`, `measure.rank`)
- Modify: `schema/video.schema.json` (top-level `format`, `candidatesRequired`; `packaging.candidates`; `measure.rank`)
- Create: `schema/packaging-candidates.schema.json`
- Modify: `tools/core/lib/validate.mjs:21` (FILES gains `'packaging-candidates': 'packaging/candidates.json'`)
- Modify: `tools/init/lib/scaffold.mjs:39` (video.json gets `candidatesRequired: true`)
- Test: `tools/core/test/project.test.mjs`, `tools/init/test/scaffold.test.mjs`

**Interfaces:**
- Produces (merged config):
  - `config.packaging.candidates = { titles: 10, thumbnails: 3, sameShare: 0.7, thumbnailWordsMax: 5, genericWords: [...], why: {...} }`. `genericWords` is a copy of `genericWords.words` in scout/config/idea.yaml (Task 4 pins the two).
  - `config.measure.rank = { breakoutX: 5, minOwn: 3, shortMaxSec: 180, checkpointDays: 365, why: {...} }`
  - `config.format` (optional, video.json only) and `config.candidatesRequired` (optional boolean, video.json only; never in defaults).
- Produces: `validate('packaging-candidates', doc)` returning messages prefixed `packaging/candidates.json:`.

Each `why` entry, one plain sentence: titles (10 titles decided before recording let the angles compete, from the 2026-11-16 research), thumbnails (3 picture ideas, each from a real moment), sameShare (two titles sharing 70% of their words that matter are one title said twice), thumbnailWordsMax (a thumbnail reads at a glance: 0 to 5 words), genericWords (copy of the idea score's list; a test keeps them equal), breakoutX (the playbook's checkpoint rule: 5x the channel's own median at the same age), minOwn (under 3 earlier long videos a median is noise), shortMaxSec (Shorts are 3 minutes or less and measured apart), checkpointDays (12 months of tries with no breakout says change the format, not the rate).

- [ ] **Step 1: Write the failing tests**

project.test.mjs:
- `test('format is a short lowercase slug with dashes, 2 to 40 characters')`: `validate('video', { slug:'v', title:'T', pitch:{id:'p'}, format:'ai-builds-breaks' })` is `[]`; `'A'`, `'Has Space'`, `'x'`, 41 chars, `'-lead'` each give an error naming `/format`.
- `test('candidatesRequired is a boolean in video.json and never in the defaults')`: `'yes'` fails; `loadConfig(null).config.candidatesRequired` is `undefined`.
- `test('the candidates and rank numbers are in the defaults, each with a why')`: values as above; every key except `why` and `genericWords` has a `why` entry.
- `test('the candidates schema refuses a title without text and a pick with index 0')`: `validate('packaging-candidates', ...)`.

scaffold.test.mjs: `test('a new video.json requires candidates')`: the planned video.json parses with `candidatesRequired: true` and validates.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -- tools/core/test/project.test.mjs tools/init/test/scaffold.test.mjs`
Expected: FAIL (`format` and `candidatesRequired` are unknown properties; no packaging-candidates schema).

- [ ] **Step 3: Add the schema entries and defaults**

video.schema.json top level: `"format": {"type":"string","minLength":2,"maxLength":40,"pattern":"^[a-z0-9]+(-[a-z0-9]+)*$"}`, `"candidatesRequired": {"type":"boolean"}`. Under `packaging.properties`: `candidates` object, `additionalProperties: false`, integers `titles` (1 to 50), `thumbnails` (1 to 20), `thumbnailWordsMax` (0 to 10), number `sameShare` (exclusiveMinimum 0, maximum 1), `genericWords` string array, `why` object. Under `measure.properties`: `rank` object with `breakoutX` (exclusiveMinimum 1, max 100), `minOwn` (integer 1 to 50), `shortMaxSec` (0 to 600), `checkpointDays` (integer 30 to 3650), `why` object.

packaging-candidates.schema.json, `additionalProperties: false` at every level:
- `titles`: array of `{ text: string minLength 1, angle: string minLength 1, facts: string[] }`, all required
- `thumbnails`: array of `{ idea: string minLength 1, moment: string minLength 1, words: string }`, all required
- `pick`: `null` or `{ title: integer >= 1, thumbnail: integer >= 1, words: string minLength 1, date: "^\\d{4}-\\d{2}-\\d{2}$" }`, all required
- required: `titles`, `thumbnails`, `pick`

Counts are not in the schema; they come from config (Task 4). Indexes in `pick` are 1-based, the numbers `yt packaging candidates` prints.

- [ ] **Step 4: scaffold.mjs writes `candidatesRequired: true`** in the `video` object.

- [ ] **Step 5: Run the tests**

Run: `npm test -- tools/core/test/project.test.mjs tools/init/test/scaffold.test.mjs tools/core/test/foundation.test.mjs`
Expected: `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add config/defaults.json schema tools/core/lib/validate.mjs tools/init/lib/scaffold.mjs tools/core/test/project.test.mjs tools/init/test/scaffold.test.mjs
git commit -m "Config and schema for packaging candidates and the rank, a format slug, and yt init marks new folders as needing candidates"
```

---

### Task 4: Candidates check lib, sharing the hook's fact refs

**Files:**
- Create: `tools/hook/lib/refs.mjs` (the hook CLI's loaders, moved out so packaging can use them)
- Modify: `tools/hook/hook.mjs` (use refs.mjs; behavior and messages unchanged)
- Create: `tools/packaging/lib/fold.mjs` (copy of the idea score's word folding)
- Create: `tools/packaging/lib/candidates.mjs` (pure checks)
- Modify: `tools/packaging/lib/check.mjs` (export `lineProblems` and a `shownRules(config, local, privacy)` helper)
- Create: `tools/packaging/test/fixtures/fold-cases.json`
- Test: `tools/packaging/test/candidates.test.mjs`, `tools/packaging/test/fold.test.mjs`, `scout/tests/idea/fold-parity.test.ts`, existing `tools/hook/test/*.test.mjs`

**Interfaces:**
- Consumes: `factProblems(candidate, { evidenceRefs, outlierIds, momentIds, mode })` and `pitchRefs(pitch)` from tools/hook/lib/score.mjs, unchanged. `validate('packaging-candidates', doc)` and `config.packaging.candidates` from Task 3.
- Produces (refs.mjs), each throwing `Error` with the message the hook CLI prints today:
  - `readMomentIds(root, { required }) -> Set<string> | null`
  - `readOutliers(root) -> object[]`, `readTags(root) -> object[]`
  - `readPitch(config, fixture) -> object`
  - `factRefs({ root, config, fixture, momentsRequired }) -> { evidenceRefs: Set, outlierIds: Set, momentIds: Set | null }`
- Produces (fold.mjs): `stem(w) -> string`, `foldTerms(text, genericWords) -> string[]` (same rules as `ideaTerms`: 3+ letters, the same STOP list, plurals folded, generic words dropped, each once)
- Produces (check.mjs): `export function lineProblems(where, line, rules) -> {where, message}[]` (already exists, now exported); `export function shownRules(config, local, privacy) -> rules` (the vendors list empty under the owner's model-name exception, as `checkPackaging` does now; refactor `checkPackaging` to use it).
- Produces (candidates.mjs):
  - `sameShare(a: string[], b: string[]) -> number`: shared terms over the smaller set's size; `0` when either has fewer than 2 terms.
  - `checkCandidates(doc, { config, local, privacy, refs, mode }) -> { problems: string[], stale: { titles: Set<number>, thumbnails: Set<number> } }`. `mode` is `'before'` or `'after'`; indexes are 1-based. Problems name `title <n>` or `thumbnail <n>`.

- [ ] **Step 1: Write the failing tests**

fold-cases.json: about 8 `{ "text": ..., "terms": [...] }` cases taken from real idea titles, covering plurals ("worlds"), "ies", generic words ("AI agents build"), stop words, punctuation and digits.

fold.test.mjs:
- `test('foldTerms gives the pinned terms for every case')` over fold-cases.json with `config.packaging.candidates.genericWords`.
- `test('the generic words are the same as the idea score\'s')`: read `scout/config/idea.yaml`, take the `words: [...]` line under `genericWords` with a regex, compare to the defaults list.

scout/tests/idea/fold-parity.test.ts: `it('ideaTerms gives the same pinned terms as the packaging copy')` reading `../../../tools/packaging/test/fixtures/fold-cases.json` and comparing `ideaTerms(text, cfg)`.

candidates.test.mjs (pure, `loadConfig(null)` config, refs built by hand: `evidenceRefs: new Set(['sample'])`, `outlierIds: new Set(['sample01'])`, `momentIds: null` or `new Set(['m-ring'])`). A `good()` doc: 10 distinct titles under 60 characters, 3 thumbnails with `planned:` moments, `pick: null`.
- `test('a good set passes with no problems')`
- `test('fewer than 10 titles or 3 thumbnails fails with the count')`; `test('11 titles pass: a title may be added later')`
- `test('a title over the limit, with an em-dash, a stock phrase or a vendor name fails, naming the title number')`
- `test('a fact ref that points at nothing fails through the hook\'s own check')`: `facts: ['o:nope']` gives a problem containing `title 2` and `is not in`.
- `test('two titles sharing 70% of their words fail, naming the pair')`; `test('titles differing only by case and punctuation are the same title')`; `test('titles of one word that matters are never compared')`
- `test('a thumbnail moment must be planned: or moment:')` (`o:sample01` fails); `test('thumbnail words over 5 fail')`; `test('two thumbnails with the same idea and moment are the same idea twice')`
- `test('after recording a planned: ref marks its candidate stale, kept and not a problem')`: mode `'after'`, momentIds set; title 3 with `planned:x` is in `stale.titles`, no problem for it.
- `test('a pick with index 0, past the end, without words or with a bad date fails')`
- `test('a pick on a stale title or thumbnail fails and says to ask the owner again')`
- `test('a doc that fails the schema returns the schema messages')`

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -- tools/packaging/test/candidates.test.mjs tools/packaging/test/fold.test.mjs` and `cd scout && npx vitest run tests/idea/fold-parity.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Move the hook loaders into tools/hook/lib/refs.mjs**

Move `readJson`, `loadMoments`, `loadPitch`, `loadRows`, `loadOutliers`, `loadTags` out of hook.mjs, throwing instead of calling `fail`. hook.mjs wraps each call in `try { ... } catch (e) { fail(e.message) }`. Keep every message word for word.

Run: `npm test -- tools/hook/test`
Expected: `# fail 0` (the hook tests are the proof nothing changed).

- [ ] **Step 4: Implement fold.mjs, the check.mjs exports, and candidates.mjs**

`checkCandidates` order: schema, counts (from `config.packaging.candidates`), each title (empty text, `title.length > config.packaging.titleMax`, `lineProblems` with `shownRules`, `factProblems({ id: 'title <n>', facts: facts.map(ref => ({ text: t.text, ref })) }, { ...refs, mode: 'score' })`), title pairs by `sameShare(foldTerms(a), foldTerms(b)) >= sameShare` (message `titles <i> and <j> share <pct>% of their words: one title said twice; change one`), each thumbnail (moment kind, the moment ref through `factProblems`, `words` word count over `thumbnailWordsMax`, `lineProblems` on `words`), thumbnail pairs whose `foldTerms(idea)` and `foldTerms(moment)` are both equal as sets (`thumbnails <i> and <j> are the same idea twice`), then in `'after'` mode staleness (any `planned:` ref), then the pick. In `'after'` mode `refs.momentIds` must be a Set; the caller guarantees it.

- [ ] **Step 5: Run the tests**

Run: `npm test -- tools/packaging/test tools/hook/test` and `cd scout && npx vitest run tests/idea/fold-parity.test.ts`
Expected: `# fail 0`; vitest PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/hook tools/packaging scout/tests/idea/fold-parity.test.ts
git commit -m "Packaging candidates check: 10 titles and 3 thumbnail ideas, near-duplicates, the hook's fact refs shared, stale after recording"
```

---

### Task 5: `yt packaging candidates` and the final check's title rule

**Files:**
- Create: `tools/packaging/lib/candidates-run.mjs` (reads the files, runs the check; used by the CLI, the final check and rec preflight)
- Modify: `tools/packaging/packaging.mjs` (new `candidates` command; `check` adds the title rule)
- Modify: `tools/packaging/lib/candidates.mjs` (`finalCandidateCheck`)
- Test: `tools/packaging/test/candidates-cli.test.mjs`, `tools/packaging/test/candidates.test.mjs`, `tools/packaging/test/packaging.test.mjs`

**Interfaces:**
- Consumes: `checkCandidates`, `factRefs`, `privacyWords` (check.mjs), `validate`.
- Produces:
  - `runCandidates({ root, config, fixture, mode }) -> { file, missing: boolean, required: boolean, doc: object | null, problems: string[], stale }`. `required` is `config.candidatesRequired === true`. A ref-loading error (no pitch, broken moments file) is one problem, never a throw. `mode: 'after'` with no moments/moments.json is the problem `no moments/moments.json yet; run /yt:moments first`.
  - `finalCandidateCheck({ upload, doc, stale, required }) -> { problems: {where, message}[], warnings: string[] }`
  - CLI: `yt packaging candidates [--after] [--fixture <pitch.json>]`

- [ ] **Step 1: Write the failing tests**

candidates.test.mjs (pure):
- `test('the final title must be one of the candidate titles')`: an upload title not in the list gives `{ where: 'title', message: /not one of the candidate titles.*packaging\/candidates.json/ }`.
- `test('a title that differs only by curly quotes, spacing or case still counts')`.
- `test('a stale candidate title fails at the final check')`.
- `test('thumbnail text that is none of the candidates\' words is a warning, not a problem')`.
- `test('an old folder without candidates.json gets a warning, a new one a problem')`: `doc: null, required: false` gives one warning naming the old folder; `required: true` gives a problem.

candidates-cli.test.mjs, on the hook's `sampleCopy()` (tools/hook/test/helpers.mjs) with `packaging/candidates.json` written per test and `--fixture fixtures/pitch.json`; refs `evidence:sample`, `o:sample01`, `planned:...`, `moment:m-ring`:
- `test('prints all 10 titles and 3 thumbnail ideas in full, numbered, and exits 0')`: stdout holds every title text and every thumbnail idea, and `pick: none yet`.
- `test('a problem is printed and exits 1')`.
- `test('no candidates file exits 1 and names /yt:candidates')`.
- `test('--after without moments exits 1 and names /yt:moments')`.
- `test('--after marks a planned title stale and keeps it in the file')`: copy tools/hook/test/fixtures/moments.json into moments/; stdout marks that title `(stale)`; the file on disk is unchanged.

packaging.test.mjs (the existing `folder()` helper):
- `test('yt packaging check fails when the title is not a candidate, in a folder that requires candidates')`
- `test('yt packaging check warns, not fails, in an old folder without candidates.json')`: the existing passing cases keep passing with that warning.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -- tools/packaging/test`
Expected: FAIL on the new tests; `yt packaging candidates` prints the usage.

- [ ] **Step 3: Implement `finalCandidateCheck` and `runCandidates`**

Title match uses the same `flat` folding as check.mjs (move `flat` to an export there, do not copy it). A missing doc in a required folder is the problem `no packaging/candidates.json; the title must come from it (/yt:candidates)`. In an old folder every candidates problem becomes a warning.

- [ ] **Step 4: Add the `candidates` command and the final check rule to packaging.mjs**

`candidates`: parse `--after`, `--fixture`; refuse unknown options; `runCandidates` with mode `after` or `before`; print `yt packaging candidates: packaging/candidates.json`, then `titles:` with `  <n>. <text>  (angle: <angle>; facts: <refs or none>)` and ` (stale)` when stale, then `thumbnails:` with `  <n>. <idea>  (moment: <ref>; words: "<words>")`, then `pick: title <t>, thumbnail <h> ("<owner's words>", <date>)` or `pick: none yet; the owner picks`, then each problem; exit 1 on any problem, else `passed`. Never writes the file.

`check`: run `runCandidates` with mode `after` when `moments/moments.json` exists, else `before`, then `finalCandidateCheck`; its problems join `problems`, its warnings join `warnings`. Update the header comment and USAGE.

- [ ] **Step 5: Run the tests**

Run: `npm test -- tools/packaging/test tools/hook/test`
Expected: `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add tools/packaging
git commit -m "yt packaging candidates prints and checks the set, --after marks stale ones; the final check wants a candidate title"
```

---

### Task 6: /yt:candidates, the preflight line, and the command pointers

**Files:**
- Create: `commands/candidates.md`
- Modify: `commands/hook.md` (next step after the pick), `commands/start.md` (what comes next; the format slug), `commands/record-prep.md` (names the check), `commands/packaging.md` (title and thumbnail come from the candidates)
- Modify: `tools/rec/lib/preflight.mjs` (optional `d.candidates` check; `preflightLines`)
- Modify: `tools/rec/rec.mjs:137-160` (wire `candidates`, print with `preflightLines`)
- Modify: `tools/packaging/lib/candidates-run.mjs` (`candidatesPreflight`)
- Create: `docs/how-to/write-packaging-candidates.md`; Modify: `docs/how-to/test-a-hook.md` (one line pointing at it)
- Test: `tools/rec/test/preflight.test.mjs`, `tools/packaging/test/candidates.test.mjs`, `tools/yt/test/skills.test.mjs:77`

**Interfaces:**
- Consumes: `runCandidates` from Task 5.
- Produces:
  - `candidatesPreflight(run) -> { ok: boolean, warn: boolean, detail: string }` where `run` is a `runCandidates` result. Required folder: missing, any problem, or `pick === null` gives `ok: false` with the reason (`no pick: the owner picks a title and a thumbnail (/yt:candidates)`). Old folder: the same cases give `ok: true, warn: true` with the reason.
  - preflight `d.candidates?: () => { ok, warn, detail }`; check name `packaging candidates checked and picked`, placed after the wall check. Results carry `warn: true` when set.
  - `preflightLines(results) -> string[]`: each line starts `ok  `, `warn` or `FAIL`, then the closing `preflight: all clear` or `preflight: <n> failed. Fix these before going on camera.` (warnings do not count as failed).

- [ ] **Step 1: Write the failing tests**

preflight.test.mjs:
- `test('preflight: candidates missing or unpicked in a new folder is a FAIL with the reason')`
- `test('preflight: an old folder without candidates gets a warn line and stays all clear')`: `preflightLines` has a line starting `warn` and ends `preflight: all clear`.
- the existing order test stays as it is (no `d.candidates` in `good()`).

candidates.test.mjs: `test('candidatesPreflight: required and missing, problem, no pick fail; old folders warn')`.

skills.test.mjs line 77: add `'candidates'` to the required command list.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -- tools/rec/test/preflight.test.mjs tools/packaging/test/candidates.test.mjs tools/yt/test/skills.test.mjs`
Expected: FAIL (no candidates check, no commands/candidates.md).

- [ ] **Step 3: Implement the preflight check, `preflightLines` and the rec.mjs wiring**

rec.mjs passes `candidates: () => candidatesPreflight(runCandidates({ root, config, fixture: null, mode: 'before' }))` and prints `preflightLines(results)`.

- [ ] **Step 4: Write commands/candidates.md and update the other commands and docs**

commands/candidates.md frontmatter like commands/hook.md (`name: candidates`, a one-line `description`, `disable-model-invocation: true`). Steps: needs the owner's hook pick (`hook/pick.json`), else say the next step is `/yt:hook` and stop; draft `packaging/candidates.json` (shape and rules from spec section 2: 10 titles with angle and facts, 3 thumbnails with idea, a `planned:` or `moment:` moment, 0 to 5 words; refs as in /yt:hook; never invent a fact); run `yt packaging candidates --fixture <pitch.json if the pitch came from a file>` and fix every problem without inventing a ref; show the owner all 13 in full in the chat, never ids alone; write the owner's choice into `pick` with their words and the date, never choose; run the check again. After `yt moments`, re-point `planned:` refs at `moment:` ids where a moment really shows it and run `yt packaging candidates --after`; a stale one stays in the file.

hook.md: after the pick (Score mode step 7) "The next step is `/yt:candidates`." start.md step 6: next steps are `/yt:hook`, then `/yt:candidates`; add a step that proposes a `format` slug and writes it to video.json only on the owner's yes. record-prep.md: a step before the commands: `yt packaging candidates` passes and has the owner's pick; `yt rec preflight` fails without it. packaging.md steps 1 and 2: the title is one of the candidates (a new one goes into candidates.json first and must pass the check); the thumbnail words come from the picked thumbnail.

write-packaging-candidates.md: the file, the checks, the pick, `--after`, and what the final check and preflight enforce, citing the code paths.

- [ ] **Step 5: Run the tests**

Run: `npm test -- tools/rec/test tools/packaging/test tools/yt/test/skills.test.mjs tools/doctor/test/outward.test.mjs`
Expected: `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add commands docs/how-to tools/rec tools/packaging tools/yt/test/skills.test.mjs
git commit -m "/yt:candidates after the hook pick; yt rec preflight wants checked and picked candidates, old folders get a warning"
```

---

### Task 7: Rank ledger and ranking lib

**Files:**
- Create: `tools/measure/lib/rank.mjs`
- Test: `tools/measure/test/rank.test.mjs`

**Interfaces:**
- Consumes: the reading object from `buildReading` (tools/measure/lib/retention.mjs): `videoId`, `label`, `views`, `takenAt`, `publishedAt`, `durationSec`. `config.measure.rank` from Task 3.
- Produces:
  - `ledgerRow(reading, { folder, format }) -> { videoId, folder, format: string | null, label, views: number | null, takenAt, publishedAt: string | null, durationSec: number | null }`
  - `readRows(text) -> Row[]` (skips blank lines; a bad line throws naming its line number)
  - `mergeRow(text, row) -> string` (replaces the row with the same `videoId` and `label`, else appends; ends with a newline)
  - `rankOf(row, rows, rank) -> { status, why?, rank?, of?, median?, ratio?, breakout?, have? }`. `status` is `'ranked'`, `'too-few'`, or `'not-ranked'` with `why`. Peers are rows with the same label, `durationSec > shortMaxSec`, known views and `publishedAt` earlier than this row's (a later video never changes an earlier one's mark).
  - `rankLines(row, result, rank) -> string[]`
  - `rankTable(rows, rank) -> string[]`
  - `yearCheck(rows, rank, now: Date) -> string | null`

Exact copy:
- `not ranked: <m:ss> is a Short (<shortMaxSec/60> min or less)`; `not ranked: the upload's duration is not known`; `not ranked: no views in this reading`; `not ranked: the publish time is not known`
- `no rank yet: <have> of <minOwn> own long videos at <label>`
- `rank: <ordinal> of <of> own long videos at <48 h | 7 d>`, then `views <v> against a median of <median>: <ratio>x`; with median 0: `views <v> against a median of 0: no ratio`
- `breakout: make the next video in the same shape (format <format>)`; with no format: `breakout: make the next video in the same shape; no format in video.json yet, ask the owner for one`
- `12 months, no breakout: change the format, not the posting rate.`

- [ ] **Step 1: Write the failing tests** (rank.test.mjs, `rank = loadConfig(null).config.measure.rank`)

- `test('a rerun of the same label replaces the row; another label adds one')`
- `test('a Short, an unknown duration, no views or no publish time is not ranked, saying why')`
- `test('fewer than 3 earlier long videos at the label: no rank and no breakout')`: 2 earlier rows give `no rank yet: 2 of 3 own long videos at 7d`.
- `test('rank, median and ratio use only the same label and earlier long videos')`: earlier 7d views 100, 200, 300 and one 48h row of 9000; this 7d row 250 gives `rank: 2nd of 4`, median 200, ratio 1.25.
- `test('5x the median is a breakout naming the format; just under is not')`: 1000 vs median 200 is a breakout, 999 is not.
- `test('a median of 0 gives no ratio and no breakout, never NaN or Infinity')`
- `test('rankTable lists every ranked row and a median ratio per format')`
- `test('yearCheck: a first long video 12 months old and no breakout gives the line once; a breakout or a younger channel gives null')`

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -- tools/measure/test/rank.test.mjs`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement rank.mjs**

Median of an even count is the mean of the two middle values. Rank orders this row and its peers by views, highest first; a tie takes the better place. Ratio rounded to 2 decimals for printing. `yearCheck` takes the earliest `publishedAt` among long rows with known views; it fires when `now - earliest >= checkpointDays` days and no row ranks as a breakout against its own peers.

- [ ] **Step 4: Run the tests**

Run: `npm test -- tools/measure/test/rank.test.mjs`
Expected: `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add tools/measure/lib/rank.mjs tools/measure/test/rank.test.mjs
git commit -m "Rank lib: each reading against the channel's own earlier long videos at the same age, breakout at 5x the median"
```

---

### Task 8: `yt measure` writes the rank, `yt measure rank`, the year checkpoint, /yt:after-publish

**Files:**
- Modify: `tools/measure/measure.mjs` (append the row, print the rank lines and the year line; `rank` subcommand)
- Modify: `commands/after-publish.md` (step 2 shows the rank lines)
- Modify: `docs/how-to/measure-a-video.md` (the ledger, the rank, breakout, the checkpoint)
- Test: `tools/measure/test/measure.test.mjs`

**Interfaces:**
- Consumes: Task 7's `ledgerRow`, `readRows`, `mergeRow`, `rankOf`, `rankLines`, `rankTable`, `yearCheck`; `config.format`; `config.paths.outputBase`.
- Produces: ledger file `<outputBase>/measure-ranks.jsonl`; CLI `yt measure rank` (no options).

- [ ] **Step 1: Write the failing tests** (measure.test.mjs, the existing fake-scout folder helper)

- `test('yt measure adds one ledger row and a rerun of the same label replaces it')`: run `--label 48h` twice; the ledger has one row with `videoId: 'abcdefghijk'`, `folder: 'video'`, `views: 420`, `durationSec: 300`.
- `test('yt measure prints no rank yet with fewer than 3 earlier long videos')`
- `test('yt measure prints the rank and a breakout with the format')`: seed 3 earlier 48h rows (views 50, 80, 100), video.json `format: 'ai-builds-breaks'`; stdout has `rank: 1st of 4` and `breakout: make the next video in the same shape (format ai-builds-breaks)`.
- `test('a Short is written to the ledger but not ranked, and says so')`: detail `durationSec: 120` (cut matched); stdout `not ranked: 2:00 is a Short`.
- `test('yt measure rank prints the table and the 12-month line once')`: seed long rows published in 2020 with no breakout; stdout contains the table rows and `12 months, no breakout: change the format, not the posting rate.` exactly once.
- `test('yt measure rank with an empty ledger says so and exits 0')`

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -- tools/measure/test/measure.test.mjs`
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement in measure.mjs**

After the reading is written and before the findings, `mergeRow` the row into the ledger (`folder` is `path.basename(root)`, `format` is `config.format ?? null`), then print `rankLines` for this row and the `yearCheck` line when set. The rank lines print even when the findings are skipped for a cut mismatch. `measure` dispatches `argv[0] === 'rank'` like `propose` (refuse extra args): print `rankTable(rows)`, then the year line, or `no readings in <file> yet` for an empty ledger. Update the header comment.

- [ ] **Step 4: Update after-publish.md and measure-a-video.md**

after-publish.md step 2: show the rank lines as printed (rank, ratio, breakout and what to do, or "no rank yet") and the 12-month line when it prints; never work out a rank by hand. measure-a-video.md: the ledger file and its fields, peers are earlier long videos at the same label, Shorts and unknown durations left out, the numbers in `measure.rank` and that the owner approves changes.

- [ ] **Step 5: Run the tests**

Run: `npm test -- tools/measure/test` then the full suites `npm test` and `cd scout && npx vitest run`
Expected: `# fail 0`; vitest all PASS.

- [ ] **Step 6: Commit**

```bash
git add tools/measure commands/after-publish.md docs/how-to/measure-a-video.md
git commit -m "yt measure ranks each reading against our own long videos, yt measure rank prints the table, and a 12-month checkpoint"
```

Before the last commit of the branch, run `git grep -i -n -E '<vendor name>|<instructions filename>'` with the real words (the commit hook does the same) and remove anything it finds.
