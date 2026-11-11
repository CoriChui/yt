# Which cut list a file was made from

A preview, an import file and a QA report are made from one cut list. If the cut list changes after, they show something that is no longer the cut. The stamp is how the tools tell.

## What the stamp is

`tools/roughcut/lib/cut-hash.mjs` makes a fingerprint of what the viewer sees and hears. Per beat it takes the recording and the span used, speed, mute, the push-in, graphic or footage, the voice line and `voiceAt`. A beat with a motion shot counts that shot's composition and props. A placeholder counts its length and the text of its slate. The music counts once for the whole cut. Labels and notes of footage beats, scene names and formatting are left out, so renaming a label does not make anything stale.

The recording counts by its path only. Re-encoding the same file in place does not change the stamp.

## Where it goes

- `yt cut preview` writes `<preview>.cut-stamp.json` beside the preview.
- `yt cut timeline` writes it into the Resolve import file as `cutHash`.
- The QA report carries it.
- `yt cut beat` writes one beside each contact sheet and still.

`tools/roughcut/lib/stamp.mjs` has `cutStampOf`, `writeStamp` and `checkStamp` for any tool that makes its own previews.

## What refuses a stale file

- `yt cut qa` fails the gate on a preview with another stamp or none (`stale-preview`).
- `yt build --resolve` will not click in an import file whose stamp is not the cut list's now.

The fix is always to run the build again.

## Two more rules from the same idea

Only the video's main cut, `cut.json`, writes `next-import.lua`. Any other list (an options cut, a test cut) writes `next-import-<list name>.lua`, and `yt build --resolve` refuses it. To import such a list on purpose, copy its file over `next-import.lua` yourself.

A preview is also stale for the gate when it is older than the recording or `<output>/audio/retime.json`, so the loudness check always hears the voice.
