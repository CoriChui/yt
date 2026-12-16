# One writer at a time on cut.json and motion.json

Two helpers writing the same list wipe each other's change. `yt lock` is the front door to the lock that `motion.json` already had (`docs/how-to/lock-motion-json.md`), now for `cut.json` too. The code is `tools/core/lib/motion-lock.mjs` and `tools/core/lib/writer-lock.mjs`.

## Steps

```
yt lock acquire cut --who <your-agent-name>      # waits up to 30 s (--wait S), then says who holds it
# read cut.json, edit it, save it
yt lock release cut --who <your-agent-name>
yt lock status                                  # both files: free, or who holds it and for how long
```

- `cut` or `motion` names the file. The lock is a folder next to it, `.cut.json.lock` or `.motion.json.lock`, with the holder's name and the time inside.
- A lock older than `--stale-min N` (10 by default) is taken over by the next writer, so a helper that forgot never blocks the others for long. Taking it again with the same name renews it.
- Only the holder can release, unless `--force`.
- `yt motion lock take|release|run` still works and uses the same lock for `motion.json`.

## What warns

A yt command that writes `cut.json` (`yt voice edit`, `yt voice clone`, `yt motion merge`) checks the lock first. When someone else holds it and it is not stale, it prints a warning on stderr and goes on. It never stops, so a forgotten lock cannot block a night build. Set `YT_LOCK_WHO=<your-name>` while you hold the lock and your own yt commands stay quiet.

## One job per brief

`yt brief lint <file>` counts the jobs in an agent brief and warns above two (owner, 2026-12-14: five helpers were given four to six items each and stopped with nothing built). It counts the list items under a heading that names tasks, jobs or steps, else the numbered items, and prints what it counted. Run it on a brief before you send it. When it warns, split the brief into one per job.

## Not covered

An agent that writes the file with a plain file write, outside yt, takes no part in it. A warning is not a stop.
