# Idea score: find, check and score a video idea

## Why

The owner wants one command that finds a video idea, or checks one of theirs, and scores it so the
pick is the one most likely to get views and subscribers. Today the pieces exist but are spread over five
commands (`scout`, `check-idea`, `outliers`, `made`, `suggest`), print to the terminal only, keep
nothing, and rank on the agent's own 1 to 5 grades (`scout/src/pitch/rank.ts:3-10`). Nothing records a
prediction, so nobody can ever tell whether a pick was right.

No score can promise a hit before upload. Luck plays a big part, and the strong predictors (early
audience signals) do not exist before upload. So the command ranks by evidence, says how sure it is, names
the main risk, and records every forecast so the channel's own videos can check it later. Once an idea is
approved, all later work (`/yt:start`, the hook, the recording) focuses on that one idea.

The design comes from a bakeoff of four designs and a check of the ask (workspace/features/idea-score/
bakeoff.md). The pick was the combined design, with five fixes from the head-to-head attacks.

## Goals

- One command, `/yt:idea`, with two modes:
  - No argument: scout, check the candidates, show the top 3 side by side, each with its full report.
    The owner picks one.
  - The owner's idea as the argument: the full check, a detailed summary, the report page, and 3
    alternatives.
- One overall score per idea (0 to 100), built from visible parts, each part showing where its number
  came from.
- A growth outlook per idea: likely views and new subscribers after 28 days, as a range, with how sure
  the tool is.
- A report page per idea that reads fast: verdict and score first, key numbers next, detail after.
  The design sketch is `.superpowers/brainstorm/93439-1794306959/content/report-layout-v3.html`
  (untracked; the numbers in it are made up).
- Comparison: the top 3 on one shared scale, with the best value in each row marked, and old reports
  kept so later ideas can be compared with earlier ones.
- A forecast ledger: every scored idea's parts, weights and range are frozen when scored. After upload,
  the real numbers are joined to the picked idea's forecast.

## Non-goals

- Predicting a hit. The page never says "likely to succeed" while confidence is low.
- Google Trends or any paid trend service. Trend comes from the scout's own collectors.
- Transcripts of every winner. Step 2 may read the first 30 seconds of the top 3, nothing more.
- Uploading, posting or sending anything. The scheduler recipes (`dev`, `once`, `digest`, `weekly`) are
  never called.

## Anti-goals (failure even if it works)

- A polished number that hides a guess: a score with no visible parts, a range with no sample size.
- The agent grading its own pitch (the channel already forbids that for hooks:
  `skills/story-principles/SKILL.md:13`).
- A range built only from videos that broke out. That reads too high from day one.
- A missing fetch filled in with a guess. A failed part says it failed, and the score says it is partial.

## Constraints

- YouTube quota: 10,000 units a day, shared with the scout's collectors. A `search` call is about 100
  units; `videos` and `channels` cost 1 per call of up to 50 ids (`scout/src/yt/api.ts`).
- The outlier finder is an external command named by `OUTLIER_FINDER` in the scout's `.env`
  (`scout/src/session/finder.ts:29-43`). It scrapes, costs no quota and takes 1 to 3 minutes a search.
  Its settings are written per run (`finder.ts:24`, `:75`): 20 results a search, a 30-video channel
  sample for the channel median, 20k+ views, 3+ minutes, top 40.
- `made` returns only the top 5 by views from the last 30 days (`scout/src/yt/recent.ts:18-21`).
- Pitches already carry `effortDays` and `trendLifeDays` (`scout/src/pitch/types.ts:38-39`); rank ignores them.
- Owner analytics (subscribersGained, CTR, retention) come from `yt measure` and the scout's OAuth
  (`scout/src/yt/analytics.ts`); they exist only after upload and after `yt scout auth-youtube`.
- Public subscriber counts are rounded and can be hidden. A hidden count is left out, never guessed.
- Channel rules (scout/config/channel.md) are a hard gate: no face, no money, country or employer, no
  copying, something the owner builds and films. Breaking one drops the idea; it never gets a score.
- The repo's rules: no vendor name in committed files, no em-dashes, the owner approves every config change.

## Approaches considered (bakeoff, two judges, 8-dimension rubric)

- Combined design, 77 of 100. A forecast spine, plus a test of the title and thumbnail against the real
  competition, plus a feasibility gate, plus subscriber parts (series, viewer asks). Best on feasibility,
  zero-data use and subscribers. Weakest on build cost and on false precision, which the fixes below address.
- Forecast and ledger only, 67. Trustworthy and checkable, but never asks whether the owner can make it.
- Packaging-first, 66. Strong on the click, but no growth range and weak on subscribers.
- Subscriber-first, 63. Best on subscribers, weak on feasibility.
- The first sketch (a descriptive report), 51. No score, no range, nothing checkable.

The owner picked the combined design with the five fixes, built in two steps, step 1 first.

## The design

### Data for one idea (the full pass)

1. Searches: the agent picks 3 or 4 searches a viewer would type. For each:
   - the outlier finder as today (winners, scores);
   - a fair-sample run of the finder with no view floor, so the sample includes videos that did not
     break out (fix 1). If the finder cannot run without the floor, fall back to one `search` call per
     search (about 100 units, up to 50 results) and say so on the page.
2. `suggest` on the 1 or 2 main topics (no quota).
3. One `made` search (about 101 units).
4. `videos` and `channels` for every video found (a few units): views, likes, comments, duration,
   publish date, thumbnail, subscriber count.
5. The scout's stored signals: rising Reddit, HN, GitHub, release and game-chart signals, and viewer
   comment requests (`scout/src/yt/comments.ts`), matched to the idea.

About 110 units per idea. Time is set by the outlier finder (1 to 3 minutes a search, two runs a
search with the fair sample); see the run-time budget below.

### The score (0 to 100)

Code computes at least 60 of the 100 points (fix 2). Weights live in config, each with a reason, marked
provisional.

Code parts (60):
- Demand 20: typical day-28 views of small-channel videos in the fair sample; matching search suggestions.
- Breakout odds 15: the share of small-channel videos (1k to 10k subscribers) at 3x or more their
  channel's usual views, with the sample size. Channels under 1k are left out of this ratio, because
  tiny channels inflate it. Under 12 videos it says "too thin" and caps the overall score at 60.
- Competition 10: made in the last 30 days, against demand. Higher means less crowded.
- Trend 10: rising signals about the idea in the last 14 days, and the trend's life against the build
  time. A trend that dies before upload scores 0.
- Influence 5, its own visible part (fix 3): who is talking about it and how big their reach is (HN
  points, the subreddits, the size of the channels that made it recently).

Judgement parts (40), from a separate scorer agent that did not write the pitch. It sees only the
evidence, and must cite a ref for every point:
- Packaging 15: does the title and thumbnail stand apart from the top results for the search, carry an
  angle that works, and make a promise the video can pay by 0:20.
- Impact 15: series potential (3 next episodes named, else capped), viewers asking for it,
  subscribers per view of small-channel winners, fit with the channel.
- Feasibility 10, also a gate: the build fits the week (`effortDays`), a working result on screen by
  0:20, what could go wrong on camera. A failed gate makes the verdict "change" or "drop" whatever the score.

The code adds the parts up. The agent never writes the total.

### The growth outlook

- Likely views: the 25th to 75th percentile of day-28 views of small-channel videos in the fair sample.
  Ages are evened out to day 28 by a decay curve in config.
- New subscribers: views times a subscribers-per-1,000-views range. Public data has no per-video
  subscriber gain, so until the owner has 2 videos the page shows a rough range from a general rule,
  marked "rough, from a general rule" next to the number (owner's choice). The rule and its source sit in
  config with the reason. After 2 of the owner's videos, the page shows the channel's own
  `subscribersGained` per 1,000 views next to the rough range, and the rough one is dropped once the owner
  approves.
- Confidence: the sample size, how wide the range is, and the ledger record. Until 3 forecasts have been
  checked, the page says "low confidence: a ranking of niches, not a promise". It also says "a new channel
  usually lands below this range" until the owner's own videos say otherwise.

### Run-time budget

All searches run, both the winners run and the fair-sample run (owner's choice). That is about 10 to 25
minutes to check one idea and 30 to 60 minutes for a scout run. The command says at the start how long it
expects to take, prints progress per search, and reuses finder results from the last 7 days for the same
search instead of running it again.

### Verdicts and ties

Each idea gets go, change or drop, with one reason and the main risk. Ideas within 5 points of each
other are shown as a tie, never as a ranking (fix 4).

### The two modes

- `/yt:idea` with no argument: the scout collects, the agent writes 3 to 8 pitches. Each gets a cheap
  pass: suggest, outliers, stats, and the code parts. The top 5 get the full pass. The top 3 by overall
  score are shown side by side, with at least 2 different angles among them. The owner picks one, and the
  pick is recorded as their verdict in their words.
- `/yt:idea <the owner's idea>`: the full pass, the summary in the chat, the report page, and 3
  alternatives: 2 repackagings of the same build, and 1 shaped as episode 1 of a series. Each has the
  same score and outlook.

### The report page

One HTML page per idea, kept so later ideas can be compared. Key facts first:
1. the verdict and the overall score;
2. the growth outlook;
3. the four top stats;
4. how the score adds up.
Then: winners, demand, competition, impact, feasibility, channel rules, review (strong, risk, make it
better), alternatives, the draft pitch, and the thresholds used. A top-3 page compares the three on one
table. A failed fetch shows as failed on the page (fix 4).

### Where a scored idea lives

Every scored idea is saved as a scout pitch, so the existing chain keeps working: `/yt:verdict`, then
`/yt:start` (which takes the pitch id), then `yt shipped`. This includes the owner's own idea and its 3
alternatives in mode 2. The idea score sits beside the old `scores` and `rank`; it does not replace them.
The separate scorer, not the pitch's writer, fills the old 1 to 5 grades too, so `add-pitches` keeps
working. The unattended digest and breakout alert keep reading `rank` and are not changed.

### The forecast ledger

Every scored idea is appended to a ledger with its parts, the weights version, the range and the date,
picked or not. When the owner picks an idea, its row is marked picked. Step 1 stops there.

Step 2 closes the loop. The forecast is for day 28, so `yt measure` gets a 28 d reading next to 48 h and
7 d. After upload, `yt scout shipped` links the video, and the 28 d reading joins the real views,
`subscribersGained`, CTR and retention to the frozen forecast: inside the range or not. After 2 videos,
`/yt:after-publish` proposes weight and range changes (the channel's rule: two make a rule); the owner
approves each one. After 5 or more, the weights can be refit, again only on the owner's yes.

### After the pick

"Focus on this idea" means: the pick is recorded as the owner's verdict, `/yt:start` takes that pitch id
as today and prints the link to the idea's report, and the new video folder's `video.json` keeps the
report path so `/yt:hook` can reuse the idea's searches. Nothing else changes in step 1.

### The commands

`/yt:idea` replaces `scout`, `check-idea`, `outliers`, `made` and `suggest` as the one entry point for
finding ideas. `/yt:verdict` and `/yt:shipped` stay. The shell recipes (`yt scout made`,
`yt scout suggest`, `yt scout find-outliers`) stay for direct use.

## Two steps

- Step 1, about 5 days: the data pass with the fair sample, the score parts, the separate scorer, the
  growth outlook, verdicts and ties, the ledger, the report page and the top-3 page, the one command.
- Step 2, 3 to 4 days: the side-by-side grid of real competing thumbnails and ours for the packaging
  part, the first 30 seconds of the top 3 winners, the 28 d reading in `yt measure`, joining real results
  to the frozen forecasts, the after-publish proposals, and refitting the weights after 5 or more videos.

## Decided by me (the owner can overrule)

- Reports go to `~/Movies/yt/ideas/<date>-<slug>/report.html`, next to the other outputs (`paths.outputBase`),
  and the ledger to `scout/data/forecasts.jsonl` (`scout/data/` is not committed).
- The page is a local HTML file opened in the browser. Nothing is published.
- The 5 old commands are removed, not kept as aliases, so the menu stays short.
- The new code lives in the scout (`scout/src/idea/`), next to the data it reads, with vitest tests that
  never call YouTube.

## Left to the builder

- The exact formulas inside each code part, and the decay curve, as long as each threshold sits in
  config with its reason and the page prints it.
- How the finder's fair-sample run is made (its settings or a second mode), after checking what the
  finder accepts.
- The HTML layout details, following the sketch.
