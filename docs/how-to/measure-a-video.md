# Measure a video after it goes up

The owner uploads. Agents never upload, publish or post. After the upload, two readings show where viewers left and what they watched again, and repeated findings turn into proposed threshold changes.

## Before the first upload

Connect the channel's analytics once with `yt scout --channel <id> auth-youtube` (the sign-in is per channel; `yt channel` prints the id). It signs in (read only scopes) and makes the reach report job. The reach reports only reach back 30 days from the day that job was made, so `yt doctor` fails until it exists.

## Link the upload

In the video folder, run `yt shipped <video id or link>`. It links the folder's pitch to the upload through the scout for the folder's channel (`yt scout --channel <id> shipped`, which `yt shipped` runs for you), writes `measure/shipped.json` with the video id and the time, and prints when the 48 h and 7 d readings are due. `yt shipped --clear` undoes it here.

A video made before the scout existed has a `pitch.id` in `video.json` that the scout does not know, so the link fails with "no pitch with id". Link it without a pitch: `yt shipped <video id or link> --no-pitch "<why>"`. The reason is required. It does not call the scout, and `measure/shipped.json` records `"pitch": null` and `"noPitchReason"`. `yt measure` then runs as usual and prints that the video has no scout pitch. Nothing is attributed to a pitch: the scout's link and its learning from shipped pitches see only videos linked the normal way. Use it only when the pitch really never existed; a pitch that exists in the scout is linked the normal way.

## Take a reading

`yt measure --label 48h`, and again with `--label 7d`. Without `--label` it picks 48h before 4 days and 7d after. It runs the scout's `video-detail` recipe (`scout/src/yt/analytics.ts` `videoDetail`), which reads one video's length, stats, retention curve, traffic sources and reach, and writes `measure/<label>.json` in the video folder. The scout overwrites its own tables on every run, so this dated copy is the history; git keeps it.

The reading puts the retention curve on the timeline: the upload is the final cut, so a second of the video is the same second of the timeline, and each point names the beat there (`tools/measure/lib/retention.mjs`). A warning says when the upload and the cut differ in length.

- A dip: the curve falls more than `measure.dipPoints` (5) points within `measure.windowSec` (5 s), after the first 3% of the video. It is read on the curve's running low, so the way back down after a replay bump does not count. It sits where the steepest step of the fall starts (`tools/measure/lib/dips.mjs`). The window is never shorter than one step of the curve: the platform gives 100 points, so on a video over about 8 minutes the points sit more than 5 s apart.
- An end drop: a dip inside the last `packaging.closeSec` (20 s) or the last 5% of the video, whichever is longer. Everyone leaves at the end screen, so it is printed but never becomes a finding.
- A replay: the curve rises by more than the same number of points within the same window. It sits at the top of the rise.
- Impressions and click rate read before 3 days are marked partial: the reach report arrives about 2 days late.

For a quick look between readings, `yt youtube retention <video id>` and `yt youtube reach <video id>` read the same numbers straight from the channel (`docs/how-to/use-the-youtube-api.md`). They print and keep a copy in `<output>/build/youtube/`, but add no findings.

## Findings and proposals

Each reading adds its findings to `<outputBase>/measure-notes.jsonl` (one file for all channels, each row tagged with its `channel`; a row with no channel is Agent Devlog's, and `yt measure propose` reads only the current channel's rows): a dip or replay at a beat, with the beat's `shows`, `peak` and length. Reading the same video and label again replaces its findings, even when the new reading finds none. When the upload and the cut differ by more than 1 s, the reading is kept but no findings are noted, since the beats may not line up.

`yt measure propose` groups the findings by kind (`tools/measure/lib/proposals.mjs`). One video's dip is a note. A kind seen in two videos becomes a proposal, for example `story.thresholds.plainFootageSec 6 -> 5: dips at plain footage over 5 s in <video A> 1:12.0 and <video B> 0:48.0`. Proposals are printed and written to `measure/proposals.md`. The tool never changes config: the owner says yes to each one, and the change lands as its own commit (`/yt:after-publish`).

## Rank against our own videos

Each `yt measure --label 48h|7d` also adds one row to a shared ledger, the channel's own file (`yt channel path ranks`): video id, folder name, format, label, views at that reading, the reading's time, the published time and the duration. A rerun of the same label for the same video replaces its row. The ledger starts with the first video measured after this feature; there is no backfill. The code is `tools/measure/lib/rank.mjs`.

- Peers are the channel's own rows with the same label (48h with 48h, 7d with 7d), a duration over `measure.rank.shortMaxSec` (180 s, so Shorts are left out), known views, and a publish time earlier than this video's. A later video never changes an earlier one's mark.
- A video is not ranked, and the output says why, when its duration or publish time is unknown, when the reading has no views, or when it is a Short. Nothing is filled in.
- With fewer than `measure.rank.minOwn` (3) peers it prints "no rank yet: n of 3 own long videos at <label>" and sets no breakout mark. There is no outside baseline: the scout holds views today, not views at 48 h or 7 d, so any such baseline would be an estimate dressed as a reading.
- Otherwise it prints the rank ("3rd of 7 own long videos at 7 d") and the views against the peers' median with the ratio. A median of 0 gives no ratio and no breakout.
- Breakout: views at least `measure.rank.breakoutX` (5) times the median. It then says to make the next video in the same shape, with the `format` from `video.json`, or asks the owner for one. The owner sets `format` (a lowercase slug with dashes, 2 to 40 characters) at the idea or start gate.
- `yt measure rank` prints the whole table: every ranked video with label, views, ratio, format and breakout mark, then the count and median ratio per format.
- The 12-month line: when the first ranked long video is `measure.rank.checkpointDays` (365) days old or more and no video has a breakout mark, `yt measure` and `yt measure rank` print "12 months, no breakout: change the format, not the posting rate." once per run. It never blocks.

The numbers are in `config/defaults.json` under `measure.rank`, each with a `why`. The owner approves every change to them.
