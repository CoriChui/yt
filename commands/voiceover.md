---
name: voiceover
description: Take the owner's recorded voice from the script to the timeline. Writes the script and cue sheet, then cleans, shapes, levels, transcribes and checks the take, times the cut to it on the owner's yes, and makes the final captions. Run it in a video folder once the cut is locked.
argument-hint: "[the take in voice/, when it is recorded]"
disable-model-invocation: true
---

# The voiceover

Take: $ARGUMENTS

Run this in a video folder. Record the voice after the cut is locked: a line changed after the take means another take.

Read the channel's voice file first: `yt channel path voice` prints `voice.md` (a channel without one exits 1, and has no voice file to follow). The script starts from the owner's own spoken take: transcribe it and cut repeats, stalls and dead air only. Plan only the first line. `yt cut story` warns about the opening; it does not refuse.

1. **The script.** `yt audio script` writes `voiceover.txt` (one paragraph per voiced beat, what the owner reads) and the cue sheet in `<output>/audio/`. Show the lines the cue sheet flags too fast, by timeline time, and stop there until the owner has recorded. The owner records in `yt voice booth` (first `yt cut preview --no-voice`, the preview the booth plays); never record for them, and never start the booth for them while they are not there. When they are done, `yt voice assemble` builds one reading from the chosen takes to `<output>/audio/voice-assembled.wav` and names every line with no take or changed since it was recorded (`--allow-missing` is for a rough listen only). A recording made elsewhere, one file in `voice/`, still works: skip the booth and assemble.
   **The cloned voice** (the owner's own clone, decision D1): `yt voice clone revoice` re-voices the assembled reading, or `yt voice clone read` has the clone read the script. Run `--dry-run` first and show the counts; a real run sends text or audio to the voice service, so only on the owner's yes. The chain below then starts at loudness, and after retime `yt voice clone mark --write` marks the cloned beats `synthetic` on the owner's yes. See `docs/how-to/clone-the-voice.md`.
2. **Clean, shape, level.** The order is assemble, cleanup, shape, level, loudness, transcribe, script-check, retime, tighten: the steps that change the sound come before the words are timed from it. `yt audio cleanup <output>/audio/voice-assembled.wav` (or `voice/<take>` for a single recording). Then, only when the owner asks for a faster or livelier read, `yt audio shape <the .clean.wav> [--tempo X] [--lift Y] [--pace pace.json]`; the limits are in config and a refusal quotes why. Then `yt audio level <that file>` when the lines differ in loudness, and last `yt audio loudness <that file> --fix`. All write to `<output>/audio/` and never into `voice/`, and the take is locked once read. Never run any of them while OBS records: wait for it to stop. The agent hook refuses them then, but nothing stops the same commands when the owner types them, so say so if the owner is about to. See `docs/how-to/shape-the-voice.md`.
3. **Transcribe and check.** `yt audio transcribe <the .loud.wav>` (the last file of the chain) (add `--glossary <file>` when the video has names whisper may mishear). It notes which recording the words came from, next to the words file. Then `yt audio script-check <words.json>`. Name every missing, extra or changed word with its time. A changed word in a number or a name is a retake or a script edit; ask the owner which.
4. **Time the cut.** `yt audio retime <words.json>` writes the proposal and prints each change by timeline time. Show the beats that grow, the beats that play slower instead (one slice of a continuous recording; a beat past `audio.fit.minSpeed` is reported as needing a hold or a shorter line) and the lines never heard. Run it again with `--write` only on the owner's yes. Then set `voice.file` in `video.json` to the same `.loud.wav` that was transcribed. After a re-take, or words transcribed again, run retime again: the timeline, the captions and the packaging check refuse a voice that is not the one timed.
5. **Tighten.** `yt audio tighten` proposes closing the dead air after the lines: idle tails trimmed, moving tails sped up (at most `audio.tighten.maxSpeed`), nothing before a sound cue, nothing on a beat marked `ownSound`. Show the changes by timeline time and say which beats play faster; `--write` only on the owner's yes. See `docs/how-to/tighten-the-cut.md`.
6. **Captions.** `yt audio captions` writes the final captions from the real voice to `captions.srt`.
7. **Check.** `yt cut preview --focus` mixes the voice in at its timeline times, and `yt build` runs the gate on it. Report under 10 lines: what changed by timeline time, the gate result, and the timeline name `yt build` prints.

Never invent a line the owner did not say. A gap in the take is said once, in the voice or the description.
