# Redact a cast

A cast is the asciinema recording of a terminal pane. It can show tokens, keys, your user name, the host name and private paths. Before a stretch of it goes into a video, draw over that text with `yt cast redact`, then render the redacted copy with `yt cast video`.

The channel rule is a solid patch in the surrounding colour, never a blur. The tool follows it: each private character is replaced by a block of the same width, so nothing on the line moves.

## Check first

```
yt cast redact casts/p1.cast --check
```

It lists each find with its time (seconds into the cast and the wall-clock time, the two forms `yt cast video --from` takes), a masked preview and the kind, then a count. A preview shows only the first few characters and the length, like `ghp_****... (40 chars)`. It writes nothing. The exit code is 1 when anything is found, 0 when the cast is clean.

## Redact

```
yt cast redact casts/p1.cast
```

It writes `p1.redacted.cast` and never touches the input. Beside the input is the default, but in a video folder the casts sit in `casts/`, a raw folder that agents never write into. So there the copy goes to the video's output folder instead, `<output>/casts/p1.redacted.cast`, and the tool says so. `-o <file>` picks another place; a path inside a raw folder, or the input itself, is refused.

After writing, it reads the copy's plain text again with its own code and prints `STILL VISIBLE: <masked>` for anything that is left, exiting 1. Don't use a copy that printed one of those.

Then render the copy: `yt cast video <output>/casts/p1.redacted.cast --from 10:42 --to 10:45`.

## What it looks for

- Every line of the video's own `redact-terms.txt` (in the video folder, next to `video.json`), and of each `--terms <file>` you pass. One term per line, `#` starts a comment. Case does not matter, and a space, dash or underscore in a term matches any of the three or none, so `secret project` also finds `SECRET_PROJECT` and `secretproject`. Keep this file out of git when the terms themselves are private.
- Token shapes: `ghp_`, `gho_` and the other GitHub prefixes, `github_pat_`, `glpat-`, `sk-`, `xoxb-`/`xoxa-`/`xoxp-`, `AKIA`, `epidemic_live_`, and a long value after `token=`, `key=`, `secret=` or `Authorization:` (only the value is covered, the name stays).
- This machine's user name, host name (whole and its first part) and home path. Names shorter than 3 letters, and `localhost`, are skipped because they would hit ordinary words.

A term is found when its letters are split over two recorded chunks or broken up by colour codes. It is not found when the program drew it out of order with cursor moves, so read the rendered frames too: `docs/how-to/final-leak-scan.md`.

## What the copy changes

- Each find becomes blocks drawn in the colour the cell shows behind its text: the explicit background colour, the foreground under reverse video, or the theme's background from `cast.theme`. With a named theme (no colours to read), the block is a plain solid one in the default text colour.
- Spaces and line breaks inside a find stay, so the line widths are the same before and after, wide characters included.
- Title, folder and host sequences (OSC 0, 1, 2, 6, 7, 633, and 1337 CurrentDir and RemoteHost) are dropped, the same ones `yt cast video` drops.
- Typed input, markers and the header's title and command are covered too, and the header's `env` is dropped.

## yt cast video refuses an unredacted cast

`yt cast video` runs the same check on the stretch it would render. If anything is found it stops with the list and exit code 1 before any render starts. Redact first, or pass `--allow-unredacted` when you have checked the stretch yourself.

Code: `tools/cast/lib/redact.mjs` (matching and patching), `tools/cast/redact.mjs` (the command), `tools/cast/cast.mjs` (the gate in `yt cast video`).
