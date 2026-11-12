# House sound picker

Approved approach, owner, 2026-11-13: a framework page to pick the channel's house sounds by kind, plus an export for outside projects.

## Why

The owner wants one set of regular sounds for the channel (taps, swishes, reveals, fails), chosen once by ear from the licensed library and reused in every video. The first user is nes-rebuild's episode 1. Its 11 effect files are made by a script, which breaks the channel rule "nothing agent-made", and the owner decided to replace them with library sounds (2026-11-13). Episode 1 is not a yt cut, so the sound studio can't open it. Its build rotates through numbered files per role (`<role>-<k>.wav`), so swapping files is enough.

## What it is

- `yt audio sfx house [--max-len S] [--fade S] [--port N]` starts a local page, the same way the studio does (127.0.0.1, token path, idle stop).
- The page has one tab per kind. Default kinds: tap, click, swish, whoosh, reveal, fail, impact, pop. The owner can add a kind by typing a word.
- Each tab lists the library sounds whose words match the kind, house sounds first, then the rest (up to `audio.sfx.house.perKind`, default 16). Each row shows the name, source, licence, length and level, and has Play and a star. A search box inside the tab searches other words for that kind.
- A star puts a sound into the house set under that kind. A second click takes it out. The order of the stars within a kind is the order of the export numbers. The owner can move a starred sound up or down.
- "Play as the build plays it": a switch that plays every sound cut at `--max-len` with a linear fade over the last `--fade` seconds. With the flags given (nes-rebuild: `--max-len 0.9 --fade 0.1`), it starts switched on. Each row still shows the sound's real length, and the row says `cut at 0.9 s` when the sound is longer.
- `yt audio sfx house export <folder> [--kinds a,b,c] [--max-len S]` writes the starred sounds of those kinds (all kinds when not given) as `<kind>-<n>.wav`, with n running from 1 up with no gaps, in star order. The files are 48 kHz wav. A take is cut to its own span. With `--max-len`, nothing is cut, but sounds longer than it are named in the output. It writes a `SOURCES.md` in the folder, with one line per file: `- <file> | <page url> | <licence> | <date> | library <id> (<library file>)`.

## Rules

- `house.json` changes shape. Today it is a list of ids. It becomes `{ "version": 2, "sounds": [{ "id", "kind" }] }`. An old list is read as sounds with no kind. Those show in a "no kind yet" tab and are kept until the owner gives them one. `readHouse` keeps returning a plain list of ids, so the studio's ranking is unchanged.
- Export never overwrites. It refuses a folder that already has any `<kind>-<n>.*` or `SOURCES.md` in it, and it refuses a folder inside a git repo. It makes the folder when it is missing.
- Export refuses while OBS records (it runs ffmpeg). The page does not, since it only plays files.
- Only sounds offered by the index can be starred: licensed, with a full licence record, Freesound CC0 only.
- The house set stays forever-licensed (owner, 2026-11-13). A sound whose licence is a subscription (Epidemic Sound, once the library files such sounds; its licence text contains "subscription") is shown without a star in the picker, refused by the star route, and refused by export. A house set made before such sounds existed is checked again at export.
- Text rules as everywhere: plain short words, no em-dashes, the vendor word never appears.

## Non-goals

- No hook into episode 1's build. nes-rebuild points its `folder` at the export and sets its own `variants` and gains.
- No per-cue picking over picture for outside projects. That stays a later option, if the Resolve check shows it is needed.
- No script-made sounds offered anywhere, including nes-rebuild's `sfx/v2/candidates`.

## What is already there

Reuse the index (`loadIndex`, `wordsOf`, `rankAlternatives`), the house helpers, the sound route, the token server and its path handling, and the page's play code from the studio (`tools/audio/sfx-studio.mjs`, `tools/audio/lib/sfx-studio-page.mjs`). Shared server parts move to one module, not a copy. Promoted names and SOURCES lines follow `tools/audio/lib/sfx-picks.mjs`.

## Calls I made (owner can overrule)

- The default kinds list and 16 sounds per kind.
- `house.json` version 2 with kinds, rather than a second file.
- Export writes its own `SOURCES.md` in the target folder. The foundation's `SOURCES.md` lists cue-folder files only, and exported files are not in the cue folder.
- With `--max-len`, export does not trim. The outside build trims, so its own fade stays in charge.
