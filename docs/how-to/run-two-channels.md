# Run two channels

Each channel signs in on its own. One Google Cloud project serves both, so they share one OAuth client and one daily quota. This page covers the sign-in, the quota split and the step in the Google console that ends the weekly re-login.

Code: `tools/youtube/lib/login.mjs` (the check before the Keychain write), `tools/youtube/lib/client.mjs` (`accountFor`), `scout/src/yt/oauth.ts` (the scout's sign-in), `tools/doctor/lib/checks.mjs` (`quota-shares`, `channel-signin`).

## What each channel has

- A Keychain account for its sign-in token, named in `channels/<id>/config.json` under `channel.keychain.youtube.account`. Agent Devlog uses `agentdevlog`, the story channel uses `story`. Agent Devlog's names did not change, so its existing sign-in keeps working.
- Its own YouTube channel id, as `OWN_CHANNEL_ID` in `channels/<id>/channel.env`. The file is gitignored. Never put the id in a tracked file or print it in full.
- One shared OAuth client item (`youtube-oauth-client`, account `agentdevlog`) and one shared API key. See `docs/how-to/use-the-youtube-api.md`.

## Sign in a channel

1. Set the channel's id. Open YouTube Studio as that channel and copy the channel id from the channel settings. Add one line to `channels/<id>/channel.env`:

```
OWN_CHANNEL_ID=<the channel id>
```

2. Run the login for that channel:

```
yt youtube login --channel story
```

Inside a video folder, `--channel` is optional: the video's own channel is used. With neither, the login is for `agent-devlog`.

3. The browser opens. Pick the account that owns that channel, and if Google asks which channel, pick it. Accept the "unverified app" warning.

4. The scout has its own token. Sign it in the same way:

```
cd scout && just auth-youtube --channel story
```

Both commands refuse to start when `OWN_CHANNEL_ID` is empty. The message is `set OWN_CHANNEL_ID in channels/<id>/channel.env first`. Agent Devlog, until its id moves into `channel.env`, uses the `OWN_CHANNEL_ID` already set in `scout/.env` (for the scout) or in the shell (for `yt`).

## The channel check

After Google hands back the token, and before anything goes into the Keychain, the tool asks YouTube which channel the token serves (`channels.list` with `part=id` and `mine=true`, 1 unit). If that id is not the channel's `OWN_CHANNEL_ID`, nothing is stored. You see:

```
the login is for channel …wxyz, but this channel is …abcd: sign in again and pick the right channel
```

Only the last 4 characters of each id are shown. Run the login again and pick the right channel at the Google step.

## Quota

Both channels spend from one Google Cloud project. The Data API gives that project 10,000 units a day, counted from midnight Pacific time. The numbers live here:

- `youtube.projectQuota` in `config/defaults.json`: 10000, the project's units a day.
- `youtube.reserve` in `config/defaults.json`: 2000, units kept back for the owner by hand and for retries.
- `channel.quota` in `channels/<id>/config.json`: the channel's share. Agent Devlog 5000, story 3000.

The shares plus the reserve must fit in the project quota. Today that is 5000 + 3000 + 2000 = 10000. `yt doctor` fails the `quota-shares` check when the sum is over. To give one channel more, lower the other share or the reserve, then run `yt doctor`.

The scout turns the share into its daily budget. A channel other than Agent Devlog uses its `channel.quota` as `YT_DAILY_BUDGET`. A `YT_DAILY_BUDGET` line in its `channel.env` wins over that. Agent Devlog keeps `YT_DAILY_BUDGET` from `scout/.env`, and 5000 when it is not set.

To raise the project quota itself, ask Google in the Cloud console (APIs & Services, YouTube Data API v3, Quotas). Change `youtube.projectQuota` only after Google has agreed.

## Check the state

`yt doctor` shows one `channel-signin` line per channel. A channel with no Keychain token or no `OWN_CHANNEL_ID` is a warning, not a failure. `yt channel list` shows the same as "signed in" or "not signed in".

## Stop the weekly re-login

While the Google app is in Testing mode, every login lasts 7 days. To end that, move the app to In production. Only the owner can do this, in the Google Cloud console, signed in as the account that owns the project. Nothing in yt does it.

1. Open the project. Go to APIs & Services, then OAuth consent screen.
2. Under Publishing status, press Publish app and confirm.
3. Sign in each channel again with the commands above. The old tokens were made in Testing mode and still expire.

The app stays unverified, so the "unverified app" warning still shows at login. Accept it. After this, tokens stop expiring after 7 days. They can still end if you remove the app at myaccount.google.com/permissions or the password changes. Then run the login again.
