# Add memes

`/yt:memes` suggests meme clips (galaxy brain, "a few moments later") and meme sounds (vine boom, bruh) for the cut as it is now. Run it in a video folder with a cut list. Every time it shows is a timeline time.

## The three modes

```
/yt:memes --dry-run
/yt:memes
/yt:memes --apply
```

- `--dry-run` lists the suggestions in chat: timeline time, beat, meme, clip or sound, and why. It also says how much longer the cut gets with the clip memes in. It searches, so every line has a real source, but it downloads nothing and renders nothing. Times are the current cut's times.
- The default fetches the top pick of each meme, writes a meme copy of the cut, renders a preview of it, and writes a page. `cut.json` and Resolve are not touched. Times on the page are the meme cut's times.
- `--apply` is your yes for every suggested meme. `yt meme get` runs first (it reuses files that did not change), the yes is logged in the scratchpad Decisions list, `yt meme apply --decision D<n>` writes the meme cut with that decision on the meme beats, the editor places it in `cut.json`, then `yt build --resolve` runs. Remove any you don't want later, by timeline time, in a normal `/yt:build` round.

`--dry-run` and `--apply` together is an error. `--density light|medium|heavy` and `--media clips|sounds|both` change one run. Their defaults are the `memes` block in `config/defaults.json`, which a video's `video.json` can override: `density`, `media`, `bans`, `maxBelowVoiceDb` (6), `soundMaxSec` (2) and `vault`.

## What the default run makes

Everything is under `<output>/memes/`, where `<output>` is `~/Movies/yt/<slug>`:

- `proposal.json`: the suggestions, stamped with the cut they were made for.
- The processed clip and sound files.
- `cut.memes.json` and `motion.json`: the meme copy of the cut and its motion list.
- `index.html`: the review page. Each meme has its time, the beat, the source link, a short clip of the preview around it and its runner-ups.

The preview video is `<output>/preview/cut.memes.mp4`. The steps behind it are `yt meme get`, `yt meme cut`, `yt cut preview <output>/memes/cut.memes.json` and `yt meme page`.

## Strike or swap

The page builds a short text. Paste it back in chat:

```
strike 2, 5; swap 3 to runner-up 1
```

`yt meme edit "<text>"` applies it to `proposal.json`, then the default run goes again. Only the changed memes are fetched again.

## Where memes come from

The meme vault first (`~/MemeVault`, or `MEME_VAULT` when it is set; `index.md` there lists what is in it), then `tools/meme/meme-list.md`, then memory. A meme from memory is labelled "unverified" and is dropped if the search finds nothing. `yt meme vault find "<name>"` looks one up. New memes go into the vault when they are applied, with their source URL, so the next video reuses them.

## Where a meme sound plays

A meme sound plays in silence after the voice, never under it (owner, 2026-12-03). Two commands make that so.

`yt meme gap` is for a sound that belongs after a word in the middle of a line. It inserts silence into the voice at the real pause after that word (the quietest 10 ms within 0.5 s after the word's end) and puts the sound 0.25 s after the gap starts. The gap is the sound's length plus that 0.25 s, so the whole sound sits in silence. Give it a plan file:

```
[{ "name": "crickets", "sound": "crickets.wav", "word": "now", "nth": 1 }]
yt meme gap --voice voice.wav --plan plan.json --words words.json --out voice.gapped.wav
```

`word` is looked up in the words file (`[{ word, start, end }]`, from `yt audio transcribe`, in the voice file's time). `wordEnd` (seconds) replaces `word` when you know the time, and `gapSec` replaces the default gap. It prints the gaps, the sound times in the gapped voice's time, and `gainDb` for each sound, which puts its peak `memes.maxBelowVoiceDb` (6) dB under the voice peak. The voice file is the only input it changes, and it writes only to `--out`. Moving the cut and the rest of the timeline to match the longer voice is the retime's job.

`yt meme overlap` is the check. It flags any meme sound that plays over speech, by timeline time, and exits 1:

```
yt meme overlap --voice voice-track.wav [cut.json] [--threshold -45]
yt meme overlap --voice voice-track.wav --sound crickets.wav@11.8
```

`yt cut lint` (so every build) also fails a meme sound that shares time with the timed voice. It needs no audio: it uses the speech spans, and only once the voice is timed. A meme in the proposal can carry `anchor: { word, nth }` for a sound after a word mid-line. It is copied to the cut's sfx cue so the gap step knows the word; it takes no `at`.

The voice file is the voice track on the timeline's clock. With no `--sound`, the cues are the cut's `sfx` entries that have a `meme` id. A sound overlaps when the voice in a 20 ms window under it is above the threshold (default -45 dBFS).

## Rules

- No meme on the proof moment of the build. No meme twice in one video.
- Every meme peaks at least 6 dB under the voice, clip or sound. See [add-sound-cues.md](add-sound-cues.md).
- A meme sound lasts 2 s at most.
- Clips go in as new beats after the beat they react to. Sounds go in at a time, by default right after the voice line ends, and never over speech. After a word in the middle of a line they go in a gap (see above).
- A clip longer than 20 s gets a range only when the range is seen. Otherwise the report says it is long.
- A search or download that fails once switches to the next method. A second failure drops that meme and the report says so. A YouTube block stops the run.
- Most meme clips and sounds are copyrighted, and a monetised video can get Content ID claims. The source URL of each meme is in the vault.

The cut list fields are in [cut-list.md](../reference/cut-list.md).
