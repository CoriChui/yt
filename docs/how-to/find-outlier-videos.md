# Find outlier videos for a search

`yt outliers` finds videos that beat their own channel's usual views. It uses public data through yt-dlp, so no account or API key is needed. Code: `tools/outliers/`.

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
