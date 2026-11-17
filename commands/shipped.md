---
name: shipped
description: Link a scout pitch to the upload it became, so the planned packaging shows next to the shipped one, and start the 48 h and 7 d measure clock.
argument-hint: <video-id-or-link> (or <pitch-id> <video-id-or-link> outside a video folder)
disable-model-invocation: true
---

# Link the upload

Arguments: $ARGUMENTS

In a video folder, run `yt shipped <video id or link>`. It links the folder's pitch through the scout, writes `measure/shipped.json`, and prints when the 48 h and 7 d readings are due and its undo. Show the output.

Outside a video folder, run (with the channel of the pitch as `<id>`, asked from the owner if unknown) `yt scout --channel <id> shipped <pitch-id> <video id or link>` and show the output.

Only the owner says a video is out; never guess the video id.
