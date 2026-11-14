# Clip sound duck (W9) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the artifact's own sound follows the music's duck envelope under the voice, in the preview and in Resolve (baked files on lane -5).

**Architecture:** one new module, `tools/roughcut/lib/clip-sound.mjs`, makes the clip-sound envelope with `musicEnvelope` (depth `audio.duckDb`, timing from `audio.music.duck`, dynamic off), picks the beats to duck and bakes each one to a WAV. The preview passes the same points (0 dB on left-alone beats) to `voiceMixArgs`; `runTimeline` points ducked beats at their silent copy and connects the baked file on lane -5.

**Tech Stack:** Node 22 ESM, node:test, ffmpeg/ffprobe, luajit for the Lua tests.

**Spec:** `workspace/features/clip-sound-duck/spec.md`

## Global Constraints

- No new dependencies. ffmpeg only, never while OBS records (the build already refuses).
- Shared files: add keys only under `audio`. Do not touch `cut-hash.mjs` or `picture-sync.mjs`.
- Plain words in code, docs and commits; no em-dashes; never the vendor word.
- Do not touch `tools/motion/**`, `look.motion`, `sample/`, or nes-rebuild.
- Tests use tiny generated fixtures only; no renders of real videos.
- One envelope: `musicEnvelope`; no second depth setting.

## Review Focus

- A cut with no voice, or `audio.clipSound.enabled: false`: FCPXML byte-equal to today (golden test, Task 4).
- An old cut where the voice sits only over muted beats or placeholders: FCPXML byte-equal to today (golden test, Task 4).
- A ducked beat that is retimed (speed) or has a focus render: the baked file is cut from the file the timeline plays, from 0 (Task 4 test with a sped beat).
- A beat that only gets the tail of a release ramp (the voice ended in the beat before): it is ducked too, so the level never jumps at the cut (Task 1 selection test).
- A source ffmpeg cannot read: an error naming the beat and its timeline time (Task 3 test).

---

### Task 1: The envelope and the beat selection

**Files:**
- Create: `tools/roughcut/lib/clip-sound.mjs`
- Modify: `config/defaults.json` (audio.clipSound, audio.why.duckDb), `schema/video.schema.json` (audio.clipSound)
- Test: `tools/roughcut/test/clip-sound.test.mjs`

**Interfaces:**
- Produces:
  - `clipSoundOn(config) -> boolean`: `config.audio?.clipSound?.enabled !== false`.
  - `clipDuck(config) -> duck`: `{ ...musicSettings(config).duck, depthDb: config.audio?.duckDb ?? -12 }`.
  - `clipEnvelope(speech, totalSec, duck) -> [{ t, db }]`: `musicEnvelope({ startSec: 0, durSec: totalSec, gain: 0, fadeIn: 0, fadeOut: 0, underVoice: true }, speech, duck)`.
  - `pointsIn(points, start, end) -> [{ t, db }]`: the curve from start to end in the span's own time (t from 0), with end points from `dbAt`.
  - `duckedBeats(beats, spans, points, hasSound = () => true) -> number[]`: indexes of beats to bake. A beat is kept when kind is clip, not placeholder, not mute, not ownSound, no meme, hasSound(i), and its curve dips below 0 dB (by more than 1e-6) somewhere in [start, end]. spans: `[{ start, end }]` seconds.
  - `maskedPoints(points, spans, ducked) -> [{ t, db }]`: whole-cut curve, the envelope on ducked beats and 0 dB on every other beat (a step at a beat edge).

- [ ] **Step 1: Failing tests**: `clip under one 2 s line`: speech `[{start:2,end:4}]`, total 8, defaults duck (lead 0.08, attack 0.15, release 0.6, depth -12): `dbAt` is 0 at 1.5, -12 at 2.0 and 3.9, 0 at 4.7. `a short pause keeps the dip`: speech `[{2,3},{3.5,4}]` (pause 0.5 < minPauseSec 1) gives -12 at 3.25. `selection`: beats muted, ownSound, meme, placeholder, silent (hasSound false), untouched (no curve in its span) get no index; a beat with only the release tail is kept. `maskedPoints` gives 0 dB inside an ownSound beat and the envelope inside a ducked one. `config`: defaults have `audio.clipSound.enabled === true`, a `why.enabled`, and `audio.why.duckDb`; `validate('video', { ..., audio: { clipSound: { enabled: false } } })` passes.
- [ ] **Step 2: Run** `npm test -- tools/roughcut/test/clip-sound.test.mjs`: fails (module missing).
- [ ] **Step 3: Implement** the module and the config keys. `audio.why.duckDb`: the AGENTS.md rule (the artifact's own sound plays low under the voice) and D4 (one envelope, the clip sound keeps its own -12 dB depth).
- [ ] **Step 4: Run** the file, then `npm test`: green.
- [ ] **Step 5: Commit.**

### Task 2: The preview hears the same curve

**Files:**
- Modify: `tools/roughcut/lib/voice-mix.mjs` (voiceMixArgs), `tools/roughcut/preview.mjs`
- Test: `tools/roughcut/test/clip-sound.test.mjs`, `tools/roughcut/test/preview-voice.test.mjs`

**Interfaces:**
- Consumes: Task 1's `clipSoundOn`, `clipDuck`, `clipEnvelope`, `duckedBeats`, `maskedPoints`.
- Produces: `voiceMixArgs({ ..., clipPoints = null })`. With clipPoints, `[0:a]` gets `volume=eval=frame:volume='<envelopeExpr(clipPoints, 0)>'` (anull when every point is 0 dB); without, today's `duckFilter`.

- [ ] **Step 1: Failing tests**: `the preview expression gives dbAt at 20 sample times`: evaluate `envelopeExpr(maskedPoints(...), 0)` in JS (replace gte, lt, lte, clip, pow with JS functions) at 20 times over the cut and compare with `dbAt` within 1e-6 dB. `voiceMixArgs with clipPoints uses the envelope, not the switch`. E2E in preview-voice: with voice, the clip's tone (fixture with a sine) is about 12 dB lower under the words than before the lead.
- [ ] **Step 2: Run**: fails.
- [ ] **Step 3: Implement**: in preview, when `clipSoundOn(config)` and there is a voice, build speech on the preview clock exactly as the music bed does (draft voice: piece places; recorded: `speechOfPlan` moved with `toPreviewTime`), then `clipEnvelope(speech, t, clipDuck(config))`, `duckedBeats(cut.beats, spans, points)`, `maskedPoints`, and pass `clipPoints`. Off: no clipPoints.
- [ ] **Step 4: Run** `npm test`: green (the old duckFilter test still holds).
- [ ] **Step 5: Commit.**

### Task 3: Bake one beat's clip sound, cached

**Files:**
- Modify: `tools/roughcut/lib/clip-sound.mjs`
- Test: `tools/roughcut/test/clip-sound-bake.test.mjs`

**Interfaces:**
- Produces: `bakeClipSound({ file, inSec, durSec, points, outDir, where }) -> { file, rendered: boolean }`. points in the beat's own time. Out: `<outDir>/<file basename>-<16 hex>.wav`, 48 kHz stereo pcm_s24le, exactly durSec long (apad + atrim). Hash: sha1 of `[path, size, mtimeMs, inSec, durSec, points]`. Renders to `.part.wav`, then renames. ffmpeg failure throws `${where}: its clip sound could not be read: <last ffmpeg lines>`.

- [ ] **Step 1: Failing tests** (fixtures: a 4 s 1 kHz tone mp4, 64x64): the baked file is -12 dB under the source in the dip and equal before it (volumedetect, 0.5 dB tolerance); a second call returns rendered false and leaves mtime; changed points render a new file; a file with a broken stream throws with `beat 3 "X" at 0:04.0`.
- [ ] **Step 2: Run**: fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`: green.
- [ ] **Step 5: Commit.**

### Task 4: The timeline gets the baked files

**Files:**
- Modify: `tools/roughcut/lib/fcpxml.mjs` (extras.clipSound), `tools/roughcut/build-timeline.mjs`, `tools/roughcut/build.mjs` (detailLines)
- Test: `tools/roughcut/test/clip-sound-timeline.test.mjs`, goldens in `tools/roughcut/test/fixtures/clip-sound/`

**Interfaces:**
- Consumes: Tasks 1 and 3.
- Produces: `buildFcpxml(..., { clipSound = [] })`, each `{ file, startFrame, durFrames, name }`: one asset per file after the music assets; an `asset-clip` on `lane="-5"` from 0 with `audioRole="effects"`, hung like the cues. Step stats `{ clipSound: { beats, rendered, cached, sec } }`; `detailLines` prints `timeline: clip sound 0.4 s, 2 rendered, 1 cached`.

- [ ] **Step 1: Golden tests first, against today's code** (paths and 8/16-hex hashes normalized): a cut with no voice, a cut with a voice and `clipSound.enabled: false`, and a cut whose voice only sits over a muted clip and a placeholder (`--gaps`). Generate the goldens with the code as it is, commit them in this task.
- [ ] **Step 2: Failing tests**: a voiced clip beat refs the silent copy (`-nosound-`), `Clip sound beat 2` sits on lane -5 at the beat start, DTD passes; muted, ownSound, meme and silent beats keep their own refs; a sped beat bakes from the retimed file; second build renders nothing; a changed `voiceAt` renders only that beat; stdout has `clip sound: 1 beats ducked under the voice (baked, -12 dB)`; with `resolveVolume: "keyframes"` and a passing probe file, one note says clip sound is still baked.
- [ ] **Step 3: Implement** in runTimeline after the muted silent-copy step: when a voice is set and `clipSoundOn`, compute speech once (shared with the music), the envelope over the timeline, `duckedBeats` with `hasSound = probes[src].audioChannels > 0`, bake each from `frames(b.inSec)/fps` for `beatSec[i]`, swap the beat to `${src}~nosound`, pass clipSound to buildFcpxml, print the line, write the stats.
- [ ] **Step 4: Run** `npm test`: green, goldens unchanged.
- [ ] **Step 5: Commit.**

### Task 5: The import knows the files, and the docs

**Files:**
- Modify: `tools/roughcut/lib/resolve.mjs`, `tools/roughcut/resolve/yt_import.lua`, `tools/roughcut/build-timeline.mjs`, `docs/how-to/import-into-resolve.md`, `docs/how-to/add-music.md`
- Test: `tools/roughcut/test/clip-sound-import.test.mjs`

**Interfaces:**
- Produces: `importFile({ ..., clipSoundFiles = [] })` writes `clipSoundFiles = { ... },`. In the Lua, a pure `local function audioKind(fname, spec)` returns `"clip"`, `"music"` or `"other"`. A clip-sound item in the hook counts as the clip's own sound (`hook_clip_sound_items`, and it fails the check the way an A1 item does); every listed clip-sound file must be on the timeline (`clip_sound_missing`).

- [ ] **Step 1: Failing tests**: the import file lists the files; under luajit with a fake timeline, a listed clip-sound file whose name looks like an older music render is `clip`, not stale music; a missing listed file is reported and fails the check.
- [ ] **Step 2: Run**: fails.
- [ ] **Step 3: Implement**, and the two docs (the clip sound sits on its own track, trim it with the clip; the same gate holds clip sound).
- [ ] **Step 4: Run** `npm test`: green.
- [ ] **Step 5: Commit.**
