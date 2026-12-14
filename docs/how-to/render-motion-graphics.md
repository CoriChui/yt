# Render motion graphics

Design the shot from its idea first: [design-a-motion-shot.md](design-a-motion-shot.md). A designed beat in the cut list (`"type": "graphic"`) plays a render from the motion list, `motion.json` in the video folder. Each shot of the list names a scene, gives it words and numbers as props, and `yt motion render` draws it with HyperFrames. The colours and faces come from `look.motion` in config, so every scene in a video matches.

## Add a shot

Add an entry to `shots` in `motion.json`:

```json
{ "name": "tries", "composition": "Lines", "beat": 5,
  "props": { "lines": [{ "text": "Three tries" }, { "text": "Two failed", "tone": "fail" }, { "text": "One worked", "tone": "match" }] } }
```

- `part` (optional): one word naming the part of the video the shot belongs to, such as `intro`. `--part intro` picks those shots in cut order; `--part intro --chain` joins them for a quick look ([test-the-motion-of-one-part.md](test-the-motion-of-one-part.md)).
- `name`: the render's file name. Use the same name as the beat's `src` render in the cut list.
- `composition`: the scene. Left out, it is `Card`.
- `beat`: the cut-list beat the shot belongs to (a number from 1, or the start of its label). The shot is as long as that beat, so the render fits the timeline. Or give `props.seconds`.
- `props`: what the scene shows. Shots can share props through `defaults` (by scene name) at the top of the list.

Media in props are written `"file:~/path.png"`, `"dir:~/frames"` or `"frame:~/video.mp4@12.5"` (a still from a video). Colours, fonts and the frame size are not props: the look comes from config and the frame from the cut list.

## The scenes

Times (`at`, `hold`, `glowAt`) are seconds from the start of the shot, so give them as the voice says the words. Keep every item on screen for the last half second of the shot: QA flags a late one (`late-element`).

- `Card`: a heading and one to four lines. `lines: [{ text, at?, tone? }]`, `heading?`, `step?`.
- `Lines`: lines that stack one at a time, left aligned. `lines: [{ text, at?, tone? }]` (1 to 6), `step?`, `heading?`. `tone` is `ink`, `dim`, `match`, `fail` or `accent`.
- `Bars`: one card of rows with one or two horizontal bars each, for numbers that are compared (minutes and dollars per tool). `columns: [{ max, unit?, prefix?, digits? }]` (1 or 2), `rows: [{ label, values, tone?, at? }]` (1 to 6, one value per column), `heading?`. `max` is the shared scale of a column: give every card of a series the same one and a value has the same bar length on every card. A value over its max is refused. `tone` is a colour name from the theme's `colors`, so a video that wants one colour per tool adds them to its theme (`theme: { colors: { "tool-a": ... } }`); the second column's bars are the same colour, dimmed. Bars grow from 0 in 0.6 s on the kit's ease-out, a row at a time 0.33 s apart, and each value shows when its bar lands. Then it holds still. `itemTimes` gives each row's start to QA.
- `MinuteGrid`: one card of rows for how long each tool took: a real film frame, the name, the minutes as the big figure, a muted tokens line, an optional dim note, and under them one thick bar per row. `rows: [{ label, minutes, tokens?, note?, frame, at? }]` (1 to 5), `heading?`. `minutes` is 0.5 to 180 and may be fractional (the figure rounds: 46.2 draws 46). `tokens` is millions as a number (8.1 draws "8.1M tokens"). `frame` is a media value (`frame:~/film.mp4@12.5` or `file:~/path.png`). All bars share one scale per card, set so the slowest bar ends just before its label. A bar is ink up to the fastest row's minutes and the look's accent colour past it, with "+N min" at its end (N is the row's rounded minutes less the fastest row's; the fastest row has none). A thin notch cuts every bar at each hour, the fastest row's finish line crosses every row, and once a run passes the hour a small axis (0, 60, ...) sits under the last row. The bars grow behind one shared front, so they move at one speed: it eases onto the finish line (the winner's figure lands), rests 0.2 s, then runs on to the slowest bar's end. Each figure lands when its bar ends and its "+N min" comes in then. Both legs use the video's ease and its longest motionStyle duration, the label its shortest. A shot too short to land everything 0.6 s before its end is refused. Then the card holds still. Colours come from the look, so it works on a light or a dark video. `itemTimes` gives each row's start to QA.
- `Quote`: who said something, and the words coming in a few at a time. `text`, `who`, `time?`, `highlight?` (phrases that light up after the quote is in), `tone?`, `wps?` (words a second, default 6), `face?` (`sans` or `mono`). It also needs `source`: where the words are copied from (a file, a log line, a message id). The source is not drawn. QA checks it (`quote-source`, an error): words with no record behind them are not a quote.
- `Picture`: one picture held on screen. `image`, `fit?` (`cover` or `contain`; contain sits the picture whole over a blurred copy), `push?` (a slow push-in, like 0.05; only for a story peak), `originX?`, `originY?`, `pixelated?`, `loop?` (`{ x, y, w, h, at }`, a hand-drawn loop around a part of the picture, as fractions of the frame), `heading?`.
- `Doodle`: one picture card that pops in over the dark stage, holds, and slides off to the right. `pop: { image, at, hold, x, y, h, tilt }` (position and height are fractions of the frame, tilt in degrees; `enter` and `exit` work as in a pop over footage), `heading?`.
- `Deck`: a deck of cards, one in front and the rest peeking out behind. `cards: [{ title, line?, image or video, at? }]` (2 to 8). The first card is in front from the start; the next comes forward at its `at`.
- `Notes`: one or two paper sheets with lines copied from real files, one phrase lit like a marker. `pages: [{ file?, lines, glow?, from?, at? }]`, `cover?` (words hidden under a solid patch in the sheet's colour, for private text; never a blur), `glowAt?`, `heading?`. Nobody has to read the sheets, so keep the lines short and few.
- `Focus`: a footage clip with a focus move. Made by `yt cut focus`, not written by hand.

`heading` is the small line at the top. A made-up picture says "illustration" in it (QA: `illustration-label`). There are no label chips: facts the viewer needs go in the voice or in a heading.

The shared parts (the design frame, entrances, heading, words, surface) are in `tools/motion/hf/_shared/kit.mjs`. A new scene takes its look from `ctx.look` and its sizes from the frame, never from colour or pixel literals.

A shot with a missing or wrong prop stops before it renders, with a sentence naming it (`Quote: needs source`). The checks are in `tools/motion/lib/props.mjs`.

## Render one

```
cd <video folder>
yt motion render --only tries --still        # a PNG of the last frame, for a quick look
yt motion render --only tries --still --at 0.8,2.5
yt motion render --part intro --chain       # a part joined in cut order: quick mp4 + join sheet (test-the-motion-of-one-part.md)
yt motion render --only tries                # a draft video (a third size, 1280x720)
yt motion check --only tries                 # reads the draft back at phone size
yt cut beat --beats 5 --stills               # the beat's stills at 0.4, 2 and 4 seconds
yt cut beat --beats 5                        # QA on the beat, the draft render, a contact sheet
```

`yt cut beat` is the usual way: it renders the shot the beat names and checks it. See [fix-one-beat.md](fix-one-beat.md). `--final` renders at full size; do it once the cut is locked.

A render is kept when nothing it depends on changed: its props, the code of its scene, the look in config, the frame, the media files. `--force` renders anyway, `--keys` prints the keys.

Look at the stills before the video. Check that text does not touch the edges, that the words match the voice, and that the picture is not a stock look.

To render a scene early, before the recording, use `yt motion render <motion.json> --only <name>`. A shot that stands in for footage not filmed yet carries `"standin": true` and is replaced, not kept, when the real scene exists; a final refuses it (`standin-in-final`). The routine is in [judge-a-storyboard.md](judge-a-storyboard.md).

Do not render while OBS records.

## Check a seek, a loop or a reveal

```bash
yt motion seek-check motion.json --only <shot> --at 0,0.75,1.5
yt motion loop-check <loop.mp4>
yt motion reveal-start 2 --duration 0.5 --reveal 0.3
```

- Seek check builds one shot and captures selected frames in two HyperFrames browser sessions. It goes backward with intervening seeks in the second session. A difference prints the shot time and saves the two stills under the render output's `seek-check` folder. Omit `--at` to sample across the shot.
- Loop check compares the picture change across the join with the frame steps beside it. Use it on a shot intended to repeat, then watch the join to judge rhythm and sound.
- Reveal start prints the transition start on the same clock as the cue. The example prints 1.850000 so the reveal lands at 2 seconds. Use the fraction of elapsed time at which the new subject becomes visible. For a word that can move during a retime, set the [mark's reveal anchor](check-voice-against-picture.md#name-tags-that-follow-the-words).

Garden's [seek check](https://github.com/ConardLi/garden-skills/blob/bd5d426380cf7cded41104f271a819be55c6068b/skills/motion-showreel/scripts/render.mjs#L252), [loop check](https://github.com/ConardLi/garden-skills/blob/bd5d426380cf7cded41104f271a819be55c6068b/skills/motion-showreel/scripts/inspect.mjs#L86), and [reveal recipe](https://github.com/ConardLi/garden-skills/blob/bd5d426380cf7cded41104f271a819be55c6068b/skills/motion-showreel/references/recipes.md#L242) document the original techniques.

## HyperFrames scenes

A shot is drawn by HyperFrames (HTML, GSAP and three.js in headless Chrome). It needs no `engine`. An old `motion.json` that still says `"engine": "remotion"` renders on HyperFrames too: the run prints one note naming those shots, and the shot is keyed and hashed as a HyperFrames shot, so its storyboard approval goes stale. Delete the engine line. Any other `engine` value stops with a sentence. The props, `beat` or `seconds`, the file names (`<name>.draft.mp4`, `<name>.mp4`, the `.key`, `.parts.json` and `.props.json` beside it), `--still`, `--at`, `--only`, `--final`, `--keys` and the recording refusal work as they always did. Renders are muted.

A beat whose motion shot was approved on a render from the old engine reads as stale (`yt storyboard status` names the beats) and the owner approves it again. KitPreview, the kit's look-at-it composition, is retired and not ported.

```json
{ "name": "game-on-tv", "composition": "IntoTheScreen", "beat": 12,
  "props": { "clip": "file:~/Movies/yt/<video>/raw/game.mp4", "clipStart": 4.5 } }
```

The scenes live in `tools/motion/hf/<Scene>/`. Documented here:

- `Mug`: the ai-stories channel's host, a tired office worker behind a giant coffee mug, with six expressions and eleven moves. See [animate-the-mug.md](animate-the-mug.md).
- `IntoTheScreen`: the real game plays on a small grey TV in a dark room, the camera pushes in until the screen nearly fills the frame, then a hard cut shows the same clip at full frame. `clip` (a video, `file:`), `clipStart` (where the clip starts, in seconds, default 0), `cutAt` (the hard cut, seconds from the shot start, default 85% of the shot), `device` (`crt-grey`, the only one). The TV and the full frame run on one clock: shot time t shows clip time `clipStart + t`. The clip must give a frame for every shot frame from `clipStart`, or the render stops and says how long it is (or how many frames it gave). It never freezes on a last frame. The glass over the screen has a sheen early in the push and fades it out as the camera closes in, so from about 5 s of a 10 s shot the game's blacks stay black. The room takes the look's backdrop colours and the power light is the look's `match` colour. The real pixels are drawn with nearest neighbour and never tone mapped. A clip bigger than the frame is scaled down to fit; a smaller one keeps its pixels.

A render is kept when nothing it depends on changed. For a HyperFrames shot that is the scene folder, all of `tools/motion/hf/_shared/`, the props, the media, the profile, and the installed versions of hyperframes, gsap, three, postprocessing, n8ao and esbuild. A version that differs from its pin stops the render with "run npm ci in tools/motion". The embedded fonts live in `_shared/fonts/`, so a changed font file re-renders every scene that uses `_shared` (see [Fonts on HyperFrames](#fonts-on-hyperframes)).

The times on a laptop for a 10 s IntoTheScreen shot at 60 fps: a draft (1280x720) about 10 s, a final (3840x2160) about 35 s and about 300 MB, a still about 3 s. Every render or still takes the clip's frames first, so a still costs about as much as a short draft.

Things to know:

- `defaults` in `motion.json` are keyed by composition name, so give a new scene its own name.
- QA runs every rule on a motion shot. `late-element`, `heading-overlap`, `card-row` and `one-stagger` run on it. Reveal times are the scene's own: Card, Lines, Bars, MinuteGrid, Deck and Notes export `itemTimes`, which is what the page plays (voice times, a pushed card, the step), and the text view and `yt audio picture` read it too. `heading-overlap` measures the heading in the shot's face, so a heading that wraps in Martian Mono counts as the taller box it is. The glyph-outline lint reads the scene folder and `_shared/`. `reference-distance` compares a shot with `skills/motion-craft/refs/<scene>.hyperframes.json`, cut from renders (`node tools/roughcut/lib/ref-strip.mjs <video> <scene> <note>`). The honesty and text rules run as before: `quote-source`, `illustration-label`, `banned-design-word` and `privacy-props`, and so do the rules on the rendered file. Look at the stills for what no rule sees.
- `camera-move` warns on an IntoTheScreen beat, because the whole picture pushes in. Mark the beat as a `peak`, or declare the move on the shot: `"transition": { "type": "camera", "cause": "into the game" }` (it counts against the transition budget).

How to write a new one: [make-a-motion-scene.md](make-a-motion-scene.md#write-a-hyperframes-scene). For a 3D one, load `skills/3d/` first.

## The 06 look on HyperFrames

A kit shot (Card, Lines, Quote and the rest) takes the 06 Test run look from `look.motion.hf` in `config/defaults.json`, laid over `look.motion`, then the shot's own `theme` on top. IntoTheScreen never sees it. The stage is flat: backdrop #101010, cards #1a1a1a (second layer #222222, tracks #2a2a2a), ink #f2f2f2, muted #8c8c8c for labels and units, dim #4a4a4a, accent #3ad6ff (a colour only, same face and size), numbers #ffd60a, pass #00cc66, fail #ff3b30, the owner's mark #ffffff. `light`, `glow` and `shadow` are `null` (off) and `grain` is 0; set a colour on a key to turn it on for a video. A `video.json` that sets `look.motion.hf` to `{}` changes nothing (the defaults stay); set `null` to drop the overlay and get the old look. In the 06 look a Card's `dim` line is the muted colour (readable), Lines' `dim` stays the dim colour, a Quote's body stays ink (`dimRest: false`, so no word steps back; only the marked phrase turns the accent colour), and a marked phrase is never split across rows: it moves whole to the next row, the text shrinks if the phrase cannot fit one row, and a phrase too long for a row at 40 px is refused.

## The 06 devices

Ep1's 06 Test run devices are in the kit (`tools/motion/hf/_shared/devices.mjs`). Each colour comes from the look.

- Section rules: a full-width pair of double dashed rules at the top and bottom of the frame, in the dim colour. They print left to right, hold through the shot and retract before it ends. Mark where a section starts with `"section": "<name>"` on a cut-list beat. The first kit shot of that section prints them, never every shot. A shot under 1.4 s skips them. Neither a shot nor the motion list's defaults set `rules`: the render refuses it. Moving a section so another shot prints the rules makes those beats' approvals stale.
- Dot leader (Lines): a line with a `value` snaps its label in, then dots race right, then the value snaps in. `valueTone` colours the value: `number` (the default), `match` (a PASS leader), `fail`, `ink` or `accent`. A unit after a number ("38 s") is muted. It is one row; a line too long for one row is refused.
- F row (Lines): a line `{ "fails": 9 }` (1 to 20, no text) ticks in that many F marks in the fail colour, 0.08 s apart, never before one step after the line above it. The count comes from the record, never made up. QA's late-element sees its marks; one-stagger leaves them out, since the equal gaps are the design.
- Block cursor (Card, Lines, Quote): `"ownerMark": true`, or `{ "line": 1, "blink": true }` on Card and Lines (default the last line), `{ "blink": true }` on a Quote. It sits after the line (after a leader's value, after a quote's closing mark) and shows with it, in the owner's colour. It is the owner's mark only: use it where the record shows the owner's own decision or words, never as decoration. No check can tell, so this is on you and the critic.

```json
{ "name": "score", "composition": "Lines", "beat": 7, "props": { "lines": [
  { "fails": 9 }, { "text": "tries", "value": "9" }, { "text": "wins", "value": "0", "valueTone": "fail" }
] } }
```

## The fonts

A HyperFrames shot draws text with embedded faces, never with a system font:

- Martian Mono (`tools/motion/hf/_shared/fonts/MartianMono-VF.ttf`), Version 1.000, weights 100 to 800 and width 75 to 112.5. It is the face of the 06 look: `font` and `mono` in `look.motion.hf` both name it, and the page always sets it at width 112.5% (weights 400, 500 and 700 are used). It is the file ep1 shipped; `fonts.json` says which upstream release it matches.
- Inter (`Inter.woff2`), the variable `InterVariable.woff2` from the `rsms/inter` v4.1 release, weights 100 to 900, and JetBrains Mono (`JetBrainsMono.ttf`), the variable `JetBrainsMono[wght].ttf` from the `JetBrains/JetBrainsMono` v2.304 release, weights 100 to 800. They stay for old cut lists and videos that name them.
- Instrument Serif (normal and italic), still embedded as an optional accent face (`look.motion.serif`); the 06 look does not use it.

All are full upstream fonts, not subsets, under the SIL Open Font License. The licence texts sit beside them. `fonts.json` there records each file's source, download date and sha256, and what was measured from it with fontTools: version, copyright, weight and width range, the code points it covers and its width ratio. A test checks every file against its sha256 and fails on any other file in that folder. To update a font, get the new file, measure it again and rewrite `fonts.json`; never edit its numbers by hand.

The font stack rule: `look.motion.font` and `look.motion.mono` in config are CSS font stacks. A HyperFrames shot uses only the first family, and it must be an embedded face. Anything else stops the render with a sentence naming the key and the embedded faces. The old defaults keep the system faces after the embedded one (`Inter, -apple-system, 'Helvetica Neue', Arial, sans-serif` and `'JetBrains Mono', Menlo, monospace`).

What the faces do not cover: emoji, CJK, Arabic, Hebrew, Devanagari and some symbols (`✔` is out, `✓` is in). Latin, Greek, Cyrillic, arrows, common maths signs and typographic quotes are in. `missingGlyphs(text, face)` in `tools/motion/hf/_shared/fonts.mjs` lists the characters a face lacks, so a scene can stop and name them instead of letting the browser draw a fallback glyph. Spell such a character out or show it as a picture.

Text fitting takes the width ratio of the face the look draws with (`ratioOf` in `tools/motion/hf/_shared/look.mjs`, from `fonts.json`): Martian Mono 0.75 at width 112.5% (a monospace face is as wide in every weight), Inter 0.502 at weight 600, JetBrains Mono 0.6 at 400, the mean advance of a sample sentence in em. Martian Mono is much wider than Inter, so a line wraps or shrinks sooner than it did. `FONT_RATIO` in `tools/motion/lib/layout.mjs` keeps the Inter and JetBrains Mono numbers and `RATIO` is the fallback ratio for a face the fonts file does not list.
