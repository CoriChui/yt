# YouTube API Implementation Plan

> For agentic workers: use superpowers:executing-plans (inline). Steps use checkbox syntax. Test first in every task.

Goal: `yt youtube` reads and confirmed writes on the channel, and the per-video model-name exception in the packaging check.

Architecture: `tools/youtube/youtube.mjs` is a thin CLI. `lib/client.mjs` holds the secrets in a closure, refreshes the
access token once per run, sends every call with headers only and counts Data API units in `lib/quota.mjs`. `lib/login.mjs`
is the PKCE flow with an injectable opener and server. `lib/reads.mjs` and `lib/writes.mjs` build the calls and the text
they print; `lib/confirm.mjs` asks y/N on a TTY. Every function takes `fetch`, `secret`, `store` and `stdin` so tests
stub them.

Tech stack: node 22 (fetch, crypto, http), node:test. No new dependencies.

Spec: workspace/features/youtube-api/spec.md

## Global Constraints

- No network in tests, no live write ever. Secrets only in headers; tests assert they are absent from URLs and output.
- No `--yes` and no env override on writes; no TTY means refuse.
- Plain words, no em-dashes, never the runtime vendor word in any file.

---

### Task 1: Keychain store and quota ledger

Files: `tools/core/lib/keychain.mjs` (add `keychainStore`), `tools/youtube/lib/quota.mjs`; tests next to them.

- [ ] `keychainStore({service, account}, value, exec)` runs `security -i` with the add command on stdin, never argv;
  refuses a value with quotes, backslashes or whitespace.
- [ ] `quotaDay(date)` is the Pacific date; `addUnits(file, units, now)` resets on a new day, returns the total;
  `quotaWarning(total)` above 8,000.

### Task 2: client

Files: `tools/youtube/lib/client.mjs`, test.

- [ ] `youtubeClient({ fetch, secret, ledger, now })`: `token()` posts the refresh grant once per run; `invalid_grant`
  throws the login sentence; `data(method, path, params, init)` counts units from `UNITS`; `analytics(params)`,
  `reporting(path)`, `download(url)`. Errors carry the status and the start of the body with secrets cut out.

### Task 3: login

Files: `tools/youtube/lib/login.mjs`, test.

- [ ] `pkcePair()`, `authUrl(...)`, `runLogin({ secret, store, fetch, open, listen })`: state checked, code exchanged
  with the verifier, the refresh token stored; a reply without one is an error.

### Task 4: reads

Files: `tools/youtube/lib/reads.mjs`, test.

- [ ] whoami, stats (one video or the uploads list), retention (summary and curve), reach (traffic sources plus
  impressions and click rate from the reach reports when they exist), reports list / fetch / create (no duplicate).
- [ ] Each returns `{ lines, data }`; the CLI prints lines and writes data under `<output>/build/youtube/`.

### Task 5: writes

Files: `tools/youtube/lib/writes.mjs`, `tools/youtube/lib/confirm.mjs`, tests.

- [ ] `planTitle`, `planDescription`, `planThumbnail`, `planCaptions`, `planPrivacy` read the current state and return
  `{ lines, apply }` or throw. Text diff shows removed and added lines. videos.update sends the whole snippet or status
  back with only the one field changed. Title at most 100 characters, description at most 5,000 bytes, no `<` or `>`.
  Thumbnail png or jpeg, at most 2 MB. Privacy: refuse public and scheduled videos.
- [ ] `confirm({ stdin, stdout })` refuses a non-TTY and takes only "y" or "yes".

### Task 6: CLI and dispatch

Files: `tools/youtube/youtube.mjs`, `tools/yt/lib/dispatch.mjs`, test via spawn for usage and the non-TTY refusal.

### Task 7: packaging exception

Files: `schema/video.schema.json`, `tools/packaging/lib/check.mjs`, `tools/packaging/packaging.mjs`, `AGENTS.md`, test.

- [ ] `modelNameException(config)` gives the note or null; `checkPackaging` drops the vendor words for title,
  description, chapters and thumbnail text when it is set; the pinned question keeps them.

### Task 8: docs and self-check

Files: `docs/how-to/use-the-youtube-api.md`, `docs/how-to/measure-a-video.md`, `commands/after-publish.md`.

- [ ] Full `npm test`; grep the branch diff for the vendor words, em-dashes and secret-looking strings; one live whoami.
