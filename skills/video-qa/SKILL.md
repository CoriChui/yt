---
name: video-qa
description: Checks a cut in a yt video folder before the owner sees it, and works an owner's glitch report end to end (locate by timeline time, find why QA missed it, fix the cause, add a rule, rebuild, gate, look at frames). Use in a yt video folder when a cut is about to go to Resolve or the owner reports a visual glitch. The lead never runs this inline: it sends the yt:video-qa agent, which follows it.
---

# Video QA

A scripted edit can be checked like code. Every glitch the owner can see is either in the data that drives a shot (the plan: camera path, highlight boxes, timings) or in the rendered pixels. Check both, gate the import on the result, and turn every glitch a person finds by eye into a rule, so the same kind never reaches them twice.

**Nothing goes to the owner (a Resolve import, a preview) until the QA gate passes and you have looked at the frames you changed.**

The tools: `yt cut qa [--changed | --beats 3,5] [--gate]` writes `<output>/qa/<cut>-qa.html` and `.json`; `yt build` runs the whole round in order. Every flag carries the beat's timeline time.

## The loop for an owner's glitch report

1. **Locate by time, not number.** The owner gives timeline times. Map the time to the beat in the cut list. If the beat has no such element, find the one that does and say which one you took.
2. **Ask why QA missed it.** Run `yt cut qa --beats <n>` first. If a rule fired and was waived or ignored, that is the bug. If no rule covers it, the missing rule is part of the fix.
3. **Fix the cause, not the instance.** If the cause is in a motion scene or `motion.json`, report it with the timeline time and cause: the lead sends the motion designer. QA fixes only its own rules and tests. One leaked path means the pattern list is incomplete; one blinking label means the drawing code has a state bug other shots share.
4. **Add the rule.** A deterministic check plus a test that fails on the old render or plan. Confirm it fires on the real example before the fix lands (keep a copy of the old render).
5. **Re-render only what changed**, then `yt build`.
6. **Look.** Pull frames across the whole changed beat (every 0.25 s around the problem) and view them.
7. **Import, then read the import report** (items, offline clips, markers), and give the owner the new timeline's exact name.
8. **Log it** in `scratchpad.md`: time, what, cause, fix. Then count it: `yt eval glitch "<timeline time>" "<what>" --owner "<the owner's words>" --rule <rule id>`. Only glitches the owner found go in, never QA's own catches.

## Gate order

render (only changed shots), timeline, preview, `yt cut qa --gate` (exit 0), look at changed frames, import, check the import report. A stale preview makes the gate meaningless; rebuild it first. `yt build` keeps this order.

A waived error is the owner's to know about. Put every `waived error:` line the gate printed in your report, with its reason.

## What the rule families catch

- Plan: camera drift or reversal, highlight flicker, one-sample jumps, a box count that morphs, a target not found.
- Text at edges: a push-in cutting lines.
- Highlights: a box on the wrong text.
- Panes (error): `pane-flicker`, a pane frame (the rest of the picture covered flat dark) in some samples of a shot and not in others: a false pane read off a busy picture.
- Marks: a mark visible before it draws, two marks on one word, outline glyph artefacts.
- Content: stuck beats, nearly empty frames, a hard cut inside a beat, near-duplicate beats, the same graphic twice, an element arriving in a beat's last half second.
- Footage: frame drops and choppy sources (it says which).
- Repeated footage (warning): `replayed-footage`, the same source frames in two beats (a beat marked `refrain` is let through).
- Same moment, new zoom (warning): `same-moment-zoom`, two beats in a row that show the same stretch of one recording (touching or within `qa.sameMoment.gapSec`, 0.5 s) through windows that share at least `qa.sameMoment.minShare` (0.6) of the smaller picture, and where the tighter beat's windows cover under `qa.sameMoment.maxSizeRatio` (0.9) of the wider one's area (the same size is one take cut in two, not a zoom). Windows are the beats' `frame` crop rects (a stack counts both panels); follow beats and beats with no frame have none. 0.6 is a first guess: real-miami beats 3 and 4 share 0.69 and read as one shot pushed in, while the two halves of a split share 0. It flags the later beat; a `refrain` beat is let through, and a waiver needs the reason. Fix: a different moment or a different part of the frame.
- Voice joins: `voice-cut` (error), a voice piece that starts or ends while the recording is still speaking. `voice-overlap`: two lines at once (error), two voice clips on the same stretch of the track, or less than `audio.joinGapSec` of air between two lines (warnings).
- `own-sound-missing` (a lint error, `yt cut lint`): a beat with `ownSound: true` and `mute: true` plays no sound by itself. Its sound comes back through a `music` cue with the beat's own `src` and `from`/`to` over the beat. No such cue means a silent beat. Fix: add the cue, or take `mute` off the beat (a Short then plays the beat's own file). Append to `music`, never replace the list.
- `short-overlay-missing` (a build error in `yt cut timeline`): a Short's timeline has no text overlay on V2, because the build passed `--no-captions`. A Short keeps its overlay unless `shorts.captions.overlay` is `false`. Review copies burn the text in, so a draft cannot show it. Fix: the setting.
- Speed (a note): `speed-note`, a beat that `yt audio tighten` or `retime` set a speed on (cut list `speedBy`) and that plays above 1.1 or under 0.9 (`qa.speedNote`). Sped-up game footage looks different and slowed footage shows less each second; say so where a viewer could take it for real time.
- Chapter order (warning): `chapter-ahead`, a beat's source range sits in a later chapter of its film than the one its voice line names (`qa.chapterAhead.spans`: per recording, a list of `{ name, from, to, words }` in film order; off until a video lists them).
- Words (warnings): `banned-design-word` and `banned-voice-word` for the list in `story.bannedWords` (quoted text is exempt through a shot's `props.verbatim`); `illustration-label`, a beat marked as an illustration (cut list `evidence: "illustration"` or `props.illustration` on its shot) says so on screen or in the voice. `quote-source` (an error): a Quote shot (the framework's `Quote` scene) with no `props.who` or `props.source`, so its words have no record behind them.
- Designed beats (type `graphic`, warnings): `camera-move` (the whole picture scales or shifts over the beat; a beat with `peak` may, and so may one whose shot declares a `camera` transition with a cause; the kit has no idle drift by default), `caption-overlap` (content text in the caption zone), `edge-text` (something touches the top, left or right edge), `empty-start` (nothing but background for the first 0.4 s), `empty-end` (nothing but background for more than 0.5 s at the end: the content left before the shot did; settings `qa.emptyEnd`, provisional).
- Overlay cards (a beat's `overlay`, read from the card's alpha plane): `overlay-blank` (error: fully transparent, or a blank stretch of 0.5 s or more mid-card, or unreadable), `overlay-clipped` (error: type touches the frame edge on 20% of samples), `overlay-outside-safe` (warning: type outside the 5% title-safe margin), `overlay-timing` (warning: card starts after its beat, runs past it, or shows no type for its first or last 0.75 s), `overlay-size` (warning: card not at frame size). Settings `qa.overlay`, provisional.
- Highlights (warning): `underline-offset`, the underline of an `fx.kind` highlight sits within one row of its phrase.
- Layout from the data (warnings, off until config names what to look at): `card-row` (`qa.cardRow.scenes`), `real-footage-count` (`qa.realFootage.srcs`).
- Sound: a loudness jump between neighbouring beats.
- `draft-voice-in-final`: the temporary computer voice reached a final. Under `yt cut qa --final` and `yt build --final` it is an error when `voice.file` is a draft voice file (`draft-sb-voice-*` or `draft-voice.*` in `<output>/audio`), when the preview the gate reads has a `.draft-voice.json` marker next to it, or when the cut list names a draft voice file as a file (a `media` path, a sound cue's `file` or `voice.file`; a label or voice line that only mentions the name does not count). It can never be waived, not by its name and not by a family name such as `draft`. `yt doctor` runs the same test on `voice.file`. The timeline step (`yt cut timeline`, so every `yt build`, final or not) refuses a draft `voice.file` too and stops before the FCPXML is written, so a draft voice never reaches Resolve. Fix: point `voice.file` at the recorded voice and build the preview again.
- `standin-in-final`: a stand-in reached a final. Under `yt cut qa --final` and `yt build --final` it is an error when a stand-in draws a beat (a `StandIn` shot whatever its flag says, or a motion shot with `standin: true`), or when a placeholder is still in the cut. A `standin` flag that is not `true` or `false` is named as wrong and counts as a stand-in. It can never be waived, not by its name and not by the family name `standin`. Only a final refuses a stand-in. A build without `--final` may take one to Resolve: a placeholder beat plays its slate, but a `graphic` beat drawn by a `StandIn` shot or a `standin` shot plays that render in the preview and the FCPXML. Fix: render the real scene (`yt motion render <motion.json> --only <name>`), point the beat at it and remove the flag.
- `shorts-no-watermark`: a Short (a portrait cut) plays only the owner's original recordings. A media file outside `paths.raw` (raw, casts, voice) and the video's output folder is an error on the first beat that plays it: a clip saved from somewhere else may carry another platform's watermark. OCR of the four corners of the first, middle and last frame of each beat that finds a word of `shorts.platformWords` (TikTok, CapCut and so on) is a warning. Fix: use the original recording.
- `shorts-synthetic-unmarked`: a Short may be read by the owner's clone, and then every cloned beat carries `synthetic`, as on the long cut. A beat whose line is in the clone (the sidecar of `voice.file` or of a piece of `shorts/<name>/voice.json` says `clone: true` and names the beat) with no `synthetic` is an error that can never be waived. Fix: `yt voice clone mark shorts/<name>/cut.json --write`. The owner ticks the synthetic box at upload.
- `shorts-safe-zone`: on a Short, the reframe target of every footage beat (where the camera puts it on screen), every caption box and every type line sits inside `shorts.safeBox` (x 65 to 888, y 290 to 1250). A follow target the reframe never found is the same error. A stack's bottom panel is not held to it. Fix: a tighter `frame` window, or a shorter key phrase.
- `shorts-caption-type`: on a Short, a caption cue draws over a type line or the counter value of the `Short` shot while both show. The type column and counter sit in the word slot and captions in `shorts.kit.captionSlot` when the Short has either, so this fires only if that slot is missing or reaches into the word slot. The type column and the counter's value stack up from its bottom. A line shows from its beat's start plus its `at` until the next line; with the climb exit it then stays up, dim and stepped up, until it leaves the safe box. The counter shows from its `at` to the beat's end and punches up after the count lands. Error. Fix: drop the chunk the type or number already shows, or end the line before the cue.
- `shorts-text-block`: on a Short in text block mode (`shorts.style.text.mode` block), a key phrase, a chunk (hard shadow included) or the word bar runs out of `shorts.safeBox` at its measured width, or the face has no glyph for a character. Chunks wrap and a too-long word shrinks its beat, so a flag means the block is placed wrong: too far left, too low, too big or too many lines. In this mode the caption and type parts of `shorts-safe-zone` and all of `shorts-caption-type` step aside. Error. Fix: move `shorts.style.text` x or top, lower its size, or reword.
- `shorts-block-over-ui`: on a Short in text block mode, a line of the block (hard shadow included) covers a box the beat declares as footage UI to keep clear (`props.beats[n].block.avoid`, `[{ x, y, w, h, what }]` in design pixels, such as the typed prompt box). A stack panel's label (`frame.top.label`, `frame.bottom.label`) counts as declared UI by itself. Only a declared box is found, so declare the UI of any footage that carries some under the block's band. Error. Fix: move the block for that beat with `block.top`, or shorten the line.
- `shorts-length`: a Short runs `shorts.lengthSec` (15 to 40 s). Error.
- `shorts-voice-start`: the hook voice (the first caption chunk) starts within `shorts.qa.voiceStartSec` (0.3 s) of frame 0. No voice yet is a warning, an error in a final.
- `shorts-first-frame`: frame 0 has picture (the `emptyStart` read), has text (a caption chunk or a type line of beat 1 at 0), and is not a wall of text (OCR words over `firstFrameMaxWords`, or text over `firstFrameMaxTextShare` of the frame). Error.
- `shorts-ends-on-result`: the last beat shows the artifact (`shows: "artifact"` or `built: true`) and is not a stand-in. Error.
- `shorts-crop-scale`: a reframe window shown above `shorts.reframe.upscaleWarn` (1.25x) warns, above `upscaleError` (1.5x) errors. A pixel source scales with hard pixels and gets a note only.
- `shorts-text-size`: the reframe target's text is at least `shorts.reframe.minTextPx` (36 px) tall on the frame (the median over the samples that see it). Error.
- `shorts-follow-moves`: follow moves plus depth moves plus the spine (once) stay within `motion.transitions.budget`. Warning.
- `shorts-edge-text`: OCR text that touches the edge of its panel (the frame, or a stack's top or bottom panel) is cut there. Error, once a beat.
- `shorts-white-flash`: a frame with `shorts.qa.whiteFlash.share` of its pixels over `luma`, between two frames that are not, is a white flash on the dark stage. A bright page that stays is not. Error.
- `shorts-inset-text`: footage cut into the `under` box shrinks; its target text there still reads at `minTextPx`. Error.
- `shorts-illustration-run`: beats with no footage in a row over `shorts.qa.illustrationWarnSec` (4 s) warn, over `illustrationErrorSec` (6 s) error.
- `shorts-footage-share`: hero-size footage (a `full` hero) is at least `shorts.qa.footageShare` (half) of the runtime, and the artifact (`shows: "artifact"`) at least `artifactShare` (30%). Warning each.
- `shorts-panel-fill`: a pixel hero scales by whole numbers and fills its box with no bars. Error.
- `shorts-hold-motion`: something lands in the first `shorts.qa.holdSec` (0.5 s) of every beat: its footage, a depth move, or a kit piece. Warning.
- `shorts-render`: a Short's Short shot has a current render (`yt motion render` on the Short's motion.json), and the preview is made after it, with the word captions in its picture when captions.json exists. Error.
- `shorts-encode`: a Short's review copy (`review.mp4`) is at least `shorts.qa.minMbps` (8 Mbps). Error.
- Privacy: account name, local paths, leak words, in any script. Two more rules, both errors and never waived: `privacy-props` reads the text of every designed shot's props on every build, and `privacy-final` is the final leak scan (`yt build --final`, `yt cut qa --final`): every frame the picture changes in, for a home path, a temp path of the agent runtime, a leak word, an app or emulator title bar (footage beats only) and a file listing. The message gives the kind and the position, never the text. Settings: `privacy.finalScan`. See `docs/how-to/final-leak-scan.md`.
- Motion shots (every shot is a HyperFrames shot): every rule runs on them. Item times come from the scene's own schedule (`itemTimes` in `tools/motion/hf/<Scene>/scene.mjs`), the heading box is measured in the shot's face, the outline lint reads `tools/motion/hf/`, and `reference-distance` uses the `<scene>.hyperframes.json` strip. An old waiver that names `hf-props` is accepted and does nothing. If a shot's tokens, voice times and look cannot be worked out, the beat gets a `shot-props` warning naming the error, and QA judges it with the default step times and face.
- Structure: numbered sequences with gaps, missing renders, length mismatches.
- Regression: a fix changing other beats.
- Frame and backdrop (warnings): `frame-height` (a designed beat's content spans under `qa.height.minShare` of the frame height), `backdrop-mismatch` (the empty edge of a beat differs from the video's most common edge colour by more than `qa.backdrop.tolerance`; full-bleed footage is skipped). Code in `lib/qa-height.mjs` and `lib/qa-backdrop.mjs`.
- Headings (error): `heading-overlap`, a designed shot's heading box overlaps its content box, read from the layout data. A heading can be the "illustration" label, so it must stay clear and readable. Code in `lib/qa-heading.mjs`.
- Sound cues (warning, settings in `qa.sound` with a reason for each number, code in `tools/roughcut/lib/qa-sound.mjs`): `sound-off` (a cue in the cut list's `sfx` list must start 0 to 100 ms after a visible change at its spot, a whoosh or swish up to 150 ms before one; the check reads the preview around each cue, so a cue over a still picture is flagged).
- Look rules (provisional, warnings, settings in `qa.look`, code in `tools/roughcut/lib/qa-look.mjs`): `one-stagger` (more than six siblings in a shot's props start at one equal gap; read from the motion props, so it runs over the whole cut), `linear-move` (the whole picture moves at constant speed above a drift; an eased move speeds up and slows down), `reference-distance` (frames of a scene are far from its strip in `skills/motion-craft/refs/<scene>.hyperframes.json`; no strip, no check). Strips are cut only from this repo's own renders with `node tools/roughcut/lib/ref-strip.mjs <video> <scene> <where it came from>`. A glitch the owner finds in the look becomes a rule here with a failing test first.

New rules start as warnings, so they do not close the gate. Thresholds are in `config/defaults.json` under `qa.*` (a `video.json` can override them). `qa.severity` moves one rule: `{ "camera-move": "error" }` promotes it once a video trusts it. A `--changed` run recomputes every beat when the QA code or its settings changed since the last run, so a flag made by older rules is never carried forward. The word, replay, card-row and footage-count rules read the cut list and the motion list, not pixels, so they run over the whole cut on every run.

## Triage

- **Real glitch:** fix it, re-check that beat with `--beats`, look at frames.
- **Known and accepted:** a waiver in the cut list (`qa.allow` with a one-line, specific `why`).
- **Privacy: never waived, always covered.** A solid patch in the surrounding colour, trimmed so pane borders stay. Never blur private text: blur stays readable.
- **Taste** (boring, untrustworthy, two shots that don't connect): QA can only list candidates. Show the owner frames; don't claim a pass.

## Common mistakes

- Fixing the reported beat only. Fix the shared cause and look for the same pattern elsewhere.
- Importing because the gate is green. Look at the changed frames first.
- Trusting beat numbers. Confirm by timeline time or content.
- A new glitch fixed without a rule and a failing test.
- Running heavy renders while OBS records. `yt build` refuses; don't work around it.
