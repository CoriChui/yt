# Spec: the artifact's own sound ducked under the voice in Resolve

Status: approved by the owner on 2026-11-15 ("approve"), with the recommended answer to every open question.

## Intent

W9 of the yt audio fold-in (`nes-rebuild/workspace/features/yt-audio/plan.md`). AGENTS.md says "the artifact's own sound plays
low under the voice". Today that holds only in the preview: `duckFilter` (`tools/roughcut/lib/voice-mix.mjs`) drops the clip's
sound by `audio.duckDb` (-12) with a hard on/off switch while a voice piece plays. The Resolve timeline gets the clip's sound at
full level under the voice, so the owner judges a cut that does not sound like the preview.

On 2026-11-15 the owner moved W9 to this session and set its form: built "baked". The keyframe probe (`yt cut probe-music`)
could not render on the owner's App Store Resolve 20.2.2.10 (no PCM codec for scripts), so decision 0007 stays open and
`audio.music.resolveVolume` stays "baked". D4 (2026-11-14): one envelope for everything ducked; the artifact's own sound keeps
its own -12 dB depth.

## Goals

1. **One envelope, with ramps.** The clip sound's level follows `musicEnvelope` (`tools/audio/lib/music-duck.mjs`) over the
   voice's heard words (the same `speech` the music uses), with `audio.music.duck` for lead, attack, release and minPauseSec,
   dynamic off, and depth `audio.duckDb`. No second envelope. A short pause between two words keeps the dip, as for music.
2. **The preview uses it too.** `voiceMixArgs` replaces `duckFilter`'s switch with `envelopeExpr` of the same points, so the
   preview, the QA gate's loudness steps and Resolve hear the same curve.
3. **Baked files for Resolve.** In `runTimeline` (`tools/roughcut/build-timeline.mjs`), each clip beat whose sound the voice
   overlaps gets its sound as it plays on the timeline (the retimed or focus file when there is one) rendered once with the
   envelope to `<output>/build/clip-sound/<src>-<hash>.wav` (48 kHz stereo 24-bit, hash of source path, size, mtime, in, out
   and points). The video clip plays its silent copy (the `silentCopy` path muted beats use) and the baked file is connected on
   lane -5 at the beat's start, named "Clip sound beat N". A beat the voice never overlaps keeps its own sound untouched.
4. **Left alone:** a muted beat, an `ownSound` beat (no voice over it by rule), a meme beat (`memeBeatGains` already holds it
   under the voice; it is not ducked twice), a beat with no audio stream.
5. **The gate stays one switch.** `audio.music.resolveVolume` decides for music and clip sound alike. "keyframes" is not built
   for clip sound in this round: with "keyframes" and a passing probe the build still bakes clip sound and says so in one note.
6. **Config**: `audio.clipSound: { "enabled": true, "why": {...} }` in `config/defaults.json`; false leaves the timeline as
   today (a video can turn it off in video.json). `audio.duckDb` gets a `why` (AGENTS.md rule, D4). No other new key.
7. **The import knows the files.** `importFile` (`tools/roughcut/lib/resolve.mjs`) gets `clipSoundFiles`; `yt_import.lua`'s
   hook audio check counts them as the clip's own sound, not as a stray file, and checks each listed file is on the timeline.
8. **Build output**: one line, `clip sound: 14 beats ducked under the voice (baked, -12 dB)`, and a timing line in
   `yt build`'s timings. A beat it cannot read is an error naming the beat and its timeline time.
9. **Docs**: a section in `docs/how-to/import-into-resolve.md` (the clip sound sits on its own track; trim it with the clip)
   and one line in `docs/how-to/add-music.md` under the probe (the same gate holds clip sound).

## Anti-goals

- A second envelope or a second depth setting for clip sound.
- Any change to the music path, the voice track, or `ownSound`'s rules.
- Volume keyframes on clips before a probe passes on the owner's Resolve.
- A change to a cut with no voice: no voice, no baked files, a byte-equal FCPXML.

## Tests

- Envelope: a clip under one 2 s line is at 0 dB before the lead, -12 dB under the words, back after the release; the
  preview's expression gives the same level as `dbAt` at 20 sample times.
- Selection: muted, `ownSound`, meme and silent beats get no baked file; a beat the voice does not touch keeps its own audio.
- FCPXML: the ducked beat's clip points at the silent copy, the baked file sits on lane -5 at the beat start, the DTD passes.
- Cache: a second build renders nothing; a changed line time renders only that beat again.
- `clipSound.enabled: false` and a cut with no voice: FCPXML byte-equal to today's.
- The import file lists the clip-sound files; the Lua hook check's name matching accepts them (pure function test).

## Constraints

- No new dependencies. ffmpeg only, never while OBS records (the build already refuses).
- Shared files: add keys only under `audio`. Tell the yt lead before touching `cut-hash.mjs` or `picture-sync.mjs` (not
  expected).
- Plain words in code, docs and commits; no em-dashes; never the vendor word.

## Open questions for the owner

1. In Resolve the clip's sound now sits on its own track, so trimming a clip does not trim its sound. Fine until keyframes
   work? Recommended: yes. A rebuild lays it out again, and the clip sound moves with its clip when the clip is moved.
2. The duck uses the music's timing (0.08 s lead, 0.15 s down, 0.6 s back). Same for the game's sound? Recommended: yes,
   then judge it by ear on the first timeline and change it in video.json if it pumps.
3. Should a meme beat be ducked like any clip? Recommended: no. It already sits 6 dB or more under the voice by its own rule.
