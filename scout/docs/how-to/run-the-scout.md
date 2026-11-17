# Run the video idea scout

The scout collects YouTube outliers and rising signals, and pitches are written from them in a session:
see [scout-in-a-session.md](scout-in-a-session.md). This page covers setup and the optional scheduler that
keeps collecting and posts saved pitches to a Telegram forum topic.

## Setup

1. `just install`
2. Create `.env` from `.env.example`. You need:
   - `YOUTUBE_API_KEY`: a YouTube Data API v3 key. If it is the same key product-ideas uses, the
     10,000 units/day pool is shared; this tool keeps its own spend under `YT_DAILY_BUDGET` (5,000).
     Searches (100 units each: discovery and `just made`) stop 500 units early, so the cheap watchlist
     calls always fit.
   - `OUTLIER_FINDER`: the outlier finder `just find-outliers` runs, as a path or a command
     (`yt outliers`). There is no default.
   - Optional: `OWN_CHANNEL_ID` (your channel's `UC...` id, so finished videos are never pitched again),
     and `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` for the channel's private analytics
     ([connect-youtube-analytics.md](connect-youtube-analytics.md)).
   - Optional, for Telegram: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_GROUP_CHAT_ID` (a forum supergroup) and
     `TELEGRAM_THREAD_ID` (the topic the scout posts to). Open the topic in Telegram Web: the number after
     the group id in the URL is the thread id. Without a token every send is a dry run.
   - Optional: `GITHUB_TOKEN` (unauthenticated GitHub search is enough), `DIGEST_MIN_RANK`, and `TZ_SCOUT`
     for the digest and weekly times (default: this machine's zone, else UTC; the pack header shows only the
     UTC offset).
3. Build the watchlist once: `just seed-channels` (about 800 YouTube units). It writes
   `config/channels.yaml` with ~60 channels found by the discovery queries. Delete the ones that are
   not in your space. It refuses to overwrite a non-empty list; `just seed-channels --force` replaces it.
4. Check `config/channel.md` (the channel profile and rules every pitch is held to) and
   `config/sources.yaml` (discovery queries, subreddits, release feeds).

## Run

- `just scout`: collect once and print the evidence pack. This is the usual way.
- `just once --dry-run`: one scheduler pass (collect, breakout alert, health), messages printed instead
  of sent. Nothing is marked as sent.
- `just dev`: the scheduler. Keep it running in a terminal pane. It runs a pass every 3h, the digest
  at 08:00, the weekly shortlist on Sunday at 10:00, and checks every 15 minutes for a slot that was
  missed while the Mac slept (`src/out/slots.ts`): a missed digest goes out later the same day, a
  missed Sunday shortlist is skipped.
- `just digest` / `just weekly`: send now. A manual send counts as that day's (week's) slot.
- `just test`, `just types`.

## What arrives in Telegram

All of it comes from pitches saved in a session with `just add-pitches`.

- **Video ideas today**: up to 5 pitches from the last 24h with rank >= `DIGEST_MIN_RANK` and at least
  one axis scored 4+ (`src/pitch/rank.ts` `passesBar`), leaving out ones you skipped. Each shows the
  build, why now, scores, effort, trend life, any already-made video and the evidence links.
- **Breakout**: a pitch scored trendy 5 with a trend life under 5 days and strong evidence
  (a 10x+ outlier or a major-lab release), at most one per 72h (`src/out/breakout.ts`).
- **Weekly shortlist**: the week's sent pitches plus the ones you liked or took, re-checked for
  direction (rising / flat / fading, from fresh outlier ratios and signal multiples). Plus discovered
  channels with a 5x+ outlier, to consider adding to the watchlist.
- **Scout health**: collection failed two passes in a row, or the YouTube quota ran out. Each problem
  alerts once until it clears. The digest footer shows collectors ok and units used.

## Where things are logged

Everything is in `data/scout.db` (SQLite):
- `quota_log`: every YouTube call and its unit cost, per Pacific day.
- `runs`: each collector's result per pass.
- `pitches`: every pitch with its status (`candidate`, `graded`, `dropped`, sent timestamps).

```sh
sqlite3 data/scout.db "SELECT pacific_day, SUM(units) FROM quota_log GROUP BY 1 ORDER BY 1 DESC LIMIT 7"
```

## Wikipedia pageviews

`src/hooks/wikipedia.ts` reads daily human views for the pages listed under `wikipedia:` in
`config/sources.yaml` from the official Wikimedia pageviews API (`per-article`, `all-access`, `user`, no key).
It asks for the last `baselineDays` days up to yesterday (UTC). A page whose newest day is at least `minViews`,
at least `minRatio` times its own average and at least `minZ` spreads above it becomes a signal
(`wikipedia:<Page_name>`, title = the page name, score = that day's views). Each threshold's why is in the
`reason` line next to it. Quiet pages emit nothing.

The idea score reads these like any other signal. They match an idea by title words, count toward trend, and
count as "other signals" in influence (the HN points part stays HN only). A flagged page shows under
"Rising signals" in the pack. The pack header ends with `Wikipedia: N of M pages read, K jumped, F failed`.

Things to know:
- Pages are read one per second. A 200 ms pause hit 429 after about 10 calls in a live test. A 429 waits for
  `Retry-After` (at most 30 s) and retries once.
- A page with no data (404, a wrong name) or a series whose newest day is more than 3 days old counts as failed.
  The collector fails only when every page failed.
- The API is normally one day behind, so "yesterday" is the newest day; today's views are never read.
- The request carries the scout's generic user agent (`video-idea-scout/0.1 (personal trend digest)`) with no contact
  details. Wikimedia asks for contact details and may throttle clients without them. If that starts, add a project
  URL (not a personal one) to `UA` in `src/hooks/types.ts`.
- To add a topic, add the article name (underscores, as in the URL) to `pages`. Check it first with one call: a wrong
  name shows up as a failed page in the next pack header.

## Known limits

- Reddit's JSON API answers 403 without OAuth, so Reddit is read through hot RSS, which has no vote
  counts. A post counts as rising when it is new in a subreddit's top 5. Anonymous RSS is also rate
  limited; a failed subreddit is skipped (`src/hooks/reddit.ts`).
- Some lab sites have no RSS feed; their releases reach the scout through Hacker News and the
  Simon Willison feed.
- Pitch dedup matches the `duplicateOf` id a pitch names, else an exact title from the last 30 days, so a
  reworded repeat without `duplicateOf` can slip through (`src/session/add.ts`).
