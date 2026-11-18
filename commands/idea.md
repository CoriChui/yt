---
name: idea
description: Find a video idea, or check the owner's, and score it from visible parts with a growth outlook and a report page. With no argument it scouts and shows the top 3 side by side; with the owner's idea it checks that one and suggests 3 alternatives. Nothing is published.
argument-hint: "[your idea, or nothing to scout]"
disable-model-invocation: true
---

# Find or check an idea

Idea: $ARGUMENTS

Read first: `$(yt channel path profile)` (the channel and its rules) and `$(yt root)/docs/how-to/find-an-idea.md` (what each part of the score means). The numbers live in `$(yt channel path scout-config)/idea.yaml`. Run `yt channel path` from the video folder, or from anywhere for the default channel; to score for another channel, run it from a folder of that channel.

Also read the Idea section of `$(yt root)/skills/story-principles/creator-rules.md`. Two rules change what this stage makes: each idea gets a rough package (R1), and says why the outlier it leans on worked and what our twist is (R4).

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
  "pitch": { "...": "the add-pitches fields except scores, as in scout/docs/how-to/scout-in-a-session.md" }
}
```

- `searches`: 3 or 4 things a viewer would type. `packaging.query` in the pitch is one of them.
- `package`: the rough package (R1, R4). `idea-gather` refuses an idea without all five lines. An idea whose promise has no visible result is dropped. Final art waits for the cut and a real frame.
- `effortDays` and `trendLifeDays`: honest guesses. The score checks the trend outlives the build.
- The pitch's `packaging.outliers` must be `o:` videos found by its own search. `idea-gather` imports them, so cite them after it runs, then run it again only if you changed the searches.

## No argument: scout

1. `yt scout --channel <id> scout`, then write 3 to 8 pitches from the evidence pack as idea inputs.
2. `yt scout --channel <id> idea-gather <abs path>/idea.json --cheap` for each (the quick pass skips the crowding check).
3. Take the top 5 by their code parts to the full pass: `yt scout --channel <id> idea-gather <abs path>/idea.json`.
4. Score each one (below).
5. Pick the 3 best by score, with at least 2 different angles among them (the angle each pitch names in `whyNow`). `yt scout --channel <id> idea-compare <their 3 folders>`. Show the three: the stranger line first, then score, outlook, verdict and the main risk. Ideas within 5 points are a tie: say so, never rank them. Give the compare page path and ask the owner to pick.
6. Record the pick with `yt scout --channel <id> verdict <id> taken "<their words>"` (the id is in the `saved:` line). That marks the forecast as picked and prints its undo. The next step is `/yt:start`.

## With an argument: check the owner's idea

1. Write one idea input from the owner's words. Keep their idea; do not improve it here.
2. `yt scout --channel <id> idea-gather <abs path>/idea.json`, then score it (below).
3. Make 3 alternatives: 2 repackagings of the same build (a different angle, title and thumbnail) and 1 shaped as episode 1 of a series. Each gets its own folder next to the main one, with a copy of the main `evidence.json` (no new searches; change only `idea.title`, `idea.slug`, `idea.package` and `idea.pitch` to the alternative's) and its own scorer `judge.json`. Score each with `yt scout --channel <id> idea-score <alt folder> --no-save`, so untaken alternatives never reach the scout's digest. The code numbers are recomputed from the data at score time, so editing anything else in `evidence.json` changes nothing.
4. Write `alternatives.json` in the main idea's folder (a list of the alternative folders; a relative path is read from the main folder) and run `yt scout --channel <id> idea-score <main folder>` again so the report links them. It refuses a listed folder that is not scored yet.
5. Show the summary and ask whether to take it. On a yes, record it with `yt scout --channel <id> verdict <id> taken "<their words>"`. If the owner takes an alternative instead, run `yt scout --channel <id> idea-score <alt folder>` without `--no-save` first: that saves it and prints its id. The summary: the stranger line first, then verdict and score, the outlook with its confidence notes, the four top stats, the main risk, the alternatives with their scores, and the report path.

## Score one idea

1. Start a separate scorer agent. Give it only the idea folder's `evidence.json`, `$(yt channel path profile)` and `$(yt root)/skills/story-principles/SKILL.md`, never the reasoning of whoever wrote the pitch. It writes `judge.json` in the folder:

   ```json
   {
     "packaging": { "score": 0, "why": "...", "refs": ["o:<id>"] },
     "impact": { "score": 0, "why": "...", "refs": ["c:<id>"] },
     "feasibility": { "score": 0, "why": "...", "refs": ["effortDays"], "pass": true },
     "stranger": {
       "line": "Three AIs build the same game. One cheats.",
       "checks": {
         "oneLine":  { "pass": true, "why": "...", "refs": ["..."] },
         "familiar": { "pass": true, "why": "...", "refs": ["o:<id>"] },
         "stake":    { "pass": true, "why": "...", "refs": ["..."] },
         "visual":   { "pass": true, "why": "...", "refs": ["..."] }
       }
     },
     "grades": { "entertaining": 1, "useful": 1, "trendy": 1 },
     "rulesOk": true,
     "strong": "...", "risk": "...", "better": "..."
   }
   ```

   - Packaging: does the title and thumbnail stand apart from the top results, carry an angle that works, and make a promise the video can pay by 0:20.
   - Impact: series potential (3 next episodes named, else at most 50), viewers asking for it, subscribers per view of small-channel winners, fit with the channel.
   - Feasibility: fits the week, a working result on screen by 0:20, what could go wrong on camera. `pass: false` when it does not fit.
   - Stranger test: `line` is the idea in one sentence for someone who has never opened a terminal. At most 12 words, and none of the words in `stranger.jargon` in `idea.yaml`. `oneLine`: a stranger gets what happens from `line` alone. `familiar`: it leans on something most people know (a famous game, a sport, a household task, a known app); cite an `o:` or `q:` ref that shows broad interest. `stake`: something can be won, lost, broken or go wrong. `visual`: the payoff can be seen without reading code. Which checks apply is the `stranger.checks` list in the channel's `idea.yaml`: write exactly those and no others. Agent Devlog's list also has `filmable`: it can be recorded for real with the channel's setup, nothing staged; cite `effortDays` or `channel.md` (the ref name for the channel profile), as `"filmable": { "pass": true, "why": "...", "refs": ["effortDays"] }`. The story channel's list stops at `visual`. Each check needs a `why` and at least one ref. Any failed check makes the verdict at best "change". An old `judge.json` without `stranger` is refused: the scorer writes it again.
   - Every score and every stranger check cites at least one ref from the evidence: `o:<video id>` from `sample`, `q:<suggestion or search>`, `c:<ask id>`, a signal id or url, a `made` video url, an idea field (`effortDays`, `searches`), `stats.<field>`, `outlook` or `channel.md`. `idea-score` refuses any other ref. A broken channel rule sets `rulesOk: false` and `ruleBroken`.
2. `yt scout --channel <id> idea-score <abs path to the folder>`. It refuses a bad `judge.json` and says why; have the scorer fix it. Gathering again moves an old `judge.json` to `judge.old.json`: score it again.
3. If it prints `rejected:` for the pitch, fix the pitch's refs in the folder's `evidence.json` (`idea.pitch`) with real evidence: the suggestions the gather saved are `q:` refs, its winners are `o:` refs. Then run `idea-score` again. Never invent a ref to make it pass.

## Rules

- Never say "likely to succeed" or promise views. The outlook is a range, and the page says how sure it is.
- A failed step stays failed on the page. Never fill a number in.
- Never run the `dev`, `once`, `digest` or `weekly` recipes: they send messages or run unattended.
- Nothing is published. The reports stay in the channel's ideas folder (`$(yt channel path ideas)`), unless its `idea.yaml` sets `reportsDir`.
