# Plan: youtube-trends

Spec: `spec.md` in this folder. Tests are vitest in `scout/tests`, no network (ytGet is mocked, as in `tests/yt/watchlist.test.ts`).

Settings live in `sources.yaml` under `trends:` and have defaults in code, so no channel file needs an edit:
`charts` (regions US, GB; categories 0, 20, 28, 24, 1 where 0 is the no-category chart; minRatio 3; maxBaselines 60; everyHours 12),
`network` (cap 300, quietDays 60, checkEveryHours 24, minRatio 3), `signalSearches` (max 5 new a run, 10 live, days 7).

## Tasks

1. Schema and config. `channels.origin` gets `network` (table rebuild in `migrate`), new tables `chart_videos`, `channel_baselines`, `network_meta`, `signal_searches`, new column `sweep_breakouts.channel_id`. `trends` block in `loadSources`. `charts` and `network` join `OPTIONAL_COLLECTORS`.
   Files: `src/db.ts`, `src/config.ts`. Tests: `tests/db.test.ts` (old table migrates and keeps rows), `tests/config.test.ts` (defaults, overrides, bad collector names still refused).
2. Views per day. `viewsPerDay(views, publishedAt, now)` (at least 1 day) in `src/yt/outliers.ts`; the sweep breakout keeps `channelId`.
   Tests: `tests/yt/outliers.test.ts`, `tests/session/sweep.test.ts` (channel id stored).
3. Charts collector `src/yt/charts.ts`. `videos.list chart=mostPopular` per region and category, `videoChartNotFound` (400) as a note, baselines per channel cached 14 days (channels.list for subs, one playlistItems and one videos.list batch per new channel, hit left out, Shorts dropped), at most `maxBaselines` new channels a run, stops at the budget reserve.
   Tests: `tests/yt/charts.test.ts` (scoring, big channel at 1.2x is not an outlier, 400 note, cache reuse, baseline cap, budget stop, run gap).
4. Channel network. `src/yt/network-store.ts` (join, prune, cap, members; db only, no API) and `src/yt/network.ts` (collector: uploads playlist per due channel, snapshots of the videos it inserted, flags). Sweep breakouts and chart outliers join. `snapshotVideos(ids)` is split out of `snapshotTracked` in `src/yt/watchlist.ts`.
   Tests: `tests/yt/network.test.ts` (join, quiet leave after 60 days, cap evicts the oldest-quiet, check gap, flag sets last_flag_at, watchlist origin is not demoted).
5. Searches from signals. `src/yt/signal-searches.ts`: builds up to 5 queries from the top rising signals and top themes, 7 days of life, never edits `sources.yaml`. The sweep and discovery add them.
   Tests: `tests/yt/signal-searches.test.ts`, plus cases in `tests/session/sweep.test.ts` and `tests/yt/discovery.test.ts`.
6. Themes `src/session/themes.ts`: shared title words (plural folding and generic list from the idea score, named entities like "gta 6" kept whole), ranked by separate channels in 14 days, then summed views per day.
   Tests: `tests/session/themes.test.ts`.
7. Pack. Themes first, then "On YouTube's charts", "Channel network", "Searches added from signals", views per day on every row, groups sorted by views per day. Collector wiring in `src/collect.ts`.
   Tests: `tests/session/pack.test.ts`, `tests/collect.test.ts`.
8. Docs. A section per part with unit costs in `docs/how-to/find-an-idea.md`; `commands/idea.md` reads themes first.
