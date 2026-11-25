# Report a foundation bug

A yt tool fails, or does something wrong, while you work on a video. If the video needs the fix now, the video session makes it itself: the lead briefs one of its own agents to change the foundation on a feature branch in a worktree under `~/Desktop/web/youtube/yt-worktrees/`, with the related tests, and every commit and merge waits for the owner's yes (owner, 2026-11-26). A bug that can wait gets a report, and the video goes on.

## In a video folder

```
yt bug report "yt build says beat 4 has no voice, but the voice file is there" --cmd "yt build" --log build.log
```

- The text says what happened and what you expected. One or two sentences is enough.
- `--cmd` is the yt command you ran. `--log` is a file with its output or error (the last 200 lines are kept).
- It prints the report id. Put the id in `scratchpad.md` next to the workaround, if you used one.

Secrets, home paths, model names and the owner's private words are replaced with `[removed]` before the report is written. Check with `yt bug show <id>` if you doubt it.

Then carry on. If you work around it in the video folder, say so in the scratchpad. Never edit the main foundation checkout directly; foundation changes go through a worktree branch as above.

Where reports live: `~/.local/share/yt/bugs/`, one JSON file each, outside every git repo. `YT_BUG_QUEUE` points the tools at another folder (the tests do this).

## Fixing reports

`yt doctor` shows a `bug reports` line. With open reports it warns and gives the count and the oldest id.

```
yt bug list              open reports, oldest first
yt bug list --all        closed ones too
yt bug show <id>         the whole report
```

Fix the bug the way any foundation bug is fixed: a failing test first, then the change, then a commit. Per AGENTS.md, a glitch becomes a rule and a failing test, so the same kind does not come back.

Close the report with the commit that fixed it:

```
yt bug close <id> --commit <sha> --note "short words on what changed"
```

The commit must exist in the foundation repo, or the close is refused. If the fix did not hold:

```
yt bug reopen <id>
```

The old fix stays in the report's history.

## How this differs from the eval glitch log

`yt eval glitch` (on the framework-evaluation branch, see `evaluate-the-framework.md` once it is merged) logs glitches the owner found in a cut: one row in `glitches.jsonl` inside the video folder, with a timeline time and a QA rule id. It counts how often QA misses things per video.

`yt bug` logs a tool bug an agent hit. One queue for every video, outside the repos, closed by a commit. If the owner finds a glitch that QA should have caught, log it with `yt eval glitch` for the count, and file `yt bug report` for the missing rule.
