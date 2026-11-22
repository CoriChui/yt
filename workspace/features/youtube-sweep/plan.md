# YouTube sweep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `yt scout --channel <id> sweep` finds recent breakouts on channels under 50k across broad searches, stores them as citable `o:` outliers, and the scout pack and `/yt:idea` start pitches from them.

**Architecture:** The foundation's outlier finder (`tools/outliers/outliers.mjs`) gains an upload-date window and a flag that leaves a hit out of its own channel's baseline. The scout runs that finder twice (week and month windows) over the sweep searches, keeps the rows that pass the `sweep` filters, and stores them in two new tables plus `packaging_outliers`. The pack shows them first.

**Tech Stack:** Node ESM (`tools/outliers`, node:test), TypeScript scout (`scout/`, vitest, better-sqlite3), yt-dlp, YouTube Data API through the scout's broker.

**Spec:** `workspace/features/youtube-sweep/spec.md`

## Global Constraints

- No searches without a date window in the sweep: week (`sp=CAMSBAgDEAE%3D`, 7 days) and month (`sp=CAMSBAgEEAE%3D`, 30 days).
- Breakout filters, all in `idea.yaml` `sweep` with a reason: `maxAgeDays: 30`, `minSubs: 1000`, `maxSubs: 50000`, `minScore: 5`, `minViews: 10000`, `reuseDays: 7`.
- `smallChannel` and every idea score number stay unchanged.
- Videos under 61 s stay out (the finder already drops them; the sweep config also sets `minDurationSec: 180` like the gather).
- Budget: the sweep's API calls are refused once `projectUnitsToday + cost > ytDailyBudget - 500 - reserve`, where reserve is the largest recorded idea-gather, else 430.
- Pack "Packaging outliers" shows only videos dated within 365 days; `packagingOutlier(id)` still resolves any stored row.
- Tests use fixtures only (the fake yt-dlp in `tools/outliers/test/fixtures/`, `freshDb()` in scout tests). No network.
- Committed text never names the agent runtime or the vendor; no em-dashes; plain commit messages with no attribution lines.
- Test runs: `YT_TEST_JOBS=6 taskpolicy -c utility ...`.

## Review Focus

- A sweep row left at `running` by a crashed run: a `running` row older than 3 hours counts as failed and never blocks a new sweep (test in Task 4).
- A hit with no upload date or no subscriber count: dropped and counted in the sweep's reason, never kept as a breakout (test in Task 4).
- The same video found by several searches or both windows: one breakout row per sweep, every finding query kept (test in Task 4).
- `sweepQueries` missing or empty in `sources.yaml`: the sweep fails with a message naming the file, and writes no `ok` row (test in Task 2 and Task 4).
- An idea gather after a sweep re-imports the same video id: `sweep_breakouts` is untouched and `packaging_outliers.queries` still holds the sweep query (test in Task 4).

---

### Task 1: Finder date window and self-excluding baseline

**Files:**
- Create: `tools/outliers/lib/windows.mjs`
- Modify: `tools/outliers/outliers.mjs` (`searchOne`, `search`, the usage comment at the top)
- Modify: `tools/outliers/lib/api.mjs:129` (`searchVideos`)
- Modify: `tools/outliers/lib/score.mjs` (`baseline`)
- Modify: `scout/src/yt/search.ts:21-23` (take `WEEK`, `MONTH` from `windows.mjs`)
- Modify: `tools/outliers/test/fixtures/fake-yt-dlp.mjs` if it does not answer a `https://www.youtube.com/results?...` target
- Modify: `docs/how-to/find-outlier-videos.md` (two new config keys)
- Test: `tools/outliers/test/search.test.mjs`, `tools/outliers/test/score.test.mjs`, `scout/tests/yt/search.test.ts`

**Interfaces:**
- Produces: `WINDOWS: { week: { days: 7, sp: 'CAMSBAgDEAE%3D' }, month: { days: 30, sp: 'CAMSBAgEEAE%3D' } }` exported from `tools/outliers/lib/windows.mjs`, with a `.d.mts` beside it like `ytdlp.d.mts`.
- Produces: finder config keys `window?: 'week' | 'month'` and `baselineExcludesHit?: boolean` (default false).
- Produces: `baseline(entries, { minVideos = 5, skipNewest = 0, exclude = new Set() })`, where `exclude` holds video ids left out before the median.
- Produces: `searchVideos(api, q, perQuery, window?)`. With a window it adds `order: 'viewCount'` and `publishedAfter` (now minus `window.days`).
- `scout/src/yt/search.ts` keeps exporting `WEEK` and `MONTH` with the same shape (`WEEK = WINDOWS.week`), so `discovery.ts` is untouched.

- [ ] **Step 1: Write the failing tests**
  - `search with window "month" asks yt-dlp for the results page with the month filter`. The fake yt-dlp records its target. Assert it equals `https://www.youtube.com/results?search_query=q&sp=CAMSBAgEEAE%3D` and that the args hold `--playlist-end 40` for `perQuery: 40`.
  - `a window search and a plain search of the same query use different cache files`. Run both and assert two `search-*.json` files.
  - `an unknown window fails with a message naming it`. `window: 'year'` gives exit code 1 and stderr containing `window "year"`.
  - `baseline leaves out the excluded ids`. Entries have views [100, 100, 100, 100, 100, 9000] (all 600 s) and `exclude` holds the 9000 one. Assert `{ median: 100, videos: 5 }`.
  - `baselineExcludesHit scores a breakout against the rest of its channel`. Use a fake channel listing where the hit itself is one of 6 uploads. Assert the hit's `channelMedian` equals the median of the other 5.
  - Scout: `WEEK and MONTH come from the finder's windows` asserts `WEEK.sp === 'CAMSBAgDEAE%3D'` and `MONTH.days === 30`.

- [ ] **Step 2: Run them and see them fail**

  Run: `YT_TEST_JOBS=6 taskpolicy -c utility node --test tools/outliers/test/search.test.mjs tools/outliers/test/score.test.mjs`
  Expected: the five new tests fail. The old ones pass.

- [ ] **Step 3: Implement**

  In `searchOne`, a window turns the target into the results URL and adds `--playlist-end <perQuery>`. Add the window name to the cache key (`key(q + cfg.perQuery + (cfg.window ?? ''))`). The API fallback passes the window through. Check `cfg.window` against `WINDOWS` at the start of `search` and `fail()` with `window "<value>" is not one of week, month`. With `baselineExcludesHit`, pass the set of hit ids for that channel as `exclude`.

- [ ] **Step 4: Run them and see them pass**

  Run: `YT_TEST_JOBS=6 taskpolicy -c utility node --test tools/outliers/test/*.test.mjs && (cd scout && npx vitest run tests/yt/search.test.ts tests/yt/discovery.test.ts)`
  Expected: all pass.

- [ ] **Step 5: Commit** with the message `Outlier finder can search one upload-date window and leave a hit out of its own baseline`.

### Task 2: Sweep searches and filters in the channel config

**Files:**
- Modify: `scout/src/config.ts:158,196` (`Sources.sweepQueries`)
- Modify: `scout/src/idea/config.ts` (`IdeaConfig.sweep`, add `'sweep'` to `NEEDS_REASON`)
- Modify: `channels/agent-devlog/scout/sources.yaml`, `channels/agent-devlog/scout/idea.yaml`
- Modify: every other channel's `idea.yaml` under `channels/*/scout/` (the loader requires the block), and any idea.yaml fixture the tests use
- Test: `scout/tests/config.test.ts`, `scout/tests/idea/config.test.ts`

**Interfaces:**
- Produces: `Sources.sweepQueries: string[]` (`[]` when absent).
- Produces: `IdeaConfig.sweep: { maxAgeDays: number; minSubs: number; maxSubs: number; minScore: number; minViews: number; reuseDays: number; reason: string }`.

- [ ] **Step 1: Write the failing tests**
  - `loadSources reads sweepQueries` gives the list from a yaml fixture, and `[]` when the key is absent.
  - `loadIdeaConfig reads the sweep block` gives `{ maxAgeDays: 30, minSubs: 1000, maxSubs: 50000, minScore: 5, minViews: 10000, reuseDays: 7 }` from the real `channels/agent-devlog/scout/idea.yaml`.
  - `loadIdeaConfig refuses a sweep block with no reason` throws `sweep has no reason`.
  - `agent-devlog sweep searches are broad`. The real `sources.yaml` has at least 25 `sweepQueries`, and fewer than a third of them contain `ai` or `agent` as a word.

- [ ] **Step 2: Run them and see them fail.** Run `cd scout && npx vitest run tests/config.test.ts tests/idea/config.test.ts`. The new tests fail.

- [ ] **Step 3: Implement.** Add the loader fields. Write about 30 `sweepQueries` covering games, making, hacks, experiments, challenges and a few AI builds, per the spec. The `sweep` block's reason says: "the sweep looks for formats winning on channels up to 50k in the last month; 5x and 10k views keep tiny-channel noise out; starting guesses until the channel's own results replace them". Copy the same block into the other channels' idea.yaml files.

- [ ] **Step 4: Run them and see them pass.** Run `cd scout && npx vitest run`. Everything passes.

- [ ] **Step 5: Commit** with the message `Channel config holds the sweep searches and the breakout filters`.

### Task 3: Budget reserve for the sweep's API calls

**Files:**
- Modify: `scout/src/yt/broker.ts` (`AnswerOptions`, `answer`, `serveApi`)
- Modify: `scout/src/idea/run.ts:78` (record the gather's units)
- Modify: `scout/src/idea/sample.ts:35` (`runFoundationFinder` takes broker options)
- Test: `scout/tests/yt/broker.test.ts`, `scout/tests/idea/run.test.ts`

**Interfaces:**
- Produces: `AnswerOptions { allowSearch?: boolean; reserve?: number; stats?: ApiStats }` with `ApiStats = { calls: number; refused: Partial<Record<Why, number>> }`. When `reserve` is set, a call is answered `budget` (message `kept back for idea-gather`) once `projectUnitsToday() + UNIT_COST[method] > config.ytDailyBudget - SEARCH_RESERVE - reserve`. Every answer counts into `stats`.
- Produces: `runFoundationFinder(configPath: string, opts?: AnswerOptions): Promise<void>`. The `FinderRun` type gains the optional second argument.
- Produces: `gatherReserve(): number` in `scout/src/idea/run.ts`. It returns the health_state value `idea_gather_units_max` as a number, else `430`.
- Produces: `gatherIdea` stores `max(old, unitsUsedToday(after) - unitsUsedToday(before))` under `idea_gather_units_max` after its sample.

- [ ] **Step 1: Write the failing tests**
  - `answer refuses a call that would eat into the reserve`. With budget 10000, 9000 units logged and reserve 600, a `videos` call is answered `ok: false, reason: 'budget'`. With reserve 0 it is answered.
  - `answer counts refusals into stats`.
  - `gatherReserve is 430 with no recorded gather`, then `idea_gather_units_max = '812'` gives 812.
  - `gatherIdea records its units`. A fake finder run logs 3 `videos` units through ytGet's logging path, or writes `quota_log` rows directly. Assert the stored max is 3 and that a smaller later gather does not lower it.

- [ ] **Step 2: Run them and see them fail.** Run `cd scout && npx vitest run tests/yt/broker.test.ts tests/idea/run.test.ts`.

- [ ] **Step 3: Implement** the checks above. The reserve check sits in `answer` before `ytGet`, so the finder's own fallback to yt-dlp takes over.

- [ ] **Step 4: Run them and see them pass.** Run `cd scout && npx vitest run`.

- [ ] **Step 5: Commit** with the message `Scout broker can keep units back, and idea-gather records what it spent`.

### Task 4: `yt scout sweep`

**Files:**
- Create: `scout/src/session/sweep.ts`
- Modify: `scout/src/db.ts` (two tables)
- Modify: `scout/src/index.ts` (`--sweep [--fresh]`)
- Modify: `scout/justfile` (`sweep *args:` recipe, `[positional-arguments]`, calling `npx tsx src/index.ts --sweep "$@"`)
- Modify: `tools/yt/lib/dispatch.mjs:60-64` (`sweep: '*'`)
- Test: `scout/tests/session/sweep.test.ts`, `tools/yt/test/` dispatch test if one lists recipes

**Interfaces:**
- Consumes: `WINDOWS` (Task 1), `Sources.sweepQueries` and `IdeaConfig.sweep` (Task 2), `runFoundationFinder(cfg, opts)`, `gatherReserve()` and `ApiStats` (Task 3), `toNicheVideo` and `importOutliers` (existing).
- Produces the tables:
  ```sql
  CREATE TABLE IF NOT EXISTS sweeps (id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT, finished_at TEXT,
    status TEXT, reason TEXT, units INTEGER, searches INTEGER, kept INTEGER);
  CREATE TABLE IF NOT EXISTS sweep_breakouts (sweep_id INTEGER, video_id TEXT, title TEXT, channel TEXT, subs INTEGER,
    views INTEGER, score REAL, upload_date TEXT, queries TEXT, PRIMARY KEY (sweep_id, video_id));
  ```
  `status` is one of `running`, `ok`, `partial`, `failed`.
- Produces: `interface Sweep { id: number; startedAt: string; finishedAt: string | null; status: 'running' | 'ok' | 'partial' | 'failed'; reason: string; units: number; searches: number; kept: number }`.
- Produces: `interface Breakout { videoId: string; title: string; channel: string; subs: number; views: number; score: number; uploadDate: string; queries: string[] }`.
- Produces: `pickBreakouts(rows: unknown[], f: IdeaConfig['sweep'], now: Date): { kept: Breakout[]; dropped: { noDate: number; noSubs: number } }`.
- Produces: `latestSweep(now: Date): Sweep | null` (a `running` row older than 3 h is reported as `failed`, reason `did not finish`), and `sweepBreakouts(id: number): Breakout[]` (best score first).
- Produces: `runSweep(now: Date, o: { fresh?: boolean; run?: FinderRun; sources?: Sources; cfg?: IdeaConfig; log?: (l: string) => void }): Promise<Sweep>`.

The flow of `runSweep`, in order:
1. If `latestSweep` is `ok` or `partial` and younger than `reuseDays` and `!fresh`, log `sweep from <date>, <age> old, <kept> breakouts; --fresh to sweep again` and return it.
2. If `sweepQueries` is empty, throw `no sweepQueries in <sources.yaml path>`.
3. Log the estimate: `<n> searches x 2 windows, about <minutes> min and up to <units> API units; <reserve> units kept back for idea-gather`. Units are the last sweep's units, else `n * 2 * 27`. Minutes use a `SECONDS_PER_SEARCH` constant that the builder sets from one timed real search.
4. Insert a `running` row.
5. Run the finder for `week` and `month` at the same time. Each run gets its own config in `<reportsDir>/.sweep/<window>/config.json`: `{ queries, out, cache: <reportsDir>/.finder-cache, window, perQuery: 40, minViews: f.minViews, minDurationSec: 180, maxFollowers: f.maxSubs, top: 1000, thumbs: false, baselineExcludesHit: true }`. Each run gets `{ reserve: gatherReserve(), stats }`.
6. Merge both outputs, then `pickBreakouts`. Store the kept rows in `sweep_breakouts`, then `importOutliers(rows, 'sweep', now)` for the kept rows only.
7. Finish the row. `ok` means both runs finished, no `budget` or `quota` refusals, and no `detail-problems.json`. Otherwise `partial`, with the reason joined from each cause (`week search failed: <msg>`, `<n> API calls refused: budget`, `no details for <n> videos: <reason>`, `<n> hits had no date, <m> no subscriber count`). `failed` means both runs failed or nothing came back. A thrown error still finishes the row as `failed` with the message.

- [ ] **Step 1: Write the failing tests** (fake `FinderRun` that writes a fixture `outliers.json`)
  - `pickBreakouts keeps only rows inside every filter`. One row passes. One fails each of these: age 31 days, subs 900, subs 60000, score 4.9, views 9999. Assert exactly the passing one is kept.
  - `pickBreakouts drops rows with no date or no subscribers and counts them` gives `dropped: { noDate: 1, noSubs: 1 }`.
  - `a video found by both windows and two searches is one breakout with both queries`.
  - `runSweep stores breakouts that resolve as o: refs`: `packagingOutlier(id).queries` contains the sweep query.
  - `a later idea import keeps the sweep rows`. After `importOutliers([sameIdOtherQuery], 'idea', now)`, `sweepBreakouts` is unchanged and `packagingOutlier(id).queries` holds both queries.
  - `a sweep younger than reuseDays is reused, --fresh runs again`. Count the fake finder calls: 0, then 2.
  - `a stale running row does not block`. Insert `running` 4 h ago and assert `latestSweep` reports `failed`.
  - `a failed window makes the sweep partial with the reason` gives `status 'partial'` and a reason containing `week search failed`.
  - `budget refusals make the sweep partial`. The fake run bumps `stats.refused.budget`.
  - `no sweepQueries fails with the file path` and leaves no `ok` row.
  - Dispatch: `scoutArgsError(['sweep'])` and `scoutArgsError(['sweep', '--fresh'])` are both `null`.

- [ ] **Step 2: Run them and see them fail.** Run `cd scout && npx vitest run tests/session/sweep.test.ts`.

- [ ] **Step 3: Implement** `sweep.ts`, the tables, the `--sweep` branch in `session()` (prints the final status line `sweep <status>: <kept> breakouts from <searches> searches, <units> units<; reason>` and sets exit code 1 only for `failed`), the recipe and the dispatch entry.

- [ ] **Step 4: Run them and see them pass.** Run `cd scout && npx vitest run && npx tsc --noEmit`, then `YT_TEST_JOBS=6 taskpolicy -c utility node --test tools/yt/test/*.test.mjs`.

- [ ] **Step 5: Commit** with the message `yt scout sweep finds recent breakouts on channels under 50k and stores them as outliers`.

### Task 5: The pack shows breakouts first and hides old outliers

**Files:**
- Modify: `scout/src/session/pack.ts:105-115`
- Modify: `scout/src/session/outliers.ts:74` (`packagingOutliers`)
- Test: `scout/tests/session/pack.test.ts`, `scout/tests/session/packaging.test.ts`

**Interfaces:**
- Consumes: `latestSweep`, `sweepBreakouts` (Task 4).
- Produces: `packagingOutliers(limit: number, o?: { now?: Date; maxAgeDays?: number }): PackagingOutlier[]`. With `maxAgeDays`, rows with no `upload_date` or one older than that are left out. `packagingOutlier(id)` is unchanged.

- [ ] **Step 1: Write the failing tests**
  - `the pack opens with breakouts on channels under 50k`. The first `## ` heading of `buildPack` is `Breakouts on channels under 50k`. It has a status line `sweep <date>, <status>, <kept> breakouts<, reason>`, and rows grouped under the query that found them (`### <query>`). Each row reads `- o:<id> · <channel> (<subs> subs): <title> · <views> views · <score>x usual · <date>`.
  - `with no sweep in reuseDays the section says so and names the command`: `no sweep in the last 7 days (run yt scout --channel <id> sweep)`.
  - `a partial sweep shows its reason in the status line`.
  - `packaging outliers older than 12 months or undated stay out of the pack`. Store rows from 2022, with no date, and from last month. Only last month's shows. `packagingOutlier` still finds the 2022 one.

- [ ] **Step 2: Run them and see them fail.** Run `cd scout && npx vitest run tests/session/pack.test.ts tests/session/packaging.test.ts`.

- [ ] **Step 3: Implement.** A breakout found by several queries goes under its first query only. Cap the section at 40 rows. The pack call is `packagingOutliers(15, { now, maxAgeDays: 365 })`.

- [ ] **Step 4: Run them and see them pass.** Run `cd scout && npx vitest run`.

- [ ] **Step 5: Commit** with the message `Scout pack leads with the sweep's breakouts and drops outliers older than a year`.

### Task 6: `/yt:idea` and the how-to

**Files:**
- Modify: `commands/idea.md:46-53` (No argument: scout)
- Modify: `docs/how-to/find-an-idea.md` (new `## The YouTube sweep` part)
- Test: the existing command/rules tests (`tools/yt/test/*.test.mjs`) still pass. If a test checks that every scout recipe named in `commands/` exists, it now covers `sweep`.

- [ ] **Step 1: Edit `commands/idea.md`**
  - Step 1 becomes this. Run `yt scout --channel <id> sweep` as a background process, and say the time it prints. Then run `yt scout --channel <id> scout`. Wait for the sweep to exit, then read the pack.
  - Add: when the pack's breakouts section has at least 3 rows, at least 3 of 5 pitches start from a breakout. Such a pitch cites it as `o:<id>`, says why it worked in `outlierWhy` and how the lane changes it in `twist`, and puts the query it sits under among its own `searches`.
  - Add: a partial or empty sweep does not stop the scout. The summary to the owner says what the sweep found and the reason it printed.
- [ ] **Step 2: Write the how-to part.** Cover what it searches (`sweepQueries` in `sources.yaml`, both windows), each filter with its reason (from `idea.yaml` `sweep`), the 7-day reuse and `--fresh`, the reserve for idea-gather, the measured time and the units of the first real run (Step 4). Plain sentences, no em-dashes.
- [ ] **Step 3: Run the full suite**

  Run: `cd ~/Desktop/web/youtube/yt-worktrees/youtube-sweep && YT_TEST_JOBS=6 taskpolicy -c utility node tools/core/run-tests.mjs`
  Expected: 0 failures.

- [ ] **Step 4: One real sweep** (network and API units, no upload). First check `pgrep -fl "ffmpeg|hyperframes"` and that OBS is not recording. Then run `time ~/Desktop/web/youtube/video-editing/bin/yt scout --channel agent-devlog sweep --fresh` from the worktree. Record the minutes, units and breakout count in the how-to. Set `SECONDS_PER_SEARCH` if the estimate was off by more than half. Run `yt scout --channel agent-devlog pack | head -60` to see the section.
- [ ] **Step 5: Check for names and dashes.** Grep the files changed against main for the runtime name, the vendor name and the em-dash character (type all three yourself; never put the names in a commit command). Expected: no hits.
- [ ] **Step 6: Commit** with the message `Idea scout starts from the YouTube sweep; how-to explains the sweep`.
