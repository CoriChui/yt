# yt refs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `yt refs`, which collects about 20 concept-matched outlier videos (plus up to 10 trending ones), fetches each once into a shared library outside git, measures and codes them on one versioned rubric, and writes a report that the idea, packaging and hook steps read as evidence.

**Architecture:** A new Node tool `tools/refs/` dispatched as `yt refs`. Study files (ids, titles, numbers, field values) live in the video folder's `refs/`; heavy per-video files live in the library `<outputBase>/_study/<id>/refs/`. Agent work (concept scores, coded fields) follows the `yt rea` shape: the CLI writes a brief and stops, the lead starts the agent, the same command run again checks and stores the answer. Proven candidates reuse `yt outliers search`; trending uses yt-dlp date-filtered search plus channel RSS.

**Tech Stack:** Node >= 22.12 ESM, `node:test`, ajv 8.20.0, yt-dlp (brew), parakeet-mlx (uv tool), whisper-cli (VAD fallback), ImageMagick 7, Swift Vision helpers (OCR exists; face is new), Supadata HTTP API, Keychain via `security`.

**Spec:** `workspace/features/outlier-reference-study/spec.md` (approved 2026-12-17). Evidence: the runtime's reports folder (reports/2026-12-16-outlier-reference-study-research.md).

## Global Constraints

- Never write another channel's video, frames, thumbnails, transcript text or description text into a git repo or a git video folder. Video folders get ids, titles, numbers and field values only. Briefs that quote transcripts or descriptions go in the library area, never in `refs/`.
- Library root: `<config.paths.outputBase>/_study/`. Per video: `_study/<id>/refs/`. Shared files: `_study/_refs/`. Refuse any library or `--out` path where `insideGit()` (`tools/study/lib/study.mjs`) is true.
- Every library record carries `schema_version` (1), `rubric_version`, `fetched_at` (ISO) and `lane` (`proven` | `trending` | `control`).
- Never refetch a library video unless `--refresh`, except the single trending re-fetch at 14 days old.
- No flow stage and no gate. Flow gets one `warning:` line; record-prep gets one ask.
- Thresholds go in `config/defaults.json` under `refs`, each with a `why`. Trending cut-offs say "provisional until 2 or 3 live runs" in their `why`.
- Never present one median as the target. Under 60% agreement on a one-of field prints `no consensus`.
- Secrets: `apify-api-token`, `supadata-api-key` read with `security find-generic-password -s <name> -w` at call time; never in files, args echoed to logs, or error text.
- `fetch` and `deep` refuse while OBS records (`isRecording` from `hooks/lib/context.mjs`). `deep` runs inside `withHeavy` (`tools/core/lib/heavy-lock.mjs`). Child processes for ffmpeg, parakeet and whisper run under `taskpolicy -c utility`, ffmpeg with `-threads 8`.
- Captions: never request plain `en` first; written subs, then `en-orig`, json3.
- Sprite tile refs are `p:<sheet>-<tile>`; transcript refs are `t:<sec>`. Fact refs are `refs:<field>` (set) and `refs:<videoId>#<field>` (one video).
- Tests in `tools/refs/test/*.test.mjs`, run with `YT_TEST_JOBS=6 npm test -- tools/refs/test/<file>`. Tests never hit the network: every fetcher takes a seam (`spawn`, `fetch`, `run`).
- Outward text (docs, agent files, report.md) has no em-dashes and no bold mini-headers.
- Every commit step: show the owner the message and the files and wait for their yes. No attribution lines.

## Review Focus

1. YouTube refuses mid-run (429, bot check) after some videos are fetched. Expect: the fetched ones are stored, the rest are listed as `blocked`, a rerun fetches only what is missing, and after 5 refusals in a row the run stops asking. Test owned by Task 9.
2. A video with no heatmap, no `sb0` storyboard, or no speech. Expect: `heatmap: null` with `heatmap_reason`, the best storyboard level present, transcript `source` recorded with few or zero words, measures for that field `null` with a reason, and the coder brief says what is missing. Tests owned by Tasks 9, 10, 11.
3. Run inside a git folder with `--out` pointing into git, or an output base configured inside git. Expect: refusal before any network call. Test owned by Task 2.
4. Files written by hand before the tool existed (the snake-game session's study) or by an older rubric. Expect: they are read; a record with no `schema_version` is treated as version 1 and listed by `status` as `hand-made`; stale fields are listed, not dropped. Test owned by Task 2 and Task 17.
5. `--format shorts`. Expect: multiple from the Shorts listing and `UUSH` feed, no long videos mixed in, heatmap and storyboards treated as optional. Test owned by Tasks 5 and 8.

## Changes from the hand-run Snake study (2026-12-17)

The snake-game session ran the study by hand on 32 videos in these formats. These rulings override the task text below.
- One "cannot tell" option word everywhere: `unclear` (also in `peak_kinds`). Task 13 updates the rubric.
- The last sprite sheet is cropped: a sheet's tile rows come from its image height, not `snapshot.storyboard.rows` alone (Tasks 9, 12, 13).
- `snapshot.json` keeps yt-dlp's `language`; `transcript.json` gets `language`. parakeet-mlx is English only: a non-English video skips it and goes to Supadata, then captions; if all fail, `reason: "not English: parakeet is English only"` (Tasks 9, 10).
- The audio download retries on HTTP 403 with format `ba/b` and the android_vr client (Task 10).
- `style_music_under_talk` moves to source `deep`: a transcript cannot show music (Tasks 13, 16).
- A proven video needs a multiple of at least 3 (`refs.proven.minMultiple: 3`); the owner kept this after the hand-run study (Task 8).

---

## File map

```
tools/refs/refs.mjs                 entry: usage comment, argument parsing, subcommands
tools/refs/lib/paths.mjs            study dir, library dir, shared dir, git refusal
tools/refs/lib/records.mjs          versioned JSON read/write for study and library files
tools/refs/lib/stats.mjs            median, quartiles, cluster bootstrap, shares, consensus, kappa
tools/refs/lib/inputs.mjs           the three front doors -> queries.json
tools/refs/lib/rss.mjs              channel feed fetch and parse
tools/refs/lib/baseline.mjs         the multiple: listing + feed ages
tools/refs/lib/proven.mjs           proven candidates: existing finder rows + yt outliers search
tools/refs/lib/trending.mjs         trending candidates: date-filtered search + feeds
tools/refs/lib/finder.mjs           finder brief, concept.json check, set picking -> set.json
tools/refs/lib/fetch.mjs            wave 1: snapshot, thumbnail, sprites, controls, refetch rule
tools/refs/lib/transcript.mjs       the transcript ladder
tools/refs/lib/measures.mjs         text measures: title, pace, heatmap, reach
tools/refs/lib/image.mjs            image measures: OCR words, face, colours, contrast, tile change
tools/refs/face/face.swift          Vision face count helper (compiled on first use, like OCR)
tools/refs/lib/coder.mjs            coder briefs, answer check, store, hook tags, calibration
tools/refs/lib/report.mjs           report.json and report.md
tools/refs/lib/deep.mjs             wave 2 on yt rea
tools/refs/lib/status.mjs           status lines and the flow warning
tools/refs/test/*.test.mjs, tools/refs/test/fixtures/
config/refs-rubric.json             the rubric
config/defaults.json                refs thresholds
schema/refs-*.schema.json           concept, coder answer, set, snapshot
agents/refs-finder.md, agents/refs-coder.md
docs/how-to/study-reference-videos.md
Modified: tools/yt/lib/dispatch.mjs, tools/outliers/lib/windows.mjs(+.d.mts), tools/outliers/lib/cache.mjs,
tools/outliers/outliers.mjs, tools/hook/lib/score.mjs, tools/hook/lib/refs.mjs, schema/hook-candidates.schema.json,
tools/packaging/lib/candidates.mjs, tools/flow/flow.mjs, tools/doctor/doctor.mjs, tools/doctor/lib/checks.mjs,
skills/record-prep/SKILL.md, commands/idea.md, commands/candidates.md, commands/hook.md (or the hook skill that tags outliers)
```

## File formats (shared with the hand-run study; Task 2 owns the schemas)

Study, `refs/` in the video folder (or `--out`):
- `queries.json`: `{schema_version, format: "long"|"shorts", channel, queries: [{q, from: "pitch"|"idea"|"owner"|"lane"|"finder"}], hash}`. `hash` = sha256 of the sorted `q` list + format, first 12 hex.
- `candidates.json`: `{schema_version, queries_hash, made_at, rounds, rows: [Candidate]}`. Candidate: `{id, title, channel, channel_id, view_count, duration, published_at|null, age_days|null, lane, queries: [q], multiple|null, baseline: {median, videos, age_skip: "feed"|"feed-capped"|"count"}|null, velocity|null, drop: null|"<reason>"}`.
- `concept.json`: `[{id, score: 0|1|2|3, reason}]` (finder answer; reason is our words, never a quote).
- `more-queries.json` (optional, finder): `["q", ...]`.
- `set.json`: `{schema_version, made_at, format, proven: [{id, channel_id, multiple, age_days, concept}], trending: [{id, channel_id, velocity, ratio, age_hours}], controls: [{id, channel_id, of}], short: null|"<n> kept of <target>"}`.
- `report.json`, `report.md` (Task 15).

Library, `_study/<id>/refs/`:
- `snapshot.json` (Task 9), `transcript.json` (Task 10), `thumb.jpg`, `sprites/sb-NN.jpg`, `measures.json` (Tasks 11, 12), `coded.json` (Task 13), `deep.json` (Task 16).

Shared, `_study/_refs/`: `search/<queries hash>/` (outliers search output and cache), `briefs/<study key>/` (finder and coder briefs and answers), `calibration.json`, `deep-<time>.log`. `<study key>` = the video folder's slug, or for `--out` the sha256 of the absolute path, first 12 hex.

---

### Task 1: Outliers seams (today window, shared listing cache path)

**Files:**
- Modify: `tools/outliers/lib/windows.mjs`, `tools/outliers/lib/windows.d.mts`, `tools/outliers/lib/cache.mjs`, `tools/outliers/outliers.mjs:82-93`
- Test: `tools/outliers/test/search.test.mjs` (extend), new `tools/outliers/test/cache.test.mjs`

**Interfaces:**
- Produces: `WINDOWS.today = {days: 1, sp: 'CAMSBAgCEAE%3D'}`; `channelCacheFile(cacheDir: string, channelUrl: string, limit: number|null): string` exported from `cache.mjs`, same file names as today (`channel-<sha256(url + (limit ?? 'all')) first 12 hex>.json`).

- [ ] **Step 1: Failing tests.** `WINDOWS.today.sp === 'CAMSBAgCEAE%3D'` and `days === 1`; `channelCacheFile('/c', 'https://www.youtube.com/channel/UCx', 35)` equals the path `outliers.mjs` writes today for the same input (compute the expected with the current inline formula in the test).
- [ ] **Step 2: Run** `YT_TEST_JOBS=6 npm test -- tools/outliers/test/cache.test.mjs tools/outliers/test/search.test.mjs`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement.** Add `today` to both files. Move the `key` + `channelFile` formula into `cache.mjs` as `channelCacheFile`; `outliers.mjs` imports it (no behaviour change). The scout's `WINDOW_NAMES` stays week and month.
- [ ] **Step 4: Run** the two files and `tools/outliers/test/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `outliers: today window, shared channel cache path`.

### Task 2: Skeleton, paths, records, config, rubric

**Files:**
- Create: `tools/refs/refs.mjs`, `tools/refs/lib/paths.mjs`, `tools/refs/lib/records.mjs`, `config/refs-rubric.json`, `schema/refs-set.schema.json`, `schema/refs-concept.schema.json`, `schema/refs-snapshot.schema.json`, `schema/refs-coded-answer.schema.json`
- Modify: `tools/yt/lib/dispatch.mjs` (`refs: 'refs/refs.mjs'`), `config/defaults.json` (add `refs`)
- Test: `tools/refs/test/paths.test.mjs`, `tools/refs/test/records.test.mjs`, `tools/refs/test/rubric.test.mjs`

**Interfaces:**
- Produces:
  - `studyDir({root: string|null, out: string|null}): string` returns `<root>/refs` or `path.resolve(out)`; throws `"yt refs: outside a video folder, give --out <dir> (not in git)"` when both null; throws containing `"inside a git repo"` when `out` is inside git.
  - `libraryRoot(config): string` = `<outputBase>/_study`; throws containing `"inside a git repo"` when inside git.
  - `libraryDir(config, id: string): string` = `<libraryRoot>/<id>/refs`; rejects ids not matching `/^[A-Za-z0-9_-]{11}$/`.
  - `sharedDir(config): string` = `<libraryRoot>/_refs`.
  - `studyKey({root, out}): string`.
  - `readRecord(file, {kind}): object|null` (null when missing; adds `schema_version: 1, hand_made: true` when the field is missing); `writeRecord(file, value): void` (atomic via `writeJsonAtomic`, pretty JSON with trailing newline, stamps `schema_version: 1` when absent).
  - `loadRubric(): {version: number, fields: Field[]}` with Field `{id, group, source: "tool"|"model"|"deep", type: "number"|"bool"|"oneof"|"list"|"text", options?: string[], v: number, question?: string, how?: string}`; `rubricField(id)`.
  - `refsConfig(config)`: merged `config.refs`.

`config/defaults.json` `refs` (values from the spec; each with a `why`):
```
proven: {pull: [30, 40], keep: [20, 24], minAgeDays: 14, maxAgeDays: 1095, recentDays: 365, recentShare: 0.5,
         perChannel: 2, baselineVideos: 30, baselineMin: 10, baselineSkipDays: 28, baselineFloor: 1000, rankCap: 100}
trending: {minAgeHours: 6, maxAgeDays: 7, minViews: 100000, ratio: 3, ratioMinViews: 20000, velocityFloorHours: 6,
           perChannel: 3, rows: 10, maxDurationSec: 7200, feedBaselineMinAgeDays: 7, feedBaselineMin: 5, perQuery: 15}
concept: {keepScores: [2, 3], extraRounds: 2}
controls: {perChannel: 3}       why: "3 ordinary videos nearest the channel median per proven channel: enough for a pair, cheap (metadata and thumbnail only)"
report: {consensus: 0.6, minGroup: 8, bootstrapDraws: 2000, seed: 7}
coding: {agreementGate: 0.667, calibrate: [40, 60], spotCheck: 3, batch: 5}
picture: {tileChangeDiff: 0.12}  why: "mean absolute grey difference (0..1) of 32x18 tiles; provisional, set on the first study"
deep: {n: 5, min: 3}
```

`config/refs-rubric.json`, `version: 1`. Field ids are fixed here because report, coder and fact refs all use them:
- tool: `views`, `multiple`, `age_days`, `likes_per_view`, `comments_per_view`, `followers`, `length_sec`, `title_chars`, `title_number`, `title_time_frame`, `title_ai_named`, `title_first_person`, `thumb_words`, `thumb_face`, `thumb_colours`, `thumb_contrast`, `pace_wpm`, `pace_connectives_contrast`, `pace_connectives_and`, `chapters`, `heatmap_peaks`, `heatmap_open_max`, `picture_change_share`, `picture_colours`.
- model, oneof with options (each list ends with `unclear`): `format` [race, challenge, build, experiment, tutorial, reaction, unclear]; `hook_family` (options = the channel's `yt hook families` at code time, plus `unclear`; type `oneof`, `options: "hook.families"`); `hook_stake_sec` (number or null); `hook_first20` [screen, face, gameplay, graphics, mixed, unclear]; `story_attempts` (number); `story_turn` [none, setback, reveal, rule-change, rival, unclear]; `peak_kinds` (list of 3 from [reveal, fail, twist, labelled-difference, joke, other, cannot-tell]); `ending` [win, loss, cliffhanger, verdict, open, unclear]; `packaging_fit` [yes, partly, no, unclear]; `style_face` [yes, no, unclear]; `style_narration` [voiceover, on-camera, captions-only, none, unclear]; `style_edit` [meme-heavy, clean, raw, unclear]; `style_music_under_talk` [yes, no, unclear]; `picture_main` [screen, face, gameplay, graphics, mixed, unclear] (the classifier is left to the coder).
- deep: `shot_median_sec`, `shot_p25_sec`, `shot_p75_sec`, `grade`, `sound_changes`, `beats`.

- [ ] **Step 1: Failing tests.**
  - `studyDir({root: null, out: <tmp in a fake git dir>})` throws `/inside a git repo/` (make the fake with `fs.mkdirSync(<tmp>/.git)`).
  - `libraryDir(cfg, '../x')` throws; `libraryDir(cfg, 'ZKU21Kr6-yI')` ends with `/_study/ZKU21Kr6-yI/refs`.
  - `readRecord` on `{"proven": []}` returns `schema_version: 1, hand_made: true`.
  - Rubric: every field has a unique id and a `v`; every `oneof` has `options` that end with `unclear` (or `cannot-tell` for `peak_kinds`); every `model` field has a `question`.
  - `yt refs` with no args prints the usage and exits 2; `yt refs nope` exits 2 naming the subcommands.
- [ ] **Step 2: Run** `YT_TEST_JOBS=6 npm test -- tools/refs/test/`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the files above. The usage comment in `refs.mjs` is the spec's Commands block plus `--out <dir>` and `--refresh`; `helpText` reads it.
- [ ] **Step 4: Run** the refs tests and `tools/yt/test/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: skeleton, paths, records, rubric and config`.

### Task 3: Stats

**Files:** Create `tools/refs/lib/stats.mjs`; Test `tools/refs/test/stats.test.mjs`

**Interfaces:**
- Produces: `quantile(xs, q): number|null` (linear, type 7); `summary(xs): {n, median, p25, p75}`; `clusterBootstrap(rows: {value, cluster}[], {draws, seed, log = false}): {lo, hi}|null` (resample clusters with replacement, median per draw, 2.5 and 97.5 percentiles; log scale when `log`; null under 3 clusters; seeded mulberry32 so results repeat); `shares(values: string[]): {option: {n, share}}`; `consensus(values, threshold): {option, share}|null` (null when the top share is under threshold); `cohenKappa(a: string[], b: string[]): {kappa, agreement, n}`.

- [ ] **Step 1: Failing tests.** `summary([1,2,3,4])` gives `{n: 4, median: 2.5, p25: 1.75, p75: 3.25}`. `consensus(['a','a','b','c','a'], 0.6)` is `{option: 'a', share: 0.6}`; `consensus(['a','b','a','b','c'], 0.6)` is null. `cohenKappa(['x','x','y','y'], ['x','x','y','y']).kappa === 1`; `cohenKappa(['x','y','x','y'], ['x','x','y','y']).kappa === 0`. Same seed gives the same interval twice; under 3 clusters gives null.
- [ ] **Step 2: Run** `YT_TEST_JOBS=6 npm test -- tools/refs/test/stats.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: stats`.

### Task 4: Inputs (three front doors)

**Files:** Create `tools/refs/lib/inputs.mjs`; Test `tools/refs/test/inputs.test.mjs` with fixtures `fixtures/pitch.json`, `fixtures/sweep-queries.json`

**Interfaces:**
- Consumes: the pitch as `yt hook` reads it (`readPitch` in `tools/hook/lib/refs.mjs`), the idea folder from `video.json` `idea.report`'s directory (`<dir>/evidence.json` `idea.searches`), channel config `scout.sweepQueries` and the newest pack's "Themes this week" terms (read the same file the scout's pack writes; if not found, `--lane` uses sweep queries only and says so).
- Produces: `buildQueries({root, config, owner: string[], lane: boolean, format, readPitch, readIdea, readLane}): QueriesDoc` (shape in File formats). Order: owner, pitch `packaging.query`, idea searches, lane; duplicates (case and space folded) dropped, first `from` kept. Throws `"no queries: give --query, --lane, or run in a video folder with a pitch"` when empty.

- [ ] **Step 1: Failing tests.** Fixture pitch with `packaging.query: "ai plays snake"` and idea searches `["google snake", "AI Plays Snake"]` gives queries `ai plays snake (pitch)`, `google snake (idea)`, and no duplicate; `owner: ['x']` puts `x` first with `from: 'owner'`; hash is stable when only the order changes.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: queries from pitch, owner and lane`.

### Task 5: Feeds and the multiple

**Files:** Create `tools/refs/lib/rss.mjs`, `tools/refs/lib/baseline.mjs`; Test `tools/refs/test/baseline.test.mjs`, fixtures `fixtures/feed.xml`, `fixtures/listing.json`

**Interfaces:**
- Produces:
  - `feedUrl(channelId, format): string`: long `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF<id.slice(2)>`, shorts `UUSH`, `all` uses `channel_id=`.
  - `parseFeed(xml): {id, published_at, views}[]` (regex over `<entry>`: `yt:videoId`, `published`, `media:statistics views`; no XML dependency).
  - `fetchFeed(channelId, format, {fetch = globalThis.fetch}): Promise<FeedRow[]|null>` (null on non-200).
  - `multipleOf({hit, listing, feed, otherHits: Set, now, cfg}): {multiple, median, videos, age_skip}|{multiple: null, why}`. Baseline: listing entries in order, same format only (long: duration >= 61; shorts: listing is the Shorts listing), drop the hit and `otherHits`, drop entries whose feed `published_at` is under `baselineSkipDays` old; if every feed row is under that age, also drop the first `feed.length` listing entries and set `age_skip: 'feed-capped'`; with no feed, drop the newest 5 and set `age_skip: 'count'`. Take the first `baselineVideos` left. Fewer than `baselineMin` gives `why: 'baseline under 10 videos'`; median under `baselineFloor` gives `why: 'baseline median under 1000 views'`.
  - `rankKey(multiple, cap)`: `Math.log10(Math.min(multiple, cap))`.
- Listing source: the `channel-*.json` file under any search cache dir (`channelCacheFile`), else one `yt-dlp --flat-playlist -J --playlist-end <baselineVideos + 15>` call on `/videos` (or `/shorts`) cached in `sharedDir/listings/`.

- [ ] **Step 1: Failing tests.**
  - Listing of 40 videos at 10,000 views plus the hit; feed marks the newest 3 as 5 days old: `median 10000, videos 30, age_skip 'feed'`, and the 3 new ones are not counted.
  - The BanDana case: baseline median 45 gives `{multiple: null, why: 'baseline median under 1000 views'}`.
  - 8 baseline videos gives `why: 'baseline under 10 videos'`.
  - Every feed row 3 days old: `age_skip: 'feed-capped'` and the first 15 listing entries skipped.
  - `parseFeed(fixture)` returns 15 rows with ISO `published_at` and integer `views`.
  - `feedUrl('UCabc', 'shorts')` contains `playlist_id=UUSHabc`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: channel feeds and the outlier multiple`.

### Task 6: Proven candidates

**Files:** Create `tools/refs/lib/proven.mjs`; Test `tools/refs/test/proven.test.mjs`

**Interfaces:**
- Consumes: `buildQueries` (Task 4), `multipleOf`, `fetchFeed` (Task 5), `channelCacheFile` (Task 1).
- Produces: `provenCandidates({queriesDoc, root, config, existing: Row[], runSearch, fetchFeed, listingOf, now}): Promise<Candidate[]>`.
  - `existing` = rows from `hook/outliers/outliers.json` and the idea folder's `finder/outliers.json`; a query covered by any existing row's `queries` is not searched again.
  - `runSearch(queries, format, outDir)`: spawns `node tools/outliers/outliers.mjs search <outDir>/config.json` with `{queries, format, out: outDir}` and returns its `outliers.json` rows; `outDir = sharedDir/search/<hash>/` (outside git, thumbs included).
  - Old finder `score` is used only to order rows before the cut to `proven.pull[1]` (40); the multiple is recomputed by `multipleOf`.
  - `published_at` and `age_days` from the feed row when present, else `upload_date` on the row, else null (fetched later by the snapshot).
  - Drops are kept in the list with `drop` set: `age under 14 days`, `age over 3 years`, `baseline ...`, `wrong format`. Duration over 2 h is a `drop` only when `format === 'long'` and the row is a stream (`live_status` set) or over 3 h.

- [ ] **Step 1: Failing tests** with a fake `runSearch` and fixture rows: a query already in existing rows is not passed to `runSearch`; the 4,489x BanDana row comes back with `drop: 'baseline median under 1000 views'`; a 10-day-old row gets `drop: 'age under 14 days'`; at most 40 rows without `drop`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: proven candidates from finder rows and search`.

### Task 7: Trending candidates

**Files:** Create `tools/refs/lib/trending.mjs`; Test `tools/refs/test/trending.test.mjs`, fixture `fixtures/flat-search.json`

**Interfaces:**
- Consumes: `WINDOWS.today`, `WINDOWS.week`, `fetchFeed`, `runYtdlpAsync`, `mapLimit`, `politeSettings`.
- Produces: `trendingCandidates({queriesDoc, config, search, fetchFeed, now}): Promise<Candidate[]>`.
  - `search(q, sp)` = `yt-dlp --flat-playlist --playlist-end <perQuery> -J 'https://www.youtube.com/results?search_query=<q>&sp=<sp>'` (target after `--`).
  - Per distinct channel one feed (`all`); `published_at` and live views from the feed row; baseline = median feed views of rows at least 7 days old, at least 5 rows, else the row drops with `why: 'feed baseline under 5'`.
  - Keep when `6 h <= age <= 7 d` and (`views >= 100000` or (`views / baseline >= 3` and `views >= 20000`)). Drop `duration > 7200` and live rows. `velocity = views / max(6, age_hours)`. Rank by ratio, then velocity; max 3 per channel; first 10.
  - A hit whose channel feed lacks it keeps `published_at: null` and drops with `why: 'not in feed'` (no extra calls in this version).

- [ ] **Step 1: Failing tests** (fake search and feeds): a 3-hour-old 400k row drops (`age under 6 h`); a 2-day-old 25k row on a channel with feed median 5k is kept (ratio 5); a 2-day-old 25k row with feed median 20k drops; a fourth row from one channel drops; velocity of a 100-hour-old 200k row is 2000.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: trending candidates from date search and feeds`.

### Task 8: `yt refs find`, the finder agent and the set

**Files:** Create `tools/refs/lib/finder.mjs`, `agents/refs-finder.md`; Modify `tools/refs/refs.mjs`; Test `tools/refs/test/finder.test.mjs`

**Interfaces:**
- Consumes: Tasks 4, 6, 7; `writeRecord`, `sharedDir`, `studyKey`.
- Produces:
  - `findRun({root, out, config, args, deps}): {state: 'brief'|'set'|'more', lines: string[]}`.
    1. Writes `queries.json`. If `candidates.json` is missing or its `queries_hash` differs, collects (proven + trending), writes `candidates.json`, writes the finder brief to `sharedDir/briefs/<studyKey>/finder.md`, and returns `state: 'brief'` with the line `start yt:refs-finder with <brief path>; then run yt refs find again`.
    2. Otherwise checks `concept.json` (`checkConcept(rows, candidates): {good: Map<id, {score, reason}>, bad: string[]}`: unknown id, score not 0..3, empty reason, missing candidates are each a `bad` line; the good rows are stored). Then `pickSet`.
    3. If fewer than `keep[0]` proven are kept, `rounds < 2` and `more-queries.json` has new queries: searches them as `from: 'finder'`, appends candidates, `rounds + 1`, writes a brief for the new rows only, `state: 'more'`.
  - `pickSet(candidates, concept, cfg, format): SetDoc`. Proven: no `drop`, concept 2 or 3, format matches, at most 2 per channel (best `rankKey` first), sorted by `rankKey` then age, cut to `keep[1]` (24), with at least half under 365 days old: when the recent share is under half, swap the lowest-ranked old videos for the best-ranked recent ones left out, until half or none left; `short` set when under `keep[0]` with the line `"<n> kept of 20; every number shows its real n"`. Trending: concept 2 or 3. Controls: per proven channel, the `controls.perChannel` listing entries nearest the baseline median (by `|log(views/median)|`), not hits, same format.
  - Finder brief content: per candidate the id, title, channel, duration, the description's first 300 characters, and the search thumbnail path from the search dir; the 0 to 3 scale verbatim from the spec; the answer file paths (`<root>/refs/concept.json`, optional `more-queries.json`); "Do not message other sessions".
  - `agents/refs-finder.md`: frontmatter like `agents/moments-miner.md` (`model: sonnet`, `effort: medium`, and the same instructions-file omit flag), starts with `yt rules helper`, reads only the brief and the thumbnails it lists, writes only `concept.json` and `more-queries.json`, never quotes descriptions into them.

- [ ] **Step 1: Failing tests** (fake deps):
  - First run writes `queries.json`, `candidates.json`, the brief in the shared dir (not in `refs/`), and returns `state: 'brief'`; `refs/` holds no description text (grep the written files for a fixture description sentence: no match).
  - `checkConcept` with one unknown id and one score 4 lists both, stores the rest.
  - `pickSet` with 3 good rows from one channel keeps 2; with 12 good rows returns `short: "12 kept of 20; every number shows its real n"`; with 20 kept all older than a year and 6 recent left out, swaps until 10 are recent or the recent ones run out.
  - Shorts: a `format: 'shorts'` run never keeps a row with `duration > 180`.
  - Changing the queries makes the next run recollect (hash differs).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `finder.mjs`, the `find` subcommand (`--query` repeatable, `--lane`, `--format`, `--out`) and the agent file.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: find, concept check and the set`.

### Task 9: `yt refs fetch` (wave 1: snapshot, thumbnail, sprites, controls)

**Files:** Create `tools/refs/lib/fetch.mjs`; Modify `tools/refs/refs.mjs`; Test `tools/refs/test/fetch.test.mjs`, fixture `fixtures/dump-single.json` (a trimmed real `--dump-single-json` with `heatmap`, `chapters`, `sb0`..`sb2` formats and one caption key)

**Interfaces:**
- Consumes: `set.json`, `libraryDir`, `runYtdlpAsync`, `mapLimit`, `politeSettings`, `politeArgs`, `isRecording`.
- Produces:
  - `slimSnapshot(dump, {lane, now, rubricVersion}): Snapshot` = `{schema_version, rubric_version, fetched_at, lane, id, title, channel, channel_id, followers, published_at (from timestamp, seconds kept), duration, view_count, like_count, comment_count, tags, description, chapters: [{start, end, title}], heatmap: [{start, end, value}]|null, heatmap_reason: null|"not in the page", live_status, storyboard: {level, width, height, rows, cols, tile_sec, fragments: [{url, duration}]}|null, thumb: null|{file, size}, refetch_after: null|ISO, refetched_at: null}`. Drops `formats`, `automatic_captions`, `subtitles`, `thumbnails`, `requested_*`. Storyboard: the `sb0` format when present, else the largest `sb*` present; `tile_sec = fragment.duration / (rows * cols)`.
  - `fetchVideo(id, {lane, config, deps}): Promise<{id, state: 'ok'|'kept'|'blocked'|'failed', why?}>`: `kept` when `snapshot.json` exists and no `--refresh` (except the refetch rule); writes `snapshot.json`, `thumb.jpg` (`maxresdefault`, then `sddefault`, then `mqdefault` at `https://i.ytimg.com/vi/<id>/`; first 200 wins), `sprites/sb-NN.jpg` (each fragment URL by plain HTTP; a body that is RIFF WebP is saved as is and converted to jpg with `magick` once). Then calls `deps.transcribe` and `deps.measure`; until Tasks 10 to 12 wire them in `refs.mjs`, they default to no-ops that return `null`.
  - Controls: lane `control`, snapshot and thumbnail only (no sprites, no transcript).
  - Refetch rule: a trending snapshot gets `refetch_after = published_at + 14 d`; `fetch` refetches it once when `now >= refetch_after` and the id is in a `set.json`, then sets `refetched_at`.
  - `fetchAll(set, ...)`: `mapLimit` with `maxParallel` (3); stops after 5 `blocked` in a row (`isBlock` on stderr); prints one line per video and a summary `fetched N, kept N, blocked N (run again later), failed N`. Refuses while OBS records, before any call.
  - Apify fallback: only when two `blocked` in a row and `security find-generic-password -s apify-api-token -w` succeeds: run the Apify YouTube scraper actor for the blocked ids (actor id in `config.refs.apify.actor` with a `why`), map its fields into the same snapshot (heatmap and storyboard null if it lacks them). The token is passed in the `Authorization` header, never in the URL or logs.

- [ ] **Step 1: Failing tests.**
  - `slimSnapshot(fixture)` has no `formats` or `automatic_captions` key, `JSON.stringify` under 20 KB, `storyboard.level === 'sb0'`, `tile_sec` equals the fixture's fragment duration / 9.
  - A dump with no heatmap gives `heatmap: null, heatmap_reason: 'not in the page'`.
  - A dump with only `sb1` gives `storyboard.level === 'sb1'`.
  - With a fake HTTP where `maxresdefault` returns 404 and `sddefault` 200, `thumb.jpg` is the `sddefault` body.
  - Second run without `--refresh` returns `kept` and makes no calls.
  - A fake yt-dlp that refuses every call with `HTTP Error 429`: stops after 5 and reports `blocked`; the ones before it are stored (Review Focus 1).
  - A trending snapshot published 15 days ago is refetched once; a third run makes no call.
  - Recording true: throws before any call.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: fetch snapshot, thumbnail, sprites, controls`.

### Task 10: The transcript ladder

**Files:** Create `tools/refs/lib/transcript.mjs`; Test `tools/refs/test/transcript.test.mjs`, fixtures `fixtures/parakeet.json` (copy the shape `{text, sentences: [{text, start, end, tokens}]}` with 3 sentences), `fixtures/supadata.json`, `fixtures/en-orig.json3`

**Interfaces:**
- Produces: `transcribe(id, dir, {duration, deps}): Promise<Transcript>` writing `transcript.json` = `{schema_version, fetched_at, source: 'parakeet'|'supadata'|'captions-written'|'captions-en-orig'|'whisper-vad'|'none', segments: [{start, end, text}], words: number, reason: null|string}`. Plus `parseParakeet(json)`, `parseSupadata(json)` (offsets in ms to seconds), `parseJson3(json)` (events with `segs`; drop empty and newline-only).
- The ladder, in order, each step only when the one before failed:
  1. `yt-dlp -f bestaudio -o <dir>/audio.%(ext)s`; `ffmpeg -threads 8 -ar 16000 -ac 1 audio.wav`; `parakeet-mlx audio.wav --output-format json --output-dir <dir>/pk`, all under `taskpolicy -c utility`. Audio, wav and `pk/` are deleted after, also on a throw.
  2. Supadata: `GET https://api.supadata.ai/v1/transcript?url=https://www.youtube.com/watch?v=<id>&mode=native` with header `x-api-key`; 206 or `transcript-unavailable` means none and moves on (no charge).
  3. `yt-dlp --skip-download --write-subs --sub-langs en,en-US,en-GB --sub-format json3`, then `--write-auto-subs --sub-langs en-orig --sub-format json3`, with `--sleep-subtitles 3`.
  4. `whisper-cli --vad --vad-model <config.refs.transcript.vadModel>`, only when the VAD model file exists; else `source: 'none', reason: 'no VAD model for whisper'`.
- A parakeet run that returns few words is a success (a near-wordless video), not a failure.

- [ ] **Step 1: Failing tests** (fake `run` and `fetch`): parakeet success gives `source 'parakeet'`, 3 segments, the audio files gone; parakeet exit 1 and Supadata 206 and written subs missing and `en-orig` present gives `source 'captions-en-orig'`; no `--sub-langs` value starting with `en,` before the written attempt and none equal to `en` alone in the auto attempt; everything fails and no VAD model gives `source 'none'`; the Supadata key never appears in any logged line (capture `log`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: transcript ladder`.

### Task 11: Text measures

**Files:** Create `tools/refs/lib/measures.mjs`; Test `tools/refs/test/measures.test.mjs`

**Interfaces:**
- Produces: `textMeasures(snapshot, transcript, {multiple, now, aiNames}): {[fieldId]: value|null}` and `writeMeasures(dir, fields, rubric)` which writes `measures.json` = `{schema_version, rubric_version, measured_at, fields: {<id>: {value, v, why?}}}` (merging with image measures from Task 12).
- Rules:
  - `title_time_frame`: `/\b\d+\s*(?:hours?|hrs?|days?|weeks?|months?|years?|minutes?|mins?)\b|\b24\s*h\b/i`.
  - `title_ai_named`: any of `config.refs.aiNames` (default `["AI", "ChatGPT", "GPT", "Gemini", "Grok", "Copilot", "LLM", "Astra", "Codex", "Opus"]`) as a whole word.
  - `title_first_person`: `/\b(I|I'm|I've|my|me|we|our)\b/` (case-sensitive `I`).
  - `pace_wpm`: `words / (duration / 60)`, labelled transcript wpm; null with `why: 'transcript source none'` when no transcript.
  - Connectives per 1,000 words: contrast and causal = `but, so, because, however, instead, until`; `and` on its own.
  - `heatmap_peaks`: the 3 highest local maxima at least 5% of the runtime apart, as `start / duration` rounded to 0.01; `heatmap_open_max`: whether the max of the points in the first 3% equals the global max. Both null with the snapshot's `heatmap_reason` when there is no heatmap.

- [ ] **Step 1: Failing tests.** "I Spent 100 Days Building Snake With <runtime name>" gives `title_number true, title_time_frame true, title_ai_named true, title_first_person true, title_chars 43`. A heatmap with peaks at 10%, 12% and 60% returns `[0.6, 0.1, x]` where the 12% one is merged into 10%. No transcript gives `pace_wpm: null` with a `why`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: text measures`.

### Task 12: Image measures

**Files:** Create `tools/refs/lib/image.mjs`, `tools/refs/face/face.swift`; Test `tools/refs/test/image.test.mjs` (fixtures: two small generated PNGs made in the test with `magick`, skipped when `magick` is missing)

**Interfaces:**
- Consumes: `ocrImages` (`tools/roughcut/lib/ocr.mjs`).
- Produces: `imageMeasures(dir, snapshot, {ocr, face, magick}): Promise<fields>`:
  - `thumb_words`: word count of OCR lines on `thumb.jpg`.
  - `thumb_face`: Vision face count > 0 (`face.swift` prints the count; compiled on first use into the cache dir, the same way `ocrBinary` does it; doctor reports a compile failure).
  - `thumb_colours` and `picture_colours`: top 3 hex from `magick <img> -resize 160x90! -kmeans 5 -format %c histogram:info:-`, sorted by pixel count; `picture_colours` over all sprite sheets appended (`magick sheets... -append`).
  - `thumb_contrast`: `magick <img> -colorspace Gray -format %[fx:standard_deviation] info:` rounded to 0.001.
  - `picture_change_share`: each sheet resized to `cols*32 x rows*18` grey raw (`-depth 8 gray:-`), split into tiles in JS, mean absolute difference of each tile to the one before / 255; share above `picture.tileChangeDiff`. Tiles past the video's end (last sheet padding) are dropped by `tile_sec`.
  - Each tool missing gives null with `why: '<tool> not installed'`.

- [ ] **Step 1: Failing tests.** A white image and a black image as consecutive tiles give change share 1; two identical tiles give 0; a fake `ocr` returning `["I MADE", "SNAKE"]` gives `thumb_words 3`; a missing `magick` gives null fields with a `why`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: thumbnail and picture measures`.

### Task 13: `yt refs code`, the coder agent, hook tags and calibration

**Files:** Create `tools/refs/lib/coder.mjs`, `agents/refs-coder.md`, `schema/refs-coded-answer.schema.json`; Modify `tools/refs/refs.mjs`; Test `tools/refs/test/coder.test.mjs`

**Interfaces:**
- Consumes: rubric (Task 2), library records (Tasks 9 to 12), `hook.families` from config.
- Produces:
  - `codeRun({root, out, config, calibrate, deps}): {state: 'briefs'|'stored', lines}`. First run: for each set video (proven and trending) with a missing or stale model field (`coded.fields[id].v !== rubric field v`), batches of 5 into `sharedDir/briefs/<studyKey>/coder-NN.md`. A brief holds, per video: id, title, duration, measured heatmap peaks, the transcript with `t:<sec>` marks every sentence, the sprite sheet paths with the tile grid and `tile_sec`, the thumbnail path, what is missing (no heatmap, no transcript), and only the stale fields with their question and options. The answer goes to `coder-NN.answer.json` beside it.
  - Spot check: the first run also picks the 3 newest-coded proven videos not yet double-coded and writes `coder-spot.md` for a second, fresh coder with options shuffled (seeded by id).
  - `checkAnswer(answer, {rubric, snapshots}): {good: Map<id, fields>, bad: string[]}` per video: unknown field or option, missing evidence for a non-`unclear` value, `t:` outside `[0, duration]`, `p:<s>-<k>` where sheet `s` does not exist or `(s * rows * cols + k) * tile_sec >= duration`. A video with any bad answer is rejected whole and listed for a redo; the rest are stored in `coded.json` = `{schema_version, rubric_version, coded_at, fields: {<id>: {value, evidence, v, coder}}}`.
  - Hook tags: after storing, writes `hook/outlier-tags.json` in the video folder: existing rows for ids not in the set kept, set ids replaced with `{id, family, from: 'refs'}`.
  - Calibration: `--calibrate` picks 40 to 60 pooled library videos with `coded.json`, writes second-coder briefs (shuffled options) under `sharedDir/briefs/_calibration/`, and on the run after stores per-field `{kappa, agreement, n, weak: kappa < 0.667}` in `sharedDir/calibration.json` with `made_at`. Spot-check pairs are appended to the same file under `spot`.
  - `agents/refs-coder.md`: Sonnet, reads only its brief and the images it lists, writes only the answer path, every value with evidence, `unclear` when it cannot tell, never quotes transcript text into the answer beyond 12 words of `quote`, "Do not message other sessions".

- [ ] **Step 1: Failing tests.**
  - Brief files land in the shared dir; `refs/` gets none; a brief lists only stale fields after a rubric field `v` bump.
  - `checkAnswer`: `format: 'vlog'` is rejected; `t:9999` on a 600 s video is rejected; `p:20-0` with 14 sheets is rejected; `unclear` with no evidence is accepted; a batch with one bad video stores the other four.
  - Tags: existing `[{id: 'A', family: 'x'}]` plus set `B` coded `stakes` gives `[{id: 'A', family: 'x'}, {id: 'B', family: 'stakes', from: 'refs'}]`.
  - Calibration with two coders identical on `format` and opposite on `ending` marks `ending` weak.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: coder briefs, answer check, hook tags, calibration`.

### Task 14: Hook reads refs rows; the `refs:` fact kind

**Files:** Modify `tools/hook/lib/score.mjs:83-100`, `tools/hook/lib/refs.mjs:54-58`, `schema/hook-candidates.schema.json:33`, `tools/packaging/lib/candidates.mjs` (title facts); Test `tools/hook/test/*.test.mjs`, `tools/packaging/test/*.test.mjs` (extend)

**Interfaces:**
- Consumes: `refs/report.json` (Task 15 shape: `lines: [{ref, field, lane, n, value}]`, `videos: [id]`, `multiples: {id: multiple}`).
- Produces:
  - `factRefs` also returns `refsLines: Set<string>` (each `ref` in `report.json` `lines`) and `refsVideos: Set<string>`; and adds the set's proven rows to the outliers list as `{id, score: multiple}` for `localAngleStats` only when `hook/outliers/outliers.json` lacks the id.
  - `factProblems` accepts `refs:<field>` when it is in `refsLines`, and `refs:<videoId>#<field>` when the id is in `refsVideos` and the field is in the rubric; else `"is not in refs/report.json (run yt refs report)"`. Unknown kind message becomes `(use evidence:, o:, planned:, moment: or refs:)`.
  - Schema pattern: `^(evidence|o|planned|moment|refs):.+`.
  - Packaging: titles accept `refs:` through the same `factProblems`; thumbnails still only `planned:` or `moment:`.

- [ ] **Step 1: Failing tests.** A hook fact `refs:title_time_frame` passes with a report line for it and fails with the new message without one; `refs:ZKU21Kr6-yI#format` passes when the id is in the report; a thumbnail with `moment: 'refs:x'` still fails; the schema accepts `refs:x`.
- [ ] **Step 2: Run** `YT_TEST_JOBS=6 npm test -- tools/hook/test tools/packaging/test`. Expected: FAIL on the new tests only.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS, no old test changed.
- [ ] **Step 5: Commit** (ask first): `hook, packaging: refs: facts back "the references do X"`.

### Task 15: `yt refs report`

**Files:** Create `tools/refs/lib/report.mjs`; Modify `tools/refs/refs.mjs`; Test `tools/refs/test/report.test.mjs` (fixture library of 10 proven, 2 trending, 6 controls in a temp output base)

**Interfaces:**
- Consumes: `set.json`, library records, Task 3 stats, `calibration.json`.
- Produces: `buildReport({set, records, rubric, calibration, cfg, now}): ReportJson` and `renderReport(json): string`; writes `refs/report.json` and `refs/report.md`. Only ids, titles, numbers and field values in either file.
  - `ReportJson` = `{schema_version, made_at, rubric_version, format, n: {proven, trending, controls, channels}, lines: [{ref: 'refs:<field>', field, lane: 'proven'|'trending', n, value}], videos: [id], multiples: {id: multiple}, groups: [{format, n, lines}], pairs: [{field, n, outlier_higher}], heatmap: {peaks: [...], kinds: {...}}, caveats: [string]}`.
  - Numbers: `value = {median, p25, p75, ci?}`; `ci` from `clusterBootstrap` (channels as clusters, log for `multiple`, `views`, `followers`); bool: `{share, of}`; oneof: shares plus `consensus` option or `"no consensus"` under 0.6; list (`peak_kinds`): shares per kind.
  - Groups: by coded `format` with at least 8 videos; smaller groups become counts in a note.
  - Pairs: each proven video against the median of its own controls per tool field (title and thumbnail fields), `outlier_higher` as a count of pairs (`14 of 20`).
  - Trending: its own section and `lane: 'trending'` lines; never in groups, pairs or proven lines; no thumbnail lines.
  - Weak fields (from calibration) get `weak: true` on their lines.
  - `caveats` always include: private metrics missing (CTR, retention, traffic); snapshot dates (oldest and newest `fetched_at`); weak fields; "n under 20" when it is; transcript sources with counts; the survivorship line "winners only: shows what winners share, not what makes a win".
  - Deep fields appear only as ranges with n (`min`, `max`, `n`), never a median, when n is 3 to 5.

- [ ] **Step 1: Failing tests.** Every proven line has `n` and `lane: 'proven'`; a field where 5 of 10 say `race` prints `no consensus`; 6 of 10 prints `race`; trending ids never appear in any proven line's computation (change a trending value, proven lines unchanged); `report.md` contains no description sentence from the fixtures and no em-dash; the caveats list holds the survivorship line; a weak field from calibration is marked.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: report`.

### Task 16: `yt refs deep` (wave 2)

**Files:** Create `tools/refs/lib/deep.mjs`; Modify `tools/refs/refs.mjs`; Test `tools/refs/test/deep.test.mjs`

**Interfaces:**
- Consumes: `build` from `tools/rea/lib/rea.mjs` with `base = libraryRoot(config)` (study puts the video at `_study/<id>/`, rea at `_study/<id>/rea/`), `withHeavy`, `isRecording`.
- Produces:
  - `deepAsk(set, cfg): string`: `"Deep-read 5 of the references now? (top 5 by multiple: <id> <multiple>x, ...)"`; minimum 3.
  - `yt refs deep [--n 5] [--ids a,b]`: refuses while recording, refuses `--n` under 3, then starts itself detached (`--run <ids>`) with stdout to `sharedDir/deep-<time>.log` and prints the log path and the pid. The `--run` child takes one heavy slot for the whole batch (`withHeavy('yt refs deep', ...)`), runs `build` per id, skips ids that already have `rea/`, and checks recording before each id.
  - `yt refs deep --collect`: writes `deep.json` per id = `{schema_version, rubric_version, made_at, rea_dir, fields: {shot_median_sec, shot_p25_sec, shot_p75_sec, beats: null|[...], grade: [{from, to, brightness, saturation, warmth: 'warm'|'cool'|'neutral'}], sound_changes: [sec]}}`. Shots from `study.json`; beats from rea's checked `beats.json` when present (else null, and the line says `yt rea check` is still due); grade per beat, or per 30 s window when there are no beats, from the rea sheets' tiles (`magick` mean brightness, saturation, and red minus blue for warmth); sound changes from `hints.json`.

- [ ] **Step 1: Failing tests** (fake `build`, `spawn`, heavy lock): `--n 2` is refused; recording refuses before any spawn; `--run` calls `build` once per id and skips one with an existing `rea/`; `--collect` with a fixture `study.json` (shots 1, 2, 3, 4 s) gives `shot_median_sec 2.5`; with no `beats.json` `beats` is null and grade has 30 s windows.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: deep read on yt rea`.

### Task 17: `yt refs status`, the flow warning, doctor checks

**Files:** Create `tools/refs/lib/status.mjs`; Modify `tools/refs/refs.mjs`, `tools/flow/flow.mjs:64-71`, `tools/doctor/doctor.mjs`, `tools/doctor/lib/checks.mjs`; Test `tools/refs/test/status.test.mjs`, `tools/doctor/test/*.test.mjs` (extend)

**Interfaces:**
- Produces:
  - `statusOf({root, out, config}): {lane: string, queries: n, candidates: n, set: {proven, trending, controls}, fetched, coded, stale: [{id, fields}], deep, transcripts: {source: n}, hand_made: [file], reportStale: bool}`; `yt refs status` prints it as short lines.
  - `flowWarning(root, config): string|null`: null when there is no `refs/`; else `"refs: <fetched> fetched, <deep> deep-read"` plus `", report older than the set"` when `report.json` is older than `set.json`, or `", queries changed since the set"` when `queries.json` hash differs from what the pitch gives now. Printed in `flow.mjs` as `warning: <line>` next to the other warnings. Never changes a stage.
  - Doctor: `checkParakeet(run)` (ok when `parakeet-mlx --help` runs and the model folder exists in the Hugging Face cache; warn otherwise, with the `uv tool install parakeet-mlx` line), `checkDeno(which)` (warn when missing: yt-dlp needs it for downloads), `checkYtdlp(run)` (warn under 2026.12.12, with how it is installed from the resolved path: `brew upgrade yt-dlp` for a Cellar path), `checkRefsKeys(keychainHas)` (warn, never print values).

- [ ] **Step 1: Failing tests.** A folder with a hand-made `set.json` (no `schema_version`) shows it in `hand_made` (Review Focus 4); a coded field with `v` 1 against rubric `v` 2 is listed stale; `flowWarning` with no `refs/` is null; with a set of 20, 18 fetched and 0 deep gives `refs: 18 fetched, 0 deep-read`; `checkYtdlp` on `2026.10.26` with a Cellar path warns and names `brew upgrade yt-dlp`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the refs, flow and doctor tests. Expected: PASS.
- [ ] **Step 5: Commit** (ask first): `refs: status, flow warning, doctor checks`.

### Task 18: Skills, commands, how-to, yt-dlp upgrade

**Files:** Modify `skills/record-prep/SKILL.md` (a step before 0), `commands/idea.md`, `commands/candidates.md`, the hook skill or command that writes `hook/outlier-tags.json`; Create `docs/how-to/study-reference-videos.md`; Test: `tools/doctor` outward-text check and the repo's skill lint (whatever `npm test` runs on skills), plus a full `YT_TEST_JOBS=6 taskpolicy -c utility npm test` after the upgrade.

- [ ] **Step 1: Record-prep.** One step: when `refs/set.json` exists and fewer than 3 videos have `deep.json`, ask the owner the `deepAsk` line once; yes runs `yt refs deep` (background), no or silence goes on and the ask comes back next time. Never a stop.
- [ ] **Step 2: Idea and candidates.** Idea: when `refs/report.json` (or `--out`) exists, cite concept-fit count, multiples with ages and the trending count as demand evidence, in the R4 shape (why it worked, our twist). Candidates and the judge: read the title and thumbnail lines as a bar and range; only the title time frame has test backing; a candidate matching the median on every field gets a note, never a fail; each step that uses a bar writes what it does differently and why. Hook: tags come from `yt refs code` when a study exists; title-only tagging only when it does not.
- [ ] **Step 3: How-to.** `docs/how-to/study-reference-videos.md`: the three front doors, the find, fetch, code, report loop with the agent hand-offs, where files go and why, the deep ask, status and the flow warning, calibration, free-tier limits, and the anti-goals. Plain words, no em-dashes.
- [ ] **Step 4: yt-dlp.** Ask the owner before `brew upgrade yt-dlp` (it changes a tool every session uses). Then `yt-dlp --version` (expect 2026.12.12 or newer), `yt-dlp -v --simulate -- <a Snake outlier id> 2>&1 | grep -i challenge` (expect no n-challenge warning), and `YT_TEST_JOBS=6 taskpolicy -c utility npm test`. Expected: all pass. If brew has no newer formula, say so and leave it.
- [ ] **Step 5: Run** `YT_TEST_JOBS=6 taskpolicy -c utility npm test`. Expected: PASS.
- [ ] **Step 6: Commit** (ask first): `refs: record-prep ask, idea and candidates read the report, how-to`.

### Task 19: First run on ai-plays-snake

Not code. In `~/Desktop/web/youtube/snake-game`, before recording.

- [ ] **Step 1:** Compare the hand-run study files (`refs/` and `_study/<id>/refs/`, if the snake-game session wrote any) with the formats above; `yt refs status` must read them and list any `hand_made` file. Fix the tool, not the files, where the spec allows.
- [ ] **Step 2:** `yt refs find`, start `yt:refs-finder` on the brief, `yt refs find` again until `set.json` is written. Report the real n.
- [ ] **Step 3:** `yt refs fetch`, then `yt refs code` with `yt:refs-coder` per brief until stored, then `yt refs report`.
- [ ] **Step 3b:** Read 3 parakeet transcripts against their captions (where `en-orig` exists) by hand, a minute each, before any pace line is trusted; note the gap in the report caveats.
- [ ] **Step 4:** `--calibrate` only once the library holds 40 coded videos; until then every model field shows as not yet calibrated in the caveats.
- [ ] **Step 5:** Hold the Snake thumbnail, title, hook and brief against `refs/report.md`. Show the owner every line the report contradicts, with the report line. Nothing picked changes on its own.
- [ ] **Step 6:** Show the owner the trending cut-offs' first live result, as the first of the 2 or 3 runs before they are locked.
