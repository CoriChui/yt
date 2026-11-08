# Search demand that counts, and packaging that fits

Items 1 and 2 from the scout review on 2026-11-07. The owner said "yes" to both as proposed; the details
below are my calls.

## Why

In the 2026-11-07 round two things went wrong:

- The search suggestions found with `just suggest` were dropped as evidence. The command printed them but
  didn't store them, so `q:` refs to them didn't resolve.
- No finder run was imported, so the packaging gate was passed with the same generic breakout videos: one
  video backed 4 of 5 pitches. The gate checked that a video was a breakout, not that it fit the pitch.

## 1. `just suggest` stores what it finds

`just suggest <topic>` saves each suggestion in the `suggestions` table under the topic as its query, the
same way the collector does (first seen never moves). A `q:<suggestion>` ref then resolves. The output says
how to cite them.

A topic fetched once marks nothing as new in the pack, so a one-off check doesn't flood "New search
suggestions". If the same topic is checked again later, suggestions that appeared in between show as new,
which is correct.

## 2. Packaging has to fit the pitch

`packaging` gets a required `query`: the search the video would compete in (for example
`"ai horror game"`). The gate then also needs:

- **One outlier found by that query.** At least one of the 2 or 3 outliers is an `o:` video whose finder
  run searched that query (compared without case or extra spaces). The other outliers can be anything the
  gate already allows.
- **No reuse beyond 2.** One video (after resolving `o:` and `v:` to the same id) can back at most 2 pitches
  saved in the last 7 days, counting earlier pitches in the same file. The rejection names the video.

Old pitches stay as they are. The unattended mode still writes no packaging.

### `just find-outliers <query>...`

Runs the outlier finder once per query and imports each result:

- The finder is `../nes-rebuild/tools/bin/outliers` (override with `OUTLIER_FINDER` in `.env`).
- Each query gets its own folder, `data/finder/<query slug>/`, with a `config.json` the command writes
  (the finder's defaults: 20 results per search, 30 uploads per channel, at least 20,000 views and 3
  minutes, top 40). The finder keeps its cache there, so a re-run within 7 days is fast.
- The import source is the folder name. The command prints how many outliers each query found, or that a
  query found none, which means the idea can't be packaged from that search.
- One query per run so a crowded search can't push another query's videos out of the top 40, and so each
  imported video is tagged with the query that found it.

No YouTube quota: the finder uses `yt-dlp`. About 1 to 3 minutes per query.

### My calls

- All pitches need a fitting outlier, not only the top 2 as first proposed. A gate that applies to some
  pitches can't be checked by the gate. One `just find-outliers` call covers a whole round.
- The reuse window is 7 days, about one video's cycle.
- The fit check is the finder's own query tag, not word matching on titles. Word matching fails on
  cases like a horror pitch backed by a horror video whose title has no shared word.

## Not in scope

- Relevance filtering of rising signals and viewer requests (item 3).
- A crowding score in `just made` (item 4), the prediction log (item 5), angle tags (item 6).
