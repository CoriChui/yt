# Dot

The host of the story channel. Dot lives through a possible future on the viewer's behalf: a new job, a new gadget, a new world. Deadpan, curious, a bit sceptical, never only hopeful or only gloomy. Voiced by the owner.

Approved by the owner on 2026-11-25. The source of truth is `dot-canonical.svg` (neutral pose). Animate this Dot; never redesign or regenerate it.

## The look

- Body: one wide, slightly lumpy round blob. Not a perfect circle.
- The outline is never cut (owner, 2026-12-06). No rectangle sliced out of the body, no face squashed into an opening's shape, no half-disc. In or behind an opening, the opening's edge hides part of him, and what shows stays round.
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

## Approved shapes

Approved by the owner on 2026-11-25, on the final Dot (collar, diamond tie, mug with a handle, wide stance):

- `sheets/expressions.png`: neutral, sceptical, shocked (mug in the air), eye roll, exhausted (mug hanging low), awkward smile.
- `sheets/moves.png`: sip (mug at the mouth, eyes half shut); walk in three poses (heel down, passing with the body up and a knee lifted, the other foot); melt at half (sagging, dripping) and full (a puddle with eyes, the tie lying in it, the mug left standing); mouths for talking: closed, small, wide.

The SVG next to each PNG is the source. A shape not on these sheets is drawn on a new sheet and approved before the rig uses it.

## Sheet prompt

`yt prompt sheet` puts this section, as written, into every pose-sheet prompt for an image model. Keep it whole: each prompt goes to a fresh chat that knows nothing else. Taken from the S14 key-sheet prompts the owner used on 2026-12-05.

The character is Dot, exactly as in the attached sheets: a round, slightly squashed orange body (no separate head), a thick black hand-drawn outline, two white collar triangles at the bottom middle of the body with a small black diamond tie knot between them, two eyes with heavy half-closed upper lids and short curved brows, a small line mouth. Arms and legs are thin black ink lines the same weight as the outline, with a real elbow and knee (a corner or a soft bend, never rubber hose). Hands are chunky solid black cartoon gloves, three fingers and a thumb (four digits in all, never five), drawn like the attached hand sheet. Feet are small black shapes.

Style: flat colours, no shading, no gradients. Black ink on white; Dot is the only orange thing.

## Why this Dot

Picked from 15 drafts in `explorations/`. The round body is plain at thumbnail size, so recognition comes from the colour (one orange figure in a black-and-white world) and the white collar with the diamond tie.

## Open

- The channel name (free handles checked: @DotTomorrow, @Somedayville, @PocketTomorrow, @SmallFutures).
- Side and three-quarter views.
