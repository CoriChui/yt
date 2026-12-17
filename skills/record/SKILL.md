---
name: record
description: Use in a yt video folder when the owner says to record something, says a shot needs a recording, or asks whether it is recording, and before any OBS work at all (scenes, captures, tests, websocket calls), record-prep included; the guard refuses OBS commands until it is loaded. The agent gets the shot itself and asks the owner nothing.
---

# Record

The owner asks for a recording: the agent makes it, start to end, without them. No "tell me when ready", no approval step, no task handed back to the owner.

## The owner plays or acts: record them, set up by you

When the owner says they will play or do the shot, they do it and you record it. Don't replace their play with a bot or a headless run.

- A game: use the project's own game launcher if it has one (for example `tools/bin/game setup`, then `tools/bin/game`). It opens the game in a clean app window, points the OBS game scene at that window and makes the scene live. Then start recording.
- Anything else: the OBS steps below.
- Also keep the game's input log when it has one, as a backup.

## A shot nobody needs to play

Drive it headless on its own stepped clock (scripted input, or a saved log replayed), at the size the final needs.

## OBS, when a screen recording is the only way

1. OBS not running: `open -a OBS`, then wait until `yt rec status` answers.
2. Stop heavy jobs first (renders, encodes). The recording doesn't wait for them.
3. Capture by window when the shot must not depend on what is in front (owner, 2026-12-17: "it shouldn't matter even if they in background"). A macOS window capture keeps recording a covered window, but only if the app keeps drawing while covered: Chrome does, Ghostty does not (its capture freezes). A terminal comes from its asciinema cast (`yt cast video`), never from an OBS capture of a hidden terminal. Check a hidden window with two `GetSourceScreenshot` frames a second apart: identical means frozen. A second window that must record at the same time gets a Source Record filter on its source. A window capture shows black when its window is gone: repoint with `yt obs window <scene>`.
   Capture the main display only when every window on it may be seen (it records whatever is in front, private windows included):
   - Display id: `swift <this skill>/scripts/display-uuid.swift`. Never list `display_uuid` over the websocket: it crashed OBS 33.
   - Set the scene's capture input with `SetInputSettings {type: 0, display_uuid, show_cursor: false}` and crop 0 (`obsRequests` in `tools/obs/lib/obs.mjs`, requests as `[type, data]` pairs).
   - Check before starting: `GetSceneItemList` gives a source width above 0, and a `GetSourceScreenshot` of the scene shows the screen. Look at it.
4. `yt rec start` (`--force` when the scene is not in `recording.scenes`), then `yt rec status`.
5. Tell the owner in one line that it is recording and what is on screen. Stop with `yt rec stop` when the shot is in, and name the file.

Agents don't open the owner's own browser for a recording. The project launcher's clean app window is the window to record.
