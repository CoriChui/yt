# Judge a storyboard

Before anything renders for real, the owner reads the story in words and looks at one real frame per beat. The `/yt:paper-edit` command runs these steps with the owner; the shell commands below are what it uses.

## The paper edit

`yt cut paper` writes `paper-edit.md` in the video folder: one line per beat under its scene heading, at its timeline time (the same clock as `yt cut lint` and the Resolve timeline), with its length, what the picture is (the source and its time, a graphic, or a placeholder), the evidence kind, the decisions it covers, verify's status when verify has run, and the voice line in full. The header names the cut's fingerprint.

## The storyboard

`yt storyboard` writes `<out>/storyboard/cut-storyboard.html` and `cut-storyboard.png`, and the paper edit again. Each tile is a beat: its frame, the timeline time, the beat number and label, the scene, the voice line and what the frame is (`tools/storyboard/lib/sheet.mjs`). The page and the sheet both name the cut's fingerprint ("Cut 1a2b3c4d"), and `cut-storyboard.json` next to them keeps it for the approval. It runs ffmpeg once per beat, so it refuses to run while OBS records.

The HTML page is the full-fidelity copy. The PNG draws every caption with one font (`storyboard.font`, then `look.slateFont`), counts wide characters like CJK as two when it wraps, and how well it shapes scripts like Arabic depends on the ffmpeg build.

The storyboard never renders (`tools/storyboard/lib/frames.mjs`):

- a footage beat shows its source at the middle of its span;
- a push-in beat shows the middle of its focus render when there is a current one, else its source frame, marked "push-in render is out of date";
- a graphic shows its motion still or render, from the motion list's own `out` folder, matched to its beat by number or label; one whose key is old is shown marked "out of date";
- a placeholder is a card with its text;
- a push-in or a graphic with no render yet shows its source frame, marked "no render yet";
- a missing source file says so on its tile, and a beat whose middle runs past the end of its source shows the last frame and says so.

So the storyboard works on a half-built cut. Notes come back by timeline time, as with every other review. Settings: `storyboard.columns`, `storyboard.tileWidth` and `storyboard.font` in config.

## The owner's verdict

- `yt storyboard approve --words "<the owner's words>"` records the owner's yes for the cut as it is now, in `storyboard/approvals.jsonl` in the video folder (tracked). It prints its undo. It refuses when the storyboard on disk was made for another version of the cut (make it with `yt storyboard` and show it first), and when the cut list has problems or no beats.
- `yt storyboard approve --clear` voids the newest approval. It works even when the cut list is broken.
- `yt storyboard status` says approved, not yet, or no longer matching, and then names the beats that changed by timeline time. On a cut list with problems it says so and points at `yt cut lint`.

What counts is what the viewer sees and hears, read the way the cut list reads it (`"in": 4` and `"in": "0:04"` are the same): the recording's path and the span taken from it (a pad counts when it moves the start), speed, mute, push-in, graphic or footage, the voice line, a placeholder's length and the text its slate draws (scene, label, note), the props of the motion shot that draws the beat, and the music. Renaming a footage beat, moving its note or reformatting the file keeps the approval. A recording re-encoded in place under the same path does not count (`tools/roughcut/lib/cut-hash.mjs`).

`yt build` notes a missing or stale approval and goes on. `yt build --final` refuses it.
