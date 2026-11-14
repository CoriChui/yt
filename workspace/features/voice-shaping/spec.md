# Spec: shaping the voice, and fitting the cut to it

Status: approved by the owner on 2026-11-14 ("Approve"). Reviewed by the yt session: approved, notes folded in.

## Intent

The owner asked (2026-11-14, nes-rebuild session, plan `nes-rebuild/workspace/features/yt-audio/plan.md`, W5) to bring the
voice tools built for nes-rebuild episode 1 into yt. yt cleans a voice, levels the whole file and times the cut to it.
It has no way to:

- even out lines recorded at different distances from the mic (episode 1: a 1.7 dB spread between lines, the owner heard
  the end as "a little quieter");
- speed a slow read up or slow a rushed line, keeping the pitch;
- lift a flat read a little (episode 1: the owner's pitch moved 6.7 semitones a sentence against 9.5 to 12.6 for the
  narrators the owner sent as references);
- close the dead air after a line when its shot runs long (episode 1: 1.26 s median pause between lines against 0.35 s
  for 5M+ narration channels), or give a line more room when its shot is one slice of a continuous recording.

What episode 1 learned, kept here as rules:
- Rubber Band sounded robotic to the owner; Praat's pitch-synchronous speed-up did not. Praat only.
- An intonation lift of 1.8 made the voice hoarse (clarity fell from 10.7 to 9.1 dB); the owner settled on 1.5.
- Shaping one line must never touch its neighbour's audio (a sped-up line once repeated the next line's first syllable).
- Speeding up game footage changes how the game looks; slowing shows less per second. Both stay in limits and are logged.

## Goals

1. `yt audio level <reading>`: every line within 0.5 dB (`audio.level.toleranceDb`) of the median line, at most 3 dB up or
   down (`maxDb`), with 50 ms ramps in the silence around each line. Lines come from the assembled reading's report
   (`voice-assembled.json`: each line's own stretch, so a run of lines read in one take is levelled line by line, not as
   one piece), or for a single take from its words and the script (yt's `voiceSpans`). Writes
   `<input>.level.wav` and prints the spread before and after.
2. `yt audio shape <reading> [--tempo 1.09] [--lift 1.2] [--pace pace.json]`: Praat (through parselmouth, Python in
   `tools/audio/py/`), one line at a time:
   - tempo: every line sped up or slowed by this factor, pitch kept;
   - pace: per-line factors on top (a rushed line slowed, a slow one sped up);
   - lift: each line's own pitch movement widened around its own average (1 is off).
   Defaults: tempo 1, lift 1 (both off). Limits in config with a "why": tempo 0.85 to 1.15, lift at most 1.5. Each line is
   cut out on its own (in the reading, lines are already apart: assemble puts gaps between takes, and a run of lines from
   one take is shaped as one piece), so no line's shaping reaches another's audio. Writes `<input>.shape.wav`.
3. The chain order, in the how-to: assemble, cleanup, shape, level, loudness, transcribe, script-check, retime. Shape and
   level change the audio before it is transcribed, so retime and the word times follow the shaped voice exactly.
4. `yt audio tighten [--write]`: closes the dead air after lines once the voice is timed. For each line whose next line
   starts more than `audio.tighten.targetPauseSec` after it ends:
   - an idle tail (the picture barely moves: mean frame-to-frame change under `motionThreshold`) is trimmed, never below
     `keepSec` after the voice, never below `minBeatSec`, never before a sound cue in that beat;
   - a moving tail (a fall, an animation) is sped up instead, at most `maxSpeed` (1.25), so nothing that happens is lost;
   - a beat marked `ownSound` (below) is left alone.
   It writes `<output>/audio/tighten.json` (every change and why) and prints them by timeline time; `--write` changes
   `cut.json` only on the owner's yes. Sound cues move with their beats (the W1 helper `shiftForGrowth`).
5. `yt audio retime` learns to slow instead of extend: when a beat that must grow is one slice of a continuous recording
   (extending it would replay the next beat's opening, which QA rejects as replayed footage), the beat plays slower
   instead, down to `audio.fit.minSpeed` (0.75; 1 turns it off). Past that it reports the beat as needing a hold or a
   shorter line. Only the single beat slows; sharing a slow-down across a run-on group comes with W2. It fires only where
   extending today would replay footage, which QA already rejects, so good cuts are unchanged. It shows in retime's
   proposal and lands only with `--write`. A beat marked `ownSound` is never slowed.
6. A new optional beat flag, defined once for yt: `ownSound: true` means this beat's own sound is the point (a game's tune,
   a sound test): no voice over it, no trim, no speed change. In this spec: tighten and retime leave it alone, and cut lint
   warns about a voiced beat marked `ownSound`. It goes into the beat fingerprint (cut-hash), because it changes what the
   viewer hears. W2 adds the rule that a run-on line stops at it.
7. Speed changes made by tighten and retime say so in the beat (`speedBy: "tighten" | "retime"` and the factor), so a
   reviewer and the honesty pass see them; QA notes every beat above 1.1 or under 0.9 from them. Approvals on changed beats
   go stale through cut-hash as they do today (`speed` is in the fingerprint; `speedBy` is not, since it only explains it).
8. Word timing calibrated on a real voice: measure whisper's word-start offset against the voice's own onsets on episode 1's
   53 real lines, set `audio.wordTiming.offsetSec`, and mark `calibrated: true`, with the old and new values and the material
   in the config's why. This shifts every scene's word `times`, which is expected. Nothing runs in `sample/`.

## Non-goals

- Rubber Band, or any phase-vocoder stretch.
- EQ and compression beyond yt's cleanup (the owner judged a heavier chain worse in episode 1).
- A cloned voice (plan W11).
- Lines that run on across beats (W2, the yt session); 5 uses it once it lands.

## Settings (config/defaults.json, `audio`)

- `level`: toleranceDb 0.5, maxDb 3, rampSec 0.05.
- `shape`: tempo 1, lift 1, tempoMin 0.85, tempoMax 1.15, liftMax 1.5, with whys (1.8 measured hoarse; the owner's 1.5).
- `tighten`: targetPauseSec 0.6, keepSec 0.35, minBeatSec 1.2, maxSpeed 1.25, motionThreshold 0.3, with whys.
- `fit`: minSpeed 0.75, with a why (1 turns the slow-down off).

## Tests

- level: lines brought into tolerance, a quiet line raised at most maxDb, ramps sit in silence, spread reported; two lines
  read in one run of a take are levelled each on its own.
- shape: tempo shortens each line by the factor (pitch kept, measured), lift widens a line's pitch range, a line's shaping
  never changes a sample outside its own piece, limits refused with the config's why. Skipped when parselmouth is missing,
  with doctor's install line.
- tighten: an idle tail trimmed, a moving tail sped (frame-change measured on a tiny generated clip), a beat with the
  `ownSound` untouched, a cue in a tail stops the trim, nothing written without --write, cues moved with beats, and a cue
  in a later beat moves earlier by exactly the trim (negative growth through shiftForGrowth).
- ownSound and speedBy: a beat whose speed changed through tighten or retime makes its approval stale; adding only
  `speedBy` to an unchanged beat does not; `ownSound` changes the fingerprint; lint warns about a voiced ownSound beat.
- retime slow: a joined slice slows instead of extending (no replayed footage), the minimum respected, a beyond-minimum beat
  reported, minSpeed 1 turns it off, an ownSound beat never slows.
- calibration: the measurement on a fixture with known onsets.

## Docs

- `docs/how-to/shape-the-voice.md` (new): level, shape, the order, what each number does and the limits.
- `docs/how-to/tighten-the-cut.md` (new): tighten and retime's slow-down, with the honesty notes.
- `docs/how-to/time-the-voice.md` and `commands/voiceover.md`: the new steps in order.

## Size and order

Medium to large. Two merges: (1) level, shape, the chain order, calibration; (2) the `ownSound` field (the one cut-hash
change; the yt session is told when it lands), tighten, retime's slow-down, speed notes.
