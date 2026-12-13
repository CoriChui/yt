# Design a motion shot: idea first, motion second

Use this for every new or redone motion shot, before any motion is built. Shots made by copying the devices of an earlier, liked shot (its glowing divider, its camera path, its badge) come out overloaded and miss what the new beat has to say. A liked shot sets the quality bar. It is not a template.

## 1. The beat

- The voice line or lines, the length, and what comes right before and after.
- Who is watching: someone who knows nothing about the subject.

## 2. What it tells

- The one idea of the beat, in one plain sentence a stranger understands.
- What the viewer should know after it. One thing, not three.

## 3. The visual idea

If the video already has a locked style frame, skip the three ideas. Step 2 says what the shot tells and which real material it uses. The look follows the style frame closely: layout family, type, colour and how things move. Do not try to beat it and do not add a new visual concept on top of a set look. Two tests (a Swiss look and an Apple keynote look) went to the take that copied the frame, and lost when an extra concept (frosted glass) brought blur and muddy frames into a crisp look. The rest of this step is for a shot with no style frame yet.

- Write down three different ways to show that one idea (a picture, a metaphor, an action, a comparison). Ideas, not layouts.
- Pick one and say in one line why it shows the idea best.
- Use real material (footage, logs, real text) wherever it proves something. A designed picture only explains, and its heading says it is an illustration.

## 4. The hero

- The one thing the eye follows, and what it does over the beat.
- Everything else supports it or goes.

## 5. Then the motion

- The camera serves the idea: push in to what matters, follow the action, pull back to reveal. A hold stays still, there is no idle drift. A camera move between ideas is a transition with a cause and counts against the budget of `motion.transitions.budget`.
- Time the picture to the words of the voice.
- Craft is in `skills/motion-craft/`: settles without bounce, overlapping moves, one hero move at a time, a sound on each real visual event (see [add-sound-cues.md](add-sound-cues.md)).
- Use kit pieces only when this idea needs them. Do not carry over devices from other shots by default.

### Prototype the hardest handoff

Once the story and look are approved, test the transition the sequence depends on before building the rest. In one sentence, say what the eye follows into the transition, what visibly changes, and what the viewer sees on the other side. Use an action from the real material when it can cause the change.

Build just enough of the two beats to see the lead-in, the change, and the landing. Render a short chain with `yt motion render --part <name> --chain` and watch it once at speed, muted. Scrub the middle as well as the join frames. Check that the object stays recognizable and whole, and that the next idea is apparent. If the picture reads as a swap, fix the action or framing before building the rest of the sequence. Follow the usual art and cut approvals. [Chain preview guide](test-the-motion-of-one-part.md) · [Motionmaxxing prototype workflow](https://github.com/Tejashmakwana/motionmaxxing/blob/8c8ec0f2a6f6c9a0da15cd24f7b1298ab298368c/SKILL.md)

## 6. Cut

- Remove every label, panel, line, glow and UI element that does not serve the idea. One faint glow behind the hero is the most a shot needs.

## 7. Check before showing it

- Watch it muted: can you tell the idea from the picture alone?
- Watch it with the voice: does the picture land on the words?
- Show the owner the one-sentence idea and the chosen visual idea together with the preview (put the idea sentence in the option's `idea` field, see [preview-options.md](preview-options.md); the page shows it above the clips). The owner judges the idea first, then the motion.

## A stand-in for footage not recorded yet

Use the `StandIn` scene: `{ seconds, panes (1 to 6), captions (one per pane), forWhat, line? }`. Its heading reads "STAND-IN, illustration: <forWhat>", it sits on the one backdrop, and its panes hold still. Put `"standin": true` on the shot so the storyboard page shows it as a stand-in. A stand-in never points at footage: `yt motion render` refuses a `file:`, `dir:` or `frame:` value in a `StandIn` shot or in any shot flagged `standin`. Code: `tools/motion/hf/StandIn/`, `tools/motion/lib/standin.mjs`.

The build steps, kit pieces and brief template are in [make-a-motion-scene.md](make-a-motion-scene.md).
