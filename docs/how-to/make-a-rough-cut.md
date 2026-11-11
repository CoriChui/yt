# Write a cut list

The cut list, `cut.json` in the video folder, says beat by beat which recording or render plays and where. `yt cut lint` checks it against `schema/cut.schema.json`; `yt build` runs every check on it (see [edit-a-video.md](edit-a-video.md)). The sample's `cut.json` is a working example.

## The top

- `name`: the timeline's name in Resolve; each import adds the date and time.
- `fps`, `width`, `height`: the timeline. Defaults come from `config/defaults.json` (`timeline`).
- `media`: short keys to files, for example `"A": "~/Movies/yt/<slug>/raw/session.mp4"`. Beats use the keys.
- `story`: `artifact`, `use` and `claim` in plain words, plus optional `thresholds` that override the story checks for this cut.
- `music`: cues, each with `src`, `from` and `to` (beat numbers), and optional `gain`, `fadeIn`, `fadeOut`, `in`.
- `cuts`: decisions from `scratchpad.md` that were cut on purpose, each `{ "decision": "D3", "why": "..." }`.

## A beat

Every beat has a `label`. Then one of:

- footage: `src`, `in` (a timecode such as `1:27:51`, `27:51` or seconds), and `dur` (seconds) or `out` (a timecode), with optional `pad`, `speed` and `mute`
- a placeholder: `placeholder` (seconds). The timeline shows a slate naming the missing shot, and the gate fails until it is filled.
- a graphic: `src` pointing at a motion render, with `"type": "graphic"`

The fields the checks read:

- `evidence`: what the picture really is: `footage`, `cast`, `log`, `report`, `render`, `illustration` or `demo-later`. An illustration says "illustration" in its heading or its voice line; a demo recorded later says so in the voice.
- `voice`: the spoken line. Every number and name in it must be on screen: in `numbersShown`, `verify`, the graphic's own text, or the text OCR finds in the clip. A number that is not on screen is an error in `yt cut story` and in `yt cut honesty`. Plain rates need no picture: the phrases in `story.numberAllow` (config, `video.json` can override) are skipped. Each is a case-insensitive regular expression, and `{number}` stands for a numeral or a spoken number. The defaults cover rates ("sixty times a second", "twenty-four frames per second") and bare counts of things: a number and a plural noun, like "a hundred lines", "three agents" or "40 files". Measurements are still checked: percentages, money, time spans and durations, multipliers ("three times faster"), scores, points, versions, and a number with no noun after it. The count pattern is a negative lookahead over those unit words, so add a unit to it to check more, or drop the entry to check every number. Add a phrase only for a rate or count the viewer needs no picture for.
- `voiceAt`: where the voice line starts, in timeline seconds from the beat start. `yt audio retime` sets it from the real recording (the lead, 0.25 s by default) and lengthens a beat whose line runs over; it changes `cut.json` only with `--write`.
- `verify`: text that must be on screen during the clip (with `search`, the seconds around the clip to look in).
- `fx`: the push-in and highlight: `zoom`, `target`, `isolate` (`match`, `fail` or `ink`), `kind`, `blur`, `blurText`, `hide`, `drift`, `pop`, `stage`. There are no label chips; facts go in the voice or a graphic's heading.
- `shows` (`artifact`, `process`, `explain`, `card`, `person`), `peak` (`reveal`, `fail`, `twist`, `difference`, `joke`, `quote`), `goal`, `built`: the story checks read these.
- `decisions`: the scratchpad decisions this beat carries out, for example `["D1"]`.
- `refrain`: the beat repeats an earlier picture on purpose (the same-graphic check lets it through).
- `qa`: `{ "allow": ["rule-or-family"], "why": "one specific line" }` waives a gate rule for this beat. Privacy rules can't be waived, and a waiver needs its reason.

## Times

Every report prints a beat as `beat 3 "label" at 0:07.5 (source A 1:27:51)`: the first time is the timeline, the one in brackets is the recording. Give and expect timeline times; they come from one place (`tools/roughcut/lib/timeline.mjs`) with the same frame rounding as the FCPXML.

## Safe ranges

`yt cut verify --sweep` reads whole recordings for leak words (`privacy.leakWordsFile` in `video.json`, a file outside the repo) and frozen stretches. It writes `<output>/verify/safe-ranges.json`, and `yt cut lint` then warns about every beat that crosses an unsafe span. The sweep is slow and refuses while OBS records.

## Which cut list a file was made from

`yt cut preview` writes a stamp beside the preview (`<preview>.cut-stamp.json`), `yt cut timeline` writes it into the Resolve import file (`cutHash`), and the QA report carries it too. The stamp is the fingerprint from `tools/roughcut/lib/cut-hash.mjs`: it changes when a beat, a recording, the music or a motion shot changes, and not when you only rename a label or a note. `yt cut qa` fails the gate on a preview with another stamp or none (`stale-preview`), and `yt build --resolve` will not click in an import file whose stamp is not the cut list's now. The fix is always to run the build again. Tools that make their own previews call `cutStampOf`, `writeStamp` and `checkStamp` from `tools/roughcut/lib/stamp.mjs`.

Only the video's main cut, `cut.json`, writes `next-import.lua`. Any other list (an options cut, a test cut) writes `next-import-<list name>.lua`, and `yt build --resolve` refuses it. To import such a list on purpose, copy its file over `next-import.lua` yourself.

## The voice in the preview

Once the voice is recorded and timed (`voice.file` in `video.json`, then `yt audio retime <words.json> --write`), `yt cut preview` plays each beat's piece of the recording where the timeline has it: the beat start plus `voiceAt`, the same pieces the FCPXML voice track gets. The clips' own sound drops by `audio.duckDb` (-12 dB) while the voice speaks. A preview older than the recording or `<output>/audio/retime.json` is stale for `yt cut qa`, so the gate's loudness check always hears the voice. With no `voice.file` the preview is the clips alone, as before.

To fix a few beats without a full build, see [fix-one-beat.md](fix-one-beat.md).

To choose between ways of doing a beat before rendering any, see [preview-options.md](preview-options.md).

To add or change a designed shot (cards, quotes, pictures, decks), see [render-motion-graphics.md](render-motion-graphics.md).
