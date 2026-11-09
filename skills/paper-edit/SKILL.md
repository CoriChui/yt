---
name: paper-edit
description: The owner's read of the story before anything renders. Writes the paper edit (the story in words, by timeline time) and the storyboard (one real frame per beat with its voice line), takes the owner's notes by timeline time, rebuilds, and records their verdict only on their yes. Run it in a video folder once a cut list exists.
argument-hint: "[the owner's notes, with timeline times]"
disable-model-invocation: true
---

# Paper edit and storyboard

Notes: $ARGUMENTS

Run this in a video folder (one with `video.json` and `cut.json`). This is an owner gate: nothing renders for real until the owner approves the storyboard of the cut as it is.

1. **Make both.** `yt storyboard` writes the storyboard page and PNG sheet to the video's output folder and `paper-edit.md` to the video folder. It never renders. A push-in or a graphic with no render yet shows its source frame, marked "no render yet". A missing source says so on its tile.
2. **Show them.** Give the owner the page and the sheet paths, and the paper edit. Say how many beats have a stand-in frame. Look at the sheet yourself first: a tile that shows the wrong thing is your finding to raise, not theirs to catch.
3. **Take the notes by timeline time.** Map each note to its beat by the time on its tile. Changes to the cut list go through the video's editor agent (resumed by message, never a second one), then `yt storyboard` again and show the new sheet.
4. **Record the verdict only on the owner's yes,** with their words: `yt storyboard approve --words "<the owner's words>"`. It prints its undo (`yt storyboard approve --clear`). `yt storyboard status` says whether the approval still matches the cut, and names the beats that changed since by timeline time. `yt build --final` refuses a cut without a current approval.
5. **Memes, only when the owner asks.** Offer the owner's meme finder on the script (the voice lines from the paper edit). Never run it on your own, and keep whatever it finds out of the cut until the owner approves each one.

Report under 10 lines: the beats and length, the stand-in frames, the notes and what changed by timeline time, and whether the storyboard is approved for this cut.
