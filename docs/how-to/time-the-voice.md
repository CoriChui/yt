# Time the cut to the recorded voice

A voice read in many takes is put together first with `yt voice assemble` ([record-the-voice.md](record-the-voice.md)); the steps below then start from its reading.

Record the voice after the cut is locked. A line changed after the take means another take. The owner records. Never record for them. The voiceover skill (`skills/voiceover/SKILL.md`, also typed as `/yt:voiceover`) walks these steps. This page says what each one writes and where.

Every output goes to `<output>/audio/`. Nothing is written into `voice/` or another raw folder, and a take read from a raw folder is locked once read.

## The steps

1. `yt audio script` writes `voiceover.txt` (what the owner reads, one paragraph per voiced beat) in the video folder and the cue sheet `voiceover-cues.md` in `<output>/audio/`. It names the beats that run too fast (more words a minute than `audio.maxWpm`, 180 by default), by timeline time. Fix those lines in `cut.json` and run it again.
2. After the take is in `voice/`: `yt audio cleanup voice/<take>` (add `--deess` if needed). Then, only if the read needs it, `yt audio shape <the cleaned file>` (tempo, pace per line, lift) and `yt audio level <that file>` (every line to the median line): [shape-the-voice.md](shape-the-voice.md). Last, `yt audio loudness <the file> --fix`. The target is `audio.targetLufs` (-14). Do not run any of them while OBS records. The order is assemble, cleanup, shape, level, loudness, transcribe, script-check, retime, tighten: shape and level change the sound, so they come before the words are timed from it.
3. `yt audio transcribe <the loudness-fixed file>` writes a words file and a note of which recording it came from. `--glossary <file>` helps with names the model may mishear. It refuses to replace the words of another recording with the same file name; for a scratch copy, `--out <folder>` writes the files there instead.
4. `yt audio script-check <words.json>` compares what was said with the script. It names every missing, extra or changed word with its time. A changed word in a number or a name is a retake or a script edit. The owner says which.
5. `yt audio retime <words.json>` writes a proposal to `<output>/audio/retime.json` and prints each change by timeline time. For each voiced beat it sets `voiceAt`, the start of the line, with a lead of `audio.lead` (0.25 s) and a tail of `audio.tail` (0.3 s). Where lead, line and tail run past the beat, the beat grows. The extra comes from the source after the beat's `out`, or the slate stays up longer for a placeholder. A beat that is one slice of a continuous recording would replay the next beat's opening if it grew, so it plays slower instead, down to `audio.fit.minSpeed`: [tighten-the-cut.md](tighten-the-cut.md). Show the beats that grow and the lines never heard. A beat grows at its end, so every later beat starts later: the sound cues after it (`sfx`, meme sounds too) move with their beats, each keeping its place in its own beat, and the proposal lists every cue that moves (`cues` in `retime.json`). A cue exactly at a beat's end belongs to the next beat, the same rule the meme insert uses. Studio picks still waiting in `sfx-picks.json` are refused after a `--write` ("the cut was retimed; open the studio again"). Run it again with `--write` only on the owner's yes: that is the one step that changes `cut.json`.
5b. `yt audio tighten` closes the dead air after the lines once they are timed: idle tails trimmed, moving tails sped up, proposal in `<output>/audio/tighten.json`, `cut.json` changed only with `--write` on the owner's yes: [tighten-the-cut.md](tighten-the-cut.md).
6. Set `voice.file` in `video.json` to the same file that was transcribed. After a retake, or after the words are transcribed again, run retime again. The timeline, the captions and the packaging check refuse a voice that is not the one timed.
7. `yt audio captions` writes `captions.srt` (config `captions.srt`) from the real voice, at the same timeline times as the voice track.
8. `yt audio picture` checks that every number and name said is on screen at the word: [check-voice-against-picture.md](check-voice-against-picture.md). `yt build` runs it once the voice is timed.
9. `yt audio times` writes the start of each script word for the motion shots: see [Word times for scenes](#word-times-for-scenes). `yt build` runs it after the picture check.
10. `yt cut preview --focus`, then `yt build`.

## A line that runs on across beats

Some lines don't fit "one line, one beat". The editor marks them in `cut.json`. yt never guesses one from a voiced beat followed by silent ones, so a cut list without these fields plays exactly as before.

- One line over several shots: put `"voiceSpan": 3` on the voiced beat, and its line's time runs on through the next 3 beats (1 to 8). Those beats are its group. They can't have a voice line of their own and can't be `ownSound`, so a line never talks over the artifact's own sound. `readCut` names both beats when one is wrong, and a span past the last beat.
- One sentence split across a cut: give each half its own beat and put `"voiceContinues": true` on the second. The beat right before it must be voiced, or be the last beat of a voiced beat's group. The two halves are one reading.

What changes, all in `tools/roughcut/lib/voice-runs.mjs` terms:

- `yt audio script` measures words a minute over the whole group, and a pair over both beats. A beat inside a group is flagged `runs on`, not `silent`.
- `yt audio retime` fits the line against the frames of all its beats. A growth is shared in proportion to their lengths, each beat capped by its own source. Slices of one recording play slower instead, one speed for all of them, down to `audio.fit.minSpeed`. `voiceAt` goes on the first beat only.
- A pair sounds like one sentence: no tail air after the first half, and the second half starts `audio.joinGapSec` (0.1 s) after the first half's last word. The picture cut stays where the editor put it, so the second half can start a little before or after it.
- Captions run across the cut inside a group or a pair. `yt audio tighten` closes the pause on the group's last beat. The booth gives the reader the group's time and shows a pair as one card with the cut marked.
- Both fields are in the beat fingerprint once set, so moving voice across beats makes the owner's approval stale.

## What the voice changes in the build

- `yt cut timeline` puts the voice on its own audio track: one piece per voiced beat, starting `voiceAt` into the beat.
- `yt cut preview` plays the same pieces. The clips' own sound drops by `audio.duckDb` (-12 dB) under the heard words, with the music's duck ramps, and the Resolve timeline bakes the same curve ([import-into-resolve.md](import-into-resolve.md#the-clips-own-sound-under-the-voice)). A preview older than the recording or `<output>/audio/retime.json` is stale for the gate, so the loudness check always hears the voice. With no `voice.file` the preview is the clips alone.
- The `captions` step of `yt build` rebuilds `captions.srt` once retime has run. The timeline draws it onto a transparent video on a track above the picture, named "Captions (temporary)", because a script cannot place a subtitle clip in Resolve. Turn the track off in Resolve to hide it. `yt cut timeline --no-captions` leaves it out.
- Until the real voice exists, keep the clips' sound flat. Do not bake in a duck for a voice that is not there: it makes a loudness step at a cut. The QA rule `loudness-step` reads the level of neighbouring beats. It warns while `loudness.maxStepLu` in config is `null`, and errors above the limit once one is set.

## Word times for scenes

`yt audio times [cut.json] [--draft]` writes `<output>/audio/word-times.json`. For each motion shot on a voiced beat it holds a list of `{ word, at }`, `at` in seconds from the shot start, one entry per script word that was heard. A word that was not heard has no entry, so nothing is made up. The voice is the timed recording, or a draft voice (`--draft`, made with macOS say) when there is no real one; the file says which. A shot that has `times` in `motion.json` keeps its own. The scenes read the list as the `times` prop of the shot; `tools/audio/lib/word-times.mjs` has `timesProp(config, shotName)` for the motion tool to call.

## Calibrate the word times

`yt audio transcribe` asks whisper for DTW word times (`audio.wordTiming` in config: `dtw`, `preset`, `offsetSec`, `calibrated`). A DTW time sits near the end of a token, so a word start is the previous token's DTW time plus `offsetSec`. A word with no DTW time keeps whisper's plain start. DTW needs flash attention off (`-nfa`), so the run is a bit slower.

`offsetSec` is 0.13 s, calibrated on 2026-11-14 on the owner's real voice (nes-rebuild episode 1, 53 lines). It was 0.14 s, a guess from a macOS say voice. Run `yt audio calibrate <voice> <words.json>` on a reading to measure it again: it uses the words inside lines, because the first word of a line after a pause takes its time from the last token of the line before it, a gap away, and says nothing about the offset. Single words are off by up to 0.2 s either way; the median is what the offset moves. Until `calibrated` is true, transcribe prints a line saying so.

To calibrate by hand with claps instead:

1. Record three known words, spaced out, each with a clap or an OBS marker just before it. Example: clap, "alpha", clap, "bravo", clap, "charlie".
2. Run `yt audio transcribe` on the take and open the words file.
3. For each word, take the time of its clap or marker (from the waveform or the marker time) and subtract it from that word's `start`. Use the clap time plus the gap you left before the word as the true start.
4. Take the median of the three differences. Add its negative to `offsetSec` (a start that is 0.05 s late means `offsetSec` goes down by 0.05).
5. Set `audio.wordTiming.calibrated` to `true` in the video's config, and run transcribe again to check the starts.

## Approved lines

Every voice line must be one the owner approved: [approve-voice-lines.md](approve-voice-lines.md). The format of the files is in [voice-changes.md](../reference/voice-changes.md).
