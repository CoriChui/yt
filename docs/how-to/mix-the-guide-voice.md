# Mix the guide voice into one draft wav

Before the owner records, the guide voice (Kokoro, `am_liam` unless `voice.booth.guideVoice` says otherwise) can read every line of the cut so the pace can be heard. `yt voice guide` reads them, places them on the timeline and mixes them into one wav as long as the cut.

```
yt voice guide [cut.json] [--gap 0.2] [--out <file.wav>]
```

It writes `<output>/audio/draft-guide-mix.wav` and `draft-guide-mix.json` next to it. The name starts with `draft-`, so the draft voice check keeps it out of a final (`tools/core/lib/draft-voice.mjs`). It needs the guide Python (`voice.booth.guidePython`; `yt doctor` says how to install it) and refuses while OBS records.

## Match the clone's pace

```
yt voice guide match
yt voice guide match --write
```

The first command measures and prints the speed. `--write` stores it under `voice.guide.matchClone` in the video's own `video.json`, with `cloneWpm`, `liamWpm`, the word file names and SHA-256 hashes in `takes`, and the measurement time `at`.

The measurement uses `<output>/audio/*-pvc.words.json`, `voice-clone[.chain][.loud].words.json` from `yt voice clone apply`, and renamed word files whose voice sidecar has `clone: true`. `yt voice clone read` makes the audio; it needs `yt audio transcribe` for word timings, or `yt voice clone apply` to run the whole chain. Word files are lists of `{ word, start, end }` in seconds. Each take's rate counts word durations and gaps shorter than 0.35 s. Overlapping word timings subtract the overlap once. The median across takes keeps an unusual take from setting the pace.

Liam reads a fixed calibration text at speed 1.0. The same local word transcriber measures it once and caches the word timings under `<output>/audio/guide-calibration/`. This needs the guide Python, ffmpeg, whisper-cli and the configured audio model. The guide speed is clone wpm divided by Liam wpm, clamped to the supported range of 0.5 to 2.0.

Every guide mix, booth guide, guide storyboard draft and guide pace reading checks the clone word file hashes before using its cache. The first clone timings start matching automatically; new, changed or removed word files refresh and save the match. Readings are cached by speed as well as voice, text, slot, fitting mode and pronunciations, so a speed change reads the lines again. Without any clone timings or a saved match, fitting works as before. If all clone timings are removed after matching, the last saved speed stays in use.

## A fixed speed for both

Set a speed for the whole video in its own `video.json`:

```
"voice": { "pace": { "wpm": 140 } }
```

The guide then reads at that speed. Its Kokoro speed is the wpm divided by Liam's measured rate (the same cached calibration as above). Lines are never sped up to fit. A line too long for its slot is reported as an overrun, as with a clone match.

The guide no longer follows the clone. Once clone word timings exist, the clone is brought to the guide instead. The same median clone rate is measured, and `audio.shape.tempo` becomes the wpm divided by it, so `yt audio shape` slows or speeds the read to match. The tempo is held to `audio.shape.tempoMin` and `tempoMax` (0.85 to 1.15), where Praat still sounds natural. When it hits a limit, the command warns that the takes need re-reading slower or faster.

The tempo is written to the video's own `video.json` when it changes, and the command prints what it set. `voice.guide.matchClone` is left alone. `yt voice guide match` shows the guide speed and the tempo, and `--write` stores the tempo.

Without `voice.pace.wpm` (the default is `null`) everything works as described above.

## Where each line goes

The rule is in `tools/voice/lib/guide-place.mjs`, shared with `yt storyboard --draft`:

- A line's slot starts at its beat's timeline start plus its `voiceAt` (0 when it has none) and ends with its beat, or with the last beat its `voiceSpan` runs over.
- The first line starts exactly at its slot. An opening line starts at 0, with no gap added.
- Every later line starts at its slot, or 0.2 s (`--gap`) after the line before ends, whichever is later. Two lines never overlap.
- A line that ends after its slot runs over, and the command says by how much.

When `voice.guide.matchClone` is set, the guide stays at the clone speed. A long line is reported as an overrun so the editor can shorten it or give its beat more time (`yt voice pace`, `voiceSpan`). Without a match, the guide keeps the old fitting behaviour: it speeds a line up by at most 1.3 times to fit its slot.

## What it prints

The wav path, the number of lines, the length, how many run past their slot and how many start late, then one line for each of those, by timeline time:

```
beat 12 "S02-05 F-CW" at 0:35.3: 3.33 s line in a 3.20 s slot, runs 0.13 s past its slot (ends 0:38.6, the slot ends 0:38.5)
```

The json has every line: its slot, start, end, how late it started and how far it ran over, and the reading's file.

## The whole cut as a video with this voice

That command already exists: `yt storyboard --draft` with `"preview": { "voice": { "engine": "guide" } }` in `video.json`. It joins every beat's clip from its `in` for its `dur` (the handles the cut list gives), plays a stand-in tile for a new shot not drawn yet, places the guide lines the same way, and writes `<output>/storyboard/<cut>-draft.mp4` (`docs/how-to/judge-a-storyboard.md`). `yt cut preview` is the same join with the recorded voice once it is timed. For a quick silent join of any clips with their handles outside a cut list, `yt draft <shots.json>` makes a 360p draft (`docs/how-to/draft-and-proxy-loop.md`).

Joining by hand with ffmpeg in a shell loop has bitten before: ffmpeg reads the loop's input unless it gets `-nostdin`, and a list file with no newline at its end loses its last line. The tools above pass every input as an argument and run ffmpeg with no input to read.
