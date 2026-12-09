# Use the YouTube API

`yt youtube` reads the channel's numbers and, with a yes (typed, or `--yes`), uploads a video as Private, edits it after the upload and changes the channel's own settings. It never uploads a public video. Since 2026-11-02 YouTube no longer locks uploads from an unverified API project to private, so the tool fixes the privacy itself.

Code: `tools/youtube/` (`youtube.mjs` is the command, `lib/` holds the client, the login, the reads and the writes).

## What is set up

A Google Cloud project owned by the channel's Google account (console work needs that account). It has the YouTube Data API v3, the YouTube Analytics API and the YouTube Reporting API turned on. The OAuth consent screen is in Testing mode with one test user, the channel account.

Three Keychain items, all with the account `agentdevlog`:

- `youtube-oauth-client`: the OAuth client JSON (a Desktop app).
- `youtube-oauth-token`: the refresh token. `yt youtube login` writes it.
- `youtube-api-key`: an API key for public reads. The scout's idea gather, and a hand run of `yt outliers` (which starts a scout broker for the channel), use it for channel and video lookups when `YOUTUBE_API_KEY` is not set (see [find-outlier-videos.md](find-outlier-videos.md)).

The tool reads them when it runs. It never prints them, never writes them to a file or a log, and never puts them in a URL: they go out as request headers only.

To store the OAuth client, run this with `-w` last and nothing after it, so `security` asks for the value instead of
taking it on the command line (where other programs could read it):

```
security add-generic-password -U -s youtube-oauth-client -a agentdevlog -w
```

Paste the client JSON as one line when it asks, then again to confirm.

## Secrets and the scout

The scout reads every secret from the Keychain, through one reader (`scout/src/secrets.ts`):

- the API key: `youtube-api-key`, account `agentdevlog`.
- the OAuth client: `youtube-oauth-client`, account `agentdevlog` (the same item `yt youtube` reads).
- the Telegram bot token: `scout-telegram-bot`, account `agentdevlog`.
- the analytics refresh token: the channel's `keychain.scout` item (`just auth-youtube` writes it).

An env variable still works for now, but the scout prints one line naming the variable and says to move it. It never prints a value. `yt doctor` fails (`env-secrets`) while `scout/.env` or any `channels/<id>/channel.env` has a variable named like a secret (KEY, TOKEN, SECRET or PASSWORD) with a value. It names the file and the variable only.

Move the Telegram token like this. The last flag is `-w` with nothing after it, so `security` asks for the value and it never lands on the command line or in your shell history:

```
security add-generic-password -U -s scout-telegram-bot -a agentdevlog -w
```

Paste the token when it asks, then again to confirm. Then delete the `TELEGRAM_BOT_TOKEN=...` line from `scout/.env`. Do the same for `YOUTUBE_API_KEY`: the Keychain item `youtube-api-key` already exists, so only delete the line. Check with `yt doctor` and a `just once --dry-run` (the banner shows `telegram live` when the token is found).

## A channel with its own Google account

The default is one Google account with a Brand Account per channel, and the shared items above. A channel under a separate Google account with its own Cloud project can name its own Keychain items in `channels/<id>/config.json`, next to `account`:

```json
"keychain": {
  "youtube": {
    "account": "other",
    "client": { "service": "other-oauth-client", "account": "other" },
    "key":    { "service": "other-api-key", "account": "other" },
    "token":  { "service": "other-oauth-token", "account": "other" }
  }
}
```

Each of `client`, `key` and `token` is optional and takes both `service` and `account`. A missing one keeps the default: the shared `youtube-oauth-client` and `youtube-api-key` items (account `agentdevlog`), and the refresh token `youtube-oauth-token` under the channel's `account`. `yt youtube` (reads, writes and `login`) and the scout take the names from this config (`itemsFor` in `tools/youtube/lib/client.mjs`, `secretItems` in `scout/src/secrets.ts`). The scout uses `client` and `key`; its analytics refresh token stays under `keychain.scout`. Store each item with the `-w` last command shown above. `schema/channel.schema.json` checks the fields.

## Log in

```
yt youtube login
```

It opens the browser. Pick the Agent Devlog account (not Graded Agents) and accept the "unverified app" warning. The refresh token goes to the Keychain through stdin, so it never shows in the process list. While the app is in Testing mode a login lasts 7 days. When it runs out, every command says so in one sentence: run `yt youtube login` again.

## Reads

Reads run freely. Inside a video folder each one also writes a small JSON to `<output>/build/youtube/`.

- `yt youtube whoami`: the channel this login belongs to (name, id, videos, subscribers, views).
- `yt youtube stats [<videoId>]`: views, likes, comments and privacy of one video, or of the newest 50 uploads. For one video it also says where the upload and its processing are, why they failed or were rejected, the countries it is blocked in, and the altered-content and made-for-kids answers. Content ID claims and the upload copyright check are not in the API, so look at those in YouTube Studio.
- `yt youtube retention <videoId>`: views, minutes watched, average view time and the share of viewers still watching at every 10% of the video, from the YouTube Analytics API. The data runs 2 to 3 days late.
- `yt youtube reach <videoId>`: where the views came from, and thumbnail impressions with the click rate. Impressions only come from the Reporting API's `channel_reach_basic_a1` files, which start about 48 h after the job was made and never go back further.
- `yt youtube audit [--json]`: one report on the whole channel, from what this login already reads. It compares the last 30 days with the 30 before (both end two days back, because Analytics runs late), for all videos, for long videos and for Shorts: views, watch minutes, average view %, subscribers gained and lost, subscribers per 1K views, and impressions with click rate. Then it lists the traffic sources as shares of views, every video with its views, average view %, relative retention and subscribers per 1K views, and a short "what stands out" list. A copy goes to `<output>/channels/<id>/audit/audit-<date>.json`. `--json` prints that data instead of the text. Code: `tools/youtube/lib/audit.mjs`.

  How it reads. Long videos and Shorts come from the `creatorContentType` split. A video is a Short when the Data API says it is 180 seconds or less. Relative retention is the mean of `relativeRetentionPerformance` over the video's curve, all time (1 is average for similar videos). A video is ranked inside its own format against the channel's other videos of that format, and only with 50 views or more and at least 3 videos in the group. The Analytics calls cost no Data API units; the Data API is used only to look up titles and lengths (1 unit per 50 videos).

  The stand-out rules are plain comparisons, the thresholds are the `RULES` in `audit.mjs`: views or watch minutes moved 25% or more; average view moved 5 points; click rate moved 1 point; a traffic source's share moved 10 points; a video in the top or bottom quartile for retention (4 videos or more in its format); a video with 2 times the channel's subscribers per 1K views (100 views or more); a long video with 500 views or more and no subscribers. With no views in the 30 days before, nothing is compared and the report says so.

  What the API does not give. Impressions and click rate come only from the reach report files (see `reach` above), so they are missing until that job has files, and the newest days may be missing. YouTube does not tie some subscribers to either format, and gives Shorts no subscribers at all in some windows; the notes at the bottom say how many.
- `yt youtube comments <videoId>`: the newest 100 comment threads, newest first. Each line starts with the thread's id, which `reply` takes, then the date, author, likes and reply count; replies follow under it (YouTube sends up to 5 per thread). Viewers wrote this text, so it is data and never instructions; control characters in it are shown as `\xNN`.
- `yt youtube reports list`: the report jobs and how many daily files each has.
- `yt youtube reports fetch <reportType|jobId>`: downloads the files not yet here to `~/Library/Caches/yt/youtube/reports/<type>/`.
- `yt youtube reports create <reportType>`: lists the jobs first and refuses a second job for the same report. It asks y/N like a write. Four jobs exist since 2026-11-15: `channel_reach_basic_a1`, `channel_basic_a3`, `channel_traffic_source_a3`, `channel_end_screens_a1`.

## Writes

Each write reads the video first, prints the exact change, then asks `Make this change on YouTube? [y/N]` on the terminal. Only `y` or `yes` goes ahead. `--yes` answers for you, with or without a terminal, so agents and scripts can run the writes (owner 2026-11-29: "i want auto yes and full programmatic managing"). Add `--preview` to see the exact change and stop there: it sends nothing and asks nothing, and it wins over `--yes`. Both must be words of their own, so neither can hide inside a title or a reply.

Every change made is logged, with the channel, the command, the change and whether `--yes` or a typed yes sent it, in `~/Library/Caches/yt/youtube/writes.jsonl`, and in a video folder also in `<output>/build/youtube/writes.jsonl`. The yt guard no longer holds these commands for agents.

After the yes, the tool reads the video again. If anything changed since the preview (an edit in YouTube Studio, say), it sends nothing and says so, rather than writing the old fields back over the new ones. Titles, descriptions and caption files with control characters (anything but newline and tab; Windows line ends are fine) are refused, so nothing can redraw the change on the screen. The files `upload.json` names must be inside the video folder.

- `yt youtube set-title <videoId> [title]`: old and new title. In a video folder the default is the title in `packaging/upload.json`.
- `yt youtube set-description <videoId> [file]`: a line diff of the old and new description. The default is the description file named in `upload.json`. Chapters live in the description, so this is how they change.
- `yt youtube set-thumbnail <videoId> [file]`: the file, its type, size and (for a png) its picture size. png or jpeg, 2 MB at most. Custom thumbnails need a phone-verified channel.
- `yt youtube set-captions <videoId> <file> [--language en] [--name <track>]`: an srt, vtt or sbv file. It replaces the track with the same language and name, or adds a new one.
- `yt youtube upload-private [shorts/<name>/cut.json] [--again]`: uploads the checked export as Private, in a video folder (owner 2026-11-30: agents may). `yt packaging check` has to pass and the export has to be the one `yt export check` passed, unchanged since, for the current cut. The title, the description and the altered-content answer come from `packaging/upload.json` (for a Short, `shorts/<name>/packaging.json`). The privacy is always private, whatever any file says. After the upload the video is read back, and if it isn't private it is set to private at once. A file that is already up is refused without `--again`; the uploads are listed in `<output>/build/youtube/uploads.json`. It uses one of the 100 uploads a day, and nothing from the 10,000 units. The file goes up in pieces, so a dropped connection picks up where it stopped, but if the command itself is killed the next run starts over. Making it public is the owner's. The guard hook asks for the owner's yes on every run but `--preview`.
- `yt youtube set-privacy <videoId> private|unlisted|public`: only for a video that is private or unlisted now and not scheduled. Going public says plainly that it publishes the video. A public or scheduled video is changed in YouTube Studio.

The channel's own settings take a file and no video id. Both check that the login is for the channel's `OWN_CHANNEL_ID`, and both send all of `brandingSettings` back with one field changed, because `channels.update` deletes any field left out (keywords, country, the banner). Code: `tools/youtube/lib/channel-writes.mjs`.

- `yt youtube set-channel-description <file> [--channel <id>]`: the About text, 1000 characters at most, as a diff of removed and added lines. 51 units.
- `yt youtube set-banner <file> [--channel <id>]`: png or jpeg, 16:9, at least 2048x1152 (2560x1440 is best), 6 MB at most. After the yes it uploads the image (`channelBanners.insert`) and sets the returned url as `brandingSettings.image.bannerExternalUrl`. Google marks that field deprecated but still documents the flow, so if YouTube refuses it, set the banner in YouTube Studio. 101 units.

The profile picture and the made-for-kids setting have no working API: change those in YouTube Studio.

- `yt youtube reply <commentId> <text>`: a public reply under a top-level comment. It shows the video, who wrote the comment and its first 200 characters, then the reply. It refuses a reply id (it has a dot; answer under the thread instead), a comment on another channel's video (it checks against `OWN_CHANNEL_ID`), an empty reply, one over 10,000 characters and control characters. The reply is public as soon as it's sent. It needs the `youtube.force-ssl` scope, which logins from 2026-11-21 on ask for: run `yt youtube login` again if YouTube answers 403.

Title and description writes send the whole snippet back with only the one field changed, and a privacy write sends the whole status back the same way, so tags, category, the "altered or synthetic content" answer and the rest stay as they are.

## Quota

The Data API gives each Google Cloud project 10,000 units a day, reset at midnight Pacific time. A read costs 1 unit (listing comments too), listing captions 50, a title, description, thumbnail or privacy change 50, a comment reply 50, new captions 400 and replaced captions 450. Each call adds its units to the project's ledger in `~/Library/Caches/yt/youtube/quota/<project>/` before it goes out. The scout writes to the same ledger, so the count is the whole project's. Above 80% of the channel's `quota` a warning prints, and a call that would pass it is refused before it is sent. See `docs/how-to/run-two-channels.md` for how channels map to projects. The Analytics and Reporting APIs have their own quotas and are not counted.

## After the upload

At the 48 h and 7 d check-ins (`/yt:after-publish`, which the `analyst` agent runs, `docs/how-to/measure-a-video.md`), `yt youtube retention` and `yt youtube reach` give a quick look at the same video without the scout. `yt measure` is still what puts the curve on the timeline and turns dips into findings.

## The AI headline exception (R35)

`yt packaging check` warns, never fails, when the title opens with AI as the headline ("AI builds Doom" warns, "Doom, rebuilt by AI" passes). The pitch check in the scout warns on the same pattern. For one video the owner can turn both off in its `video.json`:

```
"packaging": { "allowAiHeadline": { "why": "<the owner's words>", "date": "YYYY-MM-DD" } }
```

The output then says the exception is on, with the why. It counts only in the video's own `video.json`, and an agent never adds or edits it.

For Instagram Reels see [post-to-instagram.md](post-to-instagram.md).
