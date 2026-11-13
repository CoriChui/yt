# Redact a cast

A cast is the asciinema recording of a terminal pane. It can show tokens, keys, your user name, the host name and private paths. Before a stretch of it goes into a video, draw over that text with `yt cast redact`, then render the redacted copy with `yt cast video`.

The channel rule is a solid patch in the surrounding colour, never a blur. The tool follows it: each private character is replaced by a block of the same width, so nothing on the line moves.

## Check first

```
yt cast redact casts/p1.cast --check
```

It lists each find with its time (seconds into the cast and the wall-clock time, the two forms `yt cast video --from` takes), a masked preview and the kind, then a count. A preview shows only the first few characters and the length, like `ghp_****... (40 chars)`. It writes nothing. The exit code is 1 when anything is found, 0 when nothing is.

## Redact

```
yt cast redact casts/p1.cast
```

It writes `p1.redacted.cast` and never touches the input. Beside the input is the default, but in a video folder the casts sit in `casts/`, a raw folder that agents never write into. So there the copy goes to the video's output folder instead, `<output>/casts/p1.redacted.cast`, and the tool says so. `-o <file>` picks another place. A path inside a raw folder is refused, and so is the input itself under any spelling: another case on a case-insensitive disk, a symlink or a hard link to it.

Next to the copy it writes `p1.redacted.cast.terms.json`, which lists the terms files it used. It holds paths only, never the words. `yt cast video` reads it, so the copy is checked with the same words.

After writing, it reads the copy again with separate code and prints `STILL VISIBLE: <masked>` for anything it can still match, exiting 1. Don't use a copy that printed one of those. A clean re-check only means none of the patterns below match the copy's text. It does not prove the picture is clean (see the gaps below), so look at the rendered frames too: `docs/how-to/final-leak-scan.md`.

Then render the copy: `yt cast video <output>/casts/p1.redacted.cast --from 10:42 --to 10:45`.

A long cast is fine: it is read in windows of a few MB, so a 60 MB cast takes about a second and a few hundred MB of memory.

## What it looks for

- Every line of the video's own `redact-terms.txt` (in the video folder, next to `video.json`), and of each `--terms <file>` you pass. One term per line, `#` starts a comment. Case does not matter, and a space, dash, underscore or no-break space in a term matches any of them or none, so `secret project` also finds `SECRET_PROJECT` and `secretproject`. The file holds the private words, so keep it out of git: new video folders ignore it, and the tool warns when `git check-ignore` says it is not ignored.
- Token shapes: `ghp_`, `gho_` and the other GitHub prefixes, `github_pat_`, `glpat-`, `sk-`, `xoxb-`/`xoxa-`/`xoxp-`, `AKIA`, `epidemic_live_` and JWTs (`eyJ...eyJ...`).
- The value after a name: `token`, `key`, `api_key`, `apiKey` (16 characters or more), `password`, `passwd`, `secret` (6 or more), with `=` or `:`, quoted or not (`"token": "..."`, `token: ...`, `API_KEY=...`). Percent-encoded values like `token=abc%2Bdef...` count. After `Authorization:` (quoted too), the value after `Bearer`, `Basic`, `token` or `Digest` counts from 8 characters, and a bare value from 16. Only the value is covered, the name stays.
- This machine's user name, host name (whole and its first part) and home path. A dash or underscore next to the user name does not hide it, so `testuser-dev` and `my_testuser` are covered too. Names shorter than 3 letters, and `localhost`, are skipped because they would hit ordinary words.

A find counts when its letters are split over two recorded chunks or broken up by colour codes. It also counts when a program wrapped it onto the next line with a real line break: the next line may start with an indent or a box border (`│`), and both lines are covered with the border left in place. Text corrected with backspaces is read the way the screen ends up showing it.

## Known gaps

- Text a program draws out of order with cursor moves (the second half first, or a gap filled in later) is not found. Neither the re-check nor the gate sees it.
- A cast recorded on another machine has that machine's user name, host and home path, which the built-ins don't know. Put them in the terms file, or pass a terms file with them.
- A key that a program wrapped at less than the terminal width, with no box border, and whose first line is already a whole key on its own, is covered on that first line only. A break counts as a sure wrap when the line before it reaches within 8 cells of the terminal width or ends at a box border. At any other break a match that is already whole stops there, so a key that ends a short line doesn't take the next line's first word with it.
- Your real name, the computer's display name and the git name and email are not built in. Add them to the terms file if they can show up (in `git log`, for one).

## What the copy changes

- Each find becomes blocks drawn in the colour the cell shows behind its text: the explicit background colour, the foreground under reverse video, or the theme's background from `cast.theme`. With a named theme (no colours to read), the block is a plain solid one in the default text colour.
- Spaces, line breaks and borders inside a find stay, so the line widths are the same before and after, wide characters included.
- Title, folder and host sequences (OSC 0, 1, 2, 6, 7 and 633) are dropped, as `yt cast video` drops them. So are the clipboard (OSC 52), all of OSC 1337 and OSC 3008. A link (OSC 8) keeps its text and loses its target.
- Typed input, markers and every text field of the header (title, command, tags, terminal type) are covered too, and the header's `env` is dropped.

## yt cast video refuses an unredacted cast

`yt cast video` runs the same check on the stretch it would render, including the screen replayed before `--from`. It uses the video's `redact-terms.txt`, every `--terms <file>` you give it, and for a redacted copy the terms files named in its `.terms.json`. If anything is found it stops with the list and exit code 1 before any render starts. Redact first, or pass `--allow-unredacted` when you have checked the stretch yourself.

Code: `tools/cast/lib/redact.mjs` (matching and patching), `tools/cast/redact.mjs` (the command), `tools/cast/cast.mjs` (the gate in `yt cast video`).
