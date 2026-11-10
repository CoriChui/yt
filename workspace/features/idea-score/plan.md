# Idea Score (step 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One `/yt:idea` command that checks the owner's idea or scouts ideas, scores each from visible parts, gives a growth outlook as a range, writes a report page, saves the idea as a pitch and freezes the forecast in a ledger.

**Architecture:** The data and the math live in the scout (`scout/src/idea/`, TypeScript, vitest). Three new scout recipes do the work in two phases with an agent step between them: `idea-gather` collects the evidence and computes the code parts (no judgement), a separate scorer agent writes `judge.json` from that evidence only, and `idea-score` adds it all up, saves the pitch, appends the ledger and writes the report. `idea-compare` makes the top-3 page. The command file `commands/idea.md` runs the flow.

**Tech Stack:** Node 22, TypeScript, vitest, better-sqlite3, yaml (scout); the foundation's own outlier finder `tools/outliers/outliers.mjs` (yt-dlp, no quota); Node ESM + node:test for `tools/`.

**Spec:** `workspace/features/idea-score/spec.md` (approved). Design sketch: `workspace/features/idea-score/report-sketch.html` (numbers in it are made up). Bakeoff: `workspace/features/idea-score/bakeoff.md`.

## Global Constraints

- No vendor name and no em-dashes in anything committed (the commit hook blocks both). Build any such name with the existing helpers; never type it.
- Never call YouTube or yt-dlp from a test. Inject `run`, `made`, `suggest` and the clock.
- Never run the scout recipes `dev`, `once`, `digest` or `weekly`; never send anything; never print `scout/.env`.
- Every threshold and weight lives in `scout/config/idea.yaml` with a `reason`, and the report prints the ones it used.
- Weights add up to 100, and code parts carry at least 60 of them.
- A failed fetch is recorded and shown as failed. It is never filled in with a guess.
- The page never says "likely to succeed".
- Channel rules (no face; no money, country or employer; no copying; something the owner builds and films) are a gate: a broken rule means "drop" and no score.
- The unattended digest and breakout alert keep reading the old `rank`; do not change `scout/src/out/` or `scout/src/pitch/rank.ts`.
- Plain short sentences in all owner-facing text (the owner is a non-native English speaker).
- Run `npm test` (foundation) and `cd scout && npx vitest run && npx tsc --noEmit` before every commit; never chain a commit after a test run in one command.

## Review Focus

1. A search where the finder fails or returns nothing (yt-dlp down, no network): the idea still gets a page, the parts that needed it show "failed: <reason>", and the total is marked partial. Test in Task 7.
2. Channels with hidden subscriber counts (`followers` null): left out of the small-channel numbers and the sample size says how many were left out. Test in Task 3.
3. A thin niche (fewer than 12 small-channel videos): "too thin" on the page and the overall score capped at 60. Test in Task 4.
4. A `judge.json` that is missing, has a part without refs, or scores out of range: `idea-score` refuses with the reason and writes nothing. Test in Task 4.
5. Two ideas within 5 points: shown as a tie on the top-3 page, never as "1" and "2". Tests in Tasks 4 and 6.

---

### Task 1: The fair sample from the outlier finder

One finder run per idea with no view floor returns every result with its channel median, so it gives both the winners and the fair sample. The winners subset is still imported into `packaging_outliers`, so `add-pitches` keeps working.

**Files:**
- Modify: `tools/outliers/outliers.mjs:153-156` (keep `comment_count` in the per-video detail)
- Test: `tools/outliers/test/` (the existing detail-mapping test, or a new one)
- Create: `scout/src/idea/types.ts`, `scout/src/idea/sample.ts`
- Test: `scout/tests/idea/sample.test.ts`

**Interfaces:**
- Produces:
  - `NicheVideo { id: string; title: string; channel: string; channelId: string; subs: number | null; views: number; durationS: number; uploadDate: string | null /* YYYY-MM-DD */; likes: number | null; comments: number | null; channelMedian: number; score: number; queries: string[] }`
  - `sampleConfig(queries: string[], out: string): Record<string, unknown>` → `{ queries, out, perQuery: 20, minViews: 0, minDurationSec: 180, top: 1000, thumbs: false }`
  - `FinderRun = (configPath: string) => Promise<void>`; `runFoundationFinder: FinderRun` spawns `node <foundation>/tools/outliers/outliers.mjs search <configPath>` (foundation = `scout/..`).
  - `runSample(queries: string[], dir: string, now: Date, run?: FinderRun): Promise<{ videos: NicheVideo[]; error?: string }>`: writes `<dir>/finder/config.json`, runs, reads `<dir>/finder/outliers.json`, maps rows, imports winners.
  - `toNicheVideo(row: Record<string, unknown>): NicheVideo | null` (null when id, views or channelMedian is missing).
  - `winnersForImport(rows: unknown[]): unknown[]`: rows with `view_count >= 20000`, first 40 in the finder's order (the old finder defaults, `scout/src/session/finder.ts:24`).

- [ ] **Step 1: Write the failing tests**
  - outliers: the detail object keeps `comment_count` next to `like_count`.
  - `sampleConfig(['a b'], '/x')` equals the object above.
  - `toNicheVideo` maps `view_count`→views, `followers`→subs (null when missing or 0), `upload_date '20260901'`→`'2026-09-01'`, `like_count`→likes, `comment_count`→comments, `duration`→durationS; returns null without `channelMedian`.
  - `winnersForImport` on 50 rows (half under 20k views) returns at most 40, all at 20k+.
  - `runSample` with a stub `run` that writes a fixture `outliers.json` returns the videos and calls `importOutliers` with the winners only (check `packaging_outliers` row count with `freshDb()`); with a stub that throws, returns `{ videos: [], error }`.
- [ ] **Step 2: Run them and see them fail**: `cd scout && npx vitest run tests/idea/sample.test.ts` and `npm test -- tools/outliers` (FAIL: module not found / field missing).
- [ ] **Step 3: Implement** the finder change and `sample.ts`.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit**: "Idea score: the fair sample from one finder run".

### Task 2: The config

**Files:**
- Create: `scout/config/idea.yaml`, `scout/src/idea/config.ts`
- Test: `scout/tests/idea/config.test.ts`

**Interfaces:**
- Produces: `IdeaConfig` (the YAML below, typed) and `loadIdeaConfig(file = 'config/idea.yaml'): IdeaConfig`, which throws a plain message when weights do not sum to 100, code weights are under 60, or any entry lacks a `reason`.

`scout/config/idea.yaml` (exact values; reasons may be reworded but must stay):

```yaml
# Every number here is a starting guess until the channel's own videos replace it.
# The owner approves every change (two videos make a rule).
weights:
  demand:      { weight: 20, kind: code,  reason: "how many people watch this kind of video on small channels" }
  breakout:    { weight: 15, kind: code,  reason: "whether small channels can beat their usual views here" }
  competition: { weight: 10, kind: code,  reason: "fewer fresh videos on it means more room" }
  trend:       { weight: 10, kind: code,  reason: "talk about it now, and the trend outlives the build" }
  influence:   { weight: 5,  kind: code,  reason: "who is talking about it and how far they reach" }
  packaging:   { weight: 15, kind: judge, reason: "a title and thumbnail that stand apart win the click" }
  impact:      { weight: 15, kind: judge, reason: "series, viewer asks and channel fit bring subscribers" }
  feasibility: { weight: 10, kind: judge, reason: "a video made badly in a week loses viewers" }
smallChannel: { min: 1000, max: 10000, reason: "under 1k inflates ratios; over 10k is not our size" }
winnerX:      { value: 3, reason: "3x the channel's usual views counts as a breakout" }
thin:         { minSmall: 12, cap: 60, reason: "fewer small-channel videos than this is too little to judge" }
tieGap:       { value: 5, reason: "judges and data vary by about this much" }
trendDays:    { value: 14, reason: "signals older than two weeks are not a trend" }
buildBufferDays: { value: 7, reason: "upload comes about a week after the build starts" }
verdict:      { go: 65, change: 45, reason: "go at 65+, change at 45 to 64, drop under 45" }
decay:        # share of day-28 views a video has by this age (days); ages in between are interpolated
  points: [[1, 0.25], [7, 0.6], [28, 1.0], [90, 1.3], [365, 1.6]]
  reason: "rough curve until the channel's own videos give one"
subsPer1k:
  low: 0.5
  high: 4.6
  source: "net subscribers per 1,000 public views, 25th to 75th percentile across 76 channels, https://www.overseeros.com/blog/youtube-subscriber-conversion-rate"
  reason: "rough, from a general rule; replaced by the channel's own numbers after 2 videos"
reportsDir: "~/Movies/yt/ideas"
```

- [ ] **Step 1: Write the failing tests**: the shipped file loads; weights sum to 100 and code weights sum to 60; a copy with a weight changed to 21 throws "weights add up to 101, not 100"; a copy with `reason` removed from `trend` throws a message naming `trend`; `reportsDir` expands `~`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement** the YAML and `config.ts`.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit**: "Idea score: config with a reason for every number".

### Task 3: Niche stats and the growth outlook

**Files:**
- Create: `scout/src/idea/stats.ts`, `scout/src/idea/outlook.ts`
- Test: `scout/tests/idea/stats.test.ts`, `scout/tests/idea/outlook.test.ts`

**Interfaces:**
- Consumes: `NicheVideo`, `IdeaConfig`.
- Produces:
  - `shareByAge(ageDays: number, points: [number, number][]): number` (linear between points, clamped to the ends).
  - `day28(views: number, ageDays: number, cfg: IdeaConfig): number` = `views / shareByAge(age)`.
  - `percentile(xs: number[], p: number): number | null` (linear interpolation; null when empty).
  - `NicheStats { n: number; hiddenSubs: number; small: number; winners: number; smallWinners: number; breakoutShare: number | null; thin: boolean; day28: { p25: number; p50: number; p75: number } | null; viewsPerDay: number | null; likesPer1k: number | null; commentsPer1k: number | null; lengthMin: number | null }`
  - `nicheStats(videos: NicheVideo[], cfg: IdeaConfig, now: Date): NicheStats`. Small = subs within `smallChannel` (inclusive); winners = `score >= winnerX`; `breakoutShare = smallWinners / small` (null when small is 0); `thin = small < thin.minSmall`; day28 percentiles over small-channel videos with an upload date; `viewsPerDay` median over winners; likes and comments per 1k are medians over videos that have them.
  - `Outlook { views: { low: number; high: number } | null; subs: { low: number; high: number; rough: true; source: string } | null; confidence: { n: number; widthX: number | null; checked: number; low: boolean; notes: string[] } }`
  - `growthOutlook(stats: NicheStats, cfg: IdeaConfig, checked: number): Outlook`. views = day28 p25 to p75; subs = `views.low * subsPer1k.low / 1000` to `views.high * subsPer1k.high / 1000`, rounded; `widthX = high / low`; notes always include "a new channel usually lands below this range"; when `checked < 3` also "low confidence: a ranking of niches, not a promise" and `low: true`.

- [ ] **Step 1: Write the failing tests**:
  - `shareByAge(7)` is 0.6, `shareByAge(17.5)` is 0.8, `shareByAge(2000)` is 1.6.
  - `percentile([1,2,3,4], 0.5)` is 2.5; `percentile([], 0.5)` is null.
  - `nicheStats` on a fixture of 20 videos: 3 with `subs: null` give `hiddenSubs: 3` and are not in `small`; a 500-sub channel's 10x video is not a small winner; with 11 small videos `thin` is true; numbers match a hand-worked fixture.
  - `growthOutlook` on p25 2,000 and p75 9,000 gives views 2000 to 9000, subs 1 to 41, `rough: true`, the config source, `low: true` and both notes; with `day28: null` both ranges are null and the notes still show.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit**: "Idea score: niche stats and the growth outlook".

### Task 4: Signals, the score parts, the total and the verdict

**Files:**
- Create: `scout/src/idea/signals.ts`, `scout/src/idea/score.ts`
- Test: `scout/tests/idea/signals.test.ts`, `scout/tests/idea/score.test.ts`

**Interfaces:**
- Consumes: `NicheStats`, `IdeaConfig`, `RecentVideo` (`scout/src/yt/recent.ts`), the `signals` and `comment_requests` tables (`scout/src/db.ts`).
- Produces:
  - `ideaTerms(text: string): string[]` (lowercase words of 3+ letters, minus a short stop list, deduped).
  - `SignalMatch { recent: { id: string; source: string; title: string; score: number; url: string }[]; asks: { id: string; text: string; likes: number }[] }`
  - `matchSignals(terms: string[], now: Date, cfg: IdeaConfig): SignalMatch`: signals with `last_seen` in the last `trendDays` and at least 2 terms in the title; comment requests with at least 2 terms in the text.
  - `PartKey = 'demand' | 'breakout' | 'competition' | 'trend' | 'influence' | 'packaging' | 'impact' | 'feasibility'`
  - `Part { key: PartKey; label: string; kind: 'code' | 'judge'; weight: number; score: number | null; why: string; sources: string[]; failed?: string }`
  - `codeParts(i: { stats: NicheStats | null; made: RecentVideo[] | null; suggestions: string[] | null; signals: SignalMatch; effortDays: number; trendLifeDays: number; failures: Record<string, string> }, cfg: IdeaConfig): Part[]`, scores clamped to 0 to 100 and rounded:
    - demand: `25 * log10(day28.p50) - 50` plus `5` per matching suggestion (max 20). Failed when stats or day28 is missing.
    - breakout: `breakoutShare * 200`. The `why` gives n.
    - competition: `100 - 15 * made.length`. Failed when made is null.
    - trend: `20 * recent.length`, but 0 when `trendLifeDays < effortDays + buildBufferDays`, and the `why` says the trend ends before upload.
    - influence: sum of HN signal scores / 5, plus 10 per other recent signal, plus 20 when a channel in `made` has more views than the sample's day28 p75.
  - `Judge { packaging: JudgePart; impact: JudgePart; feasibility: JudgePart & { pass: boolean }; grades: { entertaining: number; useful: number; trendy: number }; rulesOk: boolean; ruleBroken?: string }` with `JudgePart { score: number; why: string; refs: string[] }`.
  - `readJudge(raw: unknown): Judge | string` (a string is the reason it is refused: a missing part, `refs` empty, a score outside 0 to 100, grades not whole numbers 1 to 5).
  - `judgeParts(j: Judge, cfg: IdeaConfig): Part[]`
  - `overall(parts: Part[], stats: NicheStats | null, cfg: IdeaConfig): { total: number; partial: boolean; capped: boolean }`: the sum of `score * weight / 100` (a failed part counts 0 and sets `partial`); capped at `thin.cap` when `stats.thin`.
  - `tieGroups(totals: number[], gap: number): number[][]`: indexes of totals sorted high to low, grouped while each is within `gap` of the group's top.
  - `verdictOf(total: number, j: Judge, cfg: IdeaConfig): { word: 'go' | 'change' | 'drop'; reason: string }`: `rulesOk` false gives drop with the broken rule; feasibility `pass` false gives change (drop when total is under `verdict.change`); else by the go and change thresholds.

- [ ] **Step 1: Write the failing tests**:
  - `ideaTerms('An AI agent builds a CLI timer')` has `agent`, `builds`, `cli`, `timer` and no `an`.
  - `matchSignals` with `freshDb()`: a matching HN signal seen 3 days ago is in, the same seen 20 days ago is out; a comment with one term only is out.
  - `codeParts`: day28 p50 10,000 and 2 suggestions gives demand 60; made of 2 gives competition 70; effortDays 5 and trendLifeDays 10 gives trend 0 with "ends before upload" in `why`; `failures.made` gives competition `failed` and score null.
  - `readJudge` refuses a part with `refs: []` naming the part, refuses `score: 120`, and accepts a full fixture.
  - `overall` on a fixture where all parts score 80 gives 80; one failed code part of weight 10 gives 72 and `partial: true`; `thin` caps 80 at 60 with `capped: true`.
  - `tieGroups([74, 71, 58], 5)` gives `[[0, 1], [2]]`; `tieGroups([74, 69, 64], 5)` gives `[[0, 1], [2]]`.
  - `verdictOf`: 70 with pass gives go; 70 with `pass: false` gives change; 40 with `pass: false` gives drop; `rulesOk: false` gives drop.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit**: "Idea score: signals, parts, total and verdict".

### Task 5: The forecast ledger

**Files:**
- Create: `scout/src/idea/ledger.ts`
- Modify: `scout/src/session/verdicts.ts` (after `addVerdict` and `undoVerdict`)
- Test: `scout/tests/idea/ledger.test.ts`, `scout/tests/session/verdicts.test.ts`

**Interfaces:**
- Produces:
  - `LedgerRow = { type: 'score'; at: string; pitchId: string | null; slug: string; report: string; total: number; partial: boolean; parts: { key: PartKey; score: number | null; weight: number }[]; weightsVersion: string; outlook: Outlook } | { type: 'pick' | 'unpick'; at: string; pitchId: string }`
  - `ledgerFile(dataDir = process.env.DATA_DIR ?? 'data'): string` → `<dataDir>/forecasts.jsonl`
  - `appendLedger(row: LedgerRow, file?: string): void`; `readLedger(file?: string): LedgerRow[]` (skips broken lines); `pickedIds(rows: LedgerRow[]): Set<string>`; `latestScore(pitchId: string, rows: LedgerRow[]): Extract<LedgerRow, { type: 'score' }> | null`
  - `weightsVersion(cfg: IdeaConfig): string` (first 8 hex characters of sha1 of the weights JSON).
  - `addVerdict` with `taken` appends a `pick` row; `undoVerdict` voiding a `taken` appends an `unpick` row.

- [ ] **Step 1: Write the failing tests**: append then read round-trips; a broken line is skipped; `pick` then `unpick` leaves the id out of `pickedIds`; `latestScore` returns the newest of two score rows for one pitch; a `taken` verdict writes a `pick` row to a temp `DATA_DIR`, and `liked` writes nothing.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit**: "Idea score: the forecast ledger and the pick".

### Task 6: The report pages

Port the look of `workspace/features/idea-score/report-sketch.html`: the same tokens, light and dark, fonts and layout. Key facts first.

**Files:**
- Create: `scout/src/idea/report.ts`
- Test: `scout/tests/idea/report.test.ts`

**Interfaces:**
- Consumes: `Part`, `NicheStats`, `Outlook`, `NicheVideo`, `RecentVideo`, `SignalMatch`, `IdeaConfig`.
- Produces:
  - `ScoredIdea { evidence: Evidence; judge: Judge; parts: Part[]; total: number; partial: boolean; capped: boolean; verdict: { word: 'go' | 'change' | 'drop'; reason: string }; risk: string; better: string; strong: string; pitchId: string | null; saved: string }` (strong, risk and better come from `judge.json`; Task 7 adds them to `Judge` as plain strings).
  - `renderReport(s: ScoredIdea, cfg: IdeaConfig): string` with sections in this order: verdict with overall score; growth outlook with the confidence notes; four top stats (winners, small-channel wins out of small, views per day, made in 30 days) and the smaller row (typical day-28 views, likes per 1k, comments per 1k, length); how the score adds up (one bar per part, its `why` and sources; a failed part reads "failed: <reason>"); winners table (small-channel winners first, then by score, top 12); demand; competition; impact (asks, series); feasibility; channel rules; review (strong, risk, make it better); alternatives (links to their pages, when given); draft pitch; thresholds used.
  - `renderCompare(list: ScoredIdea[], cfg: IdeaConfig): string`: cards in order of total, with ideas in one `tieGroups` group labelled "tie" instead of numbered, then a side-by-side table (overall, views range, subs range, winners, small wins, views per day, made in 30 days, likes per 1k, length) with the best value per row marked.
  - All text is HTML-escaped. Numbers use `toLocaleString('en-US')` with k for thousands.

- [ ] **Step 1: Write the failing tests**:
  - the page contains the verdict word before "Winners" and the outlook before the parts;
  - a failed part renders "failed: no network";
  - `capped` renders "too thin";
  - the subscriber range carries "rough, from a general rule";
  - a title with `<script>` is escaped;
  - a judge with `rulesOk: false` renders "dropped: <rule>" and no overall score;
  - `renderCompare` on totals 74 and 71 labels both "tie" and shows no "1" or "2" rank;
  - the page has no em-dash, no "NaN", no "undefined", and never "likely to succeed".
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.** Then open one rendered fixture page in a browser, and the same page with the system set to dark mode, and check it matches the sketch.
- [ ] **Step 5: Commit**: "Idea score: report and compare pages".

### Task 7: Gather, score and compare (the recipes)

**Files:**
- Create: `scout/src/idea/run.ts`
- Modify: `scout/src/index.ts` (session flags), `scout/justfile` (3 recipes, each with `[positional-arguments]`)
- Test: `scout/tests/idea/run.test.ts`

**Interfaces:**
- Consumes: everything above; `searchRecent` (`scout/src/yt/recent.ts`), `suggestFor` (`scout/src/hooks/suggest.ts`), `addPitches` (`scout/src/session/add.ts`).
- Produces:
  - `IdeaInput { slug: string; title: string; searches: string[] /* 3 or 4 */; topic: string; effortDays: number; trendLifeDays: number; pitch: Record<string, unknown> /* the add-pitches fields except scores */ }`
  - `Evidence { version: 1; at: string; dir: string; cheap: boolean; idea: IdeaInput; sample: NicheVideo[]; stats: NicheStats | null; made: RecentVideo[] | null; suggestions: string[] | null; signals: SignalMatch; parts: Part[] /* code only */; outlook: Outlook; failures: Record<string, string> }`
  - `ideaDir(idea: IdeaInput, now: Date, cfg: IdeaConfig): string` → `<reportsDir>/<YYYY-MM-DD>-<slug>` (the slug is cleaned to `[a-z0-9-]`, max 60 characters).
  - `gatherIdea(idea: IdeaInput, o: { now: Date; cheap?: boolean; run?: FinderRun; made?: (topic: string, now: Date) => Promise<RecentVideo[]>; suggest?: (topic: string, now: Date) => Promise<string[]>; cfg?: IdeaConfig }): Promise<Evidence>`. It writes `evidence.json` and prints the expected time ("about N minutes: M searches, 1 to 3 minutes each"), then progress per step. Cheap mode skips `made`. Each step's error goes into `failures`.
  - `scoreIdea(dir: string, now: Date, o?: { cfg?: IdeaConfig }): ScoredIdea | string`. It reads `evidence.json`, `judge.json` and an optional `alt-of` note, refuses with the `readJudge` reason, saves the pitch through `addPitches` with the judge's grades (the outcome goes in `saved`), appends a score row to the ledger, and writes `report.html`.
  - `compareIdeas(dirs: string[], now: Date): string` writes `compare.html` next to the first idea's folder (`<reportsDir>/<date>-compare-<n>/compare.html`) and returns its path.
  - CLI: `--idea-gather <idea.json> [--cheap]`, `--idea-score <dir>`, `--idea-compare <dir>...`. Recipes: `idea-gather +args`, `idea-score dir`, `idea-compare +dirs`.
  - Add `strong`, `risk` and `better` (strings) to `Judge` and `readJudge`.

- [ ] **Step 1: Write the failing tests** (all with stubs, `freshDb()` and a temp `reportsDir`):
  - gather with stubs writes `evidence.json` with all parts, and cheap mode has `made: null` with no failure for it;
  - a `run` that throws gives `failures.sample`, failed demand and breakout parts, and still writes `evidence.json` (Review Focus 1);
  - score with a valid `judge.json` writes `report.html`, appends one ledger score row, and returns the verdict;
  - score with a missing `judge.json` returns "judge.json is missing in <dir>" and writes no report and no ledger row (Review Focus 4);
  - `ideaDir` for slug `Timer: "1 page"!` gives `<date>-timer-1-page`;
  - `compareIdeas` writes `compare.html`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the scout tests, `npx tsc --noEmit`, and the foundation `npm test`** (skills.test checks that commands only name recipes that exist).
- [ ] **Step 5: Commit**: "Idea score: gather, score and compare recipes".

### Task 8: The command, the old commands, start and the docs

**Files:**
- Create: `commands/idea.md`, `docs/how-to/find-an-idea.md`
- Delete: `commands/scout.md`, `commands/check-idea.md`, `commands/outliers.md`, `commands/made.md`, `commands/suggest.md`
- Modify:
  - `tools/yt/test/skills.test.mjs` (the scout commands list becomes `['idea', 'verdict', 'shipped']`)
  - `tools/init/init.mjs`, `tools/init/lib/scaffold.mjs` (video.json gets `idea: { report }` when the ledger has a score row for the pitch)
  - `schema/video.schema.json` (`idea: { report: string }`)
  - `tools/init/lib/pitch.mjs:35,51`, `tools/init/test/pitch.test.mjs:29-30` (point at `/yt:idea`)
  - `commands/start.md` (print the report link), `commands/hook.md` (reuse `evidence.json` searches from `video.json` `idea.report`'s folder)
  - `docs/how-to/start-a-video.md:10`, `scout/docs/how-to/scout-in-a-session.md` (point at `/yt:idea`)
- Test: `tools/init/test/scaffold.test.mjs` (or the existing scaffold test), `tools/yt/test/skills.test.mjs`

**Interfaces:**
- Consumes: the recipes from Task 7 and `readLedger`/`latestScore` (read in `init.mjs` from `<scout root>/data/forecasts.jsonl` with plain JSON parsing, not by importing TypeScript).
- Produces: `planScaffold({ ..., ideaReport?: string })`: video.json gets `idea: { report: ideaReport }` only when given.

`commands/idea.md` (frontmatter: `name: idea`, a description, `argument-hint: "[your idea, or nothing to scout]"`, `disable-model-invocation: true`). The steps it must hold:
1. No argument: run `yt scout scout`, write 3 to 8 pitches as idea inputs (`IdeaInput`, with the pitch fields), run `yt scout idea-gather <file> --cheap` on each, and take the top 5 by code parts to the full pass.
2. With an argument: write one idea input from the owner's words, and run `yt scout idea-gather <file>`.
3. For each full pass, start a separate scorer agent. Give it only `evidence.json`, `scout/config/channel.md` and `skills/story-principles/SKILL.md`, never the pitch writer's reasoning. It writes `judge.json` and cites a ref for every score.
4. `yt scout idea-score <dir>`.
5. With no argument, `yt scout idea-compare <dirs of the top 3>`. Show the three, with ties as ties, and ask the owner to pick. Record the pick with `/yt:verdict <id> taken "<their words>"`.
6. With an argument, show the summary (verdict, score, outlook, top stats, main risk) and the report path, then make 3 alternatives: 2 repackagings and 1 shaped as episode 1 of a series. Each reuses the same `evidence.json` (copied into its own folder, no new searches) with its own scorer `judge.json`, then `idea-score`.
7. Say how long it will take before starting.
8. Never say "likely to succeed".
9. Never run `dev`, `once`, `digest` or `weekly`.

- [ ] **Step 1: Write the failing tests**: skills.test expects `commands/idea.md` and no `scout.md`, `check-idea.md`, `outliers.md`, `made.md` or `suggest.md`; scaffold with `ideaReport: '/x/report.html'` gives `video.idea.report`, and without it there is no `idea` key; the pitch error message names `/yt:idea`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement**: the files, the edits and the doc. The doc covers the two modes, what each part means, why the outlook is a range, where the reports and ledger live, and how to read a tie.
- [ ] **Step 4: Run** `npm test`, `cd scout && npx vitest run && npx tsc --noEmit`, and `git grep -n -E "/yt:(scout|check-idea|outliers|made|suggest)" -- . ':!workspace'` (expected: no hits).
- [ ] **Step 5: Commit**: "One /yt:idea command; drop the five old ones".

### Task 9: Live check on one idea

**Files:** none committed (outputs go to `~/Movies/yt/ideas/`).

- [ ] **Step 1:** In a scratch folder, write an idea input for the sample's topic ("an agent builds a tiny command-line timer from a one-page spec") with 3 searches, and run `yt scout idea-gather <file>`. It takes about 10 to 25 minutes. Expected: the time estimate first, progress per search, and `evidence.json` with a non-empty sample.
- [ ] **Step 2:** Run a scorer agent on `evidence.json` as `commands/idea.md` says, then `yt scout idea-score <dir>`. Expected: a report page, a ledger row, and the pitch saved (or a clear `add-pitches` reason).
- [ ] **Step 3:** Open the page. Check against the sketch:
  - key facts come first;
  - the outlook and its notes are there;
  - each part shows its sources;
  - the page has no em-dash, NaN or "undefined".
- [ ] **Step 4:** Record what broke in the progress ledger and fix it (bugs found in a run are fixed without asking).
