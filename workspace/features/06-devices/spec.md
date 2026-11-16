# 06 devices: ep1's Test run devices in the shared kit

On 2026-11-16 the owner said "do the 06 extras". The shared HyperFrames kit already draws every shot type in the 06 Test run look (main 6afe059). This feature adds the five devices ep1 shipped on top of that look, so any video gets them from the kit. The reference is ep1's `nes-rebuild/tools/hyperframes/palette.mjs` (TR_CSS, TR_JS, trRulesHtml), its pieces (playtest, playtest-tuning, release, hook, tools) and `nes-rebuild/tools/roughcut/make-lut.py`. Nothing in nes-rebuild is edited.

## The devices

1. Section rules. A full-width pair of double dashed rules, one at the top of the frame and one at the bottom, in the dim colour. Each is two 2.5 px lines 5 px apart, dashes 11 on and 5 off, from x 50 to 1870 (ep1's 4K numbers, halved for the 1920 x 1080 design box). They print left to right in 0.4 s from 0.05 s, hold through the shot, and retract (the left end leaves first) in 0.35 s so they are gone 0.1 s before the shot ends. They print once a section, never on every shot (owner's ep1 note).
2. Dot leader with a value snap. A label, then a run of dim dots that races right in 0.3 s, then the value snaps in at the end of the dots. A PASS leader is the same with the value in the pass colour.
3. F row. Red F marks that tick in 0.08 s apart, one after another: a score.
4. Block cursor. A white block (the look's owner colour), the owner's mark only, optionally blinking (on and off every 0.3 s, ending on).
5. Terminal-neutral LUT. A 33-point .cube that turns the navy-tinted dark greys of terminal recordings (like #1e1e2e) into the 06 neutral (about #1a1a1a). Saturated blues, greens and every other colour stay. Ep1's maths, ported to Node.

## Decisions

- D1, where a section lives. The cut list has no idea of a section or a chapter. A beat gets an optional `section: "<name>"`, written on the beat where a section starts. The motion list's first HyperFrames kit shot (in beat order) whose beat is inside that section prints the rules. A shot is linked to its beat the way the cut's checks link it (`shotsByBeat`: its number, a label start, or its output file). `shotProps` works this out and hands the shot `rules: true`; a `rules` prop on a shot or in the motion list's defaults is refused, so the rules can never be put on every shot by hand. A shot with no beat (props.seconds) is in no section. IntoTheScreen never gets them.
- D2, which shots draw the rules. Every kit page (`kitPage`, so Card, Lines, Quote, Picture, Doodle, Deck, Notes, StandIn and Focus) draws them when the shot has `rules: true`. They sit in the design box above everything else.
- D3, dot leader. Lines only. A line takes an optional `value` (text, not blank). Such a line draws as one row: the label, the dots, the value. As in ep1 the label snaps in whole at the line's start (no word-by-word reveal), the dots start 0.05 s later and race for 0.3 s, and the value snaps in when they end. `valueTone` colours the value: `number` (default, the number colour), `match` (a PASS leader), `fail`, `ink` or `accent`. A unit after a number ("38 s", "98%") is muted; the number keeps the value colour, and a value that is only text keeps it whole. The line's `tone` keeps its old meaning, the colour of its label. A leader line that does not fit one row at its size is refused, with the fix.
- D4, F row. Lines only, as a line kind: `{ "fails": 9 }`, a whole number from 1 to 20, with no text. The count always comes from the props, never from the scene. The marks are the fail colour, start at the line's start, 0.08 s apart. The line takes no voice words. Without its own `at` it starts one step on, and never earlier than one step after the line above it (which may be late on the voice).
- D5, cursor. An optional `ownerMark` on Card, Lines and Quote: `true` or `{ "line": <index>, "blink": true }`. On Card and Lines it sits after the given line (default the last); on a leader line after the value. On Quote it sits after the closing mark. It shows when what it follows shows. It is drawn in the look's owner colour. No check can tell whether a mark is really the owner's, so the rule is written in the docs and in the motion-craft skill: use it only where the record shows the owner's own decision or words.
- D6, colours. Rules and dots are dim, F marks fail, PASS match, numbers the number colour, the cursor the owner colour. All are look variables; the palette check covers the new code. One size per element through a shot.
- D7, parity. With none of the new props, every shot's page and reveal times stay as they are. The parity tests are not edited. The render key of every kit shot changes once, because the shared kit changed.
- D9, short shots. A section's first shot shorter than 1.4 s (print 0.4 s, half a second of hold, retract 0.35 s, clear 0.1 s, from 0.05 s) skips the rules rather than squeezing them. The section then has no rules; the editor can lengthen that shot.
- D10, approvals. A beat whose shot prints the rules counts that in the cut fingerprint (only when it does, so older cuts keep theirs). Adding or moving a section that changes which shot prints them makes that beat's approval stale.
- D11, QA. Card, Lines and Quote list their device times (each F mark, each leader value, the cursor) next to their item times, so `late-element` sees a device that lands in the last half second. `one-stagger` leaves an F row's marks out: they tick in at one fixed gap by design, and a warning that always fires on a designed device teaches the owner to ignore QA. It still judges the rest of the shot.
- D8, LUT. Opt in with `resolve.lut.terminals: true` (default false). The cut list names its terminal recordings in an optional top-level `terminals: ["A", ...]` (media keys); `screens` is not used, since a screens entry turns a beat into a focus shot. `yt cut install-resolve` writes the .cube to Resolve's LUT folder as `yt/06-neutral-terminals.cube` when the LUT is on; a file already there that differs is the owner's and is kept, with one line saying so. The hand-off lists the file names the terminal beats play (after retimes, focus renders and silent copies), and the import script sets the LUT only on those clips. A clip Resolve refuses is counted; `yt build` prints a reminder when any was refused. Tests use a fake Resolve under luajit and a fake home. No Python: the maths is in Node.

## Out of scope

- New shot types, or the devices on shots other than those named above.
- Changing nes-rebuild, sample/, raw recordings or the owner's Resolve projects.
- A QA rule that judges whether a cursor is an owner mark (not checkable).

## Owner gate

A sheet in `~/Movies/yt/_stage-sheet/06-devices/`: one 1080p still per device (rules, leader, PASS leader, F row, cursor), a 1080p preview mp4 of each animating, and a before and after still of the LUT on a made-up navy-tinted terminal frame. The owner says yes or gives notes.
