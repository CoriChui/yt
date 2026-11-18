---
name: verdict
description: Record the owner's verdict on a scout pitch (taken, skipped or liked) with their reason.
argument-hint: <pitch-id> <taken|skipped|liked> "<reason>"
disable-model-invocation: true
---

# Record a verdict

Arguments: $ARGUMENTS

Run `yt scout --channel <id> verdict <pitch-id> <taken|skipped|liked> "<reason>"`. `<id>` is the channel the pitch belongs to (`yt channel` in a video folder, else ask the owner), because the pitch lives in that channel's scout data. The pitch id can be its first 8 characters. The reason is the owner's own words; it steers the next scout round, so ask for it if it is missing. Show the command's output.
