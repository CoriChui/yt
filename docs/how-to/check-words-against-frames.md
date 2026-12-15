# Check the key words against the frames

`yt cut wordframes [cut.json] [--final] [--no-cache] [--beats 20-40]` asks one thing per voiced beat: when the voice says a thing, is that thing on screen at that word? `yt audio picture` reads numbers and names off the screen text. This one looks at the real frame.

## What it does

1. Takes the real timed voice (`retime.json`, the same word times `yt audio picture` uses; `tools/audio/lib/place-voice.mjs`) and picks up to 4 key words per voiced line: nouns, verbs, numbers and names, not function words (`tools/roughcut/lib/wordframes.mjs`, `keyWords`).
2. Cuts the frame at each word's time from the cut's current preview (the beat's preview start plus the word's offset in the beat) and lays a beat's frames on one contact sheet, 2 columns, at most 1280x720. Sheets stay in `<output>/wordframes/beat-NNN.jpg`.
3. Sends up to 8 sheets per call to a cold judge (the `wordFrames` step, Codex first like the other judges). It gets the line, the words, their times and the images, nothing else, and answers shows, partly or does not show for each word.
4. Prints the findings as rule `word-not-shown`.

## What it says

- does not show: a warning in a draft build, an error with `--final`.
- partly: a note, never an error.
- shows: nothing.

yt build runs it as the `wordframes` step after `preview`: `--final` stops on an error, and a draft build skips it with one line saying so (add `--wordframes`, or set `wordframes.draft: true` in config, to run it in a draft, where it only warns). With no real timed voice it says so and passes.

## Waiving one

Same as every QA rule: in the beat's `qa`, `"allow": ["word-not-shown"]` with a written `"why"`. A waived error is listed in the build summary with its reason.

## Cache

Verdicts are kept in `<output>/wordframes/cache.json`, one entry per beat, keyed by the line, each word's time inside the beat and a hash of the beat's own frames (not the whole preview, which changes every build). A rebuild judges only the beats whose line or picture changed. `--no-cache` judges all again.

## Limits

The key words are a plain word list, not a language parser, so a line may pick a word that is hard to draw. The judge sees one frame per word, so a motion that happens between frames is not seen. It needs the preview made from the current cut: a stale preview stops it with the usual `yt build` message.
