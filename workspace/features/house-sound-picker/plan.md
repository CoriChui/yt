# House Sound Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `yt audio sfx house` lets the owner pick the channel's house sounds by kind from the licensed library, and `yt audio sfx house export <folder>` writes them as `<kind>-<n>.wav` with a `SOURCES.md` for outside projects (first user: nes-rebuild episode 1).

**Architecture:** `house.json` gains kinds (version 2) behind the same `readHouse` the studio uses. The studio's small token server parts move into one shared module that both pages use. A pure export module writes the files. A second page, built like the studio page, lists sounds per kind with Play, star and order.

**Tech Stack:** Node ESM, node:test, node:http, ffmpeg via `spawnSync`, Web Audio in the page. No new dependencies.

**Spec:** `workspace/features/house-sound-picker/spec.md` (owner approved 2026-11-13). Read it before any task.

## Global Constraints

- No new runtime dependencies. ffmpeg through `spawnSync`, as in `tools/audio/lib/sfx-picks.mjs`.
- The server listens on 127.0.0.1 only, with a random token path (`crypto.randomBytes(16).toString('hex')`), and stops after `audio.sfx.studio.idleMinutes` (60) with no request.
- Export refuses while OBS records, via `isRecording(config, root)` and the `RECORDING` sentence exported by `tools/audio/sfx.mjs`. The page does not refuse.
- Export never overwrites a file, refuses a folder holding any `<kind>-<n>.*` or `SOURCES.md`, refuses a folder inside a git repo, and makes a missing folder.
- Export files: 48 kHz wav, `<kind>-<n>.wav`, n from 1 with no gaps, in star order. A take is cut to its own span with the same deterministic ffmpeg flags `applyPicks` uses (`-map_metadata -1 -fflags +bitexact -flags:a +bitexact`).
- `SOURCES.md` line: `- <file> | <page url> | <licence> | <YYYY-MM-DD> | library <id> (<library file>)`; page url falls back to the licence url.
- `--max-len` on export never trims; it names the sounds longer than it.
- A sound whose licence text contains "subscription" (case-insensitive) is never starred and never exported.
- Kinds default: `tap, click, swish, whoosh, reveal, fail, impact, pop`; `audio.sfx.house.perKind` default 16.
- Text: plain words, no em-dashes, the vendor word never appears (commit hook enforces).
- Tests run with `npm test -- <file>`; full suite `npm test`. Fixture sounds from `ffFixture` or lavfi sine, never the real library.
- Each task ends with its tests and `npm test` green, then one commit (commits are pre-approved in this repo; no attribution lines).

## Review Focus

1. **An old flat `house.json`** (a list of id strings, as the studio writes today): the picker reads it as sounds with no kind and never drops one when it writes. Test in Task 1.
2. **A typed kind with spaces, capitals or path characters** ("UI Click", "../x"): it becomes a safe lower-case name before it reaches a file name or the house file. Tests in Tasks 1 and 3.
3. **A starred sound no longer in the index** (file removed, or its takes re-detected): export refuses and names it; the page shows it as missing in its kind and lets the owner unstar it. Tests in Tasks 3 and 4.
4. **An export that fails half way** (ffmpeg error on the third file): nothing in the target folder is overwritten, the files not yet linked are not left behind as parts, and the error names what was written. Test in Task 3.
5. **The same sound starred under two kinds**: allowed; it is exported once per kind under each name. Tests in Tasks 1 and 3.

---

### Task 1: House set with kinds, and the subscription rule

**Files:**
- Modify: `tools/audio/lib/sfx-library.mjs` (house helpers)
- Modify: `tools/audio/sfx-studio.mjs:420-427` (the `POST house` route uses `starHouse`)
- Modify: `tools/audio/lib/sfx.mjs` (`SFX_DEFAULTS.house`, deep merge in `sfxSettings`), `config/defaults.json`, `schema/video.schema.json`
- Test: `tools/audio/test/sfx-house.test.mjs` (new), `tools/audio/test/sfx-studio.test.mjs` (star route)

**Interfaces:**
- Produces, in `sfx-library.mjs`:
  - `HOUSE_VERSION = 2`
  - `normKind(word: string) -> string|null`: lower case, NFC, runs of anything outside `[\p{L}\p{N}]` become `-`, trimmed of `-`, at most 24 characters; null when empty.
  - `readHouseSet(libraryDir) -> { version: 2, sounds: { id: string, kind: string|null }[] }`: a missing file is empty; an old list of strings becomes sounds with `kind: null`; an unknown shape throws naming the file.
  - `writeHouseSet(libraryDir, set)` (atomic, as `writeJson`).
  - `readHouse(libraryDir) -> string[]`: unique ids in file order (unchanged for callers).
  - `starHouse(libraryDir, { id, kind = null, on }) -> set`: on adds `{id, kind}` at the end of that kind unless the same pair exists; off removes that pair only (with `kind` null removes every pair of that id). Never touches other pairs.
  - `moveHouse(libraryDir, { id, kind, by: -1|1 }) -> set`: swaps the pair with its neighbour of the same kind; a no-op at either end.
  - `isSubscription(entry) -> boolean`: `/subscription/i.test(entry.licence ?? '')`.
  - `writeHouse` is removed; its one caller (the studio) moves to `starHouse`.
- Produces, in `sfx.mjs`: `SFX_DEFAULTS.house = { perKind: 16, kinds: ['tap','click','swish','whoosh','reveal','fail','impact','pop'] }`, deep-merged by `sfxSettings`.

- [ ] **Step 1: Write the failing tests** in `sfx-house.test.mjs`:
  - 'an old flat house file reads as sounds with no kind and keeps every one': write `["a","b"]`; `readHouseSet` gives `{version:2,sounds:[{id:'a',kind:null},{id:'b',kind:null}]}`; `starHouse(..., {id:'c',kind:'tap',on:true})` then `readHouse` is `['a','b','c']`.
  - 'normKind makes safe names': `normKind('UI Click')` is `'ui-click'`, `normKind('../x')` is `'x'`, `normKind('Удар')` is `'удар'`, `normKind('  ')` is null.
  - 'one sound under two kinds, and unstarring one kind leaves the other': star `a` as `tap` and as `click`; unstar `a`/`tap`; set is `[{id:'a',kind:'click'}]`.
  - 'moveHouse swaps within a kind only': `tap: x,y` and `click: z` between them in file order; `moveHouse(y, tap, -1)` gives tap order `y,x`; `z` unchanged; moving the first up is a no-op.
  - 'a bad house file is named': `{"foo":1}` throws with `house.json` in the message.
  - `isSubscription({licence:'Epidemic Sound subscription'})` true; `'CC0 1.0'` false.
  - In `sfx-studio.test.mjs`, extend the server test: `POST house` keeps an existing `{id,kind:'tap'}` pair when another id is starred, and refuses an entry whose licence contains "subscription" with 400 and `subscription sounds never go in the house set`.
  - `sfxSettings({}).house` deep-equals the default above; `sfxSettings({audio:{sfx:{house:{perKind:4}}}}).house.kinds` is the default list.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/sfx-house.test.mjs tools/audio/test/sfx-studio.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the helpers, the studio route change, the setting (schema: `house` object, `perKind` integer 1..60, `kinds` array of strings, minItems 1), defaults in `config/defaults.json`.
- [ ] **Step 4: Run the files, then `npm test`.**
- [ ] **Step 5: Commit** `House set keeps a kind per sound; subscription sounds never join it`

### Task 2: One shared module for the local pages' server parts

**Files:**
- Create: `tools/audio/lib/sfx-server.mjs`
- Modify: `tools/audio/sfx-studio.mjs` (use it; delete the moved code)
- Test: `tools/audio/test/sfx-server.test.mjs` (new); `sfx-studio.test.mjs` must pass unchanged

**Interfaces:**
- Produces, in `sfx-server.mjs` (moved from `sfx-studio.mjs:34, 159-210` with the same behaviour):
  - `SOUND_TYPES` (the `TYPES` map), `send(res, code, type, body)`, `json(res, code, data)`, `notFound(res)`, `segmentsOf(reqUrl, token) -> string[]|null`, `readBody(req, limit = 1048576) -> Promise<any>`.
  - `startTokenServer({ port = 0, idleMinutes, handle: (req, res, segs, query) => Promise<void>, log }) -> Promise<{ url, port, token, close, closed }>`: 127.0.0.1, token from `crypto.randomBytes(16)`, the root redirect to `/<token>/`, idle stop, the 413/400 error answer the studio has today. The studio's `startStudio` keeps its own routes and calls this.

- [ ] **Step 1: Write the failing tests** in `sfx-server.test.mjs`: `segmentsOf` refuses a missing token, `%2F`, `..`, `.`, NUL and backslash (same cases the studio test sends raw today, moved here); `startTokenServer` binds `127.0.0.1`, answers 404 without the token, redirects `/` with the token to `/<token>/`, and stops after a tiny `idleMinutes`; a handler that throws `too big` answers 413.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/sfx-server.test.mjs`, expect failures (module missing).
- [ ] **Step 3: Implement** by moving the code; `sfx-studio.mjs` imports it and loses its copies. No behaviour change.
- [ ] **Step 4: Run** `npm test -- tools/audio/test/sfx-server.test.mjs tools/audio/test/sfx-studio.test.mjs`, then `npm test`.
- [ ] **Step 5: Commit** `The local sound pages share one token server`

### Task 3: House export

**Files:**
- Create: `tools/audio/lib/sfx-house-export.mjs`
- Modify: `tools/audio/sfx.mjs` (subcommand `house export <folder> [--kinds a,b] [--max-len S]`; usage line), `tools/audio/audio.mjs` (header line), `config/defaults.json` (`guard.heavyCommands` gains `"\\byt\\s+audio\\s+sfx\\s+house\\s+export\\b"`), `hooks/test/decide.test.mjs`
- Test: `tools/audio/test/sfx-house-export.test.mjs` (new)

**Interfaces:**
- Consumes: `readHouseSet`, `normKind`, `isSubscription` (Task 1); `loadIndex`, `sfxLibrary`; the `inGit` check in `sfx-picks.mjs:145-150` (export it as `inGitRepo(dir)` and use it from both).
- Produces: `exportHouse({ libraryDir, index, house, folder, kinds = null, maxLen = null, run = spawnSync, now = new Date() }) -> { files: { name, id, kind, durSec, overMax: boolean }[], sources: string }`. Throws a plain message, writing nothing, on: no starred sounds for the asked kinds (`nothing starred for <kinds>`), a kind asked that has no stars (`no house sounds of kind <k>`), a starred id missing from the index (`<kind>: <id> is no longer in the library; unstar it in yt audio sfx house`), a subscription sound (`<kind>: <name> is a subscription sound; the house set stays forever-licensed`), a sound with kind null (`<n> starred sounds have no kind yet; give them one in yt audio sfx house`, only when `kinds` is null), a folder inside git, a folder holding `<kind>-<n>.*` or `SOURCES.md`.
- Writing order: each file is made as `.<name>.part.wav` in the folder (ffmpeg for a take or a non-wav, `-ar 48000`; a 48 kHz wav whole file is copied), then `fs.linkSync` to its name (fails rather than replaces), then the part is removed; `SOURCES.md` last, with `flag: 'wx'`. On any failure, remove every remaining part file and throw with the names already linked.

- [ ] **Step 1: Write the failing tests:**
  - 'export writes kind-n wav files in star order with a SOURCES line each': temp library with three entries (one a take of a 6 s sine file, one an `.ogg`, one a 44.1 kHz `.wav`), house `tap: e2, e1`, `swish: e3`; result names `tap-1.wav` (e2), `tap-2.wav` (e1), `swish-1.wav`; every file probes as 48000 Hz wav; the take's length equals its span within 0.02 s; `SOURCES.md` has three lines matching the line format with `library <id>`.
  - '--kinds limits the export and numbering has no gaps': `kinds:['swish']` writes only `swish-1.wav`.
  - '--max-len names longer sounds and trims nothing': `maxLen: 0.2` marks the 6 s take `overMax: true` and its file is still its full span.
  - 'the same sound under two kinds is written once per kind'.
  - Refusals, each leaving the folder exactly as it was (list its entries before and after): a folder with `tap-1.ogg`; a folder with `SOURCES.md`; a folder inside a temp git repo (`.git` dir); a starred id missing from the index; a subscription entry; kind-null stars without `--kinds`.
  - 'a failure half way leaves no part files and overwrites nothing': `run` fails on the third call; the first two names exist, no `.part` file remains, the error names them.
  - CLI: `yt audio sfx house export` with no folder prints the usage; while recording it refuses with the recording sentence (spawned command with a recording state file, as `sfx-index-cli.test.mjs` does).
  - `decide.test.mjs`: `yt audio sfx house export /tmp/x` denied while recording; `yt audio sfx house` allowed.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/sfx-house-export.test.mjs hooks/test/decide.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the module and the subcommand. Output: one line per file `<name>  <durSec> s  <source>  <licence>` with `  longer than <S> s: the outside build cuts it` when over, then `Wrote <n> files and SOURCES.md to <folder>.`
- [ ] **Step 4: Run the files, then `npm test`.**
- [ ] **Step 5: Commit** `yt audio sfx house export writes the house set as numbered wav files with their licences`

### Task 4: The house picker page

**Files:**
- Create: `tools/audio/sfx-house.mjs` (server and command), `tools/audio/lib/sfx-house-page.mjs` (page)
- Modify: `tools/audio/sfx.mjs` (subcommand `house [--max-len S] [--fade S] [--port N]`), `tools/audio/audio.mjs` header, `docs/how-to/pick-sound-cues.md` (a "House sounds" section: picking, export, the nes-rebuild style use with `--max-len 0.9 --fade 0.1`)
- Test: `tools/audio/test/sfx-house-page.test.mjs` (new)

**Interfaces:**
- Consumes: Tasks 1 to 3; `rankAlternatives`, `loadIndex`, `wordsOf`; `startTokenServer`, `json`, `notFound`, `readBody`, `SOUND_TYPES`, `serveFile` (`tools/roughcut/review.mjs`).
- Produces:
  - `housePage({ kinds, perKind, maxLen, fade }) -> string`: one HTML document, inline CSS and script, light and dark by `prefers-color-scheme`, system fonts, relative URLs only.
  - `startHouse(ctx, { port, idleMinutes, maxLen = null, fade = null, log }) -> Promise<{ url, port, token, close, closed }>`.
  - Routes under `/<token>/`: `GET /` page; `GET sound/<id>` streams an offered entry's file; `GET kind?k=<kind>&q=<words>` JSON `{ kind, starred: Row[], others: Row[] }` where `starred` are that kind's house sounds in order (a missing id is a row with `missing: true`), `others` come from `rankAlternatives({ entries, house, current: null, query: q || k, limit: perKind })` minus the starred ones, and `Row = { id, name, source, licence, durSec, peakDb, region, subscription }`; `POST star {id, kind, on}` (kind through `normKind`; 400 for an unknown id or a subscription sound with the Task 1 message); `POST move {id, kind, by}`; `GET kinds` JSON: the setting's kinds plus any kind in the house file plus `null` shown as "no kind yet" when present.
  - Page behaviour: a tab per kind and a box to add a kind; a search box in each tab that reloads `others` with `q`; per row name, source, licence, length (`0.4 s`), level (`-12 dB`), Play, star (`aria-pressed`), and for starred rows up and down; a subscription row has no star and says `subscription: not for the house set`; a missing row says `no longer in the library` with an unstar button; the switch `Play as the build plays it` (on when `maxLen` is given) cuts playback at `maxLen` with a linear fade over the last `fade` seconds, and a longer row says `cut at <maxLen> s`; Play of a take plays its span only; one sound plays at a time.
  - `yt audio sfx house`: needs an index (`run yt audio sfx index first`); prints the URL and `Leave this running; it stops after <n> minutes with no use.`

- [ ] **Step 1: Write the failing tests** in `sfx-house-page.test.mjs`:
  - `housePage` compiles (`new vm.Script` on the extracted inline script), has one tab per default kind, the add-kind box, the switch checked when `maxLen` is given and not otherwise, no 32-hex token, no em-dash.
  - Server on a temp library and index (one entry with licence `Epidemic Sound subscription`): without token 404; `GET kind?k=tap` lists matching entries with the starred ones first in order; the subscription row has `subscription: true`; `POST star` on it answers 400; starring `e1` under `UI Click` stores kind `ui-click`; `POST move` reorders; a starred id removed from the index comes back with `missing: true`; `GET kinds` includes `ui-click`.
  - `yt audio sfx house` without an index prints `run yt audio sfx index first`.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/sfx-house-page.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the page, the server and the subcommand; reuse the studio page's audio playing approach (decode once, `AudioBufferSourceNode.start(when, offset, duration)` with a gain node for the fade).
- [ ] **Step 4: Run the file, then `npm test`.**
- [ ] **Step 5: Verify by hand:** start `yt audio sfx house --max-len 0.9 --fade 0.1` on the real library (it only reads; stars written during the check are removed again) and have the browser agent check tabs, Play, star, order, the switch and the subscription and missing rows. Do not run export on a real folder.
- [ ] **Step 6: Commit** `yt audio sfx house: pick the channel's house sounds by kind`
