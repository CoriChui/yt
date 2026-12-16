# What a ripple update of beat lengths could do through the Resolve API

Written from the scripting README on this Mac (`/Applications/DaVinci Resolve.app/Contents/Resources/Developer/Scripting/README.txt`). Nothing here was run against Resolve. Treat every "could" as a probe to run first, not a fact.

## What the in-place patch does today

`tools/roughcut/lib/resolve-patch.mjs` swaps the media of a media-pool item (`MediaPoolItem:ReplaceClip`). The timeline clip keeps its place, in point and length. A build matches clips by content id (size plus a hash of the bytes; files over 64 MB are sampled at 32 spots plus head and tail), so the same file in another `clips-MMDD-HHMM` folder counts as unchanged, and a same-length swap patches in place. The state file records the path Resolve really holds, so the next swap names the right old file.

## What a length change needs

When one beat gets longer or shorter, every clip after it moves, on the video track, the voice, music, clip sound, cues and the caption overlay. A ripple update has to move them all by the same number of frames and resize the one beat.

## What the API offers

- `Timeline:DeleteClips([timelineItems], ripple)`. The second argument makes it a ripple delete. This is the one documented ripple call. It closes the gap on the tracks the items sit on. Whether it ripples the other tracks too (the audio lanes) is not written down.
- `MediaPool:AppendToTimeline([{mediaPoolItem, startFrame, endFrame, trackIndex, mediaType, recordFrame}])`. A clip info can carry `recordFrame`, so a clip can be put at a chosen timeline frame, with its own in and out frames. It is an append, not an insert: it does not push later clips right. Whether it refuses or overwrites when the spot is taken is not written down.
- `TimelineItem:GetStart`, `GetEnd`, `GetDuration`, `GetLeftOffset`, `GetRightOffset`. Read only. They tell where a clip is and how far it can be extended.
- `Timeline:SetClipsLinked`, `GetLinkedItems`, `TimelineItem:SetClipEnabled`, `AddTrack`, `DeleteTrack`, `GetItemListInTrack`.

## What it does not offer

- No call to trim a timeline item, set its duration, move it, or slip it. `SetProperty` covers inspector properties (zoom, opacity and so on), not edit points.
- No insert with ripple, and no ripple trim.
- No way to shift a block of clips by N frames.
- `Timeline:ImportIntoTimeline` takes AAF only, and its `insertWithOffset` only applies when additional tracks are off. It is not a general splice.

## What a ripple update could be

A delete-and-rebuild from the first changed beat to the end:

1. Read every item with `GetItemListInTrack` on each track and find those that start at or after the changed beat.
2. `DeleteClips` on them (ripple or not, same result once the tail is gone).
3. Re-add them with `AppendToTimeline` and `recordFrame`, with the new lengths, as clip infos with `startFrame` and `endFrame`.

This could work for plain video and audio clips with an in and out. It could not carry what a clip info has no field for: speed changes, overlay compositing on track 2, LUTs and grades, Fairlight state (the master preset is per timeline, so it survives), transitions, and anything the FCPXML import set. The tail would have to be rebuilt without those, or the update would lose them silently. Markers are on the timeline and would need to be moved by hand (`DeleteMarkerAtFrame`, `AddMarker`).

## What could not be done in place

- Changing the audio lanes' content in a way a swap does not cover (a new voice length, a retimed music clip).
- Keeping an owner's hand edits on the tail. A rebuilt tail replaces them.
- Resizing a clip without delete and re-add.

## Verdict

A ripple update is possible only as a rebuild of the tail from the first changed beat, and only for clips the clip info can describe. The overlay track, speed and grades are the risk. Before building it, run a probe (same shape as `yt cut probe-music`) on a scratch project: build a timeline from FCPXML, delete the tail with `DeleteClips(..., true)`, re-append with `recordFrame`, then compare `GetStart` and `GetEnd` of every item with a fresh import. Until that probe passes, a length change stays a full import and the tool says so (`selectUpdates`, reason "needs a ripple").
