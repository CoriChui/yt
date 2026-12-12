# Spend the default and Codex plans evenly

`balance` sends each model call to the plan that is furthest behind on its week, so both plans end the weekly window at about the same percent. It is a script decision on every call. No model is asked.

## Turn it on

```sh
yt models use balance     # writes "balance" for every step in video.json
yt models status          # each plan's numbers, and what balance would pick now
```

A step can also list it with a fallback, like `"judge": ["balance"]`. It expands to both backends in the picked order, so `out` marks (`yt models out default`) and usage-limit fallback work as before: a backend that is out goes last.

## The rule

What a plan has left when its week resets is lost. So the pick looks at what could still expire. For each plan: headroom = percent left (100 minus used) divided by the hours to that plan's own reset. The two windows reset at different times.

- The higher headroom goes first. Example: default at 54% used with 8 hours to its reset gives 5.75 per hour. Codex at 1% used with almost the whole week ahead gives about 0.6. Default goes first, because its 46% left is lost soon.
- Headroom within 10% of the larger value, or a missing reading, keeps the old order: Codex first for the judge-type steps, default first for the rest. Two equal plans mid-week tie.
- A plan at 100% always goes behind the other one.
- Hours to the reset are floored at 1, so a plan minutes from its reset does not give a huge number.
- Pace (used share divided by elapsed share of the window) is still printed in the status, but it no longer picks.
- A window whose reset time has passed counts as 0% used until a fresh reading arrives.

## Where the numbers come from

Codex: the Codex CLI writes `rate_limits` (used percent, window, reset time) into each session file under `~/.codex/sessions`. yt reads the newest one. It is exact for the plan as of that session. If you used Codex from another machine since, the file is behind.

The default plan: The default runtime has no file with the weekly percent. Its statusline input carries `rate_limits.seven_day.used_percentage` and `resets_at`, but only inside the statusline process (its statusline docs; paid plans only, after the first reply of a session). So there are two sources, best first.

1. A snapshot. Add one line to the statusline script, after it reads its input into `$input`:

   ```sh
   echo "$input" | /Users/konstantintsoy/Desktop/web/youtube/video-editing/bin/yt models record-default >/dev/null 2>&1 &
   ```

   `yt models record-default` keeps only `rate_limits.seven_day` and `five_hour` in `~/.local/share/yt/default-limits.json`. A snapshot counts as fresh for 6 hours.
2. An estimate, when the snapshot is old or missing. It adds up input, output and cache-write tokens from `the runtime's projects folder` for the current window and divides by a budget you set:

   ```sh
   yt models status --scan                                  # prints the tokens of the last 7 days, to calibrate against
   yt models budget default 400000000 --resets "Tue 10:46"  # weekly tokens, and when the window resets (HH:MM or a date and time)
   ```

   Pick the budget so the estimate matches the percent `/usage` shows. The first scan reads about 13 GB and takes about a minute. Later scans read only what was appended. The pick itself never scans: it uses the cache from the last `yt models status --scan`. The estimate is rough (plans weigh models and cache differently), so the snapshot is better.

`yt models status` prints the source of each number and how old it is.

## Check

`yt models status` prints, per plan: used percent, share of the week gone, pace, headroom per hour, reset time, source. Then the order balance gives for a judge step and for the fact check.
