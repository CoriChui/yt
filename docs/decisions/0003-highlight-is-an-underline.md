# 0003. A highlight is an underline and nothing else

Status: accepted
Date: 2026-11-09, confirmed by the owner 2026-11-11

## Context and problem

A highlight on a footage beat used to underline the phrase and also dim the rest of the picture. The kinds `fail`, `pass` and `quote` dimmed it, and the older guide for the rough cut still says so.

## Decision

A highlight is an underline only, and nothing is dimmed. The underline draws under the phrase as it is spoken: red for `fail`, green for `pass`, amber for the rest. The pane the line sits in stays bright and a neighbouring pane is covered, so no sliver of it shows. That pane cover is not a dim of the highlight and stays.

## Consequences

`tools/motion/src/Focus.tsx` sets `dimmed = false` for every kind. A beat's `fx.isolate` still picks the colour and the boxes, but darkens nothing. The QA rule `underline-offset` checks that the underline sits within one row of its phrase. Some comments in `tools/roughcut/lib/focus.mjs` and `Focus.tsx` still say "rest dimmed" and are out of date. How to ask for one: [add-focus-moves.md](../how-to/add-focus-moves.md).
