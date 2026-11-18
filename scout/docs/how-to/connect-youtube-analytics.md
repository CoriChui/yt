# Connect YouTube analytics

The scout's API key only reads public numbers. To see impressions, click rate, retention, traffic sources
and subscribers gained for the channel's own videos, sign in once with the channel's Google account. After
that, every `just scout` pulls them and the pack's "Your videos" lines show them. Code: `src/yt/oauth.ts`,
`src/yt/analytics.ts`.

Do this before Episode 1 ships. Impressions and click rate come from a Reporting API job, and a new job only
backfills the 30 days before it was created.

## 1. Create the OAuth client (once)

In the Google Cloud console, in the project that holds the YouTube API key:

1. **APIs & Services > Library:** enable **YouTube Analytics API** and **YouTube Reporting API**.
2. **Google Auth Platform > Branding / Audience:** user type External, any app name, your email as
   support and developer contact. Add the channel's Google account as a test user.
3. **Audience: Publish app**, so the status is **In production**. In Testing, Google ends the sign-in after
   about 7 days and the scout would ask you to sign in again every week. You don't need to submit the app for
   verification for your own account. The consent screen will show an "unverified app" warning that you
   click through.
4. **Clients > Create client:** type **Desktop app**. Save the client JSON in the Keychain
   item `youtube-oauth-client` (account `agentdevlog`), the same item `yt youtube` uses. Run this with `-w` last, so
   `security` asks for the value, and paste the JSON as one line:

   ```
   security add-generic-password -U -s youtube-oauth-client -a agentdevlog -w
   ```

## 2. Sign in

```
just auth-youtube
```

A browser tab opens on Google's consent page. Pick the account that owns the channel (for a brand account,
pick the channel itself), allow read-only access to YouTube Analytics and your YouTube account, and wait for
"Signed in. You can close this tab." The command:

- catches Google's answer on a one-off `127.0.0.1` port (with PKCE and a state check),
- stores the refresh token in the login Keychain as `agent-devlog-scout` / `youtube-analytics` (never in a
  file, never printed),
- makes sure the reach job (`channel_reach_basic_a1`) exists and prints its id.

## 3. What a scout pass pulls

The `analytics` collector runs last in `just scout`, after the channel's uploads are synced:

- Per video, since the first upload: views, minutes watched, average view duration, average percentage
  viewed, subscribers gained and lost.
- For the newest 10 videos: the retention curve and views by traffic source (one call each per video; the
  API takes a single video per retention call).
- Every reach report not downloaded yet: impressions and click rate per video per day. A day's report
  arrives about 2 days later and Google keeps it 60 days, so run the scout at least every few weeks.

These calls use the Analytics and Reporting API quotas, not the Data API units shown in the pack header.

A pack line then reads like:

```
- Ep 1 · 900 views · ... · 4,000 impressions · 3.5% click rate · 30% viewed · 98% still watching at 0:30 · +12 subs · suggested 50%, browse 30%, search 13% · planned "..."
```

"Still watching at 0:30" is YouTube's audience watch ratio at that point of the video, so rewatches can push
it a little.

## Troubleshooting

- **Pack says "Analytics not connected":** the Keychain has no `youtube-oauth-client` item, or there's no sign-in in the
  Keychain. Do steps 1 and 2.
- **Pack says "Analytics failed: ... run just auth-youtube":** the sign-in expired or was revoked (an app
  left in Testing does this after about 7 days). Check step 1.3, then run `just auth-youtube` again.
- **"Google returned no refresh token":** Google gives one only on the first consent. Remove the app at
  myaccount.google.com/permissions and sign in again.
- **Sign out:** `security delete-generic-password -s agent-devlog-scout -a youtube-analytics`.
