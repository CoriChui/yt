# Footage archive: yt archive

Owner, 2026-11-30: "send message to video editing session to include these footage clean up feature with all necessary information". 2026-12-01: "we will have a lot of projects, go from this perspective", then "Do as the other session did", then on the first draft "Recordings are uploaded and removed from the disk" and, about naming unclear folders, "it should find it by itself".

## What and why

Video output folders fill the disk. One video's folder is 138 GB today, 52 GB is free. A shipped video needs about 12 GB of its folder. The rest can be made again. The gta6 folder was archived by hand on 2026-11-29. This makes that the same safe command for every video.

Not a goal: cleaning a video that is still being made, or the shared libraries (music, sfx, memes). No scheduled runs. Nothing here is published.

## Policy, as done for gta6

Goes to the bucket:
- the finals: `export/*-final.mp4` and every `shorts/<name>/export/<name>.mp4`
- every file a Resolve timeline uses: the `src` paths of `cut.fcpxml` and `shorts/*/cut.fcpxml`, URL-decoded, also when the file is in the video's repo folder
- `cut.fcpxml`, `resolve-report.txt` (root and per Short), `resolve-readback/now.drp`
- recordings that can't be made again

Stays on disk: what the owner still works on (a list of paths, or a Short by name).

Uploaded, checked by hash, then removed from the disk: recordings, and everything else that can't be shown to be rebuildable.

Deleted with no upload: what the tool can show is rebuildable. The video's own repo folder is never touched.

## How it tells them apart

Nobody names folders. A file is taken as irreplaceable unless one of these says it can be made again:
- it has the exact name the preview or the caption renderer gives its pieces (preview parts named by a 16-digit hash, the joined preview, the music and effect beds, the caption overlay), and no list, no timeline and no earlier push has it
- it is in installed packages (`node_modules`). A link there is unlinked, never followed

The first build also took whole tool folders (`build`, `silent`, `retimed`) and frame sequences with a film beside them as rebuildable. The review showed both lose files: hand-made clips sit in those folders, and a film with the same count and three matching pictures can still be another one. Both are uploads now.

Measured on three folders (2026-12-01): the encoder tag is the same on recordings and renders, so it decides nothing. Recordings and the results of real runs sit in `run`, `races`, `replays` and `capture`, and one capture folder is 105,000 frames with no film. A wrong guess costs storage. It never loses a file.

`plan` prints the label and the reason for each folder, so a wrong one can be seen before anything moves. The owner can still say `--keep`. Nothing can be called rebuildable by hand, since any agent could pass the flag.

## Commands

- `yt archive plan`: a dry run. Prints upload, keep and delete, with counts and sizes, and the monthly cost. Names each Short whose cut or motion list points at a file that would go, since it could still be edited in Resolve but not rendered again. Writes the plan to a file with a hash.
- `yt archive push [--replace <path>]`: uploads what the plan lists, then checks every file by hash. It refuses a name that holds something else in the bucket; `--replace` sets that one aside there first.
- `yt archive clean --yes "<owner's words>"`: deletes what the plan lists.
- `yt archive status [--all]`: size on disk, in the bucket, and what can be freed, for this video or every one.
- `yt archive restore [--short <name>] [--outside <path>]`: downloads to the original paths. Retries on a dropped connection, skips files already there with the same hash, and never overwrites a different file. Outside the output folder it writes only what the plan here knows or `--outside` names, and never a hidden or key-like file.

`--keep <path>` and `--keep-short <name>` add to what stays. They are stored in the video's `video.json` (`archive`).

## Safety

`clean` refuses when any of these holds:
- the video isn't shipped (no ship record), unless the owner says so for this video
- a recording, a render or a build is running, or a program has a file in the folder open
- a file planned for the bucket isn't there with the same hash, checked right then
- the plan is older than any file in the folder, or its hash doesn't match
- a keep path is missing, or the keep count isn't what the plan says
- the manifest does not hold a file as it is here
- a file changed after its hash was checked
- the output folder is a shared one, or another video uses it
- a file to delete is outside the output folder or is a link (not in `node_modules`), or is neither rebuildable nor in the bucket with the same hash

It deletes from a list of paths in the plan, one by one, never with a pattern or a shell pipe. (A pipe of `find`, `grep` and `xargs` deleted 6 of 7 keep files by hand. They came back from the bucket.) After it, every keep path is checked again. The owner's words and the totals go in the scratchpad.

Hidden files and files that look like keys are never uploaded, and the plan names them.

## Storage

The bucket is the existing one, with infrequent access as its default class (no upload sets a class), with rclone doing the transfer. Object keys are the path relative to the home folder, so a restore puts each file back where Resolve looks for it. Each archive also holds a manifest: paths, sizes, hashes, the video repo's commit.

The key is read from the Keychain at run time and passed only to the rclone child process. The endpoint is read from a file in the user's config folder. Neither is in this repo. The tests use a fake rclone, so no test reaches the network.

Network and hash work runs at utility priority, never while recording.

## Approaches

1. The tool above. Picked: the owner asked for the hand-run steps, as a tool.
2. A label for each file by how it was made, caches trimmed while a video is made, archive on its own after shipping. Offered, set aside: "Do as the other session did".
3. A how-to with the commands to paste. Set aside: the hand run is how files were lost.

## For the builder

Where the list comes from each time (fcpxml reader, folder table), the plan file's shape, and the wording. TDD with a fake bucket, including the 7-file keep case. Tool code in `tools/archive/`, a how-to in `docs/how-to/archive-a-video.md`.

## My calls

- The shared rule "never delete raw recordings" gets one exception: `yt archive clean`, for a recording that is in the bucket with the same hash, on the owner's words for that video. An agent still never deletes one by hand.
- Unsure means upload.
- The other session's manual clean of gta6 is not redone.
- `status --all` is read only and the nearest thing here to "many projects".
