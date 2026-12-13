# Add picture facts

Run this before drafting the voice when lines need to react to the picture.

```sh
yt voice facts picture
yt voice facts picture --beats 3,5
yt voice facts picture --cut cut.v3.json --preview path/to/preview.mp4
yt voice facts picture --source
```

The command samples the first, middle and last frame inside each footage beat. It uses the current stamped cut preview when one exists in the output folder, otherwise the source clip. `--preview` requires a matching cut stamp and preview clock. `--source` uses the source clips even when a preview exists. Source sampling respects in, out, pad, speed and whole timeline frames. It does not apply the cut's crop, effects or overlays, so use a preview when these change what is visible.

Placeholders, memes, graphics and beats drawn by motion shots are skipped. Beat numbers count from one across the whole cut. Duplicate labels are refused. Beats that play their own sound or stay silent still get picture evidence.

Each beat gets three JPEG frames, a sheet ordered left to right as start, middle, end, and `evidence.json` under `voice/picture-facts/`. The evidence records the input, sample times, descriptions and backend. The describer sees only the frames, without logs, beat notes or the planned voice. It writes plain descriptions of visible objects, positions, differences and readable text. It must leave uncertain things uncertain.

The command adds a fact like this to `voice-facts.json`:

```json
{
  "The tower falls": [{
    "id": "picture-a-stable-label-hash",
    "kind": "picture",
    "text": "start: A tower stands upright.\nmiddle: The tower leans left.\nend: Blocks lie on the ground.",
    "source": [
      "voice/picture-facts/beat-run/start.jpg",
      "voice/picture-facts/beat-run/middle.jpg",
      "voice/picture-facts/beat-run/end.jpg"
    ]
  }]
}
```

Keys are exact beat labels, never topics. Otherwise `yt voice live` cannot find the facts. Existing log facts, owner facts, must-say lines and silent entries stay. Rerunning replaces only the generated fact with the same stable id on each selected beat. Older frame folders stay for review. If extraction or description fails, the facts file stays as it was. Rerun after changing footage or timing.

The `pictureFacts` step follows `yt codex route pictureFacts`. Its default order is Codex then the default backend. Set `models.pictureFacts` to change the order, just like the judge. `yt models use auto` puts it on Codex first. Usage limits fall back through that order; other failures stop the command.

`yt voice sheet`, lint and live accept these facts. A draft version cites their ids like any other fact. `yt voice factcheck` and the live method check each piece with picture evidence against its actual frames, including every beat of a line's span. Codex gets image attachments; the default backend reads copies in an isolated temporary folder. Missing frames fail the check. Picked lines are checked but never rewritten.

Read the sheet and descriptions before relying on them. A description can be wrong. Three samples support what is visible at those times, not feelings, hidden causes or events between frames. Picture evidence does not replace an owner's own message for first-person claims. The finished cut still needs its claim manifest and picture checks.
