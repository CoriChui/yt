---
name: motion-craft
description: The look of designed motion in numbers, the shared kit to build it from, and the habits for briefing a motion scene. Use in a yt video folder when you build, change or judge a motion scene, a transition or a designed hold, before you write any scene code. The lead never builds a shot itself: it sends the yt:motion-designer agent, which reads this first.
---

# Motion craft

Load this before you touch a motion scene. The motion designer agent (`yt:motion-designer`) loads it first, and the lead sends that agent for any designed shot. The look is written in numbers (numbers.md), the pieces are in the kit (`tools/motion/hf/_shared/`), and the mistakes that have already happened are in known-mistakes.md. Build from those. Do not invent a scene alone from adjectives.

If the video's `motion.json` has a `recipe`, read it first: the owner picked that look with `yt motion use`, and its prompt (style, grade, type, camera, lens, animation, transition, sound) is the brief. The numbers below fill the gaps it leaves. Browse and compose recipes with `yt motion library`. When you need to save a new draft stack, use `yt motion suggest "<what the shot says>" [--screen]`.

When a shot needs a technique, name what the viewer should see before choosing the move. Use `yt motion suggest "<what the shot says>" --references` to find up to three matching library components or upstream examples without saving a recipe. Open the relevant examples and follow the channel rules. If it is unclear whether the technique improves the shot, compare a short draft against the current treatment with the same source, duration and audio.

For an unfamiliar motion or transition, `yt motion registry <words>` finds reviewed HyperFrames examples. These are references, not yt scenes; check the source and adapt it to the shot and yt's pinned runtime as described in `docs/how-to/use-hyperframes-registry.md`.

When a shot needs to follow a drawn route or carry visible details through a shape change, consult the relevant section of the official GSAP Plugins skill. Use the versions and local loading steps in [GSAP plugins in a scene](../../docs/how-to/make-a-motion-scene.md#gsap-plugins-in-a-scene).

`motion.json` has one writer at a time. A designer edits it through a yt tool, or under its lock: `yt motion lock take --who <name>`, edit, `yt motion lock release --who <name>` (`docs/how-to/lock-motion-json.md`). No marks by default: a ring, bracket, tag or ping needs a `why` (what is unclear without it), units get brackets and rings are for buildings; `yt motion check` warns, and `yt cut unmark <beat>` takes a beat's marks off. A highlight over a moving object in footage follows a tracked box, not a hand-placed one: `yt motion track`, then `follow` on the Focus shot (`docs/how-to/track-an-object.md`).

## Where the numbers come from, and how far to trust them

They were measured frame by frame on 15 moments from four reference videos and on one reference kit. They were not measured on this channel. Treat every number as a start value. If the owner's eye and a number disagree, the owner wins, and the number is noted in known-mistakes.md. Channel overrides go in config `motion.tokens`, never in a scene file.

## The pieces

- `tools/motion/lib/kit/tokens.mjs`: the number table (`TOKENS`), `durFor(frac)`, `driftRate`, `mergeTokens`.
- `tools/motion/lib/kit/ease.mjs`: one curve per kind of move (`EASE`), `ramp`, `mv`.
- `tools/motion/lib/kit/timing.mjs`: `chain` (overlap sequencer), `crowd`, `onVoice`, `holdFor`, `bump`, `creep`, `dimLevel`, `markK`.
- `tools/motion/hf/_shared/kit.mjs`: the page and its pieces as plain HTML with every start time as a `data-*` attribute: `kitPage` (backdrop, optional drift, grain), `surfaceHtml`, `enterAttrs` (an entrance by kind), `wordsHtml` (blur to sharp, tracked), `headingHtml`.
- `tools/motion/hf/_shared/kit-browser.mjs`: the one browser script that turns those attributes into tweens on a paused GSAP timeline, with the numbers and curves above.
- `tools/motion/lib/kit/transition-math.mjs`: the maths of `push`, `iris`, `carry` and `camera` transitions. No scene draws them yet; a transition shot is a new HyperFrames scene built on this maths.

A scene is a function of `t` (seconds since its shot started). No wall clock, no random, no `Date`. Sizes are in the 1920 x 1080 design box, and every position and size in a card scales with the output size (rule 15).

## The rules

1. One hero move at a time. Everything else is still or dimmed to about 30 percent. Two fast things at once and the viewer reads neither.
2. Land, then hold, then act. After a hero entrance settles, nothing big moves for 0.4 to 0.6 s.
3. A duration follows the size of the move, not one number for everything. Use `durFor` or the kind table. Nothing in the references uses one time for all sizes.
4. One curve per kind of move (numbers.md, "Easing"). Opacity is linear, never a spring. Only small tiles overshoot. Wipes, slides, morphs and text land flat.
5. Stagger is not one number. Letters one frame apart. Words on the voice (`onVoice`). Three to five siblings 0.33 s apart. A crowd (over 20) all done in about a second (`crowd`). For joined scripts such as Arabic, Persian and Urdu, keep the letters of each word together so they shape correctly; animate words or the whole line instead.
6. Text the viewer must read stays up for `holdFor(words)`. This is the framework's one reading-time number (`tools/core/lib/reading.mjs`, config `story.thresholds`). The 0.4 s plus 0.33 s a word you may see in the reference notes is how long text sits in fast showcase reels. Never use it as a hold.
7. A hold stays still. There is no idle drift: `motion.drift` and `motion.peakDrift` are 0 by default, and nothing may ask for more than the cap a channel sets. A deliberate camera move between ideas is fine (a `camera` transition, with a cause, in the transition budget). A faint glow behind one hero object is fine.
8. Dim-and-mark is for designed text holds only: the old line drops to about 30 percent while the new one lights, in the same frame. On footage a highlight stays an underline (docs/decisions/0003).
9. A hard cut is the default. A transition needs a cause (what became what) and counts against the video's budget (config `motion.transitions.budget`: 3 by default, a channel may raise it; Agent Devlog allows 12). Declare it in the shot: `"transition": { "type": "iris", "cause": "the click" }`. `transitionProblems` checks it.
10. One backdrop for every shot in the video. Colours come from the theme (`look.motion`), never from a literal in a scene. No episode colours as defaults: the neutral dark is the default, a channel sets its own.
11. Depth, where a look asks for it, is CSS: a lighter step per level, a 1 px inner highlight, layered shadow, light from the top left, a light grain. No three.js outside a 3D shot, no glow on more than one object in a frame, no gradient orbs. A real 3D shot is a HyperFrames scene and follows `skills/3d/`.
12. Motion never adds, reorders or implies anything the footage and the record do not show. A made-up picture says "illustration" in its own heading.
13. The 06 devices (docs/how-to/render-motion-graphics.md, "The 06 devices") keep their meaning. Section rules print once a section, from the cut list's `section`, never on every shot. A dot leader's value and an F row's count come from the record. The white block cursor (`ownerMark`) is the owner's mark only: a deliberate mark on the owner's own decision or words, never decoration. No check can tell, so the builder and the critic hold it.
14. A part is tested as a chain before it goes near the cut: `part` on each shot, then `yt motion render --part <name> --chain` joins them in cut order at 640x360, 30 fps, and warns on a backdrop change, a brightness or colour jump, and too many transitions at a join. See `docs/how-to/test-the-motion-of-one-part.md`.
15. Every position and size in a card scales with the output size. A card drawn at 4K must match the 1080p draw once shrunk. A flash, a mark or a box placed in design units instead of scaled units lands at half its place at 4K, and no 1080p look shows it. Draw every x, y, width, height, radius and stroke as design value times the scale. Check at 4K: `yt motion scale-check <times> -- <card command>` draws the card at 1x and 2x and lists the frames that differ (docs/how-to/check-card-scale.md).

## Idea first

Before any reference or motion, write the shot's idea: one plain sentence, three different visual ideas, the one picked with a reason, the hero the eye follows. A liked shot is a quality bar, never a template to copy devices from. When the video has a locked style frame, the idea decides only what the shot says and which real material it uses; the look follows the frame closely (layout, type, colour, motion) with no "beat it" and no new visual concept. The full brief is `docs/how-to/design-a-motion-shot.md`. Every preview of a shot shows its idea sentence.

## Measure the reference, then build

Three preview rounds once cost about an hour and a half; measuring the reference first would have saved a round.

1. Get a real reference: a screen recording, a screenshot, or a clip broken into frames. A text note is not a reference.
2. Cut the moment at its own frame rate. Measure duration, curve, travel, blur and stagger from the pixels, as numbers.md does. Write the numbers down.
3. Build from the kit with those numbers. If a number is missing from the kit, add a token, not a literal in the scene.
4. Compare your render's frames to the reference strip side by side.

Reference strips come from the owner's chosen previews or from the owner's own recordings, never from other people's videos. Do not commit frames of a third-party video.

## Footage never kicks

Owner, 2026-12-14: "jerks across the video, like the camera pushed in and bounced back for no reason". Footage never pushes, kicks or bounces on a reveal or a clip change. Only the revealed element moves; the footage window stays at scale 1 (no `.kick` 1.045, `.push` 1.07, `#cam` pull-out and push-back, `#fpush`, `#pull` or recoil helper on it). A camera move needs a story cause. Do not copy these tweens from an older piece. `tools/motion/test/focus-no-footage-kick.test.mjs` holds the kit's Focus scene to it.

## Prompt habits (for the agent that builds, and for the lead that briefs it)

- Brief with the shot's idea sentence first, then a real reference and the kit pieces by name. The brief template is in `docs/how-to/make-a-motion-scene.md`.
- End every motion brief with "ask me as many questions as you need". An agent that guesses a timing is the usual source of a dull scene.
- Ask for three to five versions of a hard moment, then have the agent self-review each one for equal stagger and for an idea that does not read muted before showing any.
- Test a 20 second loop of the moment before a full scene. A loop is one render and one look.
- Send notes as one numbered batch with timeline times, not one at a time.
- A note that repeats goes into known-mistakes.md, not only into the video.

## Checking your work

If the sequence depends on one difficult transition, [prototype that handoff first](../../docs/how-to/design-a-motion-shot.md#prototype-the-hardest-handoff). Watch the action into the transition and out of it at speed before building the full sequence.

Render stills at the start, middle and end of every move and look at them yourself. A still shows a half-dark frame, a clipped edge and a blur that never cleared. For a card drawn by a script, run `yt motion scale-check` over the frames where something lands or flashes. Run `npm test` in the repo; the kit's pure parts have tests in `tools/motion/test/kit.test.mjs`.

When a moving subject passes near text, use [yt motion overlap](../../docs/how-to/check-moving-text-overlap.md) to find intervals worth inspecting. When you have an aligned reference clip, [yt motion compare](../../docs/how-to/compare-motion-with-a-reference.md) shows the same moments in both clips.

Read the beat frames in order once as a stranger: name what each picture shows without the voice or labels. Where the picture itself must carry the idea, fix an object or change that cannot be recognized. Check the hero's whole path, not only its landing, and read needed text at phone size. For a transition, inspect frames on both sides and while the object changes: the subject must stay recognizable and an unintended swap or jump must not hide inside the move. These checks supplement the video's approved storyboard; they do not replace the owner's art pick.

For new custom motion, `yt motion seek-check motion.json --only <shot>` checks that the same time draws the same picture after different seeks. Land a required end state on a visible frame before the shot ends, then inspect that frame. Use `yt motion loop-check <video>` when the shot should loop.

When the new subject needs to appear on a beat or word, time the first readable reveal to the cue. Use [yt motion reveal-start](../../docs/how-to/render-motion-graphics.md#check-a-seek-a-loop-or-a-reveal) for a fixed cue and a [word anchor](../../docs/how-to/check-voice-against-picture.md#name-tags-that-follow-the-words) if it needs to follow a retime.

These review and text-shaping practices were checked against the official HyperFrames [motion](https://github.com/heygen-com/hyperframes/blob/84c0dcf1a348c9e8381a8791d46c6db3347890fd/skills/hyperframes/references/motion.md) and [review](https://github.com/heygen-com/hyperframes/blob/84c0dcf1a348c9e8381a8791d46c6db3347890fd/skills/hyperframes/references/review.md) guidance. Its newer CLI commands and numerical defaults do not change yt's pinned engine or the rules above.

For a character shot traced from pose sheets: `yt prompt sheet <video> <shot>` writes the sheet's prompt, `yt trace run` fits the rig and `yt trace lint` checks every drawing (`docs/how-to/trace-a-pose-sheet.md`). Before the owner sees it, run `yt motion cause` on every prop state change, `yt motion proportion --shot <shot.mjs>` on the final framing (pixels miss dark legs on a dark plate) and `yt motion continuity` against the previous shot (`docs/how-to/check-a-shots-motion.md`).
