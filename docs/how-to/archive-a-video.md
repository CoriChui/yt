# Archive a shipped video

A finished video's output folder can be over 100 GB. `yt archive` uploads what can't be made again to a private storage bucket, checks it there, and takes it off the disk together with what the tools can make again. The video's repo folder is never touched.

Set the bucket up once. The key is a Keychain item named `r2-video-archive` (the access key id is its account, the secret its password), and the address goes in `~/.config/yt/archive.json`:

```
{ "endpoint": "https://<account>.r2.cloudflarestorage.com", "bucket": "<name>" }
```

It also needs `rclone` (`brew install rclone`).

## The steps

```
yt archive plan [--finals]             what would go where. Nothing moves.
yt archive push [--replace <path>]     uploads, then checks every file by hash
yt archive clean --yes "<your words>"  removes what the plan lists
yt archive restore [--short <name>] [--outside <path>]   brings files back to where they were
yt archive status [--all]              on disk, in the bucket, what can be freed
```

`push` and `clean` on a video need your yes for that video. `clean` writes your words and the totals in the video's `scratchpad.md`.

Read the plan before you say yes. It lists each folder with what happens to it and why, what stays, what is left alone, and the Shorts whose lists point at files that would leave.

## What goes where

A file is uploaded before it leaves the disk unless one of these shows that it can be made again:

- it has the exact name the preview or the caption renderer gives its pieces (`preview/parts/<16 hex>.mov`, `joined.*`, the music and effect beds, `captions-overlay.mov`), and no list, no timeline and no earlier push has it
- it is in `node_modules` (a link there is unlinked, never followed)

Everything else is uploaded, frames, silent and retimed clips and the like included. So recordings are uploaded and removed. The finals, the timelines and every file a Resolve timeline uses are uploaded too. A wrong guess costs some storage. The monthly cost is at the infrequent access rate, so set that class as the bucket's default.

Hidden files and files that look like keys are never uploaded and never removed. The plan names them.

## Keep something on the disk

```
yt archive plan --keep run/hero-take.mp4 --keep-short vehicles
```

These are stored in `video.json` under `archive`. `--keep-short` keeps the Short's folder and everything its lists and timeline use. A kept file that can't be made again is uploaded all the same, as a copy.

## Finals only

The owner's default for a shipped video is to keep only the finals:

```
yt archive plan --finals
```

Kept on the disk and uploaded: everything in `export/`, `packaging/` and `measure/`, and in each Short's `export/`, `packaging/` and `reels/` (plus any `--keep` path). Everything else in the output folder is deleted with no upload: recordings, clips, previews, masters, drafts, caches and hidden files. Files that look like keys are still left alone. Nothing from outside the output folder is uploaded. The Resolve timelines can't be opened again after this, since their media is gone. The video folder itself (its lists, `measure/`, `scratchpad.md`) is never touched, so the 48 h and 7 d readings still work.

The setting is stored in `video.json` (`archive.finalsOnly`). `yt archive plan --everything` sets it back to the normal archive. `push` and `clean` work the same either way.

## Locked files

A file with the macOS locked flag (`uchg` or `schg`, shown by `ls -lO`) is never removed, in either mode. Someone locked it on purpose, often the owner's own voice takes, so the plan lists it under LOCKED and leaves it for the owner. Don't unlock it to get past this.

## When the bucket has an older version

`push` refuses when the bucket has something else under a file's name. If yours is the one to keep, `yt archive push --replace <path>` (once per file) uploads it. The older one is first copied to `archive/replaced/` in the bucket, and the manifest says where.

## When the plan refuses

No plan is made when the output folder is a shared one (music, sfx, memes), when another video folder uses it too, or when a list can't be read. A copy of the same video in a worktree doesn't count as another video.

## When clean refuses

Nothing is removed when the video has no ship record (`--unshipped "<your words>"` gets past that one), a recording, render or heavy job is running, a program has a file in the folder open, anything in the folder changed since the plan, a keep path is missing, or one upload isn't in the bucket and the manifest with the same hash at that moment. Each file is checked once more right before it goes, and the timelines go last. For a changed folder run `plan` and `push` again.

If it stops halfway it says at which file, and the rest is untouched.

## Bring it back

`restore` reads `archive/manifest.json` in the output folder, or the copy in the bucket when the folder is gone. It skips what is already there, checks every file by hash after, and never writes over a different file: it names that one and leaves it. A file outside the output folder (a song, a file in the repo) comes back only when the plan on this disk knows it or you name it with `--outside <path>`. Hidden and key-like files are never written. The project opens in Resolve again once the files are back, since the paths are the same.
