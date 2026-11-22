# YouTube sweep: start idea scouting from small channels that are winning now

## Why

`/yt:idea` with no argument starts from the scout's evidence pack. The pack leads with HN, GitHub, Reddit,
release feeds and a few YouTube sources, and the agent writes pitches from that. YouTube only answers
searches we already wrote: 8 fixed discovery searches in `channels/agent-devlog/scout/sources.yaml`
(all about AI or agents), 4 more from rising signals, a watchlist of about 100 channels, and the
packaging outliers left by earlier idea gathers. Nothing looks at what is breaking out on YouTube in
general.

The 2026-11-23 scout showed the cost. The top packaging outlier in the pack was a 2022 Sandwich Runner
walkthrough with 30M views on a 984k-subscriber channel (`packaging_outliers` is sorted by score alone,
with no age or channel-size filter: `scout/src/session/outliers.ts:74`). All five pitches came out thin
(7 to 9 small-channel videos found by their searches), so every score was capped at 60.

The owner asked (2026-11-23): "Why don't you use the youtube itself as the source?" and then "include
non-AI creators too, keep it broad, whatever helps my channel". The pick of how to run it was left to the
lead ("your pick").

## Goals

- A wide YouTube sweep: recent videos from small channels that did far better than that channel's usual
  views, across broad formats (games, building and making things, hacks, experiments, challenges), with
  or without AI.
- Pitches start from those breakouts. Each pitch takes a format that is winning for small channels now
  and moves it into the channel's lane ("watch AI agents build a real game or tool from start to finish,
  struggles included, and see if it works"). The breakout is the outlier the pitch cites, and its
  numbers are the proof.
- The existing gather and score stay as they are. HN, GitHub and the other sources stay as trend backup.
- The pack's packaging outliers stop surfacing old videos.

## Non-goals

- No scheduler or unattended job. The sweep runs when a session runs it.
- No change to how an idea is scored (the 60 code points, the 40 scorer points, the thresholds, the
  thin-niche cap).
- No copying. A breakout is a format signal; the channel rule against copying still holds (R4 asks for
  our twist).
- No Shorts. The finder already drops videos under 61 s; keep that.

## Anti-goals

- A sweep that quietly spends the day's YouTube API budget so `idea-gather` fails after it.
- A sweep result that looks like a fact when the step failed. A failed or partial sweep says so, like
  every other scout step.
- Pitches that are just the breakout with "AI" in front. R35 (no AI as the headline of a title) still
  applies.

## Constraints (from the code today)

- Searches: `tools/outliers/outliers.mjs` searches with `ytsearchN:<q>` through yt-dlp (line 240), so it
  has no upload-date filter. Scout's own search (`scout/src/yt/search.ts:21-22`) already uses YouTube's
  results page with a filter (`MONTH`: this month, sorted by view count). The sweep needs that kind of
  recent-only search, or its results are the all-time hits again.
- Baselines: the finder gets each channel's usual views from the API (uploads playlist, 1 unit a
  channel, plus `videos.list`), cached 7 days, answered by the scout through its budget guard. A cold
  pass of 16 searches at 20 results is about 430 units (`docs/how-to/find-outlier-videos.md`).
- Time: a yt-dlp search takes 1 to 3 minutes.
- Budget: the scout's daily YouTube budget (`ytDailyBudget`, default 10000, `scout/src/config.ts:37`)
  keeps 500 units back for cheap calls.

## Approaches considered

1. Sweep at scout time, in the background. `/yt:idea` starts it first, says how long, and keeps results
   for 7 days so a second scout that week starts at once. No new setup, costs nothing when not scouting,
   one wait per video.
2. A daily job on the Mac. Fresh results every morning and no wait, but the Mac must be awake, the owner
   installs the job (agents don't run unattended jobs), and it spends quota on days nobody scouts.
3. A rolling slice. Each scout run sweeps a quarter of the formats and keeps 14 days. Short waits, but a
   format is often stale exactly when it's needed.

Picked: 1 (lead's call after the owner said "your pick"). The owner scouts about once per video, so an
hour once per video is cheap. 2 can be added later on top of the same command.

## What gets built

### `yt scout sweep`

A new scout recipe, run as `yt scout --channel <id> sweep`.

- Reads a list of sweep searches from the channel's `sources.yaml` (`sweepQueries`). The starting list is
  broad, about 30 searches, covering games ("i made a game in", "i built a game"), making ("i built my
  own", "from scratch"), hacks ("i hacked my", "reverse engineered"), experiments ("i tried", "i let"),
  challenges ("in 7 days", "for 24 hours") and AI builds ("i let ai build"). The owner edits the list
  freely. Builder: write the list; keep it broad and not AI-only.
- Searches only recent uploads (see Constraints). Then it computes each hit's score the way the finder
  does (views over the channel's usual views).
- Each sweep search runs twice, with the this-week and the this-month filters that `search.ts` already
  has (`WEEK`, `MONTH`). Month alone, sorted by views, tends to return bigger channels; week adds the
  fresh small ones. (Lead's call.)
- Keeps a breakout when all of these hold, each number in a new `sweep` block in
  `channels/<id>/scout/idea.yaml` with its reason: uploaded in the last 30 days (matches the month
  filter); channel between 1k and 50k subscribers; score at least 5; at least 10,000 views (so a tiny
  channel's 2,000-view video does not count as a breakout). These are starting guesses, provisional until
  the channel's own results replace them. The `sweep` block is separate from `smallChannel` (1k to 10k),
  which the idea score keeps using unchanged: the sweep looks for formats, and a 40k channel's breakout
  is still a format signal. (Lead's call.)
- A breakout is left out of its own channel's baseline, so a small channel's hit does not pull its own
  median up. (Lead's call.)
- Stores breakouts so a pitch can cite them as `o:` refs (they are packaging outliers), with the sweep
  search that found each one. A later idea gather that imports the same video must not overwrite or drop
  the sweep fields. Results are reused for 7 days; `--fresh` sweeps again. A sweep newer than 7 days
  prints its age and exits at once.
- Writes its state (running, ok or partial with the reason, started and finished times, units spent) to
  the scout database, so the pack and the summary can say what the sweep did.
- Prints before starting how long it expects to take and the API units it expects to spend, and stops
  before the budget leaves less than what one full `idea-gather` needs. The reserve is the largest real
  gather in `quota_log` (cold worst case), on top of the 500 units the scout already keeps back. With no
  gather in the log, use the cold 16-search figure from `docs/how-to/find-outlier-videos.md`. (Lead's
  call.)
- A failed search, a blocked yt-dlp or a spent budget marks the sweep partial with the reason, never a
  silent empty list.

### The pack

- A new first section, "Breakouts on channels under 50k": the sweep's breakouts, newest sweep only, grouped by
  the search that found them, each with views, score, subscribers, upload date and title. If no sweep has
  run in 7 days the section says so and names the command.
- The existing "Packaging outliers" section drops videos older than 12 months (the outlook already
  ignores videos older than a year). This cut is for the pack only. An `o:` ref still resolves for any
  stored video, so existing pitches keep working.

### `/yt:idea` (commands/idea.md) and the how-to

- No-argument scout: step 1 becomes "run the sweep as a background process (say how long), then the
  scout pack". The agent waits for the process to exit, then writes pitches.
- At least half the pitches (3 of 5) start from a breakout, when the sweep found at least 3. A partial
  or empty sweep does not stop the scout: pitches come from the pack, and the scout summary says what
  the sweep found and why it fell short. (Lead's call.)
- A pitch that starts from a breakout cites the breakout as an outlier, says in
  `outlierWhy` why it worked and in `twist` how the lane changes it, and includes the sweep search that
  found it among its own searches, so the existing check that a pitch's outliers come from its own
  search still passes.
- `docs/how-to/find-an-idea.md` gets a short part on the sweep: what it searches, the filters with their
  reasons, the time and the cost.

## Left to the builder

- How the recent-only search is added (a window option in the finder, or a sweep path that reuses
  scout's `search.ts` and the finder's baselines). Prefer one search path, not two copies.
- Where breakouts are stored (a sweep column in `packaging_outliers` with the upload date and
  subscribers, or a new table), as long as `o:` refs resolve and the pack can filter them.
- Whether searches run in parallel to keep the sweep under about an hour, within yt-dlp's refusal
  limits.
- Tests: fixtures only, no network, like the finder's tests.
