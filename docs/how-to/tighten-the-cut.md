# Tighten the cut to the voice

Once the voice is timed ([time-the-voice.md](time-the-voice.md)), two things can still be off. A shot may run long after its line ends, so the viewer waits in dead air. Or a shot may be one slice of a continuous recording, so giving its line more room would play the next shot's opening again. `yt audio tighten` closes the first. Retime's slow-down handles the second. Neither runs while OBS records, and both change `cut.json` only with `--write`, on the owner's yes.

Run it after `yt audio retime --write`, before the captions: the captions, the voice pieces and the sound cues all follow the beats as they stand.

## Tighten

`yt audio tighten [cut.json] [--write]` reads the voice timing retime saved (`<output>/audio/retime.json`) and refuses without it. For each line whose next line starts more than `audio.tighten.targetPauseSec` (0.6 s) after it ends, it looks at the tail of the line's own beat, from the end of the voice to the end of the beat.

- An idle tail is trimmed. Idle means the picture barely moves: the mean change from one frame to the next, on a 0 to 255 scale, is under `motionThreshold` (0.3). A held frame or a still menu qualifies.
- A moving tail is sped up instead (a fall, an animation), by at most `maxSpeed` (1.25). Nothing that happens is lost. If the cap leaves some of the pause, that pause stays.
- A tail is also sped up, not trimmed, when the next beat goes on from where this one ends in the same recording. Trimming it would jump over footage.

A beat is never cut below `keepSec` (0.35 s) after the voice, never below `minBeatSec` (1.2 s), and never before a sound cue in it: the beat keeps the cue's time plus 0.6 s. A beat marked `ownSound` is left alone. A pause is closed only down to the target, and a pause within 0.1 s of it is left.

It prints every change by timeline time, and the beats it left alone with the reason. The same list goes to `<output>/audio/tighten.json`: per change the beat, the timeline time, trim or speed, the measured tail motion, the pause before and after, and why. Nothing else is written.

`--write` changes `cut.json`: a trimmed beat gets a shorter `dur` (or `out`), a sped-up beat gets a `speed` and `speedBy`, and the sound cues move with their beats (each keeps its place in its own beat, so a cue in a later beat moves earlier by exactly the frames trimmed). Run `yt audio tighten` again and it finds nothing to do.

Placeholders and designed scenes have no footage to measure. Tighten skips them and says so. Shorten those by hand.

## Retime's slow-down

When a line is longer than its beat, retime lengthens the beat from the source after its `out`. If the next beat is a slice of the same recording that goes on from there, that would play the next beat's opening twice, and QA's `replayed-footage` rejects it. So retime plays the beat slower instead. Its source range stays the same, and its timeline length becomes the frames the line needs.

- It slows down to `audio.fit.minSpeed` (0.75). Past that it does not change the beat. It reports "needs a hold or a shorter line", and the owner chooses: shorten the line, hold the last frame in Resolve, or cut the beat from a longer stretch of the source.
- Set `audio.fit.minSpeed` to 1 to turn the slow-down off. Retime then extends the beat as before, and QA flags the replay.
- It only fires where extending would replay footage. Other beats grow as they always did.
- Only the one beat slows. A beat marked `ownSound` is never slowed.
- It shows in retime's proposal and lands only with `--write`.

## Speed is said in the cut

Both tools set `speedBy` next to the `speed` they change: `{ "by": "tighten" | "retime", "speed": 1.12 }`. It only explains the speed. The speed itself is what the approval fingerprint counts, so a beat changed this way needs the owner's look again, while adding only `speedBy` to a beat does not.

Both keep to whole frames: the speed is rounded so the beat takes exactly the number of frames wanted, the same way the timeline counts them.

QA writes a note (`speed-note`, info) for every beat that tighten or retime set above 1.1 or under 0.9 (`qa.speedNote`). Speeding game footage up changes how the game looks, and slowing it shows less each second. Say so in the voice or the description where a viewer could take the footage for real time.

## ownSound

`"ownSound": true` on a beat means its own sound is the point: a game's tune, a sound test. No voice goes over it, tighten and retime never trim or speed it, and `yt cut lint` warns when a beat marked `ownSound` also has a voice line. The clips' own sound is ducked by 12 dB under a voice, so a voiced `ownSound` beat would be heard quieter than it should. The flag is part of the approval fingerprint, because it changes what the viewer hears.
