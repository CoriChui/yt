# Record a demo cast

How to record a terminal shot later, as a labelled demo, when the original moment was not captured. `yt cast demo` plays a script of steps into an asciinema cast. The voice and the description say it is how the tool works, never the original moment (channel rule: a demo recorded later is fine when it is presented as one).

## The script

A JSON file. `cols` and `rows` set the window size (default 110 x 30). `name` names the file (default: the script's file name). `cwd` is where commands run and files are read from (default: the script's folder). `typeSpeed` is seconds per typed character (0.04), `enterPause` the wait before the command runs (0.3), `linePace` the seconds between output lines (0.05), `prompt` the prompt text.

```
{
  "name": "files", "cols": 100, "rows": 20, "cwd": "~/Games/ra2",
  "steps": [
    { "run": "ls -lh | grep -i mix" },
    { "run": "du -sh .", "speed": 0.06 },
    { "scroll": "bot/src/match.ts", "highlight": true, "pace": 0.03, "after": 0.8 },
    { "print": ["done"] },
    { "pause": 1.5 }
  ]
}
```

- `type`: types the command and presses Enter. No output.
- `run`: types it, runs it in `cwd`, prints what it wrote line by line. `output: [lines]` prints those lines and runs nothing.
- `scroll`: prints a file line by line. `highlight` colours it with `bat` (it must be installed). `pace` and `after` (a wait at the end) are optional.
- `print`: output lines with no command. `pause`: waits.

## Run it

```
yt cast demo files.json
```

It writes `<output>/casts/files-YYYY-MM-DD.cast` (the date is today's) and `files-YYYY-MM-DD.cast.demo.json`, which says it is a demo recorded on that date. It never writes into a raw folder (`--out <dir>` picks another place, and is needed outside a video folder). A second run on the same day needs `--force`.

It checks the cast the way `yt cast redact --check` does, with the video's `redact-terms.txt` and each `--terms <file>`. A find stops the run with the list (masked) and writes nothing. `--redact` draws the finds over first, so the unredacted text never reaches the disk, and writes the `.terms.json` that `yt cast video` reads. A command that prints your home path or user name (a `bat` header does) is a find: use `--redact`, or run it somewhere else.

`--video [--speed N]` renders the MP4 with `yt cast video` next to the cast. Rendering is a heavy job: not while recording.

Code: `tools/cast/lib/demo.mjs` (the script to a cast), `tools/cast/demo.mjs` (the command). See also `docs/how-to/redact-a-cast.md`.
