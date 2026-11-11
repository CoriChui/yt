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

## Rules

- No meme on the proof moment of the build. No meme twice in one video.
- Every meme peaks at least 6 dB under the voice, clip or sound. See [add-sound-cues.md](add-sound-cues.md).
- A meme sound lasts 2 s at most.
- Clips go in as new beats after the beat they react to. Sounds go in at a time, by default right after the voice line ends.
- A clip longer than 20 s gets a range only when the range is seen. Otherwise the report says it is long.
- A search or download that fails once switches to the next method. A second failure drops that meme and the report says so. A YouTube block stops the run.
- Most meme clips and sounds are copyrighted, and a monetised video can get Content ID claims. The source URL of each meme is in the vault.

The cut list fields are in [cut-list.md](../reference/cut-list.md).
