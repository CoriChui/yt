# Measure a video after it goes up

The owner uploads, or an agent uploads as Private on the owner's yes (`yt youtube upload-private`). Agents never publish or post. After the upload, two readings show where viewers left and what they watched again, and repeated findings turn into proposed threshold changes.

## Before the first upload

Connect the channel's analytics once with `yt scout --channel <id> auth-youtube` (the sign-in is per channel; `yt channel` prints the id). The scout takes the OAuth client from `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` in its `.env` when they are set. If not, it reads the Keychain item `youtube-oauth-client` (account `agentdevlog`), so nothing goes in `.env`. It signs in (read only scopes) and makes the reach report job. The reach reports only reach back 30 days from the day that job was made, so `yt doctor` fails until it exists.

## Link the upload

In the video folder, run `yt shipped <video id or link>`. It links the folder's pitch to the upload through the scout for the folder's channel (`yt scout --channel <id> shipped`, which `yt shipped` runs for you), writes `measure/shipped.json` with the video id, the link time (`at`) and the publish time (`publishedAt`), and prints when the 48 h and 7 d readings are due. `yt shipped --clear` undoes it here.

A Short has its own record. `yt shipped shorts/<name>/cut.json <video id or link>` (or run inside `shorts/<name>/`) writes `shorts/<name>/measure/shipped.json` and prints its own 48 h and 7 d clocks. It does not call the scout and records `"pitch": null`, so the long video's `measure/shipped.json` and the scout's link for the long video are never touched. `--trimmed-end` and `--clear` take the same list. `yt measure shorts/<name>/cut.json --label 48h` reads that record and keeps its readings in `shorts/<name>/measure/`; a Short is not ranked against the long videos and adds no findings to the shared notes.

The due times count from the publish time, not from the moment of linking. `publishedAt` is YouTube's `snippet.publishedAt`, read with the channel's own login (the same client as `yt youtube`; if that fails, the scout's `video-detail` is asked, which reads the same field). If neither gives it, `yt shipped` fails and writes nothing: the link time is never used instead. Linking late is fine. A window that has already passed is printed as passed ("48 h window passed (it was due ...)"); a reading taken then is late (below).

A `shipped.json` written before this (no `publishedAt`) is corrected by the next `yt measure`: it reads the publish time with the video detail it already fetches, adds `publishedAt` to the file and says so. The link time stays. Nobody edits the file by hand.

A video made before the scout existed has a `pitch.id` in `video.json` that the scout does not know, so the link fails with "no pitch with id". Link it without a pitch: `yt shipped <video id or link> --no-pitch "<why>"`. The reason is required. It does not call the scout, and `measure/shipped.json` records `"pitch": null` and `"noPitchReason"`. `yt measure` then runs as usual and prints that the video has no scout pitch. Nothing is attributed to a pitch: the scout's link and its learning from shipped pitches see only videos linked the normal way. Use it only when the pitch really never existed; a pitch that exists in the scout is linked the normal way.

## Take a reading

`yt measure --label 48h`, and again with `--label 7d`. Without `--label` it picks 48h before 4 days after the publish time and 7d after. It runs the scout's `video-detail` recipe (`scout/src/yt/analytics.ts` `videoDetail`), which reads one video's length, stats, retention curve, traffic sources and reach, and writes `measure/<label>.json` in the video folder. The scout overwrites its own tables on every run, so this dated copy is the history; git keeps it.

### Live views and analytics views

YouTube Analytics only covers fully processed days, so its view count is usually one to three days behind the real one (ep1 read 41 there while the Data API showed 308). A reading therefore keeps two sets of numbers, apart:

- `live`: the public views, likes and comments from the Data API (`videos.list` statistics, one call, 1 quota unit, read with the channel's own login; the key comes from the Keychain and is never printed), with `readAt`, the exact read time. `views` at the top of the reading is this live count, and `viewsSource` says `live`. Code: `tools/measure/lib/live.mjs`.
- `analytics`: the Analytics view count with `through`, the last processed day it covers (the latest day the Analytics API returns for the video). The output prints it as "analytics through 2026-11-17". Retention, the curve, average viewed, traffic and click rate stay analytics-only numbers and are not current.

The rank ledger and the packaging ledger's `views48h` / `views7d` use the live count only. If the live count cannot be read, `yt measure` says so ("live views: not read (...)"), keeps the reading with `live: null` and `liveError`, writes a ledger row with no views, and ranks nothing. The analytics view count is never a stand-in. A reading with no live count never replaces one that has it. Run it again when the API is back.

A reading or ledger row written before this (no `live`, no `viewsSource`) holds analytics views. It is not ranked, is not a peer for any other video, and leaves `views48h` / `views7d` empty with a line under `missing`. Read it again inside its window: `yt measure --label 48h` replaces an on-time reading with a new one that has the live count (the live count is then the public count at that moment, and `ageHours` says how far into the window that was).

The reading puts the retention curve on the timeline: the upload is the final cut, so a second of the video is the same second of the timeline, and each point names the beat there (`tools/measure/lib/retention.mjs`). A warning says when the upload and the cut differ in length. See "An upload with its end trimmed" below for a shorter upload.

- A dip: the curve falls more than `measure.dipPoints` (5) points within `measure.windowSec` (5 s), after the first 3% of the video. It is read on the curve's running low, so the way back down after a replay bump does not count. It sits where the steepest step of the fall starts (`tools/measure/lib/dips.mjs`). The window is never shorter than one step of the curve: the platform gives 100 points, so on a video over about 8 minutes the points sit more than 5 s apart.
- An end drop: a dip inside the last `packaging.closeSec` (20 s) or the last 5% of the video, whichever is longer. Everyone leaves at the end screen, so it is printed but never becomes a finding.
- A replay: the curve rises by more than the same number of points within the same window. It sits at the top of the rise.
- Impressions and click rate read before 3 days are marked partial: the reach report arrives about 2 days late.

For a quick look between readings, `yt youtube retention <video id>` and `yt youtube reach <video id>` read the same numbers straight from the channel (`docs/how-to/use-the-youtube-api.md`). They print and keep a copy in `<output>/build/youtube/`, but add no findings.

## Late and early readings

A reading is on time when its age, counted from the publish time, is from 12 h before its window to 24 h after it: 36 to 72 h for `48h`, 156 to 192 h for `7d` (`timingOf` in `tools/measure/lib/retention.mjs`). Outside that it is late (or early). `yt measure` prints it plainly ("late: the 48 h window ended at 72 h and this reading is at 96 h") and keeps it:

- `measure/<label>.json` records the real `ageHours` and `timing` (`on-time`, `late` or `early`).
- The rank ledger row records the same `ageHours` and `timing`, and `viewsSource`. A late or early row is never ranked ("not ranked: taken at 96 h, so it is a late 48 h reading") and is never a peer for another video's rank. Rows written before this count as on time.
- The packaging ledger leaves `views48h` / `views7d` empty for such a reading and names it under `missing`.
- A late reading never replaces an on-time one of the same label: `yt measure` stops and says so. Its retention curve, dips and replays are still real, so the findings are still worth having; only the views stop being a 48 h or 7 d number.

## An upload with its end trimmed

Sometimes the owner uploads a render cut short at the end (for example a 5:47.9 cut uploaded as 5:41.0, trimmed at 5:40 with a 2 s music fade). Every beat before the trim still lines up with the timeline, so `yt measure` reads them (`tools/measure/lib/trim.mjs`).

It counts as a tail trim when the upload is more than 1 s shorter than the cut but not more than 20% shorter. Then:

- `trimmedEndAt` (timeline seconds, where the upload stops) is recorded in `measure/shipped.json`. If it is not set, `yt measure` assumes the upload's own length, says so ("assumed: the upload (5:41.0) is the cut (5:47.9) with its end trimmed at 5:41.0; recorded as trimmedEndAt 341 ...") and writes it into `shipped.json`.
- To set it yourself, from the video folder: `yt shipped --trimmed-end 340` (updates the existing `shipped.json`), or `yt shipped <video id> --trimmed-end 340` when linking. Re-linking the same video keeps it. A set value may differ from the upload's length by up to 2 s (the fade and rounding); further than that it does not explain the difference and the reading falls back to the mismatch case below.
- Findings are noted for beats that end at or before `trimmedEndAt`. Beats that end after it are cut off or removed: they are printed as "not in the upload", kept in the reading as `trim.notInUpload`, and get no finding, even when the curve dips or rises there.
- The reading carries `trim` (`trimmedEndAt`, `source` `auto` or `shipped.json`, `notInUpload`) and a warning that names the assumption.

Anything else is still a mismatch and notes no findings: an upload longer than the cut, an upload more than 20% shorter, or a `trimmedEndAt` more than 2 s from the upload's length. The reading is kept, with the warning and the reason.

## Findings and proposals

Each reading adds its findings to `<outputBase>/measure-notes.jsonl` (one file for all channels, each row tagged with its `channel`; a row with no channel is Agent Devlog's, and `yt measure propose` reads only the current channel's rows): a dip or replay at a beat, with the beat's `shows`, `peak` and length. Reading the same video and label again replaces its findings, even when the new reading finds none. When the upload and the cut differ by more than 1 s and it is not a clean tail trim (previous section), the reading is kept but no findings are noted, since the beats may not line up.

`yt measure propose` groups the findings by kind (`tools/measure/lib/proposals.mjs`). One video's dip is a note. A kind seen in two videos becomes a proposal, for example `story.thresholds.plainFootageSec 6 -> 5: dips at plain footage over 5 s in <video A> 1:12.0 and <video B> 0:48.0`. Proposals are printed and written to `measure/proposals.md`. The tool never changes config: the owner says yes to each one, and the change lands as its own commit (`/yt:after-publish`, run by the `analyst` agent; the lead relays the yes).

## Rank against our own videos

Each `yt measure --label 48h|7d` also adds one row to a shared ledger, the channel's own file (`yt channel path ranks`): video id, folder name, format, label, live views at that reading (`viewsSource: live`), the reading's time, the published time, the real age of the reading with its timing, and the duration. A rerun of the same label for the same video replaces its row. The ledger starts with the first video measured after this feature; there is no backfill. The code is `tools/measure/lib/rank.mjs`.

- Peers are the channel's own rows with the same label (48h with 48h, 7d with 7d), a duration over `measure.rank.shortMaxSec` (180 s, so Shorts are left out), a live view count, and a publish time earlier than this video's. A later video never changes an earlier one's mark.
- A video is not ranked, and the output says why, when its duration or publish time is unknown, when the reading has no live view count (the Data API could not be read, or the row is from before the live count was kept), or when it is a Short. Nothing is filled in.
- With fewer than `measure.rank.minOwn` (3) peers it prints "no rank yet: n of 3 own long videos at <label>" and sets no breakout mark. There is no outside baseline: the scout holds views today, not views at 48 h or 7 d, so any such baseline would be an estimate dressed as a reading.
- Otherwise it prints the rank ("3rd of 7 own long videos at 7 d") and the views against the peers' median with the ratio. A median of 0 gives no ratio and no breakout.
- Breakout: views at least `measure.rank.breakoutX` (5) times the median. It then says to make the next video in the same shape, with the `format` from `video.json`, or asks the owner for one. The owner sets `format` (a lowercase slug with dashes, 2 to 40 characters) at the idea or start gate.
- `yt measure rank` prints the whole table: every ranked video with label, views, ratio, format and breakout mark, then the count and median ratio per format.
- The 12-month line: when the first ranked long video is `measure.rank.checkpointDays` (365) days old or more and no video has a breakout mark, `yt measure` and `yt measure rank` print "12 months, no breakout: change the format, not the posting rate." once per run. It never blocks.

The numbers are in `config/defaults.json` under `measure.rank`, each with a `why`. The owner approves every change to them.
