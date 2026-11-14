# Shape the voice

Two steps between cleanup and loudness: `yt audio shape` changes the pace and the pitch movement of each line, and `yt audio level` brings every line to the same loudness. Both are off or harmless by default, both write to `<output>/audio/`, and neither touches `voice/`. Do not run them while OBS records.

## The order

assemble, cleanup, shape, level, loudness, transcribe, script-check, retime, tighten.

Shape and level change the sound before it is transcribed, so the word times and retime follow the voice as it ends up. Run them after transcribe and the times are for a voice that no longer exists. Each step reads the file the last one wrote: `voice-assembled.wav`, then `.clean.wav`, then `.clean.shape.wav`, then `.clean.shape.level.wav`, then `.loud.wav` from `yt audio loudness --fix`.

## Where the lines are

Both commands work on one line at a time, so they need to know where each line sits in the file.

- After `yt voice assemble` they read its report, `voice-assembled.json` (found next to the file, or in `<output>/audio/`, whatever steps the name has gone through). A run of lines read in one take is one piece in that report, and level still measures each of its lines on its own.
- `yt audio shape` writes `<name>.shape.lines.json` with the lines' new places (a speed change moves them). The next step reads that one first.
- For one take with no report: `--words <words.json>` (from `yt audio transcribe` on that take) and the cut's script give each line's first and last word. `--cut` names another cut list. `--lines <file>` names a report or lines file directly.

## Level

`yt audio level <file>` measures every line with ffmpeg's EBU R128 loudness and brings each to the median line. It prints the lines it moved and the spread (5th to 95th percentile) before and after. It writes `<name>.level.wav`.

Settings, `audio.level` in config:
- `toleranceDb` 0.5: a line this close to the median is left alone.
- `maxDb` 3: no line moves more than this, up or down. A line that needs more is printed with "retake it": it was read from another distance or in another way, and a bigger gain only lifts its noise.
- `rampSec` 0.05: the gain changes over 50 ms, in the silence around the line. Where two lines touch, the change happens at the quietest spot between them, never in the middle of a word.

Lines under 0.4 s are not measured. Each line's `why` is in the config.

## Shape

`yt audio shape <file> [--tempo 1.09] [--lift 1.2] [--pace pace.json]` writes `<name>.shape.wav`. Praat does the work (through parselmouth, Python in `tools/audio/py/shape.py`), one piece at a time. A piece is audio that was laid down whole: a line, or a run of lines read in one take.

- `--tempo` speeds every line up (above 1) or slows it down (below 1). The pitch stays. Limits 0.85 to 1.15.
- `--pace` is a file like `{ "4": 1.05, "9": 0.92 }`: a factor per line, on top of the tempo. A rushed line gets a factor under 1, a slow one over 1. The tempo times the factor must stay inside 0.85 to 1.15.
- `--lift` widens each line's own pitch movement around that line's own average. 1 is off. Limits 1 to 1.5.

With no option nothing is shaped and the command says so. The defaults in `audio.shape` are tempo 1 and lift 1.

Every number outside a limit is refused, and the refusal quotes the config's `why`. What episode 1 measured:
- Praat's speed change kept the voice natural from 0.85 to 1.15. Rubber Band, or any phase vocoder, sounded robotic. They are not used.
- A lift of 1.8 made the voice hoarse (clarity fell from 10.7 to 9.1 dB). The owner settled on 1.5.
- Shaping one line must never reach another. Each piece is cut out on its own. A piece that gets longer uses the silence after it, up to 50 ms before the next piece. A piece that gets shorter leaves the rest of its old place silent. Every sample outside the pieces is copied unchanged.

Speeding up the voice leaves more silence after each line. `yt audio tighten` closes it once the cut is timed to the words ([tighten-the-cut.md](tighten-the-cut.md)), so do not shorten the silence here.

## Install Praat's Python

`yt doctor` has a "shape voice" line. The command looks for parselmouth in `audio.shape.python` (when set), then in the guide voice's environment (`voice.booth.guidePython`), then in `python3`. The install line is in doctor's output: `VIRTUAL_ENV=~/Library/Caches/yt/voice/tts uv pip install praat-parselmouth numpy`. Without it the tests for shape are skipped and `yt audio shape` stops with that line. Level needs only ffmpeg.

## Calibrate the word times

`yt audio calibrate <voice> <words.json>` compares whisper's start of each word inside a line with the moment the voice comes back after the short quiet stretch before it, and prints the median and the spread. It is how `audio.wordTiming.offsetSec` was set: see [time-the-voice.md](time-the-voice.md#calibrate-the-word-times).
