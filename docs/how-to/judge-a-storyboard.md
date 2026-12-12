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

## Read the timeline

The top of the storyboard page is a timeline of the whole cut, drawn before the cards (`tools/storyboard/lib/timeline-html.mjs`). Its times and counts are the ones `yt cut story` and `yt cut lint` print, and every time on it is a timeline time. The lanes, top to bottom:

- Time: a ruler with a tick every 10 s (every 30 s or 60 s on a long cut), and a marker at every beat a `yt cut story` finding names.
- Scenes: one band per scene, in order. A scene that comes back later is a new band.
- Beats: one block per beat, as wide as the beat is long. A block never gets narrower than `storyboard.timeline.minBlockPx` (default 6 pixels), so a very short beat can still be clicked. The lanes then widen and scroll, and everything stays lined up. Peaks are marked.
- Voice: where each voice line starts and how long it runs. The lane's heading says where the timing comes from: estimated (words and the temporary voice's speed, which is a guess), or measured (a recording or a draft voice). A line that runs past its beat shows how far.
- Picture share: what each beat shows, from its `shows` tag. A meme beat has its own colour. An untagged beat is grey.
- Decisions: the beats that carry a decision, read from the Decisions list in `scratchpad.md`. The lane is left out when there is no scratchpad or it has no Decisions list. A decision that is on no beat and in no cut is listed under the numbers (the same check as `yt cut coverage`).

The header line under the title counts the beats by picture: "12 final, 6 stand-in, 18 card". Under it is the approval line (approved, no longer matching with the changed beats by timeline time, or not approved yet), read from `storyboard/approvals.jsonl` as of when the page was made. It does not change while the page is open: run `yt storyboard` again to refresh it.

Click a beat to open its side panel: its details, the text of its decisions, the beat's hash, its status and why, and verify's status when `yt cut verify` has run, with the frame when there is one. A verify row counts for a beat only when its number, label and source all match. Left and right arrows go to the previous and next beat. Space plays and pauses when the page has a draft video.

The draft video sits under the header, with a time readout (a timeline time) and the name of the beat that is playing. Make it with `yt storyboard --draft`: the whole cut at draft size, the best picture each beat has, and a temporary computer voice (draft voice). A plain `yt storyboard` never makes one; it only shows the last one while it still matches. While it plays, the red line moves along every lane and the selected beat follows the video. Click a beat or press an arrow key and the video jumps to the start of that beat. The Voice lane says "draft voice, measured" only when the draft is current and has a voice. A draft made without one (no `say`, or `say` failed) keeps the estimate, and the lane's heading says why. Anything the draft noted (no voice, a picture that was gone) is one line under the video.

The draft voice is macOS `say` by default. To hear the booth's guide voice instead (Kokoro through mlx-audio, the same one `yt voice booth` uses for guide readings), set `preview.voice.engine` to `"guide"` in video.json. The voice is `preview.voice.guideVoice` (default `am_liam`) and the Python is `voice.booth.guidePython`. Before reading, the guide checks the clone word file hashes and refreshes `voice.guide.matchClone` when they change. With a match, it stays at clone speed and reports a long line as an overrun. Without a match or clone timings, it speeds a line up (up to 1.3 times) to fit the time its beat has after the lead. Both modes trim the silence at the ends. Readings are cached per line by voice, text, slot, speed, fitting mode and pronunciations, so a new speed reads the lines again. Use `yt voice guide match` to see the measurement, or `yt voice guide match --write` to save it. See [Mix the guide voice](mix-the-guide-voice.md) for the rate calculation and calibration cache. A line with `voiceSpan` gets the time of every beat it runs over. Lines are placed the way `yt voice guide` places them (`tools/voice/lib/guide-place.mjs`): at the beat's start plus its lead, and never earlier than 0.2 s after the line before ends, so two lines never talk over each other. A line that still ends after its time (its beat, or the last beat of its span) is one note under the video, with how far it runs over. When the guide Python is missing, the draft uses `say` and says so in one note under the video; `yt doctor` says how to install the guide voice.

When the draft is out of date (the cut changed since, or the video is a different length from the cut), the video is gone, or its file cannot be read, the page shows one line with the reason and the command, and play stays off. The lanes, clicks and arrow keys still work.

If the timeline cannot be built, `yt storyboard` prints one line, leaves it out and still writes the cards. A cut list the reader rejects stops the command and points at `yt cut lint`. A broken `motion.json` or `report.json` is named on stderr and left out; a scratchpad without a Decisions list or an approval file that cannot be read is one line too, and the page is still made.

## Early renders and stand-ins

Some scenes do not depend on a recording: a diagram, a title card, a chart of numbers that already exist. Render those early, so the owner judges the real picture and the final reuses the render.

1. Add the scene as a shot in `motion.json` and name its beat. Leave the beat a placeholder if nothing is filmed yet.
2. Render only that shot: `yt motion render <motion.json> --only <name>` (check `yt rec status` first, and add `--still` for a quick look). The render is kept while its props, its scene code and the look do not change, so the final build reuses it.
3. Run `yt storyboard`. The beat shows the real render, marked "real render, not wired into the cut yet" while it is still a placeholder.

A scene that does need a recording (a screen that has not been filmed) can have a stand-in: a `StandIn` shot, or any shot with `"standin": true` (true or false, nothing else; `yt cut lint` refuses `"true"` or `1`). A `StandIn` shot is a stand-in whatever its flag says. It is drawn, says "STAND-IN, illustration" in its heading and never points at footage. The page marks it "stand-in". One shot per beat.

A footage beat can be a stand-in too: a scripted run where the owner's own is planned, a clip of the wrong build, a clip with no sound. Give the beat `standin` with the reason. The storyboard then counts it as a stand-in and shows why, instead of "real footage". A draft for the owner has every shot either real or marked with its reason.

A new shot that is not drawn yet (a scenario's `reuse: NEW`) has no picture of its own, and the clip its beat points at is some other shot's, or nothing. Start its `standin` reason with "new" (`"standin": "new shot not built yet"`) and the storyboard draws the tile itself instead of taking a frame (`tools/storyboard/lib/standin-tile.mjs`). A stand-in whose clip is missing gets the same tile. The tile is 1280x720:
- the beat's plate, dimmed: the image the note names ("F-DESK over office@4x.png"), found by that path, by a backticked path with that file name in the scenario (`video.json` `scenario`, else `scenario.md`), or in the video folder, its `art/plates` or `plates`; with none named, the plate on the scenario line that lists the shot's framing (the label's second word, "F-DESK"); with none found, a plain dark ground;
- a red bar, "NEW SHOT, NOT DRAWN YET", with the shot id and the framing from the label;
- the note's `Purpose:` part, and up to three words on screen from its `Text:` part (a quoted string with the word in capitals before it, `BOSS "Interview time!"`).

The tile is cached in `<output>/storyboard/standins/` by what it shows, the page marks it "new shot, stand-in tile" and counts it as a stand-in, and `yt storyboard --draft` plays it for the beat's length. A stand-in reason that does not start with "new" ("built clip shown, planned change not built yet") keeps the clip's frame, since that picture is close to the plan.

A beat whose clip is a picture (a plate PNG or JPG) shows that picture, whatever its `in` says.

A stand-in is replaced, not kept. When the real scene exists, change the shot to it and remove the flag. A stand-in never reaches a final: `yt cut qa --final` and `yt build --final` refuse a cut where a stand-in (a `StandIn` shot, or a shot with `"standin": true`) draws a beat, or a placeholder is still in it, with the rule `standin-in-final`. No waiver covers it, not by name and not by the family name `standin`. Only a final refuses it. A build without `--final` may take a stand-in to Resolve: a placeholder beat plays its slate, but a `graphic` beat drawn by a `StandIn` shot or a `standin` shot plays that render in the preview and the FCPXML, like any working cut.

## The owner's verdict

- `yt storyboard approve --words "<the owner's words>"` records the owner's yes for the cut as it is now, in `storyboard/approvals.jsonl` in the video folder (tracked). It prints its undo. It refuses when the storyboard on disk was made for another version of the cut (make it with `yt storyboard` and show it first), and when the cut list has problems or no beats.
- `yt storyboard approve --clear` voids the newest approval. It works even when the cut list is broken.
- `yt storyboard status` says approved, not yet, or no longer matching, and then names the beats that changed by timeline time. On a cut list with problems it says so and points at `yt cut lint`.

What counts is what the viewer sees and hears, read the way the cut list reads it (`"in": 4` and `"in": "0:04"` are the same): the recording's path and the span taken from it (a pad counts when it moves the start), speed, mute, push-in, graphic or footage, the voice line, a placeholder's length and the text its slate draws (scene, label, note), the props of the motion shot that draws the beat, and the music. Renaming a footage beat, moving its note or reformatting the file keeps the approval. A recording re-encoded in place under the same path does not count (`tools/roughcut/lib/cut-hash.mjs`).

`yt build` notes a missing or stale approval and goes on. `yt build --final` refuses it.
