# Edit voice lines by words

The owner hears a recorded line and says "start with 'I want'", "drop 'and look the crowd grows with it'", or "that line sounds unfinished, try a fresh take". These commands do that by words, never by hand-typed seconds. The edit is stored next to the cut, resolved to cuts at real pauses, checked by listening again, and kept out of the way of every other line.

Do not run them while OBS records. They need the voice timed first (`yt audio retime <words.json> --write`, see [time-the-voice.md](time-the-voice.md)).

## 1. Say what to change

```
yt voice edit set 6 --start "Since I've got" --said "start beat 6 at since"
yt voice edit set 11 --end "damage" --drop "and look the crowd grows with it"
yt voice edit replace 21 voice/fix21.mp3 --said "triple hit points sounds unfinished"
yt voice edit show
yt voice edit clear 11
```

- `--start "phrase"`: the line starts at this phrase. Everything before it goes.
- `--end "phrase"`: the line ends after this phrase. Everything after it goes.
- `--drop "phrase"`: the phrase goes from the middle (repeat the option for more). A drop at the very end acts like `--end`.
- A phrase said twice in the line must say which: `"the#2"` is the second place.
- `replace` takes a new take of the whole line as a file (a clone's mp3, say). It stands alone: it can't be mixed with the other edits. `--text` is the written text if it differs from the cut's line. This tool never calls a voice service.
- `--said` keeps the owner's words with the edit.

The edits live in `voice-edits.json` in the video folder, keyed by beat number (1 is the first beat of the cut). Edit that file or the commands; both end up the same.

## 2. Render

```
yt voice edit render [--beats 6,11] [--write] [--voice file]
```

For each edited line this:

1. Finds each phrase in the line's words (from the last `yt audio transcribe`).
2. Looks within 150 ms of the word boundary for the quietest 10 ms and cuts there, with a 5 ms fade at each join. If even the quietest 10 ms is louder than -38 dB, there is no pause to cut in: that line is **not done** and the output says where and how loud. Nothing is cut blind.
3. Writes the line to `<output>/audio/line-edits/<beat>.wav`. A `replace` is matched to the old line's loudness (RMS of the samples above 0.01) and gets 70 ms of lead.
4. Listens to the new wav again with whisper and checks that it starts and ends with the asked words (the first and last word must match, and at most one miss in the first and last three). A failed check is reported and the line stays out of the record.
5. Works out the new text: the cut words are taken out of the line, the first letter gets a capital after a start cut, and a tail cut ends with a full stop.

`cut.json` changes only with `--write`, which puts the new text in the beat's `voice`. Render first, `--write` at the end: after `--write` the cut's text no longer matches the words the edit was found in. The record of what was rendered is `<output>/audio/line-edits.json`. A run for some beats keeps the others' records.

## 3. Put it in the recording

```
yt voice edit apply
```

Writes `<output>/audio/voice-edited.wav`: the recording with each edited line put at its own place and the rest of its old slot silent, so no other line moves. A new take longer than the room before the next line is refused and named. Then the usual chain on that file: `yt audio transcribe`, `yt audio retime <words.json> --write` (the silence after a shortened line is what `yt audio tighten` closes), and point `voice.file` at it.

## Where a phrase lands on the timeline

For frame checks:

```
yt voice when 6 "limitless creativity"     beat + phrase -> timeline time
yt voice when --at 1:23.4                  timeline time -> beat, word and the words around it
```

The first prints the time the phrase starts, in the same m:ss.s the Resolve timeline shows, and the seconds it ends. For a line that is rendered but not yet applied it answers as the edit will cut it and says so; once the recording has the edit in it, it reads the real words.

## When it says no

- "is not in the line": the phrase isn't among the heard words. The message lists what was heard. A name whisper writes differently needs the heard spelling.
- "said N times": add `#2`.
- "no pause there": the speaker doesn't stop near that word. Pick a phrase that starts after a breath, or take the cut by hand.
- "starts with ..., wanted ...": the new audio was heard differently. Listen to the wav first; whisper sometimes misses a short first word, and the fix is a different phrase boundary.

Tests: `tools/voice/test/line-edit*.test.mjs`.
