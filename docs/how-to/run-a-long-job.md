# Run a long job

Use `yt job` for any render, encode, capture or test run that you start from a shell script or by hand. yt's own tools (render, draft, proxy, a full `npm test`) already take a heavy slot. A script that calls ffmpeg or node itself does not, so it goes through `yt job run`. The code is `tools/job/`.

## What it does

- Takes a heavy slot, so at most two heavy jobs run on the machine, across every session. A render still holds the render lock too, so only one render runs at a time. See `draft-and-proxy-loop.md` for the slots.
- With `--capture <name>`, takes an exclusive lock on that capture. Two helpers cannot film or restart the same capture. The second one is refused at once and told who holds it.
- Runs the command at utility priority (`taskpolicy -c utility`).
- Writes a start line and an end line to `jobs.log` in the current folder, or to `--log <file>`. The end line has the exit code, the signal and the duration. It is written when the command fails, is killed, or cannot start. A `set -e` script cannot swallow it, because the runner writes it, not the script.

## Run one

```
yt job run --heavy --owner editor-c134 --name refilm-r8 -- ./capture/refilm.sh r8
yt job run --capture dogs-ring-cap3 --owner editor-c134 -- ./capture/dogs.sh
```

`--owner` is required. Use your agent name and round, something another helper can read. `--wait-capture <minutes>` waits for a busy capture instead of refusing. `--no-load-check` skips the wait for a calm machine.

A capture job also takes a heavy slot. Inside the command, yt tools share that slot, so nothing waits on itself.

The runner exits with the command's code. If the command dies from a signal, it exits with 128 plus the signal number.

## See what runs

```
yt job list
```

Each line shows the id, the owner, the age and the command. A line marked `STALE` is a job whose runner is gone (killed hard, or the machine slept and a process was lost). Stale slots and capture locks are listed too. The next job takes them over by itself, so you do not need to delete them.

## Stop one

```
yt job stop refilm-r8-021904-4121 --owner editor-c134
```

It stops the job only when the owner tag is the one it was started with. Another helper's job is never stopped by accident: the command prints the owner and does nothing. If the owner is gone and you must stop it, ask the owner of the session first, then use the tag `yt job list` shows.

A live job gets SIGTERM, then SIGKILL after 10 seconds. A stale job has its command killed, its record removed and an end line with status `lost` written.

## The jobs log

One JSON line per event. Fields: `event` (`start`, `end`, `refused`), `id`, `name`, `owner`, `kind`, `cmd`, `time`, and on the end line `code`, `signal`, `status` (`ok`, `failed`, `killed`, `lost`) and `durationMs`. A start line with no end line means the runner itself was killed hard. Check `yt job list`.

## Rules

- Never run a heavy hand script without `yt job run`. Never check with `pgrep` by hand instead.
- Never kill another helper's capture. Look at `yt job list`, and if it is yours, stop it with your tag.
- No heavy job while OBS records.
