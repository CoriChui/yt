---
name: record-prep
description: Gets this video ready to record: the OBS scenes from video.json, the picture and sound test for every new kind of shot, the recorded terminal session, and every on-camera command written in full. Use in a yt video folder before a recording.
argument-hint: "[what will be recorded today]"
---

# Before a recording

Today: $ARGUMENTS

Load `yt:record` first (Skill tool), before any OBS step here: it holds the OBS recipes (display id, SetInputSettings, the frame check), and the guard refuses OBS commands (`yt obs setup|window|scene`, `yt rec ...`, websocket requests) until it is loaded (`hooks/lib/obs-skill.mjs`).

Run this in a video folder (one with `video.json`). Scenes, panes and apps come from `recording`, `apps` and `obs` in its config. Nothing here records yet.

0. **References.** Skip this when `refs/set.json` does not exist. When it does, run `yt refs status`. If fewer than 3 references have a deep read, run `yt refs deep --ask` and put its one line to the owner, once. Deep reads refuse while OBS records, so this is the time to ask. On a yes, run `yt refs deep --wait` (or add `--ids a,b,c` when the owner swaps some) as a background command, and go on with the steps below. It holds a heavy slot and builds two videos at a time when a second is free. When it ends it prints one reader brief per video: start one reader agent (general, sonnet) per brief, all at once, each told to read its brief and then run the `yt rea check` the line names. When their checks pass, run `yt refs deep --collect`; it lists any video still to read. On a no or no answer, go on, and ask again at the next record-prep. This is never a stop. See `$(yt root)/docs/how-to/study-reference-videos.md`.
1. **Candidates.** `yt packaging candidates` must pass and show the owner's pick (a thumbnail, then a title). `yt rec preflight` fails without it, so do it before the commands below. If it does not, the next step is `/yt:candidates`. A folder made before candidates only gets a warning.
2. **Doctor.** `yt doctor`. OBS must be 30.2 or newer, its websocket reachable, the Keychain entry for its password present (the doctor prints the command that adds it; the owner types it, never you), and Screen Recording allowed for the terminal. Stop on any FAIL.
3. **Scenes.** `yt obs setup` and show the owner what it would create. It only ever adds missing scenes and inputs. Ask before `yt obs setup --apply`; their OBS is theirs.
4. **Windows.** For an app shot, `yt app open <name>` opens the clean window and points its scene at it. For the terminal, `yt session start` opens its own terminal window, a new instance with a fixed title and no other tabs, holding the recorded panes (each pane is also saved as a cast). Then `yt obs window <scene>` points the capture at it. Grab one frame from the capture and look at it: only the session, nothing private.
5. **First-run questions, off camera.** A fresh agent stops to ask its first-run questions: folder trust for the pane's folder, whether to load the video's rule files from outside it, and approvals for tools. Start it once in each agent pane before recording, answer those with the owner, and exit. Agree with the owner on the permission mode for the take (accept edits is the usual one), so the agent isn't stuck on a prompt on camera.
6. **Test every new kind of shot.** `yt rec test <scene>` records 10 seconds and measures the file: moving pictures and sound on every track the scene expects. Make the window move while it runs. A FAIL means fix it and test again; `yt rec start` refuses a scene without a passing test. Never say a source records sound without this test.
7. **Commands for the owner.** Give each on-camera command written in full, never "press up arrow": `yt rec start`, then `yt rec preflight` (all clear before any on-camera step), `yt marker <what happened>` during the take (it prints its own undo), and `yt rec stop` at the end.
8. **Scratchpad.** Log anything that went wrong while getting ready, with the time.

9. **Timing advice.** Recording can start in the middle of the build, not only at the start. While the build runs, read it against the storyboard and tell the owner in one line when a moment worth recording is coming: a first run, a likely fail, a reveal. Say it before the moment, and include moments the storyboard lacks. Offer two things: start the recording, or adjust the storyboard. Start a recording yourself only at a moment the storyboard already holds. For an off-storyboard moment, wait for the owner's yes, then start it and note it in the scratchpad so the storyboard can take it in.

No heavy jobs while recording: no renders, builds or big test runs. The hooks block them and so should you.
