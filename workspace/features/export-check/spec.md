# Spec: master settings in Resolve and a check on the export

Status: approved by the owner on 2026-11-15 ("approve"), with the recommended answer to every open question.

## Intent

W10 of the yt audio fold-in (`nes-rebuild/workspace/features/yt-audio/plan.md`). The final mix comes out of Resolve, where the
owner judges and exports. D3 (2026-11-14), the owner: "your recommendation", which was **b**: "Fairlight master settings in the
Resolve project, plus `yt export check` (mixcheck on the exported file). No tool rewrites an approved export." Option a (a tool
re-muxes the export's audio with a limiter and loudnorm) is out unless the owner asks for it.

yt already measures an export: `yt audio mixcheck` (`tools/audio/lib/mixcheck.mjs`, `docs/how-to/check-the-final-mix.md`)
judges loudness against `audio.targetLufs` (-14), true peak against `audio.peakDbtp` (-1), range, the loudest 3 s, silences and
clipping. What is missing: the master settings in the project, a check that the file is the export of the newest cut, the
loudness steps between beats on the real mix, and a record that packaging can read.

## Goals

1. **Master settings, once per project.** The owner saves one Fairlight preset by hand, `yt master`: a limiter on the master
   bus with its ceiling at `audio.peakDbtp`, and the loudness meter set to the YouTube target. `yt_import.lua` applies it to
   each new timeline with `Project:ApplyFairlightPresetToCurrentTimeline` (listed in Resolve's scripting docs) and writes the
   result to the import report. First step of the build: check that call on the owner's Resolve 20.2.2.10 with a throwaway
   project; if it is missing or refused there, the import prints one reminder line and the how-to keeps the hand step.
   Config: `resolve.masterPreset` ("yt master", with a why; null turns it off).
2. **`yt export check [file]`**, a new command (`tools/export/export.mjs`, in the dispatcher). Without a file it takes the
   newest .mp4 or .mov in `<output>/export/` (`export.dir`, new key, with a why: the App Store Resolve writes only under
   ~/Movies). It runs, in one pass over the file:
   - mixcheck's checks, unchanged (reuses `measureMix` and `judgeMix`);
   - the length against the newest built timeline: `runTimeline` writes `<output>/build/last-timeline.json` (timeline name,
     length, cut stamp). The video stream is measured, and more than 2 frames or 50 ms off (the larger, `export.lengthTolerance`) is a fail naming both lengths (widened after review, 2026-11-15: AAC padding);
   - loudness steps between beats on the export, with `loudnessSteps` (`tools/roughcut/lib/qa-guards.mjs`) and
     `loudness.maxStepLu` (still null, so the largest step is a warning, as in QA; the plan sets it once two episodes give data).
3. **Output** in mixcheck's format, one `ok`/`warn`/`fail` line each, timeline times only, then
   `export check: PASS (2 warnings) for <file>, timeline "<name>"`. Any fail exits 1. `--json` prints the same data.
4. **A record.** A pass or fail is written to `<output>/build/export-check.json` with the file's path, size, mtime and the cut
   stamp. `yt packaging check` reads it: no record, a record for another file or an older cut, or a failing record is an error
   with the one command to run.
5. **Refusals**: while OBS records (two ffmpeg scans); a file with no audio stream; no built timeline on record.
6. **Docs**: `docs/how-to/check-the-final-mix.md` becomes the export how-to (save the preset, export into `export/`, run the
   check); `yt audio mixcheck` stays as the plain measurement. One line in `commands/packaging.md`.

## Anti-goals

- Any tool that writes, re-muxes or normalizes an export (D3 option a), or touches an export the owner approved.
- Running the check inside `yt build`: the export does not exist then.
- Choosing a value for `loudness.maxStepLu` now.

## Tests

- A synthetic export at -14 LUFS and -1.5 dBTP passes; at -10 LUFS fails integrated; a 0 dBFS sample fails clipping.
- Length: one frame off passes, two frames off fails with both lengths in the message.
- The newest-file pick, a missing folder, a file with no audio, and the OBS refusal each give their one line.
- The record: packaging errors with none, with a record for an older cut stamp, and with a failing record; passes with a
  fresh passing one.
- `importFile` carries `masterPreset`; the Lua call is guarded so an older Resolve logs one line and goes on.

## Constraints

- No new dependencies. Reuse mixcheck's ffmpeg arguments; no third scan.
- Keys added only under `audio`, `export` and `resolve`. Plain words, no em-dashes, never the vendor word.

## Open questions for the owner

1. Export into `~/Movies/yt/<video>/export/`? Recommended: yes. The check then finds the newest file without a path.
2. Should packaging block (error) without a passing export check? Recommended: yes. Upload is the last gate.
3. May the import apply the `yt master` preset to every new timeline on its own? Recommended: yes. A new timeline then never
   misses the limiter, and the preset is one you saved yourself.
