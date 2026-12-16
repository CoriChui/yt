# Edit motion.json under its lock

Two motion designers in one video folder can both write `motion.json`, and the later write wipes the earlier one. Every yt writer of it (`yt motion use`, `yt meme cut` and `yt meme apply` for their copy) now takes a lock first, with the code in `tools/core/lib/motion-lock.mjs`. A designer who edits the file by hand takes the same lock.

## The designer's steps

```
yt motion lock take --who <your-name>        # waits up to 30 s (--wait S), then says who holds it
# read motion.json, edit it, save it
yt motion lock release --who <your-name>
```

- Take the lock before you read the file you are about to change, not after. Read, edit and write with the lock held, so you never save over the other designer's work.
- Keep the name the same for take and release. Another name cannot release it (`--force` can, when you know the holder is gone).
- `yt motion lock status` shows who holds it and for how long.
- `yt motion lock run --who <name> -- <command...>` takes it, runs the command (for a script that rewrites the file) and frees it, also when the command fails.
- A lock older than 10 minutes is taken over by the next writer, so a designer who forgot never blocks the other for long. Edit in short turns. A second `take` with the same name renews it.
- Set `YT_MOTION_LOCK_WHO=<your-name>` while you hold it, and a yt writer you run (`yt motion use`) goes on without waiting on your own lock.

The lock is a folder next to the file, `.motion.json.lock`, made with an atomic mkdir; a stale one is renamed away before the next taker makes its own, so two waiters never both win. `YT_MOTION_LOCK_WAIT_S` changes the 30 s a yt writer waits.

## What it does not cover

An editor or an agent that writes `motion.json` with a plain file write, outside yt, is not stopped by it. Only writers that take the lock respect it. `yt init` (a new folder) and the stage-sheet look tool (a throwaway folder) do not need it.

For `cut.json` as well, and the front door `yt lock`, see `docs/how-to/lock-the-writers.md`.
