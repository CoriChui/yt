# Check the export

The final mix comes out of Resolve. You set the master once per project, export into the video's export folder, and run one check on the file before packaging. Agents never upload. No tool rewrites, re-muxes or normalizes an export (owner decision D3, 2026-11-14).

```
yt export check [shorts/<name>/cut.json] [export.mp4|mov] [--json]
```

## 1. Save the master preset, once per project

In the video's Resolve project, open the Fairlight page and set up the master bus:

- a limiter on the master bus with its ceiling at `audio.peakDbtp` (-1 dBTP);
- the loudness meter set to the YouTube target, `audio.targetLufs` (-14 LUFS).

Save it as a Fairlight preset named `yt master` (the name in `resolve.masterPreset`).

From then on the import (`Workspace > Scripts > yt_import`, run by `yt build --resolve`) applies that preset to each new timeline with `Project:ApplyFairlightPresetToCurrentTimeline`, and writes `master_preset=applied` to the import report. The call is in Resolve's scripting docs, but it has not been tried on the owner's Resolve yet (see the owner step below). If Resolve has no such call, or refuses it, the import goes on, the report says `missing` or `refused`, and `yt build` prints one line:

```
Master preset: "yt master" was not applied to the new timeline (...); apply it by hand on the Fairlight page
```

Then load the preset on the new timeline by hand. Set `resolve.masterPreset` to `null` in `video.json` to turn the step off.

### Owner step: the one live check

Once, with a throwaway project open in Resolve 20.2.2.10 (never the video's project): save a `yt master` preset there, run an import into it, and read `master_preset=` in `<output>/resolve-report.txt`. `applied` means the call works. `missing` or `refused` means keep the hand step above. Write the result in this file.

## 2. Export into the export folder

Export the newest timeline whole, from the Deliver page, into `<output>/export/` (`~/Movies/yt/<video>/export/`; the folder is `export.dir`, relative to the output folder). The App Store Resolve can only write under `~/Movies`, which is where the output folder already is.

## 3. Run the check

`yt export check` with no file takes the newest `.mp4` or `.mov` in that folder (dotfiles left out). It runs mixcheck's two ffmpeg scans once, so it refuses while OBS records. Run it after `yt rec stop`.

For a Short, name its list (`yt export check shorts/<name>/cut.json`), run inside `shorts/<name>/`, or give an export file under `<output>/shorts/<name>/`. The check then uses the Short's own timeline record, export folder and `export-check.json` (all under `<output>/shorts/<name>/`), and never touches the long video's.

Each check prints one line, `ok`, `warn` or `fail`, with its numbers. Times are timeline times (`m:ss.s`). The last line is the summary, for example `export check: PASS (2 warnings) for <file>, timeline "<name>"`. Any `fail` exits 1. Warnings do not.

- integrated: loudness of the whole file against `audio.targetLufs` (-14) within `audio.toleranceLu` (1). Fail outside that.
- true peak: against `audio.peakDbtp` (-1). Fail above it.
- range: the loudness range against `audio.lra` (11). Warn only. A wide range means quiet parts may vanish on a phone.
- loudest 3 s: the loudest short-term window and where it sits. If it is more than `audio.mixcheck.maxJumpLu` (6) LU over the integrated loudness, it warns with the time. Integrated loudness is gated (quiet parts below the gate are left out), so the jump number is a little conservative.
- silence: any gap over `audio.mixcheck.silenceSec` (3 s) below `audio.mixcheck.silenceDb` (-50 dB). Warn, with the times.
- clipping: any sample at 0 dBFS. Fail.
- length: the export against the newest built timeline. `yt cut timeline` (and so `yt build`) writes `<output>/build/last-timeline.json` for the main cut: the timeline's name, its length in frames, each beat's place and the cut stamp. That record starts as pending, since Resolve does not have the timeline yet; `yt build --resolve` marks it after a clean import, and an import report for it from the menu script counts too. While it is pending the check stops and says so. It reads the video stream, not the file: an AAC track runs 20 to 50 ms past the picture from its encoder padding. Off by more than 2 frames or 50 ms, whichever is larger (`export.lengthTolerance`), fails and names both lengths. Usually it means an older timeline, or an in and out range on the Deliver page.
- steps: the loudness step between neighbouring beats on the real mix, the same rule as QA's `loudness-step`. While `loudness.maxStepLu` is `null` the largest step is a warning; once a limit is set, every step over it fails.

It refuses, with one line and no record, when OBS records, when no timeline is on record (run `yt build` first), when the export folder is missing or empty, and for a file with no audio track. A file with no sound at all gives one `fail` line, `no sound in this file`.

`--json` prints the same data: `{ file, pass, timeline, checks: [{ name, level, ... }] }`.

## The record packaging reads

Every check that measured writes `<output>/build/export-check.json`: pass or fail, the file's path, size and mtime, the timeline name and the cut stamp. `yt packaging check` reads it and errors, with the command to run, when there is no record, the last check failed, the cut list changed since, the checked file changed or is gone, or a newer export sits in the export folder. So the upload is always the file that passed, of the current cut.

## When it fails

Fix it in Resolve, export again and run `yt export check` again.

- Loudness or true peak: check the `yt master` preset is on the timeline (Fairlight page, master bus). Play the whole timeline with the loudness meter on and bring the mix to -14 LUFS integrated.
- Or let Resolve do it: on the Deliver page, in the audio settings, look for loudness normalisation. The labels differ by version. Set its target to -14 LUFS. Resolve's normalisation and its own meter can disagree (forum reports confirm it), so only the check on the exported file counts.
- Clipping: lower the gain on the loud track or the master. A limiter alone is not enough if the source already clips.
- Length: export the newest timeline, whole. If the cut changed, run `yt build` first.
- A step or a loud 3 s warning: go to the time it names, find the cue, the clip or the music swell, and bring it down.
- A silence warning: check it is meant. Music that ends early or a muted track leaves gaps.

## Just measuring a file

`yt audio mixcheck <file.mp4|wav> [--json]` stays as the plain measurement of any file: the same six mix lines, plus the cut's music lines (cues, cues under the voice, subscription tracks). It knows nothing of the timeline and writes no record, so it does not count for packaging.

The numbers use `audio.mixcheck`, `loudness` and `export` in `config/defaults.json`; a video's `video.json` can override them.
