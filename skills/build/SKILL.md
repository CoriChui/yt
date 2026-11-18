---
name: build
description: One editing round for this video: the editor changes the cut list, a critic reads it cold, yt build runs every check and imports into Resolve, and the reply names the new timeline. Use in a yt video folder when the owner gives notes on the cut or asks for a cut.
argument-hint: "[the owner's notes, with timeline times]"
---

# One editing round

Notes: $ARGUMENTS

Run this in a video folder (one with `video.json`). The cut list (`cut.json`) is the contract: every change to the edit is a change to it. `editor-notes.md` holds what the last round knew: the current version, open items, banned patterns, how to build. Read both first. Then read the Script section and the Cut section of `$(yt root)/skills/story-principles/creator-rules.md`. Rules that change what the cut says: short sentences (R21), no ending words before the last story beat (R149), and cut any line the picture already says (R40).

Read the channel's voice file first: `yt channel path voice` prints `voice.md` (a channel without one exits 1, and has no voice file to follow). The editor's brief says so for any voice line it writes or changes: start from the owner's words and trim repeats and stalls only. Plan only the first line.

1. **Place every note.** The owner gives timeline times. Map each note to a beat by its timeline time (`yt cut lint` and `yt cut story` print every beat's time). When a note doesn't match the beat at that time, find the beat it means and say which one you took. Never trust a beat number.
1b. **Designed shots.** A new shot, a redo of a shot after an owner note on how it looks, a transition, a designed hold, 3D or a Short's motion goes to a fresh motion designer agent (`yt:motion-designer`) named `motion-<slug>-<round>`. Send it without waiting to be asked. A note that only changes a shot's timing against the voice or its length is the editor's. Not for cut trims, reordering beats, voice timing, sound cues or memes. The order, one agent at a time: (a) the editor adds or changes the beat (step 2), names the new shot and does not build or run `yt build`; (b) the designer builds the shot from the beat, timeline time, notes and handoff, writing `motion.json`, using existing scenes and the kit (a missing scene is reported, not written: scene files are foundation files); (c) if its report asks for beat changes, send a fresh editor once more; (d) the lead runs the build (step 4). With the beat already in place, start at (b).
2. **Send the round to the editor.** Start a fresh editor agent for this round, named `editor-<slug>-<round>`. Its brief is the task plus a pointer to the latest handoff and the files it needs. Never keep one editor alive across rounds, and never run two at once. Batch every note you have into this one task. Give it the notes with timeline times, the beats you mapped them to, and the report you want back: what changed by timeline time, the gate result, the timeline name, and the frames it looked at. The editor changes `cut.json` and nothing else. `motion.json` is the motion designer's. It sends one report and ends. At a phase boundary, write a handoff (see `docs/how-to/keep-token-use-down.md`) and tell the owner to clear the session.
3. **Critic, cold.** Start the critic agent on the new `cut.json` and `brief.md` only. Don't send the editor's reasoning: a reviewer handed a conclusion tends to agree with it. Pass its findings back to the editor in one message, and repeat once at most. Have the critic write its round file and store it with `yt critic add` (see docs/how-to/compare-critic-rounds.md), so the next round shows what moved.
4. **Build.** `yt build --resolve`. It runs lint, story, coverage, verify, honesty, focus, timeline, preview and the QA gate, then imports into Resolve. It stops at the first failure and shows that step's last lines. Fix the cause, never the symptom, and run it again. Waivers need a written reason; privacy is never waived.
5. **Look.** Pull frames from the preview across every beat that changed, every 0.25 s around each change, and look at them. A green gate is not proof the owner's note is fixed.
6. **Check the sound plan.** If `<output>/audio/sfx-proposal.json` exists and its `stamp` differs from `yt audio sfx moments --json`, tell the owner the proposal is stale and offer `/yt:sfx`.
7. **Update `editor-notes.md`**: the version, what changed, what is still open, any new banned pattern.
8. **Report, under 10 lines:** each note and what was done, by timeline time; the gate result; whether the new timeline is in Resolve, with its exact name (the last line `yt build` prints says it); and what is not done.

The owner gates stay with the owner. If `yt build --final` refuses for a missing storyboard approval, stop and tell the owner it needs `/yt:paper-edit`; if `yt rec preflight` or the packaging check refuses for a missing pick, tell them it needs `/yt:candidates`. Never record an approval or a pick for them.

Never run `yt build` while OBS records: it refuses, and so should you. If Resolve could not be clicked, `yt build` prints the manual import steps. Pass them on and say plainly that Resolve does not have the new timeline yet. If Resolve has another project open, the import refuses and names both projects: tell the owner to open the video's project, then run the build again. Never switch projects for them.
