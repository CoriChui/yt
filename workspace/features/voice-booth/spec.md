# Spec: a voice booth, and one voice track from many takes

Status: approved by the owner on 2026-11-14 ("approve"). Reviewed by the yt session: design approved, 5 notes folded in.

## Intent

The owner asked (2026-11-14, nes-rebuild session, plan `nes-rebuild/workspace/features/yt-audio/plan.md`, W3 and W4):
fold the voice work built for nes-rebuild episode 1 into yt. yt has no way to record the voice: the owner records one take
outside yt into `voice/`, and everything after that (cleanup, loudness, transcribe, script-check, retime, captions, picture)
works on that one file. A line changed after the take means reading the whole thing again.

nes-rebuild built a recording booth over five days of real use (about 45 commits, 2,257 lines with its listener and
tests): the cut plays with the script scrolling like a teleprompter past a reading arrow, the words light up as they are
said, a take can be one line or a run of lines, takes are kept per line, the owner approves or picks one per line, and
guide readings by a local voice let the owner hear one way to say a line. Its assembler builds one voice track from the
chosen takes.

This spec brings the booth into yt as `yt voice booth`, and the assembler as `yt voice assemble`, built so the rest of
yt's voice chain stays exactly as it is: assemble writes one reading (the chosen takes in script order), and the existing
cleanup, loudness, transcribe, script-check and retime steps take it from there. So the preview, the captions, Resolve and
picture sync keep one source of truth (`voicePieces`), as the yt session asked.

## Goals

1. `yt voice booth [--port N]` opens a local page that records the owner's voice against the cut. It takes a free port
   by default (port 0, printed), like the studio and house pages, so two video folders can be open at once:
   - the cut's preview plays with no voice track (music and effects are fine): a preview made with the `say` draft voice
     would talk over the owner, so the booth builds or asks for a voiceless one and refuses a voiced or stale one;
   - the script scrolls past a reading arrow, one line per voiced beat, each line at its time on the timeline (beat start
     plus `voiceAt`, or `audio.lead`);
   - a count and a streamer before a line that follows a pause; words light up as the owner says them (a local speech
     listener, macOS);
   - record, stop, play a take, loop a line, previous / next line, back 5 s; space plays and stops, R records;
   - a take can cover one line or many; takes stream to disk while recording, so a crash loses nothing;
   - per line: its takes, approve one, or pick one; reset a line or all lines without deleting any recording;
   - a tone read-out per line (level, pace in words a minute, missed words from the listener);
   - no guide or preview sound reaches a take: the page's playback is muted while recording, unless headphones are on.
2. Takes are raw recordings: new files in `voice/takes/`, never written over, locked with `protect()` once closed. The
   booth's working state (take list, which take each line uses, approvals) lives in `<output>/audio/booth.json` (with every other audio output), never in
   `voice/`. A guide file can never be chosen as a take.
3. Guide readings: a local voice model (Kokoro through mlx-audio, on the Mac) reads each line at its beat's pace, only for
   the owner to hear. A pronunciation list (`voice.pronounce`, a small JSON in the video folder that the owner edits) says
   how to say names. Guides are draft files: `draft-voice.mjs` learns the name `draft-guide-*`, so the existing rule
   draft-voice-in-final (never waived) blocks a guide from any final. While a guide plays, its own words light up (the
   guide is transcribed like a take).
4. `yt voice assemble` builds one reading from the chosen takes: `<output>/audio/voice-assembled.wav`, the lines in script
   order, each one its take's voice plus a little air (0.12 s before, 0.25 s after, 10 ms fades), with a gap of
   `voice.assemble.gapSec` (0.6 s) between lines that come from different takes. Lines read in one run in the same take
   keep the take's own audio between them, so a sentence split across two beats keeps its natural pace, and a report of which take and stretch each line came from
   (`voice-assembled.json`). Then the owner runs the existing chain on it (cleanup, loudness, transcribe, script-check,
   retime), and `voice.file` points at its `.loud.wav` as today.
5. Line ownership across edges: a stretch of voice (between pauses) that crosses a line's region belongs to the line whose
   region holds most of it, so a word read a little past its slot stays whole with its own line and the next line does not
   start with it (episode 1, line 33). The booth's playback of a line uses the same rule. It acts on the booth
   recording's own regions, before the reading is made, so it never competes with retime's text-matched spans afterwards.
6. The take for each line: the approved one, else the picked one, else the newest take with voice in the line's region.
   A line with no take is named in the report, and assemble stops (a reading with a missing line would break script-check);
   `--allow-missing` writes it anyway for a rough listen.
7. Doctor checks the listener (Swift, built once into the cache), the microphone permission, and the guide voice's Python
   environment, with the one command that fixes each.

## Non-goals

- Shaping the voice (pace, intonation, per-line levelling, tighten): plan W5, its own spec.
- A cloned voice: plan W11, its own spec.
- Recording on camera through OBS: the booth records the voice only; OBS keeps Mic/Aux muted as today.
- Lines that run on across beats: plan W2 (the yt session). Until it lands, the booth gives a line its own beat's time;
  after it, the run-on time.

## Design

- Code moves from nes-rebuild `tools/voice/` into yt `tools/voice/`: `booth.mjs` (the server, from server.mjs),
  `lib/booth-page.mjs` (the page, from page.html), `lib/lines.mjs` and `lib/follow.mjs` (line regions, take assignment, the
  word follower; pure, tested), `listen/listen.swift`, `py/guide.py` (like `tools/meme/py`), and `lib/assemble.mjs`.
- assemble is .mjs (the maths is pure: regions, ownership, air, gaps), reading audio through ffmpeg. nes-rebuild's
  assemble.py placed takes on the timeline; here it writes a reading instead, and yt's retime does the placing.
- The cut, the lines and their times come from yt's own readers (`readCut`, `timelineStarts`, `voiceAt`), not the
  captions file nes-rebuild used.
- Settings under `voice.booth` (port 0, a free port; 47811 only as a `--port` example, a 2 s run-up before a take started mid-cut, guide voice `am_liam` with a "why":
  the liveliest of the model's US voices, measured 2026-11-13), `voice.assemble` (air before and after, gap), and
  `voice.pronounce`.
- The page talks to the server over one local port; nothing leaves the Mac.
- Renders and heavy jobs refuse while OBS records (`isRecording`); the booth itself does not refuse (recording the voice
  is the owner's own session), but guide making does.

## Tests

- lines: regions, a take that starts in one line's region and runs through the next, take choice (approved, picked,
  newest), reset keeps recordings (ported from nes-rebuild, 142 lines of tests).
- follow: the word follower lights words in order, skips fillers, recovers after a missed word (ported, 68 lines).
- ownership: a stretch 0.94 s past the region edge goes whole to its line, and the next line starts after it.
- one run, two lines: two lines read in one take keep the take's own audio between them (no 0.6 s gap); lines from
  different takes get the gap.
- a guide file is never chosen as a take; recording with guide playback on and no headphones is muted or refused.
- the booth refuses a preview with a voice track, and a stale one.
- assemble: script order, air and gaps, the report, a missing line stops it, `--allow-missing`.
- guides are draft files: draftVoiceProblems names a `draft-guide-*` file given as voice.file, and one named in the cut.
- the booth server: starts on a fixture video folder, serves lines with their times, writes a take into `voice/takes/`
  and locks it, never writes into `voice/` otherwise.
- doctor: the three checks, each with its fix command.

## Docs

- `docs/how-to/record-the-voice.md` (new): open the booth, record, approve, guides and pronunciations, assemble, then the
  existing chain.
- `commands/voiceover.md` step 1: the owner records in the booth (still never for them); step 2 starts from the assembled
  reading.
- `docs/how-to/time-the-voice.md`: a pointer to assemble.

## Size and order

Large. Two merges:
1. assemble, lines and ownership, the data model, the draft-guide name, tests (usable on nes-rebuild's existing takes).
2. the booth server and page, the listener, guides, doctor checks, the how-to.
