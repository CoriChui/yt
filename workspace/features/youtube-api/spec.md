# Spec: the channel's YouTube access in yt

Status: approved by the owner on 2026-11-16 ("Build reads + writes", "Per-video exception"). The lead made the calls below.

## Intent

The channel's Google Cloud project, its three APIs (Data v3, Analytics v2, Reporting v1) and the Keychain items exist
(set up 2026-11-16). nes-rebuild has a small Python script for the login and `whoami`. yt gets the same access as a tool,
in node with no new dependencies, so the after-publish readings and the post-upload edits run from yt.

## Goals

1. `yt youtube login`: loopback OAuth with PKCE on 127.0.0.1 and a random port. The refresh token goes to the Keychain
   item `youtube-oauth-token` (account `agentdevlog`) through stdin, never argv.
2. Reads, run freely: `whoami`, `stats [<videoId>]`, `retention <videoId>`, `reach <videoId>`, `reports list`,
   `reports fetch <reportType|jobId>`, `reports create <reportType>` (lists jobs first, refuses a duplicate). Inside a
   video folder each read also writes a small JSON to `<output>/build/youtube/`.
3. Writes: `set-title`, `set-description`, `set-thumbnail`, `set-captions`, `set-privacy`, each on one video id. Each
   prints the exact change (old vs new lines for text; file, type and size for a thumbnail or captions) and then asks
   y/N on a TTY. No flag or env var skips the question; no TTY means refuse. `--preview` shows the change and sends
   nothing. A TTY can be faked (script, tmux, expect), so the yt guard denies the writes to agents everywhere; only
   `--preview` passes. After the yes the video is read again, and a change made since the preview stops the write. Never an upload. Privacy changes only a
   video that is private or unlisted now, only to the value the owner typed, and never a scheduled one.
4. Secrets: `youtube-oauth-client`, `youtube-oauth-token` (and `youtube-api-key`, unused for now) are read at call time,
   sent only as headers, never printed, logged or put in a URL. `invalid_grant` gives one sentence: run
   `yt youtube login` again (Testing mode logins last 7 days).
5. Quota: each Data API call adds its units (reads 1, captions.list 50, videos.update 50, thumbnails.set 50,
   captions.insert 400, captions.update 450) to a ledger at `~/Library/Caches/yt/youtube/quota.json`, keyed by the
   Pacific day the quota resets on. Above 8,000 of 10,000 a warning prints. Analytics and Reporting have their own quota
   and are not counted.
6. Per-video exception to the model/vendor-name rule: `video.json` may carry
   `"packaging": { "allowModelName": { "why": "<owner's words>", "date": "YYYY-MM-DD" } }`. With it, `yt packaging check`
   passes model and vendor names in the title, description (and its chapters) and thumbnail text, and prints one note
   naming the exception. The pinned question keeps the rule. Without it nothing changes. It is read from video.json only
   (the defaults never carry it). AGENTS.md's Disclosure bullet says this is the only way past the rule.
7. Docs: `docs/how-to/use-the-youtube-api.md`, and the after-publish docs point at the new reads.

## Not in scope

`videos.insert` (uploads), playlists, comments, tags, chapters check against the live video.

## Tests

Mocked fetch and Keychain everywhere; no network, no live write. One live read at the end, by hand: `yt youtube whoami`.
