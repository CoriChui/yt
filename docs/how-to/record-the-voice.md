# Record the voice in takes, and put them together

The owner can read the voiceover in many takes: a line at a time, a run of lines, or a re-take of one line after the rest
is done. `yt voice assemble` puts the chosen takes together into one reading, and the usual voice chain takes it from there.

## The takes

Takes are raw recordings in `voice/takes/` (`voice.booth.takes`): new files only, never written over, locked once closed.
The booth's working state is `<output>/audio/booth.json`: the lines with the time each should be read on the timeline, the
takes with where each one started on the timeline and where it has voice, and the owner's choices per line (approved,
picked, and resets, all by the line's slug). The booth itself (`yt voice booth`) comes in a later step; until then a
booth.json made by hand or by another tool works the same.

Which take reads a line: the approved one, else the picked one, else the newest take with at least 0.5 s of voice in the
line's slot. A guide reading (a file named `draft-guide-*`) is never a take.

## Assemble

```
yt voice assemble
```

It writes `<output>/audio/voice-assembled.wav`: the lines in script order, each one its take's voice plus a little air
(`voice.assemble.airBeforeSec` 0.12 s before, `airAfterSec` 0.25 s after, 10 ms fades), with `gapSec` (0.6 s) of silence
between lines that come from different takes. Lines read in one run of the same take (the next line starts within
`runGapSec`, 1.5 s, of the last one's end) keep the take's own audio between them, so a sentence split across two beats
keeps its pace. `voice-assembled.json` next to it says which take and stretch each line came from.

A stretch of voice that runs past a line's slot (a word read a little late) stays whole with the line that holds most of
it, and the next line does not start with it. This works on the booth's own regions, before the reading is made, so it
never competes with retime's text matching afterwards.

The takes read the cut as it was when they were recorded. If a voice line was edited, added or removed in `cut.json` since then, assemble stops and names it ("line 2 changed since it was recorded: old -> new"): record it again, or reset it in the booth. A line with no take stops it too, and each one is named with its text. `--allow-missing` writes the reading anyway, for a rough
listen only (it lists the changed and missing lines): script-check will then report them.

OBS must not be recording.

## Then

The reading goes through the usual chain ([time-the-voice.md](time-the-voice.md)):

1. `yt audio cleanup <output>/audio/voice-assembled.wav`, then `yt audio loudness <the .clean.wav> --fix`.
2. `yt audio transcribe <the .loud.wav>` (with `--glossary` for names), then `yt audio script-check <words.json>`.
3. `yt audio retime <words.json>`, and `--write` on the owner's yes. Retime places each line on its beat; the times in
   booth.json are only where the owner read it.
4. `voice.file` in `video.json` points at the `.loud.wav`.

Checked on a real episode (2026-11-14): 53 lines from 304 takes assembled into one 5-minute reading; script-check found no
missing and no extra words.
