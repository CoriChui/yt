# Music Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A music library of Epidemic tracks converted to 48 kHz, a music lane in the sound studio with picks and `yt audio music apply`, one ducking envelope from the voice's word times shared by the preview, the studio and Resolve, one Resolve clip per music cue, and the `/yt:music` command that proposes candidates for the owner to pick.

**Architecture:** A music library beside the sound library (`tools/audio/lib/music-library.mjs`, reusing the sound library's record checks). One pure envelope module (`tools/audio/lib/music-duck.mjs`, no imports) that the build, the preview, the FCPXML writer and the studio page all use. `tools/roughcut/lib/music.mjs` keeps placing cues and swaps `afade` for the envelope. The FCPXML writer hangs one clip per cue the way it hangs sound cues. The studio gets a second lane and a second picks file; `yt audio music apply` mirrors `yt audio sfx apply`. A new `yt audio music` command holds `add`, `inbox`, `index`, `find`, `spots` and `apply`.

**Tech Stack:** Node ESM, node:test, node:http, ffmpeg via `spawnSync`, Web Audio in the page, Lua in Resolve for the probe. No new dependencies.

**Spec:** `workspace/features/music/spec.md` (draft, needs the owner's approval). Read it before any task.

## Global Constraints

- No new runtime dependencies. ffmpeg through `spawnSync`, as in `tools/audio/lib/sfx.mjs`.
- No music file in a git repo. Library default `~/Movies/yt/music`; licence list `assets/music/SOURCES.md` in the foundation.
- Nothing in `inbox/` is ever changed or deleted after filing. `ready/` files are written once, never overwritten. Downloads: only recognised `ES_` files of `audio.music.minSec` or more are moved out.
- Ready files: 48 kHz, stereo, `pcm_s24le`, sample peak at or under `audio.music.peakDb` (-1 dBFS), measured after conversion. Never turned up.
- `cut.json` is written only by `yt audio music apply --write`, and only its `music` key and new `media` keys change (`JSON.stringify(raw, null, 2) + '\n'`, temp file then rename). An existing media key is never changed.
- Commands that run ffmpeg refuse while OBS records (`isRecording(config, root)`, the `RECORDING` sentence from `tools/audio/sfx.mjs`): `music add`, `music inbox`, `music index`, `cut probe-music`. They join `guard.heavyCommands`.
- The studio keeps its rules: 127.0.0.1 only, random token path, idle stop, ids not paths in requests.
- Times shown are timeline times (`fmtTimeline`). Cue placement stays in beats.
- One envelope: every place that applies fades or ducking calls `musicEnvelope` from `music-duck.mjs`. No second implementation of the shape anywhere.
- No agent picks a track. Nothing in this plan writes a track into `cut.json` except `apply --write`.
- The Epidemic MCP's voiceover tools are never called, named in a command file as a step, or wrapped.
- Text: plain words, no em-dashes, the vendor word never appears (commit hook enforces).
- Tests run with `npm test -- <file>`; the full suite with `npm test`. Fixture sounds from `ffFixture` (`tools/core/test/ff-fixture.mjs`) or lavfi sine, never the real library.
- Each task ends with its tests and `npm test` green, then one commit (commits are pre-approved in this repo; no attribution lines).

## Review Focus

1. **A download that peaks above 0 dBFS, in 32-bit float at 96 kHz**: the ready file's measured sample peak is at or under -1 dBFS, `trim_db` matches, and a quiet file is never turned up. Test in Task 1.
2. **One envelope, three players**: the level the ffmpeg chain renders at a time equals `dbAt(points, t)` within 0.5 dB, and the FCPXML keyframes are exactly the points. Tests in Tasks 2, 3 and 4.
3. **Music under the voice without the ask**: a cue without `underVoice` is at `floorDb` under speech in the render, and lint names it. Tests in Tasks 2 and 3.
4. **Apply on a changed cut or a changed media map**: refuses and writes nothing; an existing media key pointing elsewhere is never rewritten. Test in Task 5.
5. **Two cues that overlap**: two lanes in the FCPXML, two bars on the page, both heard. Tests in Tasks 4 and 6.
6. **Subscription music reaching a house set or export**: impossible from the music library. Test in Task 1.

---

### Task 1: The music library: settings, `add`, `inbox`, `index`, `find`

**Files:**
- Create: `tools/audio/lib/music-library.mjs`, `tools/audio/music.mjs`
- Modify: `tools/audio/audio.mjs` (`music` in `COMMANDS`, header and `USAGE`), `tools/audio/sfx.mjs` (`add --kind music` refuses and points to `yt audio music add`), `tools/audio/lib/sfx-inbox.mjs` (leaves `ES_` files of `minSec` or more), `tools/audio/lib/sfx-library.mjs` (`rankAlternatives` callers skip `pack === 'epidemic-music'`)
- Modify: `config/defaults.json` (`audio.music`), `schema/video.schema.json`
- Create: `assets/music/SOURCES.md` (header text and an empty "## In the library")
- Test: `tools/audio/test/music-library.test.mjs`, `tools/audio/test/sfx-inbox.test.mjs`, `tools/audio/test/sfx-add.test.mjs`

**Interfaces:**
- Consumes: `readManifest`, `licenceProblem`, `sourceFields`, `wordsOf`, `entryId`, `PLAYABLE`, `isSubscription` (`sfx-library.mjs`); `EPIDEMIC_LICENCE`, `EPIDEMIC_LICENCE_URL`, `freeName`, `sameBytes`, `classifyDownload` (`sfx-inbox.mjs`); `peakDb` (`sfx.mjs`); `fileSeconds` (`roughcut/lib/music.mjs`); `parseLoudnorm` (`audio/lib/loudness.mjs`).
- Produces (in `music-library.mjs`):
  - `MUSIC_DEFAULTS` = `{ library: '~/Movies/yt/music', sources: 'assets/music/SOURCES.md', downloads: '~/Downloads', minSec: 20, peakDb: -1, candidates: 4, breakSec: 4, overlapWarnSec: 1, belowVoiceLu: 18, resolveVolume: 'baked', subscriptionUntil: null, duck: { depthDb: -10, attackSec: 0.15, releaseSec: 0.6, minPauseSec: 1, floorDb: -60 } }`; `musicSettings(config)` deep-merges `duck`; `musicLibrary(config)`, `musicSources(config)` (absolute, as `sfxLibrary`, `sfxSources`).
  - `readyName(title, id) -> string`: `<slug>-<first 8 of id>.wav`, slug as `promoteName`'s `safe`, at most 60 characters.
  - `convertReady({ src, out, peakDb, run = spawnSync }) -> { trimDb, peakDb, lufs, durSec }`: measure, convert with `-ar 48000 -ac 2 -c:a pcm_s24le` and `volume=<trim>dB` when the source peak is above `peakDb`, measure again, lower once more if still above, refuse after that. Writes `<out>.part.wav` then links to `out`; refuses if `out` exists.
  - `addMusic({ files, libraryDir, id, title, bpm, moods, genres, editOf, targetSec, now, convert = convertReady }) -> { added, duplicates, updated }`: as `addEpidemic` (checks first, never overwrite, byte copies to `raw/duplicates/`, an id-less record with the same bytes gets the id), plus the ready file and the music fields in the record (`ready`, `bpm`, `moods`, `genres`, `edit_of`, `target_sec`, `trim_db`).
  - `fileMusicDownloads({ downloads, libraryDir, minSec, measure = fileSeconds, now }) -> { filed, left, duplicates }`.
  - `buildMusicIndex({ libraryDir, measure, previous }) -> { version: 1, entries, notOffered }`, `Entry = { id, file, ready, title, epidemicId, durSec, peakDb, lufs, bpm, moods, genres, words, licence, licenceUrl, pageUrl, proof }`; `writeMusicIndex`, `loadMusicIndex`.
  - `rankMusic({ entries, query, current, limit, bpm?: [lo, hi], minSec? }) -> Entry[]` (shared words, then BPM inside the range, then length).
  - `musicSourceLine(entry, date) -> string`: `- <ready> | <url> | <licence> | <date> | publish only while subscribed, on a safelisted channel`, fields through `sourceFields` and `clean`.
- CLI (`tools/audio/music.mjs`): `yt audio music add <file...> --id <uuid> --title <t> [--bpm N] [--moods a,b] [--genres a,b] [--edit-of <uuid> --target-sec S]`, `inbox`, `index`, `find <words...> [--bpm 80-110] [--min-sec S] [--limit N]`.

- [ ] **Step 1: Write the failing tests** in `music-library.test.mjs`:
  - `convertReady` on a lavfi fixture made at 96 kHz `pcm_f32le` with `volume=4dB` on a 0 dBFS sine (peaks above 0): out is 48000 Hz with codec `pcm_s24le` per ffprobe, measured sample peak at or under -1, `trimDb` below 0. A quiet fixture (-20 dBFS) gives `trimDb` 0 and the same peak within 0.2 dB. An existing `out` is refused and left unchanged.
  - `addMusic` into a temp library: the record has every field above, `licence` `Epidemic Sound subscription`, proof `epidemic music id <uuid>`; a second add of the same bytes goes to `raw/duplicates/`; a name clash gets ` (2)`; nothing in `inbox/` changes on a refusal (missing title, bad id).
  - `fileMusicDownloads` with a 30 s `ES_` file, a 5 s `ES_` file and `notes.txt`: only the 30 s one is filed, with `epidemic_id: null`; the others stay.
  - `buildMusicIndex` gives one entry per track, never a take, and lists a record with no ready file as not offered.
  - `rankMusic` puts a title-and-mood match above a mood-only match, and honours the BPM range.
  - `musicSourceLine` carries the id and the condition and parses with `parseSources` to the right `file` and `licence`.
  - A music entry passed to `starHouse` through the studio route and to the house export is refused (`isSubscription`).
  - In `sfx-inbox.test.mjs`: a 30 s `ES_` file is left in Downloads with why `music: run yt audio music inbox`. In `sfx-add.test.mjs`: `--kind music` refuses with the pointer.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/music-library.test.mjs tools/audio/test/sfx-inbox.test.mjs tools/audio/test/sfx-add.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the module, the CLI, the config and schema keys, the SOURCES file, and the sfx changes. `add`, `inbox`, `index` refuse while recording.
- [ ] **Step 4: Run the files, then `npm test`.**
- [ ] **Step 5: Commit** `yt audio music: a library of Epidemic tracks converted to 48 kHz with no clipping`

### Task 2: The envelope, `underVoice`, and the lint warning

**Files:**
- Create: `tools/audio/lib/music-duck.mjs`
- Modify: `tools/roughcut/lib/music.mjs` (`readMusic` reads `underVoice`), `schema/cut.schema.json` (`underVoice` boolean), `tools/roughcut/lib/lint.mjs` (`speech` option and the warning), `tools/roughcut/cut.mjs` (lint passes speech intervals when the voice is timed)
- Create: `tools/audio/lib/speech.mjs` (speech intervals from the timing)
- Test: `tools/audio/test/music-duck.test.mjs`, `tools/roughcut/test/music.test.mjs`, `tools/roughcut/test/lint.test.mjs`

**Interfaces:**
- Produces:
  - `music-duck.mjs` (plain functions, no imports, `var` style like `sfx-studio-math.mjs`, so the page embeds them):
    - `mergeSpeech(intervals, minPauseSec) -> [{ start, end }]` sorted and merged.
    - `musicEnvelope({ startSec, durSec, gain, fadeIn, fadeOut, underVoice }, speech, duck) -> [{ t, db }]`: timeline seconds, sorted, first at `startSec`, last at `startSec + durSec`; fades from `duck.floorDb`; under speech `gain + duck.depthDb` (with `underVoice`) or `duck.floorDb`; down ramps end at the speech start, up ramps start at the speech end; a ramp cut by a fade takes the lower level at every point.
    - `dbAt(points, t) -> number` (linear in dB between points; before the first and after the last, `floorDb` is not assumed: it returns the end value).
    - `envelopeExpr(points, t0) -> string`: an ffmpeg expression in linear gain for time `t` measured from `t0`, a flat sum of `between()` segments (no nesting).
  - `speech.mjs`: `speechIntervals({ pieces, words }) -> [{ start, end }]` (timeline seconds, each heard word inside a piece's `from..to` moved by `toTimeline`); `speechOf({ root, config, raw, read }) -> intervals | null` (from `voicePlan` and the timing's words file; null with no voice).
  - `readMusic` output gains `underVoice: boolean`. `cut-hash.mjs` and the storyboard music hash pick it up through `readMusic` (check, no change expected).
  - `lint(raw, { config, vault, motion, speech = null })`: for each cue, overlap with `speech` (or, when null, with the spans of beats that have a `voice` line) of `audio.music.overlapWarnSec` or more and no `underVoice` gives the spec's warning text.

- [ ] **Step 1: Write the failing tests:**
  - `mergeSpeech` merges a 0.4 s gap at `minPauseSec` 1 and keeps a 2 s gap.
  - `musicEnvelope` for a 20 s cue, gain -8, fades 1 and 2, speech 5 to 9 and 12 to 13: with `underVoice` the level at 7 is -18, at 10.5 is -8, at 0.5 is about halfway in dB between -60 and -8, and at 9.3 is rising; without `underVoice` the level at 7 is -60. A cue that starts inside speech starts down. A cue with no speech is fades only. Points are sorted and inside the cue.
  - `envelopeExpr`: evaluate the returned expression in JS (a tiny evaluator for `between`, `+`, `*`, `pow`) at 50 times and compare with `10 ** (dbAt / 20)`; the string has no nested `if(`.
  - `speechIntervals` on two pieces with a `toTimeline` shift gives the moved word spans, and drops words outside a piece.
  - `readMusic` accepts `underVoice: true`, rejects `underVoice: "yes"` with a problem.
  - Lint: a cue over a voiced beat warns before timing; with `speech` given, a cue overlapping 0.5 s does not warn and one overlapping 3 s does; `underVoice: true` never warns.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/music-duck.test.mjs tools/roughcut/test/music.test.mjs tools/roughcut/test/lint.test.mjs`, expect failures.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the files, then `npm test`.**
- [ ] **Step 5: Commit** `One music envelope from the voice's word times, underVoice, and a lint warning`

### Task 3: The preview: the envelope in the bed, and the no-music copy

**Files:**
- Modify: `tools/roughcut/lib/music.mjs` (`bedFilter` uses `envelopeExpr` instead of `afade`; new `musicChain(placed, points)` shared with Task 4; `musicBed` takes `speech` and `duck`), `tools/roughcut/preview.mjs` (`musicBed: true` option; passes speech from `speechOf`, or the draft voice's pieces as whole intervals), `tools/roughcut/build-timeline.mjs` (passes speech; the `belowVoiceLu` note)
- Test: `tools/roughcut/test/music.test.mjs`, `tools/roughcut/test/preview-sfx.test.mjs` (or a new `preview-music.test.mjs`)

**Interfaces:**
- Consumes: `musicEnvelope`, `envelopeExpr`, `speechOf` (Task 2); `musicSettings` (Task 1).
- Produces: `musicChain(p, points) -> string` (the per-cue ffmpeg chain: `atrim` from `in`, `asetpts`, `aresample=48000`, stereo, `volume=eval=frame:volume='<expr>'`, `adelay`); `musicBed(cut, beatsSec, out, { speech = null, duck })` whose stamp includes the speech and the duck; `preview(ctx, { ..., musicBed = true })` (false: no bed at all; the output name gets `-nomusic` when the studio asks).

- [ ] **Step 1: Write the failing tests:**
  - Render a bed for a 12 s timeline with one sine cue (`underVoice`, gain 0, depth -10) and speech 4 to 7: RMS over 5.0 to 6.0 is 10 dB (within 1) under RMS over 9.0 to 10.0. Without `underVoice` the speech window is below -55 dBFS.
  - Fades: RMS over the first 0.1 s is far under the level at 2 s.
  - The bed is reused when nothing changed and redone when the speech changes (stamp).
  - `preview` with `musicBed: false` has no music in a window where the bed would play (below -50 dBFS); the voice and meme sounds are still there.
- [ ] **Step 2: Run** `npm test -- tools/roughcut/test/music.test.mjs tools/roughcut/test/preview-music.test.mjs`, expect failures.
- [ ] **Step 3: Implement.** Update the header comments of `music.mjs` and `preview.mjs`.
- [ ] **Step 4: Run the files, then `npm test`.**
- [ ] **Step 5: Commit** `The music bed ducks under the voice; preview can leave the music out`

### Task 4: Resolve: the probe, one clip per cue, the hook check

**Files:**
- Create: `tools/roughcut/probe-music.mjs` (`yt cut probe-music [--measure <wav>]`), `tools/roughcut/resolve/probe_music.lua` (or a probe branch in `yt_import.lua`: import, render the timeline audio, write a report)
- Modify: `tools/roughcut/lib/fcpxml.mjs` (`extras.music`: per-cue clips, keyframe or baked), `tools/roughcut/build-timeline.mjs` (builds the per-cue list; no bed in FCPXML), `tools/roughcut/lib/resolve.mjs` and `tools/roughcut/resolve/yt_import.lua` (`musicFiles` list replaces `bedFile` in the hook check), `tools/roughcut/cut.mjs` (subcommand), `config/defaults.json` (`guard.heavyCommands`)
- Create: `docs/decisions/0007-music-volume-in-resolve.md` (after the probe: result, Resolve version, value form)
- Test: `tools/roughcut/test/fcpxml.test.mjs`, `tools/roughcut/test/probe-music.test.mjs`, `tools/roughcut/test/resolve.test.mjs`

**Interfaces:**
- Consumes: `musicEnvelope`, `musicChain` (Tasks 2 and 3); `validateFcpxml` (`fcpxml-validate.mjs`).
- Produces:
  - `buildFcpxml(cut, probes, null, overlay, voice, { cues, beatGains, music })`, `music = [{ file, startFrame, durFrames, inFrame, name, lane, points?: [{ frame, value }] }]`. Each is an `asset-clip` with `audioRole="music"`, hung off the spine element it starts in, after the voice pieces and before the sound cues, as `cueLines` does. With `points`, an `<adjust-volume><param name="amount"><keyframeAnimation>` with one `keyframe` per point (time in the clip's own time, value in the form the probe chose: `-12dB` or a linear factor). Without, a plain clip (baked). Assets: one per distinct file, added after the cue assets so ids of a cut without music stay the same.
  - `musicClips(cut, placed, { mode, speech, duck, fps, outDir }) -> music[]`: `keyframes` points at the ready file with `inFrame` at the in-point; `baked` renders `<track>-<hash>.wav` per cue with `musicChain` alone (as `renderCueFiles` does) and `inFrame` 0. Lane -1, or -4 for a cue that starts before the previous cue on lane -1 ends.
  - `probeFcpxml({ toneFile, fps }) -> xml` and `judgeProbe(levels) -> { pass, steps: [{ expectDb, gotDb, ok }], valueForm }`.
  - Hand-off: `importFile({ ..., musicFiles: string[] })`; the Lua check passes when every audio item with an expected file name before the hook end is in the list and A1 has none.

- [ ] **Step 0: Run the probe with the owner** (manual, once): `yt cut probe-music`, the owner runs `yt_import` in Resolve, then the probe reads the render (or `--measure <wav>` from a hand export). Record the result and the Resolve version in `0007-music-volume-in-resolve.md`. If it passes, set `audio.music.resolveVolume` to `keyframes` in `config/defaults.json` in Step 3; if it fails, keep `baked`.
- [ ] **Step 1: Write the failing tests:**
  - `fcpxml.test.mjs`: two cues give two `asset-clip` lines with `lane="-1"` and `audioRole="music"`, named `Music 1-3 <title>`, `start` at the in-point frame; an overlapping cue gets `lane="-4"`; with points the keyframes match the envelope points one for one; without points no `adjust-volume`; a cut with no music keeps today's ids; every output passes `validateFcpxml` against the 1.9 DTD (skip with a note when the DTD is not cached, as the existing tests do).
  - `musicClips` baked: each file is the cue's length within one frame and its level at a speech time matches `dbAt` within 0.5 dB.
  - `judgeProbe` passes on levels within 1 dB of 0, -20, 0, -40 and fails naming the step otherwise.
  - `resolve.test.mjs`: the hand-off carries `musicFiles` and no `bedFile`.
- [ ] **Step 2: Run** `npm test -- tools/roughcut/test/fcpxml.test.mjs tools/roughcut/test/probe-music.test.mjs tools/roughcut/test/resolve.test.mjs`, expect failures.
- [ ] **Step 3: Implement.** `probe-music` refuses while recording. The build prints `music: <n> cues, their own clips (<mode>)` instead of the bed line.
- [ ] **Step 4: Run the files, then `npm test`.**
- [ ] **Step 5: Commit** `Each music cue is its own clip in Resolve, with its duck`

### Task 5: Music picks and `yt audio music apply`

**Files:**
- Create: `tools/audio/lib/music-picks.mjs`
- Modify: `tools/audio/music.mjs` (subcommand `apply [cut.json] [--write]`)
- Test: `tools/audio/test/music-picks.test.mjs`

**Interfaces:**
- Consumes: `loadMusicIndex`, `musicSources`, `musicSourceLine` (Task 1); `readMusic` (Task 2); `cutStampOf`; `addSourceLines`, `clean`, `localDate`, `writePicks`-style atomic write (`sfx-picks.mjs`); `fmtTimeline`, `timelineStarts`.
- Produces:
  - `musicPicksPath(config)` (`<output>/audio/music-picks.json`), `readMusicPicks`, `writeMusicPicks` (temp then rename).
  - `seedMusicPicks(raw, { cut, stamp }) -> picks` (each cut cue with `src` and `base`).
  - `diffMusic(base, proposed, { titleOf }) -> string[]`: lines by timeline time and beats: swap, in-point, beats moved, gain, fades, `underVoice` on or off, added, removed.
  - `mediaKeyFor(title, media) -> string` (`music-<slug>`, `-2`... when taken by another path; reuse when the same path).
  - `applyMusicPicks({ config, root, cutFile, raw, picks, index, write = false, now }) -> { lines, newKeys: {key, path}[], sourceLines: string[] }`: every check of the spec before any write; writes SOURCES lines (only for tracks not listed yet), then `cut.json` once.

- [ ] **Step 1: Write the failing tests:**
  - Without `write`: lines for a swap with a new in-point, a moved end beat, a gain change and `underVoice` on; no file changes (mtimes).
  - With `write` in a temp setup: `cut.json` differs only in `music` and one new media key; the music SOURCES gains one line with the id and the condition; a second apply of the same track adds no second line; the result passes `readCut`.
  - A media key `music-paper-lanterns` that exists with another path makes the new key `music-paper-lanterns-2` and leaves the old one as it was.
  - Refusals, each leaving every file unchanged: picks for another cut; a changed stamp; `music` or `media` edited by hand since; a track gone from the index; a missing ready file; `to` before `from`; an in-point past the track's end; a SOURCES file with no section.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/music-picks.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the module and the subcommand. No picks says `no music picks yet: open yt audio sfx studio`. Without `--write` it ends with `Nothing written. Run again with --write to apply.`; with it, `Written. Next: yt build. The new music SOURCES.md lines go in the next foundation commit.`
- [ ] **Step 4: Run the file, then `npm test`.**
- [ ] **Step 5: Commit** `yt audio music apply shows music picks by timeline time and writes them on --write`

### Task 6: The studio's music lane

**Files:**
- Modify: `tools/audio/sfx-studio.mjs` (music routes, the no-music preview copy, music picks seeding, the proposal), `tools/audio/lib/sfx-studio-page.mjs` (the lane, the panel, playback), `tools/audio/lib/sfx-studio-math.mjs` (only if a helper is shared)
- Test: `tools/audio/test/sfx-studio.test.mjs`, `tools/audio/test/music-studio.test.mjs`

**Interfaces:**
- Consumes: `preview()` with `libraryCues: false, musicBed: false` (Task 3); `music-duck.mjs` embedded with `toString()`; `loadMusicIndex`, `rankMusic` (Task 1); `readMusicPicks`, `writeMusicPicks`, `seedMusicPicks`, `diffMusic` (Task 5); `speechOf` (Task 2).
- Produces:
  - Routes under the token: `GET track/<id>` (a ready file by index id; a cut's own track by media key through `GET cuetrack/<key>`, only keys the cut's `music` uses); `GET music-alternatives?spot=<n>&id=<id>&q=<words>&bpm=<lo-hi>` (proposal candidates for the spot first, then `rankMusic`); `POST music-picks` body `{ proposed }`, clamped (`from`, `to` to `1..beats`, `to >= from`, `in` to `0..durSec`, gain -40..0, fades 0..10, `underVoice` boolean), answers `{ ok, changes }`.
  - Page data adds `music: { cues, base, speech, duck, spots }`, with each cue's `sound` (`title`, `licence`, `bpm`, `durSec`, `src`).
  - The preview copy is `<cut>-nocues-nomusic.mp4`; the old `-nocues.mp4` name is no longer made.
- Page behaviour (spec, "The studio's music lane"): the lane with bars from beat to beat, empty dashed bars for proposal spots, the duck line inside each bar; playback through a `GainNode` per cue scheduled from `musicEnvelope` with `setValueAtTime` and `exponentialRampToValueAtTime` (floor points use `floorDb`, never 0); the panel with alternatives, in-point slider and steps, Play from here, beat drag and buttons, level, fades, the `underVoice` switch, Hear without duck, Back to the cut's music, Remove, Add music at playhead; the status line counts sound and music changes.

- [ ] **Step 1: Write the failing tests:**
  - Server: `GET track/<unknown>` 404; `GET cuetrack/<key not in music>` 404; `GET track/..%2F` 404; `POST music-picks` with `from: 0, to: 99, in: -5, gain: 3` stores `from: 1`, `to: <beats>`, `in: 0`, `gain: 0`; the answer counts changes.
  - Page: the HTML has the music lane, one bar per cue with its beats and title, dashed bars for proposal spots, `aria` labels in timeline time, the embedded `musicEnvelope` source, no 32-hex token, and "no voice timing yet: nothing ducks" when speech is null.
  - Page math: the scheduled gain points for a cue (a pure helper that turns envelope points into Web Audio calls, tested without a browser) match the envelope at every point.
  - The studio start makes the `-nocues-nomusic` copy with both options (a fake `run` records the call).
- [ ] **Step 2: Run** `npm test -- tools/audio/test/sfx-studio.test.mjs tools/audio/test/music-studio.test.mjs`, expect failures.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the files, then `npm test`.**
- [ ] **Step 5: Verify by hand** with the browser agent on a sample video folder of the owner's choosing (never the repo's `sample/`): a swap heard, an in-point change heard, the duck heard under a voice line, picks saved, `yt audio music apply` lines printed. `--write` is not run without the owner's yes.
- [ ] **Step 6: Commit** `Sound studio: a music lane to swap tracks, move cues and hear the duck`

### Task 7: `/yt:music`, `spots`, final checks, guard and docs

**Files:**
- Create: `commands/music.md`, `docs/how-to/pick-music.md`
- Modify: `tools/audio/music.mjs` (`spots [cut.json]`), `tools/audio/lib/music-library.mjs` (`musicSpots`), `templates/project/brief.md` ("## Music" section)
- Modify: `tools/audio/audio.mjs` and `tools/audio/lib/mixcheck.mjs` (the music line), `tools/packaging/lib/check.mjs` and `tools/packaging/packaging.mjs` (`musicNotes`), `tools/doctor/lib/checks.mjs` and `tools/doctor/doctor.mjs` (`checkMusicLibrary`; the probe-version warning)
- Modify: `config/defaults.json` (`guard.heavyCommands`), `hooks/test/decide.test.mjs`
- Modify: `docs/how-to/add-music.md` (points to the new flow; ducking no longer by hand), `docs/how-to/pick-sound-cues.md` (music downloads go to the music library), `docs/reference/cut-list.md` (`underVoice`), `docs/how-to/import-into-resolve.md` (music clips and the two modes)
- Test: `tools/audio/test/music-spots.test.mjs`, `tools/audio/test/mixcheck.test.mjs`, `tools/packaging/test/check.test.mjs`, `tools/doctor/test/checks.test.mjs`

**Interfaces:**
- Produces:
  - `musicSpots(cut, { speech, voicedBeats, breakSec }) -> [{ kind: 'intro'|'break'|'end', from, to, startSec, durSec }]`; `yt audio music spots` prints them in timeline time and as JSON with `--json`.
  - `musicNotes({ cut, entries, today, until }) -> { notes: string[], problems: string[] }` (shared by mixcheck and packaging): one note naming each subscription track and id, the condition sentence; a problem only when `until` is set and `today` is after it.
  - `checkMusicLibrary(config, { exists, sourcesText, readyFiles, resolveVersion, probeVersion }) -> check`.
  - Guard patterns: `"\\byt\\s+audio\\s+music\\s+(?:add|inbox|index)\\b"`, `"\\byt\\s+cut\\s+probe-music\\b"`.
  - `commands/music.md`: the steps of the spec's "/yt:music": `spots`, brief's Music section, MCP search (`SearchRecordings`, `SearchSimilarToRecording`), `DownloadRecording` into a scratch folder, `yt audio music add` with id, title, BPM, moods, genres, optional `EditRecording` as an extra candidate, `music-proposal.json` with no pick, the report under 10 lines. It says in words: never pick, never run `apply --write`, never use voiceover tools, refuse while recording.

- [ ] **Step 1: Write the failing tests:**
  - `musicSpots` on a cut with voice on beats 2 to 4 and 7 to 9, beats 5 and 6 silent for 6 s: intro beat 1, break beats 5 to 6, end after beat 9; a 2 s gap is not a break.
  - `mixcheck`: with a cut using one subscription track, the music line and the warning are printed; without music, neither.
  - Packaging: a note for subscription music; a problem when `subscriptionUntil` is yesterday; nothing when there is no music.
  - Doctor: warns for a missing music index, a record with no ready file, a SOURCES line with no ready file; passes when all is there; warns when `resolveVolume` is `keyframes` and the Resolve version differs from the decision record's.
  - Guard: `yt audio music add x.wav --id u --title t`, `yt audio music inbox`, `yt audio music index`, `yt cut probe-music` are denied while recording; `yt audio music find calm`, `yt audio music spots`, `yt audio music apply --write` are allowed.
- [ ] **Step 2: Run** `npm test -- tools/audio/test/music-spots.test.mjs tools/audio/test/mixcheck.test.mjs tools/packaging/test/check.test.mjs tools/doctor/test/checks.test.mjs hooks/test/decide.test.mjs`, expect failures.
- [ ] **Step 3: Implement** the code, the command file and the docs. `pick-music.md`: the flow in order (`/yt:music` or `music add`, `yt build`, the studio, `music apply`, `apply --write`, `yt build`), the duck and its settings, `underVoice`, the Resolve modes and what moving a clip does, the subscription condition, where files live, what goes in git.
- [ ] **Step 4: Run the files, then `npm test`.**
- [ ] **Step 5: Commit** `/yt:music proposes Epidemic tracks per spot; mixcheck, packaging and doctor know subscription music`
