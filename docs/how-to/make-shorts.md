# Make a Short

A Short is a vertical cut of one moment from the long video. It is a normal cut list (see [the cut list reference](../reference/cut-list.md)) that sits in its own folder and builds next to the long video without touching any of its files.

## Where it lives

```
<video folder>/shorts/<name>/cut.json
```

The folder name is lowercase letters, digits and dashes, up to 40 characters (`fast-fail`, `first-win-2`). Any other name, with capitals, spaces or dots, is refused before anything is written. Rename the folder.

The list is 1080x1920 at 30 fps (`shorts.size` and `shorts.fps` in config). Its media keys point at the same recordings as the long cut and resolve against the video folder, exactly like the long cut's. A beat may play more of a recording than the long beat used, or another real recording of the same moment, when it says which moment in `reach: { "moment": "..." }`. Beats keep the real order of the long cut (a flashback needs the owner's words in `from.waive.order`), and every file is an original recording or a render from real code (see `docs/reference/cut-list.md`).

## Its look: the video's own style

A Short has no house look. The kit (`tools/motion/hf/_shorts/`) holds the mechanics: the type column, the hero panel, the counter, the spine, the depth move, the stand-in, captions in the word slot. Their geometry and limits are config `shorts.kit` (the column x 68 to 886, the word slot y 300 to 440, the hero panel from y 470, type capped at 188 px and never under 36 px).

Every look decision is the video's `shorts.style` in `video.json`: the face, its weight and measured `advance`, the palette roles (`stage`, `ink`, `dim`, `accent`, `panel`, `line`, `pass`, `fail`, each `#rrggbb`), the backdrop, the entrance (`slam` or `set`) and exit (`climb` or `cut`), the motion timings and easings, and the caption treatment. Two options are off unless the style sets them. `typeShadow`, a soft shadow under the type column and the counter, for light type over light footage (`"typeShadow": { "blur": 28, "dy": 4, "opacity": 0.4 }`: blur 16 to 40 px, offset 2 to 8 px, the stage colour at 0.25 to 0.55, so it reads as a soft shade and not a drop shadow). Use it when the footage is mid-tone. `typePlate` is a box in the stage colour behind each type line and the counter, for bright footage where a shadow is too weak (`"typePlate": { "opacity": 0.85, "padX": 22, "padY": 6, "radius": 8 }`: all four keys, opacity up to 1, padX up to 64 px, padY up to 40 px, radius up to 32 px). It hugs the measured text of each line, not the column, and enters and leaves on the line's own frames. Pick one of the two, not both. `grade` is a separate option: `"grade": { "contrast": 1.1, "saturation": 1.18 }` (each key optional, default 1, range 0.8 to 1.4) grades the footage only, as a CSS `contrast` and `saturate` filter on each hero canvas, so type, captions, labels and the backdrop keep their palette colours. Without it there is no filter at all. Captions have their own plate setting and take neither. Captions never share the type column's slot: a Short with a type column or a counter draws them in `shorts.kit.captionSlot` (y 1070 to 1250, the bottom of the safe box), and one without keeps the word slot. The schema is `definitions.shortStyle` in `schema/video.schema.json`.

The text block is a third way to set a Short's words, off unless the style turns it on. With `"text": { "mode": "block" }` in `shorts.style`, the Short draws one block of type, left-aligned in the upper middle of the safe box, in place of both the type column and the burned-in captions. The beat's type lines become its key phrase in the accent role, and the spoken words show under it in ink, a few at a time, with an accent bar that slides under each word as it is said. Every line has a hard offset shadow in a palette role and no plate; the block takes neither `typeShadow` nor `typePlate`. The defaults are `"face": "Martian Mono", "weight": 800, "stretch": 75, "size": 140, "tracking": -0.03, "lineHeight": 1, "x": 72, "top": 460, "words": 4, "pauseSec": 0.5, "shadow": { "x": 8, "y": 8, "role": "stage" }, "bar": { "h": 16, "gap": 6, "moveSec": 0.1 }, "pop": { "scale": 0.9 }`, and any of them can be set. A chunk holds at most `words` words, split evenly, and a new chunk starts after a pause of `pauseSec`, at the end of a sentence, or at a key phrase word, which shows only in the key phrase. A chunk too wide for the safe box wraps at a word. A single word too wide for it sets that whole beat smaller. A line is never cut. Each new key phrase and chunk pops in from `pop.scale` on the video's `motionStyle` ease (its shortest duration, or `pop.sec`), with no overshoot. `captions.srt` and the cues in `captions.json` stay the same; `captions.json` also gets every word's timeline time for the bar. The beat's `emphasis` word is not used in this mode. Three more keys change the look and are off by default (owner notes, gta6, 2026-11-26): `"bar": false` (or `"bar": { "on": false }`) draws no word bar. `"order": "spoken"` draws no key phrase line at all: the block shows only the words the voice says, in the order it says them, chunk by chunk, and each line of a chunk shows when its first word is said (top line first). The type lines then only name the punch words. The default `"voice"` draws the key phrase on top and the spoken chunk under it. `"accent": "marked"` draws only the words a type line lists in `accent` (`props.beats[n].type[i].accent`, an array of words of that line, such as `{ "text": "ROADS RACE", "at": 0.3, "accent": ["RACE"] }`) in the accent role and the rest in ink (in order "voice" the key phrase is ink with those words in accent; in order "spoken" those spoken words are in accent wherever they fall, every time they are said in the beat); a line with no list has no accent word, and the default `"phrase"` draws the whole key phrase in accent (in order "spoken", every word of the type lines). A beat can move the block or keep it off footage UI with a `block` piece, `"block": { "top": 330, "avoid": [{ "x": 68, "y": 820, "w": 818, "h": 200, "what": "the prompt box" }] }`: `top` is the block's first line for that beat instead of `text.top`, `size` (60 to 220) its type size for that beat instead of `text.size` (for a chunk that wraps to three lines where only two fit), and `shorts-block-over-ui` (error) flags any line of the block that covers an `avoid` box (design pixels, 1080 x 1920) while it is on screen. Without the `text` key, or with `"mode": "column"`, everything renders as before. Turning it on for the first time re-renders the captions overlay once.

`config/defaults.json` has no style. Without one, `yt cut lint` on a Short (the first step of `yt build`) says so and stops:

```
this video has no shorts.style; a Short takes its look from the video's own style. Run the style bakeoff (skills/shorts/SKILL.md, step 2) and put the owner's pick in video.json shorts.style
```

A style comes from the video's own bakeoff and the owner's pick. A video reuses another video's style only on the owner's say.

### The type column

One to three words at a time sit in the word slot, the bottom line on the slot's bottom (`tools/motion/hf/_shorts/type.mjs`). A line's size fills the column from its length and the face's `advance`, up to 188 px (`tools/motion/lib/short-type.mjs`). A line that would read under 36 px is refused with a request to shorten it.

With `entrance: "slam"` a line builds from blocks in the `stage` colour, removed in steps of the style's `motion.clockFps` clock. A line that starts on frame 0 is already half open, so the hook shows on the first frame. With `entrance: "set"` a line rises into place over `motion.enterSec` with `motion.easeOut`, then holds still.

With `exit: "climb"` the earlier line turns to the `dim` colour and steps up when the next one starts. A line that would climb above the safe box top is gone on that step. With `exit: "cut"` the earlier line is gone on the frame the next one starts.

### The beat's own sound

The render of a Short has no sound. An unmuted beat with `ownSound: true` keeps its own file's sound under the render, in the preview, the storyboard draft and Resolve (as a baked clip). A beat with `ownSound: true` and `mute: true` gets its sound from a music cue on the same file instead. With both a cue and no `mute`, only the cue plays.

### The picture pieces

The rest of the kit draws in the same style roles (`tools/motion/hf/_shorts/`):

- The hero panel is a beat's own footage. A `full` hero fills the frame. An `under` hero fills the column from `shorts.kit.panelTop` (470) to the safe box bottom. It is cut from the beat's vertical render by a cover fit around the reframe target, so the privacy patches are already in it (`tools/motion/lib/short-hero.mjs`). A pixel picture scales by a whole number with hard pixels, never 1.5x. `page: "dim"` darkens a bright page; `page: "invert"` turns it dark and keeps its hues.
- The counter counts up to its number over `motion.counterSec`, with a fill drawn on the same clock: a `trace` of real values (the last one must be the number), a `bar`, a `grid` or `checks`. The number lands on the last frame, then punches through `motion.punch` on the stepped clock.
- The spine is one cell a step across the top of the safe box. A cell fills when its step ends and stays filled. With a spine the word slot starts under it.
- A depth move takes the old picture out from a cause point and brings the new one in from depth over `motion.depthSec`. It needs a cause and counts against the transition budget.
- A stand-in is a designed picture for what the footage cannot show. Its heading says "illustration" and it holds 4 s at most (`shorts.kit.standInMaxSec`).

### The Short shot

One shot draws every designed part of a Short. It sits in the Short's own `motion.json` with `composition: "Short"` and no `beat`, and its `props.beats` names the kit pieces of each Short beat by number:

```json
{ "cut": "cut.json", "shots": [{ "name": "short", "composition": "Short", "props": {
  "beats": {
    "1": { "hero": "under", "type": [{ "text": "IT BOOTS", "at": 0 }] },
    "2": { "counter": { "to": 42, "at": 0.2, "fill": "bar" } },
    "3": { "depth": { "cause": { "x": 480, "y": 900 } } }
  },
  "spine": { "steps": [1, 2, 3] }
} }] }
```

The pieces are `type`, `counter`, `standIn`, `hero` and `depth`. Times inside a beat count from that beat's start. A footage beat always shows its hero (`full` unless it says `under`), cut from its vertical render, so run `yt cut focus` first: the shot refuses a footage beat that has no vertical render yet. A designed beat with nothing to draw is refused too. `spine.steps` names the beat each step ends on. `yt motion render` fills in each beat's start and length, the vertical renders and the style from the Short's cut and video.json, so the scene reads nothing else (`tools/motion/lib/short-props.mjs`).

The shot renders once for the whole Short, into the Short's own output folder (`<output>/shorts/<name>/motion/`), never the long video's. A portrait draft is 540x960. `yt cut timeline --focus` then plays that one render beat by beat, each clip starting at its beat's start (`tools/roughcut/lib/short-render.mjs`). Until the render is current, each beat plays its own vertical render and the build says so.

Card and Lines are not in a Short's menu: `yt cut lint` refuses them on a Short beat, and any other composition too. A Short's motion list holds one Short shot. Its depth moves, plus one for a spine however many steps it has, count against `motion.transitions.budget` (warning `shorts-follow-moves`; QA adds the follow moves it measures). A portrait list outside `shorts/` is not a Short and keeps Card and Lines.

## Where its files go

Everything a build writes for a Short lands in `<output>/shorts/<name>/`: the preview, the FCPXML, the QA report, the voice timing, the verify and focus work, the storyboard and the export record. Its import file is `next-import-short-<name>.lua` in `paths.outputBase`. It never writes `next-import.lua`, so the long video's import stays as it was.

Its own files sit in its folder, next to its `cut.json`:

- `voice.wav`, its reading. Until that file exists a Short has no voice at all; it never borrows the long video's. The owner's clone can make it ([clone-the-voice.md](clone-the-voice.md#a-short)); then `voice.json` next to it is the clone's note, every cloned beat is marked `synthetic`, and the owner ticks the synthetic box at upload.
- `captions.srt` and `captions.json` (see Captions below), `voice-changes.json`, `voice-approved.json`.
- `voice-claims.json`, the claims behind its voice lines, read by `yt cut honesty` on the Short. The long video's claim file is never read for a Short. With none, a number or a name in a line with no claim is a warning, the same as a long cut with no claim file.
- `motion.json`, if it has designed shots. The long video's `motion.json` is never read for a Short.
- `paper-edit.md`, written by `yt cut paper` and `yt storyboard`.
- `storyboard/approvals.jsonl`, the owner's yes for this Short's storyboard. Approving a Short leaves the long video's approval live, and the other way round. `yt build --final` needs the Short's own approval. `yt storyboard approve --clear shorts/<name>/cut.json` clears the Short's; without a list it clears the long video's.

The story check uses the Shorts thresholds from config (`shorts.story.thresholds`): the artifact on screen by 2 s, at least one peak, ending on the artifact, no end card, 15 to 40 seconds long. A Short does not need a goal beat.

## Commands

Which moment makes a Short, and why a Short from a long video is built like a standalone one: [shorts-from-long-videos.md](../explanation/shorts-from-long-videos.md).

An agent drafts a Short with `/yt:shorts <name>` (`skills/shorts/SKILL.md`): the beats and key phrases, the style bakeoff when the video has no `shorts.style`, one kit piece per beat, the motion list, the self-checks, the storyboard strip for the owner, then the phone look copy and the Resolve build after the owner's yes. It names the nine owner gates in order.

Run these in the video folder. Inside `shorts/<name>/` (or a folder under it) `yt cut` and `yt build` with no list take that Short's `cut.json`; anywhere else they take the long cut. A video folder reached through a symlink still counts its Shorts.

```
yt cut lint shorts/<name>/cut.json
yt build shorts/<name>/cut.json
yt build shorts/<name>/cut.json --resolve
```

`--resolve` imports the Short into the video's own Resolve project as a 1080x1920 timeline named `<long cut name> short <name> <date> <time>`, so it sorts next to the long video's timelines. It goes through a one-time import file and never touches the long video's `next-import.lua` (see [import-into-resolve.md](import-into-resolve.md#which-file-is-imported)). Run `yt cut install-resolve` once and restart Resolve before the first Short import.

Two looks at a built Short, both from its preview:

```
yt cut strip shorts/<name>/cut.json
yt cut review --copy shorts/<name>/cut.json
```

`yt cut strip` cuts stills at 0, 0.5, 1, 2, 4 and 8 s (the ones inside the Short) plus the middle of each beat, and tiles them into `strip.png` in the Short's output folder. `strip.txt` next to it names each tile's timeline time, beat and voice line. A beat middle within 0.1 s of a fixed still is one tile.

`yt cut review --copy` writes `review.mp4` in the Short's output folder: the preview at a constant 12 Mbps with x264, so a phone shows the motion and the type the way the upload will. QA reads its bitrate. Plain `yt cut review` is still the phone notes page, for a Short as for the long cut. Both refuse while OBS records and on a list that is not a Short.

`yt cut coverage` on a Short prints one line and passes. The owner's decisions in `scratchpad.md` belong to the long video and are covered by the long cut (`cut.json`), so a Short has nothing to map them to.

## Filling the 9:16 frame

Every footage beat of a Short sets `frame`: follow a word on screen, a fixed crop, or a stack of two recordings of the same moment. The fields are in [cut-list.md](../reference/cut-list.md#portrait-frames). `yt cut focus` picks the window and prints it per beat (`window follow 1215x2160, 2 moves (3.5 s, 6.0 s), x0.89`), and `yt cut beat --beats N --stills` also writes `<name>@window.png`, the window drawn on the beat's first frame. The window is drawn at full size and only pans, so the picture stays as sharp as the recording.


### Name the stack panels

A recording can carry its own baked labels, and a text block centred on the seam covers them. Crop the baked label out of the panel, and name the panel from the cut list instead:

```json
"frame": { "mode": "stack", "top": { "crop": [..], "label": { "text": "REAL MIAMI" } }, "bottom": { "src": "..", "in": 0, "crop": [..], "label": { "text": "OUR CITY", "pos": "top-left" } } }
```

`pos` is `top-left` (the default), `top-right`, `bottom-left` or `bottom-right`. The Short scene draws the label on the page, not in the footage, in the style's `typePlate` (or the stage colour when the style has none) and the ink role, 36 px (the kit's smallest text), in capitals, up to 24 characters. It sits 24 px in from the corner of its panel, inside the safe box, so it is never above the Shorts top UI. When both panels have a top-* label, both sit at the larger of the two offsets below their panel tops (the safe box forces the top one down), so they line up; the lower one may then pass the safe box bottom, but stays in its panel and above y 1500 (`shorts-label-offset` and `shorts-label-zone`, errors). A text block over a label is a `shorts-block-over-ui` error, with no declaring needed. Move the label with `pos`, not the text: a block that runs to the left edge leaves the top-right corner of the bottom panel free.

## Captions

A Short's captions are the owner's real voice, one word at a time (`shorts.look.captions.wordsPerChunk`). A word shorter than `minSec` takes the next one, up to `maxWords`. Each chunk shows until the next starts, or `holdSec` past its word when a pause follows. If the hook's first word starts within `firstAtMaxSec` of the start, its chunk starts at frame 0.

- `emphasis` on a beat draws that one word of its line in the style's accent role.
- A word the Short shot's type column shows on that beat (`props.beats[n].type`) is not captioned, so the frame never says it twice. The same word on another beat still is. `yt audio captions` names the words it left out and why.
- `yt audio captions shorts/<name>/cut.json` writes `captions.srt` (the chunks, for reading and for Resolve) and `captions.json` (the cues the overlay draws, with the accent word marked) in the Short's folder.
- The timeline build draws `captions.json` with the HyperFrames `Captions` scene into a transparent ProRes 4444 overlay on track V2. Each chunk sits centred in the kit's word slot (`shorts.kit.wordSlot`, x 68 to 886, y 300 to 440), under the spine when the Short shot has one. When the Short shot has a type column or a counter, the chunks go to `shorts.kit.captionSlot` (y 1070 to 1250) instead, so they never share space with the type. A long chunk is set smaller to fit, never under `shorts.kit.minTextPx`. A Short ignores the video's `captions.overlay`, so a long video that turns its overlay off still gets its Short's text on V2; set `shorts.captions.overlay` to `false` to turn the Short's overlay off.
- How the words look comes from the video's `shorts.style.captions`: `size`, `weight`, the palette `role` of the words, and `plate` (`none` for bare words, `panel` for a flat panel in the style's panel colour). With no `shorts.style` the overlay refuses, like the Short scene.

## How QA reads a Short

`yt cut qa` on a Short reads the 1080x1920 preview with the same rules as the long cut, sized for the portrait frame.

- The caption zone is the word slot (y 300 to 440, or under the spine), or the caption slot (y 1070 to 1250) on a Short with a type column or counter. Text that OCR finds there is flagged `caption-overlap`. In text block mode the zone is the block's own band, and lines made only of the block's words are left out. With no caption slot a beat whose type column draws in the shared slot is skipped here; `shorts-caption-type` checks a caption box against its type lines (climbing ones included) and its counter value instead.
- The camera plan thresholds (`qa.plan`, all the `...Px` ones) were set on 4K, so a 1080x1920 cut uses half of each.
- A follow move that the reframe planned (`reframe.windows` with `move`) is not `camera-drift`. A pan nobody planned still is.
- A portrait shot has no heading, so `heading-overlap` skips it.
- `look-reference` compares a stand-in beat (no footage) with the kit's own strips, `skills/motion-craft/refs/short-type.portrait.hyperframes.json` and `short-counter.portrait.hyperframes.json`. They were cut from a render in a test style, so they compare where light and dark sit, not the look. A light-stage style may warn; that warning is provisional. Footage beats are the recording and are not compared. To cut a new strip: `node tools/roughcut/lib/ref-strip.mjs --portrait <video> <piece> <where the video came from>`.

On top of those, a Short gets its own phone rules (the `shorts-...` rules in `skills/video-qa/rules.md`, thresholds in config `shorts.qa` and `shorts.reframe`):

- From the cut and the plans, no preview needed: the reframe target, the captions and the type stay in the safe box (`shorts-safe-zone`); the Short runs 15 to 40 s; the first caption chunk starts within 0.3 s; the last beat shows the result; a window is not blown up past 1.25x (warning) or 1.5x (error); the target text is 36 px or more, also when it is shrunk into the `under` box; follow moves, depth moves and the spine stay within the transition budget; stand-in beats in a row stay under 4 s; full-size footage fills half the Short and the artifact 30%; something lands in the first 0.5 s of every beat; a pixel picture scales by whole numbers with no bars.
- From the preview: frame 0 has picture and text and is not a wall of words; text touching the edge of the frame or a stack panel is cut; one bright frame at a cut is a white flash; `review.mp4` in the Short's output folder is 8 Mbps or more.

A stack's bottom panel is not held to the safe box. Voice start is read from the first caption chunk, or from beat 1's `voiceAt` when that is earlier (words the type column shows are not captioned, so the first chunk can come late), and a Short with no captions yet gets "no voice yet" (an error with `--final`). A type line is never taller than the word slot: `fitSize` caps it at the slot's height, so a short key phrase stays inside the safe box.

## The reading

A Short's lines are read by the owner's clone: `yt voice clone read shorts/<name>/cut.json`, then the steps in [clone-the-voice.md](clone-the-voice.md#a-short). The cloned beats carry `synthetic` and the owner ticks the synthetic box at upload (QA rule `shorts-synthetic-unmarked`). The booth, `yt voice approve` and `yt voice claims` work on the long cut only and refuse a Short's list, so a Short never writes its lines into the long video's booth state or approvals.

## After the export

These take the Short's list the same way `yt build` does (`shorts/<name>/cut.json`, or run inside `shorts/<name>/`).

- `yt export check shorts/<name>/cut.json [file]` judges the Short's export against its own timeline (`<output>/shorts/<name>/build/last-timeline.json`, so a 1080x1920 file at 873 frames matches a Short of 873 frames). With no file it takes the newest export in `<output>/shorts/<name>/export/`. It writes `<output>/shorts/<name>/build/export-check.json` and never reads or writes the long video's records. A path to an export file under `<output>/shorts/<name>/` finds the Short without the list. A Short that was never built stops with "no built timeline on record", it does not fall back to the long timeline.
- `yt shipped shorts/<name>/cut.json <video id or link>` records the upload in `shorts/<name>/measure/shipped.json`, with its own 48 h and 7 d clocks. It does not call the scout (a Short has no pitch of its own and the scout keeps one link per pitch), so the record has `"pitch": null`. The long video's `measure/shipped.json` is never touched. `yt measure shorts/<name>/cut.json --label 48h` reads that record and writes `shorts/<name>/measure/48h.json`. A Short is not ranked against the long videos and adds no findings to the shared notes.
- `yt audio music apply shorts/<name>/cut.json` reads the music picks in the Short's own output folder (`<output>/shorts/<name>/audio/music-picks.json`), which `yt audio sfx studio shorts/<name>/cut.json` writes there, and changes only that Short's `cut.json`.
- Its packaging is in [package-a-short.md](package-a-short.md), and posting it as an Instagram Reel and on TikTok by hand in [post-a-reel.md](post-a-reel.md).

Picking the moments and testing a Short's hook come in later steps.
