---
name: record-prep
description: Gets this video ready to record. Sets up the OBS scenes from video.json, runs the picture and sound test for every new kind of shot, opens the recorded terminal session, and gives the owner every on-camera command written in full. Run it in a video folder before a recording.
argument-hint: "[what will be recorded today]"
disable-model-invocation: true
---

# Before a recording

Today: $ARGUMENTS

Run this in a video folder (one with `video.json`). Scenes, panes and apps come from `recording`, `apps` and `obs` in its config. Nothing here records yet.

1. **Doctor.** `yt doctor`. OBS must be 30.2 or newer, its websocket reachable, the Keychain entry for its password present (the doctor prints the command that adds it; the owner types it, never you), and Screen Recording allowed for the terminal. Stop on any FAIL.
2. **Scenes.** `yt obs setup` and show the owner what it would create. It only ever adds missing scenes and inputs. Ask before `yt obs setup --apply`; their OBS is theirs.
3. **Windows.** For an app shot, `yt app open <name>` opens the clean window and points its scene at it. For the terminal, the owner types `yt session start` in the terminal window the scene captures: it opens the recorded panes there (each pane is also saved as a cast). Never run it yourself: it takes over a terminal, and yours is not the one on camera.
4. **Test every new kind of shot.** `yt rec test <scene>` records 10 seconds and measures the file: moving pictures and sound on every track the scene expects. Make the window move while it runs. A FAIL means fix it and test again; `yt rec start` refuses a scene without a passing test. Never say a source records sound without this test.
5. **Commands for the owner.** Give each on-camera command written in full, never "press up arrow": `yt session start` (in the captured window), `yt rec start`, then `yt rec preflight` (all clear before any on-camera step), `yt marker <what happened>` during the take (it prints its own undo), and `yt rec stop` at the end.
6. **Scratchpad.** Log anything that went wrong while getting ready, with the time.

No heavy jobs while recording: no renders, builds or big test runs. The hooks block them and so should you.
