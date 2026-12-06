# Import into Resolve

Resolve takes the clips from an FCPXML but drops their names, the markers, and any gap at the end of the timeline. So the import goes through a small menu script that adds a marker for every beat. `yt build --resolve` clicks it for you. This page is for doing it by hand, and for when it does not work.

## Once per machine

```
yt cut install-resolve
```

It copies the script `yt_import` (`tools/roughcut/resolve/yt_import.lua`) into Resolve's script folder, the App Store build's sandbox when that is the one installed. Restart Resolve once. If a Scripts menu exists without the script in it, the build says to install it.

The copy in Resolve's folder only changes when you run that command again. `yt doctor` compares it with the foundation's `yt_import.lua` by hash (the hand-off path line is put back first) and warns `resolve script` when they differ or the copy is missing. `yt build --resolve` adds the same note after an import. Either way: run `yt cut install-resolve`, then restart Resolve once.

## Every round

`yt cut timeline` writes the FCPXML into `<output>/` and the hand-off `next-import.lua` into `paths.outputBase` (for example `~/Movies/yt/`). It checks the FCPXML against Apple's FCPXML 1.9 DTD first. Then in Resolve: Workspace > Scripts > `yt_import`.

`yt build --resolve` gets Resolve ready itself:

- Resolve closed: it opens the installed app (`open -a "DaVinci Resolve"`, the App Store build too) and waits for the Workspace menu, up to `resolve.launchWaitSec` (90 s).
- Playing: it clicks Playback > Stop first. Resolve's script API has no stop call, so this is a menu click. A Resolve whose menu has no such item is left as it is, and then Resolve's menu may stay held; stop playback by hand.
- Another project open, or none: the script saves the open project, then loads the video's own project (`resolve.project` in config, the video's slug by default). It never closes, deletes or edits the other project beyond that save. If the save fails, it stops and changes nothing.
- The video's project does not exist: the import refuses and says so. With `"resolve": { "createProject": true }` in `video.json` it creates the project instead. The default is off.
- A final build (`yt build --final --resolve`): the import also adds the render job to Resolve's render queue, without starting it, and the master preset is applied or reported (see [check the export](check-the-final-mix.md)). A draft queues nothing.
- A dialog or sheet open in Resolve: it refuses before any click and says to close it, then run again. A menu click waits while a dialog is open and would fire once it closes, so nothing is clicked and nothing is queued. A click that gets no report in time is stopped for the same reason.

The timeline name carries the date and time. When the project already has a timeline of that name (two imports in the same minute), the script adds the seconds (`... 14:05` becomes `... 14:05:37`, and `-2` on the rare chance that is taken too) instead of refusing. The report says `renamed_from=<name>`, and `yt build` names the new timeline in its last line. It adds a marker at the start of every beat: red for a placeholder, blue for a clip, named from the scene and label, with the beat's `note`. It writes a report of the project (and `switched_from=<name>` when it changed projects), the timeline, the frame count, the clips, the offline clips and the markers added. `yt build` reads that report. A round fails if any clip is offline.

The terminal still needs Accessibility permission (System Settings > Privacy & Security > Accessibility). Without it, or when Resolve never shows its menu in time, `yt build --resolve` prints the FCPXML path and the steps, and says plainly that Resolve does not have the new timeline yet.

Music comes in as one clip per music cue, named `Music <from>-<to> <title>`, on the music lane (a second music lane for a cue that overlaps the one before it). `audio.music.resolveVolume` sets how the level gets there. `baked`, the default, gives each cue its own file with the duck rendered in, so the duck can't be edited in Resolve and a trim has no handles. `keyframes` points the clip at the whole track with the duck as volume keyframes, and is used only after `yt cut probe-music` passed on this Resolve. A music clip you move in Resolve keeps its own duck, which then no longer matches the voice: put the change back through the studio. See [pick-music.md](pick-music.md#in-resolve) and [add-music.md](add-music.md#music-in-resolve).

The free edition of Resolve does not take scripts from outside, which is why this runs from its own menu. File > Import > Timeline also works by hand, without the markers.

## The clip's own sound under the voice

The artifact's own sound plays low under the voice, in Resolve the same as in the preview. For every clip beat the voice reaches, `yt cut timeline` renders the beat's sound once with the music's duck curve (12 dB down, `audio.duckDb`, with the music's lead, attack and release) to `<output>/build/clip-sound/<file>-<hash>.wav`. The picture clip then plays a copy with no sound, and the baked file sits under it on its own track, named `Clip sound beat N`, starting at the beat's start. The build prints one line, `clip sound: 14 beats ducked under the voice (baked, -12 dB)`. Code: `tools/roughcut/lib/clip-sound.mjs`.

A beat with its own `gain`, `fadeIn` or `fadeOut` (docs/reference/cut-list.md) is baked the same way with that level, even when there is no voice or `audio.clipSound.enabled` is false. A Short's render is silent, so an unmuted `ownSound` beat of a Short gets its own file's sound baked under it.

A beat the voice never reaches keeps its own sound as before. So do muted beats, `ownSound` beats, meme beats (they already sit under the voice by their own rule) and clips with no sound.

The clip sound is its own clip, so trimming the picture does not trim it. Trim it with the clip, or change the cut list and rebuild: a rebuild lays it out again. It moves with its clip when you move the clip. `audio.clipSound.enabled: false` in video.json turns this off and gives the old timeline, with the clip's sound at full level under the voice.

## Terminal recordings in the 06 look

Terminal recordings show navy-tinted dark greys (like #1e1e2e) where the 06 stage is neutral (about #1a1a1a). A LUT makes them match. It is off by default. To turn it on for a video, set `"resolve": { "lut": { "terminals": true } }` in `video.json` and name the terminal recordings in the cut list, `"terminals": ["A", "C"]` (media keys).

Then run `yt cut install-resolve` once: it writes the LUT as `yt/06-neutral-terminals.cube` into Resolve's LUT folder (the App Store build's own, when that is the one installed). A file already there that differs from it is taken as yours and kept; the install says so in one line. Delete it to get the default back. The import sets it on the clips of those recordings only, after retimes, focus renders and silent copies, and reports `lut_graded=<set> of <clips>`. When Resolve refuses one, `yt build` prints a reminder: set the LUT by hand on the Color page (right-click the clip's node, LUT, `yt`). Only near-neutral darks with a small blue cast move. Saturated blues, greens, reds and every brighter colour stay as they are. The maths is `tools/roughcut/lib/lut.mjs`, ported from ep1's `make-lut.py`.

## Where files must be

The App Store build of Resolve is sandboxed and reads only the Movies folder by itself. Keep `paths.outputBase` there. `yt cut timeline` says so when its output is outside `~/Movies`.

## Which file is imported

Only the video's main cut, `cut.json`, writes `next-import.lua`. Any other list writes `next-import-<list name>.lua`, and `yt build --resolve` refuses it. See [cut-stamps.md](../explanation/cut-stamps.md).

A Short (`shorts/<name>/cut.json`) writes `next-import-short-<name>.lua`. `yt build shorts/<name>/cut.json --resolve` imports it without touching `next-import.lua`: it copies the Short's file to `next-import-once.lua` just before the click and removes it right after. The one exception is a click that got no report in time: then the once file stays, so a late run in Resolve still imports the Short and not the long cut, and the build says "Resolve did not answer in time; the Short import may still run. Check the timelines before pruning." The menu script imports `next-import-once.lua` first when it is there, deletes it, and only otherwise reads `next-import.lua`. A long-video build removes a leftover once file before its own click. See [make-shorts.md](make-shorts.md).

This needs the menu script that knows the once file. After updating the foundation, run `yt cut install-resolve` once and restart Resolve. Until then the build refuses a Short import and says so.

The report has the timeline's `width` and `height`. A timeline that took the project's size instead of the cut's (a 9:16 Short in a 16:9 project) gets its own custom size from the import, and the report says `size_set=yes`. The build fails the import when the final size is still not the cut's. A report from an older script with no size line is not judged.

After an import, read the report Resolve wrote. A warning from the QA step that talks about the import (the `markers` rule) can come from the import before.

## Clean up old timelines

Every build adds a timeline named `<cut name> <date> <time>` (with `draft ` before the date for a draft build, and the seconds when the minute's name was taken), and its clips stay in the Media Pool. After a few rounds the project is full of them. This removes the old ones:

```
yt cut prune-resolve            # a dry run: lists what it would delete, changes nothing
yt cut prune-resolve --apply    # deletes exactly what the dry run listed
```

Run the dry run first and read the list. Resolve is opened, playback stopped and the project loaded as for an import.

- The newest `resolve.prune.keepNewest` timelines stay (3 by default), and `--keep N` overrides it for one run. The count is per name prefix, the name without its stamp and without `draft`: `booth-retime-pvc` and a preview `booth-retime-pvp` each keep their own newest N. A Short's timelines (`<long cut name> short <name> <date> <time>`, even after its folder is gone) are their own list too, so Short builds never push the long video's timelines out. With more than one list in the project, the plan tags each row with its list. The timeline that is open always stays.
- Only timelines whose name ends in a build stamp are candidates (`resolve.prune.pattern`). A timeline you made by hand is never touched, and its clips count as in use.
- A Media Pool clip is dropped only when no timeline that stays uses it. Clips under the `paths.raw` folders (raw, casts, voice) are never dropped, and neither are pool items with no file (generators, titles).
- The files on disk are not deleted. Clips leave the Media Pool only. The plan does list the old per-build clip folders (see below) that no kept timeline uses; they go only with `--apply --delete-old-clip-folders`.
- It works on the project named by `resolve.project` (the video's slug by default). With another project open it saves that one and loads the video's, as the import does, and never changes the other project. A missing project is refused unless `resolve.createProject` is true.

### Prune after every import

`resolve.prune.afterImport` (default `false`) makes `yt build --resolve` run the same prune with `--apply` right after a clean import, keeping `resolve.prune.keepNewest` per name prefix. It is off by default because it deletes from the owner's Resolve project; turn it on in the video's `video.json` when you want the project to hold only the newest timelines. If the prune fails, the import still counts, and the build output says to run `yt cut prune-resolve`. It never deletes files on disk.

## Clip folders per build

A build links the voice and the captions overlay into a folder of its own, `clips-<MMDD-HHMM>` next to the source file, stamped like the timeline name. Older folders are never touched, so an older timeline in Resolve keeps its clips after a new build. (The cue, music, clip sound, slate and speed-change files already carry a content hash in their names and are never deleted.) Two builds in the same minute share a folder, but a file with other content has another name, so nothing is overwritten.

These folders pile up. `yt cut prune-resolve` lists the ones no kept timeline uses. To remove them, run `yt cut prune-resolve --apply --delete-old-clip-folders`: only those listed folders are deleted, after Resolve dropped the old timelines.

## If the import times out

The build says `the import timed out: no report from the import script within N s`. Resolve is almost always playing back or has a dialog open. Stop playback, close the dialog, run again. The click is stopped when the time runs out, so nothing stays queued, except a Short's once file (see above). `resolve.waitSec` sets the wait.

How it works: the Lua script `tools/roughcut/resolve/prune.lua` only reads Resolve and lists its timelines and clips. The plan is made in `tools/roughcut/lib/prune.mjs`. With `--apply` the script runs again and deletes the timelines and clips the plan named, by id. It runs through the same menu script as the import, so run `yt cut install-resolve` once and restart Resolve after you update the foundation. The copy in Resolve's script folder only changes when you run that command, so an older copy keeps the old behaviour until then.

## Pin the Resolve version

`resolve.maxTestedMajor` makes `yt doctor` warn on a newer major version. `resolve.pinnedVersion` (for example `"20.2"`, or `"20.2.2"`) is stricter: doctor warns on any other version. It is empty until you set it.

To check that scripting still works on the installed version:

```
yt doctor --resolve-smoke
```

It makes a one-second black clip, imports it into a throwaway project named `yt-smoke` through the menu script, and checks the report: the Lua script ran, one clip came in, and the version matches the pin if there is one. It only runs when you ask for it, and never in `npm test`. Open the `yt-smoke` project in Resolve first (create it once in File > Project Manager). The check runs only when that project is the open one. With another project open, or none, it refuses, names both projects and changes nothing. It never saves or switches projects. Delete the `yt-smoke` project when you are done.
