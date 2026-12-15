# Check the voice against the picture

AGENTS.md says a number is spoken only when the picture shows it. The line-vs-picture check (`yt cut honesty`) already asks that every number and name in a voice line is on screen somewhere in its beat. This check asks it at the right moment: once the real voice is timed, every number and name must be on screen when the word is said.

```
yt audio picture [cut.json]
```

`yt build` runs it as the `picture` step, after `captions` and before `timeline`. With a real timed voice a miss is an error and the build stops. With a draft voice it is a warning.

## What it needs

- `voice.file` in `video.json` and a timed voice (`yt audio retime ... --write`, see [time-the-voice.md](time-the-voice.md)). It reads the word times from the words file that retime names, and moves each word to the timeline through the same voice pieces the FCPXML and the captions use.
- With no real voice, or one that is not timed yet, the check runs on a draft voice if there is one (below). With neither it prints one line saying so and passes. A draft is never failed for lacking a voice. A voice that changed since the timing is a failure, as in the captions step.

## The draft voice

`yt audio picture --draft` makes a draft voice from the cut's voice lines with macOS `say` (voice and rate from `preview.voice`), with a pause between lines, and transcribes it. The files are `<output>/audio/draft-voice.wav`, `draft-voice.words.json` and `draft-voice.json` (a key of the lines and the voice). Each line is timed to its beat the way `retime` does it, in memory: `retime.json` and `video.json` are never written, so the draft can't pass for the owner's recording. The results are warnings and the build goes on.

A draft voice never goes into a timeline or a final. If `voice.file` points at a draft voice file (`draft-sb-voice-*` or `draft-voice.*` in `<output>/audio`), `yt cut timeline` stops on every build, final or not, before it writes the FCPXML, and the QA rule `draft-voice-in-final` refuses it under `--final`. Neither can be waived. `yt doctor` checks it too.

Later runs, and the build, reuse the draft while the lines are the same. A changed line prints "the draft voice is out of date" and checks nothing until `--draft` is run again. Once a real voice is set and timed, it is used instead and the draft is ignored.

## What it checks

For each voiced beat it finds the numbers and names the line says, with the time of the words in the recording:

- Numbers and names are the ones the line-vs-picture check uses: `numbersIn`, the plain rates and bare counts of `story.numberAllow`, and `namesIn` with `picture.ignoreWords`. A number said as "forty two" or heard as "42" is the same number. A name the transcript split in two words ("kettle wick") is still found.
- Things in the script that were not heard are not checked here. `yt audio script-check` names those.

The text must be on screen at some moment between `beforeSec` before the word starts and `afterSec` after it ends, on the timeline. The window can reach into the next or the previous beat.

- Designed beats (a motion shot in `motion.json` draws them): read from the props, no frames. Text with no reveal time of its own is there from the start. A Lines or Card line, a Deck card or a Notes sheet is there from its `at`, or from the scene's default time (the same defaults the `late-element` rule uses). Text counts when it is on screen at any moment of the window. Every string in the props counts, except timing, file and colour keys. A number counts only under `num`, `number`, `value` or `count`.
- Footage beats: OCR of the source frames under the window, every `ocrStepSec`, read through the verify OCR cache (`<output>/verify/ocr-cache.json`). A footage beat's `numbersShown` and `held` text count for the whole beat, as in the line-vs-picture check.
- A graphic beat with no shot in `motion.json` is read as footage.

## What it says

One line per miss, by timeline time:

```
error: beat 3 "Title card" at 0:05.0: "42" said at 0:05.8 is on screen only from 0:08.2, after 0:07.3 (the window is 0.5 s before the word to 1 s after it)
error: beat 3 "Title card" at 0:05.0: "42" said at 0:05.8 is not on screen between 0:05.3 and 0:07.3 (...); on screen instead: "Result", "all green"
```

Fix by moving the reveal earlier (`at` in the shot), moving the line in the voice (a retake, with the owner), or showing the thing in the picture. Do not add the number to `numbersShown` unless the picture really shows it.

## Things a line names

This check covers numbers and names. A thing (a weapon, a chart, a dish) is checked earlier, on the script: list it in `voice.terms` with `thing: true` and `yt voice lint` warns when a line says it and its beat's picture doesn't name it ([hold-the-script-together.md](hold-the-script-together.md)).

## The built video's own sound

```
yt audio transcribe <the built video>
yt audio said <words.json> [cut.json]
```

It listens to the video itself, so it also works on a draft with the guide voice. Per line: heard whole, inside its own beat, not twice. It exits 1 when a line isn't. A line passes with 80% of its words, because a transcript mishears names, so read the "heard differently" lines too.

## Known limits

- A footage beat whose focus plan crops or dims the text is judged on the whole frame, not on the crop.
- A designed text that leaves the screen early is still counted as shown from its reveal to the end of the shot.
- OCR can misread small text. A beat with proof text in `verify` or `held` that is really on screen can be claimed with `numbersShown`.

## Config

`audio.pictureSync` in `config/defaults.json` (a `video.json` can override it):

- `beforeSec` (0.5): how long before the word starts the text may already be on screen.
- `afterSec` (1): how long after the word ends it may still arrive.
- `ocrStepSec` (0.5): the gap between OCR frames in a footage window.
- `level` (`error`): the level for a real voice. `warn` lists the misses and lets the build go on. A draft voice is always `warn`.

## Name tags that follow the words

A mark in a motion shot (`props.marks`, as in `NameTags`) is timed in seconds from the shot start. When the voice is read again and `yt audio retime --write` moves the words, the mark stays and `yt audio picture` says the name is not on screen.

Anchor the mark to the word it belongs to:

```json
{ "kind": "tag", "label": "ALPHA", "at": 1.2, "out": 3.7, "word": { "beat": 12, "phrase": "Alpha", "offset": -0.1 } }
```

`phrase` is found the way `yt voice when 12 "Alpha"` finds it (`Alpha#2` for the second one); `offset` is optional seconds. After a retime run:

```
yt motion follow-words          # says which marks would move
yt motion follow-words --write  # sets `at` (and moves `out` with it) in motion.json
```

It prints the shots to render again (`yt motion render --only <names>`). `yt voice clone apply` runs it for you after its retime when motion.json has anchored marks. A mark whose word is gone, or whose shot no beat plays, is listed and left as it was. The shot's start comes from the beat that plays it: the overlay or clip whose file is named after the shot, or a `beat` number on the shot.

When a scene uses a mark's `at` to start a transition, add `"reveal": { "duration": 0.5, "fraction": 0.3 }` inside the mark's `word`. The move then starts 0.15 s before the cue, so the reveal lands on the word. Measure the fraction in elapsed time from the move's start, including its easing. A start before the shot is reported and the mark keeps its previous timing.

To check key words against the real frame instead of the screen text, see [check-words-against-frames.md](check-words-against-frames.md) (`yt cut wordframes`).
