# yt rea plan

Spec: spec.md. Ideas from rea-video (Apache-2.0), no code copied.

- [x] 1. config/defaults.json: `rea` section (sheet size and spacing, hint thresholds, check limits, font).
- [x] 2. tools/rea/lib/sheets.mjs: pickSheetTimes (half even, half biggest changes), sheetsJson, makeSheets (ffmpeg drawtext labels).
- [x] 3. tools/rea/lib/hints.mjs: parseAstats, burstsFromSeries (rolling median), silences, holds, mergeHints, loudSeries (ffmpeg).
- [x] 4. tools/rea/lib/transcript.mjs: fetch subs with yt-dlp, vttLines over the whole video, local .vtt next to a file.
- [x] 5. tools/rea/lib/package.mjs: timeline.md, VIDEO.md card and map, reader-brief.md.
- [x] 6. tools/rea/lib/beats.mjs: ROLES, validateBeats, storyMd (beat sheet, share per role, peaks and turns).
- [x] 7. tools/rea/lib/craft.mjs: find rea-video ($REA_VIDEO or PATH), run decompose, install note.
- [x] 8. tools/rea/lib/rea.mjs: build(), check(), craft() on a package dir (heavy guard, git guard).
- [x] 9. tools/rea/rea.mjs entry with usage comment; register in tools/yt/lib/dispatch.mjs.
- [x] 10. tests: pure units, made-up video end to end with a stand-in yt-dlp (fixture), no network.
- [x] 11. docs/how-to/reverse-engineer-a-video.md.
- [x] 12. run rea tests, full suite, smoke run on Q0Htihy9p6w.
