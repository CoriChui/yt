---
name: moments
description: Mines this video's recording into moments for the edit, each with an id and where it can be seen in the footage, and logs the gaps no footage covers in the scratchpad. Use in a yt video folder after a recording has stopped, or when moments are needed.
argument-hint: "[--since HH:MM] [--until HH:MM]"
---

# After a recording

Window: $ARGUMENTS

Run this in a video folder (one with `video.json`) once `yt rec stop` has run.

1. **Mine.** `yt moments --gaps $ARGUMENTS`. It reads the agent panes' session transcripts, the marker log (undone markers left out), the recording log and the commits in the repos the agents work in, and says where each moment is in the OBS files and casts. It writes `moments/moments.json` and `moments/moments.md` (untracked: they quote transcripts). Ids stay the same on a rerun.
2. **Gaps.** Every moment no footage covers gets one row in the scratchpad Log. A capture gap is said once, in the voice or the description, never covered with other footage.
3. **Report, under 10 lines:** how many moments of each kind, the sessions found, the gaps with their times, and any transcript lines the tool skipped (a change in the log format shows up there first).
4. **Hook.** Planned facts in the hook candidates must now point at moment ids. Say that `/yt:hook` check mode is next, and stop: the hook is the owner's gate.
