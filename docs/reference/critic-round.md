# Critic round format

One round is what the cold-viewer critic hands in for one read of one cut. The schema is `schema/critic-round.schema.json`. The prompt that produces it is `skills/story-principles/cold-viewer.md`.

```json
{
  "template": 1,
  "dimensions": { "hook": 6, "artifact": 7, "peaks": 5, "presence": 5, "explanations": 6,
                  "clarity": 7, "voice": 6, "honesty": 8, "pacing": 6, "packaging": 6 },
  "beats": [
    { "n": 1, "label": "Hook", "time": "0:00.0", "score": 7, "why": "one line" }
  ],
  "leaves": [
    { "beat": "Title card", "time": "0:05.0", "why": "nothing changes on screen" }
  ],
  "note": "optional free text"
}
```

- `template`: the version of `cold-viewer.md` the critic followed.
- `dimensions`: the ten dimensions of `skills/story-principles/rubric.md`, each an integer 0 to 10. The total (score x weight / 10, out of 100) is worked out by the tool, never written by the critic. The weights are in `tools/critic/lib/rounds.mjs` and a test keeps them equal to the rubric table.
- `beats`: every beat, once. `label` is copied from `cut.json` and is the key rounds are matched by, so it must be unique in the round. `n` is the number in this cut, `time` the timeline time, `score` 0 to 10, `why` one line.
- `leaves`: where a first-time viewer would leave, most likely first. A beat label, a timeline time, one line. May be empty.

## What the store adds

`yt critic add` writes one line per round to `critic/rounds.jsonl` in the video folder with these fields in front of the round's own: `round` (1, 2, ...), `date` (the day it was stored), `cut` (the first 8 characters of the cut fingerprint, empty when there is no `cut.json`) and `total`.

A leave point counts as new when its beat had no leave point in the last round.
