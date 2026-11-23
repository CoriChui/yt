# Known motion mistakes

Each line is a thing that went wrong, how to see it, and what to do. When an owner note repeats, add it here (one line) and, where a tool can check it, add a QA rule with a failing test.

## The first ten (from the first scene set, compared with the references)

1. One curve for every move. Every entrance used the same spring, so a tile, a card and a panel felt alike. Pick the curve by kind of move (`Enter` kind, numbers.md "Easing"). Only small tiles spring.
2. A duration that ignores size. Everything took about 0.5 s. Use `durFor` or the kind table.
3. A slow, soft circle reveal. It lasted 0.7 to 0.8 s on an in-out curve. A wipe is 0.2 to 0.43 s, ease-in, hard edge, ends on a flat full frame (`Iris`).
4. One fixed stagger. 0.09 s for words, 0.34 s for boxes. Letters one frame apart, words on the voice, crowds in one second.
5. Text with no tracking motion. It only blurred and rose. Open with wider letter-spacing that contracts, and let the blur clear 15 percent slower than the opacity (`Words`).
6. No motion blur on moves. A fast slide needs a directional blur for the whole move, off for the hold (`MotionBlur`, `speedBlur`).
7. Idle motion too small to see. 6 px over 6 s is 0.16 percent. Make idle motion a build or a pulse that carries meaning; an idle drift is off (owner decision).
8. No secondary motion. Everything arrived together. The shadow lags 4 frames, a pulse lands on arrival, a caption follows the card by 0.1 to 0.2 s.
9. Overshoot everywhere. Only small tiles overshoot. Everything else lands flat.
10. Crowds built too slowly or too evenly. 87 items at 90 ms each take 8 s. Use `crowd(i, n, 1)`.

## Process

11. Scenes animated once, then held still. About 60 percent of runtime was near-still against 5 to 20 percent in the references. The owner then ruled out idle drift and the 4 s hold rule: a still hold is fine, motion needs a reason (a build, a pulse, a deliberate camera move).
12. Each scene invented alone from text notes, with no reference. Always start from a real reference and the kit.
13. QA checked correctness and never the look. A scene that is right and dull passes every check. Look at stills yourself, and let the look QA rules (one stagger, linear move) check what they can.
14. The reel hold used for reading time. 0.4 s plus 0.33 s a word is how long text sits in a fast reel. Text a viewer must read stays up for `holdFor(words)`.
15. An episode's colours became the defaults. A navy backdrop is a channel setting, not a framework default. The kit takes colours from the theme and has none of its own.
16. A different backdrop on each shot. One backdrop for the whole video. A change of backdrop is a story beat the owner approved.
17. A transition with no cause. A push or an iris that does not say what became what is the template tell. Hard cut, or declare the cause.
18. Dim-and-mark on footage. Only on designed text holds. On footage a highlight is an underline.
19. A tilt-in entrance copied from a reference. The reference screen never tilted in: it is static with a 3 percent perspective skew, and only the content moves.
20. A reference circle wipe measured too long. The click wipe is 0.2 s, not 0.83 s. Check a duration against the frames, not against a burst sheet.

## Add new ones below, newest last
21. A flash placed in design units. On a card drawn at 4K the newest rows' flash landed at half its position, because its x and y were not scaled with the output. A 1080p look cannot show it. Scale every position and size, and run `yt motion scale-check` at 4K (rule 15).
