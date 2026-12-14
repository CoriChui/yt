# Reverse-engineer someone else's video

`yt rea` takes a video that is not ours and makes a package an agent can read: first the story, then the craft. Use it before a scenario, when the idea leans on an outlier.

```
yt rea https://www.youtube.com/watch?v=<id>
yt rea ~/Movies/ref/some-video.mp4 --json
yt rea check <package dir>
yt rea craft <package dir>
```

## Build the package

`yt rea <url|file>` runs `yt study` first (the cuts and shots), then adds the rest. A URL is downloaded with yt-dlp at 480p or less, with its English subtitles (written, else auto). When yt-dlp finds none, a `.vtt` that `yt outliers` already saved for that id (`hook/outliers/subs/<id>.en.vtt` in the video folder, or its cache) is used, and the log says which. For a local file, a `.vtt` with the same name next to it is used. The package is `<output base>/_study/<id>/rea/` (`~/Movies/yt/_study/<id>/rea/` by default). `--out <dir>` picks another base folder. A folder inside a git repo is refused: other people's frames never go in a repo. It is a heavy job: refused while OBS records, ffmpeg runs at utility priority with 8 threads.

What is in it:

- `VIDEO.md`: the card (length, cuts, median shot, has transcript, has story, has craft) and a map of the files in reading order.
- `reader-brief.md`: the job of the reader agent.
- `video/timeline.md`: one line per shot with its start, length, the words said in it (`t:12.4`) and the hints that touch it (`h:3`).
- `sheets/overview-NN.jpg` and `sheets/sheets.json`: about one sheet per 4 minutes, 24 tiles each, the tile number and time printed on every tile. Half the tiles are evenly spaced. Half sit just after the cuts that open the longest shots.
- `transcript.json`: timed lines, over the whole video.
- `hints.json`: loud bursts against the rolling level (laughter, applause, a shout), silences over 2.5 s, holds over 20 s. A hint points a reader at a place. It is never a beat.
- `rea.json`: what the code needs to find the video again.

The thresholds are in `config/defaults.json` under `rea`. They are provisional.

## What the reader agent does

A fresh agent reads `reader-brief.md`, then `VIDEO.md`, the timeline, every sheet (it opens the jpgs and looks), and the hints. It writes `beats.json` in the package:

```
[{ "start": 0, "end": 12.5, "role": "hook", "what": "...", "evidence": ["t:3.2", "s:01-02"] }]
```

Roles: hook, context, info, proof, turn, payoff, cta, mood. Evidence is a transcript line time (`t:12.4`), a sheet tile (`s:01-07`, sheet 1 tile 7) or a hint (`h:3`). yt itself calls no vision model; the reader is an agent.

## What check enforces

`yt rea check <dir>` fails, and lists every problem, when:

- beats.json does not parse, or is empty;
- a role is not in the set;
- start is not before end, or a beat lies outside the video;
- beats are out of order, or overlap the one before by more than 1 s;
- the first beat starts at 30 s or later;
- a beat has no "what", no evidence, or an evidence ref that does not exist in the package.

It warns when no beat is a hook, or the last beat ends over 30 s before the end. On a pass it writes `video/story.md` (the beat sheet, the share of runtime per role, where the turns and payoffs fall) and updates `VIDEO.md`. A failing check removes an old `story.md`, so it never shows a story that no longer passes.

## The optional craft step

`yt rea craft <dir>` runs `rea-video decompose <video> -o <dir>/craft`: captions, sound split, music tempo, voice delivery. The program is `$REA_VIDEO`, else `rea-video` on PATH. yt never installs it. If it is missing, the command prints how to install it in its own venv and exits 1. The story part needs none of it. `yt rea <url|file> --craft` does both in one go.

## Credit

The ideas come from [rea-video](https://github.com/JuneYaooo/rea-video) (Apache-2.0): the story roles per beat, frames sampled by how much the picture changes, sound hints that point at moments, and the layered package for agents. No code is copied. The code is `tools/rea/`; the tests are `tools/rea/test/rea.test.mjs` (a made-up video and a stand-in yt-dlp, no network). The design is `workspace/features/rea/spec.md`.
