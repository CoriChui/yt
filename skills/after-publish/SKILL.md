---
name: after-publish
description: The 48 h and 7 d readings after the owner uploads: dips and replays by timeline time with the beat and its storyboard frame, the rank against the channel's own earlier videos, and the proposals two videos agree on. Config changes only on the owner's yes. Use in a yt video folder after the owner has uploaded and run /yt:shipped.
argument-hint: "[48h | 7d]"
---

# After publish

Reading: $ARGUMENTS

Run this in a video folder after the owner has uploaded and run `/yt:shipped`. `measure/shipped.json` says when each reading is due. Read the After publish section of `$(yt root)/skills/story-principles/creator-rules.md` first. Rules that change what you write down: compare at the same age (R62), log why it won or lost (R74), and write the expected views before publishing (R147).

1. **Take the reading.** `yt measure --label <48h or 7d>`. It asks the scout for this video's numbers (read only), writes `measure/<label>.json`, and adds its findings to the notes. If it says analytics is not connected, stop and tell the owner to run `yt scout --channel <id> auth-youtube`, with the channel id from `yt channel` in this folder.
   For a quick second look straight from the channel: `yt youtube retention <video id>` and `yt youtube reach <video id>` (reads, no approval needed). If one says the login has expired, tell the owner to run `yt youtube login`.
2. **Show it.** Views, average viewed, impressions and click rate. At 48 h impressions are partial (the reach report runs about 2 days late): say so, and don't judge the click rate yet. Then each dip and replay by timeline time, with its beat, what the beat shows, and its frame from `<output>/storyboard/` (one frame per beat). Never give source times. Then show the rank lines `yt measure` printed, as printed: the rank among the channel's own long videos at this age, the views against the median and the ratio, and a breakout line with what to do (make the next video in the same shape; ask the owner for a `format` when `video.json` has none), or "no rank yet" or "not ranked" with the reason. Show the 12-month line when it prints. Never work out a rank or a breakout by hand. `yt measure rank` prints the whole table.
3. **Proposals.** `yt measure propose`. One video's dip is a note; a kind seen in two videos is a proposal. Show each one as printed. Thresholds stay provisional until the channel's own numbers replace them.
4. **Apply only on a yes.** For each proposal the owner approves, change that one value in `config/defaults.json` and commit it on its own with the proposal's line as the message. A no is recorded in the scratchpad with the owner's words. The tool never changes config.
5. **Ledger.** After the 7 d reading, run `yt measure ledger`: one row per video for the creator-rule hypotheses (`packaging-ledger.jsonl`). It only reads files that exist and names what is missing.

If `measure/shipped.json` is missing, the owner has not linked the upload yet: tell them to run `/yt:shipped` and stop.

Report under 10 lines: the reading, the rank lines, the dips and replays by timeline time, the proposals, and what changed.
