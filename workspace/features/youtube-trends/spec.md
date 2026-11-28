# YouTube trends without searches, and a pack that reads as themes

## Why

Owner, 2026-11-29, after the scout pack: "There are millions of themes and trends how do you make analysis?", then "build these, but can't we get the youtube stats without searches like what videos are trendy what outliers are there".

Today the scout only sees YouTube through 38 fixed searches (30 sweep formats, 8 discovery queries) and the watchlist. A trend no search names is found by luck: GTA 6 surfaced on 2026-11-29 only through "can you actually" and "what happens if you". The pack is a flat list the lead groups by eye, and a breakout's score is views over the channel's usual views, with no sense of how fast it is climbing.

## Goals

1. **YouTube's own charts, no search.** A collector reads `videos.list?chart=mostPopular` (1 unit per 50 videos) for a set of regions and categories from `sources.yaml` (default: US and GB; categories 20 Gaming, 28 Science & Technology, 24 Entertainment, 1 Film & Animation, plus the no-category chart). Each chart video is scored against its channel's usual views the way the sweep scores a hit (hit left out of its own baseline, Shorts dropped, cached channels reused). The pack gets a "On YouTube's charts" section: the outliers first, then what is on the charts at all, with the chart it came from. Since July 2025 this chart mixes the Music, Movies and Gaming charts (YouTube API revision history), so it leans to big channels and games: the section says which charts answered and handles `videoChartNotFound` (400) as a note, not a failure.
2. **A channel network, no search.** Every channel a sweep breakout or chart outlier came from joins a tracked set (origin `network`, with the video that brought it in and the date). The scout checks the tracked set's new uploads each run through the uploads playlist (1 unit a channel, cached like the watchlist) and flags a new upload that beats the channel's usual views. A channel leaves the set after 60 days with no flagged upload. The set has a cap (default 300 channels) so the units stay bounded; the oldest-quiet leave first.
3. **Searches from what is rising.** Each scout run adds up to 5 short-lived searches to the sweep and discovery lists, built from the top rising signals and the top themes (goal 4), e.g. "gta 6", "claude hacked". They live 7 days, are shown in the pack as "searches added from signals", and never edit `sources.yaml`.
4. **Themes, counted.** The pack groups breakouts, chart outliers and network flags by shared title words (same plural folding and generic-word list the idea score uses, plus named entities like game titles and model names kept whole). A theme is ranked by how many separate channels hit it in the last 14 days, then by summed views per day. The pack's first section becomes "Themes this week": theme, channel count, best video, views per day. The flat lists stay below it.
5. **Views per day.** Every breakout, chart and network row carries views per day since upload (views / days since upload, at least 1 day), and where the scout has two readings of the same video, the speed between them (`viewSpeed` in `src/yt/outliers.ts`). The pack sorts within a group by views per day, so a 3-day climber ranks above a 30-day hit with the same score.

## Non-goals

- No site-wide YouTube stats: no such API exists. No related-videos crawl (`relatedToVideoId` was removed in 2023).
- No scraping of YouTube pages other than what yt-dlp already does for searches.
- No change to the idea score's weights.

## Anti-goals

- A pack that gets longer and harder to read. Themes go first so the lead reads 10 lines, not 150.
- Spending the day's budget on charts and the network so an idea-gather can't run. The sweep's reserve rule (`docs/how-to/find-an-idea.md`, The YouTube sweep) applies to the new calls too.
- Big-channel noise as "outliers": a chart video on a 5M-subscriber channel at 1.2x usual is "on the charts", not an outlier.

## Constraints (from the code today)

- Every API call goes through `ytGet` and the budget guard (`src/yt/api.ts`), counted in `quota_log` and the project ledger. The project is shared by both channels; the guard counts the project.
- Channels already have `origin IN ('watchlist','discovered')` (`src/db.ts:11`); `network` is a schema change with a migration.
- Watchlist upload tracking and outlier scoring exist (`src/yt/watchlist.ts`, `outlierRatio`, `viewSpeed`); reuse them.
- The sweep is `src/session/sweep.ts`, the pack `src/session/pack.ts`, rising signals `src/hooks/rising.ts`, collectors `src/collect.ts`, the optional collector list `OPTIONAL_COLLECTORS` in `src/config.ts`. Charts and network are YouTube collectors but can be turned off per channel (`collectorsOff`): the story channel will want different categories.
- Unit cost to keep in view: charts about 10 to 15 units a run; network up to 300 + 300/50 per run at the cap. A run must print its units.
- Tests: vitest in `scout/tests`, no network (fixtures and stubbed fetch, as `tests/hooks/collectors.test.ts` does).
- The how-to (`docs/how-to/find-an-idea.md`) gets a section per new part; `/yt:idea` (commands/idea.md) reads themes first.

## Approaches considered

- **Charts plus network plus themes (picked).** Charts answer "what is trendy" with no search, the network answers "what outliers are there" from channels that already proved they can break out, and themes make the pack readable. Cost is small and bounded.
- Third-party trend APIs: costs money, sends the channel's interests to an outside service. Out.
- More fixed searches: cheaper to build, but keeps the blind spot. Kept only as goal 3, fed by signals.

## Left to the builder

The exact theme-word rule for named entities, the network cap's eviction detail, the pack's line format, and how the chart regions and categories are written in `sources.yaml`. Before relying on goal 1, make one live `chart=mostPopular` call through the scout (`yt scout --channel agent-devlog` path, budget guard on) from the main data folder only after the merge, or with a temporary DATA_DIR copy, and report what it returned.
