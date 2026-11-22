# Keep token use down

Most of the cost of a video is not what agents write. It is every message re-reading a long context. In the older episode project (`yt tokens` on 2026-11-23, at each model's own price), re-reading cached context was 71% of the cost and writing the cache 18%. The lead session alone was 40%, at about 413k context per message over 7,674 messages. One long-lived build agent was 13% and a long-lived editor 8%, both above 450k context per message. This framework's own repo looks the same: its three biggest main sessions are 31% of its cost, at 160k to 380k context per message, and 517 cache re-writes after idle gaps wrote 35M tokens again.

A session at 400k context pays for 400k tokens even when it answers "nothing new" in one line. A handoff does not fix cost by itself: splitting long agents into short tasks saved 0 to 4% in the 11-22 model, and loses money when a fresh agent needs over about 10 steps to get oriented. Handoffs are for quality and for resuming after a long idle.

The cost that does hold is the cache. After more than 5 minutes idle the cache is gone, and the next message writes the whole context again (about 137k tokens, about $0.50 each time, 222 times in one run, about $120). Keep agents busy, and batch messages to them.

## The rules

These are in `AGENTS.md`, section "Working with agents". In short:

- A fresh helper agent per task: editor, motion designer, critic, QA, moments miner. Its brief is the task, a pointer to the handoff file and the files it needs. It sends one final report in the short format and ends.
- Handoffs are for quality, not for cost: a long chain of summaries loses detail, and a fresh agent reads the files cleanly. An agent that has compacted, or run about 100 steps, writes a handoff and a fresh agent takes over. Don't resume a large agent after more than 5 minutes idle: the cache has expired and its whole context is written again.
- No idle repeats. After the report, nothing, unless something changed. The lead answers a no-news notification in one line at most. While a build runs, the lead batches the owner's notes into one task.
- At phase boundaries the lead writes a handoff and the owner restarts the session.
- Mechanical checks are scripts, not agents: leak scans, timing, repeated pictures, commit paths. Agents are for judgment.

The editor's memory between rounds is the cut list (its contract), `editor-notes.md` and the handoff. It never needs to be the same agent.

## Measure

```
yt tokens
yt tokens --project /path/to/video-folder --since 2026-11-01 --top 8
```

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
