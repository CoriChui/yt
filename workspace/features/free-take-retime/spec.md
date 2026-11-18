# Free take retime

`yt voice free build` writes `voice-free.map.json`: for each kept phrase, its voice time and the picture second it was said at. This step moves `cut.json` so each phrase lands at its voice time over the picture it was said over. Parent spec: `workspace/features/free-take/spec.md`.

## Command

`yt voice free retime [--hook-beats N]` proposes. It prints one line per beat in timeline times and writes the proposal to `<output>/audio/voice-free.retime.json`. It does not touch `cut.json`.

`yt voice free retime --apply` writes `cut.json` from the saved proposal, after copying the old one to `cut.json.bak-<time>`. Agents run `--apply` only on the owner's yes.

## Rules

- Free mode only (`voice.mode` "free"). Refused otherwise.
- Refused with no map, or when `trims.json` is newer than the map, or its approved trims differ from the map's. Plain sentence: build again.
- The picture times in the map belong to the cut the picture was made from. The proposal stores a hash of `cut.json` and of the map. `--apply` refuses if either changed since the proposal. After an apply the same map is refused (the cut is already moved; rebuild the picture and record again).
- Anchor: the first phrase whose `pictureStart` falls in a beat. The beat starts at `voiceStart - (pictureStart - old beat start)`, so the picture under the phrase is the same. Starts and lengths are whole frames.
- A beat is kept as it is (and listed as a problem) when: no phrase begins in it; an approved trim covers its start (the cut crosses the beat edge); it is a hook beat (up to the first `hookEnd: true`, or `--hook-beats N`). Kept beats keep their length. The beat before them gives or takes the difference.
- A beat the plan cannot fit (it would need under one frame) keeps its length and is listed with the shortfall.
- Every anchored phrase that does not land within one frame of its voice time is listed with how far off it lands, as is a cut that ends far from the voice length.
- Only the length of a beat changes (`dur`, `out` or `placeholder`, in seconds, speed kept). Beats that get longer are listed: a clip needs that much more source. Sound cues (`sfx`) move with their beat: same offset from the beat's start. If the beat got too short, the cue goes to the beat's last frame and is a problem. Before and after times are in the proposal; `--apply` writes them.
- The new list must read (`readCut`) before it is written.

## Tests

Pure planner: simple move, trims shrinking, lead-in, kept beats (no phrase, across a trim, hook), no room, last beat, dur/out/placeholder/speed rewriting, frame rounding. Step: refuses outside free mode, no map, stale map, changed cut; propose writes only the proposal; apply writes cut.json and a backup; apply twice refused.
