# Mug rig: the ai-stories channel's host as a reusable HyperFrames scene

On 2026-12-03 the owner picked The Mug as the host of the new ai-stories channel (`channels/ai-stories/`, name not decided) and asked for "the similar setup we had with animated series": the same kind of rig Dot has on the story channel ([dot-rig spec](../dot-rig/spec.md)). The owner said "yes" to the parts, expressions, moves and order below, and to the way he talks without a mouth.

## Why

The channel is animated commentary on the AI future, hosted by one recurring character. Every episode reuses the same Mug. A rig fixes the look once, so a new move costs a few lines of code instead of a new drawing, and the character never drifts. Dot proved the approach: approved drawings first, then a live rig in HyperFrames, then a showcase.

## Where the character comes from

The only source today is an AI-made raster sheet: `channels/ai-stories/mug/sheet-draft-round3.png` (3 views, 6 expressions), from the host search (`~/Desktop/web/youtube/animated-story/host-search/handoff-ai-stories.md`). It is not a drawing the rig can be cut from. The first deliverable is a clean vector redraw of the front view, written by hand as SVG paths the way `channels/story/dot/dot-canonical.svg` was, matching the sheet's shapes and proportions.

The character, from the sheet:

- A tired office worker. A giant cream mug held in both hands hides the face below the eyes. Messy black hair, heavy half-closed eyes, steam curling up from the mug.
- Slate-blue suit #4B535D, brick-red tie #A95848, cream mug #F4E0C6, white shirt, black belt with a buckle, dark shoes, dark ink outlines #252525, flat shapes, light paper grain. Hex values sampled from the sheet; the redraw may adjust them, and the owner approves them with the sheet.
- Deadpan and sceptical.

## Goals

1. `channels/ai-stories/mug/mug-canonical.svg` (+ PNG): the front view, neutral pose, every part a separate path, approved by the owner before any rig code. `channels/ai-stories/mug/CHARACTER.md` becomes the character's rules, like Dot's.
2. Two more approved sheets on the final drawing, `sheets/expressions.svg` and `sheets/moves.svg` (+ PNGs), before the rig uses those shapes.
3. Mug as a HyperFrames scene in `tools/motion/hf/Mug/`, named in a `motion.json` with `"composition": "Mug"`.
4. The ai-stories channel's look: the draft palette already in `channels/ai-stories/config.json` is updated to match the approved sheet, so no colour is a literal in scene code.
5. A showcase of 45 to 75 seconds in `channels/ai-stories/mug/showcase/motion.json`, rendered as a draft, that walks through every move and expression. The owner judges stills, then the draft.

## Parts (owner said yes)

- Eyes: open half-moons (owner 2026-12-03: "half moon"), as on the parts sheet's loose eyes: a white shape under a straight lid line, the rim only below the lid, nothing drawn above it, so they never read as round glasses. A pupil dot each. Like Dot's `eyeShapes` in `tools/motion/hf/Dot/geom.js`. Heavy lids by default; wide-open shock is a full circle.
- Brows: one stroke each. With the eyes, they do all the acting while the mug is up.
- Hair: messy black tufts as a few paths, on the line boil.
- Head: ears and the top of the face show above the rim. The face below the eyes is drawn only where the mug lowers.
- Mouth: hidden behind the mug. Drawn only for the poses where the mug comes down (small "o" for shock, a smirk for smug).
- Mug: body, handle, rim. A coffee surface shows only when the mug tips or lowers.
- Steam: three wisps that curl on their own, always.
- Hands: gripping the mug, both. Arms: noodles from shoulder to hand, recomputed each step.
- Jacket, shirt, tie, belt, legs, shoes: separate parts.

## Expressions (owner said yes)

The six on the draft sheet, redrawn on the final Mug: deadpan (neutral), sceptical (one brow up), worried, shocked (mug drops, eyes go wide circles, small "o" mouth), smug (mug lowered, smirk), exhausted (eye bags, a sigh puff from behind the mug). An expression snaps on a step, never tweens.

## Moves (owner said yes)

blink, look at, set expression, sip (the mug tilts toward the face, the eyes close), lower mug (and raise it back), sigh puff, eye roll, shrug (shoulders up with the mug still held), walk (slow, carrying the mug), talk (below). Steam idles all the time.

## Talking without a mouth (owner said yes)

`talk` takes the stressed moments of a line and, on each, gives a small mug bob, a brow lift and a steam puff. Between them he is still. No mouth sync. Who is speaking reads from that and from the edit. The exact sizes and timing are the builder's, judged on the showcase.

## Non-goals

- No episode. The showcase tests the rig; it is not published.
- Front view only. The 3/4 and side views on the draft sheet come later.
- No guest worker rig. Guests are a later feature.
- No lip sync, and no mouth at all while the mug is up.
- No AI-generated images or video in the rig. The draft sheet is a reference only.
- No change to Dot, to the story or agent-devlog looks, or to `sample/`.

## Anti-goals (a failure even if it renders)

- He looks different from the approved canonical drawing, or drifts back to Dot's shapes (round blob, Dot orange, Dot's tie).
- It looks like a website with animated SVG icons: smooth tweened limbs, perfect geometry, no line boil.
- The mug looks like a separate sticker floating in front of a face instead of held in his hands.
- A move only works in one place, so the next video copies and edits the scene instead of calling the move.

## Approaches

1. Same setup as Dot (picked by the owner): hand-written vector drawing, owner-approved sheets, a live rig in HyperFrames with parts, stepped motion, line boil and moves as timeline functions. Fits `yt build`, QA, the render key and the Resolve import.
2. Drawn pose swaps on the beat. Most handmade look, but every new move needs new drawings.
3. Animate the AI raster directly (cut-out layers from the PNG). Fastest start, but the parts can't bend, the look can't be fixed, and new shapes mean regenerating, which drifts.

The owner picked 1, by asking for the Dot setup.

## Constraints from the repo

Everything in the [dot-rig spec's constraints](../dot-rig/spec.md#constraints-from-the-repo) applies the same way: the scene contract (`build(props, ctx)` returning `{ files }`), drawing that depends only on the seek time, no colour literals under `tools/motion/hf/`, props in `HF_CHECKS` (`tools/motion/lib/props.mjs`), renders only through `yt motion render` with the render lock and `taskpolicy -c utility`, `_shared/` changes only additive. And:

- Dot's code is the story channel's. Mug does not change any file in `hf/Dot/`. Plain helpers Mug needs (`geom.js` eye and limb paths, the stepped seek hook, the seeded boil) are either imported read-only from `hf/Dot/` or, if moved to `_shared/`, moved with Dot's tests staying green.
- The ai-stories channel folder (`channels/ai-stories/`) is new on this branch. It must work with `yt channel list` and `yt doctor` after the merge.
- No video folder under `~/Desktop/web/youtube/ai-stories/` before `yt init`.

## Order (owner said yes)

0. Three ChatGPT reference sheets (owner 2026-12-03): parts, expressions, moves. Prompts in `channels/ai-stories/mug/chatgpt-prompts.md`; the owner runs them and picks. Picked 2026-12-03: `reference/parts-v1.png` (the redraw's main source: line, colours, parts), `reference/expressions-v1.png`, `reference/moves-v2.png` (v1 drifted off-model and is kept only for the record). Two mug drawings follow from them: up (tall, flat-on) and lowered (seen slightly from above, coffee showing). They are references for the redraw, never rig parts: separately generated parts drift in line, colour and scale and can't bend.
1. The front-view vector redraw, cut into the parts above, shown next to the picked parts sheet. Owner approves.
2. The expressions sheet and the moves sheet (sip, lowered mug with mouth, sigh puff, shrug, walk poses). Owner approves.
3. The rig and its tests.
4. The showcase draft. Owner judges stills, then the draft.

Nothing in a later step starts before the owner's yes on the step before. A shape not on an approved sheet is drawn on a new sheet and approved first.

## Checks

- Unit tests like Dot's `hf-dot-*.test.mjs`: the scene builds, the props check refuses a wrong action, the palette check passes, two Mugs in one shot don't collide, a frame rendered twice is identical (seeded boil), frames rendered out of order match.
- A pixel check of the neutral pose against the canonical drawing.
- The full motion test suite stays green (`YT_TEST_JOBS=6`).
- The owner's eye on the stills and the draft decides whether the look holds.

## Calls made after the builder check (the owner can strike any)

- The mug is one rigid object. The hands are fixed to it and the arms follow it, so sip, lower, shrug and walk move the mug and the arms bend to reach it. One grip pose per hand.
- Step 1 draws the whole face, the lower half included (nose, chin, a closed mouth, neck), as a layer behind the mug. The mug lowering reveals what is already there, so the part split does not change in step 2.
- Line boil is on every outline, as on Dot: one seeded wobble filter over the whole character, its seed changing on steps.
- Mug position (up, tipped, lowered) is separate from the expression, so any expression can show with the mug down. Each expression gets its own mouth shape for when the lower face shows; the expressions sheet shows all six both ways.
- Eye bags, sweat drops, shock lines and the sigh puff are marks: parts that belong to an expression or a move and snap on with it, like Dot's `marks.js`.
- Walk is a front-view walk across the frame, like Dot's: three leg poses (contact, passing, other foot), a small body bob, the mug carried steady.
- The showcase has one Mug. Two Mugs in one shot are proved by the unit test only.
- Mug imports Dot's helpers read-only and changes no file in `hf/Dot/`. If a helper has to change, it moves to `_shared/` first, with Dot's tests green.

## Left to the builder

- How the vector redraw is made (paths by hand, traced and cleaned, or a mix), as long as the result is clean paths with separate parts.
- Joint points, limb paths and each move's curve.
- The prop names and shape (follow Dot's `mugs: [{ id, x, y, size, expression?, actions }]` pattern unless there is a reason not to).
- Whether shared helpers are imported from `hf/Dot/` or moved to `_shared/`.
- How the showcase is split into shots and what simple backdrop it uses (paper, ink only).
- The pixel tolerance of the neutral-pose check.
