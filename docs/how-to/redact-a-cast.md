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

Next to the copy it writes `p1.redacted.cast.terms.json`, which lists the terms files it used. It holds paths only, never the words: relative to the video folder (`redact-terms.txt`), or as `~/...`, so the home path isn't in it. `yt cast video` reads it, so the copy is checked with the same words. If a file it names is gone, `yt cast video` and `yt cast redact` refuse the copy rather than check it with fewer words. They say where the file was: restore it there, or delete the `.terms.json` and run `yt cast redact` on the original cast again.

After writing, it reads the copy again with separate code and prints `STILL VISIBLE: <masked>` for anything it can still match, one line per leftover, exiting 1. Don't use a copy that printed one of those. A clean re-check only means none of the patterns below match the copy's text. It does not prove the picture is clean (see the gaps below), so look at the rendered frames too: `docs/how-to/final-leak-scan.md`.

Then render the copy: `yt cast video <output>/casts/p1.redacted.cast --from 10:42 --to 10:45`.

A long cast is fine: it is read in windows of a few MB. A 100 MB cast takes about 3 seconds and under 1 GB of memory.

## What it looks for

- Every line of the video's own `redact-terms.txt` (in the video folder, next to `video.json`), and of each `--terms <file>` you pass. One term per line, `#` starts a comment. Case does not matter, and a space, dash, underscore or no-break space in a term matches any of them or none, so `secret project` also finds `SECRET_PROJECT` and `secretproject`. The file holds the private words, so keep it out of git: new video folders ignore it, and the tool warns when `git check-ignore` says it is not ignored.
- Token shapes: `ghp_`, `gho_` and the other GitHub prefixes, `github_pat_`, `glpat-`, `sk-`, `xoxb-`/`xoxa-`/`xoxp-`, `AKIA`, `epidemic_live_` and JWTs (`eyJ...eyJ...`).
- The value after a name, with `=` or `:`, quoted or not (`"token": "..."`, `token: ...`, `API_KEY=...`). Only the value is covered, the name stays.
  - After `token`, `api_key`, `apiKey` or `key` (a whole word: `monkey` doesn't count): 16 characters or more that look generated, meaning letters and digits mixed, or 24 or more with a fifth or more capitals (base64). Percent-encoded values like `token=abc%2Bdef...` count. After `key` a dot ends the value, so `Primary key: customer_order_identifier` and `"key": "editor.formatOnSave"` stay readable.
  - After `password`, `passwd` or `secret`: 6 characters or more, anything but spaces and quotes. After `: ` only, one plain lowercase word followed by a space is prose and stays (`Password: required for this account`). After `=` or in a flag it is a password: `--password=supersecret` and `PGPASSWORD=postgresadmin` are covered.
  - A value of 16 digits or more counts as generated too (`token=12345678901234567890`).
  - After `Authorization:` (quoted too): the value after `Bearer`, `Basic`, `token` or `Digest` from 8 characters, a bare value from 16.
- This machine's user name, host name (whole and its first part) and home path. A dash or underscore next to the user name does not hide it, so `testuser-dev` and `my_testuser` are covered too. Names shorter than 3 letters, and `localhost`, are skipped because they would hit ordinary words.

A find counts when its letters are split over two recorded chunks or broken up by colour codes. Text corrected with backspaces is read the way the screen ends up showing it.

A program can wrap a long key onto the next line with a real line break, at any width, so the tool reads every line as going on into the next one. The next line may start with an indent or a box border (`│`), and both lines are covered with the border left in place. It does not join two lines when:
- the line before waits for input, ending in `: ` (`password: `), and the next line doesn't start with a generated-looking word. Word-wrapping programs keep that space and push a key to the next line (`FREESOUND_API_KEY: ` above 40 hex characters), so a next line starting with long hex, a JWT, or 12+ mixed letters and digits is still joined;
- the next line starts a new prompt (`$ `, `% `, `❯ `, `user@host`);
- the next line starts with a whole find of its own, like a second token on its own line.

The price: a key at the end of a line can take the first word of the next line with it. One extra covered word is safer than a readable tail.

## Known gaps

- Text a program draws out of order with cursor moves (the second half first, or a gap filled in later) is not found. Neither the re-check nor the gate sees it.
- A cast recorded on another machine has that machine's user name, host and home path, which the built-ins don't know. Put them in the terms file.
- Your real name, the computer's display name and the git name and email are not built in. Add them to the terms file if they can show up (in `git log`, for one).
- Joining lines can also cover ordinary words: a table row ending in `test` above one starting with `user` reads as the user name `testuser`, and both halves are covered.
- A value after `key` or `token` with no digits and few capitals (a long lowercase passphrase) is read as a name, not a secret. Put such values in the terms file.

## What the copy changes

- Each find becomes blocks drawn in the colour the cell shows behind its text: the explicit background colour, the foreground under reverse video, or the theme's background from `cast.theme`. With a named theme (no colours to read), the block is a plain solid one in the default text colour.
- Spaces, line breaks and borders inside a find stay, so the line widths are the same before and after, wide characters included.
- Title, folder and host sequences (OSC 0, 1, 2, 6, 7 and 633) are dropped, as `yt cast video` drops them. So are the clipboard (OSC 52), all of OSC 1337 and OSC 3008. A link (OSC 8) keeps its text and loses its target.
- Typed input, markers and every text field of the header (title, command, tags, terminal type) are covered too, and the header's `env` is dropped.

## yt cast video refuses an unredacted cast

`yt cast video` runs the same check on the stretch it would render, including the screen replayed before `--from`. It uses the video's `redact-terms.txt`, every `--terms <file>` you give it, and for a redacted copy the terms files named in its `.terms.json`. If anything is found it stops with the list and exit code 1 before any render starts. Redact first, or pass `--allow-unredacted` when you have checked the stretch yourself.

Code: `tools/cast/lib/redact.mjs` (matching and patching), `tools/cast/redact.mjs` (the command), `tools/cast/cast.mjs` (the gate in `yt cast video`).
