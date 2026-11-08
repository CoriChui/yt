# Packaging gate and own analytics

Items 1 and 2 of the ranked additions in the scouting research (2026-11-07). The owner said "dive in", so the
calls below are mine unless marked as theirs.

## Why

Winning teams decide the title and thumbnail before they film, and drop ideas they can't package
(Galloway, MrBeast's team). And the scout can't learn from our own uploads: it only sees public views, likes
and comments, not impressions, click rate, retention, traffic sources or subscribers gained.

## 1. Packaging gate

Every pitch saved with `just add-pitches` carries its packaging, or it is rejected:

```json
"packaging": {
  "title": "I Made AI Rebuild Mario's Physics Frame for Frame",
  "thumbnail": "Split screen: original sprite left, ours right, red 'EXACT' stamp",
  "outliers": ["o:hqbmKtal_ac", "v:SVn2z-IzFNY"]
}
```

- `title` and `thumbnail` are non-empty text. `title` is the clickable title, separate from the pitch's
  working title.
- `outliers` needs 2 or 3 different refs that resolve. Two kinds count:
  - `o:<videoId>`: a video imported from an outlier-finder run (`just import-outliers <outliers.json>`).
  - `v:<videoId>`: a video the scout collected that is a current outlier (3x its channel's usual or more,
    the pack's breakout bar).
- The packaging is stored with the pitch, with the outlier evidence resolved (title, channel, score).
- Old pitches without packaging stay as they are.

The pack gets a "Packaging outliers" section (imported videos, best score first, 15 max to keep the pack short) so the session can
cite them, and "Recent pitches" shows each pitch's packaging title.

### Planned against shipped

`just shipped <pitch-id> <videoId>` links a pitch to the upload it became. The pack's "Your videos" then shows
the planned title next to the shipped one, and the thumbnail note. The shipped thumbnail is on YouTube; we
don't store it.

### My calls

- Outliers are required on every pitch, not only on taken ones. Citing is cheap because the pack already lists
  breakout videos and imported finder results; a finder run per pitch is not required.
- The unattended mode (API pitches, `just dev`) is left as it is. It's off now (no API key) and changing its
  prompt is separate work.
- Imported outliers are kept by video id; a later import overwrites the earlier numbers.

## 2. Own analytics

A one-time sign-in with the channel's Google account lets the scout read private analytics:

- `just auth-youtube` runs Google's desktop OAuth flow (loopback redirect on 127.0.0.1, PKCE). Scopes:
  `yt-analytics.readonly` and `youtube.readonly`. The refresh token goes to the macOS Keychain, never to a file
  or the terminal. The client id and secret come from `.env` (`GOOGLE_OAUTH_CLIENT_ID`,
  `GOOGLE_OAUTH_CLIENT_SECRET`), from a Desktop OAuth client the owner creates in Google Cloud.
- The same command makes sure a Reporting API job for `channel_reach_basic_a1` exists. Impressions and click
  rate are only in that report. A new job backfills 30 days, a day's report lands about 2 days later, and
  reports are kept 60 days, so the job should exist before Episode 1 ships.

On every `just scout` (collector `analytics`), when signed in:

- Per video, from the Analytics API (`ids=channel==MINE`, from the channel's first upload to today): views,
  minutes watched, average view duration, average percentage viewed, subscribers gained and lost.
- Per video, the retention curve (`elapsedVideoTimeRatio`, `audienceWatchRatio`,
  `relativeRetentionPerformance`; one call per video, the API takes one video per call).
- Per video, views by traffic source (`insightTrafficSourceType`).
- New reach reports from the Reporting API, downloaded once each, summed per video: impressions and the
  impression-weighted click rate.
- Video length comes from the Data API call `own` already makes (`contentDetails`, no extra units).

Not signed in: the collector is skipped quietly (recorded as ok, with a note in the pack header line). A
revoked or expired token fails the collector with "run just auth-youtube".

The pack's "Your videos" lines then add: impressions, click rate, average % viewed, how many viewers were
still watching at 30 s, subscribers gained, top 3 traffic sources, and planned against shipped title.

### My calls

- Plain `fetch`, no Google client library, like the existing Data API client.
- The Google Cloud app must be set to "In production" (an unverified app is fine for one user). In "Testing"
  the sign-in expires after about 7 days. The how-to says so.
- Keychain only, so this runs on the owner's Mac. The token is written with the `security` command, which puts
  it on that command's argument list for a moment; acceptable on a single-user machine.
- No backfill beyond what the APIs give. No dashboards: the pack is the place this shows up.

## Not in scope

- Ranked items 3 and later (angle tagging of the corpus, prediction log, Test & Compare log, cadence guard).
- Changing the unattended pitch prompt.
