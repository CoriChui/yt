# Make a motion scene

A designed beat looks right when it is built from the kit and a real reference, not invented from a text note. This page is the order of work and the brief to hand to the editor agent. The numbers and the rules are in `skills/motion-craft/` (load it first). The scenes and their props are in [render-motion-graphics.md](render-motion-graphics.md).

## Order of work

1. Get a real reference: a screen recording, a screenshot of the look you want, or a clip cut into frames. If you have none, ask the owner. Reference strips are cut from the owner's own recordings or chosen previews, never from other people's videos, and no third-party frame is committed.
2. Measure it. For each move: duration, curve, how far it travels, blur, stagger. Write the numbers down (see `skills/motion-craft/numbers.md` for how they were measured).
3. Pick kit pieces from `tools/motion/src/kit/` by name: `Stage`, `Surface`, `Enter` (a kind), `Words`, `Wire`, `Mark`, `Push`, `Iris`, `Carry`, `Camera`. A number the kit lacks becomes a token in `tokens.mjs`, not a literal in the scene.
4. Make a 20 second loop of the hardest moment first. One render, one look.
5. Make three to five versions of that moment. Have the agent check each for dead time (a stretch over `motion.deadSec`, 4 s, with nothing changing) and for equal stagger, before anything is shown.
6. Render stills at the start, middle and end of every move, and look at them. Then render the scene.
7. Send notes as one numbered batch with timeline times.

To see every piece first, render the kit preview: `npx remotion still src/index.ts KitPreview out.png --frame=90` in `tools/motion`. It is 12 seconds: words, tiles on a chain, wires with dots, a crowd, dim-and-mark, then a push, an iris and a carry.

## Rules the brief repeats

- A hard cut is the default. A transition needs a cause and counts against the budget of 3 a video (`motion.transitions.budget`). Declare it on the shot: `"transition": { "type": "iris", "cause": "the click" }`.
- Text the viewer reads stays up for `holdFor(words)`, the one reading-time number (config `story.thresholds`).
- Dim-and-mark only on designed text holds. On footage a highlight is an underline.
- One hero move at a time. Nothing sits still over 4 s.
- Colours come from the theme. No literal colours in a scene.
- Every number or name said in the voice is on screen from 0.5 s before to 1 s after the word (`yt audio picture`).

## Brief for the editor agent

Copy it, fill the angle brackets, send it. End it with the last line, always.

```
Scene: <name of the beat and its cut-list number, with timeline times>
What it must show: <one sentence, from the record: what is on screen and why>
Kit pieces: <for example Stage, Surface level 2, Enter tile, Words with times, Mark>
Reference: <path to the strip or recording, and the moment in it, in its own time>
Numbers measured from it: <duration, curve, stagger, drift, hold, as numbers>
Voice times: <the words file, or the lines with their start times>
Hold times: holdFor(words) for every text, from config
Transitions: <none (hard cut) or the type and the cause>
Props kept: <the props that must still load from motion.json>
Do first: a 20 second loop of <the hardest moment>. Then three versions, self-reviewed for dead time.
Report: timeline times of each move, the stills you looked at, anything you were unsure about.
Ask me as many questions as you need before you start.
```
