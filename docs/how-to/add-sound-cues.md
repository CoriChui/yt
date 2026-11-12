# Add sound cues

A sound cue is a short effect, one per visual event: a tick when a line lands, a soft thud when a card sets down. Cues come from the cue folder (`audio.sfx.dir`, outside the repo) and nowhere else. Never make or synthesise a cue. Every file in the folder has a line in the repo's `assets/sfx/SOURCES.md` (name, URL, licence, date), so a claim on a file can be answered in minutes.

Place cues with an `sfx` list in the cut list:

```json
"sfx": [
  { "at": "0:07.5", "file": "tick_001.ogg", "gain": -9 },
  { "at": 31, "file": "impactSoft_medium_000.ogg", "pitch": -2 }
]
```

`at` is a timeline time (`h:mm:ss`, `m:ss` or seconds). `file` is a name in the library, with no path. `gain` is in dB (-60 to 0, -6 by default). `pitch` is in semitones (-12 to 12, 0 by default); a small change helps when a cue repeats. `lint` checks the time is inside the cut and the file is in the library.

## Pick cues by ear

To hear the cues over the preview and swap them, use the sound studio: see [pick-sound-cues](pick-sound-cues.md). It also covers filing downloads (`yt audio sfx inbox`), the library index (`yt audio sfx index`), search (`yt audio sfx find <words>`) and writing the picks back to the cut list (`yt audio sfx apply --write`). The sound files live in the cue folder, `~/Movies/yt/sfx/assets` (`audio.sfx.dir`), outside the repo.

## Meme cues

A sound meme is a cue with a `meme` field, the vault id of the meme:

```json
{ "at": "1:12.4", "file": "bruh.wav", "meme": "bruh", "gain": 0 }
```

Its `file` is a name in the video's meme folder (`<output>/memes/`, filled by `yt meme get`), not in the library. Its source is recorded in the meme vault, not in `SOURCES.md`. `lint` fails a meme cue whose file is not in the meme folder.

## How loud

AGENTS.md: a cue sits at least 12 dB under the voice and never peaks above it. The preview mix measures the voice recording's peak and the cue file's peak, and turns a cue down until `file peak + gain` is `audio.sfx.maxBelowVoiceDb` (12) under the voice peak. A meme cue is held `memes.maxBelowVoiceDb` (6) under the voice instead, so the joke stays audible. Meme clip beats get the same 6 dB rule on their own sound. The mix only turns a cue down, never up. A turned-down cue is named in the warnings of `yt cut preview`, and the timeline build prints the same turn-down notes. With no voice recording there is nothing to hold the cues under, so their levels are as written and the preview says so.

Each cue ends with a short fade-out, `audio.sfx.tailMs` (150 ms). The cues are mixed as one bed next to the voice and the music bed, so the loudness check (`loudness-step`, the preview's level) counts them. The voice duck (`audio.duckDb`) lowers the clips' own sound only, not the cues.

## Check

- `yt cut qa` flags a cue with `sound-off` (a warning) when no visible change sits at its spot: a cue lands 0 to 100 ms after a change, and a swish (a file name with whoosh, swish or swoosh) may lead by up to 150 ms. It reads the preview around each cue. Settings and the reason for each number are in `qa.sound`.
- `yt audio sfx list` lists the library and names any file with no SOURCES line.
- `yt audio sfx check [cut.json]` lists the cues with their levels against the voice ceiling and names a cue whose file has no SOURCES line.
- `yt cut lint` fails on a cue whose file is not in the library.

## Settings

`audio.sfx` in `config/defaults.json`: `dir` (default `~/Movies/yt/sfx/assets`, the cue folder outside the repo), `sources` (default `assets/sfx/SOURCES.md`, relative to the foundation), `maxBelowVoiceDb` (12) and `tailMs` (150). A video's `video.json` can change them.

## In Resolve

`yt cut timeline` holds the cues under the voice the same way as the preview, then renders each one to its own 48 kHz stereo file in `<output>/build/cues/`, with its trim, fade-out tail, pitch and gain baked in. An unchanged cue keeps its file. In the FCPXML each cue is a clip on its own audio lane, role effects, starting at the cue's frame, so its level in Resolve matches the preview. A meme clip beat gets a volume adjust on its timeline clip, the same turn-down the preview applied. The build output has one line for the cues, and names a cue that starts after the timeline ends.
