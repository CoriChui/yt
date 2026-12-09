---
name: after-publish
description: Launcher only: it starts the yt:analyst agent, which does the work. Never do this work inline. The agent gives the 48 h and 7 d readings after the owner uploads: dips and replays by timeline time with the beat and its storyboard frame, the rank against the channel's own earlier videos, and the proposals two videos agree on. Config changes only on the owner's yes. Use in a yt video folder after the owner has uploaded and run /yt:shipped, for any question about views, retention, reach, impressions or click rate on a shipped video, and when a 48 h or 7 d clock in measure/shipped.json is due.
argument-hint: "[48h | 7d]"
---

# After publish

Reading: $ARGUMENTS

Run this in a video folder after the owner has uploaded and run `/yt:shipped`. `measure/shipped.json` says when each reading is due. The analyst reads the After publish section of `$(yt root)/skills/story-principles/creator-rules.md`; the procedure lives in `agents/analyst.md`.

Hand the job to the analyst agent (never run the yt tools for these questions in this session) so this session stays light. Brief it with the video folder, the reading (`$ARGUMENTS`, or the one that is due when empty), and the owner's words if they asked a question. Don't take the reading yourself.

Run `yt rules checklist after-publish` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/after-publish.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary after-publish`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note. Put the checklist text in the agent's brief.

When its report comes back, show it to the owner as it is. If they ask for the full list of dips and replays, open `measure/<label>-readout.md`, which the analyst names in its report. Log any tool error it reports in the scratchpad. Then:
- If it stopped on a sign-in (`yt scout --channel <id> auth-youtube`, `yt youtube login`) or on a missing `/yt:shipped`, tell the owner what to run. Start a fresh analyst after they have.
- For each proposal, ask the owner yes or no. On a yes, change that one value in `config/defaults.json` and commit it on its own with the proposal's line as the message. A no goes in the scratchpad with the owner's words.
