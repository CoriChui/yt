# Measure a video after it goes up

The owner uploads. Agents never upload, publish or post. After the upload, two readings show where viewers left and what they watched again, and repeated findings turn into proposed threshold changes.

## Before the first upload

Connect the channel's analytics once with `yt scout auth-youtube`. It signs in (read only scopes) and makes the reach report job. The reach reports only reach back 30 days from the day that job was made, so `yt doctor` fails until it exists.

## Link the upload

In the video folder, run `yt shipped <video id or link>`. It links the folder's pitch to the upload through the scout (`yt scout shipped`), writes `measure/shipped.json` with the video id and the time, and prints when the 48 h and 7 d readings are due. `yt shipped --clear` undoes it here.

## Take a reading

`yt measure --label 48h`, and again with `--label 7d`. Without `--label` it picks 48h before 4 days and 7d after. It runs the scout's `video-detail` recipe (`scout/src/yt/analytics.ts` `videoDetail`), which reads one video's length, stats, retention curve, traffic sources and reach, and writes `measure/<label>.json` in the video folder. The scout overwrites its own tables on every run, so this dated copy is the history; git keeps it.

The reading puts the retention curve on the timeline: the upload is the final cut, so a second of the video is the same second of the timeline, and each point names the beat there (`tools/measure/lib/retention.mjs`). A warning says when the upload and the cut differ in length.

- A dip: the curve falls more than `measure.dipPoints` (5) points within `measure.windowSec` (5 s), after the first 3% of the video. It is read on the curve's running low, so the way back down after a replay bump does not count. It sits where the steepest step of the fall starts (`tools/measure/lib/dips.mjs`). The window is never shorter than one step of the curve: the platform gives 100 points, so on a video over about 8 minutes the points sit more than 5 s apart.
- An end drop: a dip inside the last `packaging.closeSec` (20 s) or the last 5% of the video, whichever is longer. Everyone leaves at the end screen, so it is printed but never becomes a finding.
- A replay: the curve rises by more than the same number of points within the same window. It sits at the top of the rise.
- Impressions and click rate read before 3 days are marked partial: the reach report arrives about 2 days late.

For a quick look between readings, `yt youtube retention <video id>` and `yt youtube reach <video id>` read the same numbers straight from the channel (`docs/how-to/use-the-youtube-api.md`). They print and keep a copy in `<output>/build/youtube/`, but add no findings.

## Findings and proposals

Each reading adds its findings to `<outputBase>/measure-notes.jsonl`: a dip or replay at a beat, with the beat's `shows`, `peak` and length. Reading the same video and label again replaces its findings, even when the new reading finds none. When the upload and the cut differ by more than 1 s, the reading is kept but no findings are noted, since the beats may not line up.

`yt measure propose` groups the findings by kind (`tools/measure/lib/proposals.mjs`). One video's dip is a note. A kind seen in two videos becomes a proposal, for example `story.thresholds.plainFootageSec 6 -> 5: dips at plain footage over 5 s in <video A> 1:12.0 and <video B> 0:48.0`. Proposals are printed and written to `measure/proposals.md`. The tool never changes config: the owner says yes to each one, and the change lands as its own commit (`/yt:after-publish`).
