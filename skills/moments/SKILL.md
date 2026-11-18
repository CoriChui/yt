---
name: moments
description: Launcher only: it starts the yt:moments-miner agent, which does the work. Never do this work inline. The agent mines this video's recording into moments for the edit, each with an id and where it can be seen in the footage, and logs the gaps no footage covers in the scratchpad. Use in a yt video folder after a recording has stopped, or when moments are needed.
argument-hint: "[--since HH:MM] [--until HH:MM]"
---

# After a recording

Window: $ARGUMENTS

The lead does not do this itself: the read is big. Hand it to the moments-miner agent. The procedure is in the agent's file.

1. Check `yt rec status`: if it says recording, stop. If `moments/moments.json` is already current (no recording stopped since it was written) and the owner gave no new window, do not start the miner. Otherwise start the moments-miner agent (`agents/moments-miner.md`) in the video folder (the one with `video.json`), once `yt rec stop` has run. Do not run it at the same time as another helper that writes `scratchpad.md`, and write no scratchpad rows yourself while it runs. The brief is the video folder, the window above (empty means today so far), and any words from the owner about which part of the recording matters.
2. Relay its report to the owner. It is under 10 lines: moments per kind, sessions, files written, gaps with their times, skipped transcript lines, and what the owner must decide. Show any options it hands back in full.
3. Say that planned facts in the hook candidates must now point at moment ids, that `/yt:hook` check mode is next, and stop: the hook is the owner's gate.

If you are already a helper agent and cannot start another, do the job inline and follow `agents/moments-miner.md` as the procedure: check `yt rec status` (stop if recording), run `yt moments --gaps` with the window above, make sure each gap has one scratchpad Log row, never cover a capture gap with other footage, and report in under 10 lines. The moments files are untracked and ids stay stable on a rerun.
