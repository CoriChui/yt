# See which title and thumbnail changes paid off

Creators change a video's title or thumbnail after upload. The scout notices each change on the videos it already tracks and compares views per hour before and after. The result is a short list of real packaging that won or lost. It replaces vidIQ's title/thumbnail wins.

## What is stored

Every time the collector snapshots a video (`snapshotVideos` in `src/yt/watchlist.ts`) it also checks the packaging (`src/yt/packaging.ts`):

- Title: compared with the title stored last time. The title comes from the `videos.list` call the snapshot already makes, so it costs no quota.
- Thumbnail: the `medium` image (320x180, 16:9, no black bars) is downloaded from i.ytimg.com, which is not part of the API quota. It is hashed with a 64-bit dHash (ffmpeg shrinks it to 9x8 gray). A hash that moves by more than 12 bits is a new design. A re-encode moves a few bits and is ignored. The stored hash stays put through small shifts, so they cannot add up. The image is downloaded at most every 12 hours per video, the title is read on every snapshot.

The thumbnail url never changes when a creator uploads a new image (the url has no version in it), so the hash is the only way to see it. YouTube's image cache lasts about 2 hours, so a thumbnail change can show up a little late.

State is on `videos` (`thumb_url`, `thumb_hash`, `thumb_checked_at`, added by the usual migration). A row goes into `packaging_changes` only when something changed: the video, the time seen, the time of the reading before it (`prev_at`), old and new title, old and new thumbnail url and hash, and how many bits moved. The first reading of a video is a baseline, never a change. A failed download is skipped and tried again next time; it never stops the snapshot.

## The report

```
just wins                   # every recorded change
just wins --days 30         # only changes seen in the last 30 days
just wins --json            # the rows, with the numbers behind each verdict
yt scout wins               # the same, from any folder
```

The evidence pack (`just pack`, `yt scout pack`) carries a "Packaging changes" section with the wins and losses only, and a count of changes still too small to judge. That is what packaging work reads.

For each change the report shows the video's age, what changed, views per hour in the 3 days before and after, and a lift.

Views per hour always falls as a video ages, so before against after would call nearly every change a loss. The report corrects for that with the channel's other videos of the same kind (Short or long). It reads their views per hour over the same ages and takes the median of after over before. That is the decay to expect. Lift is the video's own after over before, divided by it. A video that stayed flat while the peers decayed has a lift above 1.

- Win: lift 1.5 or more. Loss: lift 0.67 or less. Anything between is flat.
- The change happened between two readings. That gap is left out of both sides. A second change on the same video also ends the window.
- Too small, and no verdict, when either side has fewer than 3 readings or spans under 12 hours, when the video gained under 100 views before the change, or when fewer than 3 peers have readings over the same ages. The report says which.

Limits you should know:

- The scout tracks a video for 14 days after upload. A change after day 14 is not seen.
- Readings come when the collector runs. If it runs less than daily, few changes will have 3 readings on each side. A run every 3 hours (the scheduler) is plenty.
- A change is one sample. Views also move with the topic, the day of the week and a recommendation burst. Treat a win as an example to look at, not proof.
- The report does not keep the old thumbnail image, only the hash. To keep the old image, save your own copy.

## How long until it means something

The first change can be judged about 7 days after it is seen (3 days of readings after it, plus the days before it already collected). How many changes you get depends on how many tracked videos get edited. Plan on about 4 weeks of daily collection before there are enough judged changes to read a pattern. Before that, `just wins` mostly says "too small", and that is the right answer.
