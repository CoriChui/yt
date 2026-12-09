# Mix the guide voice into one draft wav

Before the owner records, the guide voice (Kokoro, `am_liam` unless `voice.booth.guideVoice` says otherwise) can read every line of the cut so the pace can be heard. `yt voice guide` reads them, places them on the timeline and mixes them into one wav as long as the cut.

```
yt voice guide [cut.json] [--gap 0.2] [--out <file.wav>]
```

It writes `<output>/audio/draft-guide-mix.wav` and `draft-guide-mix.json` next to it. The name starts with `draft-`, so the draft voice check keeps it out of a final (`tools/core/lib/draft-voice.mjs`). It needs the guide Python (`voice.booth.guidePython`; `yt doctor` says how to install it) and refuses while OBS records.

## Where each line goes

The rule is in `tools/voice/lib/guide-place.mjs`, shared with `yt storyboard --draft`:

- A line's slot starts at its beat's timeline start plus its `voiceAt` (0 when it has none) and ends with its beat, or with the last beat its `voiceSpan` runs over.
- The first line starts exactly at its slot. An opening line starts at 0, with no gap added.
- Every later line starts at its slot, or 0.2 s (`--gap`) after the line before ends, whichever is later. Two lines never overlap.
- A line that ends after its slot runs over, and the command says by how much.

The guide speeds a line up (up to 1.3 times) to fit its slot before it is placed, so a line that still runs over is one to shorten, or its beat needs more time (`yt voice pace`, `voiceSpan`).

## What it prints

The wav path, the number of lines, the length, how many run past their slot and how many start late, then one line for each of those, by timeline time:

```
beat 12 "S02-05 F-CW" at 0:35.3: 3.33 s line in a 3.20 s slot, runs 0.13 s past its slot (ends 0:38.6, the slot ends 0:38.5)
```

The json has every line: its slot, start, end, how late it started and how far it ran over, and the reading's file.

## The whole cut as a video with this voice

That command already exists: `yt storyboard --draft` with `"preview": { "voice": { "engine": "guide" } }` in `video.json`. It joins every beat's clip from its `in` for its `dur` (the handles the cut list gives), plays a stand-in tile for a new shot not drawn yet, places the guide lines the same way, and writes `<output>/storyboard/<cut>-draft.mp4` (`docs/how-to/judge-a-storyboard.md`). `yt cut preview` is the same join with the recorded voice once it is timed. For a quick silent join of any clips with their handles outside a cut list, `yt draft <shots.json>` makes a 360p draft (`docs/how-to/draft-and-proxy-loop.md`).

Joining by hand with ffmpeg in a shell loop has bitten before: ffmpeg reads the loop's input unless it gets `-nostdin`, and a list file with no newline at its end loses its last line. The tools above pass every input as an argument and run ffmpeg with no input to read.
