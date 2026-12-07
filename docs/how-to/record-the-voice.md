# Record the voice in takes, and put them together

The owner reads the voiceover in the booth (`yt voice booth`), in many takes: a line at a time, a run of lines, or a re-take
of one line after the rest is done. `yt voice assemble` puts the chosen takes together into one reading, and the usual voice
chain takes it from there. Never record for the owner.

A channel whose `voice.md` says the owner talks freely (Agent Devlog) does not use written lines: see
[talk-over-the-picture.md](talk-over-the-picture.md) (`yt voice free`).

## The booth

```
yt cut preview --no-voice      # once per cut change; the preview the booth plays, with no voice track
yt voice booth [--port N]
```

Before the booth the owner reads the whole talk aloud (`yt voice talk --aloud`, [hold-the-script-together.md](hold-the-script-together.md)).
In lines mode the booth prints a warning when they haven't, or when a line changed since, and starts anyway. To record against a
cut with more room around each line, see [pace-a-cut-before-the-voice.md](pace-a-cut-before-the-voice.md).

It prints a link; open it in the browser on this Mac (the path holds a random token, and the page is only reachable from this
Mac). The port is a free one unless you pass `--port`, so two video folders can be open at once. The booth does not mind OBS
recording (it is the owner's own session); making guide readings does, and waits.

The preview must have no voice track: a preview with the `say` draft voice or a recording on it would talk over the owner and
land in the take. The booth refuses a preview with a voice, and a stale one (the cut changed since), and prints the command.
Music and sound effects stay in it.

What the page does:

- The cut plays on the left. The script is on the right, one line per beat that has a `voice`, scrolling past a reading arrow
  at the cut's own pace. A line's time is its beat's start plus `voiceAt` (else `audio.lead`); it ends at the beat's end minus
  `audio.tail`. A rail beside each line fills as it passes the arrow, and the line lights while it is yours to say.
- Click a line to put the playhead on it. R records from the playhead (a take that starts on a line's first frame gets
  `voice.booth.runUpSec`, 2 s, of run-up). Space plays and stops, J goes back 5 s, the arrows step a line, O loops the current
  line, L plays just its take. Optional three beeps before a line that follows a pause.
- Words light up as they are said, from macOS's on-device speech recognition (`tools/voice/listen/listen.swift`, built once
  with `swiftc` into `voice.booth.listen`; nothing leaves the Mac). A saved take is transcribed again from its file, and those
  words drive the playback, the missed-word check and the tone read-out (level, pace in words a minute, pitch range).
- A take streams to disk while it records, so a crash or a reload loses at most the last second. One that stops getting audio is
  saved after 6 s, and one left open is saved when the booth starts again.
- Per line: its takes show as buttons (click one to hear it and use it), A approves the line (or takes the approval back),
  Reset line forgets its takes, Reset all starts a fresh list. Nothing deletes a recording; the old list is kept as
  `<output>/audio/booth.<time>.json`. With "skip approved lines" on, recording jumps over approved lines.
- The one exception: `voice.booth.keepOldTakes: false` in `video.json` (default `true`). Then a new take of a line becomes its
  take (its pick and approval go) and the line's older takes are deleted for good, lock and all. A take that is still another
  line's take stays. The rule is `dropOldTakes` in `tools/voice/lib/booth-state.mjs`.
- No guide or preview sound reaches a take: while recording, the page mutes the cut (and the beeps) unless "headphones on" is
  ticked. Without headphones the cut is silent during a take.

If a voice line changes in `cut.json` while takes exist, the next `yt voice booth` sets that line's takes aside (the audio
stays) and says so, so the line shows as not recorded. A line that only moved in time is noted, because its take was read at
the old time.

## Guide readings (optional)

To hear one way to say a line, a local voice model (Kokoro through mlx-audio, on the Mac's GPU; nothing leaves the Mac) reads
each line at its beat's pace. They are only for the owner to hear. Set it up once (`yt doctor` prints this line too):

```
uv venv ~/Library/Caches/yt/voice/tts --python 3.11 && VIRTUAL_ENV=~/Library/Caches/yt/voice/tts uv pip install mlx-audio "misaki[en]"
```

The environment path is `voice.booth.guidePython`, the voice `voice.booth.guideVoice` (`am_liam`, the liveliest of the model's
US voices when measured). The booth reads the lines that have no guide yet when it starts (not while OBS records), and the
"Make guides" button reads them again with the voice picked in the menu. A line that runs longer than its slot at normal
speed is read faster, up to 1.3x. How names are said comes from `voice.pronounce` (default `pronounce.json` in the video
folder): a JSON object of written word to how to say it, for example `{"Ghidra": "Geedruh"}`. Edit it and press Make guides.

Guides are draft files, `<output>/audio/guides/draft-guide-<line slug>.wav` with an index `guides.json`. The name makes the
rule draft-voice-in-final stop one from reaching a final. A guide is never a take: it cannot be picked, approved or assembled.
Each guide is transcribed like a take, so its words light up in time while it plays (G plays the current line's guide).

## The takes

Takes are raw recordings in `voice/takes/` (`voice.booth.takes`): new files only, never written over, locked once closed.
The booth's working state is `<output>/audio/booth.json`: the lines with the time each should be read on the timeline, the
takes with where each one started on the timeline and where it has voice, and the owner's choices per line (approved,
picked, and resets, all by the line's slug). The booth writes it; a booth.json made by hand or by another tool works the same.
Each take is a file `seg-0001.wav`, `seg-0002.wav`, ... numbered after every file already in the folder, 48 kHz 24-bit mono,
copied in with no overwrite and locked (`chflags uchg`, as for every raw recording) once closed. The stream being recorded
lives in `<output>/audio/booth-open/` until then, so `voice/` only ever gets finished files.

Which take reads a line: the approved one, else the picked one, else the newest take with at least 0.5 s of voice in the
line's slot. A guide reading (a file named `draft-guide-*`) is never a take.

## Assemble

```
yt voice assemble [--allow-missing]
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

1. `yt audio cleanup <output>/audio/voice-assembled.wav`, then, if the read needs it, `yt audio shape` and `yt audio level` ([shape-the-voice.md](shape-the-voice.md)), then `yt audio loudness <the last file> --fix`.
2. `yt audio transcribe <the .loud.wav>` (with `--glossary` for names), then `yt audio script-check <words.json>`.
3. `yt audio retime <words.json>`, and `--write` on the owner's yes. Retime places each line on its beat; the times in
   booth.json are only where the owner read it.
4. `voice.file` in `video.json` points at the `.loud.wav`.

Checked on a real episode (2026-11-14): 53 lines from 304 takes assembled into one 5-minute reading; script-check found no
missing and no extra words.
