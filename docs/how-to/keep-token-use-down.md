# Keep token use down

Most of the cost of a video is not what agents write. It is every message re-reading a long context. In the older episode project (`yt tokens` on 2026-11-23, at each model's own price), re-reading cached context was 71% of the cost and writing the cache 18%. The lead session alone was 40%, at about 413k context per message over 7,674 messages. One long-lived build agent was 13% and a long-lived editor 8%, both above 450k context per message. This framework's own repo looks the same: its three biggest main sessions are 31% of its cost, at 160k to 380k context per message, and 517 cache re-writes after idle gaps wrote 35M tokens again.

A session at 400k context pays for 400k tokens even when it answers "nothing new" in one line. A handoff does not fix cost by itself: splitting long agents into short tasks saved 0 to 4% in the 11-22 model, and loses money when a fresh agent needs over about 10 steps to get oriented. Handoffs are for quality and for resuming after a long idle.

The cost that does hold is the cache. After more than 5 minutes idle the cache is gone, and the next message writes the whole context again (about 137k tokens, about $0.50 each time, 222 times in one run, about $120). Keep agents busy, and batch messages to them.

## The rules

These are in `AGENTS.md`, section "Working with agents". In short:

- A fresh helper agent per task: editor, motion designer, critic, QA, moments miner. Its brief is the task, a pointer to the handoff file and the files it needs. It sends one final report in the short format and ends.
- Handoffs are for quality, not for cost: a long chain of summaries loses detail, and a fresh agent reads the files cleanly. A helper agent hands over at 150k context, when the hook tells it to (see below). Don't resume a large agent after more than 5 minutes idle: the cache has expired and its whole context is written again.
- No idle repeats. After the report, nothing, unless something changed. The lead answers a no-news notification in one line at most. While a build runs, the lead batches the owner's notes into one task.
- At phase boundaries the lead writes a handoff and the owner restarts the session.
- Mechanical checks are scripts, not agents: leak scans, timing, repeated pictures, commit paths. Agents are for judgment.

The editor's memory between rounds is the cut list (its contract), `editor-notes.md` and the handoff. It never needs to be the same agent.

## The cap on helper agents

A week of every project (2026-11-30 to 12-07, about $2,780 at API prices) put three quarters of the cost in transcripts that ran at 150k context or more per message. Agents were two thirds of it, and they grew from about 45k at the start to 200k to 330k, mostly from pictures: 19,100 of them, at about 1,200 to 4,900 tokens each, each one re-read with every later message. So two hooks hold in every folder, video or not, for helper agents. A main session is never capped or refused anything; it only gets a nudge (below).

- The context cap (`hooks/lib/agent-context.mjs`, the PostToolUse hook). After each tool call it reads the agent's own transcript. At 150k it tells the agent to finish its step, write its handoff and end; at 180k it says so again. The handoff goes to `handoffs/<working folder>/agents/<agent type>-<id>.md` in the agent runtime's user folder. Every yt agent has `autoCompactWindow: 200000`, so one that works on past the warning is compacted at 200k (the editor reads `cut.json`, so it hands over at 200k and is compacted at 250k: `capsFor` in the hook, `autoCompactWindow: 250000` in `agents/editor.md`), and the hook then tells it to re-read the handoff first. When an agent reports a handoff, the lead starts a fresh agent of the same type with the task and that path.
- The main-session nudge (the same hook, owner 2026-12-08). On 2026-12-08 the biggest single items were main sessions at about 190k to 200k context per message (a quarter to a third of their project's day). At 150k, and once per 50k after that, the main session is told: don't stop the task; at the next stop tell the owner in one line, write a handoff to `handoffs/<working folder>/` and suggest a clear. A clear or a compaction under 150k starts the marks again.
- Big pictures (`hooks/lib/image-gate.mjs`, a PreToolUse hook on Read). A PNG, JPEG or WebP with more pixels than a 1280x720 frame is refused, with the `sips -Z` line that makes a smaller copy. A wide strip of small frames is cheap and goes through. For a detail, crop it; for several frames, read one contact sheet.

The numbers (150k, 180k, 200k, the main session's 150k and 50k steps, 1280x720) are at the top of those two files. `yt install` writes the hooks; run it again after a change to `tools/install/lib/render.mjs`.

## What a helper loads

A helper agent skips the instructions file (a setting in each `agents/*.md` frontmatter). Its first step is `yt rules helper`, which prints the files the video's instructions file imports, in order, with three things left out: the lead's part of AGENTS.md (`## Leading the agents`), the dated owner quotes, and the channel's voice file. The script writer, judge, critic and scenario agents add `--voice` to get the voice file too. After the channel's files it also prints the video's own rule files when they exist: `shot-requirements.md`, the "Standing rules" or "Banned patterns" section of `editor-notes.md`, and any file listed in `video.json` under `rules.files`, so a brief never has to name them. The owner's global file stays with the lead; the few lines a helper needs from it are at the end of the output. For an agent-devlog video that is about 24k characters, against about 51k before.

Skills load in steps too: a skill's body names its reference files, and an agent reads one only when its task needs it (`skills/video-qa/rules.md`, `skills/shorts/style.md`, `skills/overnight/start.md`).

## Digests: read less before you build

On 2026-12-12 an editor and two motion designers hit the 150k cap having only read, and built nothing. In a long video the raw files are huge: the cut list 59k characters, `editor-notes.md` 155k, `motion.json` 41k, `moments.json` more than that. A helper that opens them all has used most of its cap before the first change.

Read these instead:

- `yt cut digest [cut.json] [--range 20-40]`: one line per beat. Beat number, timeline time, length, label, media keys, marks (standin, synthetic, span, mute, speed) and the voice line cut at 90 characters. `--range` keeps the real beat numbers, so a task can be split by beat range.
- `yt cut notes [--last 2]`: the last two rounds of `editor-notes.md`, and the earlier round headings in one line.
- `yt moments digest [--ids a,b]`: one line per named moment with its footage files and ranges. No ids prints every moment.

Open `cut.json` or `motion.json` only at the beats or shots you change.

Size at start, in characters, on the ai-vs-ai-rts video (about 4 characters a token):

```
                  before    after
editor            250k      45k    agent file 5k, rules 24k, brief 6k, cut 59k -> digest 4.4k, notes 155k -> tail 4.9k
motion designer   291k      45k    agent file 12k, rules 24k, motion 41k -> one shot 0.5k, cut 59k -> range digest 1.3k, notes 155k -> tail 4.9k
```

Roughly 60k tokens to 11k tokens for each, before the handoff and the task.

The no-output nudge. The cap hook cannot tell reading from work, so it also checks writes. Between 90k and 150k, if the transcript holds no Write or Edit under the working folder and no Bash command that writes (`yt build`, a redirect, `tee`, `sed -i`), it says once: no output yet, write the first change now or split the task. It does not fire again, and a compaction clears it.

The handoff's first line is now `changed so far: <files or none>`, so the lead sees a run that built nothing at a glance. Hook and numbers: `hooks/lib/agent-context.mjs` (`NO_OUTPUT_AT`).

## Measure

```
yt tokens
yt tokens --project /path/to/video-folder --since 2026-11-01 --top 8
yt tokens --all --since 2026-11-30
```

`--all` reads every project in the runtime's user folder, video or not, and prints one line each: the share, the dollars at API prices, the agents' share and the message count, with the totals and the share spent in transcripts at 150k+ context per message on top. That last number is the one the cap is meant to bring down.

It reads the session transcripts in the agent runtime's user folder and counts each assistant message once. Weights: fresh input 1, cache write 1.25, cache read 0.1, output 5. It prints the totals, the price-weighted split, main sessions against agents, and the top consumers with the context each one re-reads per message. It also prints the handoff folder for the project.

Look for large agents that sit idle over 5 minutes, then get a message. Those pay for a cache write. A handoff fits an agent that has compacted or run about 100 steps, because a long summary chain loses detail. Run it again after a change to see the difference.

## Write a handoff

Phase boundaries: storyboard approved, cut locked, before the voice recording, before packaging. Never in the middle of a running build.

Path: `handoffs/<video folder name>/<YYYY-MM-DD>-<phase>.md` in the agent runtime's user folder (`yt tokens` prints the exact path). It is outside the repo and never committed, because it can name private things. Keep it under about 150 lines. It carries state and pointers, not history.

```
# <video>: handoff <date>, <phase>

## Goal
What the video is for, and what "done" means for the next phase.

## State now
Cut version, timeline name in Resolve, last good commit, what runs in the background.

## Owner rules and preferences
Pointers to AGENTS.md and the video's notes. Inline only what was learned this phase.

## Decisions this phase
Decision, the owner's words, date. One line each.

## Open asks
Exact question, options, my pick.

## In flight
Agents or jobs still running, and where their result lands.

## Files to read first
path: why.

## Next steps
1. ...

## How to verify
Commands that confirm "State now": git log, yt cut lint, the build list.
```

## Restart

The lead cannot restart its own session. It writes the handoff and gives the owner one line:

```
/clear
Read <path to the handoff> and continue from Next steps.
```

The new session reads the handoff, runs "How to verify", and only then acts. Where the files and the handoff disagree, the files win.

## Signs it was skipped

- Many short "already done" turns in a row.
- One agent with over 1,000 messages.
- A `yt tokens` report where the main session is more than half of the total.

## Long jobs

A render, encode, capture or test run started from a script goes through `yt job run --heavy --owner <tag> -- <cmd>`. It takes a slot, runs at utility priority and always logs how the job ended. See `run-a-long-job.md`.

## One job per helper, and the main session at 250k

One job per brief, and a helper reads only what the brief names and builds early (owner, 2026-12-14; AGENTS.md). A main session is nudged at 150k and every 50k. The nudge only warns: it gives the size and suggests a handoff and a /clear at a natural break, and never tells the session to stop or refuse work (owner, 2026-12-14). From 250k (`MAIN_URGENT_AT`) the Stop hook (`mainStopLine`) says the size to the owner in one line at every stop.
