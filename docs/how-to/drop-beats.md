# Drop beats

`yt cut drop` takes beats out of the cut list and keeps everything that points at the cut in step. Doing it by hand means touching the sfx times, the music beat numbers and the voice spans too, and it is easy to miss one.

```
cd <video folder>
yt cut drop 22 23 36 --dry-run
yt cut drop 22 23 36
```

Name beats by number from 1 or by label, as `yt cut src` does. `--dry-run` prints the report and writes nothing. A cut list other than `cut.json` goes last.

## What moves

- Voice: a dropped beat takes its own voice line with it. The report prints every line that went, and `editor-notes.md` gets a "Dropped beats" section with the same lines.
- Sfx: `at` is timeline time. A cue after a dropped span moves earlier by the span's length. A cue inside a dropped span is removed and named.
- Music: `from` and `to` are beat numbers. They are renumbered. A cue that lost its first beat starts on the next beat that stayed, one that lost its last beat ends on the last one that stayed, and a cue with no beat left is removed.
- `voiceSpan`: an earlier beat's line that ran on over dropped beats now runs over fewer.

## What it warns about

- A dropped beat owned a line over beats that stay. Those beats are left with no voice line.
- A `voiceContinues` beat lost the beat it continued from.
- A new join: the two beats now next to each other, with a note when both play the same recording and the second starts before the first ends (the game clock steps back) or nearly where it ended.

## Order of work

A snapshot of `cut.json` and `editor-notes.md` is taken first (`yt snap restore <id>` undoes it). The cut list is written, then `yt cut lint` runs. The voice is still timed to the old cut. When a dropped beat had a voice line, the old reading chain still holds that line, so run `yt voice clone apply` (`--dry-run` first) to rebuild it, then `yt build`. When no dropped beat had a line, `yt audio retime --write` is enough.
