---
name: shorts
description: Drafts one Short of this video with the Shorts kit, from its picked beats to a storyboard the owner can judge, then the phone look check and the Resolve build after the owner's yes. Runs the style bakeoff first when the video has no Shorts style yet. Use in a yt video folder when a Short is drafted, changed or judged.
argument-hint: "<short name>"
---

# Draft a Short with the kit

Short: $ARGUMENTS

Run this in a video folder (one with `video.json`). The Short lives in `shorts/<name>/`: its own `cut.json` (the picked beats, in real order, each with `from` pointing at the long cut's beat), its `motion.json` and its outputs. How the kit draws is in `docs/how-to/make-shorts.md`. Read that first.

If the long video's `motion.json` has a `recipe`, read its prompt too: it is the look the owner picked.

Read before you draft: the Short's `cut.json`, the long video's `cut.json` (`peak`, `shows`, `built`, `voice`, `evidence`), its `motion.json` and the data behind its designed shots, its moments, and the record the long video cites. No fact the long video did not show.

Read the channel's voice file first: `yt channel path voice` prints `voice.md` (a channel without one exits 1, and has no voice file to follow). A Short's lines are the long video's lines or the owner's own words, with repeats and stalls trimmed. Never write one yourself. A line the Short needs and neither has is the owner's to say, or goes to the script writer in the long video's `voice-draft.json` for their pick.

Run `yt rules checklist shorts` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/shorts.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary shorts`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note.

## Steps

0. **The candidates.** Offer 3 to 5, each a Short with its own hook and payoff, not a trimmed chapter of the long video (`docs/explanation/shorts-from-long-videos.md`). Score each against those rules: the outcome or a number in the first second, 25 to 45 s, one idea, ends on the result. A stitch of the long video's start and its result scores above a contiguous excerpt. A process or "part N" Short scores lowest. A candidate that opens on the result and then goes back needs the owner's order waiver: ask for it at the pick. Plan the post within 2 days of the long video. Write each candidate's beats as `shorts/<name>/cut.json`, then start the `yt:judge` agent with the video folder and the step `shorts`. It scores each candidate 0 to 10 against `yt rules checklist shorts` and story-principles, drops one that breaks a YouTuber rule, and writes `judge/shorts.json` and `rules/shorts.json`. `yt rules judgment shorts` must pass before the owner sees the candidates, each with its score. A dropped candidate's folder stays; it is never built.

1. **The beats.** Keep the candidate's beats in real order. `from.beat` never goes back from one Short beat to the next. Mark each voice line's key phrase for the type column, 3 words at most.

2. **The style.** The look of every Short of this video is `shorts.style` in `video.json`. With no style, the Short build refuses. Never write one yourself. Get one with the style bakeoff, once per video:
   - A short reference study for this video's topic: what strong Shorts on the same ground do with type, colour and motion.
   - 2 or 3 distinct directions, each a full `shorts.style` (face, weight and its measured `advance`, palette roles, backdrop, entrance and exit, motion, captions, and, when white type has to read over light footage, `typeShadow` for mid-tone footage or `typePlate` (`{ "opacity": 0.85, "padX": 22, "padY": 6, "radius": 8 }`, a stage-colour box hugging each line and the counter) for bright footage; captions need nothing here: with a type column or counter they go in the kit's own `captionSlot`, y 1070 to 1250, never in the type's slot); a direction may instead use the text block (`"text": { "mode": "block" }`, see docs/how-to/make-shorts.md): one left-aligned block in the upper middle with the key phrase in accent, the spoken words in ink and an accent bar under the current word, in place of both the type column and the captions, each rendered on one real beat of this video at 1080x1920.
   - The lead looks at the frames first. Then the owner picks at the style gate (gate 3), seeing every direction as frames and a clip.
   - The pick goes in `video.json` `shorts.style`. The owner's words go in the scratchpad Decisions.
   - A video uses another video's style only when the owner says so, with their words recorded.

Every Short meets the slick bar (`docs/explanation/slick-motion-bar.md`, owner 2026-12-01: "it's still ugly, no kinetic type, no transitions, no motion design"): something moves in nearly every frame, one hero carries the story from idea to idea, the type is kinetic, transitions have a cause, and every subject stays whole in the 9:16 frame. Brief the motion designer with the story of the whole Short (what the viewer sees first, the turn, the payoff), not a list of panels. Where the kit pieces below can't reach the bar, the designer writes the Short as one HyperFrames piece of its own in `shorts/<name>/pieces/` (`agents/motion-designer.md`, "Pieces of its own"), and the editor makes its render the beats' media. Static tiles, a slideshow of one film after another, or a layout mockup never go to the owner. Show the owner each option on its own.

3. **The pieces.** Pick one kit piece per beat:
   - Artifact or process footage gets a hero panel (`full`, or `under` when type sits above it).
   - A number the long video showed gets a counter, with its fill drawn from the same data.
   - A designed shot that explains becomes type over real footage. A stand-in only for what no footage shows: its heading says "illustration", 4 s at most in a row.
   - A Short that walks through a process gets the spine.
   - A change of idea with a cause gets a depth move, inside the transition budget.
   - Designed shots are redrawn from their data, never ported from the long video. Card and Lines are not offered.
   - Footage may reach past the long cut's seconds into a real recording of the same moment, in real order, with `reach: { "moment": "<one line>" }` on the beat.

4. **The motion list.** Start a fresh motion designer agent (`yt:motion-designer`) to write `shorts/<name>/motion.json`: one `Short` shot, its pieces per beat with times from the beat's start, and the key phrases as `type` lines. The look comes from `shorts.style`. Run `yt cut focus shorts/<name>/cut.json` first so every footage beat has its vertical render. `yt build` then renders the Short scene itself (the `short-render` step, once per build, kept when current); to make or refresh it alone: `yt motion render shorts/<name>/motion.json --only <shot name>`.

5. **Self-checks, before the owner sees anything.**
   - `yt cut lint shorts/<name>/cut.json` with no errors.
   - `yt build shorts/<name>/cut.json` for the draft render (the Short scene first, then the preview that plays it) and the Shorts QA rules. QA flags a missing or stale Short render (`shorts-render`). Read every warning, fix or explain it.
   - `yt cut qa shorts/<name>/cut.json --final` for the privacy pass. Its leak scan reads every frame the picture changes in, which is more than the 3 to 4 frames a second this step needs.
   - Your own read of one still a second, cut from the preview in the Short's output folder (`ffmpeg -threads 8 -i <preview> -vf fps=1 <tmp>/s%03d.png`, under `taskpolicy -c utility`). Check: every word is backed by the record, the hook claims no more than the record, no tiny subject in a big box, the built thing is the last thing seen.

6. **The storyboard.** `yt cut strip shorts/<name>/cut.json` writes `strip.png` (stills at 0, 0.5, 1, 2, 4 and 8 s plus the middle of each beat) and `strip.txt` in the Short's output folder. Put the strip beside the beat list, in timeline times, with each beat's piece, source and fact. A strip that reads as a card with a caption goes back to step 3 before the owner sees it. Then the storyboard gate (gate 4).

7. **The phone look check and Resolve, after the owner's yes.** `yt cut review --copy shorts/<name>/cut.json` writes `review.mp4`, the full render at a constant 12 Mbps. The owner watches it on their phone (gate 6) for the first Short of the video and for any Short with a layout they have not seen. Then `yt build shorts/<name>/cut.json --resolve`, and name the timeline to open (gate 7).

The Short's reading is the owner's clone: `yt voice clone read shorts/<name>/cut.json` (a dry run first), then the steps in `docs/how-to/clone-the-voice.md` (A Short) up to `yt voice clone mark shorts/<name>/cut.json --write`. Every cloned beat carries `synthetic`, and the owner ticks the synthetic box at upload. A Short has no booth.

Heavy steps (the build, the strip, the review copy, the stills) wait while OBS records. Check `yt rec status` first. At most two heavy jobs at once, and one render.

## Owner gates for Shorts

In order. Each needs a named yes, recorded with the owner's words.

1. The pick: 2 or 3 of the 3 to 5 candidates (step 0), each shown in full with its score, and the order waiver for any that open on the result.
2. Each hook line, with its stranger test, before it is read.
3. The video's Shorts style: the 2 or 3 directions of step 2. Once per video.
4. Each Short's storyboard: the strip and the beat list of step 6.
5. The hook as read: the clone's reading of the hook line, or the owner's own take.
6. The look check on the phone: `review.mp4` of step 7. Art call: the entrance, the type sizes, the word slot, the colours.
7. Each Short's timeline in Resolve. Notes go through the usual round (`/yt:build`): the editor for the cut, the motion designer for the motion.
8. Packaging per Short: title, Reels caption, tags, question, cover, and the synthetic box when a beat is cloned.
9. Posting, by the owner, after the long video is public.

## Report, under 10 lines

What was drafted, the timeline name if one was imported, error and warning counts, the path of `strip.png` and `strip.txt`, which gate is next and what the owner must decide.
