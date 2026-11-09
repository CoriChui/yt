# Judge a storyboard

Before anything renders for real, the owner reads the story in words and looks at one real frame per beat. The `/yt:paper-edit` skill runs these steps with the owner; the commands below are what it uses.

## The paper edit

`yt cut paper` writes `paper-edit.md` in the video folder: one line per beat under its scene heading, at its timeline time (the same clock as `yt cut lint` and the Resolve timeline), with its length, what the picture is (the source and its time, a graphic, or a placeholder), the evidence kind, the decisions it covers, verify's status when verify has run, and the voice line in full. The header names the cut's fingerprint.

## The storyboard

`yt storyboard` writes `<out>/storyboard/cut-storyboard.html` and `cut-storyboard.png`, and the paper edit again. Each tile is a beat: its frame, the timeline time, the beat number and label, the scene, the voice line and what the frame is (`tools/storyboard/lib/sheet.mjs`).

The storyboard never renders (`tools/storyboard/lib/frames.mjs`):

- a footage beat shows its source at the middle of its span;
- a push-in beat shows the middle of its focus render when there is one;
- a graphic shows its motion still;
- a placeholder is a card with its text;
- a push-in or a graphic with no render yet shows its source frame, marked "no render yet";
- a missing source file says so on its tile.

So the storyboard works on a half-built cut. Notes come back by timeline time, as with every other review. Settings: `storyboard.columns` and `storyboard.tileWidth` in config.

## The owner's verdict

- `yt storyboard approve --words "<the owner's words>"` records the owner's yes for the cut as it is now, in `storyboard/approvals.jsonl` in the video folder (tracked). It prints its undo.
- `yt storyboard approve --clear` voids the newest approval.
- `yt storyboard status` says approved, not yet, or no longer matching, and then names the beats that changed by timeline time.

What counts is what the viewer sees and hears: the source and its span, speed, voice, push-in, graphic and placeholder. Renaming a beat, moving a note or reformatting the file keeps the approval (`tools/roughcut/lib/cut-hash.mjs`).

`yt build` notes a missing or stale approval and goes on. `yt build --final` refuses it.
