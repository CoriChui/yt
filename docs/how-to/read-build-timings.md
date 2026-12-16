# Read the build timings

`yt stats` shows where the time of your rounds went. Run it in the video folder.

```
yt stats
yt stats --since 2026-11-09T14:00Z
yt stats --json
yt stats --idle 20
```

It prints:

- builds: how many ran, how many stopped, and at which step
- median and max seconds per `yt build` step
- motion render runs, and the slowest shots with how often each re-rendered and why (the changed parts of its render key, or forced)
- the QA rules that raised the most errors
- idle gaps between runs longer than 10 minutes (`--idle N` changes the limit)
- what the runs were for, from `--why`

## Where the data comes from

Every `yt build` and every `yt motion render` run appends one line to `timings.jsonl` in `<output>/build/` (`paths.output` in `video.json`, under `paths.outputBase`). A motion render started by a build is not a line of its own: its per-shot times are kept inside the build's `focus` step. QA error counts per rule are kept inside the build's `qa` step.

At the end of a build the screen also shows where the time went: the total, then the motion renders (profile, how many shots rendered or kept, the slowest) and the QA counts or phases. The same text is saved as `<cut list name>-summary.log` next to the step logs, and `yt stats` prints the last build the same way.

The timeline step times its own phases (setup, probe, pad, slow, slates, colour, silent, music, clipSound, loudness, cues, captions, fcpxml, validation, handoff) and writes them under `timeline.phases` in the step stats, so each build row in `timings.jsonl` has them. The step log ends with one line, slowest first (`timeline phases: slow 180.2 s, captions 40.1 s, ...`), and the build summary repeats it. The phases are written also when the step fails.

Set `YT_TIMINGS_DIR` to read and write the file somewhere else. `yt stats --file path/to/timings.jsonl` reads any file.

Add `--why "owner note: zooms"` to `yt build` or `yt motion render` to say what the run is for. It shows in the last list of `yt stats`.
