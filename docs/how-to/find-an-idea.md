# Find an idea

`/yt:idea` finds a video idea, or checks yours, and scores it. The command is in `commands/idea.md`; the code is in `scout/src/idea/`; the numbers are in `channels/<id>/scout/idea.yaml`, each with its reason.

- `/yt:idea` with no argument scouts. It writes 3 to 8 pitches, gives each a quick pass, gives the best 5 the full pass, and shows the top 3 side by side. You pick one.
- `/yt:idea <your idea>` checks yours. You get the report, a short summary and 3 alternatives: 2 new packagings of the same build and 1 shaped as episode 1 of a series.

To see how much people search a keyword before you commit to it, run `yt demand "<keyword>"` (see [check-search-demand.md](check-search-demand.md)).

Searching takes 1 to 3 minutes per search, 3 or 4 searches per idea, 40 results each. The command says how long before it starts. Searches are kept for 7 days in `.finder-cache` inside the reports folder, so checking an idea again soon is faster.

Every scout call the command makes carries `--channel <id>` (the id from `yt channel` in the video folder). Run directly, a scout recipe takes its channel only from that flag or `YT_CHANNEL`, not from the folder it runs in. `yt scout` adds `--channel <id>` itself in a video folder (the video's channel) when you gave none, and does not pass `YT_CHANNEL` on, so it picks the channel the same way every other yt tool does. Outside a video folder with no flag it is agent-devlog.

## What the score is

One score out of 100, built from parts you can see. Code computes 60 of the points from data:

- **Demand (20):** how many views a typical small-channel video in this niche gets by day 28, plus up to 20 for the idea's searches that YouTube suggests as you type (a search it suggests is one people really type).
- **Small channels win (15):** the share of small-channel videos (1k to 10k subscribers) that win, times 100. A win is set by `smallWin` in `idea.yaml`: at Agent Devlog, 10x the channel's usual views and 10k views. Without `smallWin` (the story channel) it is 3x (`winnerX`). Ordinary uploads beat 3x about 1 time in 5, so 3x says little. Wins on channels usually under `sleepyMedian` views are counted and named. `winnerX` still picks the winners list and views per day. Scoring an older idea again uses today's bar. Channels under 1k are left out because their ratios run wild.
- **Competition (10):** 100 times (1 minus the share of checked videos that are the same idea). The checked videos are the closest results from the last 12 months for the package title, plus up to 2 `rivalSearches` from the idea file (the mechanic in other people's words): up to 50 videos, in YouTube's relevance order. The scorer reads their titles and names the rivals; only those count. With none confirmed the part scores 100. When fewer than 20 were checked, it fails with "too few checked (N)" and the score is marked partial. The search costs 1 YouTube unit per query, 101 when yt-dlp is refused.
- **Trend (10):** 20 points for each confirmed signal from HN, GitHub and release feeds in the last 14 days (Reddit closed its RSS feeds on 2026-11-13, so its collector is off), up to 100. Code picks the candidates: a title that shares at least 2 of the idea's words, at least 1 of them specific to the idea. A specific word is not in the topic, not in 2 or more of the searches and not an everyday word ("own", "where", "made"). Matching folds simple plurals ("worlds" is "world") and ignores generic words (ai, agent, model, tool, generation, video, new, best, free, make, build and a few more; the list is `genericWords` in `idea.yaml`). The scorer then names the candidates that really are about the idea; none confirmed is 0. It also scores 0 when the trend ends before your upload. It fails, not 0, when the scout collected no signals in those 14 days, or when the newest collected signal is more than 3 days old: "the newest collected signal is N days old: run yt scout --channel <id> scout". The age is measured at the time the evidence was gathered.
- **Influence (5):** HN points divided by 5, plus 10 for each signal that is not from HN, up to 100, from the same confirmed signals as Trend. It fails in the same cases as Trend. Recent makers do not add to it.

Until the scorer has judged, `idea-gather` prints "waiting for the scorer to confirm" for these parts. `judge.json` lists the confirmed ones as `matches` (signal ids) and `rivals` (video urls), `[]` for none. `idea-score` refuses a `judge.json` that leaves a needed list out or names something that is not in the evidence.

Evidence gathered with an older matching rule has another `matchRule` number or none. A saved score stays as it is. Scoring that evidence again shows competition, trend and influence as failed ("gathered with the old match rule: run idea-gather again"), never a guessed number.

A separate scorer agent gives the other 40. It sees only the evidence, never the pitch writer's reasons, and it cites a source for every score. A source that is not in the evidence is refused:

- **Packaging (15):** does the title and thumbnail stand apart from the top results.
- **Impact (15):** series potential, viewers asking for it, fit with the channel.
- **Can you make it (10):** fits a week, works on screen by 0:20. Failing this turns the verdict to "change" or "drop" whatever the score.

## The Idea rules

The score reads the Idea section of `skills/story-principles/creator-rules.md`. Two things make sure it is read, even when someone runs a raw scout recipe instead of `/yt:idea`:

- `yt scout idea-brief <idea folder>` writes `judge-brief.md` from code. It holds the Idea section word for word, the hook family table (`config/defaults.json`, key `hook`) and the channel's `profile.md` (lane, audience, standing rules, angles: the channel's packaging taste). `idea-gather` writes it too. The scorer judges from this brief, not from a hand-made one. `idea-score` refuses a folder without `judge-brief.md`.
- `judge.json` must list `rulesApplied`, the Idea rule ids the scorer used. `rulesOk` can be true only when the list is there and every id is in the Idea section. The ids are read from the file, so the check follows it.

`idea-score` also checks the pitch itself against the rules code can decide, and prints each miss as `warning R<id>: ...` (they show on the report too):

- R1: a rough one-line title, a thumbnail sketch and a promise.
- R4: why the outlier worked, and our twist (two different lines).
- R35: no title (the idea's, the rough package's, the pitch's packaging title) opens with AI as the headline ("AI builds", "Can AI predict", "Three AIs ..."). The rule stays as written. Naming the AI model in a title is a separate owner call.
- R41: the channel profile has one lane sentence under `## Lane`.

A rule whose id is no longer in the file is skipped. A pitch with a warning cannot be a "go": the verdict becomes "change" and the reason names the rules.

Alternatives are listed in `alternatives.json` as `[{ "dir": "<folder>", "family": "<hook family>" }]`. `idea-score` refuses the list when an entry has no family, a family is not in the table, the alternatives span fewer than two families, or any alternative title opens with AI as the headline. The report shows each alternative's family.

No pick before the hook: the report marks every title "hook untested" until `hook/pick.json` exists for the video (`yt scout` passes the video folder in a video folder). `yt scout verdict <id> taken` prints the same warning when there is no pick yet. It does not block the verdict.

## Stranger test

The scorer also writes a `stranger` part of `judge.json`: the idea as one line for someone who has never opened a terminal, and five yes or no checks of it. The checks are: a stranger gets it from the line alone, it leans on something most people know, something can be won or lost, the payoff can be seen without reading code, and it can be filmed for real. Each check has a why and a ref into the evidence.

It is a gate, not a weighted part. The score and its thresholds do not move. If any check fails, the verdict is "change" at best (or "drop" when the score is under the change line), and the reason names the first failed check. A broken channel rule still drops first. The code checks the line: at most 12 words (`stranger.maxWords`) and none of the words in `stranger.jargon`, both in `channels/<id>/scout/idea.yaml` (`scout/src/idea/score.ts`, `readJudge`). A `judge.json` without `stranger` is refused and the scorer runs again. Ideas scored before the test still open and are shown as "not tested".

A broken channel rule (face, money, country, employer, copying, not something you build and film) drops the idea with no score.

The verdict is go at 65 or more, change at 45 to 64, and drop under 45. When fewer than 12 small-channel videos exist, the niche is too thin to judge: demand and "small channels win" are pulled toward a low 25 in proportion to how few videos there are, the score is capped at 60, and the page gives no views range. Ideas within 5 points of each other are a tie. A step that failed (no network, no quota) shows as failed and marks the score partial. It is never filled in with a guess. When the search itself failed, the verdict is "incomplete, run again", and nothing is saved or frozen.

## The growth outlook

`sizeNotes` in `idea.yaml` adds a measured line for channels far below the outlook's size, only when the idea's title or topic names the note's word. It changes no score.

The outlook is likely views after 28 days: the middle half of small-channel videos in the niche, counting the flops, not only the hits. Videos older than a year are left out: the decay curve stops there, and old videos in search results are the ones that lasted. New subscribers come from views times 0.5 to 4.6 subscribers per 1,000 views. That is a rough general rule from one public study of 76 channels, and the page says so. It is replaced by your channel's own numbers after 2 videos, with your yes.

It is a range, not a promise. Search results favour videos that did well, so the range may read high, and the page says so. A new channel usually lands below it. Until 3 forecasts have been checked against real results, the page says the confidence is low.

## The YouTube sweep

`yt scout --channel <id> sweep` looks for formats that are winning for small channels right now, with or without AI. `/yt:idea` starts it before the scout pack, and at least 3 of the 5 pitches start from what it found when it found at least 3. The code is `scout/src/session/sweep.ts`.

It runs every search in `sweepQueries` (in `channels/<id>/scout/sources.yaml`) twice: first for this month's uploads, then for this week's, both sorted by views. Month alone tends to return bigger channels; the week adds the fresh small ones. The two run one after the other, so the week reuses the channels the month already fetched. While a sweep runs, a second one refuses to start (`a sweep is running since <time>`), with `--fresh` too. A sweep that started over 3 hours ago and never finished counts as failed and no longer blocks. The list is broad on purpose (games, making things, hacks, experiments, challenges, AI builds). Edit it freely.

A channel off the tech lane can turn collectors off with `collectorsOff` in the same `sources.yaml`. The story channel turns off `hn`, `github`, `releases`, `huggingface` and `games`, so its pack shows no Hacker News, GitHub or game-chart signals, and those titles no longer feed its rotating discovery searches. The names that can go in the list are `OPTIONAL_COLLECTORS` in `scout/src/config.ts`. Any other name stops the scout with a message that lists them. The YouTube collectors always run.

Each hit is scored the way the outlier finder scores any video: its views over its channel's usual views. The hit itself is left out of its own channel's baseline, so one big video does not pull its channel's usual views up. A hit is kept as a breakout only when all of these hold (the `sweep` block in `idea.yaml`, with its reason):

- uploaded in the last 30 days (`maxAgeDays`), the same span as the month search;
- a channel from 1,000 to 50,000 subscribers (`minSubs`, `maxSubs`). This is wider than the score's own 1k to 10k band, which stays as it is: the sweep looks for formats, and a 40k channel's hit is still a format signal;
- at least 5 times the channel's usual views (`minScore`);
- at least 10,000 views (`minViews`), so a tiny channel's 2,000-view video does not count.

These numbers are starting guesses until the channel's own results replace them. They do not change any score.

A hit with no upload date or no subscriber count is dropped and counted in the sweep's reason. Kept breakouts are stored as packaging outliers, so a pitch can cite one as `o:<id>`, with the searches that found it. A later idea-gather that finds the same video keeps those searches. When an idea's searches include a sweep search, idea-gather adds the newest sweep's breakouts for that search to the evidence sample, marked `"from": "sweep"`. That way a pitch built from a breakout can cite it. They are picked winners, not a fair sample, so they stay out of the niche stats, the outlook and the report's video counts. The pack shows the newest sweep first, under "Breakouts on channels under 50k", grouped by the search that found each one. While a sweep is still running the section says `sweep running since <time>`: wait for it to exit, then run `yt scout --channel <id> pack` for a pack with its breakouts.

A sweep is reused for 7 days (`reuseDays`): run it again and it prints its age and exits at once. A partial sweep is reused for 1 day only, so the next day's scout tries again. `--fresh` sweeps again, and fetches the searches and video details again instead of reading them from the cache, since views change. Channel listings still come from their 7-day cache. Its last line says what happened: `sweep <status>: <n> breakouts from <n> searches, <n> units`, and a reason when it is partial or failed. Partial means a window failed, some searches failed (yt-dlp was refused and the API gave no answer; the reason says how many of all), the API refused calls, or some videos had no details. Failed means both windows failed or nothing came back; only then does it exit with code 1.

Before it starts it prints how long it expects to take and the API units it may spend. Its API calls stop before they reach a reserve kept for one idea-gather, on top of the 500 units the scout always keeps back. That reserve is the most units any single idea-gather run spent in the last 30 days, and never less than 430 units (the cold 16-search pass). Each gather tags its calls in the quota log with its own run, so older untagged calls don't count. The sweep tags its own calls in the quota log, so the units it reports are its own, even when a gather runs at the same time. Once the API says no on budget, the sweep does not carry on with yt-dlp for channels and video details (that would take hours): hits with no baseline are dropped and counted, and the sweep is partial with the budget as the reason.

The first real sweep (2026-11-23, Agent Devlog, 30 searches, cold cache) ran both windows at once, took 8 minutes and spent 2,481 API units. It kept 164 breakouts. With the windows in turn the estimate is up to 16 s for each search of each window (16 minutes for 30 searches), and less in practice, since the week reuses the month's channels. Later sweeps reuse the cached channels and videos, so they cost less. The budget is shared with the rest of the scout, so with a 5,000-unit day a sweep is best run once per scout.

## YouTube trends without searches

The sweep and the discovery searches only see what their words name. Four more parts read YouTube from other sides, so a trend no search names still shows up. They run in every scout pass (`yt scout --channel <id> scout`), and their settings sit under `trends:` in `channels/<id>/scout/sources.yaml`. Every setting has a default in `scout/src/config.ts`, so a channel without the block gets all of it. All calls go through the same budget guard as the rest of the scout, and a part stops when the day's budget minus the idea-gather reserve is reached (see The YouTube sweep). A channel can turn the first two off with `charts` and `network` in `collectorsOff`.

**YouTube's charts** (`scout/src/yt/charts.ts`). The scout reads `videos.list?chart=mostPopular` for each region and category in `trends.charts` (default US and GB; category 0 is the chart with no category, then 20 Gaming, 28 Science & Technology, 24 Entertainment, 1 Film & Animation). That is 1 unit per chart, so 10 units a read, at most every 12 hours. Each video is scored against its channel's usual views, the same way the sweep scores a hit: the video itself is left out of its channel's baseline, Shorts are dropped, and a channel's baseline is read once and kept 14 days. A new channel's baseline costs about 2 units (its last 20 uploads, then their views), at most 60 new channels a run (`maxBaselines`), so the first read can cost up to about 130 units and later ones far less. A video is an outlier from 3 times its channel's usual views (`minRatio`). A big channel's ordinary upload at 1.2x is "on the charts", not an outlier. Since July 2025 YouTube's most-popular chart mixes the Music, Movies and Gaming charts, so it leans to big channels and games. If YouTube has no chart for a region and category (a 400 answer, `videoChartNotFound`), that is a note in the pack, not a failure; the run only fails when no chart answers. The pack shows it under "On YouTube's charts": the outliers first, then the rest by views per day, each with the chart it was on. A chart outlier can be cited in a pitch as `v:<id>`.

**The channel network** (`scout/src/yt/network.ts`). The channel of every sweep breakout and every chart outlier joins a tracked set, with the video that brought it in. Once a day (`checkEveryHours`) the scout reads each channel's uploads list, which is 1 unit a channel, takes the first views reading of new videos (1 unit per 50), and flags an upload that beats the channel's usual views (3x, `minRatio`; the video that brought the channel in is not flagged again). A channel's first check reads its last 20 uploads, so it has a baseline. A channel leaves after 60 days without a flagged upload (`quietDays`). The set is capped at 300 channels (`cap`); over the cap the ones quiet longest leave first. At the cap that is about 300 units a day for the uploads lists and a few dozen for first readings, and the first day of a full set costs about 130 more. The watchlist collector then re-reads the views of every video from the last 14 days, network ones included, at 1 unit per 50 videos each pass. A watchlist channel is already tracked and does not join. The pack shows the flags under "Channel network", with views per day and the video that brought the channel in.

**Searches from signals** (`scout/src/yt/signal-searches.ts`). Each scout run adds up to 5 searches (`signalSearches.max`) built from the top themes and the top rising signals, for example "gta 6" or "rust rewrite". A theme searches its named alias when it has one ("gta 6", not "gta"). A one-word theme that is an everyday English word (a lowercase entry in the system word list, `/usr/share/dict/words`), such as "car" or "secret", is no search, since it would find anything; a name like "gilla" still is. They live 7 days, with at most 10 alive at once, and never edit `sources.yaml`. The sweep runs them along with its own searches, which costs up to about 80 units a search (both windows) on top of a sweep. Discovery runs each of them once; its yt-dlp search is free, and search.list at 100 units is used only when yt-dlp was refused. The pack lists them under "Searches added from signals", with the day each ends. Setting `signalSearches.max: 0` turns them off.

**Themes** (`scout/src/session/themes.ts`). The pack's first section groups the last 14 days of sweep breakouts, chart outliers and network flags by the words their titles share. The words follow the idea score's rule (plurals folded, the generic word list left out), and a name with a number stays whole ("GTA 6", "Gemini 3"). A theme needs 2 separate channels; two videos of one channel count once. Themes are ranked by how many channels hit them, then by the views per day of all their videos added up. Two words that tag the same videos are one theme, with the second as "also". Each line gives the theme, the channel count, the best video (its ref, so a pitch can cite it) and its views per day. The flat lists stay below. Themes use no API units.

**Views per day.** Every breakout, chart and network row shows views per day since upload (at least 1 day old), and a network or watchlist video the scout has read twice also shows its recent speed (`now +420/h`). Rows sort by views per day inside their group, so a 3-day climber sits above a 30-day hit with the same ratio.

Not covered: YouTube has no site-wide stats, and the related-videos lookup was removed from the API in 2023, so nothing here crawls from one video to its neighbours.

## Where things go

- Reports: `<reports folder>/<date>-<slug>/report.html` (your local date), with `evidence.json`, `judge-brief.md`, `judge.json` and `scored.json` next to them. The reports folder is the channel's ideas folder (`yt channel path ideas`). Agent Devlog keeps using the old shared folder until its own exists. A `reportsDir` line in `idea.yaml` overrides both. Compare pages go in `<reports folder>/<date>-compare-<time>/`.
- Every scored idea is saved as a scout pitch, so `/yt:verdict`, `/yt:start` and `yt shipped` work as before. The alternatives are the exception: they are scored without saving, so the scout's digest does not fill up with them. Take one and it is saved then.
- Gathering an idea again moves its old `judge.json` to `judge.old.json`, since it judged other evidence. The scorer runs again.
- The forecast ledger is `forecasts.jsonl` in the channel's scout data folder (`scout/data/<channel id>/`; the old shared `scout/data/` until `yt channel migrate`), and it is not committed. Every score is frozen there, with a version of the numbers it used (any weight or threshold change, including the competition minimum, the staleness days, the breakout factor and the generic-word list, gives a new version). `/yt:verdict <id> taken` marks the pick, and undoing that verdict unmarks it.
- `/yt:start` links the report in the new video's `video.json` (`idea.report`), and `/yt:hook` starts from the idea's searches. After `yt channel migrate agent-devlog` the recorded report paths (in `forecasts.jsonl` and `video.json`) still name the old ideas folder and are not rewritten. `yt channel report <path>` prints where that report is now, and `yt init` uses the same rule.

Comparing forecasts with real results (a 28-day reading in `yt measure`) and the proposals to change the numbers come in step 2 (`workspace/features/idea-score/spec.md`).
