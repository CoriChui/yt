---
name: after-publish
description: The 48 h and 7 d readings after the owner uploads. Takes the reading, shows dips and replays by timeline time with the beat and its storyboard frame, and lists the proposals that two videos agree on. Config changes only on the owner's yes. Run it in a video folder.
argument-hint: "[48h | 7d]"
disable-model-invocation: true
---

# After publish

Reading: $ARGUMENTS

Run this in a video folder after the owner has uploaded and run `/yt:shipped`. `measure/shipped.json` says when each reading is due.

1. **Take the reading.** `yt measure --label <48h or 7d>`. It asks the scout for this video's numbers (read only), writes `measure/<label>.json`, and adds its findings to the notes. If it says analytics is not connected, stop and tell the owner to run `yt scout auth-youtube`.
   For a quick second look straight from the channel: `yt youtube retention <video id>` and `yt youtube reach <video id>` (reads, no approval needed). If one says the login has expired, tell the owner to run `yt youtube login`.
2. **Show it.** Views, average viewed, impressions and click rate. At 48 h impressions are partial (the reach report runs about 2 days late): say so, and don't judge the click rate yet. Then each dip and replay by timeline time, with its beat, what the beat shows, and its frame from `<output>/storyboard/` (one frame per beat). Never give source times.
3. **Proposals.** `yt measure propose`. One video's dip is a note; a kind seen in two videos is a proposal. Show each one as printed. Thresholds stay provisional until the channel's own numbers replace them.
4. **Apply only on a yes.** For each proposal the owner approves, change that one value in `config/defaults.json` and commit it on its own with the proposal's line as the message. A no is recorded in the scratchpad with the owner's words. The tool never changes config.

Report under 10 lines: the reading, the dips and replays by timeline time, the proposals, and what changed.
