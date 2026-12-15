# Check the cut against the real voice timing

With a real voice timed (`yt audio retime <words.json> --write`, which saves `<output>/audio/retime.json`), three checks use the heard words and not an estimate.

- `long-silence` and `opening-silence` (`yt cut story`) take each line's real start and end on the timeline from the saved timing (`tools/roughcut/lib/voice-real.mjs`, read in `analyzeCut`). A beat whose line changed since the timing, or with no timing, keeps the word-count estimate for that beat only. Without a timed voice nothing changes.
- `voice-overlap` (`yt cut story`) warns when one line's heard words run more than 0.15 s into the next line's (`story.thresholds.voiceOverlapSec`, 0 turns it off). It is an error in a final.
- `yt audio retime-check` runs in `yt build` before the captions. It compares the cut's voice lines with the ones the voice was timed for and stops naming the beats whose line changed or was added, or the count of timed lines no longer in the cut. It does not retime by itself: a changed line has no words in the transcript yet. Record or clone the line, transcribe, and run `yt audio retime <words.json> --write`. With no real voice or no timing it passes with one line.
