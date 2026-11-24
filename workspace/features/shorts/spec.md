# Shorts: vertical clips rebuilt from a finished long video

Status: revised 2026-11-17 after the owner's look feedback. Plan 1 is built; plan 2 is built up to its look gate (Tasks 1 to 9 and 12). This revision replaces plan 2's portrait Card and Lines with a Shorts motion kit (section 4). The first video to get Shorts is motion-design-comparison. Second revision the same day: there is no one Shorts style; each video's Shorts get their own style, and the kit is style-free (section 4).

## Intent

The channel posts one long video every few weeks. The research of 2026-11-13 and 2026-11-16 (the Shorts and Reels reports and the Instagram growth report in the owner's reports folder) says Shorts and Reels are a reach tool: they find strangers, and the long video does the converting. The owner wants 2 or 3 Shorts per long video, posted to YouTube Shorts and Instagram Reels from the same file.

The yt tools today make one 16:9 timeline per video. Nothing in them makes a vertical picture, burns in phone-size captions, records a per-Short hook, checks a phone safe zone or prepares Shorts packaging. This feature adds that, reusing the build, QA and Resolve import the owner already trusts, so every fix to the long-video pipeline also improves Shorts.

## Decided by the owner

These are the owner's calls and are not reopened here.

- Shorts are rebuilt from moments of a finished long video, not cut from its 16:9 export.
- The owner's own voice reads a new hook line per Short. The owner records it in the booth, then it goes through the voice filters and enhancements. Changed 2026-11-25 (owner: "Yes, everywhere"): a Short may be read by the owner's professional clone (`yt voice clone read shorts/<name>/cut.json`). Its cloned beats carry `synthetic` and the owner ticks the synthetic box at upload, as on the long cut.
- Vertical-native picture: zoom into or follow the action, or stack the result above the process. Big burned-in captions in the video's own Shorts style.
- 15 to 40 seconds. It ends on the result. No "watch the full video".
- The owner posts to YouTube Shorts and Instagram Reels, the same file. Agents never upload.
- Shorts go out after the long video is public, so each links to it as the related video.
- Approach A (owner, 2026-11-16): each Short is its own small vertical cut list, `shorts/<name>/cut.json` in the video folder. It goes through the same build, QA and Resolve import as the long video, as a vertical 1080x1920 timeline. B and C were rejected (see Approaches).
- Shorts are motion design with more real footage of the artifact, built in HyperFrames. There is no one style for Shorts: each video's Shorts get their own style (owner, 2026-11-17). Shorts are a framework feature; no Shorts for the NES episode, the first video is motion-design-comparison. (Owner, 2026-11-17; words under Owner answers.)

Everything else below marked "lead's call, owner can overturn" is a proposal.

## Goals

- `yt shorts` proposes 3 to 5 moments from the long video's finished cut. The owner picks 2 or 3.
- Each picked Short gets `shorts/<name>/cut.json` with `width: 1080, height: 1920`, built with `yt build shorts/<name>/cut.json`.
- Every Short is built from the motion kit (section 4): big type that is the spoken phrase, real artifact footage in a hero panel, quantities that fill, a depth move between ideas. Designed for a phone, not adapted to one.
- Footage fills its panel from the original recordings at full resolution. Nothing is letterboxed by accident.
- Captions are part of the picture, in the kit's type, inside the phone safe zone.
- An agent drafts a Short with the kit from the long video's cut list and motion list, at the quality of the ep1 drafts, for any video.
- The owner records all of a video's hooks in one short booth session. Each hook goes through the same voice chain as the long voice.
- The vertical timeline lands in the video's own Resolve project, and the owner judges it there.
- QA adds Shorts checks: safe zone, length, first frame shows the hook, ends on the result, no cut text, no white flash, no unreadable inset, footage share, bitrate, no foreign watermark.
- `yt export check` and `yt packaging check` know a Short: a vertical export spec, a Reels caption, a cover frame, and the related-video note.

## Non-goals

- Uploading, posting or scheduling. The owner does all of it, in the apps.
- Measuring Shorts and Reels (viewed vs swiped, subscribers per Short, sends, skip rate, follows per Reel). That is a later feature. This one only keeps a place for the posted ids (see Packaging).
- Shorts from footage that is not in the long video.
- Memes in Shorts. The meme vault is 16:9, and a 2 s meme is a large share of a 25 s Short. A later feature can add them through `/yt:memes`.
- Instagram trial reels and hook A/B variants.
- Portrait versions of the long video's motion shot types. A Short redraws a designed idea with the kit; it does not port the 16:9 scene.
- Shorts for the NES episode (owner, 2026-11-17). Its three drafts stay in the stage-sheet folder as the quality bar.
- Changing the long video's cut, renders, voice or Resolve timelines in any way.

## Anti-goals

These count as failures even if the code works.

- A Short that shows a moment the long video did not, or puts a voice line over a picture it was not about.
- A 16:9 picture shrunk into the middle of the vertical frame with bars around it, because a beat had no reframe.
- A static card or chart in a tall frame with captions under it. Every beat has something landing or moving by 0.5 s into it.
- A whole web page or terminal shrunk into an inset nobody can read, or a small sprite in a black box.
- A spoken number or name that the vertical crop cut out of the picture.
- A crop that makes private text readable that was too small to read at 16:9, and no QA rule catches it.
- Building a Short overwrites or confuses any output of the long video: its preview, FCPXML, import file, QA report, voice timing, booth state or export record.
- A cloned voice in a Short with a cloned beat left unmarked, or any voice that is not the owner's or the owner's clone (2026-11-25).
- A second stranger test, written apart from the one feature/breakout-odds adds.

## Constraints from AGENTS.md that bite

- Honesty. Every picture is real footage, a cast, or a render from real code. A hook line says only what the record shows. Real chronology is kept: a Short does not reverse events for a better opening (owner, 2026-11-16: no flash-forward).
- Line vs picture. A number is spoken only when the picture shows it. The vertical crop is a new way to break this: the 16:9 frame showed the number, the crop may not. `yt audio picture` and `honesty` must read the vertical renders, not the source.
- No face, no country, no employer, no money, anywhere: picture, captions, hook, title, Reels caption, cover.
- Privacy patches are solid colour, never a blur, and never waived. A push-in makes small text readable, so the privacy OCR runs on the rendered vertical frames as well as on the source.
- Owner gates hold. Nothing moves past a gate without a named yes (see Owner gates).
- The owner judges a cut on the Resolve timeline. After every build, say whether the newest Short timeline is in Resolve and name it.
- Loudness. No music in a Short (owner, 2026-11-16): the owner's voice plus the footage's own sound. Effect cues only on story moments, at least 12 dB under the voice, from the licensed library. No sudden jumps.
- The look is the video's own Shorts style (section 4), not the 06 look and not a channel default. Whatever the style, colours keep one meaning across the Short (a Short is its own video for this rule), there is one backdrop, and a hold has no idle drift.
- 0 to 3 words of designed text per frame; a dimmed earlier type line is dim-and-mark, not new words. No label chips, no source or date captions. A tag naming the thing in its own panel (a pane's role) counts as the graphic's own heading; the drafts used them, the owner has not ruled yet.
- Hard cut by default. A depth move needs a cause and counts against the Short's transition budget (`motion.transitions.budget`, 3 today). The same move repeated as one device (each step of the progress spine) counts once (owner, 2026-11-17).
- No AI-use disclosure in voice or description. No model or vendor names in title, caption or cover.
- Agents never upload or post. The guard already denies it.

## Approaches

A. Picked by the owner (2026-11-16). Each Short is a small vertical cut list that goes through `yt build`, QA and the Resolve import. Trade-off: the build and QA must learn a vertical frame, and a Resolve import per Short is slower than an mp4. In exchange every gate, honesty check, privacy rule and loudness check the long video has applies to Shorts with no second code path, and the owner reviews in Resolve as the rules say.

B. Rejected: render each Short straight to mp4 in code, no Resolve. Faster and deterministic, but the owner could not judge or hand-fix it on the Resolve timeline, and most QA rules read `cut.json`.

C. Rejected: the owner cuts each Short by hand in Resolve. Full control, but nothing checks it (honesty, safe zone, privacy), and it costs an hour or more per Short.

The motion kit keeps A, it does not bring B back. Lead's call, owner can overturn: a Short's picture is one HyperFrames composition timed by its cut list, rendered once, and laid on the vertical timeline as one clip per beat (in and out points into the same render). So persistent pieces (the type column, the spine) carry across beats, while the owner can still trim, drop or reorder at a hard cut in Resolve, and every QA rule still reads `cut.json`.

## The flow

1. The long video is finished: its export passed `yt export check` (the cut stamp in `<output>/build/export-check.json` matches `cut.json`). That stamp is what "locked" means here, since the tools have no other lock record. `yt shorts` refuses before it.
2. `yt shorts propose`: 3 to 5 candidates. Owner gate: the pick.
3. `yt shorts plan <id>`: writes `shorts/<name>/cut.json` and its hook line. Owner gate: each hook line.
4. An agent drafts the Short with the kit (see "Drafting a Short"): `shorts/<name>/motion.json`, the self-checks, a frame strip. Owner gate: the strip, the Short's storyboard.
5. Booth: all hooks in one session. Owner gate: the takes.
6. `yt shorts voice <name>`: the Short's reading, through the voice chain. The type and captions retime to it.
7. `yt build shorts/<name>/cut.json --resolve`. Owner gate: the look check on a phone (first Short of a video, and any Short with a layout the owner has not seen). Then the owner reviews each timeline in Resolve.
8. The owner exports. `yt export check` with the Shorts spec.
9. `yt packaging check shorts/<name>/cut.json`. Owner gate: packaging.
10. The long video is public. The owner posts each Short on both platforms and sets the related video.

## Components

### 1. Picking moments (`tools/shorts/`, new)

A new tool, `yt shorts`, with its pure functions in `tools/shorts/lib/` and tests in `tools/shorts/test/`, like the other tools. A new command file, `commands/shorts.md`, runs the agent part.

Lead's call, owner can overturn: `yt shorts propose` proposes 3 to 5 moments, each with a reason and a draft hook. The owner picks 2 or 3.

- A script scores ranges of the long cut's beats that add up to 15 to 40 s of picture (after a hook of about 3 s). It reads `cut.json` (`peak`, `shows`, `built`, `goal`, `voice`, `evidence`), `moments/moments.json`, and `measure/48h.json` or `7d.json` when they exist. Shorts go out after the long video is public, so a 48 h reading often exists, and its replays by beat (`tools/measure/lib/retention.mjs`, `dips.mjs`) are the best signal of a clip-worthy moment.
- Plus: a `peak` (a fail then a reveal scores highest), an artifact beat, a replay, voice lines that stand on their own. Minus: a beat that needs earlier context, a dip, a `card`, a stand-in, a range that cannot end on an artifact beat.
- An agent then writes, for the top ranges, a reason and a draft hook into `shorts/candidates.json` (new schema, `schema/shorts-candidates.schema.json`). The script checks it: length window, ends on an artifact beat, every fact in the hook points at a beat, a moment or a log.
- Each hook passes the stranger test: one line a non-coder gets, a familiar reference, a stake, a visual payoff, filmable for real. It reuses the scout's test now on main (`stranger` in judge.json, the jargon list in `scout/config/idea.yaml`). No second one.
- The owner sees every candidate in full in the chat, with its score, its beats by long-video timeline time, the reason and the hook. Never an id alone.

The measurement of 50 top Shorts (2026-11-16, `top-50-shorts-measured.md` in the owner's reports folder) sets these defaults. They stay provisional until the channel's own Shorts data replaces them:

- The hook is the first sentence, about 12 words, a claim about what happened, not a question. The check warns on a hook over 15 words or one that ends in a question mark.
- The opening: the Short starts on the most striking real frame of the chosen moment, in real order, with the hook line over it, and ends on the result (owner, 2026-11-16).
- The first second must show a result or a clear shape (the artifact running, a designed graphic), never plain terminal text. Shorts built mostly from plain screen footage did worse in the sample (median 14x the channel's usual views against 31x; small sample, weak evidence). The picker scores each range's first second: plus for an artifact beat or a designed shot, minus for a beat whose first frame is mostly terminal text. The agent confirms it from a still of that frame.
- Length and cut rate did not predict a winner. About 2 cuts per 10 s is typical; it is a guide in the report, not a check.

### 2. The Short's cut list (`schema/cut.schema.json`, `tools/roughcut/lib/cut.mjs`)

`yt shorts plan <id>` writes `shorts/<name>/cut.json`. It is a normal cut list with `width: 1080`, `height: 1920`, `fps: 30` (its own timeline rate, see the settled list), and these additions (the schema has `additionalProperties: false`, so each is a schema change):

- A top-level `short` object: `from` (the long cut, `../../cut.json`), `fromStamp` (its cut stamp when the Short was planned), `candidate` (the id in `shorts/candidates.json`). Lint warns when the long cut's stamp has moved since.
- Per beat, `from`: the long beat it comes from (its number and label). The footage may reach past the seconds the long cut used: more of the same recording, or another real recording of the same moment (owner, 2026-11-17, replacing the 2026-11-16 answer). Lint checks that `src` is an original recording or a render from real code, never generated media; that a beat whose `src`, `in` and `dur` lie outside its `from` beat's span carries `reach: { moment }`, one line naming the moment it shows; and that the Short's beats keep real order (their `from` beats never go backwards). No fact the long video did not show.
- Per beat, `frame`: the reframe (see 3). Required on every footage beat of a portrait cut. Refused on a landscape cut.
- The hook beat: the first beat, `hookEnd: true`, with the new hook line as its `voice`.
- `synthetic` works on a Short beat as on the long cut (2026-11-25; it was refused before, when a Short had no cloned voice).
- `story.thresholds` for Shorts come from config, not from each list: the artifact by 2 s, at least 1 peak, ends on the artifact, no end card, length 15 to 40 s.

Lead's call, owner can overturn: after the hook, the Short reuses the long video's voice lines, re-cut to fit. A line is a whole long line or a run of whole sentences from one. A cut inside a sentence needs the owner's approval in the Short's `voice-changes.json`, with their words, like any other line change.

A Short is a cut list in its own folder, but today many outputs are named after the list file's basename, and every Short's file is called `cut.json`, the same as the main cut. So the build needs a Short context (lead's call, owner can overturn):

- A list at `shorts/<name>/cut.json` gets the video's config with a `shorts` overlay and `paths.output` at `<video output>/shorts/<name>/`, so every output lands there with no name change. `voice.file`, `captions.srt`, the motion list and voice approvals point into `shorts/<name>/`. The import file is `next-import-short-<name>.lua`. Built in plan 1.
- The coverage step (scratchpad decisions) is skipped for a Short, with one line saying so.
- The storyboard approval is the Short's own, kept in its folder: the frame strip of "Drafting a Short".

### 3. Vertical reframing of screen footage (`tools/roughcut/lib/focus.mjs`, `tools/motion/lib/focus-move.mjs`, `tools/motion/hf/Focus/`)

Built in plan 2 (Tasks 1 to 4). The reframe is now how the kit's hero panel (section 4) cuts footage, not a look of its own.

The Focus shot already cuts each clip from its original recording, reads the screen twice a second with OCR, finds the target line, covers private text with solid patches and renders on HyperFrames. Reframing is a new mode of the same shot: the recording is laid out so the window fills the frame, and the camera only pans.

`frame` on a beat takes one of three modes:

- `follow`: a 9:16 window in source pixels that follows the target. The target comes from `fx.target` or the beat's first `verify` text, found the way Focus finds it now. The window holds still while the target stays inside a dead zone, and moves only when it leaves, with the existing easing. No drift on a hold (the AGENTS.md rule), and a move counts against the transition budget like a push-in.
- `crop`: a fixed rectangle `[x, y, w, h]` in source pixels for the whole beat, for a game or app window. With `sharp` for pixel art, as in `screens`.
- `stack`: two real panels, the result above the process, each its own source and window (`top` and `bottom`, each `{ src, in, crop | follow }`), split at a set height. Lead's call, owner can overturn: both panels show the same moment in time by default. Lint checks it with the footage times (`mediaDates`, file times) when it can, and warns when it cannot tell.

Casts (`tools/cast`) are text, so a cast beat re-renders at a portrait size with a larger font, cropped to the rows and columns where the action is, instead of cropping pixels.

How a reframe is chosen (lead's call, owner can overturn): `crop` on a source with a `screens` crop (a game, an emulator, a render), `follow` on screen footage with a target, and `stack` only where the candidate asked for result and process together. The drafts showed both work only as tight crops: a game below its score line, a pane's whole lines one pane at a time. Stack stays the exception: none of the top 10 measured Shorts used a split frame. A footage beat with no `frame` is a lint error in a portrait cut, so nothing letterboxes by accident.

How a reframe is checked:

- `yt cut focus --plan` prints each beat's window path in source pixels, and `yt cut beat --stills` draws the window on the full source frame, so the agent and the owner see what the crop leaves out.
- The target text is inside the window and inside the safe box on every sampled frame.
- The target's text height on the 1080x1920 frame is at least a readable size on a phone. The builder sets the number from a test on a real phone and puts it in config.
- No text is cut at the window edge (the existing `edgeText` rule, sampled at a portrait size).
- Full resolution: the window is never upscaled by more than a set factor (lead's call: 1.25x, a warning above it, an error above 1.5x). A 4K recording gives a 1215x2160 window, which is downscaled, so this mostly bites on 1080p sources. A pixel source (`sharp`) is exempt and scales by a whole number, nearest-neighbour.
- Privacy: patches are placed on the source before the crop, as now, and the `privacy-*` QA rules plus the final leak scan run on the vertical render.

### 4. The Shorts motion kit (`tools/motion/hf/_shorts/`, `tools/motion/hf/Short/`, `tools/motion/lib/`)

Two vertical sheets failed (Owner answers, 2026-11-17). Sample C ("Slam") and three bespoke ep1 drafts on it (`~/Movies/yt/_stage-sheet/shorts-ep1/`, notes.txt and build.mjs each) set the quality bar. They are a bar, not a template: their face, colours and stepped entrance were ep1's style.

The kit is style-free. It holds the mechanics those drafts share (layout in the safe box, fitting type to a column, footage that fills its panel, counters driven by data, a spine, timing against beats, the render) and takes every look decision from the video's `shorts.style` (below). A video's Shorts may use any subset of the pieces and add scene code of their own in the video folder.

Lead's call, owner can overturn: HyperFrames pieces in `tools/motion/hf/_shorts/`, in plan 2's 1080x1920 design box, composed by one `Short` scene per Short from `shorts/<name>/motion.json`. Geometry and timing limits come from config `shorts.kit`; the look comes from `shorts.style`. The pieces:

- Type column. The spoken phrase is the picture. Each key phrase lands big, in the style's face, as it is said, sized to fill the column x 68 to 886: size = 818 / (characters x the face's advance), capped. Earlier lines leave the way the style says (ep1 climbed and dimmed to about 30%). The entrance is the style's: the kit ships `slam` (blocks on a stepped clock, ep1's) and `set` (an eased settle) as examples, and a video can add its own.
- Hero panel. Real footage of the artifact, big, cover-fit to its box through the reframe of section 3, so it never shows bars. Pixel sources scale by a whole number, nearest-neighbour. The crop sits inside the picture's own edges (below a score line, on whole lines of a pane), so no text is cut. Full bleed, or a box under the type (the drafts: x 68 to 886 from about y 470 down). A page much brighter than the style's backdrop is dimmed or inverted with its hue kept, so it never flashes.
- Counter and fill. A quantity that fills, not a figure that sits: a count runs with a trace, grid, bar or row of checks at the same rate, with timing and finish from the style (ep1: 1.5 to 2.25 s, ease-out, a stepped punch). The numbers come from the data the long video showed. Check rows land and pass one by one.
- Progress spine. For a workflow Short: a row of cells at the top of the safe box, one per step. When a step ends its picture goes into its cell and the cell fills, with the style's motion. It persists across the Short and ends with every cell done.
- Depth move. The designed move between two ideas, in the style's motion (ep1: the old picture pushes past the lens while the next comes forward from depth). It needs a cause and counts against the budget. Everything else is a hard cut.
- Stand-in. A drawn picture of something the record has but no footage shows. Its heading says "illustration"; any real data in it is drawn from the data. At most about 4 s in a row.
- Captions in the picture (section 5): one to three words in the style's type, in the layout's word slot, never a strip under a card.

What the pieces share, whatever the style: one backdrop, the style's colours only with one meaning each, nothing read under 36 px, everything read inside the safe box x 65 to 888, y 290 to 1250 (footage may run below it as picture), no idle drift on a hold, and something lands or moves within 0.5 s of each beat's start. Frame 0 is already moving and already shows the hook: the hook's first phrase half built over the artifact.

#### Each video's Shorts style (`shorts.style` in the video's `video.json`)

Lead's call, owner can overturn. The style holds every look decision: the face and weights and their advance, the palette as roles with one meaning each, the backdrop, the type entrance and exit, the motion vocabulary (easings, durations, the depth move, the counter finish), and the caption treatment. `config/defaults.json` has no style. A Short build refuses without one and says how to get one. A video may reuse another video's style only on the owner's say, recorded with their words.

How a video gets its style: a short reference study for that video's topic, then a designer bakeoff of 2 or 3 distinct directions, each rendered on one real beat of that video at 1080x1920. The lead looks at the frames before the owner does. The owner picks at the style gate (Owner gates for Shorts). The pick and the owner's words go in the video's scratchpad Decisions. Code builders never set a style on their own.

Plan 2 pieces that stay: the frame modes (3), the design box, the captions overlay with alpha (5), portrait QA and the vertical honesty, privacy and line-vs-picture reads (7, 8), no watermark and the synthetic mark on a cloned beat, and the Short context (2). Demoted: portrait Card and Lines. Their code stays, the drafting agent does not offer them; a one-line hold is a type column phrase. Stack is one hero panel layout among others. The 06 devices stay out of Shorts.

### 5. Captions (`tools/audio/lib/final-captions.mjs`, `tools/audio/lib/captions.mjs`, `tools/roughcut/lib/captions.mjs`)

Today the captions are an .srt burned by libass onto a transparent 1920x1080 ProRes track on V2, split into 2 lines of 42 characters, 1 to 7 s each, in Inter at the bottom of the frame. None of that fits a Short.

Lead's call, owner can overturn:

- The word times come from the same place as now: the Short's own reading, retimed, through `voicePieces`. Captions only from the owner's real voice.
- One word at a time by default (most top Shorts in the measurement do this), config `shorts.captions.wordsPerChunk` 1. At most 3 words, so a caption never breaks the 0 to 3 words rule. A chunk changes with the voice and never crosses a beat cut by more than `audio.captionSlack`.
- Captions are part of the picture (the reference study: the best Shorts have no caption layer for the main idea). A phrase the type column shows is its own caption and gets no chunk. Chunks fill the gaps over footage, in the layout's word slot (the drafts: about y 300 to 480, above the panel), not a band in the middle of the frame.
- Chunks use the type column's face and size rules and the style's caption treatment. Whatever the style: readable over busy footage, no per-word colour, at most one emphasised word. Built in plan 2 (Tasks 6, 7) as an alpha overlay on its own track, so the owner sees it apart in Resolve. The type column's phrases are in the picture track.
- Before the reading exists, type and chunks are timed at 2.6 words a second, as in the drafts. `yt shorts voice` retimes both to the real word times.
- The hook's first chunk is on screen from frame 0, and the hook voice starts within 0.1 s, so the first frame has text.

The caption and type style is part of the video's `shorts.style`, picked at the style gate and checked on the phone.

### 6. Hook recording and the voice chain (`tools/voice/`, `tools/audio/`)

Lead's call, owner can overturn: only the hooks are new recordings, all of a video's hooks in one short booth session.

- `yt voice booth --shorts` opens the booth (`tools/voice/booth.mjs`) with one line per picked Short's approved hook. Each line plays against the opening seconds of its Short's voiceless preview. Takes go to `voice/takes/` as new files, locked once closed, as now. The state goes to `<output>/shorts/hooks/booth.json`, never the long video's `<output>/audio/booth.json`.
- The owner approves or picks one take per hook, as for any line.
- `yt shorts voice <name>` builds the Short's reading in one file:
  1. the chosen hook take, through `yt audio cleanup` and, if the read needs it, `yt audio shape`;
  2. the long video's voice lines the Short uses, cut from the long video's final voice file (`voice.file`, already cleaned) at the word times in its transcript, so cleanup is not run twice;
  3. `yt audio level` on the whole reading, so the hook sits at the median of the long lines;
  4. `yt audio loudness --fix` to the Shorts target;
  5. `yt audio transcribe`, `script-check` and `retime` against the Short's cut list.
  From there it is one voice file with one timing, the model the preview, captions, Resolve and picture sync already use.
- QA refuses a Short whose reading has any piece from a cloned voice file (the clone sidecar from `tools/voice/lib/clone.mjs`), so the no-synthetic promise is checked, not trusted.

### 7. Build (`tools/roughcut/build.mjs`)

`yt build shorts/<name>/cut.json` runs the same steps in the same order, in the Short context from 2. Changes:

- The preview is made at the cut's own aspect. Today `tools/roughcut/preview.mjs` sets the width to 16:9 of the height.
- `honesty`, `picture` (line vs picture) and the verify OCR used for honesty read the vertical renders for a portrait cut, so a number cropped out of the picture fails.
- Story thresholds for Shorts (2).
- Motion renders at the timeline rate. Drafts at a third size (360x640) are too small to judge text, so lead's call: Short drafts render at half size (540x960), finals at 1080x1920.
- The `Short` scene renders once per build at 1080x1920, 30 fps, and the timeline cuts it into one clip per beat (Approaches).

Hard-won facts from the drafts, which the build must handle:

- The HyperFrames renderer runs its own ffmpeg at `-threads 18`; the heavy-job rule caps ffmpeg at 6. The builder finds a way to cap it. Until then a Short render runs under `taskpolicy -c background` as the machine's one heavy job.
- One shared render lock. Each draft script kept its own lock file, waited while OBS recorded, and let go right after the heavy steps. The framework gets one lock that every render takes.
- Bitrate. On dark flat graphics x264 CRF lands far under 8 Mbps (one draft came out at 0.35 Mbps). Review copies encode at constant 12 Mbps (`-b:v 12M -minrate 12M -maxrate 12M -bufsize 12M`, `nal-hrd=cbr`, `-tune animation`, `-threads 6`).

### 8. QA (`tools/roughcut/qa.mjs`, `tools/roughcut/lib/qa-*.mjs`)

Every existing rule runs on a Short. Many read frames at a fixed 16:9 size (480x270, 960x540), which squashes a portrait frame. They read at the cut's aspect instead (see the hard-wired list). `captionZone` uses the kit layout's word slot instead of the bottom 22%.

Lead's call, owner can overturn: new rules, on for a portrait cut.

- `shorts-safe-zone`: designed text, captions and the reframe target sit inside x 65 to 888, y 290 to 1250 of 1080x1920 (from the OCR boxes on the vertical render and the overlay's own layout). Footage text outside the box is picture, not a fault. Error.
- `shorts-length`: the timeline is 15 to 40 s. Error.
- `shorts-voice-start`: the hook voice starts within 0.3 s of frame 0 (every spoken Short in the measurement does). Error.
- `shorts-first-frame`: frame 0 has picture (the existing `empty-start` measure) and text (a caption chunk or designed text). Error.
- `shorts-no-watermark`: every media file is an original recording, cast or render under the video's raw, casts or output folders, never a file downloaded from a platform; and an OCR pass on the corners of the vertical render warns on a platform name. Error for the first, warning for the second.
- `shorts-ends-on-result`: the last beat is an artifact beat (`built` or `shows: artifact`), and the last frame is not a card. Error.
- `shorts-crop-scale` and `shorts-text-size`: the reframe checks from 3.
- `shorts-no-synthetic`: from 6.

New, from the faults the lead found in the ep1 drafts:

- `shorts-first-frame` also checks that frame 0 shows the hook and real picture, never a dense grid of numbers or plain terminal text (OCR word count and text area on frame 0). Error.
- `shorts-edge-text`: no text cut at a frame or panel edge (`edgeText` on the vertical render, per panel box). Error.
- `shorts-white-flash`: no near-white flash on the dark stage (a frame or a large area far brighter than the stage, between dark frames). Error.
- `shorts-inset-text`: no footage inset with text under 36 px on the 1080x1920 frame, so no shrunk web page or terminal. Error.
- `shorts-illustration-run`: about 4 s of stand-in in a row at most. Warning above 4 s, error above 6 s.
- `shorts-footage-share`: real footage at hero size (a third of the frame or more) for at least half the runtime, the artifact for 30% and at the end. Ep1's gameplay Short had about 17 of 34.5 s. Warning.
- `shorts-panel-fill`: no bars inside a hero panel, and a pixel source scaled by a whole number. Error.
- `shorts-hold-motion`: something lands or moves within 0.5 s of each beat's start. Warning.
- `shorts-encode`: the review copy and the export are at least 8 Mbps. Error.

Thresholds sit in config `shorts.qa`, each with a `why`, provisional until the channel's own data replaces them. Each rule gets a failing test first, like every QA rule.

### 9. Resolve import of a vertical timeline (`tools/roughcut/build-timeline.mjs`, `tools/roughcut/lib/resolve.mjs`, `tools/roughcut/resolve/yt_import.lua`, `tools/roughcut/lib/prune.mjs`)

- The FCPXML already writes the timeline format from the cut's width and height, so a 1080x1920 sequence comes out as is.
- A vertical XML timeline imports at 1080x1920 (plan 1, tested on the installed Resolve; `yt doctor --resolve-smoke` keeps a vertical case).
- Today `yt build --resolve` clicks in only `next-import.lua`, which only the main `cut.json` writes, so an options or test cut never replaces the main import by accident. Lead's call, owner can overturn: a list at `shorts/<name>/cut.json` may also be clicked in by `yt build --resolve`, with the same stamp check. Options and test cuts stay refused. The menu script still imports only into the video's own project and refuses any other.
- Timeline name: `<cut name> short <name> <date> <time>`, so the owner can tell them apart.
- Prune keeps the newest N timelines per list, not N across the project. Today three Short builds would push every long-video timeline out of the keep set.
- Loudness on the master bus: -14 LUFS integrated and a -1 dBTP ceiling, the same `yt master` preset as the long video (owner, 2026-11-16). No second preset. If a real Shorts export ever comes back over the ceiling after the platform's AAC encode, a post-encode check is the follow-up, not now.

### 10. Export (`tools/export/`)

The owner exports from Resolve into the Short's export folder, `<output>/shorts/<name>/export/`. Lead's call, owner can overturn, the export spec: H.264 High, 1080x1920, 30 fps, constant bitrate about 12 Mbps and never under 8 (dark flat graphics fall far under 8 on a quality setting), BT.709, MP4 with the index at the front (Resolve's "Network Optimization"), AAC-LC 48 kHz stereo at 320 kbps or more. No other app's watermark: the file comes from Resolve, never from Studio's download or another app's share.

`yt export check` today checks loudness, peaks, silences, clipping, the length against the timeline and the loudness steps. For a Short it also checks the size, frame rate, codec, bitrate range, audio codec and rate, the length window and the index position, against config `shorts.export`. The record for a Short is the Short's own `last-timeline.json` and `export-check.json` in its output folder. Today only the main cut writes `last-timeline.json`.

The owner keeps a Resolve render preset, `yt short`, with these settings. The builder writes the settings into the how-to.

### 11. Packaging (`tools/packaging/`)

A Short has `shorts/<name>/upload.json`. Lead's call, owner can overturn, its fields and checks:

- `title`: the existing title rules (`packaging.titleMax`, vendor names, stock phrases, privacy words).
- `description`: one or two lines for YouTube, same rules. No AI-use line and no pointer to the long video (the related-video link does that).
- `reelsCaption`: the Instagram caption. The first line holds a plain keyword (one of the tags, or a word from the title). 3 to 5 tags. One open question. One plain line saying the full video is on the YouTube channel, with no link (owner, 2026-11-16). Refused: "comment X to get Y" bait and its variants (a pattern list in config). No clickable link (Reels have none). Same privacy and vendor-name rules.
- `cover`: a timeline time. The check takes that frame from the export, writes the full frame, the centre 1080x1440 crop (the grid view, y 240 to 1680) and a phone-size copy to the Short's packaging folder, and OCRs the crop under the same rules. The subject must be inside the crop; the agent judges that from the image, the owner confirms it.
- `synthetic`: the answer is "no" with the reason, set by the owner like today.
- `relatedVideo`: noted for the owner, not set by any tool. The check reads the long video's id from `measure/shipped.json` and prints "set the related video to <title> (<id>)". It fails the Short's packaging while the long video has no `yt shipped` record or the last `yt youtube stats` read does not show it public, since the Short goes out after the long video.
- No pointer inside the video and no pinned comments. The Instagram bio carries "Full videos on YouTube": an owner step, listed in the how-to, not checked.
- `posted`: optional, empty. A place for the Short's YouTube id and Reel link once the owner posts, for the later measuring feature. Nothing reads it yet.

The check also needs a fresh passing Shorts `yt export check` for this cut, as the long video does.

## Drafting a Short with the kit

Lead's call, owner can overturn. An agent drafts, briefed by `commands/shorts.md`; scripts do the checks. It reads the Short's `cut.json` from `yt shorts plan`, the long video's `cut.json` (`peak`, `shows`, `built`, `voice`, `evidence`), its `motion.json` and the data behind it, its moments, and the record the long video cites.

1. Keep the candidate's beats in real order. Mark each line's key phrase for the type column, at most 3 words.
2. Pick a kit piece per beat: artifact or process footage gets a hero panel; a number the long video showed gets a counter and fill from the same data; an explaining designed shot becomes type on real footage, and a stand-in only for what no footage shows; a Short that walks a process gets the spine; a change of idea with a cause gets a depth move, within the budget. Designed shots are redrawn from their data, never ported. No fact the long video did not show. Footage may reach past the long cut's seconds into real recordings of the same moments, in real order, with `reach` filled in.
3. Write `shorts/<name>/motion.json`: the `Short` scene, its pieces with beat times, the key phrases. The look comes from the video's `shorts.style`; the draft never invents one.
4. Self-checks before the owner sees anything: `yt cut lint`, the Shorts QA rules on a draft render, a privacy OCR pass at 3 to 4 frames a second, and the agent's own read of one still a second: every word backed by the record, a hook that claims no more than the record, no tiny subject in a big box, the built thing last.
5. The storyboard: a frame strip at 0, 0.5, 1, 2, 4 and 8 s and one still per beat, beside the beat list in timeline times with each beat's piece, source and fact. A strip that reads as a card with a caption goes back before the owner sees it.
6. After the owner's yes, a full render at review bitrate for the phone look check, then the Resolve build.

On motion-design-comparison the artifact is the four tools' showreels, so the hero panels are those renders, and the blind labels A to D stay as that video uses them (its D12).

## Owner gates for Shorts

In order. Each needs a named yes, recorded with the owner's words.

1. The pick: 2 or 3 of the 3 to 5 candidates, each shown in full with its score.
2. Each hook line, with its stranger test, before the booth.
3. The video's Shorts style: 2 or 3 directions from the designer bakeoff, each shown as frames and a clip on a real beat. Once per video.
4. Each Short's storyboard: the frame strip and the beat list (see "Drafting a Short").
5. The hook takes, in the booth.
6. The look check on a phone: the full render at 1080x1920 and review bitrate, sent to the owner's phone and watched there, for the first Short of each video and any Short with a layout the owner has not seen. Art call: the entrance, type sizes, the word slot, colours.
7. Each Short's timeline in Resolve. Notes go through the usual editor round.
8. Packaging per Short: title, Reels caption, tags, question, cover.
9. Posting, by the owner, after the long video is public. The owner sets the related video, leaves the synthetic box unticked, and turns on "Upload at highest quality" in Instagram.

Owner-only setup, once: save the Resolve render preset `yt short` (1080x1920 at 30 fps). The master bus uses the existing `yt master` preset.

## Where the code is hard-wired to 16:9, 1920x1080 or one cut per video

The full list, with file and line, is in this file at commit ff898f9. Plan 1 fixed what a Short's outputs need: names after the list's basename, the per-Short voice, captions, motion list and records, the preview's aspect, the Resolve import, prune per list, and the QA read sizes. Plan 2 fixed the 1080x1920 design box and the fill fit of `focus-move.mjs`. Still open and owned: plan 2's Task 10 (QA plan pixels in 3840x2160 units, `qa-heading.mjs` in 1080 units, `qa.captionZone`), plan 3 (the hooks' booth state), plan 4 (the 1280x720 thumbnail in `tools/packaging/lib/check.mjs`, the export folder's newest-file record). Left 16:9 on purpose, because the kit does not use them: the landscape scenes (Quote, Notes, Doodle, Deck, Picture), the layout helpers (`layout.mjs`, `heading.mjs`, `backdrop.mjs`, `kit/transition-math.mjs`), the review and sketch pages, and the 06 devices' rules (x 50 to 1870 in the 1920 box).

## Config (`config/defaults.json`, `schema/video.schema.json`)

A new `shorts` block, each value with a `why`, provisional until the 50-Shorts measurement and the channel's own Shorts data replace it:

- `size` 1080x1920, `fps` 30, `lengthSec` [15, 40], `propose` [3, 5], `pick` [2, 3].
- `safeBox` x 65 to 888, y 290 to 1250. `coverBox` the centre 1080x1440. Plan 2's `captionBand` (y 700 to 1000) gives way to the kit layout's word slot.
- `kit`: geometry and limits only: the column (x 68 to 886), the size cap, the minimum text size (36 px), the longest stand-in run. No face, colour, entrance or easing; those live in each video's `shorts.style` (schema in `schema/video.schema.json`).
- `qa`: the Shorts rule thresholds of section 8 (flash luminance, illustration run, footage share, hold motion, encode floor).
- `audio`: `targetLufs` -14, `peakDbtp` -1. Effect cues at most one per 10 s.
- `export`: H.264 High, at least 8 Mbps (12 target, constant), AAC 48 kHz, 320 kbps or more, index at the front.
- `reframe`: the dead zone, the upscale limits, the minimum text height.
- `packaging`: tag count 3 to 5, the bait patterns.
- `story`: the Shorts thresholds.

## Left to the builder

- The plan and its order. Plan 1 and most of plan 2 are built. What remains for plan 2 is in the settled list below.
- How the kit pieces split into modules, and how the `Short` scene maps beat times to piece times. Port from the three ep1 build.mjs files and C's, not from scratch.
- How to cap the renderer's own ffmpeg threads, and where the shared render lock lives.
- The dead zone, easing and hold rules of `follow`; the minimum text height, from a phone test.
- How a cast is re-rendered for portrait (font size, rows and columns kept).
- The schema details, test fixtures, `docs/how-to/make-shorts.md`, the Shorts section in `docs/reference/cut-list.md`, and `commands/shorts.md`, changed in the same commit as the code they describe.
- The exact Resolve render preset values, written into the how-to.

## Owner answers (2026-11-16)

Each came from a bakeoff (reports in `2026-11-16-shorts-bakeoffs/` in the owner's reports folder); the owner took all five winners with "yes".

1. Opening: no flash-forward. A Short opens on the most striking real frame of the moment, in real order, and ends on the result.
2. Footage reach: only the exact seconds the long cut used.
3. Pointer to the long video: one plain line in the Reels caption, the YouTube related-video link on every Short, "Full videos on YouTube" in the Instagram bio. Nothing in the video, no pinned comments.
4. Music: none.
5. True peak: keep -1 dBTP and the one `yt master` preset.

Also taken with the same yes, from the 50-Shorts measurement: the `shorts-voice-start` rule, one-word captions by default, and the picker's first-second score.

## Owner answers (2026-11-17)

1. Plan 2's first look sheet (reframed game footage, small captions, a Card hugging the left of the safe box): first a yes, then withdrawn, "looks awful".
2. The second sheet (seven 16:9 designed shots redrawn as static cards and charts, captions under them): "It's awful. The shorts must be with nice animation, motion design, typography, even better than the original."
3. Of three motion samples (A ledger, B dolly, C slam), C was picked as the base.
4. On C: "build better motion design with hyperframes and show more gameplay". Three ep1 drafts followed and set the quality bar.
5. "let's not do the shorts for this video and do for another". The next video for Shorts is motion-design-comparison.
6. On plan 2: "I only need the shorts as part of the yt framework".
7. "there will be no specific one style for each shorts series". Read as: no fixed channel style for Shorts; each video's Shorts series gets its own style. So C and the ep1 drafts are the quality bar, not the look, and the kit takes its look from the video.
8. The revised spec, with 9 and 10: "yes to all three, go".
9. Footage reach: yes to other real footage of the same moments beyond the long cut's seconds, real recordings only, in real order. This replaces answer 2 of 2026-11-16.
10. A repeated spine move counts once against the transition budget.

## Settled after the builder check (lead's calls, the owner can overturn)

- Beats a Short can use (revised 2026-11-17): any beat. Footage goes through a hero panel; a designed shot is redrawn with the kit from the same data. The picker no longer skips a range for its shot types. A stand-in is used only for what the record has and no footage shows, and says "illustration".
- The footage's own sound comes with it, as in the long cut: a beat's `ownSound` carries over and plays low under the voice by the same audio rules.
- Reused voice lines are cut from the owner's source recording at the transcript's word times, not from the long cut's retimed or speed-fitted line. The Short then gets its own retime against its own cut list, and the usual voice-to-picture round runs until clean.
- Frame rate (owner, 2026-11-16, after the Resolve test): a Short's timeline is 30 fps inside the 60 fps project, and so is the export. Resolve ignores a render rate that differs from the timeline, while a 30 fps FCPXML timeline from 60 fps footage rendered clean. The smoke check keeps testing that.
- Media keys in a Short's cut list resolve against the video root, exactly like the long cut. Only outputs, voice, captions, motion list and records are per Short, under `<output>/shorts/<name>/` and `shorts/<name>/`.
- How the Resolve menu finds a Short's import file (rename the menu script's target or copy the Short's file over the import name) is left to the builder, with a test that the long video's import is never overwritten by a Short build.
- The work is four plans, in this order: (1) foundation: per-Short context and outputs, schema, portrait QA read sizes, preview at the cut's aspect, Resolve vertical timeline, prune per list, `last-timeline.json` for Shorts; (2) reframe and look: Focus follow, crop and stack, portrait design box, vertical captions, Shorts QA rules, and now the motion kit, the `Short` scene, the render facts and the drafting brief; (3) picker and hooks: `yt shorts propose` and `plan`, the booth's Shorts mode, `yt shorts voice`; (4) export and packaging: the Shorts export spec and check, upload file, cover check, related video, how-to. Plans 2, 3 and 4 can run side by side once plan 1 is merged.
- Plan 2 after this revision (2026-11-17). Kept: Tasks 1 to 4, 6, 9, 12 and 13. Changed: Task 5 keeps the design box, Card and Lines leave the drafting menu; Task 7's captions move to the word slot and skip the type column's words; Task 10 cuts reference strips from the kit; Task 11 adds the new rules of section 8. Replaced: Task 8's look sheet, by the storyboard strip and the phone look check. New: the kit pieces (style-free), the `shorts.style` schema and the refuse-without-style check, the `Short` scene and its per-beat clips, the render lock and review encode, `commands/shorts.md` with the style bakeoff step. First real run: motion-design-comparison.
