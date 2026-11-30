# Archive a shipped video

A finished video's output folder can be over 100 GB. `yt archive` uploads what can't be made again to a private storage bucket, checks it there, and takes it off the disk together with what the tools can make again. The video's repo folder is never touched.

Set the bucket up once. The key is a Keychain item named `r2-video-archive` (the access key id is its account, the secret its password), and the address goes in `~/.config/yt/archive.json`:

```
{ "endpoint": "https://<account>.r2.cloudflarestorage.com", "bucket": "<name>" }
```

It also needs `rclone` (`brew install rclone`).

## The steps

```
yt archive plan                        what would go where. Nothing moves.
yt archive push                        uploads, then checks every file by hash
yt archive clean --yes "<your words>"  removes what the plan lists
yt archive restore [--short <name>]    brings files back to where they were
yt archive status [--all]              on disk, in the bucket, what can be freed
```

`push` and `clean` on a video need your yes for that video. `clean` writes your words and the totals in the video's `scratchpad.md`.

Read the plan before you say yes. It lists each folder with what happens to it and why, what stays, what is left alone, and the Shorts whose lists point at files that would leave.

## What goes where

A file is uploaded before it leaves the disk unless one of these shows that it can be made again:

- it is media in a place a tool fills again (`preview`, `build`, `silent`, `retimed`, `storyboard`, drafts under `motion`), and no list or timeline names it
- it is in `node_modules`
- it is a numbered frame sequence with its finished film nearby: same frame count, same pictures, and the film is uploaded
- you named its folder with `--rebuildable`

So recordings are uploaded and removed. The finals, the timelines and every file a Resolve timeline uses are uploaded too. A wrong guess costs some storage.

Hidden files and files that look like keys are never uploaded and never removed. The plan names them.

## Keep something on the disk

```
yt archive plan --keep run/hero-take.mp4 --keep-short vehicles --rebuildable scratch-renders
```

These are stored in `video.json` under `archive`. `--keep-short` keeps the Short's folder and everything its lists and timeline use. A kept file that can't be made again is uploaded all the same, as a copy.

## When clean refuses

Nothing is removed when the video has no ship record (`--unshipped "<your words>"` gets past that one), a recording, render or heavy job is running, a program has a file in the folder open, anything in the folder changed since the plan, a keep path is missing, or one upload isn't in the bucket with the same hash at that moment. For a changed folder run `plan` and `push` again.

If it stops halfway it says at which file, and the rest is untouched.

## Bring it back

`restore` reads `archive/manifest.json` in the output folder, or the copy in the bucket when the folder is gone. It skips what is already there, checks every file by hash after, and never writes over a different file: it names that one and leaves it. The project opens in Resolve again once the files are back, since the paths are the same.
