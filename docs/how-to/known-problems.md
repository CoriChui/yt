# Known problems

Things that went wrong in earlier edits, what the code does about each now, and what you still do by hand. Each was checked against the code on 2026-11-11.

## The import

"Built" is not "imported". The last line of `yt build` says whether Resolve has the new timeline and names it. Without `--resolve`, or when the click fails, it says Resolve was not touched. Say the same to the owner. Details: [import-into-resolve.md](import-into-resolve.md).

Resolve drops clip names, markers and a trailing gap from an FCPXML. The `yt_import` menu script adds the markers back. Captions travel as a picture on their own track, because a script cannot place a subtitle clip.

An options or test cut list must never replace the main import. Only `cut.json` writes `next-import.lua`. See [cut-stamps.md](../explanation/cut-stamps.md).

The App Store build of Resolve reads only `~/Movies` by itself. `yt cut timeline` prints a note when its file is outside it.

## Times

The timeline is not the sum of the beats' `dur`. A beat at speed 2 takes half its `dur` (`tools/roughcut/lib/timeline.mjs`). Take every time that must match the timeline from a report, which prints timeline times first, and never add up `dur` by hand.

## Stale pictures

A preview, a contact sheet or an import file from an older cut list is refused by stamp, and the gate turns a preview older than a render or the voice into an error. Rebuild the preview. See [cut-stamps.md](../explanation/cut-stamps.md).

`yt cut beat` checks layout data only. It never rebuilds the preview and does not run the length rule, so an old preview is no fault there. Before a full gate, run `yt build` or `yt cut qa --gate` on a fresh preview. A `--changed` gate keeps the flags of the beats that did not change, so the full gate (`yt build --all`) is the authoritative one.

The sketch preview shows "now" pictures from the cut's last preview video. It refuses when that video and the cut list differ in length by more than `preview.maxLengthDiffSec` (0.5 s). That happens while a build is running or when the cut list changed since the last build. Build first, then sketch ([preview-options.md](preview-options.md)).

`yt cut timeline` alone does not rebuild captions. It draws `captions.srt` as it is. A caption can then sit over the wrong picture after a retime. `yt build` runs the `captions` step first, so use it.

The preview has the beat's timeline time and label burned in at the bottom. It is for watching, never an export.

## Footage

A covered or hidden window gives only a few new pictures a second. A recording of it plays as a slideshow. The QA rules `source-choppy` (an error: less than `qa.source.minPicturesPerSec` over a beat) and `frame-drops` catch it, and `yt rec` has a watchdog that measures new pictures per second while it records (`rec.watch`). Keep the window in front. You cannot fix a bad recording afterwards. Cut around it, or waive the rule with a reason.

A capture can freeze for minutes and still look like footage. `yt cut verify --sweep` finds frozen stretches, and the screen has words like "thinking" or "loading" (`qa.pixels.busyWords`) that mark a stall rather than a held result. `yt cut lint` warns about beats that cross a frozen or choppy span.

A raw recording whose picture changes less than once a second is a held picture. Cut it short, or give the beat a `held` label whose text is on screen. The `still-picture` rule is an error on `artifact` and `person` beats over 3 s, and the label is not a waiver: the error stays unless the text is on screen.

A beat can freeze for 1 to 3 s without `still-picture` firing (its window is 3 s): a hold that repeats the last frame of the card before it. The `frozen-frame` rule reads the longest run of unchanged frames (warning from 1 s, error from 2 s). Cut the hold or give the shot motion; a `still-picture` waiver does not cover it, and any waiver lapses when its beat changes.

A reply or quote card with no voice on it is `reply-card-silent`: add a line, run the one before over it with `voiceSpan`, or write `silent: "<why>"` on the beat. A stretch of the cut with no voice longer than `story.thresholds.silenceLongSec` (3 s) is `long-silence`; shorten it, or mark a planned quiet hold with `quiet: "<why>"`.

Game footage can carry a full-frame flash (a red hit flash for 2 or 3 frames, every second or two) and a clip shorter than its slot can be played again from its start by a build script. Both slipped past QA once and were found by eye. `full-frame-flash` reads the mean colour of every preview frame and flags a burst of 6 frames or fewer where the whole frame jumps in brightness or turns one colour (a warning for one, an error for two or more in a beat). Mark a designed flash with `"flashOk": true` on the beat. `picture-loops-back` flags a footage beat whose picture jumps back to a frame it showed over 0.5 s earlier. `yt` never loops a clip: a short preview part holds its last frame and the timeline refuses a read past the end of the file. Start the clip earlier in the recording instead. `slow-mo-held-frames` flags a beat marked `"slowmo": true` (or at a speed under 1) whose frames repeat: slow-mo is the recording played at speed 1.

A clip whose own sound is unwanted needs `mute: true`. The timeline then plays a silent copy, and focus renders and previews carry none.

## Privacy

Blur stays readable to OCR and to people. Private text is covered with a solid patch in the surrounding colour ([add-focus-moves.md](add-focus-moves.md)).

Leak words in a script that is not Latin need the OCR to read that script. `tools/roughcut/lib/leak-words.mjs` keeps such a word whole and matches it anywhere on a line. Set `privacy.ocrLanguages` in `video.json` to the language, or the OCR cannot read it. Test the leak list with every script it holds, once, with a frame that shows the word.

## Rendering

A hardware encoder makes near-still pictures refresh in bursts. Both render profiles use software x264.

A zero-length stroke with a round cap draws a dot. QA checks for marks that show before their animation (`premature-mark`) and for outlined digits with lines inside them (`glyph-artifact`).

Do not run renders, full ffmpeg scans or big test runs while OBS records. `yt build` and the sweep refuse, and the agent hook refuses the heavy commands in `guard.heavyCommands`. The same commands typed by the owner are not stopped, so say so if they are about to.

## The lead's shell

The lead never `cd`s outside its own worktree. Teammates follow the lead's working directory, and the worktree guard then blocked all of their shell commands for minutes (2026-11-19). Use absolute paths, or a subshell: `( cd /path && yt ... )`.

## Habits for scratch scripts

These are about shell and ffmpeg, not about framework code, so no tool checks them.

- ffmpeg `drawtext` breaks on a colon or a comma in its text. Escape it, or write the text to a file and use `textfile=`.
- In zsh, `$n:layout` is read with a modifier. Write `${n}:layout`.
- Quote and check a time you pass to `-ss`. Use `set -u` so an empty variable cannot write to the root of the disk.
- A recording from a screen-capture tool can have a variable frame rate. Conform it to the cut's frame rate before cutting.
- Logs are UTC. Recordings and the on-screen clock are local time. Convert before you compare.

A retime moves the cut list's sound cues with their beats, but not sounds placed by hand in Resolve after the timeline was imported. Re-import the timeline after a retime, or move those by hand.
