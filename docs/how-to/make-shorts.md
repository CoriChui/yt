# Make a Short

A Short is a vertical cut of one moment from the long video. It is a normal cut list (see [the cut list reference](../reference/cut-list.md)) that sits in its own folder and builds next to the long video without touching any of its files.

## Where it lives

```
<video folder>/shorts/<name>/cut.json
```

The folder name is lowercase letters, digits and dashes, up to 40 characters (`fast-fail`, `first-win-2`). Any other name, with capitals, spaces or dots, is refused before anything is written. Rename the folder.

The list is 1080x1920 at 30 fps (`shorts.size` and `shorts.fps` in config). Its media keys point at the same recordings as the long cut and resolve against the video folder, exactly like the long cut's.

## Where its files go

Everything a build writes for a Short lands in `<output>/shorts/<name>/`: the preview, the FCPXML, the QA report, the voice timing, the verify and focus work, the storyboard and the export record. Its import file is `next-import-short-<name>.lua` in `paths.outputBase`. It never writes `next-import.lua`, so the long video's import stays as it was.

Its own files sit in its folder, next to its `cut.json`:

- `voice.wav`, its reading. Until that file exists a Short has no voice at all; it never borrows the long video's.
- `captions.srt`, `voice-changes.json`, `voice-approved.json`.
- `motion.json`, if it has designed shots. The long video's `motion.json` is never read for a Short.
- `paper-edit.md`, written by `yt cut paper` and `yt storyboard`.
- `storyboard/approvals.jsonl`, the owner's yes for this Short's storyboard. Approving a Short leaves the long video's approval live, and the other way round. `yt build --final` needs the Short's own approval. `yt storyboard approve --clear shorts/<name>/cut.json` clears the Short's; without a list it clears the long video's.

The story check uses the Shorts thresholds from config (`shorts.story.thresholds`): the artifact on screen by 2 s, at least one peak, ending on the artifact, no end card, 15 to 40 seconds long. A Short does not need a goal beat.

## Commands

Run these in the video folder (or inside the Short's folder with `cut.json`):

```
yt cut lint shorts/<name>/cut.json
yt build shorts/<name>/cut.json
yt build shorts/<name>/cut.json --resolve
```

`--resolve` imports the Short into the video's own Resolve project as a 1080x1920 timeline named `<long cut name> short <name> <date> <time>`, so it sorts next to the long video's timelines. It goes through a one-time import file and never touches the long video's `next-import.lua` (see [import-into-resolve.md](import-into-resolve.md#which-file-is-imported)). Run `yt cut install-resolve` once and restart Resolve before the first Short import.

`yt cut coverage` on a Short prints one line and passes. The owner's decisions in `scratchpad.md` belong to the long video and are covered by the long cut (`cut.json`), so a Short has nothing to map them to.

## Not here yet

`yt voice` (the booth, approve, claims, clone) works on the long cut only and refuses a Short's list for now, so a Short never writes its lines into the long video's booth state or approvals.


Picking the moments, testing a Short's hook, reframing the 16:9 picture into the 9:16 frame, burned-in captions, the export and the packaging come in later steps. Until the reframe exists, a footage beat shows the whole 16:9 picture with bars in the vertical frame, and lint says so for each one.
