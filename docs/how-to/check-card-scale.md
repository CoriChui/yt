# Check that a card scales with the output size

Every position and size in a card scales with the output size. A card that works at 1080p can still put an element at half its place at 4K, when that element's x, y or size was left in design units. `yt motion scale-check` finds it.

It runs your card script twice, once at scale 1 (1080p) and once at scale 2 (4K), shrinks the 4K frames, lays both over black and compares them at an eighth of the size. A frame that differs in more than 0.2% of its pixels is listed. Tiny type rasterises a little differently at 1x and 2x, so it is compared coarse on purpose.

```
yt motion scale-check 0:6:0.5 -- python3 card.py
yt motion scale-check 1.0,1.2,4 --limit 0.004 -- node card.mjs
```

Pick times where something lands, flashes or moves, not only the quiet frames. Exit code 1 when any frame differs; each line names the frame:

```
card-scale: card.py at 1.5 s: the 4K draw differs from the 1080p draw in 6.85% of the pixels
```

## What the card script has to do

- Take `--still t1,t2,...` and write one PNG per time into the folder in `$CW_STILLS`, named `f<TT.TT>.png` (two decimals, five wide: `f01.50.png`).
- Draw at `$CARD_SCALE` times the design box (1920x1080 unless you pass `--design WxH`).
- Use the same clock at both scales. The check sets `CARD_WARP=0` and removes `CARD_FPS`.

The two variable names can be changed with `--scale-env` and `--stills-env`.

The code is `tools/motion/lib/scale-check.mjs`, the test `tools/motion/test/scale-check.test.mjs`. The rule is rule 15 of `skills/motion-craft/SKILL.md`.
