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
22. Character limbs aimed by hand (story channel, ep2 S14, owner 2026-12-04: "the legs and arms crooked, the interaction with the cup is awful"). Hands aimed at points out of reach drew straight sticks that stopped short of the prop; arm roots given without the body's lift drew stretched limbs; props keyed on their own drifted off the glove between keys. Solve every limb from the page's own root at fixed ep1 drawn length every frame, make out-of-reach an error, and move props from the same samples (ep2 kit `act`, `follow`, `limbLint`, READY.md part 6).
23. A house device that pops in (same note: "the widgets are coming out from nowhere"). Every device needs a visible source on screen before it acts (a wall port, a mounted panel dark from frame 1) and leaves the same way.
24. A floor sit drawn front-on (story channel, ep2 S14-07, owner 2026-12-04: "i don't get this pose, the legs should be in the front?"). Legs straight down from a round body read as standing on short legs, and short bowed legs read as brackets. Lay the legs out along the floor in front of him, three-quarter to one side, knees just up, heels down and toes up, and hold the thing at the bottom of the body with both gloves, arms round the sides (ep1's sofa hold).
25. A device that does not fit its source (same video, S14-09: "the robot hand and the hole doesn't match and doesn't look connected"). A big box with a thin rod out of its edge reads as two things. The opening is the arm's width, the root tube fills it, a collar sits over the root and the hole is dark inside.
26. Idle hands that read as props (same video, S14-08: "hand position is awkward"). A flat glove laid on a cup reads as a lid, and a free arm hanging in a long loop reads as broken. Pats and presses are fingertip grips, a resting hand holds the thing at its side or rests on the hip, and a near target gets a short bent arm, not a full-length loop.
27. A bent glove and an elbow that flips (story channel, ep2 S14, owner round 3, 2026-12-04: "a palm bent back unnaturally", "a spoon floating"). Fingers drawn per frame and an elbow side switched between two keys made the hand turn 40 to 100 deg in one frame, and a spoon left standing in a pot read as floating. Draw each hand as one fixed glove shape swapped at contact (ep2 `scenes/kit/gloves.mjs`), split back and front round a held prop; pass an elbow side change through a straight arm; glide a hand past the shoulder on one curve instead of a key per waypoint; lay a put-down prop on its surface with a shadow; and run a per-frame pop check (`popLint`) next to the prop and limb lints.

- Contact keys between drawings (2026-12-05, S14-08 traced): a puppet stepped on 2s (12 fps) only draws t = n/12, so a key at 0.62 or 1.76 is never seen and the touch is missed. Put every contact key (and every prop hand-off) on n/12; snap the times in code.
- A page draw that throws on one drawing (2026-12-05, ep2 S14-08 traced): a crumb shape picked by `LUMP[i % 3]` with a negative i returned undefined at t = 1.0 only. In the browser the throw left the last drawing on the puppet, so the mp4 showed older drawings at 1.0-1.07 (the cup hand jumped back) and a still at 1.0 showed frame 0, with no error anywhere. Call the page's draw for every drawing in node before a render (trace-shots `lint.mjs` now does) and use a non-negative index for any array pick.
28. Checks done by hand, after the owner saw the shot (story channel, ep2 S14, 2026-12-05: about an hour a shot, most of it fix rounds). A cause cut out of frame, stilt legs and a cut that jumped were each found late. Run `yt motion cause` for every prop state change, `yt motion proportion` on the final framing and `yt motion continuity` against the shot before, and `yt trace lint` on every drawing, before the first draft goes out (`docs/how-to/check-a-shots-motion.md`).
