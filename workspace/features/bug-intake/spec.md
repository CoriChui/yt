# Bug intake: design

Status: calls made 2026-11-18 by the foundation lead after the owner said "go". Branch `feature/bug-intake`.

## Problem

Video sessions use the yt tools and hit foundation bugs. Today they message the foundation lead if one is open. If none is open, the report is lost, or the video session patches around the bug. The owner wants every foundation bug to reach the foundation and get fixed, so the same kind never reaches them twice.

## Calls (the lead's defaults, not the owner's words)

- A video session never edits the foundation repo. It records the bug with one command and carries on with its video, working around the bug if it has to.
- The lead, or any foundation session, lists the open reports, fixes them and closes each one with the commit that fixed it.
- Reports survive with no lead open. They sit in a queue on disk, not in a message.

## Commands

```
yt bug report "<what happened>" [--cmd "<the yt command>"] [--log <file>]
yt bug list [--all]
yt bug show <id>
yt bug close <id> --commit <sha> [--note "<text>"]
yt bug reopen <id>
```

- `report` works from a video folder (or anywhere; outside one it records the current folder). It writes one JSON file and prints its id. It never fails the caller's work: a bad `--log` path is a warning, the report is still written.
- `list` shows open reports, oldest first, one line each: id, age, video, first line of the text. `--all` adds closed ones.
- `close` checks the commit exists in the foundation repo (`git cat-file -e <sha>^{commit}`) and stores the full sha. A bad sha is refused and the report stays open.
- `reopen` sets it open again and keeps the old fix in the report's history.

## What a report holds

id (`YYYYMMDD-HHMMSS-xxxx`), status, time, the video folder (home shortened to `~`), the text, the yt command if given, the log text if given (last 200 lines or 20 KB), the foundation commit and branch at that moment, the node version. Closed reports add the fixing commit, the note and the close time.

## Where reports live

`~/.local/share/yt/bugs/<id>.json`. The env var `YT_BUG_QUEUE` replaces the folder (tests use it with a temp folder). The tool refuses a queue folder that is inside any git work tree, so a report can never be committed by accident. It is never inside a video folder or the foundation checkout.

Why not the handoffs folder: that one belongs to the agent runtime and its path changes with the runtime. A yt-owned folder is stable.

## Scrubbing

The text, command and log are scrubbed before anything is written. Matches become `[removed]`:

- token shapes, the machine's user, host, full name, git name and email, home path, and the video's `redact-terms.txt` (`videoMatchers` in `tools/cast/lib/redact.mjs`)
- home paths, temp paths and model or vendor names (`textPatterns` in `tools/roughcut/lib/qa-leaks.mjs`)
- the owner's private words (`privacyWords` in `tools/packaging/lib/check.mjs`, the file outside the repo)

If the private words file is not set, the report is still written and says so on stderr.

## Doctor

`yt doctor` gets one line, `bug reports`. Zero open is ok. Open reports in a foundation session (not inside a video folder) is a warning: "N open bug reports, oldest <id>", fix `yt bug list`. Inside a video folder it stays ok-level and only states the count, since a video session cannot fix them.

## AGENTS.md and the how-to

One line in "Working with agents": a foundation bug goes to `yt bug report`, never into a patch. How-to: `docs/how-to/report-a-foundation-bug.md`.

## How it differs from `yt eval glitch`

`yt eval glitch` (branch `feature/framework-evaluation`) logs glitches the owner found in a cut, per video, in `glitches.jsonl` inside the video folder, with a timeline time and a QA rule id. Its job is to count how often QA misses things. `yt bug` logs foundation tool bugs found by an agent, one queue for all videos, outside every repo, closed by a commit. A glitch the owner finds in a cut can end up as a bug report too (the QA rule that missed it is the bug). They are not merged. The how-to links to the eval how-to once that branch lands.

## Out of scope

- No messages to the lead, no push, no issue tracker.
- No auto-fix. No dedupe across reports (the lead sees repeats in the list and closes them against one commit).
- Reports stay local to this machine.

## Tests

Temp queue via `YT_BUG_QUEUE`. Cover: write and read back, ids sort oldest first, scrubbing (token, home path, private word, model name), refusal of a queue inside a git tree, close with a good and a bad sha, reopen, doctor check levels, dispatch entry.
