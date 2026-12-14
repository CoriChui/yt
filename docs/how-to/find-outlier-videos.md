# Find outlier videos for a search

`yt outliers` finds videos that beat their own channel's usual views. Searches go through yt-dlp first. Channel baselines and video details use the YouTube Data API, by hand or from the scout, and yt-dlp when the API is off or cannot answer. Code: `tools/outliers/`.

## Which data path runs

The tool holds no key and keeps no quota count. The scout answers each API call itself, through the same budget guard and `quota_log` as its other YouTube calls, so the calls count against the channel's daily budget (`channel.quota`, or `YT_DAILY_BUDGET` when set) and in the project's shared count. When the scout starts the tool (`just idea-gather`, `find-outliers`), it answers over the channel it opened. On a hand run (`yt outliers search ...`) the tool starts a small scout process for the active channel (`scout --channel <id> api-broker`) and talks to it the same way. It stops when the run ends. The key comes from the Keychain item `youtube-api-key` (account `agentdevlog`, or the item the channel config names); a `YOUTUBE_API_KEY` env value still works but is deprecated. It stays inside the scout and is never printed.

- Baselines: `channels.list` (50 channels a call), the uploads playlist (1 call a channel), then `videos.list` for views and lengths (50 ids a call, across channels). Shorts under 61 s are dropped from a long-form baseline, as the channel's Videos tab does. For Shorts, see the Shorts section below.
- Details: `videos.list` with `snippet,statistics,contentDetails`, 50 ids a call. It gives the upload date, likes, comments and the start of the description.
- Cost: every call is 1 unit. A gather of 130 channels and 40 ranked videos is 225 units (3 + 130 + 91 + 1), against 100 for each search the API would have run. Cached channels (7 days) and videos (30 days) cost nothing.
- Chapters are not kept. Nothing reads them, and the API has no chapters field.

`--no-api` skips all of this and gives yt-dlp only, as before. When there is no key, the day's budget is spent, the quota is used up, or the scout process does not start, the tool uses yt-dlp for what is left and says so in one line, for example `data path: searches by yt-dlp; yt-dlp for 130 channels and 40 videos because the daily YouTube API budget is spent`. A video the API answers without (private or deleted) is counted as a failed detail. On the yt-dlp path the refusal count, `detail-problems.json` and the stop after 5 refusals in a row work as before. A config with `"stopAtBudget": true` (only the sweep sets it) does not fall back to yt-dlp after a budget refusal: channels and details are skipped, and `budget-stop.json` counts the hits dropped with no baseline. Both paths write the same cache files and the same rows.

### When yt-dlp is refused a search

A search is free on yt-dlp, so it stays first. If yt-dlp is refused a search (the bot check or a 429, after the android_vr retry below), the tool asks the API's `search.list` for that one query. That costs 100 units, and only runs when the day's budget has room: the scout keeps 500 units back for cheap calls, so a search cannot spend the last of the day. The answer is cached like a yt-dlp search. The note says how many queries went this way, for example `searches by the YouTube API for 2 of 16 queries because yt-dlp was refused (100 units each)`. If the budget has no room it says `search by the YouTube API skipped: the daily YouTube API budget is spent`, and that query finds nothing. A run the scout started never gets API search: the scout refuses it. `--no-api` turns the fallback off too. A search that finds nothing this way is written to `search-problems.json` next to the results (how many of all failed, the reason and the queries), so an empty answer is never mistaken for an empty niche. A run where every search answered leaves no such file.

### View counts

Every ranked row has a view count. A search hit that yt-dlp lists without one (a live stream, a premiere, an odd entry) is filled from `videos.list` when the API is available (1 unit per 50 hits), and the note says `filled N view counts`. Without the API such a hit cannot be scored and is dropped. Before this change, with `minViews` at 0 (the idea gather uses that) a hit with no view count was ranked with a score of 0 and no views; it is now dropped.

### What a hand run costs

Searches on yt-dlp cost nothing. A research pass of 16 searches at 20 results each gives about 300 hits from around 250 channels, so a cold run is about 430 units: 5 for `channels.list`, 250 for the uploads playlists, 175 for the baseline views, 1 for the details. Channels cached in the last 7 days cost nothing, so a second pass on the same topic is far cheaper. If YouTube refuses every search to yt-dlp, add 1,600 units for 16 API searches. The run prints its units in the data-path line.

## Search

Write a config file, for example `hook/outliers.config.json` in a video folder:

```json
{ "queries": ["ai agent builds cli", "terminal timer from scratch"], "out": "outliers" }
```

Then run:

```
yt outliers search hook/outliers.config.json
```

Add `--no-api` to use yt-dlp only.

It writes `outliers.json` and `outliers.md` into `out` (relative to the config file), plus `thumbs/` and a labelled `sheet.png` unless `"thumbs": false`. Searches and channel listings are cached in `out/cache/` for 7 days, video details for 30.

Score is views divided by the channel's median over its recent long-form uploads, skipping the newest few, which are still collecting views. A tiny channel makes big scores, so read the views and the date beside the score.

Other settings, with their defaults from `config/defaults.json` (`outliers`): `perQuery` 20, `channelSample` 30, `skipNewest` 5, `minViews` 20000, `minDurationSec` 180, `maxFollowers` 5000000, `top` 40, `thumbs` true. The Shorts and yt-dlp keys are in the sections below. A video folder can override them in `video.json` under `outliers`, and the config file overrides both.

Two more keys have no default. `"window": "week"` or `"month"` searches only videos uploaded in the last 7 or 30 days, most viewed first. It asks YouTube's results page with its upload-date filter (`--playlist-end` caps it at `perQuery`), and a search.list fallback asks for the same window (`order=viewCount`, `publishedAfter`). Without it the search is `ytsearchN:`, which has no date filter and leans to all-time hits. A window search is cached apart from the plain search of the same query. `"baselineExcludesHit": true` leaves each search hit out of its own channel's baseline, so a small channel's breakout does not pull up the median it is scored against. The scout's sweep sets both (`yt scout --channel <id> sweep`).

## Shorts

Set `"format": "shorts"` in the config to find Shorts that beat their own channel's usual Shorts. The default is `"long"` and nothing changes for it. In long mode anything under 61 s is dropped and scores use long-form medians, which is wrong for Shorts, so use this mode instead.

```json
{ "format": "shorts", "queries": ["robot vs robot #shorts"], "hashtags": ["robotfight", "aivsai"], "top": 15, "out": "shorts" }
```

Where the hits come from:

- `queries` go through `ytsearch` as before. Only hits of `maxDurationSec` (default 180) or less are kept. A plain search returns mostly long videos, so expect few Shorts per query.
- `hashtags` read `youtube.com/hashtag/<tag>/shorts` (the tag with or without `#`). That page gives ids only. Views, channel, length and date come from `videos.list`, 50 ids a call. Without the API the tool reads one yt-dlp page per id instead, politely (see below), and the data-path line says so. A config may have only `hashtags` in this mode.

A hit must be a real Short: it has to be in the channel's Shorts playlist. A hit already in the 30 fetched costs nothing. Any other is asked of the API (`playlistItems.list` with the `videoId`, 1 unit) and the answer is cached 30 days. A video under the cap that is not in the playlist is a long video, and it is dropped and counted in the data-path line ("N long videos dropped"). Without the API the check cannot run, and hits stay on the length cap alone, which the line says.

The score is the hit's views divided by the median views of the channel's Shorts. The Shorts come from the channel's Shorts-only playlist (`UUSH` plus the channel id without its `UC`), read through the API: 1 unit a channel, plus 1 per 50 videos for views. The median leaves out the hit itself and the 3 newest Shorts (`shortsSkipNewest`), looks at up to `shortsSample` (30) after that, and needs at least `shortsMinBaseline` (6) left. A channel whose Shorts playlist is missing (the API answers 404) or too thin has no baseline, and its hits are dropped and counted. With no API there are no baselines at all, so every hit is dropped and the run says so. Shorts channel listings are cached 7 days and videos 30, apart from the long-form baselines, so a second pass costs little.

The files are the same as for long videos (`outliers.json`, `outliers.md` headed "Outlier Shorts", `thumbs/`, `sheet.png`). The medians in the table are Shorts medians. `minViews` still applies, so lower it for small niches. A typical pass of 200 channels costs about 300 units.

## Polite yt-dlp

The `ytdlp` settings apply to every yt-dlp call in the tool, in both modes. The defaults are in `config/defaults.json`:

- `sleepRequests` 1: seconds between requests (`--sleep-requests`) on calls that fetch one video's page.
- `maxParallel` 3: the most pages fetched side by side in the Shorts fallback. The other calls run one at a time.
- After 5 refused pages in a row (the bot check or a 429) it stops asking and says so. The pages that worked are cached, so run it again later.
- `cookiesFromBrowser`, off by default, is a browser name such as `firefox` or `chrome:Profile 2`, passed as `--cookies-from-browser`. Use it only when YouTube keeps asking for a sign-in, and only with a throwaway Google account logged into that browser, never the channel's own, since YouTube can lock an account used this way. The tool reads no cookie itself and nothing is written to files or logs.

## Without the network

Add `"fixture": "<path to an outliers.json>"` to the config. The rows are read from that file, ranked by score and cut to `top`, and nothing is fetched. The sample project and the tests use this. `YT_DLP` points the tool at another yt-dlp binary. Each yt-dlp call stops after 300 s; `YT_DLP_TIMEOUT_SEC` changes that.

## A channel's first uploads

```
yt outliers early <out dir> <channel url>... [--first 20]
```

Writes `early-uploads.md`: each channel's oldest long-form uploads, scored against that channel's median, to see how it packaged its early work.

## Hook, wedge and moat of the top picks

To learn from similar outliers before a hook or a scenario, read how each one opens. Three steps, the last one an agent's:

1. Search: `yt outliers search <config.json>` with the searches your video competes in (a `"window": "month"` run and one with no window). It writes `outliers.json` in the config's `out` folder.
2. The opening words:

   ```
   yt outliers hooks <outliers.json | out dir> [--top 8] [--ids a,b] [--sec 60] [--out hooks.md]
   ```

   It takes the top picks by rank (or the ids you name, in that order), asks yt-dlp for each one's English subtitles only (written ones, else the auto captions; no video), and writes one Markdown file, `hooks.md` next to the list: per video its title, link, channel and subscribers, views, score, length, date, the start of its description, and its first 60 s as plain lines with the time each starts. YouTube's rolling auto captions are folded so each line is there once. Subtitles are kept in `subs/` next to the list, so a second run asks yt-dlp only for the ones it is still missing. A video with no words says why: yt-dlp refused (a 429: try later), or no English subtitles (a wordless chat skit, whose hook is the picture). The code is `tools/outliers/lib/hooks.mjs`.
3. The read: hand `hooks.md` to an agent and ask it, per video, for the hook (what the first lines promise and the picture they paint), the wedge (the one twist that makes it different) and the moat (what a copy could not easily take), then what the set says for your video. Read views and subscribers beside the score: a tiny channel's multiple is huge. The analysis is the agent's job; the tool only gathers the words. A background read writes its report to the owner's reports folder.

## From the scout

`yt scout --channel <id> find-outliers "<search>"` (the id comes from `yt channel`) runs this tool once per search and imports the results, so pitches can cite them as `o:<video id>`. The scout finds the tool through `OUTLIER_FINDER` in `scout/.env`, which holds the full path to `bin/yt` followed by `outliers`.

## When YouTube refuses yt-dlp

If YouTube answers a yt-dlp call with the bot check or a 429, the call runs once more with `--extractor-args youtube:player_client=android_vr` and one line says so. It never runs that way by default. If the retry fails too, the call fails as it did before. The same retry covers the meme tool's yt-dlp calls (`tools/meme/py/common.py`).
