# Keep token use down

Most of the cost of a video is not what agents write. It is every message re-reading a long context. In the older episode project, re-reading cached context was about 73% of the price-weighted cost. The lead session alone was 47% (about 410k context per message). One long-lived build agent was 22% and the long-lived editor 12.5%. All the fact checks, voice-to-picture rounds, bakeoffs and research together were about 6%. This framework's own build session looked the same: the main session was 67%, at about 380k context per message over 1,354 messages.

A session at 400k context pays for 400k tokens even when it answers "nothing new" in one line. So the fix is short contexts that pass state through a file, not one long memory.

## The rules

These are in `AGENTS.md`, section "Working with agents". In short:

- A fresh helper agent per task: editor, motion designer, critic, QA, moments miner. Its brief is the task, a pointer to the handoff file and the files it needs. It sends one final report in the short format and ends.
- Resume an agent only while its context is under about 150k. After that it writes a handoff and a fresh agent takes over.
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

The rule of thumb: above about 150k to 200k context per message, with a few hundred messages, hand over to a fresh agent. Run it again after a change to see the difference.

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
