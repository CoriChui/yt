# The slick bar for designed motion

The owner has sent back static, slideshow-like motion more than ten times ("super ordinary", "it's still ugly, no kinetic type, no transitions, no motion design"). This page is the bar every designed shot and every Short is held to before the owner sees it, and the way of working that reached it.

## Where it comes from

nes-rebuild episode 1, 11 and 12 Nov 2026. The owner sent back the first designed shots ("these look super ordinary, I want super slick motion design instead"). The lead measured the owner's reference, a motion graphics tutorial whose five finished ads the owner called slick (video cDb-wPq0Iyk, the full measurement in the owner's reports folder, `2026-11-11-refvid-cDb-wPq0Iyk.md`). Then one designer got a free hand to write a single HyperFrames piece for a four-beat stretch (`nes-rebuild/tools/hyperframes/pieces/rea-story.mjs`). The owner: "there you go, this is what I like". Four more designers got the same brief, one section each, and those pieces shipped.

What made the difference was not a template. It was three things together:

1. One piece of real animation code per story section, written for that section's idea, with the whole toolbox: GSAP 3.13 with SplitText, DrawSVG, MorphSVG and CustomBounce, three.js for depth, HyperFrames for the render. Not an assembly of kit boxes.
2. The idea first (`docs/how-to/design-a-motion-shot.md`): one sentence of what it tells, three visual ideas, a pick with a reason, the hero, and only then the motion.
3. The measured bar below, checked on frames every 0.25 s before anyone saw it.

## The bar, measured on the reference

1. Something is always moving. In the reference 99% of frame pairs differ and the longest near-still stretch is 0.16 s. The only real hold is the end tagline (1 s). Our rejected shots were 67 to 73% near-still.
2. One hero object carries the story and morphs instead of cutting (a disc becomes a card, then a wall, then a phone). It stays where the eye already is.
3. Moves settle on long exponential tails with no overshoot: about 200 ms time constant, 90% there at 480 ms.
4. Moves overlap. Nothing waits: three to five things move in every frame, the next starts before the last one ends.
5. A real camera with depth: perspective, blurred near and far rows, log-rate push-ins whose focus softens as the camera nears.
6. Cuts hide at the peak of a blur or behind a plane seen edge-on, with a short pause before the whip.
7. Flash-through cuts on the biggest changes: exposure ramps over 3 to 8 frames, the cut lands at the peak, the light decays over 8 to 14.
8. Sound is locked to the picture and leads a whip by about 0.1 s.

Kinetic type is part of it: hero lines slide in through masks word by word, never a block that fades in.

## What fails the bar

Footage never pushes, kicks or bounces on a reveal or a clip change (owner, 2026-12-14, after jerks across a whole video: "like the camera pushed in and bounced back for no reason"). Only the revealed element moves: the card, the ring, the line. The footage window stays at scale 1, with no `.kick`, `.push`, `#cam` pull-out and push-back, or recoil on it. A camera move on footage needs a story cause (what the viewer must see closer) and one clean settle, never a bounce back.

- Footage tiles or panels cut together with no animation between them.
- A slideshow: one picture, then the next, with a label on each.
- Type that appears and sits.
- A layout mockup made with a script and no animation engine.
- Subjects cut off by a crop.

None of these goes to the owner as an option. The designer rejects it and does the work.

## How this fits the rules

The shared rules still hold: hard cuts are the default and every transition needs a cause and counts to the budget, no idle drift on a hold, real material over stand-ins, colours keep one meaning, one ease set per video. The bar does not fight them. A cause is cheap to find when one hero object carries the story, and a "hold" in the reference is a hold of the hero while things around it keep settling.

Where the kit (`tools/motion/hf/`, the Shorts kit) cannot reach the bar, the designer writes a piece of its own (`agents/motion-designer.md`, "Pieces of its own").
