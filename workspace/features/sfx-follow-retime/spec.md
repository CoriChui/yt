# Spec: sound cues follow the voice retime

Status: approved by the owner on 2026-11-14 ("go", in the nes-rebuild session and the yt session). Reviewed by the yt session: approved, 4 notes folded in.

## Intent

The owner asked (2026-11-14, in the nes-rebuild session, plan `nes-rebuild/workspace/features/yt-audio/plan.md`, W1):
fold the voice, sound and music work into yt and fix what is half-built. The yt session's review put this first.

The bug: `yt audio retime <words.json> --write` grows every beat whose line, with its lead and tail, runs past the
beat. A beat grows at its end, so every later beat starts later. Sound cues (`cut.json` `sfx`, which includes meme
sounds) are placed by absolute timeline time (`at`), and retime never touches them. So after a retime, every cue
after the first grown beat plays early, by the total growth of the beats before it. Nothing stops it: the QA rule
`sound-off` only warns, and only when a cue lands under no picture change at all.

Episode 1 of nes-rebuild hit the same thing in its own cut tool: after its beats were sped up and slowed down, a
"you fall" thud played 0.77 s after the fall, and a chime landed on a spoken word (2:48 and 2:52). The owner heard both.

Precedent in yt: `tools/meme/lib/insert.mjs` already moves `sfx` times by the length of clips inserted before them,
with a written boundary rule.

## Goals

- `yt audio retime --write` moves every `sfx` cue (meme sounds too) by the growth of the beats before it, so each
  cue keeps its place in its own beat.
- The owning beat of a cue is the beat whose span held `at` before the retime. A cue exactly at a beat's end belongs
  to the next beat and moves with it (the same boundary rule as the meme insert). A cue past the cut's end moves by
  the whole growth.
- The proposal in `<output>/audio/retime.json` lists every cue that moves (old time, new time, owning beat), and the
  printed report says how many cues move, so the owner sees it before `--write`.
- An existing `at` keeps its meaning: a cut list that is not retimed renders exactly as before. No schema change.
- `at` written back as seconds, rounded to milliseconds, the way the meme insert writes it (an `at` given as `m:ss`
  becomes seconds only when it moves).

## Non-goals

- An anchored cue form (`{ beat, offset }` beside `at`). Optional later work (plan W1 b); not needed to fix the bug.
- Moving cues for other cut changes made by hand (a beat lengthened in the editor). Only `retime --write` and the
  meme insert change beat lengths by tool today; a hand edit is the editor's job.
- Music cues: they are placed by beat (`from`, `to`), so they already follow.
- Motion shots: they are placed by beat.

## Design

- One helper in `tools/roughcut/lib/timeline.mjs`: `shiftForGrowth(oldStarts, newStarts)` returns `(t) -> t'`. For a
  time t in the old timeline it finds the owning beat (the last beat whose old start is at or before t, with the
  boundary rule above) and returns `newStart(beat) + (t - oldStart(beat))`. A beat that grows keeps its cues at the
  same offset from its start. Pure and tested on its own.
- `retimePlan` computes `timelineStarts` of the cut before and after its changes and maps every `sfx[].at` through the
  helper. It never adds up `addFrames`: a source that runs short leaves `heldFrames` out of the growth, and the speed and
  `withLength` rounding only show in the real starts. The moves go in its result (`cues: [{ at, to, beat, file, meme? }]`)
  and in its report.
- Where retime sets `voiceAt` on a beat that had none, it sets it to `lead`, which is already the default. So a cue on a
  spoken word inside a beat keeps its place relative to the word.
- Studio picks waiting in `sfx-picks.json` hold absolute times and the cut's stamp from when the studio opened. After a
  retime `--write` the stamp no longer matches, and `yt audio sfx apply` refuses them with "the cut was retimed; open the
  studio again", never applying them at the old times. `music-picks.json` is placed by beat and is not affected.
- `yt audio retime` writes the moves into `retime.json` and, with `--write`, writes the moved cues with the beats in
  one write of `cut.json`.
- The meme insert keeps its own shift (it inserts beats, a different change), but its boundary rule and this one are
  the same rule, and the docs say so.

## Tests (tools/audio/test/retime.test.mjs, tools/roughcut/test)

1. A cue in a beat after a grown beat moves by exactly the growth; a cue in the grown beat itself does not move.
2. A cue exactly at a beat boundary moves with the later beat; a cue past the end moves by the total growth.
3. Two grown beats: a cue after both moves by the sum.
4. A meme sound cue (with `meme`) moves like any cue and keeps its fields.
5. Cues written by `yt audio sfx apply` (studio picks) and by the meme insert, then a retime: all land at the same
   offset in their beats as before.
6. No beat grows: cut.json is unchanged byte for byte, and the report says no cue moves.
7. An `at` written as `m:ss` that moves comes back as seconds; one that does not move is left as written.
8. QA `sound-off`, pure (the qa-sound function on picture change times and cue times, no preview render): a cue that
   sat on its picture change still does after a retime (it would have drifted before the fix).
9. A clip whose source runs short (`heldFrames` > 0): a later cue moves by the real change of its beat's start, not by
   `needFrames`.
10. Pending studio picks after a retime `--write`: `yt audio sfx apply` refuses them by stamp with the message above.

## Docs

- `docs/how-to/time-the-voice.md`, step 5: retime also moves the sound cues after a grown beat, and the proposal lists
  them.
- `docs/how-to/known-problems.md`: remove nothing yet; add that cues placed by hand in Resolve after a retime are not
  moved (yt only moves the cut list's cues).

## Size

Small: one helper, the retime plan and command, tests, one how-to paragraph. No config keys.
