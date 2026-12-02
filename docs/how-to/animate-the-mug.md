# Animate the Mug

The Mug is the ai-stories channel's host: a tired office worker behind a giant coffee mug. He is a HyperFrames scene, `tools/motion/hf/Mug/`, cut from the owner-approved drawing `channels/ai-stories/mug/mug-canonical.svg`. A shot names it with `"composition": "Mug"`. The character's rules are in `channels/ai-stories/mug/CHARACTER.md`.

Never redraw or generate the Mug. A shape he needs and doesn't have is drawn on a sheet from the canonical drawing (`channels/ai-stories/mug/sheets/make-sheets.py`), the owner approves it, and only then does it go into the rig.

## A shot

```json
{ "name": "mug-talks", "composition": "Mug", "seconds": 6,
  "props": { "backdrop": "office",
    "mugs": [{ "id": "mug", "x": 960, "y": 1012, "size": 780, "actions": [
      { "at": 0.5, "do": "talk", "seconds": 4, "beats": [0.2, 1.1, 2.6] },
      { "at": 5, "do": "blink" } ] }] } }
```

Props (`scene.mjs`, checked by `mugPropProblems` and by the motion props check):

- `mugs`: one or more. `id` (lower case, unique in the shot), `x` and `y` (where his feet stand in the 1920 x 1080 design box), `size` (his height in design px, hair to soles; 780 fills a 1080 frame), `expression` (start face, default `deadpan`), `mug` (`up`, the default, or `lowered`), `line` (stroke weight, 0.2 to 3), `actions`.
- `step` (pose changes a second, default 12), `boilRate` (line boil changes a second, default 8), `boil: false` (no wobble, for checks), `grain` (paper grain, 0 to 1, default 0.07), `backdrop` (a drawing in `hf/Mug/backdrops/`, by name: `office`).

An action is `{ "at": <seconds from the shot start>, "do": <move>, ...options }`. Moves run in start order. A finished move leaves its last pose, so `setExpression`, `lowerMug` and `walkTo` hold.

## Expressions

`deadpan`, `sceptical`, `worried` (sweat drop), `shocked` (wide round eyes, small pupils, shock lines, the mug drops a little), `smug`, `exhausted` (eye bags, a sigh puff). With the mug up only the eyes and brows act. With the mug lowered the face shows, with that expression's mouth. The shapes are `sheets/expressions.png`.

## Moves

- `blink {}`: 0.15 s (`seconds` to change it).
- `lookAt { x, y }`: the pupils turn toward a design point and stay.
- `setExpression { name }`: snaps on the next step and holds.
- `sip { seconds? }`: 1.6 s. The mug tips to his face (its bottom shows), the eyes close, then back.
- `lowerMug {}` and `raiseMug {}`: 0.4 s. Lowered, the mug sits at chest height with the coffee showing and his face is out.
- `sigh {}`: 1.2 s. The shoulders drop, the lids get heavier, a puff of breath.
- `eyeRoll {}`: 0.8 s.
- `shrug {}`: 0.9 s. Shoulders up, head sinks, brows up, the mug still held.
- `walkTo { x, seconds }`: walks to design x, in four leg poses a quarter second each, with a small bob; the mug stays steady. Walking left mirrors the legs.
- `talk { seconds, beats }`: he has no mouth while the mug is up, so talking is shown on the stressed words. `beats` are seconds from the talk's start; on each one the mug bobs, the brows lift and the steam puffs, for about a quarter second. He is still between beats. A beat outside `seconds` is refused. During a sip or a lowerMug the mug belongs to that move, and only the brows and steam play.

## Render without a video folder

`yt motion render` reads a video folder. Until the channel has one, render a shot list with the showcase script:

```
cd channels/ai-stories/mug/showcase
taskpolicy -c utility node render.mjs ~/Movies/yt/scratch/mug-showcase            # every shot, joined
taskpolicy -c utility node render.mjs ~/Movies/yt/scratch/mug-showcase --still sip:1.8
```

The showcase (`showcase/motion.json`, 74 s) walks through every move and expression.

## Add a move or an expression

1. Draw it on a sheet from the canonical drawing (add a panel to `make-sheets.py`), and get the owner's yes.
2. Put its numbers in `expressions.js` (lids, pupils, brows, marks) or a new entry in `MOVES` in `moves.js` (`seconds`, `parts`, `problems`, `apply`). A new mouth goes in `MOUTHS`, a new mark in `MARKS` (`parts.mjs`).
3. Test it at its start, middle and end in `tools/motion/test/hf-mug-moves.test.mjs`.
4. Render a still and look at it against the sheet.
