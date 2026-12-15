# Point one beat at a new clip

A media key in `cut.json` can be played by several beats. In an animated story a rewrite often leaves a built clip on three beats: one keeps it as built, one is a planned change, one is a new shot standing in. Changing the file of that key changes all three, so fixing one beat quietly changes the others.

## Give the beat its own clip

```
yt cut src <beat> <file> [cut.json] [--in <seconds>]
```

`<beat>` is the beat's number, its full label ("S05-08 F-SCREEN") or the shot id its label starts with ("S05-08"). The file must exist.

- When the beat's key is used by that beat alone, the key is pointed at the new file.
- When other beats share the key, the key is left as it is. The beat gets a new key of its own, named by its shot id (or `beat-<n>`), with `-2`, `-3` added when that name is taken.
- `--in` sets where the beat starts in the new clip.

It prints what changed and which beats still play the old key, then run `yt cut lint`. The code is `tools/roughcut/lib/cut-src.mjs`.

## What lint warns about

Two warnings in `yt cut lint` (`tools/roughcut/lib/media-share.mjs`):

- A media key shared by beats in different states: their `standin` reasons differ, or one has none. Each beat is named with its state. Give the beat that should change its own key with `yt cut src`.
- A beat whose clip file carries another shot's id ("S03-01 F-SCREEN" plays `S02-01.mp4`) and is not marked as a reuse. A planned reuse says so with `"reuse": "S02-01"` on the beat, or "built clip S02-01" in its note. A new shot gets its own clip.

Both are warnings, not problems: a reuse that is meant and marked is fine.

## Shot ids after a scenario rewrite

The clash this guards against: a rewrite keeps the built clips of S02 for another day and also writes a new S02-01. The new beat points at `shots/S02-01.mp4`, which is the old picture, and the storyboard shows it as if it were the new shot. The safe pattern is in `agents/scenario-writer.md` (Shot ids after a rewrite): reuse lines name the built id, new clips are built in their own folder, and new beats carry `"standin": "new shot not built yet"` and a key of their own. The storyboard then draws those beats a stand-in tile (`docs/how-to/judge-a-storyboard.md`).

See also `docs/how-to/drop-beats.md` (take beats out and keep sfx, music and voice spans in step) and `docs/how-to/unmark-a-beat.md` (a marked Telestrator clip back to its raw footage).
