# Spec: voice lines that run on across beats

Status: approved by the owner on 2026-11-15 ("approve").

## Intent

W2 of the yt audio fold-in (`nes-rebuild/workspace/features/yt-audio/plan.md`; the needs are in `w2-needs.md` there). Episode 1
had voice lines that do not fit "one line, one beat":

1. **One line over several silent beats.** Line 47, "Then I got through rooms 2, 3 and 4, and made it to room 5.", is read
   over four short room shots. Only the first beat has the line. yt judges it against the first shot alone: the speed check
   calls it far too fast, the booth gives the reader one shot of time, and retime wants to slow a 1.5 s shot to 0.3x.
2. **One sentence split across two beats.** Lines 34/35, "For sound, I asked for things the NES could actually play," / "plus
   a test screen so I could hear every one of them." The picture changes mid-sentence on purpose. yt puts lead air before the
   second half and tail air after the first, so the sentence gets a false pause, and the captions break at the cut.

On 2026-11-14 the owner decided how a run-on is marked: "Editor marks it". The editor writes it in the cut list; yt never
infers it from a voiced beat followed by silent ones, so old cut lists play exactly as today.

The third case in `w2-needs.md` (a reading that crosses its own slot's edge) mostly cannot happen in yt, because yt places the
voice by matching the script text (`voiceSpans`, `tools/audio/lib/retime.mjs:29`), not by fixed slots. It is out of scope.

## Goals

1. **Two optional beat fields** in `schema/cut.schema.json`, checked in `readCut` (`tools/roughcut/lib/cut.mjs`):
   - `voiceSpan` (integer 1 to 8) on a beat with a voice line: the line's time runs on through the next `voiceSpan` beats.
     Those beats are the line's **group**. Each must have no voice line of its own and must not be `ownSound` (the line never
     talks over the artifact's own sound); either is an error naming both beats. A span past the last beat is an error.
   - `voiceContinues: true` on a beat with a voice line: its line continues the sentence of the voiced beat just before it
     (the beat right before it, or the last beat of that beat's group). Anything else is an error. Together they are a
     **pair**, read as one sentence.
2. **The speed check uses the group's time.** `voiceoverScript` (`tools/audio/lib/script.mjs`) measures a line's words a
   minute over its whole group, and a pair's two lines together over both beats (groups included). `estimateVoice`
   (`tools/roughcut/lib/voice-estimate.mjs`) measures `over` against the group's end. So a 12-word line over four 1.5 s
   beats passes, and the same line on one beat is flagged.
3. **Retime and tighten work on the group.** `retimePlan` compares the line's need with the group's frames. A slow-down is one
   speed shared by every beat of the group (still bounded by `audio.fit.minSpeed`); a growth is shared across the group's
   beats in proportion to their length, each capped by its own source as today. Tighten treats the group's end as the line's
   beat end. A pair is fitted as one reading across its beats.
4. **A pair sounds like one sentence.** In `voicePieces`, the first half gets no tail air and the second half starts
   `audio.joinGapSec` (new, default 0.1 s, with its why) after the first half's last word, instead of `lead` after its own
   beat start. The picture cut stays where the editor put it, so the second half may start a little before or after the cut.
5. **Captions run on.** `finalCaptions` lets a cue run past its beat's end to the group's end, and does not break a cue at
   the cut between the two halves of a pair.
6. **The booth gives the reader the group's time.** `boothLines` makes the slot end at the group's end less `tail`, and shows
   a pair as one card with the cut point marked, so it is read in one breath (assemble already joins a run within
   `runGapSec`).
7. **Approvals go stale.** `cut-hash.mjs` adds `voiceSpan` and `voiceContinues` to a beat's fingerprint only when set (as
   `voiceAt` and `ownSound` are), and its header comment lists them, with `ownSound`, which it already hashes but does not
   list.
8. **picture-sync needs no change**: it already looks at every beat the words overlap. A test pins that a number said over
   the third beat of a group is checked against that beat's shots.
9. **Docs**: one section in the how-to for writing a cut list's voice, and one line in `agents/editor.md` (mark a run-on with
   `voiceSpan` or `voiceContinues`, never leave it to chance).

## Anti-goals

- An old cut list renders, times, captions and fingerprints differently. Without the two fields every output is byte-equal
  to today's; a test runs retime, voicePieces, captions and the hash on a fixture with and without unused field support.
- yt guesses a run-on from silent beats.
- A run-on line plays over a beat that is `ownSound`.

## Tests (from `w2-needs.md`, ported)

- The speed check over a group: a 12-word line over four 1.5 s beats passes; over one beat it is flagged.
- Retime grows or slows the group, shared across its beats; a group may not reach an `ownSound` beat (readCut error).
- A comma-ended line and its continuation: no tail air at the first half, a 0.1 s gap, one caption cue across the cut.
- Errors: a span over a voiced beat, over an `ownSound` beat, past the end; `voiceContinues` with no voiced beat right before.
- The fingerprint changes when either field is added, changed or removed, and only on that beat.

## Constraints

- No new dependencies. Text in code, docs and commits: plain words, no em-dashes, never the vendor word.
- This session owns `cut-hash.mjs`, `picture-sync.mjs` and `word-times.mjs` while the Remotion phase-out is open; changes
  to them stay small and listed.
- Builds in the worktree `run-on-voice-lines` on `feature/run-on-voice-lines`; merged to main locally after review.
