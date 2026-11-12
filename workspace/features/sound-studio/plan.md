# Sound Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local page (`yt audio sfx studio`) that plays the cut's preview without its library cues, plays each cue itself so a swap is heard at once, offers alternatives from a licensed local library, files Freesound and Mixkit downloads, and saves picks that `yt audio sfx apply --write` writes into the cut.

**Architecture:** Pure library modules under `tools/audio/lib/` (index, regions, filing, picks, page maths), a small node:http server modelled on `tools/roughcut/review.mjs`, one HTML page with inline script, and new subcommands on the existing `yt audio sfx` command (`tools/audio/sfx.mjs`). The build keeps reading cues from `cut.json` `sfx`; only the cue folder's default moves out of the repo.

**Tech Stack:** Node (ESM, node:test, node:http), ffmpeg (volumedetect, silencedetect, trim), Web Audio in the page. No new dependencies.

**Spec:** `workspace/features/sound-studio/spec.md` (approved 2026-11-12). Read it before any task.

## Global Constraints

- No new runtime dependencies. ffmpeg through `spawnSync`, as in `tools/audio/lib/sfx.mjs`.
- No Freesound API and no key use. Freesound is reached only by a website search link and by reading one public sound page (`https://freesound.org/s/<id>/`) when filing.
- No model or ML of any kind over sound files. Search uses file and folder names only.
- No sound file is ever written inside a git repo. Cue folder default `~/Movies/yt/sfx/assets`; licence list stays at the repo's `assets/sfx/SOURCES.md`.
- `cut.json` is written only by `yt audio sfx apply --write`, and only its `sfx` key changes (written as `JSON.stringify(raw, null, 2) + '\n'`, like retime).
- Never write into raw folders, the library's `raw/` (except `raw/duplicates/` from filing), or anything in Downloads other than moving recognised Freesound and Mixkit files out of it. Nothing is deleted.
- The server listens on 127.0.0.1 only, with a random token path (`crypto.randomBytes(16).toString('hex')`), and stops after `audio.sfx.studio.idleMinutes` (60) with no request.
- Commands that run ffmpeg refuse while OBS records, via `isRecording(config, root)` from `hooks/lib/context.mjs`, with: `OBS is recording; this measures sound with ffmpeg and would make the recording stutter. Run it after yt rec stop.`
- Times shown and stored are timeline times (`fmtTimeline`, `parseTime` from `tools/roughcut/lib/timeline.mjs`).
- Cue rules unchanged: gain -60..0 (default -6), pitch -12..12, tail `audio.sfx.tailMs`, ceiling voice peak minus `audio.sfx.maxBelowVoiceDb` (12) via `limitCues`.
- Config defaults (all under `audio.sfx`): `dir` `~/Movies/yt/sfx/assets`, `sources` `assets/sfx/SOURCES.md` (relative to the foundation), `library` `~/Movies/yt/sfx`, `downloads` `~/Downloads`, `alternatives` 8, `studio.idleMinutes` 60, `studio.port` 0, `freesound.maxSec` 6.
- Playable formats offered: `.wav .mp3 .ogg .flac .m4a`. Anything else is listed as not offered.
- Text: plain words, no em-dashes, the vendor word never appears (commit hook enforces).
- Tests run with `npm test -- <file>`; the full suite with `npm test`. Fixture sounds come from `ffFixture` (`tools/core/test/ff-fixture.mjs`) or lavfi sine, never from the real library.
- Each task ends with its tests and `npm test` green, then one commit (commits are pre-approved in this repo; no attribution lines).

## Review Focus

1. **Two library sounds that would get the same promoted name** (same pack and file name under two sources, or two takes): the second gets a numbered name and nothing is overwritten. Test in Task 5.
2. **A library sound picked in the studio, then removed from the inbox before apply**: apply names the cue and its id, writes nothing at all. Test in Task 5.
3. **Picks made for one cut list applied to another** (`cut-b.json`, or the cut edited in between): apply refuses and says to open the studio again. Test in Task 5.
4. **File and folder names with spaces, commas, apostrophes and non-Latin letters** (Sonniss names, Downloads files): ids travel instead of paths, filing moves them intact, promoted names come out as safe lower-case names. Tests in Tasks 2, 3 and 5.
5. **A cue nudged before 0 or past the end of the cut, or a gain or pitch out of range in the picks file**: the server clamps, apply validates through `readSfx` and refuses with its message. Tests in Tasks 5 and 6.

---

### Task 1: The cue folder moves out of the repo; the licence list stays

**Files:**
- Modify: `tools/audio/lib/sfx.mjs` (defaults, `sfxDir`, new `sfxSources`, messages that say `assets/sfx/SOURCES.md`)
- Modify: `tools/audio/sfx.mjs` (`listing` reads the sources file from `sfxSources`)
- Modify: `config/defaults.json` (`audio.sfx`), `schema/video.schema.json` (`audio.sfx` properties)
- Modify: `assets/sfx/SOURCES.md` (header text; "To fetch" section replaced by one line saying those packs are in the library)
- Test: `tools/audio/test/sfx.test.mjs`, `tools/audio/test/sfx-sources.test.mjs`, `tools/audio/test/audio.test.mjs`

**Interfaces:**
- Produces: `SFX_DEFAULTS` = `{ dir: '~/Movies/yt/sfx/assets', sources: 'assets/sfx/SOURCES.md', library: '~/Movies/yt/sfx', downloads: '~/Downloads', alternatives: 8, studio: { idleMinutes: 60, port: 0 }, freesound: { maxSec: 6 }, maxBelowVoiceDb: 12, tailMs: 150 }`; `sfxSettings(config)` deep-merges `studio` and `freesound`; `sfxDir(config) -> string` (absolute); `sfxSources(config) -> string` (absolute, relative paths resolved against `FOUNDATION_ROOT`); `sfxLibrary(config) -> string` (absolute, `expandHome`).

- [ ] **Step 1: Write the failing tests**
  - `sfx.test.mjs` 'sfxSettings: defaults, and the config keys win': expected defaults are the object above; `sfxSettings({ audio: { sfx: { studio: { port: 5 } } } }).studio` deep-equals `{ idleMinutes: 60, port: 5 }`.
  - New 'the cue folder is outside the repo and the licence list inside': `sfxDir({})` equals `path.join(os.homedir(), 'Movies/yt/sfx/assets')`; `sfxSources({})` equals `path.join(FOUNDATION_ROOT, 'assets/sfx/SOURCES.md')`; `sfxDir({})` does not start with `FOUNDATION_ROOT`.
  - `sfx-sources.test.mjs` 'the shipped library': replace with 'the repo holds the licence list and no sound file': `fs.readdirSync(path.join(FOUNDATION_ROOT, 'assets', 'sfx'))` contains no name matching `/\.(wav|mp3|ogg|flac|aif|aiff|m4a)$/i`, and every parsed line in `SOURCES.md` has an http URL, a licence and a `YYYY-MM-DD` date (an empty list passes).
  - `audio.test.mjs` 'sfx list names a file with no SOURCES line': config gains `sources: join(lib, 'SOURCES.md')`; same assertions.
- [ ] **Step 2: Run them, expect failures** `npm test -- tools/audio/test/sfx.test.mjs tools/audio/test/sfx-sources.test.mjs tools/audio/test/audio.test.mjs` (defaults differ, `sfxSources` undefined).
- [ ] **Step 3: Implement** the settings and the three path helpers; `listing(config)` uses `sfxSources(config)` and says `no SOURCES.md at <path>` when missing; `readSfx`'s and `limitedSfx`'s messages name `sfxSources(config)` instead of the fixed text. Add the schema properties (`sources`, `library`, `downloads` strings minLength 1; `alternatives` integer 1..30; `studio` object `idleMinutes` 1..600, `port` integer 0..65535; `freesound` object `maxSec` 0.5..60). Defaults in `config/defaults.json` match `SFX_DEFAULTS`.
- [ ] **Step 4: Run the three files, then `npm test`.** All pass.
- [ ] **Step 5: Commit** `Cue sounds live outside the repo; the licence list stays in it`

### Task 2: The library index, words, regions, house set, `index` and `find`

**Files:**
- Create: `tools/audio/lib/sfx-library.mjs`, `tools/audio/lib/sfx-regions.mjs`
- Modify: `tools/audio/sfx.mjs` (subcommands `index`, `find`; usage line), `tools/audio/audio.mjs` (header comment line and `USAGE`)
- Test: `tools/audio/test/sfx-library.test.mjs`

**Interfaces:**
- Consumes: `sfxLibrary`, `sfxSettings` (Task 1); `peakDb` (`tools/audio/lib/sfx.mjs`); `fileSeconds` (`tools/roughcut/lib/music.mjs`).
- Produces (all in `sfx-library.mjs` unless noted):
  - `PLAYABLE = /\.(wav|mp3|ogg|flac|m4a)$/i`
  - `wordsOf(relPath: string) -> string[]`: lower case, split on `/ - _ . ,` spaces and camelCase, drop numbers-only parts, drop stop words `['wav','mp3','ogg','flac','m4a','mixkit','esm','sfx','the','and','of','a']`, unique, in order.
  - `entryId(relPath: string, region?: {start:number,end:number}) -> string`: first 12 hex of sha1 of `relPath` plus `@start-end` (3 decimals) when there is a region.
  - `readManifest(libraryDir) -> Map<relPath, record>` (reads `inbox/manifest.json`; missing file is an empty map).
  - `buildIndex({ libraryDir, measure = (file) => ({ durSec, peakDb }), regionsOf = detectRegions, previous = null }) -> { entries: Entry[], notOffered: {file, why}[] }` where `Entry = { id, file, source, pack, licence, licenceUrl, pageUrl, proof, durSec, peakDb, words, region|null, size, mtimeMs }`. Unchanged files (same size and mtime as in `previous`) reuse measurements and regions.
  - `writeIndex(libraryDir, index)`, `loadIndex(libraryDir) -> index|null` (`index.json` beside `inbox/`).
  - `readHouse(libraryDir) -> string[]`, `writeHouse(libraryDir, ids)` (`house.json`).
  - `rankAlternatives({ entries, house, current: Entry|null, query?: string, limit }) -> Entry[]`: house entries sharing a word first, then by shared-word count desc, then by `|durSec - current.durSec|` asc; with `query`, words come from the query instead of `current`. The current entry is never in the list.
  - `sfx-regions.mjs`: `parseSilence(stderr: string, durSec: number, { minTakeSec = 0.08 }) -> {start,end}[]` (takes between `silence_end` and next `silence_start`); `detectRegions(file, { run = spawnSync, noiseDb = -45, minSilenceSec = 0.25, minFileSec = 4 }) -> {start,end}[]` returns `[]` for files shorter than `minFileSec` or with fewer than 2 takes.

- [ ] **Step 1: Write the failing tests** in `sfx-library.test.mjs`:
  - `wordsOf('sonniss-gdc2026/Epic Stock Media - HD Lock And Mechanism/MECHLtch_Click Deep Mechanism Latch Button 02_ESM_HDLM.wav')` includes `click`, `deep`, `mechanism`, `latch`, `button`, `lock` and not `02`, `esm`, `wav`.
  - `entryId('a/b.wav')` is stable across calls; `entryId('a/b.wav', {start:0,end:1})` differs from it.
  - `parseSilence` on a captured stderr string with two silences in a 6 s file gives three takes; a take shorter than 0.08 s is dropped.
  - `buildIndex` on a temp library: `inbox/kenney/click.wav` (lavfi sine 0.2 s), `inbox/mixkit/mixkit-pop-2358.wav` (sine), `inbox/odd/no-record.wav` (no manifest record), a manifest record for `inbox/gone/missing.wav`, `inbox/kenney/readme.aif` with a record; `measure` and `regionsOf` faked. Expect 2 entries, and `notOffered` naming `odd/no-record.wav` ("no licence record"), `gone/missing.wav` ("file missing") and `kenney/readme.aif` ("not a playable format").
  - A faked `regionsOf` returning two takes for one file yields two entries with different ids and the same `file`.
  - `buildIndex` with `previous` and an unchanged file does not call `measure` for it (counting fake).
  - A file name with spaces, a comma and an apostrophe (`inbox/sonniss/magic, gesture's take.wav`) is indexed with its exact `file`.
  - `rankAlternatives`: house entry sharing a word comes first; the current entry is excluded; `limit` is honoured; query `"soft click"` ranks an entry with both words above one with one.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/sfx-library.test.mjs`, expect failures (modules missing).
- [ ] **Step 3: Implement** both modules, then the subcommands in `sfx.mjs`:
  - `yt audio sfx index`: refuses while recording; builds with the previous index, writes it, prints `<n> sounds offered (<sources summary>)` and one line per not-offered file.
  - `yt audio sfx find <words...> [--limit N]`: needs an index (else `run yt audio sfx index first`); prints up to N (default `alternatives`) lines `id  durSec s  source  licence  file`. (Task 3 adds the Freesound link line.)
- [ ] **Step 4: Run the file, then `npm test`.**
- [ ] **Step 5: Commit** `yt audio sfx index and find: a searchable library of licensed sounds`

### Task 3: Filing Freesound and Mixkit downloads, and the Freesound search link

**Files:**
- Create: `tools/audio/lib/sfx-inbox.mjs`
- Modify: `tools/audio/sfx.mjs` (subcommand `inbox`; the `Freesound:` line in `find`)
- Test: `tools/audio/test/sfx-inbox.test.mjs`

**Interfaces:**
- Consumes: `readManifest`, `buildIndex`, `writeIndex`, `loadIndex` (Task 2); `sfxSettings`, `sfxLibrary` (Task 1).
- Produces:
  - `classifyDownload(name: string) -> {source:'freesound', id:string, user:string, title:string} | {source:'mixkit', id:string} | null`. Freesound: `/^(\d+)__([^_].*?)__(.+)\.(wav|mp3|ogg|flac|aiff?|m4a)$/i`. Mixkit: `/^mixkit-.+-(\d+)(?: \(\d+\))?\.(wav|mp3)$/i`.
  - `freesoundSearchUrl(words: string, maxSec: number) -> string`: `https://freesound.org/search/?q=<encoded words>` plus the CC0 licence filter and a duration filter `[0 TO maxSec]` in the site's current query syntax (the builder checks the live site once and pins the format in the test).
  - `freesoundLicence(html: string) -> 'CC0 1.0' | 'other' | null` (null when the page has no recognisable licence).
  - `fileDownloads({ downloads, libraryDir, readPage = async (url) => string, now = new Date() }) -> Promise<{ filed: {from, to, record}[], left: {file, why}[], duplicates: {from, to}[] }>`: Freesound to `inbox/freesound/`, Mixkit to `inbox/mixkit/`, an exact byte copy of an already filed file (or of a file filed in the same run) to `raw/duplicates/`; manifest records appended (Freesound: `page_url` `https://freesound.org/s/<id>/`, `licence` `CC0 1.0`, `licence_url` `https://creativecommons.org/publicdomain/zero/1.0/`, `author` user, `fetched` date; Mixkit: as the existing Mixkit records, `licence` `Mixkit Sound Effects Free License`, `licence_url` `https://mixkit.co/license/#sfxFree`, `mixkit_id`). A name that already exists in the target with different bytes gets ` (2)` before the extension. Other files are not touched and not listed.

- [ ] **Step 1: Write the failing tests:**
  - `classifyDownload('531947__eminyildirim__ui-click.wav')` gives freesound id `531947`, user `eminyildirim`; `classifyDownload('mixkit-soft-click-1124 (1).wav')` gives mixkit id `1124`; `classifyDownload('2026-07-05.mp3')` is null.
  - `freesoundSearchUrl('soft click', 6)` starts with `https://freesound.org/search/?q=soft+click` (or `%20`, pinned by the builder) and contains the CC0 and duration filters.
  - `freesoundLicence` on small HTML snippets: one naming "Creative Commons 0" gives `CC0 1.0`, one naming "Attribution 4.0" gives `other`, an empty page gives null.
  - `fileDownloads` on a temp Downloads with: a CC0 Freesound file, a CC BY Freesound file, a Freesound file whose page read throws, a Mixkit file and its ` (1)` byte copy, `voice note.ogg`, and a Mixkit name already in the inbox with other bytes. Expect: CC0 and Mixkit filed with the records above; the copy in `raw/duplicates/`; the CC BY file left with why `licence is not CC0`; the throwing one left with why `could not read the Freesound page`; `voice note.ogg` untouched and not in `left`; the clashing Mixkit file filed as `name (2).wav`; manifest grows by exactly 3.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/sfx-inbox.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the module and `yt audio sfx inbox`: refuses while recording; real `readPage` is `fetch(url, { headers: { 'user-agent': 'yt-sfx-inbox (local tool)' } })` text; after filing, re-index (Task 2) and print filed, left with reasons, duplicates. Add the `Freesound: <link>` line to `find`.
- [ ] **Step 4: Run the file, then `npm test`.**
- [ ] **Step 5: Commit** `yt audio sfx inbox files Freesound and Mixkit downloads with their licence`

### Task 4: The cue-free preview

**Files:**
- Modify: `tools/roughcut/preview.mjs` (`preview()` option)
- Test: `tools/roughcut/test/preview-sfx.test.mjs` (extend the existing preview cue test)

**Interfaces:**
- Produces: `preview(ctx, { ..., libraryCues = true })`. With `libraryCues: false`, the cue bed is built from `{ ...cut, sfx: cut.sfx.filter((c) => c.meme !== undefined) }`; everything else (voice, music, meme cues, stamp) is unchanged. The studio passes `out: <output>/preview/<cut basename>-nocues.mp4`.

- [ ] **Step 1: Write the failing test** 'the cue-free preview keeps meme sounds, voice and music and drops library cues': a cut with one library cue (loud sine) and one meme cue (different frequency) at known times; build with `libraryCues: false`; measure with ffmpeg `astats` or `volumedetect` over a 0.2 s window at each cue: the library cue window is near silence (below -50 dB) and the meme window is not; the returned `sfx` count is 1. With the default, both windows have sound.
- [ ] **Step 2: Run** `npm test -- tools/roughcut/test/preview-sfx.test.mjs`, expect failure (option ignored).
- [ ] **Step 3: Implement** the option in `preview()` (one filtered cut passed to `sfxBed`; the sfx bed file name gets a `-nocues` suffix so both beds cache side by side).
- [ ] **Step 4: Run the file, then `npm test`.**
- [ ] **Step 5: Commit** `preview can leave out library cues and keep meme sounds`

### Task 5: Picks, `apply` and `apply --write`

**Files:**
- Create: `tools/audio/lib/sfx-picks.mjs`
- Modify: `tools/audio/sfx.mjs` (subcommand `apply [cut.json] [--write]`)
- Test: `tools/audio/test/sfx-picks.test.mjs`

**Interfaces:**
- Consumes: `loadIndex` (Task 2); `readSfx`, `sfxDir`, `sfxSources` (Task 1); `cutStampOf` (`tools/roughcut/lib/stamp.mjs`); `parseSources` (`tools/audio/sfx.mjs`); `fmtTimeline`, `parseTime`.
- Produces:
  - Picks file `<output>/audio/sfx-picks.json`: `{ cut: <absolute cut path>, stamp: <cutStampOf at studio start>, base: <cut.sfx as raw JSON>, proposed: ProposedCue[], updated: ISO }` where `ProposedCue = { at: number (timeline seconds), gain: number, pitch: number, file?: string (bare name in the cue folder), id?: string (library entry), meme?: string }`; exactly one of `file`/`id`, `meme` cues carry their `file` and stay as they were.
  - `picksPath(config) -> string`, `readPicks(config) -> Picks|null`, `writePicks(config, picks)` (atomic: temp file then rename).
  - `diffPicks(base, proposed, { entryOf }) -> string[]`: lines in timeline time, e.g. `0:07.5 tick_001.ogg to kenney-ui-audio-click3.ogg, gain -9 to -12 dB`, `1:12.0 added: <name>`, `2:03.4 removed: <name>`; cues matched by index in `base`, extra ones are added.
  - `promoteName(entry, taken: Set<string>) -> string`: `<source>-<pack>-<file stem>[-take<N>]<ext>` (`.wav` for a region), lower case, characters outside `[a-z0-9.-]` become `-`, runs of `-` collapsed, at most 80 characters before the extension; if `taken` has it, add `-2`, `-3`...
  - `applyPicks({ config, root, cutFile, raw, picks, index, write = false, run = spawnSync, now = new Date() }) -> { lines: string[], copies: {id, name, licence}[] }`; throws with a plain message on: a different cut file (`these picks are for <file>`), a changed stamp (`the cut changed since the studio opened; open the studio again`), a missing library entry or file (`cue at <time> uses <id>, which is no longer in the library`), or a `readSfx` problem on the result. With `write`, in this order: copies (regions cut with `ffmpeg -ss start -to end -ar 48000`), `SOURCES.md` lines appended under `## In the library` as `- <name> | <pageUrl> | <licence> | <YYYY-MM-DD>`, then `cut.json` with only `sfx` replaced. Nothing is written when any check fails.

- [ ] **Step 1: Write the failing tests:**
  - `promoteName` for a Sonniss entry with commas, spaces and an apostrophe gives a name matching `/^[a-z0-9.-]+$/`; a region gives `-take2.wav`; a taken name gets `-2`.
  - `diffPicks` gives the three line kinds above, with times through `fmtTimeline`.
  - `applyPicks` without `write` returns lines and copies and changes no file (check mtimes of cut, SOURCES and cue folder).
  - With `write` in a temp setup (config `audio.sfx.dir`, `sources` and `library` pointing into the temp folder): the cue folder gains the promoted files, `SOURCES.md` gains one line per copy and `parseSources` reads them, `cut.json` changed only in `sfx` (all other keys deep-equal), the result passes `readCut`.
  - Two picked entries that would share a name get distinct names; an existing different file is never overwritten.
  - Refusals, each leaving every file unchanged: picks for another cut file; a changed stamp; an id missing from the index; a proposed cue at -1 s or past the cut's end; gain 5.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/sfx-picks.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the module and `yt audio sfx apply [cut.json] [--write]`: no picks file says `no picks yet: open yt audio sfx studio`; prints the lines and `New sounds: <name> (<licence>)`; without `--write` ends with `Nothing written. Run again with --write to apply.`; `--write` refuses while recording, then prints `Written. Next: yt build. The new SOURCES.md lines go in the next foundation commit.`
- [ ] **Step 4: Run the file, then `npm test`.**
- [ ] **Step 5: Commit** `yt audio sfx apply shows the picks by timeline time and writes them on --write`

### Task 6: The studio server and page

**Files:**
- Create: `tools/audio/lib/sfx-studio-math.mjs`, `tools/audio/lib/sfx-studio-page.mjs`, `tools/audio/sfx-studio.mjs`
- Modify: `tools/audio/sfx.mjs` (subcommand `studio [cut.json] [--port N]`)
- Test: `tools/audio/test/sfx-studio.test.mjs`

**Interfaces:**
- Consumes: `findPreview`-style stamp check (`checkStamp`, `cutStampOf`), `preview()` with `libraryCues:false` (Task 4), `loadIndex`, `rankAlternatives`, `readHouse`, `writeHouse` (Task 2), `fileDownloads`, `freesoundSearchUrl` (Task 3), `readPicks`, `writePicks` (Task 5), `readCut`, `timelineStarts`, `peakDb`, `cueCeilingDb`, `sfxSettings`.
- Produces:
  - `sfx-studio-math.mjs` (plain functions with no imports, so the page can embed them with `Function.prototype.toString`): `previewTimeOf(t, beats)` where `beats = [{ tlStart, pStart }]` (the same rule as `toPreviewTime`); `limitedGainDb(peakDb, gainDb, ceilingDb)` returns `{ gain, turnedDownDb }` (no change when `ceilingDb` is null).
  - `studioPage({ title, cutName, beats, cues, voicePeak, ceilingDb, tailMs, frameSec, alternatives, freesoundMaxSec }) -> string` (one HTML document, inline CSS and script, light and dark by `prefers-color-scheme`).
  - `startStudio(ctx, { cutFile, port = 0, idleMinutes, previewFile = null, recording = () => isRecording(...), readPage, log }) -> Promise<{ url, port, token, close }>`; binds `127.0.0.1`.
  - Routes, all under `/<token>/`: `GET /` page; `GET preview.mp4` (Range requests, like review's `serveFile`); `GET sound/<id>` streams an index entry's file (the whole file; regions are played by offset in the page); `GET cue/<name>` streams a cue-folder file named in the cut (bare name only); `GET alternatives?id=<id>&q=<words>` JSON list of `{ id, name, source, licence, durSec, peakDb, region, house }`; `POST picks` body `{ proposed }`, clamps `at` to `[0, total]`, `gain` to `[-60, 0]`, `pitch` to `[-12, 12]`, writes the picks file, answers `{ ok, changes }`; `POST house` body `{ id, on }`; `POST inbox` runs `fileDownloads` then re-indexes, answers its result, refuses while recording (409 with the recording sentence); `GET freesound?q=<words>` answers `{ url }`. Any other path, a path segment containing `/` or `..`, or a missing token: 404.
- Page behaviour (from the spec, "The page"): player with the cue-free preview; the sound lane (ruler in timeline time, markers, playhead, meme markers greyed and not clickable); Web Audio scheduling at `previewTimeOf`, gain after `limitedGainDb`, `playbackRate = 2 ** (pitch / 12)`, a linear fade over the last `tailMs`; reschedule on seek, pause and every change; the panel (current sound with play, gain -30..0 step 1, pitch -12..12 step 1, nudge one frame back and forward, "Set to playhead", Remove, alternatives list with play, Use and a star, search box, Search Freesound opening the link in a new tab, Check Downloads); "Add cue at playhead"; keys Space, Left, Right, Escape; status line `<n> changes not applied. Run: yt audio sfx apply` (n from the server's answer); a pitched cue shows `pitch: length differs slightly in the build`; a turned-down cue shows `turned down <x> dB to stay under the voice`; with no voice the lane heading says `no voice yet: levels are not checked`.
- `yt audio sfx studio`: refuses while recording; needs an index; checks the cut's preview stamp (as `findPreview` in review: a stale or missing preview says to run `yt build`); makes the cue-free copy, in the focus flavour (`useFocus: true`) when the stamped preview found is the `-focus.mp4` one; measures the voice peak once (`voice.file`) when there is a voice; seeds the picks file from the cut when none exists for this cut and stamp (keeps an existing one for the same cut and stamp); prints the URL and `Leave this running; it stops after <n> minutes with no use.`

- [ ] **Step 1: Write the failing tests:**
  - `previewTimeOf` equals `toPreviewTime` on a cut with a beat at speed 2 for 20 sample times.
  - `limitedGainDb(-3, -6, -15)` gives gain -12 and `turnedDownDb` 6; with ceiling null the gain is unchanged.
  - `studioPage(...)` contains the lane, one marker per cue with its `fmtTimeline` time, meme markers with `aria-disabled="true"`, the embedded `previewTimeOf` source, no `freesound.org/apiv2`, and no 32-hex token (the page uses relative URLs only).
  - Server (started with a fixture `previewFile`, a temp library and index, `recording` faked): `GET /` without the token is 404; with it 200 and HTML; the listening address is `127.0.0.1`; `GET sound/<unknown>` 404; `GET cue/..%2Fcut.json` 404; `GET sound/<id>` streams the file bytes; `POST picks` with `at: -3, gain: 4` stores `at: 0, gain: 0`; `POST inbox` with `recording` true answers 409 with the recording sentence; `GET freesound?q=soft click` returns the Task 3 link; after `idleMinutes` set to a tiny fraction the server stops (or test `close()` cleans up).
  - `yt audio sfx studio` refuses while recording (spawned command with a recording state file, as other tool tests do).
- [ ] **Step 2: Run** `npm test -- tools/audio/test/sfx-studio.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the three modules and the subcommand. Manual check once with the agent's browser on a sample cut is part of Task 7's verification, not this task's tests.
- [ ] **Step 4: Run the file, then `npm test`.**
- [ ] **Step 5: Commit** `yt audio sfx studio: hear cues over the preview and swap them on the spot`

### Task 7: Guard, doctor and docs

**Files:**
- Modify: `config/defaults.json` (`guard.heavyCommands`), `hooks/test/decide.test.mjs`
- Modify: `tools/doctor/lib/checks.mjs`, `tools/doctor/doctor.mjs`, `tools/doctor/test/checks.test.mjs`
- Create: `docs/how-to/pick-sound-cues.md`
- Modify: `docs/how-to/add-sound-cues.md`, `assets/sfx/SOURCES.md` (if Task 1 left anything), `tools/audio/audio.mjs` header (the `yt audio sfx` usage lines for `--help`)

**Interfaces:**
- Produces: heavy command pattern `"\\byt\\s+audio\\s+sfx\\s+(?:index|inbox|studio)\\b"` and `"\\byt\\s+audio\\s+sfx\\s+apply\\b.*--write\\b"`; `checkSfxLibrary(config, { exists, sourcesText, cueFiles }) -> check` (warn when the library folder, `index.json` or the cue folder is missing, naming the fix `yt audio sfx index`; warn when a `SOURCES.md` line names a file the cue folder lacks, saying the sound can be fetched again from its URL; ok otherwise; it never reads the Keychain).

- [ ] **Step 1: Write the failing tests:**
  - `decide.test.mjs` new 'the sound studio's heavy steps wait until the recording stops': `yt audio sfx index`, `yt audio sfx inbox`, `yt audio sfx studio`, `yt audio sfx apply --write` are denied while recording and allowed otherwise; `yt audio sfx find soft click`, `yt audio sfx apply`, `yt audio sfx list` are allowed while recording.
  - `checks.test.mjs`: `checkSfxLibrary` warns for a missing index with the fix text; warns naming `click.wav` when `SOURCES.md` lists it and the cue folder lacks it; passes when everything exists and matches.
- [ ] **Step 2: Run** `npm test -- hooks/test/decide.test.mjs tools/doctor/test/checks.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the patterns, the check (wired in `doctor.mjs` beside the other config checks) and the docs. `pick-sound-cues.md`: when to use the studio (after the voice), the commands in order (`inbox`, `index`, `studio`, `apply`, `apply --write`, `yt build`), what the page shows, Freesound through the browser (CC0 only, why no API), where files live, what goes in git. `add-sound-cues.md` points to it and names the new cue folder.
- [ ] **Step 4: Run the files, then `npm test`.**
- [ ] **Step 5: Verify by hand**, before the commit: `yt audio sfx index` on the real library (expect about 669 sounds offered, Sonniss split into takes), `yt audio sfx find soft click`, and the studio on a sample video folder of the owner's choosing (never the repo's `sample/`), opened by the browser agent: one swap heard, picks saved, `apply` lines printed. `--write` is not run without the owner's yes.
- [ ] **Step 6: Commit** `Sound studio: recording guard, doctor check and how-to`
