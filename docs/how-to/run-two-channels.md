# Run two channels

Each channel signs in on its own. One Google Cloud project serves both, so they share one OAuth client and one daily quota. This page covers the sign-in, the quota split and the step in the Google console that ends the weekly re-login.

Code: `tools/youtube/lib/login.mjs` (the check before the Keychain write), `tools/youtube/lib/client.mjs` (`accountFor`), `scout/src/yt/oauth.ts` (the scout's sign-in), `tools/doctor/lib/checks.mjs` (`quota-shares`, `channel-signin`, `channel-rules-import`), `tools/channel/lib/link.mjs` (`yt channel link`), `tools/init/init.mjs` (`yt init --channel`).

## What each channel has

- A Keychain account for its sign-in token, named in `channels/<id>/config.json` under `channel.keychain.youtube.account`. Agent Devlog uses `agentdevlog`, the story channel uses `story`. Agent Devlog's names did not change, so its existing sign-in keeps working.
- Its own YouTube channel id, as `OWN_CHANNEL_ID` in `channels/<id>/channel.env`. The file is gitignored. Never put the id in a tracked file or print it in full.
- One shared OAuth client item (`youtube-oauth-client`, account `agentdevlog`) and one shared API key, unless the channel config names its own `client`, `key` or `token` items under `channel.keychain.youtube` (for a channel under a separate Google account). See `docs/how-to/use-the-youtube-api.md`.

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

Both commands refuse to start when `OWN_CHANNEL_ID` is empty. The message is `set OWN_CHANNEL_ID in channels/<id>/channel.env first`. Agent Devlog, until its id moves into `channel.env`, uses the `OWN_CHANNEL_ID` already set in `scout/.env` (the scout reads it there; `yt` reads `channel.env`, then the shell, then falls back to `scout/.env`).

## Start a video on a channel

`yt init --pitch <id> --channel story` makes a new video folder for that channel. Without `--channel` the folder is for `agent-devlog`. A channel that does not exist is refused.

What `--channel` changes in the new folder:

- `video.json` gets `"channel": "story"`. For `agent-devlog` the key is left out, because no key means the default channel.
- The instructions file starts with the foundation rules, then that channel's `channels/<id>/rules.md`, then the folder's own notes. That is how the channel's rules load in every session in the folder.
- The pitch and its idea forecasts are read from that channel's scout data (`scout/data/<id>/`). If the channel has no scout database yet, `yt init` stops and names the path it expected.

## Link an existing folder

A folder made before channels, or by hand, has no line for the channel's rules. `yt channel link` adds it.

```
yt channel link <folder> <folder> ...
```

With no flag it only lists what it would do, one line per folder, and writes nothing. Run it again with `--apply` to write.

```
yt channel link --apply <folder>
```

For each folder it reads the channel from `video.json` (none means `agent-devlog`). It then inserts one line, `@<foundation>/channels/<id>/rules.md`, right under the foundation rules line in the instructions file. No other line changes. A folder that already has the line is left alone, and when every folder has it the output is `nothing to link`.

Run it from the checkout the video folders import from (main). A folder's import line holds the absolute path of that checkout's `AGENTS.md`, so run from a worktree it skips every folder. When every folder is skipped it prints `none found under <root>` with the reason and exits 1.

A folder is skipped, with a `skipped <folder>: <why>` line, when it has no `video.json`, no instructions file, or no foundation rules line to put the new line under. A `video.json` that names a channel that does not exist stops the whole run with a message that starts with that folder.

Order for the first rollout: merge the branch to main, run `yt channel link` for the existing folders right away (before the next session in a video folder), then `yt channel migrate agent-devlog`, all from the main checkout. Migrate refuses when the checkout it runs from holds no `scout.db` (at the old place or the new one) and other items would move, so a run from a worktree stops instead of half-moving. Between the merge and the migrate, Agent Devlog reads its data from the old paths.

`yt doctor` has the same check per video (`channel-rules-import`). It warns when the import is missing and tells you to run `yt channel link`.

## The channel check

After Google hands back the token, and before anything goes into the Keychain, the tool asks YouTube which channel the token serves (`channels.list` with `part=id` and `mine=true`, 1 unit). If that id is not the channel's `OWN_CHANNEL_ID`, nothing is stored. You see:

```
the login is for channel …wxyz, but this channel is …abcd: sign in again and pick the right channel
```

Only the last 4 characters of each id are shown. Run the login again and pick the right channel at the Google step.

## Quota

The Data API gives each Google Cloud project 10,000 units a day, counted from midnight Pacific time. Each project is counted on its own. A channel's API key item in the Keychain names its project, so channels that use the same key item are one project and share one count.

- `youtube.projectQuota` in `config/defaults.json`: 10000, the units a day one project has. There is no reserve.
- `channel.quota` in `channels/<id>/config.json`: the most units a day this channel may bring its project to. Agent Devlog 10000, story 10000.
- `channel.keychain.youtube.key` in `channels/<id>/config.json` (optional, `{ "service", "account" }`): the channel's own API key item, which is how it gets its own project. Without it the channel uses the shared key item `youtube-api-key` (account `agentdevlog`).

Today story has no key item of its own, so it shares Agent Devlog's project and `yt doctor` warns on `quota-shares`. When the story channel has its own Google account and project, put its key in the Keychain, add `channel.keychain.youtube.key` to its config, and the warning goes away. Each project then has 10,000.

One count per project. The `yt youtube` tools and the scout both write one line per call to `~/Library/Caches/yt/youtube/quota/<project>/<Pacific day>.jsonl`, and both add up that file before a call. So neither can push the project over its limit, whoever spent first. A `yt youtube` call that would pass the channel's quota is refused before it is sent. The scout turns `channel.quota` into its daily budget, and searches stop 500 units early so cheap reads always fit. The scout also keeps its own `quota_log`.

`YT_DAILY_BUDGET` in the environment or in a `channel.env` still wins over `channel.quota`. A `YT_DAILY_BUDGET` line left in `scout/.env` keeps Agent Devlog at that number, so delete the line to use the 10000 from its config.

To raise a project's quota itself, ask Google in the Cloud console (APIs & Services, YouTube Data API v3, Quotas). Change `youtube.projectQuota` only after Google has agreed.

## Check the state

`yt doctor` shows one `channel-signin` line per channel. A channel with no Keychain token or no `OWN_CHANNEL_ID` is a warning, not a failure. `yt channel list` shows the same as "signed in" or "not signed in".

## Stop the weekly re-login

While the Google app is in Testing mode, every login lasts 7 days. To end that, move the app to In production. Only the owner can do this, in the Google Cloud console, signed in as the account that owns the project. Nothing in yt does it.

1. Open the project. Go to APIs & Services, then OAuth consent screen.
2. Under Publishing status, press Publish app and confirm.
3. Sign in each channel again with the commands above. The old tokens were made in Testing mode and still expire.

The app stays unverified, so the "unverified app" warning still shows at login. Accept it. After this, tokens stop expiring after 7 days. They can still end if you remove the app at myaccount.google.com/permissions or the password changes. Then run the login again.
