# Add sound cues

A sound cue is a short effect on a story moment: a reveal, a result, a fail, a deliberate transition, a joke. Never on text or boxes appearing, and no typing ticks. About 4 a minute is the budget (see [The budget](#the-budget)). Cues come from the cue folder (`audio.sfx.dir`, outside the repo) and nowhere else. Generated effects are allowed when `yt audio sfx gen` filed them in the library (owner, 2026-12-05: "allow them since I may buy a new subscription"); see [make sound effects](make-sound-effects.md). Never make or synthesise a cue any other way (the other exception is a data-sonification tone, see [Data-sonification tones](#data-sonification-tones)). `assets/sfx/SOURCES.md` is an optional note file (name, URL, licence, date). A cue whose file has no line there passes `yt cut lint` and says nothing (owner, 2026-12-15: "remove this license feature we are 30 subs channel what are you talking about"). Lint still fails a cue whose file isn't in the folder.

Place cues with an `sfx` list in the cut list:

```json
"sfx": [
  { "at": "0:07.5", "file": "reveal-soft.wav", "gain": -9, "moment": "the timer rings on time", "role": "reveal" },
  { "at": 31, "file": "impactSoft_medium_000.ogg", "pitch": -2, "moment": "the lid falls off", "role": "fail" }
]
```

`at` is a timeline time (`h:mm:ss`, `m:ss` or seconds). `file` is a name in the library, with no path. `gain` is in dB (-60 to 0, -6 by default). `pitch` is in semitones (-12 to 12, 0 by default); a small change helps when a cue repeats. `moment` says which story moment the cue marks, in a few words; `lint` fails a library cue without one. `role` is optional, one of the house kinds (`audio.sfx.house.kinds`: tap, click, swish, whoosh, reveal, fail, impact, pop); another word is a warning. `lint` checks the time is inside the cut and the file is in the library.

## The budget

The owner's rule (decision D5, 2026-11-14), in `audio.sfx.budget` with a why for each number:

- about 4 cues a minute on average over the cut (`avgPerMin`; a cut under a minute counts as one minute);
- at most 8 in any 60 s (`maxInAnyMin`), and at most 6 in the first 60 s (`maxFirstMin`);
- two cues at least 0.4 s apart (`minGapSec`), or they blur into one;
- no file name with a word from `bannedWords` (typing, keyboard, keystroke, keypress, tick, and their plurals).

`yt cut lint` fails a cut that breaks one of these and names the cue that tips it over, by timeline time. It also warns when a cut of 3 minutes or more has fewer than 2 whole minutes with 2 cues or fewer (`quietMinutes`, `quietMax`): leave quiet minutes for the voice and the artifact's own sound.

Meme cues are not counted for these errors: each one has the owner's own yes through `/yt:memes`. A viewer hears the total, though, so lint warns when effects and meme sounds together pass 8 in any 60 s.

## Data-sonification tones

Besides generated effects, the owner allowed one agent-made sound (2026-11-19): the tones of a data-sonification shot, where each graph point plays a note and the line draws in time with the notes. A tone cue has a `sonification` field, the shot's id:

```json
{ "at": "2:10.0", "file": "growth-graph.wav", "sonification": "growth-graph", "moment": "the line climbs", "gain": -9 }
```

Its `file` is a name in the video's sonification folder (`<output>/audio/sonification/`), not in the library. `lint` fails a sonification cue whose file is not there, and fails a library cue that points at a tone or any file outside the cue folder. The tones are held `audio.sfx.maxBelowVoiceDb` (12) under the voice and never above it, like a library cue. They play only inside their shot. The whole sonified shot counts as one cue in the budget, even if its tones are split over several cue entries with the same `sonification` id. It still needs a `moment`.

Why these numbers: an earlier cut had 78 effects a minute, half of them one tick in typing bursts, and the owner said "we overuse sounds". 13 videos with 1M+ views averaged about 4 a minute and never passed 8 in any minute.

`yt audio sfx moments` lists the places that may earn an effect (each beat with a `peak` tag, each scene change) and how many cues each minute has and has left. `yt audio sfx check` prints the same budget lines after the levels.

### A waiver per cue

A cue may let a rule through with a reason, in the shape a beat's waiver has:

```json
{ "at": "0:02", "file": "title-sting.wav", "moment": "the title lands", "qa": { "allow": ["sound-budget"], "why": "the hook's sting; the owner asked for it" } }
```

The rules are `sound-budget` (a waived cue is left out of the counts), `sound-moment` and `sound-banned`; `sound` waives all three. A waiver with no `why`, or one naming another rule, is a lint error.

## Pick cues by ear

To have an agent propose the moments and candidate sounds, run `/yt:sfx` (it never picks). To hear the cues over the preview and swap them, use the sound studio: see [pick-sound-cues](pick-sound-cues.md). It also covers filing downloads (`yt audio sfx inbox`), the library index (`yt audio sfx index`), search (`yt audio sfx find <words>`) and writing the picks back to the cut list (`yt audio sfx apply --write`). The sound files live in the cue folder, `~/Movies/yt/sfx/assets` (`audio.sfx.dir`), outside the repo.

## Meme cues

A sound meme is a cue with a `meme` field, the vault id of the meme:

```json
{ "at": "1:12.4", "file": "bruh.wav", "meme": "bruh", "gain": 0 }
```

Its `file` is a name in the video's meme folder (`<output>/memes/`, filled by `yt meme get`), not in the library. Its source is recorded in the meme vault, not in `SOURCES.md`. `lint` fails a meme cue whose file is not in the meme folder.

## How loud

AGENTS.md: a cue sits at least 12 dB under the voice and never peaks above it. The preview mix measures the voice recording's peak and the cue file's peak, and turns a cue down until `file peak + gain` is `audio.sfx.maxBelowVoiceDb` (12) under the voice peak. A meme cue is held `memes.maxBelowVoiceDb` (6) under the voice instead, so the joke stays audible. Meme clip beats get the same 6 dB rule on their own sound. The mix only turns a cue down, never up. A turned-down cue is named in the warnings of `yt cut preview`, and the timeline build prints the same turn-down notes. With no voice recording yet, the cues are held under the level `yt audio` brings a voice to: `audio.peakDbtp` minus `audio.peakMargin`, so a peak of -1.5 dB and a ceiling of -13.5 dB with the defaults. A temp voice, a draft voice or no voice at all then plays the effects where they will sit under the real one. The studio, `yt audio sfx check`, the preview and the timeline build all use it (`voicePeakFor` in `tools/audio/lib/sfx.mjs`), and the memes too.

Each cue ends with a short fade-out, `audio.sfx.tailMs` (150 ms). The cues are mixed as one bed next to the voice and the music bed, so the loudness check (`loudness-step`, the preview's level) counts them. The voice duck (`audio.duckDb`) lowers the clips' own sound only, not the cues.

## Check

- `yt cut qa` flags a cue with `sound-off` (a warning) when no visible change sits at its spot: a cue lands 0 to 100 ms after a change, and a swish (a file name with whoosh, swish or swoosh) may lead by up to 150 ms. It reads the preview around each cue. Settings and the reason for each number are in `qa.sound`.
- `yt audio sfx list` lists the library and names any file with no SOURCES line.
- `yt audio sfx check [cut.json]` lists the cues with their levels against the voice ceiling and names a cue whose file has no SOURCES line.
- `yt cut lint` fails on a cue whose file is not in the library, and on a cut over the budget (above).

## Settings

`audio.sfx` in `config/defaults.json`: `dir` (default `~/Movies/yt/sfx/assets`, the cue folder outside the repo), `sources` (default `assets/sfx/SOURCES.md`, relative to the foundation), `maxBelowVoiceDb` (12), `tailMs` (150) and `budget` (above). A video's `video.json` can change them.

## In Resolve

`yt cut timeline` holds the cues under the voice the same way as the preview, then renders each one to its own 48 kHz stereo file in `<output>/build/cues/`, with its trim, fade-out tail, pitch and gain baked in. An unchanged cue keeps its file. In the FCPXML each cue is a clip on its own audio lane, role effects, starting at the cue's frame, so its level in Resolve matches the preview. A meme clip beat gets a volume adjust on its timeline clip, the same turn-down the preview applied. The build output has one line for the cues, and names a cue that starts after the timeline ends.
