---
name: paper-edit
description: The owner's read of the story before anything renders. Writes the paper edit (the story in words, by timeline time) and the storyboard (one real frame per beat with its voice line), takes the owner's notes by timeline time, rebuilds, and records their verdict only on their yes. Use in a yt video folder when a cut list exists and the story, the storyboard or the paper edit comes up.
argument-hint: "[the owner's notes, with timeline times]"
---

# Paper edit and storyboard

Notes: $ARGUMENTS

Run this in a video folder (one with `video.json` and `cut.json`). This is an owner gate: nothing renders for real until the owner approves the storyboard of the cut as it is.

Read the channel's voice file first: `yt channel path voice` prints `voice.md` (a channel without one exits 1, and has no voice file to follow). Never write a voice line yourself. In free mode the voice lines on the storyboard are the owner's words: trim repeats and stalls only, do not rewrite a line to a style. In lines mode a line is in the cut because the owner picked or edited it in `voice-draft.json`, or said it. With no draft, run `/yt:script`.

Run `yt rules checklist storyboard` in the video folder. Check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/storyboard.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary storyboard`: what failed, in two groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed our-data rule is a note.

1. **Make both.** `yt storyboard` writes the storyboard page and PNG sheet to the video's output folder and `paper-edit.md` to the video folder. It never renders. When it prints "N beats have no voice draft" (lines mode), run `/yt:script` before you show the storyboard. A push-in or a graphic with no render yet shows its source frame, marked "no render yet". A missing source says so on its tile. Once the cut or its voice lines change, run `yt storyboard --draft` once (check `yt rec status` first): it adds a draft video with a temporary computer voice, so the owner can press play on the page and hear the pace. A plain run never makes a draft, and a draft that no longer matches the cut is not played.
2. **Show them.** Give the owner the page and the sheet paths, the paper edit, and the story brief (`brief.md`) in full. The brief and the storyboard are one stop: one yes covers both, so a brief with a blank section is filled first. In a video with `flow`, `yt storyboard approve` refuses with a blank brief or with no data check of the beats (`yt:beat-checker`). Say how many beats have a stand-in frame. Look at the sheet yourself first: a tile that shows the wrong thing is your finding to raise, not theirs to catch.
3. **Take the notes by timeline time.** Map each note to its beat by the time on its tile. Changes to the cut list go through a fresh editor agent (one task, one report, then it ends). A new or changed designed shot goes to a fresh motion designer agent (`yt:motion-designer`), one at a time with the editor. Then `yt storyboard` again and show the new sheet.
4. **Record the verdict only on the owner's yes,** with their words: `yt storyboard approve --words "<the owner's words>"`. It prints its undo (`yt storyboard approve --clear`). `yt storyboard status` says whether the approval still matches the cut, and names the beats that changed since by timeline time. `yt build --final` refuses a cut without a current approval.
5. **Early renders.** A scene that needs no recording (a diagram, a title, a chart) is designed and rendered now by the motion designer agent, one shot at a time: `yt motion render <motion.json> --only <name>` (check `yt rec status` first). The final reuses it. A scene that waits for a recording can have a stand-in shot with `"standin": true`, one shot per beat. A stand-in is replaced, not kept, when the real scene exists. It never reaches a final: `yt build --final` refuses it (rule `standin-in-final`, no waiver).
6. **Memes, only when the owner asks.** Offer /yt:memes on this cut. --dry-run lists them, the default shows them in a preview, --apply puts every suggested one in (that is the owner's yes).

Report under 10 lines: the beats and length, the stand-in frames, the notes and what changed by timeline time, and whether the storyboard is approved for this cut.
