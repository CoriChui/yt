# Shorts: vertical clips rebuilt from a finished long video

Status: design only, for the owner's review. Nothing is built.

## Intent

The channel posts one long video every few weeks. The research of 2026-11-13 and 2026-11-16 (the Shorts and Reels reports and the Instagram growth report in the owner's reports folder) says Shorts and Reels are a reach tool: they find strangers, and the long video does the converting. The owner wants 2 or 3 Shorts per long video, posted to YouTube Shorts and Instagram Reels from the same file.

The yt tools today make one 16:9 timeline per video. Nothing in them makes a vertical picture, burns in phone-size captions, records a per-Short hook, checks a phone safe zone or prepares Shorts packaging. This feature adds that, reusing the build, QA and Resolve import the owner already trusts, so every fix to the long-video pipeline also improves Shorts.

## Decided by the owner

These are the owner's calls and are not reopened here.

- Shorts are rebuilt from moments of a finished long video, not cut from its 16:9 export.
- The owner's own voice reads a new hook line per Short. The owner records it in the booth, then it goes through the voice filters and enhancements. No cloned voice, so no synthetic box.
- Vertical-native picture: zoom into or follow the action, or stack the result above the process. Big burned-in captions in the 06 look.
- 15 to 40 seconds. It ends on the result. No "watch the full video".
- The owner posts to YouTube Shorts and Instagram Reels, the same file. Agents never upload.
- Shorts go out after the long video is public, so each links to it as the related video.
- Approach A (owner, 2026-11-16): each Short is its own small vertical cut list, `shorts/<name>/cut.json` in the video folder. It goes through the same build, QA and Resolve import as the long video, as a vertical 1080x1920 timeline. B and C were rejected (see Approaches).

Everything else below marked "lead's call, owner can overturn" is a proposal.

## Goals

- `yt shorts` proposes 3 to 5 moments from the long video's finished cut. The owner picks 2 or 3.
- Each picked Short gets `shorts/<name>/cut.json` with `width: 1080, height: 1920`, built with `yt build shorts/<name>/cut.json`.
- Every beat fills the vertical frame from the original recordings at full resolution: a crop that follows the action, a fixed crop, or a stack of two real panels. Nothing is letterboxed by accident.
- Captions are burned in, big, in the 06 look, inside the phone safe zone.
- The owner records all of a video's hooks in one short booth session. Each hook goes through the same voice chain as the long voice.
- The vertical timeline lands in the video's own Resolve project, and the owner judges it there.
- QA adds Shorts checks: safe zone, length, first frame, no foreign watermark, ends on the result.
- `yt export check` and `yt packaging check` know a Short: a vertical export spec, a Reels caption, a cover frame, and the related-video note.

## Non-goals

- Uploading, posting or scheduling. The owner does all of it, in the apps.
- Measuring Shorts and Reels (viewed vs swiped, subscribers per Short, sends, skip rate, follows per Reel). That is a later feature. This one only keeps a place for the posted ids (see Packaging).
- Shorts from footage that is not in the long video.
- Memes in Shorts. The meme vault is 16:9, and a 2 s meme is a large share of a 25 s Short. A later feature can add them through `/yt:memes`.
- Instagram trial reels and hook A/B variants.
- Portrait versions of every motion shot type. Only the layouts named under "Vertical motion layouts" are built.
- Changing the long video's cut, renders, voice or Resolve timelines in any way.

## Anti-goals

These count as failures even if the code works.

- A Short that shows a moment the long video did not, or puts a voice line over a picture it was not about.
- A 16:9 picture shrunk into the middle of the vertical frame with bars around it, because a beat had no reframe.
- A spoken number or name that the vertical crop cut out of the picture.
- A crop that makes private text readable that was too small to read at 16:9, and no QA rule catches it.
- Building a Short overwrites or confuses any output of the long video: its preview, FCPXML, import file, QA report, voice timing, booth state or export record.
- A cloned or generated voice anywhere in a Short.
- A second stranger test, written apart from the one feature/breakout-odds adds.

## Constraints from AGENTS.md that bite

- Honesty. Every picture is real footage, a cast, or a render from real code. A hook line says only what the record shows. Real chronology is kept: a Short does not reverse events for a better opening (owner, 2026-11-16: no flash-forward).
- Line vs picture. A number is spoken only when the picture shows it. The vertical crop is a new way to break this: the 16:9 frame showed the number, the crop may not. `yt audio picture` and `honesty` must read the vertical renders, not the source.
- No face, no country, no employer, no money, anywhere: picture, captions, hook, title, Reels caption, cover.
- Privacy patches are solid colour, never a blur, and never waived. A push-in makes small text readable, so the privacy OCR runs on the rendered vertical frames as well as on the source.
- Owner gates hold. Nothing moves past a gate without a named yes (see Owner gates).
- The owner judges a cut on the Resolve timeline. After every build, say whether the newest Short timeline is in Resolve and name it.
- Loudness. No music in a Short (owner, 2026-11-16): the owner's voice plus the footage's own sound. Effect cues only on story moments, at least 12 dB under the voice, from the licensed library. No sudden jumps.
- The 06 look: flat #101010 stage, flat #1a1a1a cards, Martian Mono, ink #f2f2f2 for sentences, accent #3ad6ff for the one emphasised word, no glow, no grain, no idle drift. Colours keep one meaning across the video, and a Short is its own video for this rule. One backdrop.
- 0 to 3 words of designed text per frame. No label chips, no source or date captions.
- No AI-use disclosure in voice or description. No model or vendor names in title, caption or cover.
- Agents never upload or post. The guard already denies it.

## Approaches

A. Picked by the owner (2026-11-16). Each Short is a small vertical cut list that goes through `yt build`, QA and the Resolve import. Trade-off: the build and QA must learn a vertical frame, and a Resolve import per Short is slower than an mp4. In exchange every gate, honesty check, privacy rule and loudness check the long video has applies to Shorts with no second code path, and the owner reviews in Resolve as the rules say.

B. Rejected: render each Short straight to mp4 in code (one HyperFrames composition per Short), no Resolve. It is faster, fully deterministic and makes hook variants cheap. It breaks the rule that the owner judges cuts on the Resolve timeline, most QA rules read `cut.json` so they would need a second path or be lost, and the owner cannot make a hand fix.

C. Rejected: the owner cuts each Short by hand in Resolve from the long video's material. No code, full control. But nothing checks it: no honesty or line-vs-picture check, no safe-zone or privacy check, reframes are hand keyframes, privacy patches by hand, and it costs the owner an hour or more per Short every time.

## The flow

1. The long video is finished: its export passed `yt export check` (the cut stamp in `<output>/build/export-check.json` matches `cut.json`). That stamp is what "locked" means here, since the tools have no other lock record. `yt shorts` refuses before it.
2. `yt shorts propose`: 3 to 5 candidates. Owner gate: the pick.
3. `yt shorts plan <id>`: writes `shorts/<name>/cut.json` and its hook line. Owner gate: each hook line.
4. Booth: all hooks in one session. Owner gate: the takes.
5. `yt shorts voice <name>`: the Short's reading, through the voice chain.
6. `yt build shorts/<name>/cut.json --resolve`. On the first Short only, owner gate: the vertical look sheet. Then the owner reviews each timeline in Resolve.
7. The owner exports. `yt export check` with the Shorts spec.
8. `yt packaging check shorts/<name>/cut.json`. Owner gate: packaging.
9. The long video is public. The owner posts each Short on both platforms and sets the related video.

## Components

### 1. Picking moments (`tools/shorts/`, new)

A new tool, `yt shorts`, with its pure functions in `tools/shorts/lib/` and tests in `tools/shorts/test/`, like the other tools. A new command file, `commands/shorts.md`, runs the agent part.

Lead's call, owner can overturn: `yt shorts propose` proposes 3 to 5 moments, each with a reason and a draft hook. The owner picks 2 or 3.

- A script scores ranges of the long cut's beats that add up to 15 to 40 s of picture (after a hook of about 3 s). It reads `cut.json` (`peak`, `shows`, `built`, `goal`, `voice`, `evidence`), `moments/moments.json`, and `measure/48h.json` or `7d.json` when they exist. Shorts go out after the long video is public, so a 48 h reading often exists, and its replays by beat (`tools/measure/lib/retention.mjs`, `dips.mjs`) are the best signal of a clip-worthy moment.
- Plus: a `peak` (a fail then a reveal scores highest), an artifact beat, a replay, voice lines that stand on their own. Minus: a beat that needs earlier context, a dip, a `card`, a stand-in, a range that cannot end on an artifact beat.
- An agent then writes, for the top ranges, a reason and a draft hook into `shorts/candidates.json` (new schema, `schema/shorts-candidates.schema.json`). The script checks it: length window, ends on an artifact beat, every fact in the hook points at a beat, a moment or a log.
- Each hook passes the stranger test: one line a non-coder gets, a familiar reference, a stake, a visual payoff, filmable for real. feature/breakout-odds is adding this test to the idea score (`stranger` in the scout's judge.json, with a separate scorer agent and a jargon list in `scout/config/idea.yaml`). Reuse its checks and its jargon list when it lands. Do not write a second one. Until it lands, the Shorts check is the length and the jargon list only, and the report says the rest is not checked yet.
- The owner sees every candidate in full in the chat, with its score, its beats by long-video timeline time, the reason and the hook. Never an id alone.

The measurement of 50 top Shorts (2026-11-16, `top-50-shorts-measured.md` in the owner's reports folder) sets these defaults. They stay provisional until the channel's own Shorts data replaces them:

- The hook is the first sentence, about 12 words, a claim about what happened, not a question. The check warns on a hook over 15 words or one that ends in a question mark.
- The opening: the Short starts on the most striking real frame of the chosen moment, in real order, with the hook line over it, and ends on the result (owner, 2026-11-16).
- The first second must show a result or a clear shape (the artifact running, a designed graphic), never plain terminal text. Shorts built mostly from plain screen footage did worse in the sample (median 14x the channel's usual views against 31x; small sample, weak evidence). The picker scores each range's first second: plus for an artifact beat or a designed shot, minus for a beat whose first frame is mostly terminal text. The agent confirms it from a still of that frame.
- Length and cut rate did not predict a winner. About 2 cuts per 10 s is typical; it is a guide in the report, not a check.

### 2. The Short's cut list (`schema/cut.schema.json`, `tools/roughcut/lib/cut.mjs`)

`yt shorts plan <id>` writes `shorts/<name>/cut.json`. It is a normal cut list with `width: 1080`, `height: 1920`, `fps: 30` (its own timeline rate, see the settled list), and these additions (the schema has `additionalProperties: false`, so each is a schema change):

- A top-level `short` object: `from` (the long cut, `../../cut.json`), `fromStamp` (its cut stamp when the Short was planned), `candidate` (the id in `shorts/candidates.json`). Lint warns when the long cut's stamp has moved since.
- Per beat, `from`: the long beat it comes from (its number and label). Lint checks that `src`, `in` and `dur` lie inside that beat's recording span. Only the exact seconds the long cut used (owner, 2026-11-16): no widening, no footage the long video did not show.
- Per beat, `frame`: the reframe (see 3). Required on every footage beat of a portrait cut. Refused on a landscape cut.
- The hook beat: the first beat, `hookEnd: true`, with the new hook line as its `voice`.
- `synthetic` is refused in a Short (the owner said no cloned voice).
- `story.thresholds` for Shorts come from config, not from each list: the artifact by 2 s, at least 1 peak, ends on the artifact, no end card, length 15 to 40 s.

Lead's call, owner can overturn: after the hook, the Short reuses the long video's voice lines, re-cut to fit. A line is a whole long line or a run of whole sentences from one. A cut inside a sentence needs the owner's approval in the Short's `voice-changes.json`, with their words, like any other line change.

A Short is a cut list in its own folder, but today many outputs are named after the list file's basename, and every Short's file is called `cut.json`, the same as the main cut. So the build needs a Short context (lead's call, owner can overturn):

- When the list sits at `shorts/<name>/cut.json`, the config is the video's config with a `shorts` overlay from `config/defaults.json` and `video.json`, and `paths.output` set to `<video output>/shorts/<name>/`. Every output then lands there with no name change: preview, FCPXML, verify, focus renders, QA report, audio (booth, retime, tighten), build logs, export folder and export record.
- In that context `voice.file` points at the Short's own reading, `captions.srt` at `shorts/<name>/captions.srt`, the motion list at `shorts/<name>/motion.json`, voice approvals at `shorts/<name>/voice-changes.json`.
- The import file is `next-import-short-<name>.lua`, never `next-import-cut.lua`.
- The coverage step (scratchpad decisions) is skipped for a Short, with one line saying so. The long video's decisions are covered by the long cut.
- The storyboard approval is the Short's own, kept in its folder. The Resolve review stands in for a storyboard on a Short (see Owner gates).

### 3. Vertical reframing of screen footage (`tools/roughcut/lib/focus.mjs`, `tools/motion/lib/focus-move.mjs`, `tools/motion/hf/Focus/`)

The Focus shot already cuts each clip from its original recording, reads the screen twice a second with OCR, finds the target line, covers private text with solid patches and renders on HyperFrames. Reframing is a new mode of the same shot. Today `fitRect` fits the whole source inside the frame and `camera` limits the push-in to 1.2 to 2.4x. A 16:9 source fitted to 1080 wide is 1080x608, and filling 1920 high needs about 3.2x, so a vertical frame cannot be filled today.

`frame` on a beat takes one of three modes:

- `follow`: a 9:16 window in source pixels that follows the target. The target comes from `fx.target` or the beat's first `verify` text, found the way Focus finds it now. The window holds still while the target stays inside a dead zone, and moves only when it leaves, with the existing easing. No drift on a hold (the AGENTS.md rule), and a move counts against the transition budget like a push-in.
- `crop`: a fixed rectangle `[x, y, w, h]` in source pixels for the whole beat, for a game or app window. With `sharp` for pixel art, as in `screens`.
- `stack`: two real panels, the result above the process, each its own source and window (`top` and `bottom`, each `{ src, in, crop | follow }`), split at a set height. Lead's call, owner can overturn: both panels show the same moment in time by default. Lint checks it with the footage times (`mediaDates`, file times) when it can, and warns when it cannot tell.

Casts (`tools/cast`) are text, so a cast beat re-renders at a portrait size with a larger font, cropped to the rows and columns where the action is, instead of cropping pixels.

How a reframe is chosen (lead's call, owner can overturn): `yt shorts plan` sets `follow` on a beat with a target, `crop` on a source with a `screens` crop (a game, an emulator), and `stack` only where the candidate asked for result and process together. Stack stays the exception: none of the top 10 measured Shorts used a split frame, so a full-frame crop is the default. A footage beat with no `frame` is a lint error in a portrait cut, so nothing letterboxes by accident.

How a reframe is checked:

- `yt cut focus --plan` prints each beat's window path in source pixels, and `yt cut beat --stills` draws the window on the full source frame, so the agent and the owner see what the crop leaves out.
- The target text is inside the window and inside the safe box on every sampled frame.
- The target's text height on the 1080x1920 frame is at least a readable size on a phone. The builder sets the number from a test on a real phone and puts it in config.
- No text is cut at the window edge (the existing `edgeText` rule, sampled at a portrait size).
- Full resolution: the window is never upscaled by more than a set factor (lead's call: 1.25x, a warning above it, an error above 1.5x). A 4K recording gives a 1215x2160 window, which is downscaled, so this mostly bites on 1080p sources.
- Privacy: patches are placed on the source before the crop, as now, and the `privacy-*` QA rules plus the final leak scan run on the vertical render.

### 4. Vertical motion layouts in the 06 look (`tools/motion/hf/_shared/`, `tools/motion/lib/`)

The kit draws in a 1920x1080 design box scaled by `min(w / 1920, h / 1080)` (`tools/motion/hf/_shared/kit.mjs`). On 1080x1920 that is a 1080x608 box in the middle of a tall frame. Most layout numbers are in that box (see the hard-wired list). Lead's call, owner can overturn: the kit gets a second design box, 1080x1920, picked when the frame is taller than wide, and only these shots get a portrait layout in this feature:

- Focus in the three reframe modes above.
- Stack: two Focus panels on the one #101010 backdrop, flat, no shadow, a #2a2a2a rule between them.
- Card and Lines, for a one-line hold if a Short needs one. Text inside the safe box, one size per element, 0 to 3 words of designed text.
- The captions overlay (see 5).

Every other shot type in a portrait cut is a lint error with the fix ("no portrait layout yet"), so nothing letterboxes. The 06 devices from feature/06-devices (section rules, dot leader, F row, cursor) are not drawn in Shorts in this feature; their rule widths are in the 1920 box.

The colours, the font and the "holds stay still" rule are the 06 look as it is. The palette check covers the new code.

### 5. Captions (`tools/audio/lib/final-captions.mjs`, `tools/audio/lib/captions.mjs`, `tools/roughcut/lib/captions.mjs`)

Today the captions are an .srt burned by libass onto a transparent 1920x1080 ProRes track on V2, split into 2 lines of 42 characters, 1 to 7 s each, in Inter at the bottom of the frame. None of that fits a Short.

Lead's call, owner can overturn:

- The word times come from the same place as now: the Short's own reading, retimed, through `voicePieces`. Captions only from the owner's real voice.
- One word at a time by default (most top Shorts in the measurement do this), config `shorts.captions.wordsPerChunk` 1. At most 3 words, so a caption never breaks the 0 to 3 words rule. A chunk changes with the voice and never crosses a beat cut by more than `audio.captionSlack`.
- Drawn as a HyperFrames overlay in the 06 look: Martian Mono SemiExpanded, weight 700, ink #f2f2f2 on a flat #1a1a1a card, no shadow, no bounce, no per-word colour. The accent stays for the one emphasised word a beat marks, so the colour keeps one meaning. Rendered with alpha onto its own track above the picture, like today's captions track, so the owner can see it apart in Resolve. If the engine cannot render alpha, the builder falls back to libass with the embedded Martian Mono and the same box.
- Placed in the caption band, about y 700 to 1000, inside the safe box.
- The hook's first chunk is on screen from frame 0, and the hook voice starts within 0.1 s, so the first frame has text.

The caption style (size, card, position) is an art call: it goes on the vertical look sheet for the owner's yes.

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

### 8. QA (`tools/roughcut/qa.mjs`, `tools/roughcut/lib/qa-*.mjs`)

Every existing rule runs on a Short. Many read frames at a fixed 16:9 size (480x270, 960x540), which squashes a portrait frame. They read at the cut's aspect instead (see the hard-wired list). `captionZone` uses the Shorts caption band instead of the bottom 22%.

Lead's call, owner can overturn: new rules, on for a portrait cut.

- `shorts-safe-zone`: designed text, captions and the reframe target sit inside x 65 to 888, y 290 to 1250 of 1080x1920 (from the OCR boxes on the vertical render and the overlay's own layout). Footage text outside the box is picture, not a fault. Error.
- `shorts-length`: the timeline is 15 to 40 s. Error.
- `shorts-voice-start`: the hook voice starts within 0.3 s of frame 0 (every spoken Short in the measurement does). Error.
- `shorts-first-frame`: frame 0 has picture (the existing `empty-start` measure) and text (a caption chunk or designed text). Error.
- `shorts-no-watermark`: every media file is an original recording, cast or render under the video's raw, casts or output folders, never a file downloaded from a platform; and an OCR pass on the corners of the vertical render warns on a platform name. Error for the first, warning for the second.
- `shorts-ends-on-result`: the last beat is an artifact beat (`built` or `shows: artifact`), and the last frame is not a card. Error.
- `shorts-crop-scale` and `shorts-text-size`: the reframe checks from 3.
- `shorts-no-synthetic`: from 6.

Each rule gets a failing test first, like every QA rule.

### 9. Resolve import of a vertical timeline (`tools/roughcut/build-timeline.mjs`, `tools/roughcut/lib/resolve.mjs`, `tools/roughcut/resolve/yt_import.lua`, `tools/roughcut/lib/prune.mjs`)

- The FCPXML already writes the timeline format from the cut's width and height, so a 1080x1920 sequence comes out as is.
- `yt_import.lua` calls `ImportTimelineFromFile` and sets no timeline settings, so the timeline may take the project's 3840x2160 instead of the XML's size. The builder tests this on the installed Resolve first (extend `yt doctor --resolve-smoke` with a vertical case). If Resolve keeps the project size, the script sets the new timeline's own resolution (custom timeline settings) from the hand-off.
- Today `yt build --resolve` clicks in only `next-import.lua`, which only the main `cut.json` writes, so an options or test cut never replaces the main import by accident. Lead's call, owner can overturn: a list at `shorts/<name>/cut.json` may also be clicked in by `yt build --resolve`, with the same stamp check. Options and test cuts stay refused. The menu script still imports only into the video's own project and refuses any other.
- Timeline name: `<cut name> short <name> <date> <time>`, so the owner can tell them apart.
- Prune keeps the newest N timelines per list, not N across the project. Today three Short builds would push every long-video timeline out of the keep set.
- Loudness on the master bus: -14 LUFS integrated and a -1 dBTP ceiling, the same `yt master` preset as the long video (owner, 2026-11-16). No second preset. If a real Shorts export ever comes back over the ceiling after the platform's AAC encode, a post-encode check is the follow-up, not now.

### 10. Export (`tools/export/`)

The owner exports from Resolve into the Short's export folder, `<output>/shorts/<name>/export/`. Lead's call, owner can overturn, the export spec: H.264 High, 1080x1920, 30 fps, 8 to 10 Mbps, BT.709, MP4 with the index at the front (Resolve's "Network Optimization"), AAC-LC 48 kHz stereo at 320 kbps or more. No other app's watermark: the file comes from Resolve, never from Studio's download or another app's share.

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

## Owner gates for Shorts

In order. Each needs a named yes, recorded with the owner's words.

1. The pick: 2 or 3 of the 3 to 5 candidates, each shown in full with its score.
2. Each hook line, with its stranger test, before the booth.
3. The hook takes, in the booth.
4. The vertical look, once, on the first Short: a sheet of stills and a short preview of a follow crop, a fixed crop, a stack, a caption chunk and a portrait Card. Art call.
5. Each Short's timeline in Resolve. Notes go through the usual editor round.
6. Packaging per Short: title, Reels caption, tags, question, cover.
7. Posting, by the owner, after the long video is public. The owner sets the related video, leaves the synthetic box unticked, and turns on "Upload at highest quality" in Instagram.

Owner-only setup, once: save the Resolve render preset `yt short` (1080x1920 at 30 fps). The master bus uses the existing `yt master` preset.

## Where the code is hard-wired to 16:9, 1920x1080 or one cut per video

Fixed in this feature where a Short needs it; the rest stays as it is and is listed so nothing surprises the builder.

- `tools/roughcut/preview.mjs:89`: the preview width is always 16:9 of its height.
- `config/defaults.json` `timeline` (3840x2160, 60 fps), `tools/roughcut/lib/cut.mjs:40` (the same fallback), `templates/project/cut.json`. Defaults only; a cut list overrides them.
- `config/defaults.json` `captions` (1920x1080, libass Inter size 13 in a 288-line space, bottom margin), `tools/roughcut/lib/captions.mjs`, and the 2 lines of 42 characters in `tools/audio/lib/captions.mjs` (`splitCaptions`) used by `final-captions.mjs`.
- `tools/motion/hf/_shared/kit.mjs:20`: the 1920x1080 design box, scaled by the smaller side.
- `tools/motion/lib/layout.mjs` (w 1560, h 1080, `FILL_MARGIN`), `heading.mjs` (`DESIGN_H` 1080), `backdrop.mjs` (areas in 1080 units, `shotHeight` 0.92 of the height), `deck.mjs`, `notesText.mjs`, `kit/transition-math.mjs` (`BOX` 1920x1080), `kit/tokens.mjs` (blur at a 1920 box).
- Scene code with 1920x1080 numbers: `hf/Card/scene.mjs` (x 160, w 1600), `hf/Lines/scene.mjs`, `hf/Quote/scene.mjs` (540, 1080), `hf/Notes/scene.mjs` (1920, 960), `hf/Doodle/scene.mjs` (1920x1080 box), `hf/Deck/scene.mjs` (`MEDIA_H` 540, the box, scale by the smaller side). `hf/Picture` and `hf/Focus` size by height (`k = H / 1080`), which makes things too wide on a tall frame.
- `tools/motion/lib/focus-move.mjs`: `fitRect` fits the whole source inside (letterbox) and `camera` caps the push-in at 2.4x. No fill or crop mode.
- QA read sizes: `config/defaults.json` `qa.edgeText`, `emptyStart`, `emptyEnd`, `height`, `backdrop` (480x270) and `qa.underline` (960x540); `tools/roughcut/lib/qa-pixels.mjs:131` (SSIM at 960:540); `tools/roughcut/lib/qa-marks.mjs:20` (a 16:9 read size); `tools/roughcut/qa.mjs:195` (3840x2160 fallback); `tools/roughcut/lib/qa-plan.mjs` (plans in 3840x2160 frame pixels); `tools/roughcut/lib/qa-heading.mjs` (1080 units); `qa.captionZone.top` 0.78 (captions at the bottom).
- Review pages at 16:9: `tools/roughcut/review.mjs:54`, `tools/roughcut/sketch.mjs:418-419`, `tools/storyboard/lib/sheet.mjs:52`.
- `tools/packaging/lib/check.mjs:20`: the thumbnail is 1280x720 (and its 320x180 phone copy).
- Outputs named after the list's basename, so `shorts/<name>/cut.json` collides with the main `cut.json`: `preview.mjs:83`, `build-timeline.mjs:209` (FCPXML), `verify.mjs:61`, `beat.mjs:34`, `review.mjs:103`, `sketch.mjs:207`, `qa.mjs:243`; and every Short would write the same `next-import-cut.lua` (`tools/roughcut/lib/resolve.mjs:36-38`).
- One per video: `voice.file` and `<output>/audio/retime.json` (`tools/audio/lib/retime.mjs:342`), `<output>/audio/booth.json` (`tools/voice/lib/booth-state.mjs:9`), `captions.srt` at the video root, `motion.json` read from the root in `qa.mjs:247` and `cut.mjs:140` (the build itself looks next to the list first, `shot-beats.mjs:30`), the scratchpad in `cut.mjs:127`, the storyboard approval, `last-timeline.json` written only for the main cut (`build-timeline.mjs:315`), the export folder's newest file (`tools/export/lib/records.mjs`), and `packaging/upload.json`.
- Resolve: `yt_import.lua` sets no timeline size; `build.mjs:218` refuses every list but the main cut; prune keeps the newest 3 timelines across the whole project.
- On feature/06-devices: the section rules run x 50 to 1870 in the 1920 box.

Not hard-wired, for the record: the FCPXML writes the cut's own size (`tools/roughcut/lib/fcpxml.mjs:48`), the motion shots take the cut's frame (`tools/motion/lib/shots.mjs:83`), the HyperFrames adapter already knows the 1080x1920 preset (`tools/motion/lib/hf.mjs:53`), and slates use the cut's size.

## Config (`config/defaults.json`, `schema/video.schema.json`)

A new `shorts` block, each value with a `why`, provisional until the 50-Shorts measurement and the channel's own Shorts data replace it:

- `size` 1080x1920, `fps` 30, `lengthSec` [15, 40], `propose` [3, 5], `pick` [2, 3].
- `safeBox` x 65 to 888, y 290 to 1250. `coverBox` the centre 1080x1440. `captionBand` y 700 to 1000.
- `audio`: `targetLufs` -14, `peakDbtp` -1. Effect cues at most one per 10 s.
- `export`: H.264 High, 8 to 10 Mbps, AAC 48 kHz, 320 kbps or more, index at the front.
- `reframe`: the dead zone, the upscale limits, the minimum text height.
- `packaging`: tag count 3 to 5, the bait patterns.
- `story`: the Shorts thresholds.

## Left to the builder

- The plan and its order. A sensible first slice: the Short context and output names (2), the follow and crop reframe with portrait QA read sizes (3, 8), captions (5), then the picker (1), the hooks (6), stack and portrait Card and Lines (4), export and packaging (10, 11).
- Whether Resolve keeps the XML's vertical size on import, and the exact timeline settings if not.
- Whether HyperFrames renders alpha for the captions overlay, or the libass fallback.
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

## Settled after the builder check (lead's calls, the owner can overturn)

- Beats a Short can use: only shot types with a portrait layout in this feature (footage through Focus, Stack, Card, Lines, captions). The picker skips any range that holds another shot type (Deck, Quote, Notes, Doodle, Picture, IntoTheScreen) and lists it as "needs a portrait layout", so it can feed a later feature. It never swaps a shot for a stand-in, which would show something the long video did not.
- The footage's own sound comes with it, as in the long cut: a beat's `ownSound` carries over and plays low under the voice by the same audio rules.
- Reused voice lines are cut from the owner's source recording at the transcript's word times, not from the long cut's retimed or speed-fitted line. The Short then gets its own retime against its own cut list, and the usual voice-to-picture round runs until clean.
- Frame rate (owner, 2026-11-16, after the Resolve test): a Short's timeline is 30 fps, its own rate inside the 60 fps project, and the export is 30 fps. The test showed Resolve ignores a render frame rate that differs from the timeline (a 60 fps timeline rendered at 60), while a 30 fps FCPXML timeline built from 60 fps footage imported at 1080x1920 and rendered a clean 30 fps file, in a project of another rate. The smoke check keeps testing exactly that.
- Media keys in a Short's cut list resolve against the video root, exactly like the long cut. Only outputs, voice, captions, motion list and records are per Short, under `<output>/shorts/<name>/` and `shorts/<name>/`.
- The stranger test is on main now (merged into this branch): the picker uses the real scorer checks, not a length-and-jargon fallback.
- How the Resolve menu finds a Short's import file (rename the menu script's target or copy the Short's file over the import name) is left to the builder, with a test that the long video's import is never overwritten by a Short build.
- The work is four plans, in this order: (1) foundation: per-Short context and outputs, schema, portrait QA read sizes, preview at the cut's aspect, Resolve vertical timeline, prune per list, `last-timeline.json` for Shorts; (2) reframe and look: Focus follow, crop and stack, portrait design box, portrait Card and Lines, vertical captions, look sheet, Shorts QA rules; (3) picker and hooks: `yt shorts propose` and `plan`, the booth's Shorts mode, `yt shorts voice`; (4) export and packaging: the Shorts export spec and check, upload file, cover check, related video, how-to. Plans 2, 3 and 4 can run side by side once plan 1 is merged.
