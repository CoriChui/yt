# Find an idea

`/yt:idea` finds a video idea, or checks yours, and scores it. The command is in `commands/idea.md`; the code is in `scout/src/idea/`; the numbers are in `scout/config/idea.yaml`, each with its reason.

- `/yt:idea` with no argument scouts. It writes 3 to 8 pitches, gives each a quick pass, gives the best 5 the full pass, and shows the top 3 side by side. You pick one.
- `/yt:idea <your idea>` checks yours. You get the report, a short summary and 3 alternatives: 2 new packagings of the same build and 1 shaped as episode 1 of a series.

Searching takes 1 to 3 minutes per search, 3 or 4 searches per idea, 40 results each. The command says how long before it starts. Searches are kept for 7 days in `~/Movies/yt/ideas/.finder-cache`, so checking an idea again soon is faster.

## What the score is

One score out of 100, built from parts you can see. Code computes 60 of the points from data:

- **Demand (20):** how many views a typical small-channel video in this niche gets by day 28, plus up to 20 for the idea's searches that YouTube suggests as you type (a search it suggests is one people really type).
- **Small channels win (15):** the share of small-channel videos (1k to 10k subscribers) that beat 3x their channel's usual views. Channels under 1k are left out because their ratios run wild.
- **Competition (10):** how many of the most-viewed videos on the topic from the last 30 days (up to 50; YouTube sometimes returns fewer, and the report says how many were checked) are about this idea. Fewer is better.
- **Trend (10):** talk about it on HN, Reddit, GitHub and release feeds in the last 14 days. It scores 0 when the trend ends before your upload. When the scout collected no signals at all in those 14 days, the part shows as failed, not 0, and the report says how old the newest collected signal is.
- **Influence (5):** who is talking about it and how far they reach. It fails when the signals or the recent-makers check are missing.

A separate scorer agent gives the other 40. It sees only the evidence, never the pitch writer's reasons, and it cites a source for every score. A source that is not in the evidence is refused:

- **Packaging (15):** does the title and thumbnail stand apart from the top results.
- **Impact (15):** series potential, viewers asking for it, fit with the channel.
- **Can you make it (10):** fits a week, works on screen by 0:20. Failing this turns the verdict to "change" or "drop" whatever the score.

A broken channel rule (face, money, country, employer, copying, not something you build and film) drops the idea with no score.

The verdict is go at 65 or more, change at 45 to 64, and drop under 45. When fewer than 12 small-channel videos exist, the niche is too thin to judge: demand and "small channels win" are pulled toward a low 25 in proportion to how few videos there are, the score is capped at 60, and the page gives no views range. Ideas within 5 points of each other are a tie. A step that failed (no network, no quota) shows as failed and marks the score partial. It is never filled in with a guess. When the search itself failed, the verdict is "incomplete, run again", and nothing is saved or frozen.

## The growth outlook

The outlook is likely views after 28 days: the middle half of small-channel videos in the niche, counting the flops, not only the hits. Videos older than a year are left out: the decay curve stops there, and old videos in search results are the ones that lasted. New subscribers come from views times 0.5 to 4.6 subscribers per 1,000 views. That is a rough general rule from one public study of 76 channels, and the page says so. It is replaced by your channel's own numbers after 2 videos, with your yes.

It is a range, not a promise. Search results favour videos that did well, so the range may read high, and the page says so. A new channel usually lands below it. Until 3 forecasts have been checked against real results, the page says the confidence is low.

## Where things go

- Reports: `~/Movies/yt/ideas/<date>-<slug>/report.html` (your local date), with `evidence.json`, `judge.json` and `scored.json` next to them. Compare pages go in `~/Movies/yt/ideas/<date>-compare-<time>/`.
- Every scored idea is saved as a scout pitch, so `/yt:verdict`, `/yt:start` and `yt shipped` work as before. The alternatives are the exception: they are scored without saving, so the scout's digest does not fill up with them. Take one and it is saved then.
- Gathering an idea again moves its old `judge.json` to `judge.old.json`, since it judged other evidence. The scorer runs again.
- The forecast ledger is `scout/data/forecasts.jsonl`, and it is not committed. Every score is frozen there, with a version of the numbers it used (any weight or threshold change gives a new version). `/yt:verdict <id> taken` marks the pick, and undoing that verdict unmarks it.
- `/yt:start` links the report in the new video's `video.json` (`idea.report`), and `/yt:hook` starts from the idea's searches.

Comparing forecasts with real results (a 28-day reading in `yt measure`) and the proposals to change the numbers come in step 2 (`workspace/features/idea-score/spec.md`).
