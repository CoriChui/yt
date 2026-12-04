# The Mug (host, DRAFT)

Owner said "ok" to the Mug on 2026-12-02. The art is not locked: a final clean design sheet and a 98 px avatar are still to do.

Draft sheet: `sheet-draft-round3.png` (copied from `animated-story/host-search/round-3/full/P1-the-mug-tired-office-character-sheet.png`).

- A tired office worker. A giant coffee mug held in both hands hides the face below the eyes. Messy black hair, heavy half-closed eyes, steam curling up.
- Colours, sampled 2026-12-03 from the picked parts sheet (`reference/parts-v1.png`) and written in `channels/ai-stories/config.json`: paper #FAF3EA, ink #212121, suit #525B65, tie #B1604D (the channel's accent), mug #F7E1C7, coffee #3E332A, skin #F4D0AE, hair #3A393A, shirt #F5EBDD, grey #A7A198. Flat shapes, one even ink outline, light paper grain. Scene code reads them as `--c-<name>` variables, never as literals.
- Eyes: open half-moons (owner 2026-12-03): a straight lid line with the white below it, nothing drawn above. Wide-open shock is a full circle.
- Deadpan and sceptical.
- Acting: eyes and brows only. The mug lowers for shock or a smile. No mouth sync, so the rig is cheap as layered SVG in HyperFrames.

Runner-up and ruled-out hosts, with reasons: the handoff file, `animated-story/host-search/handoff-ai-stories.md`.

## Canonical drawing

Approved by the owner on 2026-12-03: `mug-canonical.svg` (front view, neutral, mug up), rendered as `mug-canonical.png`, with the face behind the mug in `mug-canonical-face.png` and the side-by-side against the reference in `sheets/canonical-compare.png`. The SVG is the source of truth. Animate this Mug; never redesign or regenerate it. A shape not on an approved sheet is drawn on a new sheet and approved before the rig uses it.

## Approved shapes

Approved by the owner on 2026-12-03 ("ok, we will come up with new moves and expressions per request"), both built by `sheets/make-sheets.py` from the canonical drawing:

- `sheets/expressions.png`: deadpan, sceptical, worried, shocked, smug, exhausted; each with the mug up (eyes and brows only) and the mug lowered (with its mouth).
- `sheets/moves.png`: sip, mug lowered, shrug, sigh; the walk to the right in three poses (contact, passing, contact).

New moves and expressions come per request: each is drawn on a sheet from the canonical, approved, then added to the rig.

## The scene

The rig is `tools/motion/hf/Mug/` (`"composition": "Mug"`). How to use it and add to it: `docs/how-to/animate-the-mug.md`. The showcase is `showcase/motion.json`.
