---
name: idea
description: Find a video idea, or check the owner's, and score it from visible parts with a growth outlook and a report page. With no argument it scouts and shows the top 3 side by side; with the owner's idea it checks that one and suggests 3 alternatives. Nothing is published.
argument-hint: "[your idea, or nothing to scout]"
disable-model-invocation: true
---

# Find or check an idea

Idea: $ARGUMENTS

Read first: `$(yt channel path profile)` (the channel and its rules) and `$(yt root)/docs/how-to/find-an-idea.md` (what each part of the score means). The numbers live in `$(yt channel path scout-config)/idea.yaml`. Run `yt channel path` from the video folder, or from anywhere for the default channel. A folder with no `video.json` yet doesn't know its channel: for a channel other than the default one, add `--channel <id>` to every `yt channel` call here (`yt channel list` shows the ids).

Also read the Idea section of `$(yt root)/skills/story-principles/creator-rules.md`. Two rules change what this stage makes: each idea gets a rough package (R1), and says why the outlier it leans on worked and what our twist is (R4). R35 keeps AI out of the headline of a title. Code checks these (and R41) in `idea-score`, and the scorer's brief holds the whole section, so running a raw scout recipe cannot skip them.

Run `yt rules checklist idea` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/idea.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary idea`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note.

Say how long it will take before starting: about 3 to 9 minutes of searching per idea, more for a scout run. First run `yt channel` in this folder and keep the channel id (its first word). Every scout command runs as `yt scout --channel <id> <recipe>`: a scout recipe takes its channel only from `--channel`, never from the folder, so leaving it off would score a story idea with Agent Devlog's settings. Pass absolute paths to the idea recipes: they run in the scout's own folder.

## Write an idea input

For each idea, write `idea.json` in a scratch folder outside the repo:

```json
{
  "slug": "timer-from-a-spec",
  "title": "An agent builds a tiny command-line timer from a one-page spec",
  "searches": ["ai builds app from spec", "agent coding challenge", "ai makes a cli tool"],
  "topic": "ai builds a timer",
  "effortDays": 4,
  "trendLifeDays": 30,
  "package": {
    "promise": "One line a stranger reads: what they will see happen.",
    "title": "A rough title, under 60 characters",
    "thumbnail": "The picture in one line, from a moment that will be filmed",
    "outlierWhy": "Why the outlier this pitch leans on worked",
    "twist": "What we do differently"
  },
  "watch": { "first15s": "What is on screen in the first 15 seconds", "terminalShare": "How much of the video is a terminal, roughly" },
  "pitch": { "...": "the add-pitches fields except scores, as in scout/docs/how-to/scout-in-a-session.md" }
}
```

- `searches`: 3 or 4 things a viewer would type. `packaging.query` in the pitch is one of them.
- `rivalSearches` (optional): up to 2 searches that name the idea's mechanic in other people's words ("monster that mimics your voice", "proximity voice horror mod"), for the rival search. The package title is always searched. Write them when others would call the same thing by another name. Each costs 1 YouTube unit (101 when yt-dlp is refused).
- `package`: the rough package (R1, R4). `idea-gather` refuses an idea without all five lines. An idea whose promise has no visible result is dropped. Final art waits for the cut and a real frame.
- `watch`: what the viewer sees in the first 15 seconds, and roughly how much of the video is a terminal. Nothing is scored from it: the scorer and the owner read it, and the gather says when it is missing.
- When `refs/report.json` exists (or the study sits in an `--out` folder the owner names), cite it as demand evidence: how many references fit the concept, their multiples with their ages, and how many trending videos the report holds. Say it in the R4 shape: why it worked, then our twist. These are winners only, so say that too. A trending video is a sign of demand now, not a bar. `yt refs find` starts the study (`$(yt root)/docs/how-to/study-reference-videos.md`).
- A claim that a title family or format works (in `outlierWhy` or the summary) gives the all-time number and one for the last 200 days or so, with how many videos each is from. Say when the videos came from search, which favours winners.
- Before gathering, do one web search for games, mods and tools with the same mechanic. The rival search only sees YouTube. Name what you found in `pitch.risk`.
- `effortDays` and `trendLifeDays`: honest guesses. The score checks the trend outlives the build.
- The pitch's `packaging.outliers` must be `o:` videos found by its own search. `idea-gather` imports them, so cite them after it runs, then run it again only if you changed the searches.

## No argument: scout

1. Start `yt scout --channel <id> sweep` as a background process and tell the owner the time it prints (a sweep from the last 7 days is reused and exits at once). Then run `yt scout --channel <id> scout`. Its pack is built before the sweep ends, so don't write from it. Wait for the sweep to exit and read its last line (`sweep <status>: ...`). Then run `yt scout --channel <id> pack`. Read its "Themes this week" section first: each line is something several separate channels hit in the last 14 days, with the best video to cite and its views per day. Then read "On YouTube's charts", "Channel network" and the breakouts, and write 3 to 8 pitches from the pack as idea inputs. Lean to a theme with 3 or more channels and a high views-per-day best video: that is a trend, where a single breakout may be one lucky video. A video from the charts or the network is cited as `v:<id>`; the pack's "Searches added from signals" are searches the scout built from what is rising, and one of them can be a pitch's `searches` entry. If its breakouts section still says `sweep running since ...`, the sweep has not exited: wait and run `pack` again.
   - When the pack's "Breakouts on channels under 50k" section has at least 3 rows, at least 3 of the 5 pitches that go to the full pass start from a breakout. Such a pitch cites it as `o:<id>` in `packaging.outliers`, says why it worked in `package.outlierWhy` and how the lane changes it in `package.twist`, puts the search it sits under (its `###` line) among its own `searches`, and uses that search as `packaging.query`. `idea-gather` then adds that search's breakouts from the newest sweep to `evidence.json`'s sample, marked `"from": "sweep"`, so the scorer can cite them and the check that its outliers come from its own search passes. They stay out of the stats and the outlook. Take the format, not the video: R4 still asks for our twist, and R35 keeps AI out of the headline.
   - A partial, failed or empty sweep does not stop the scout: write the pitches from the rest of the pack. The summary to the owner says what the sweep found and the reason it printed.
2. `yt scout --channel <id> idea-gather <abs path>/idea.json --cheap` for each (the quick pass skips the rival search, and Trend and Influence wait for the scorer when any signal may match).
3. Take the top 5 by their code parts to the full pass: `yt scout --channel <id> idea-gather <abs path>/idea.json`.
4. Score each one (below).
5. Pick the 3 best by score, with at least 2 different angles among them (the angle each pitch names in `whyNow`). `yt scout --channel <id> idea-compare <their 3 folders>`. Then start the `yt:judge` agent with this folder, the step `idea` and the three `idea.json` paths (it lists them in `sources` of `judge/idea.json`), and nothing of your reasoning. It scores each idea 0 to 10 against `yt rules checklist idea` and story-principles, drops one that fails a YouTuber rule with no true version, and writes `judge/idea.json` and `rules/idea.json`; `yt rules judgment idea` must pass. Show the three: the stranger line first, then score, the judge's score with its fails and notes, outlook, verdict and the main risk. Ideas within 5 points are a tie: say so, never rank them. Give the compare page path and ask the owner to pick.
6. Record the pick with `yt scout --channel <id> verdict <id> taken "<their words>"` (the id is in the `saved:` line). That marks the forecast as picked and prints its undo. The next step is `/yt:start`.

## With an argument: check the owner's idea

1. Write one idea input from the owner's words. Keep their idea; do not improve it here.
2. `yt scout --channel <id> idea-gather <abs path>/idea.json`, then score it (below).
3. Make 3 alternatives: 2 repackagings of the same build (a different angle, title and thumbnail) and 1 shaped as episode 1 of a series. Each gets its own folder next to the main one, with a copy of the main `evidence.json` (no new searches; change only `idea.title`, `idea.slug`, `idea.package` and `idea.pitch` to the alternative's) and its own scorer `judge.json` (run `idea-brief` on the folder first, then the scorer steps below). Score each with `yt scout --channel <id> idea-score <alt folder> --no-save`, so untaken alternatives never reach the scout's digest. The code numbers are recomputed from the data at score time, so editing anything else in `evidence.json` changes nothing. Competition, Trend and Influence can differ between alternatives, since each scorer confirms its own matches and rivals. The report says how many code points each alternative shares with the main idea: those can't rank one over the other.
4. Tag each alternative with the hook family it is built on (the `yt hook families` list; Agent Devlog has mystery, result-show, how-to, warning, personal-stake). Write `alternatives.json` in the main idea's folder as `[{ "dir": "<alternative folder>", "family": "<family>" }]` (a relative path is read from the main folder) and run `yt scout --channel <id> idea-score <main folder>` again so the report links them. It refuses a listed folder that is not scored yet, an entry with no family, alternatives that span fewer than two families, and any alternative whose title opens with AI as the headline (R35). Ride a known non-AI thing instead.
5. Run the `yt:judge` agent on the idea and its alternatives first, as in the scout's step 5 (step `idea`, the `idea.json` paths). Show the summary and ask whether to take it. On a yes, record it with `yt scout --channel <id> verdict <id> taken "<their words>"`. If the owner takes an alternative instead, run `yt scout --channel <id> idea-score <alt folder>` without `--no-save` first: that saves it and prints its id. The summary: the stranger line first, then verdict and score, the outlook with its confidence notes, the four top stats, the main risk, the alternatives with their scores, and the report path.

## Score one idea

1. `yt scout --channel <id> idea-brief <abs path to the folder>` (idea-gather already wrote it; run it again after any change to the evidence, and for each alternative folder). The brief is written by code: the Idea section of creator-rules.md word for word, the hook family table, the channel profile (its packaging taste), the judge.json format and the checks the code runs on the pitch. Never write a brief by hand.
2. Start a separate scorer agent. Give it the folder's `judge-brief.md` and `evidence.json`, plus `$(yt root)/skills/story-principles/SKILL.md`, never the reasoning of whoever wrote the pitch. It writes `judge.json` in the folder, in the format the brief shows. `rulesApplied` lists the Idea rule ids it applied, and `rulesOk` can be true only with that list. `matches` and `rivals` say which of the signals and videos in the brief really are this idea: code counts only those, so the scorer reads every title and leaves out a doubtful one.
3. `yt scout --channel <id> idea-score <abs path to the folder>`. It refuses a bad `judge.json` and says why (a ref that is not in the evidence, no `rulesApplied`, a missing stranger check, no `matches` or `rivals`); have the scorer fix it. Gathering again moves an old `judge.json` to `judge.old.json`: score it again.
4. Read the `warning R<id>:` lines it prints. They are the pitch missing an Idea rule that code can decide: no rough title or thumbnail (R1), no outlier reason or twist (R4), AI as the headline of a title (R35), no lane sentence (R41). A pitch with a warning is at best a "change". Fix the package and gather again, or tell the owner plainly. It also prints `hook untested` until the hook is picked; the titles are placeholders, and `/yt:hook` comes after the idea pick.
5. If it prints `rejected:` for the pitch, fix the pitch's refs in the folder's `evidence.json` (`idea.pitch`) with real evidence: the suggestions the gather saved are `q:` refs, its winners are `o:` refs. Then run `idea-score` again. Never invent a ref to make it pass.

## Rules

- Never say "likely to succeed" or promise views. The outlook is a range, and the page says how sure it is.
- A failed step stays failed on the page. Never fill a number in.
- Never run the `dev`, `once`, `digest` or `weekly` recipes: they send messages or run unattended.
- Nothing is published. The reports stay in the channel's ideas folder (`$(yt channel path ideas)`), unless its `idea.yaml` sets `reportsDir`.
