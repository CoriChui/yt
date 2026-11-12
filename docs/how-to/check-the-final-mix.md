# Check the final mix

Run this on the file Resolve exports, before the owner uploads it. Agents never upload.

```
yt audio mixcheck <export.mp4|wav> [--json]
```

It measures the whole file as one mix: voice, music, effects and the artifact's own sound together. It does not pull the voice apart from the rest. The rule that no cue is louder than the voice is checked per cue, earlier, by the studio and `yt audio sfx check`.

It runs two ffmpeg scans, so it refuses while OBS records. Run it after `yt rec stop`.

## The lines

Each check prints one line, `ok`, `warn` or `fail`, with its numbers. Times are timeline times (`m:ss.s`). Any `fail` exits 1. Warnings do not.

- integrated: loudness of the whole file against `audio.targetLufs` (-14) within `audio.toleranceLu` (1). Fail outside that.
- true peak: against `audio.peakDbtp` (-1). Fail above it.
- range: the loudness range against `audio.lra` (11). Warn only. A wide range means quiet parts may vanish on a phone.
- loudest 3 s: the loudest short-term window and where it sits. If it is more than `audio.mixcheck.maxJumpLu` (6) LU over the integrated loudness, it warns with the time. That is a jump the viewer will notice.
- silence: any gap over `audio.mixcheck.silenceSec` (3 s) below `audio.mixcheck.silenceDb` (-50 dB). Warn, with the times.
- clipping: any sample at 0 dBFS. Fail.

`--json` prints the same data: `{ file, pass, checks: [{ name, level, ... }] }`.

## When it fails

Fix it in Resolve, then export again and re-run.

- Loudness or true peak: open the Fairlight page, play the whole timeline with the loudness meter on the master bus, and bring the mix to -14 LUFS integrated. Put a limiter on the master bus with its ceiling at -1 dBTP.
- Or let Resolve do it: on the Deliver page, in the audio settings, turn on Normalize Audio and set the target to -14 LUFS (set the true peak ceiling there too if your version has it). Re-run the check, since normalising does not always land inside the tolerance.
- Clipping: lower the gain on the loud track or the master. A limiter alone is not enough if the source already clips.
- A loud 3 s warning: go to the time it names, find the cue or music swell, and bring it down.
- A silence warning: check it is meant. Music that ends early or a muted track leaves gaps.

The numbers use `audio.mixcheck` in `config/defaults.json`; a video's `video.json` can override them.
