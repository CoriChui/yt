# Find outlier videos for a search

`yt outliers` finds videos that beat their own channel's usual views. Searches always go through yt-dlp. Channel baselines and video details use the YouTube Data API when the scout (`just idea-gather`) starts the tool, and yt-dlp otherwise. Code: `tools/outliers/`.

## Which data path runs

The tool holds no key and keeps no quota count. When the scout starts it, the scout answers each API call itself, through the same budget guard and `quota_log` as its other YouTube calls, so the calls count against `YT_DAILY_BUDGET`. The key comes from the Keychain item `youtube-api-key` (account `agentdevlog`, or the item the channel config names); a `YOUTUBE_API_KEY` env value still works but is deprecated. It stays inside the scout and is never printed.

- Baselines: `channels.list` (50 channels a call), the uploads playlist (1 call a channel), then `videos.list` for views and lengths (50 ids a call, across channels). Shorts under 61 s are dropped, as the channel's Videos tab does.
- Details: `videos.list` with `snippet,statistics,contentDetails`, 50 ids a call. It gives the upload date, likes, comments and the start of the description.
- Cost: every call is 1 unit. A gather of 130 channels and 40 ranked videos is 225 units (3 + 130 + 91 + 1), against 100 for each search the API would have run. Cached channels (7 days) and videos (30 days) cost nothing.
- Chapters are not kept. Nothing reads them, and the API has no chapters field.

When there is no key, the day's budget is spent, the quota is used up, or `yt outliers` was run by hand (no scout), the tool uses yt-dlp for what is left and says so in one line, for example `data path: searches by yt-dlp; yt-dlp for 130 channels and 40 videos because the daily YouTube API budget is spent`. A video the API answers without (private or deleted) is counted as a failed detail. On the yt-dlp path the refusal count, `detail-problems.json` and the stop after 5 refusals in a row work as before. Both paths write the same cache files and the same rows.

## Search

Write a config file, for example `hook/outliers.config.json` in a video folder:

```json
{ "queries": ["ai agent builds cli", "terminal timer from scratch"], "out": "outliers" }
```

Then run:

```
yt outliers search hook/outliers.config.json
```

It writes `outliers.json` and `outliers.md` into `out` (relative to the config file), plus `thumbs/` and a labelled `sheet.png` unless `"thumbs": false`. Searches and channel listings are cached in `out/cache/` for 7 days, video details for 30.

Score is views divided by the channel's median over its recent long-form uploads, skipping the newest few, which are still collecting views. A tiny channel makes big scores, so read the views and the date beside the score.

Other settings, with their defaults from `config/defaults.json` (`outliers`): `perQuery` 20, `channelSample` 30, `skipNewest` 5, `minViews` 20000, `minDurationSec` 180, `maxFollowers` 5000000, `top` 40, `thumbs` true. A video folder can override them in `video.json` under `outliers`, and the config file overrides both.

## Without the network

Add `"fixture": "<path to an outliers.json>"` to the config. The rows are read from that file, ranked by score and cut to `top`, and nothing is fetched. The sample project and the tests use this. `YT_DLP` points the tool at another yt-dlp binary. Each yt-dlp call stops after 300 s; `YT_DLP_TIMEOUT_SEC` changes that.

## A channel's first uploads

```
yt outliers early <out dir> <channel url>... [--first 20]
```

Writes `early-uploads.md`: each channel's oldest long-form uploads, scored against that channel's median, to see how it packaged its early work.

## From the scout

`yt scout --channel <id> find-outliers "<search>"` (the id comes from `yt channel`) runs this tool once per search and imports the results, so pitches can cite them as `o:<video id>`. The scout finds the tool through `OUTLIER_FINDER` in `scout/.env`, which holds the full path to `bin/yt` followed by `outliers`.

## When YouTube refuses yt-dlp

If YouTube answers a yt-dlp call with the bot check or a 429, the call runs once more with `--extractor-args youtube:player_client=android_vr` and one line says so. It never runs that way by default. If the retry fails too, the call fails as it did before. The same retry covers the meme tool's yt-dlp calls (`tools/meme/py/common.py`).
