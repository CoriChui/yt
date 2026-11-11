# Import into Resolve

Resolve takes the clips from an FCPXML but drops their names, the markers, and any gap at the end of the timeline. So the import goes through a small menu script that adds a marker for every beat. `yt build --resolve` clicks it for you. This page is for doing it by hand, and for when it does not work.

## Once per machine

```
yt cut install-resolve
```

It copies the script `yt_import` (`tools/roughcut/resolve/yt_import.lua`) into Resolve's script folder, the App Store build's sandbox when that is the one installed. Restart Resolve once. If a Scripts menu exists without the script in it, the build says to install it.

## Every round

`yt cut timeline` writes the FCPXML into `<output>/` and the hand-off `next-import.lua` into `paths.outputBase` (for example `~/Movies/yt/`). It checks the FCPXML against Apple's FCPXML 1.9 DTD first. Then in Resolve: Workspace > Scripts > `yt_import`.

The script imports the timeline into the video's own Resolve project (`resolve.project` in config, `yt` by default). If another project is open it is saved first. The timeline name carries the date and time. It adds a marker at the start of every beat: red for a placeholder, blue for a clip, named from the scene and label, with the beat's `note`. It writes a report of the project, the timeline, the frame count, the clips, the offline clips and the markers added. `yt build` reads that report. A round fails if any clip is offline.

Stop playback first. Resolve holds its menu while it plays. If Resolve is closed, playing, or the terminal has no Accessibility permission, `yt build --resolve` prints the FCPXML path and the steps, and says plainly that Resolve does not have the new timeline yet.

The free edition of Resolve does not take scripts from outside, which is why this runs from its own menu. File > Import > Timeline also works by hand, without the markers.

## Where files must be

The App Store build of Resolve is sandboxed and reads only the Movies folder by itself. Keep `paths.outputBase` there. `yt cut timeline` says so when its output is outside `~/Movies`.

## Which file is imported

Only the video's main cut, `cut.json`, writes `next-import.lua`. Any other list writes `next-import-<list name>.lua`, and `yt build --resolve` refuses it. See [cut-stamps.md](../explanation/cut-stamps.md).

After an import, read the report Resolve wrote. A warning from the QA step that talks about the import (the `markers` rule) can come from the import before.
