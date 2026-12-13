# Check the export

The final mix comes out of Resolve. You set the master once per project, export into the video's export folder, and run one check on the file before packaging. Agents upload only as Private, on the owner's yes (`yt youtube upload-private`). No tool rewrites, re-muxes or normalizes an export (owner decision D3, 2026-11-14).

```
yt export check [shorts/<name>/cut.json] [export.mp4|mov] [--json]
```

## 1. The master preset

The master bus wants a limiter with its ceiling at `audio.peakDbtp` (-1 dBTP) and the loudness meter set to the YouTube target, `audio.targetLufs` (-14 LUFS).

The import tries to apply a Fairlight preset named in `resolve.masterPreset` (default `yt master`) with `Project:ApplyFairlightPresetToCurrentTimeline`. That call only takes a Fairlight timeline preset, one that `Project:GetFairlightPresets` lists (from Resolve's scripting README and the preset files on disk, 2026-11-30; not tried in a running Resolve). A preset saved from the Limiter plugin's own preset menu is a plugin preset: it sits under `Preferences/Fairlight/Presets/PLUGIN/Limiter_.../yt master.dat` in Resolve's folder and is never listed, which fits Resolve refusing it on every import. The script API has no call to add a plugin to the master bus or to load a plugin preset, so this part cannot be automated that way.

The import now lists the Fairlight presets first. A name that is not listed is reported once per import as `master_preset=absent`, the call is not made, and `yt build` prints one line:

```
Master preset: "yt master" is not a Fairlight timeline preset in this Resolve (...), so it was not applied; set the master bus limiter by hand (...)
```

Do this by hand on the new timeline: Fairlight page, master bus, open the Limiter and pick its `yt master` preset (the one you saved), and set the loudness meter to -14. If you save a real Fairlight preset of that name from the Fairlight presets library, the import applies it and writes `master_preset=applied`. Set `resolve.masterPreset` to `null` in `video.json` to turn the step and the line off. A Resolve that cannot list presets still tries the call, and `refused` or `missing` print the older line.

## 1b. The render queue

A final build (`yt build --final --resolve`, for a Short too) also adds a render job to Resolve's render queue on import. It does not start it. Open the Deliver page, check the queued job and click Render. A draft build, or a build without `--final`, queues nothing.

The job takes:

- the Deliver preset: `resolve.renderQueue.preset` (default `yt youtube`) for the long video, `resolve.renderQueue.shortPreset` (default `yt short 1080x1920`) for a Short. Save them once on the Deliver page. On 2026-11-30 only `yt short 1080x1920` was saved on this Mac, so a long video's final build reports `no-preset` until `yt youtube` is there too. The queueing has run against a fake Resolve in the tests, not yet in the real one. The Short preset is H.264, 1080x1920, 30 fps, about 31 Mbps, AAC 320, audio normalised to -14 LUFS (the loudness is part of the preset; the script API has no setting for it).
- the folder: `export.dir` (`<output>/export/`), the same folder `yt export check` reads.
- the file name: the timeline's name, with `:` and `/` turned into `.` and `-`.
- the size and frame rate of the cut, over whatever the preset says.

The build prints `Render queued in Resolve: preset "...", file ...`, or one line when the preset is missing or Resolve refused (`render_queue=no-preset` or `failed` in `resolve-report.txt`). Importing the same final twice queues two jobs; delete the extra one in the queue. `resolve.renderQueue.on` false turns it off.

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
- dropouts are stretches of 20 ms to 1 s at or below -80 dBFS with sound on both sides. The check warns at the timeline position. Listen there for a lost join or an intentional cut in the sound. Silent starts and tails are excluded.
- clipping: any sample at 0 dBFS. Fail.
- length: the export against the newest built timeline. `yt cut timeline` (and so `yt build`) writes `<output>/build/last-timeline.json` for the main cut: the timeline's name, its length in frames, each beat's place and the cut stamp. That record starts as pending, since Resolve does not have the timeline yet; `yt build --resolve` marks it after a clean import, and an import report for it from the menu script counts too. While it is pending the check stops and says so. It reads the video stream, not the file: an AAC track runs 20 to 50 ms past the picture from its encoder padding. Off by more than 2 frames or 50 ms, whichever is larger (`export.lengthTolerance`), fails and names both lengths. Usually it means an older timeline, or an in and out range on the Deliver page.
- steps: the loudness step between neighbouring beats on the real mix, the same rule as QA's `loudness-step`. While `loudness.maxStepLu` is `null` the largest step is a warning; once a limit is set, every step over it fails.

It refuses, with one line and no record, when OBS records, when no timeline is on record (run `yt build` first), when the export folder is missing or empty, and for a file with no audio track. A file with no sound at all gives one `fail` line, `no sound in this file`.

`--json` prints the same data: `{ file, pass, timeline, checks: [{ name, level, ... }] }`.

## The record packaging reads

Every check that measured writes `<output>/build/export-check.json`: pass or fail, the file's path, size and mtime, the timeline name and the cut stamp. `yt packaging check` reads it and errors, with the command to run, when there is no record, the last check failed, the cut list changed since, the checked file changed or is gone, or a newer export sits in the export folder. So the upload is always the file that passed, of the current cut.

## When it fails

Fix it in Resolve, export again and run `yt export check` again.

- Loudness or true peak: check the `yt master` preset is on the timeline (Fairlight page, master bus). Play the whole timeline with the loudness meter on and bring the mix to -14 LUFS integrated. When the whole mix is off by a few LU, set `audio.masterGainDb` (below) instead of the master fader, so the next import has it too.
- Or let Resolve do it: on the Deliver page, in the audio settings, look for loudness normalisation. The labels differ by version. Set its target to -14 LUFS. Resolve's normalisation and its own meter can disagree (forum reports confirm it), so only the check on the exported file counts.
- Clipping: lower the gain on the loud track or the master. A limiter alone is not enough if the source already clips.
- Length: export the newest timeline, whole. If the cut changed, run `yt build` first.
- A step or a loud 3 s warning: go to the time it names, find the cue, the clip or the music swell, and bring it down.
- A silence warning: check it is meant. Music that ends early or a muted track leaves gaps.

## Just measuring a file

`yt audio mixcheck <file.mp4|wav> [--json]` prints the same mix checks, plus the cut's music lines (cues, cues under the voice, subscription tracks). Its times are relative to the file. Use `yt export check` to save the record that packaging reads.

The numbers use `audio.mixcheck`, `loudness` and `export` in `config/defaults.json`; a video's `video.json` can override them.

## Raise or lower the whole mix

`yt cut qa` (and so `yt build`) prints what the mix measures on the preview and what the export should measure:

```
mix: the preview measures -16.0 LUFS (target -14 +/- 1); audio.masterGainDb 2 in video.json would land on it
```

`audio.masterGainDb` in `video.json` adds that many dB to every sound the build puts on the long video's timeline: the voice, the music, the effects, the clip sound and the beats' own sound. A muted beat stays muted. It is a volume on each clip, so leave Resolve's master fader at 0 or the gain counts twice. The preview itself is not raised. The limiter on the master only pulls peaks down, so a pushed export can measure a little under the prediction; `yt export check` is the measurement that counts.

Raising the mix is the owner's call. A Short doesn't take it: its sound is mixed on its own.
