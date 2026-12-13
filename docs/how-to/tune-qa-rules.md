# Tune the QA rules

`yt cut qa` and `yt build` run the rules named in `skills/video-qa/rules.md`. This page is about the settings. Every number lives in `config/defaults.json` under `qa`, and a `video.json` can override any of them (the video's value wins, key by key).

## New rules are warnings

A rule that is new to the framework raises a warning, never an error, so it cannot close the gate by surprise. When a video has seen it be right a few times, promote it:

```json
{ "qa": { "severity": { "camera-move": "error" } } }
```

`info` and `warn` work the same way. Privacy and waiver flags are not moved.

## The word list

`story.bannedWords` is a list of words or short phrases that must not appear in designed text (`banned-design-word`) or in the voice (`banned-voice-word`). It is empty by default. A word matches whole, with an optional plural s. Text copied from a log or a quote stays as written: list its path in the shot's `props.verbatim`, for example `"verbatim": ["lines[0].text"]`.

## Illustrations

A beat with `"evidence": "illustration"` (or a motion shot with `props.illustration`) must say so in a line on screen or in the voice. The words that count are `qa.illustration.words`.

## Designed beats

A beat of type `graphic` is checked for `camera-move`, `caption-overlap`, `edge-text`, `empty-start` and `empty-end`. The settings are `qa.camera`, `qa.captionZone`, `qa.edgeText`, `qa.emptyStart` and `qa.emptyEnd`. `empty-end` reads the last frames of the beat backwards, and flags a tail of nothing but background longer than `maxSec` (0.5 s, a provisional number until the channel has its own data). A shot that holds its content to the end never trips it. A beat with a `peak` in the cut list (or `props.peak` on its shot) may push in. A designed beat is also checked for `frame-height` (settings `qa.height`) and every beat for `backdrop-mismatch` (settings `qa.backdrop`): one backdrop for the whole video, and designed content that uses the frame height. Both are warnings; a deliberate exception is a waiver. A picture that bleeds off the edge on purpose is a waiver: `"qa": { "allow": ["edge-text"], "why": "..." }`.

## Cards over footage and raw codes

`overlay-covers-footage` (settings `qa.overlayCover`) reads the preview of a designed beat whose shot carries a video file. A frame counts as covered when flat dark card blocks take `coverShare` (0.25) of it. The beat gets a warning when one covered stretch runs past `holdSec` (3 s) or the frame is covered for more than `maxCoveredShare` (0.5) of the beat. The numbers are from the RA2 round 2 clips: rejected cards 36 to 51% for 4 to 7 s, accepted push with labels never over 12%. If a real video needs another number, change it in that video's `qa.overlayCover` and say why.

`unexplained-code` (settings `qa.codes`) warns when a beat shows or says a raw code with no plain name. List a video's codes in `video.json`: `"qa": { "glossary": [{ "code": "HTNK", "plain": "Rhino Heavy Tank" }] }`, then say the plain name in the voice or on screen. Known acronyms go in `qa.codes.allow`.

`raw-id-on-screen` (settings `qa.screenIds`) is the strict version for designed on-screen text only: a raw id such as GAPOWR is an error even if the voice explains it. Write the plain in-game name; real acronyms go in `qa.screenIds.allow`.

`highlight-off-object` (settings `qa.highlightObject`) fails a shot whose `props.highlights` do not sit on their tracked object. The track file format is in the header of `tools/roughcut/lib/qa-highlight-object.mjs`.

The story check `opening-silence` and `opening-static` (settings `story.thresholds.openingSec`, `silenceMaxSec`, `staticShotMaxSec`) warn about silences and held still pictures in the first minute.

## Layout rules that need config

- `card-row`: name the scenes that draw a row of cards in `qa.cardRow.scenes`, as `{ "<composition>": { "cards": "<props key>", "cardWidth": 800, "gap": 60 } }` (widths in px on the timeline canvas). Margins are shares of the canvas width.
- `real-footage-count`: list the sources whose raw recordings should stay few in `qa.realFootage.srcs`, and the cap in `qa.realFootage.max`.

## Underlines

`underline-offset` reads the preview frames of a footage beat with an `fx.kind` highlight, finds the phrase by OCR and looks for the highlight colour (`look.motion.highlight`) within one row under it.

## Names you cut

When the story drops something that has a name (a chapter, a tool, a test), list the name in `video.json`:

```json
{ "qa": { "cutNames": ["Live editing", "Cost"] } }
```

`cut-name-on-screen` is a warning on every designed beat (`type: "graphic"`) that still shows a listed name. It reads the text the gate already read, so it costs nothing. A name matches as whole words in any case, also when it runs over two lines of one text block. With no list the rule is silent. It doesn't guess names from the scratchpad, and it doesn't look at footage or at overlay cards over footage. A name that stays on one shot on purpose gets a waiver on that beat.

## Camera moves and loss marks

`camera-reversal`, `camera-no-cause`, `camera-budget` (settings `qa.cameraMoves`) and `loss-mark-pile`, `loss-mark-on-building` (settings `qa.lossMarks`) read the motion list's data, not pixels, so they run on every `yt cut qa` and `yt build` and in `yt motion check <motion.json>` (which needs no render for them). They are warnings. Moves come from a shot's `props.cam` keys, `props.fly` and `push` events; give every move a `cause` string. A channel with a bigger camera budget sets it in its config: `{ "qa": { "cameraMoves": { "maxFlies": 3, "maxPushIns": 5 } } }`. X marks come from `ping` events with `xAts`, `mping` events with `loss`, and `x` events; list standing buildings as `props.buildings` (`[{ "box": [x, y, w, h], "from": 0, "to": 9 }]`) to switch on the overlap check.

## Voice, repeated pictures and overflow

Three owner glitches found on 2026-12-13 have checks in `yt cut qa` and the `yt build` QA gate. They warn by default. Use `qa.severity` to promote a trusted rule to an error, or waive a deliberate exception on its beat with a reason.

- `design-voice-end`: a designed card or motion shot ends while its spoken line is still running. The warning names the beat, the shot end and the last word's end on the timeline. It reads the recorded voice timing, including `voiceAt`, speed and lines that run across beats. One frame of rounding is allowed. The audio tail does not count as speech. Without recorded voice timing this check has no line end to measure.
- `repeated-picture`: neighbours show nearly the same picture around their join, including a designed shot with its own plate. The check compares the last second of the earlier beat with the first second of the later one at 10 samples a second, using the existing difference hash and gray pixel distance limits in `qa.pixels`. Blank frames do not count. The warning names both beats and the timeline position. Source overlap still has its separate `replayed-footage` check. Mark an intentional repeat `refrain`. Changed runs also recheck a join when its earlier beat changes.
- `design-overflow`: text, a column or a highlight extends outside its box, a containing panel or the frame. Motion renders measure the actual scene in an isolated headless browser, with its fonts and animation transforms, at four samples a second and the last frame. Two consecutive samples must overflow; one pixel of rounding is allowed. The report is saved beside the render as `<shot>.mp4.layout.json` and is tied to that file's size and modification time. A missing, failed or stale measurement warns that the layout was not checked. `yt motion check <motion.json>` reads the same report and returns a failure for these warnings.

The layout check reads text ranges before clipping, so `overflow: hidden` cannot hide a text spill from QA. Bordered and clipped ancestors count as panels. A custom bracket or box with no border or clipping must mark its containing element `data-qa-box`. Give custom highlight and column elements a matching id or class, or mark them `data-qa-box`, so their whole box is measured too. Canvas drawings and text inside raster images have no DOM boxes; review those rendered frames by hand. Sampling can miss an overflow shorter than a quarter second.

Existing cached renders need a fresh measurement. Run `yt motion render motion.json --only <shot> --force`, then `yt motion check motion.json --only <shot>` and `yt cut qa`. A designed card must hold through its last spoken word. A new beat must show a new picture. Text and highlights must fit their boxes and the frame.

## After a rule changes

The QA state file keeps a fingerprint of the QA code and the settings it reads. When it differs, `yt cut qa --changed` checks every beat again, so no flag made by older rules is carried over.

## Overlay cards

A beat with an `overlay` (a kinetic type card, a transparent ProRes 4444 clip on its own video track, `overlay: { src, at }` in the cut list) is checked on the card file itself, not on the preview. `yt cut qa` reads the alpha plane with ffmpeg's bbox filter, 4 samples a second, so a 4K card costs one decode pass and no pictures. The settings are `qa.overlay` (provisional until the channel has its own data).

- `overlay-blank` (error): the card is fully transparent everywhere, or has a blank stretch of `blankSec` (0.5 s) or more between two stretches of type, or cannot be read (no alpha channel, bad file).
- `overlay-clipped` (error): the type touches the frame edge on `edgeShare` (20%) or more of the samples that show anything. One pass through the edge as the type slides in is fine. A soft scrim behind the type that fades to the frame edge is not type: the check reads a second box from the sharp edges of the alpha plane (pixels that differ from their own blur, `typeContrast` 32 of 255, blur `typeBlurShare` 1% of the width, outer `typeBandShare` 2% of the width left out so a scrim scaling in a few pixels short of the edge is not read as type), so a gradient is ignored and a glyph cut by the edge is not.
- `overlay-outside-safe` (warning): the type sits outside the title-safe margin (`safeMargin`, 5% each side) on `safeShare` of the samples without touching the edge.
- `overlay-timing` (warning): the card starts after its beat ends, runs past the beat's end (more than `pastTolSec`), shows no type for its first `leadSec` (0.75 s), or has none for its last `tailSec`.
- `overlay-size` (warning): the card is not the frame's size, so the timeline scales it and the type lands off its place.

A deliberate exception is a waiver on the beat, like any rule: `"qa": { "allow": ["overlay-clipped"], "why": "..." }`. Times in the evidence are timeline times.
