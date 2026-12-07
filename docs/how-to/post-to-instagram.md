# Post a Short to Instagram

`yt instagram` posts a Short as an Instagram Reel, reads the account and reads a post's numbers. The owner runs the post. The guard denies `yt instagram post` to agents in a video folder, so an agent can only prepare the file and the caption and run `--dry-run`.

Code: `tools/instagram/` (`instagram.mjs` is the command, `lib/` holds the client, the login, the file check, the post flow, the reads and the record).

## Set it up once (the owner)

The route is Instagram API with Unified Login: Facebook Login for Business, host `graph.facebook.com`, a system-user access token. Meta no longer offers "API setup with Instagram login" to newer apps. The account must be Business or Creator. A personal account cannot post through the API.

1. In the Instagram app, switch the account to Professional (Settings, Account type and tools, Switch to professional account). Pick Creator or Business.
2. In Meta Business Suite, create a business portfolio and add the Instagram account to it as an asset (Settings, Accounts, Instagram accounts).
3. Go to developers.facebook.com, My Apps, Create app, with the Instagram use case ("Manage messaging & content on Instagram"). Link the app to the business portfolio.
4. Open the use case, "API setup with Unified login". Create a Facebook Login for Business configuration. Pick the system-user access token, expiry 60 days, the Instagram account as the asset, and the permissions `instagram_basic`, `instagram_content_publish` and `instagram_manage_insights` (the last is for `stats`). If Meta asks for `business_management` as a dependency, accept it.
5. Add the Instagram account as an Instagram tester (App roles, Roles) and accept the invite in Instagram on the web (Settings, Apps and websites, Tester invites). The app stays in development mode, which is fine for your own account.
6. Click "Generate token" and copy it. Meta shows it once.
7. In your own terminal tab (not the agent session) run `yt instagram login`. See the prompts below.
8. Run `yt instagram whoami`. It prints @name, id, counts and the date the token expires.

The login asks for two things, the second only when needed:

```
Instagram system-user access token (hidden):
Instagram user id (digits; Instagram did not list the account for this token):
```

`/debug_token` refuses a system-user token without an app token, so login does not use it by default. It checks the token by use: `GET /me`, `GET /me/permissions` (a missing permission is a warning), and a read of the Instagram account (@name), found with the channel's `userId` or `/me/assigned_instagram_accounts`. The real proof is the first post. The token only goes in the Authorization header. Expiry is login + 60 days, printed as "expires about <date>" and stored with an `:est` mark. A second hidden prompt takes the app secret (Enter skips it): with it, `/debug_token` gives the exact end and permissions, and the secret goes in the Keychain (`instagram-app-secret`; app id from `channel.keychain.instagram.appId`, else asked). Login and whoami never read video.json. It stores the token, its dates and the user id in the Keychain (`instagram-token`, `instagram-token-times`, `instagram-user-id`; account from `channel.keychain.instagram.account`, else the channel's youtube account). It prints the @name and the expiry date, never the token. If a token is assigned several accounts, set `channel.keychain.instagram.userId` in the channel's `config.json`.

## Token expiry

The token lasts 60 days and `yt instagram` does not renew it. Meta documents a renewal for ordinary system users (`GET /oauth/access_token` with `grant_type=fb_exchange_token`, the old token, the app id and secret, `set_token_expires_in_60_days=true`), but not for this Unified Login token, and it would need the app secret in the Keychain, so it is not built. Instead every command warns when 7 days or less are left, and `whoami` always prints the date. To renew: open the app, Use cases, Instagram, API setup with Unified login, Generate token, then `yt instagram login` in your own terminal tab. A command refuses once the token has expired. If Meta ever shows the token as non-expiring, login stores that and the warnings stop.

## Post

```
yt instagram post <file.mp4> --caption-file <caption.txt> --dry-run
yt instagram post <file.mp4> --caption-file <caption.txt> [--cover-at <sec>] [--share-to-feed]
```

Always run the dry run first. It checks the file, the caption, the cover time and the account's publishing limit (the API allows 100 posts in 24 hours), prints the plan and sends nothing.

The file check refuses what Instagram refuses, with the number: MP4 or MOV, H.264 or HEVC, yuv420p, progressive, 23 to 60 fps, 9:16 (within 1 percent), at most 1920 px wide, 3 s to 15 min, at most 300 MB, AAC audio at 48 kHz or less and at most 2 channels, and the moov box at the front (`ffmpeg -movflags +faststart`). No audio is a warning. The caption holds 2200 characters, 30 hashtags and 20 @ tags.

Without `--yes` the post asks y/N on a terminal. With no terminal and no `--yes` it refuses. When it works it prints the permalink and writes a record:

- a file inside a Short: `<output>/shorts/<name>/instagram.json`
- any other file: `<output>/instagram/<file name>.json`

The record holds the media id, the permalink and the time. A second post of the same Short is refused unless you pass `--again`.

`--cover-at <sec>` sets the cover frame (the API takes it in milliseconds). `--share-to-feed` also shows the Reel in the profile feed. Off by default.

Posting is slower than the call suggests: the file is uploaded, then Instagram processes it, and the command waits until the status is FINISHED (up to 10 minutes) before it publishes. If it times out, look in the Instagram app before you post again.

## The AI label

The API has a flag for AI info (`is_ai_generated`). `yt instagram post` sends it when the Short's `cut.json` has a beat marked `synthetic`, or with `--ai-generated` (`--no-ai-generated` turns it off). When it was sent, the command prints one line telling the owner to open the Reel in the app and check that the AI label is on, because Meta documents the flag thinly. If it is not on, set it in the app (the Reel's menu, Add AI label). The same rule as YouTube's altered content box: a realistic AI-made voice or clip gets the label, a stylized picture does not.

## Numbers

`yt instagram stats <media id>` prints views, reach, likes, comments, saves, shares and average watch time. A metric Instagram refuses for this post is named, not guessed. It keeps a copy in `<output>/build/instagram/`.

## Where it can fail

- Facebook Page: Meta's Unified Login pages say a Page is not required, and nothing on `/me/assigned_instagram_accounts`, `/<ig-user-id>/media`, `media_publish`, `content_publishing_limit` or insights asks for one. The older Facebook Login publishing guide does say the Instagram account must be linked to a Page and uses a Page token (`pages_read_engagement`). No page says which applies to a system-user token, so the first real post is the test. If Meta answers with a Page error, the fix is a Page linked to the account, which the owner wanted to avoid.
- Local file upload: the resumable upload (`upload_type=resumable`, then `rupload.facebook.com/ig-api-upload/<version>/<container id>`) is documented for Facebook Login for Business apps only. If Instagram refuses the container, the error says to use `--video-url <public https address>` and Instagram fetches the file itself. Host the file for the minutes it takes, then take it down.
- Moved or removed asset: if the account moves to another portfolio or the app is removed from the portfolio, the token stops working. Connect again.
- The API version is `v27.0` in `tools/instagram/lib/client.mjs`. Change it in one place.

Sources: Meta's Instagram Platform docs, "Instagram API with Unified Login" (get-started, authentication), "Content Publishing" and "Resumable Uploads", and "Install apps and generate tokens" for system users.

## The guard

`config/defaults.json` has a `guard.denyCommands` entry for `yt instagram post` without `--dry-run`. A video that wants an agent to post lifts it by listing its own `guard.denyCommands` in `video.json` without that entry. `whoami`, `stats` and dry runs are never held.
