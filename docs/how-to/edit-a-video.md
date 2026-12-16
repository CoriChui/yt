# Edit a video

The edit is a cut list, `cut.json`, in the video folder. A fresh editor agent changes it each round (see [Keep token use down](keep-token-use-down.md)), the checks and the QA gate judge it, and Resolve gets a new timeline each round. You give notes with timeline times and judge the result in Resolve.

## A round

Type `/yt:build` with your notes, for example:

```
/yt:build 0:42 the highlight lands on the wrong line; 1:10 too long, cut the install
```

The skill (`skills/build/SKILL.md`) does this:

1. It places each note on the beat at that timeline time.
2. For a new or changed designed shot it starts a fresh motion designer agent, which writes `motion.json` and the scene and renders a draft. It starts a fresh editor agent with the notes and a pointer to the handoff. The editor changes `cut.json`, updates `editor-notes.md`, reports once and ends.
3. A critic agent reads the new cut list and the brief cold, without the editor's reasoning, and the editor answers its points once.
4. `yt build --resolve` runs the whole round and imports the new timeline into Resolve.
5. The reply gives each note and what was done, by timeline time; the gate result; and the exact name of the new timeline, saying whether Resolve has it.

## What yt build runs

In order, stopping at the first failure:

- `lint`: the cut list against its schema; every problem names the beat and its timeline time.
- `story`: the story's shape (artifact share, goal by 0:30, peaks, status lines, connectives, and the by-ear checks: fragments, gag lists, lines cut to the shot), thresholds from `config/defaults.json` (`story`).
- `coverage`: every decision in `scratchpad.md`'s Decisions list maps to a beat (`decisions` on the beat) or an explicit cut (`cuts`, with the reason).
- `verify`: the text each clip names (`verify`) is on screen, and the text inside each voiced clip is read for the next step.
- `honesty`: every beat says what it shows (`evidence`); an illustration or a later demo says so; spoken numbers and names are on screen.
- `focus`: push-in and highlight renders for beats with `fx`.
- `captions`: `yt audio captions` (config `captions.script`) rebuilds `captions.srt` from the real voice once `yt audio retime` has timed it, at the same timeline times as the voice track. Before that it leaves `captions.srt` as it is. Set `captions.script` to `null` in `video.json` to skip the step, or to a node script of your own. The timeline draws `captions.srt` as burned-in subtitles on track V2. Set `captions.overlay` to `false` to leave that track off. A draft build (`yt build --draft`) leaves it off too, since the burned overlay was the slowest part of a final timeline (15 min measured); set `captions.draft` to `true` to keep it in drafts. A Short always has its overlay. A final draws the overlay in 30 s pieces under `out/preview/captions-overlay.mov.chunks/`, keyed by each piece's own cues (text and times from the piece's start) and length, so a change re-draws only the pieces it touches (up to 4 at once) and the pieces are joined without re-encoding. Same picture as one render. The srt is still written, for the upload as closed captions.
- `timeline` also puts the recorded voice on its own audio track when `voice.file` in `video.json` names it (the loudness-fixed file in `<output>/audio/`): one piece per voiced beat, starting `voiceAt` into the beat.
- `timeline`: the FCPXML, checked against Apple's FCPXML 1.9 DTD, and the import hand-off.
- `preview`: one watchable file of the whole cut, each beat's timeline time burned in.
- `qa`: the QA gate on the changed beats (`--all` for every beat).
- `resolve` (with `--resolve`): clicks Workspace > Scripts > yt_import in Resolve and reads its report.

Each step's full output is in `<output>/build/`, and `timings.jsonl` there keeps every round's step times (see [Read the build timings](read-build-timings.md)). `yt build` refuses to run while OBS records.

If Resolve can't be clicked (it's closed, playing back, a dialog is open, or the terminal has no Accessibility permission), `yt build` prints the FCPXML path and the steps to import it by hand, and says Resolve does not have the new timeline yet.

## A draft build

`yt build --draft --resolve` is for the rounds before the owner has recorded or approved the voice. Every step still runs: preview, QA, timeline and the Resolve import. Two kinds of check only warn, and each warning starts with `draft:`:

- `honesty`: a first-person line ("I", "my") that the record does not back.
- `qa`: a voice line that differs from `voice-approved.json` (`voice-approved`).

Everything else stays hard: lint, story, coverage, a spoken number or name the picture lacks, the draft-voice check and privacy.

The timeline is named `<cut name> draft <date> <time>` (a Short's: `<long cut name> short <name> draft <date> <time>`) and its record carries `draft: true`. `yt export check` fails a draft timeline and the packaging check refuses its export, so a draft can never count as final. `--draft` with `--final` is refused.

Use it to show the owner the picture and pacing while the voice is still the stand-in. Never use it for the cut that ships: once the voice is recorded and approved, build without `--draft` and fix what the hard checks say.

## Leaving steps out

`yt build --skip honesty,qa --why "<the owner's words>"` leaves the named steps out of one round. Use it only when the owner says to skip them. `--why` is required, and the build refuses without it. The steps that can go: lint, story, coverage, verify, honesty, focus, retime-check, captions, picture, times, short-render, preview, wordframes and qa. The timeline and the Resolve import never can.

The build prints one line naming what it skipped and why. On a `--final` the skipped steps are also written to the timeline record (`last-timeline.json`, `skipped`), and `yt export check` shows them as a `skipped` warning with the owner's words, so a skipped check never passes silently. A later build without `--skip` writes a fresh record and the warning goes away.

## A clip a frame or two short

When a beat asks for 1 or 2 frames (at the timeline rate) more than its recording holds, `yt cut timeline` plays a padded copy instead of stopping: the last frame held, silence added to the audio, same size and pixel format, x264. It is made once in `<output>/padded/` (the source is never touched) and the build prints one `padded ...` note. More than 2 frames past the end still fails, and it fails in the first seconds, before the colour copies are made. The code is `tools/roughcut/lib/pad-media.mjs`.

## Once per machine

`yt cut install-resolve` copies the import script into Resolve's script folder (the App Store build's sandbox when that is the one installed). Restart Resolve once.

## Running one step

Every step is also `yt cut <step>`, for example `yt cut story` or `yt cut qa --beats 3,5`. `yt motion render` renders the motion list's graphics; `yt motion check` reads them back at phone size.
