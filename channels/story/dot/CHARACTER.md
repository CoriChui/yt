# Dot

The host of the story channel. Dot lives through a possible future on the viewer's behalf: a new job, a new gadget, a new world. Deadpan, curious, a bit sceptical, never only hopeful or only gloomy. Voiced by the owner.

Approved by the owner on 2026-11-25. The source of truth is `dot-canonical.svg` (neutral pose). Animate this Dot; never redesign or regenerate it.

## The look

- Body: one wide, slightly lumpy round blob. Not a perfect circle.
- Eyes: two sizes, the left one bigger. Flat-top style: a heavy lid is a straight line, with only a half-moon of eye under it. No eyeball outline above the lid. Wide open (shock), the eyes are full circles.
- Pupils: solid ink dots. They move for looks and eye rolls.
- Brows: thick ink strokes on every expression. They carry most of the feeling.
- Mouth: small. A short curve or line; an open mouth is a small ink oval.
- Collar: two white points at the bottom of the body.
- Tie: a black diamond tie, a little crooked.
- Limbs: thin, long, bendy ink lines. No hands drawn beyond a small hook or a few finger strokes.
- Stance: legs apart, flat stubby feet.
- Prop: a white mug with a handle and a curl of steam. Not always held, but it is Dot's object.

## Colours

- Dot: `#F45B32`
- Ink: `#252525`
- Paper: `#F7F5EF`
- Grey (shadows, shading): `#A6A6A6`

Dot is the only orange thing in a scene. The world around Dot is black-and-white ink on paper.

In HyperFrames scene code these come from the channel's look file, never as literals (the palette test in `tools/motion/lib/palette.mjs` rejects them).

## Line

- Ink stroke about 5 px at the canonical size, round caps and joins.
- A wobble filter (`feTurbulence` + `feDisplacementMap`, scale about 5) gives the hand-drawn line. Changing its seed every few frames gives line boil.

## Expressions drawn so far

Neutral, sceptical, shocked, eye roll, exhausted, awkward smile. They were drawn before the collar, diamond tie and wide stance were added (see `explorations/eyes-compare.png`), so redraw them on the canonical Dot when the rig is built.

## Why this Dot

Picked from 15 drafts in `explorations/`. The round body is plain at thumbnail size, so recognition comes from the colour (one orange figure in a black-and-white world) and the white collar with the diamond tie.

## Open

- The channel name (free handles checked: @DotTomorrow, @Somedayville, @PocketTomorrow, @SmallFutures).
- Side and three-quarter views.
