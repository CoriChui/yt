---
name: voiceover
description: Take the owner's recorded voice from the script to the timeline. Writes the script and cue sheet, then cleans, levels, transcribes and checks the take, times the cut to it on the owner's yes, and makes the final captions. Run it in a video folder once the cut is locked.
argument-hint: "[the take in voice/, when it is recorded]"
disable-model-invocation: true
---

# The voiceover

Take: $ARGUMENTS

Run this in a video folder. Record the voice after the cut is locked: a line changed after the take means another take.

1. **The script.** `yt audio script` writes `voiceover.txt` (one paragraph per voiced beat, what the owner reads) and the cue sheet in `<output>/audio/`. Show the lines the cue sheet flags too fast, by timeline time, and stop there until the owner has recorded. The owner records in `yt voice booth` (first `yt cut preview --no-voice`, the preview the booth plays); never record for them, and never start the booth for them while they are not there. When they are done, `yt voice assemble` builds one reading from the chosen takes to `<output>/audio/voice-assembled.wav` and names every line with no take or changed since it was recorded (`--allow-missing` is for a rough listen only). A recording made elsewhere, one file in `voice/`, still works: skip the booth and assemble.
2. **Clean and level.** `yt audio cleanup <output>/audio/voice-assembled.wav` (or `voice/<take>` for a single recording), then `yt audio loudness <the .clean.wav> --fix`. Both write to `<output>/audio/` and never into `voice/`, and the take is locked once read. Never run either while OBS records: wait for it to stop. The agent hook refuses them then, but nothing stops the same commands when the owner types them, so say so if the owner is about to.
3. **Transcribe and check.** `yt audio transcribe <the .loud.wav>` (add `--glossary <file>` when the video has names whisper may mishear). It notes which recording the words came from, next to the words file. Then `yt audio script-check <words.json>`. Name every missing, extra or changed word with its time. A changed word in a number or a name is a retake or a script edit; ask the owner which.
4. **Time the cut.** `yt audio retime <words.json>` writes the proposal and prints each change by timeline time. Show the beats that grow and the lines never heard. Run it again with `--write` only on the owner's yes. Then set `voice.file` in `video.json` to the same `.loud.wav` that was transcribed. After a re-take, or words transcribed again, run retime again: the timeline, the captions and the packaging check refuse a voice that is not the one timed.
5. **Captions.** `yt audio captions` writes the final captions from the real voice to `captions.srt`.
6. **Check.** `yt cut preview --focus` mixes the voice in at its timeline times, and `yt build` runs the gate on it. Report under 10 lines: what changed by timeline time, the gate result, and the timeline name `yt build` prints.

Never invent a line the owner did not say. A gap in the take is said once, in the voice or the description.
