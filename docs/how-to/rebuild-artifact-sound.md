# Rebuild artifact sound

Headless and frame-stepped captures can have pictures without sound. Rebuild the artifact's sound on each capture's source clock, then wire it into copies of the footage. Voice and music cannot hide a missing artifact track from this check.

In the video's `video.json`, point to a local config:

```json
{
  "audio": { "artifact": "artifact-sound.json" }
}
```

Keep the game rules, camera visibility, event mapping and game-to-capture clock conversion in the video folder. The engine knows only source-time events and sound files. Use sounds you have the right to use. Reconstructed or inferred events should be described honestly in the video's notes.

## Configure the captures

Put this in `artifact-sound.json`. All input paths are relative to the video folder, including paths in this config. Absolute paths and `~/` paths also work. Capture keys are letters, numbers, underscores and hyphens.

```json
{
  "soundSet": "audio/game-sfx/wav",
  "captures": {
    "ROUND1": {
      "file": "capture/round1.mp4",
      "events": "pieces/sound/round1.events.json",
      "round": "r1",
      "seed": 7,
      "farFire": {
        "sounds": [
          { "sound": "rifle.wav", "weight": 3, "db": -21 },
          { "sound": "tank.wav", "weight": 2, "db": -13 }
        ],
        "gapSec": [0.25, 0.7]
      }
    }
  },
  "levels": { "events": 0, "distant": -4 },
  "roundBoosts": { "r1": { "distant": 5 } },
  "trims": "pieces/sound/levels.json",
  "minLufs": -50
}
```

Each capture's `file` is the original recording. Its key normally matches a cut media key. Other media keys pointing at the same original or wired file are aliases and get the same stem. Unused captures are skipped.

`levels` gives dB offsets by layer. Capture `levels` and the matching `roundBoosts` entry add to those offsets. Events use the `events` layer unless they name another. The optional distant layer uses `distant`. Capture `gainDb` and `trims` add to the whole capture. `trims` can be a JSON object or a path to a JSON file such as `{ "ROUND1": -3 }`. Changing trims requires another build and wire.

There is no default wind or noise bed. `farFire` is optional and uses only the sound files you list. It can be set per capture or at the top level as a shared default. A capture can set it to `false` to disable that shared layer. Do not add fake background noise to get past a failed check. Supply the missing events, adjust the artifact layer, or record deliberate silence on the beat.

## Supply source-time events

An events file is a JSON array:

```json
[
  {
    "at": 12.4,
    "sound": "explosion.wav",
    "db": -8,
    "pan": -0.3,
    "layer": "events",
    "pitchSpread": 0.05,
    "why": "Recorded building destruction",
    "gameSeconds": 91,
    "inferred": false
  }
]
```

`at` is seconds in the original capture, after the adapter has converted the game clock. `sound` is a filename inside `soundSet`. Files cannot escape that folder, including through a symlink. Each sample is decoded to 48 kHz mono and normalized to a 0.5 peak before its dB gain and equal-power stereo pan. Pan runs from -1 to 1. `pitchSpread` defaults to 0.05, with seeded variation; set it to 0 for an unchanged pitch. The mixer adds overlapping events, applies a soft limiter, and keeps the used windows with short fades outside their edges. Unused source time stays silent. It writes the mixed events and their effective levels beside the stem for review.

For a video-local adapter, replace the capture's `events` entry with whatever inputs it needs, then add an argv list at the top level:

```json
{
  "adapter": ["python3", "pieces/sound/events.py"]
}
```

The adapter runs from the video folder. It reads one JSON request from stdin with `root`, `key`, `capture`, `windows`, `durationSec` and `rate`. `capture` is that capture's config object, including any custom input paths. `windows` is a merged list of `[start, end]` source seconds. Write the event array to stdout and diagnostics to stderr. A failed process or invalid JSON stops the build. If a capture has an `events` file, it takes precedence over the adapter.

Keep the adapter small: read the recorded events and camera/time maps, choose the matching samples, and return events. Deaths, weapons, camera geometry, round themes and inferred contact fire belong there. Mixing, distant sample scheduling, source-time stems, muxing and verification belong to yt.

## Bind a derived clip

A marked or designed copy may start partway through a capture. Add a binding for its cut media key:

```json
{
  "bindings": {
    "MARK_ROUND1": { "capture": "ROUND1", "offsetSec": 25.2 }
  }
}
```

Here the derived clip's second 0 matches capture second 25.2. Its current cut media path supplies the picture. An optional `file` pins that original derived file explicitly. A binding supports an offset, not a new clock: a retimed or edited derivative needs its own capture entry and mapped events.

## Build, wire and verify

Run these commands in the video folder:

```sh
yt audio artifact build
yt audio artifact wire
yt audio artifact verify
```

Each accepts an optional cut filename and `--json`. The config must stay in `video.json` so the build and QA gates use the same settings. Run again after changing events, used windows, sound levels or a source file.

`build` writes stereo 48 kHz PCM stems in `<output>/audio/artifact/stems/`. A stem spans the full original capture. Every used beat window must pass before that capture's new stem is saved. `dur`, `out`, `pad` and timecodes follow the cut reader. Speed changes the beat's timeline length, not its source window. No extra multiplication by speed is needed.

`wire` copies the video stream and replaces its audio with the stem, encoded as AAC. It keeps originals intact, writes copies in `<output>/audio/artifact/media/`, and changes only the cut's media paths. It saves `<cut-name>.before-artifact-sound.json` once. `wired.json` remembers original paths, source and stem signatures, and derivative offsets. A rerun does not nest copies or mux unchanged inputs. Rebuilt stems and re-rendered source files refresh the copies. Wiring checks the resulting used windows before saving the cut.

`verify` decodes each required beat's used window from the actual cut media, including its beat gain. It measures the ungated mean of BS.1770 K-weighted stereo power. Silent portions count in the mean, and short windows are measured too. This is a source-window check before voice ducking, not an export loudness target. The default floor is -50 LUFS; `minLufs` can be set from -60 to -30. Missing streams, decode failures, truncated audio, muted required beats and windows below the floor fail. The JSON report is `<output>/audio/artifact/verify.json`, and the command exits nonzero on failure.

## Make sound intent explicit

Configured captures and their aliases require sound automatically. A beat outside those captures can request the same check with `"artifactSound": true`. Unmuted `ownSound` beats also require audible source sound.

For deliberate silence, put the reason on the beat:

```json
{
  "label": "Pause before the result",
  "src": "ROUND1",
  "in": 40,
  "dur": 2,
  "mute": true,
  "artifactSound": { "silent": "The owner chose a silent pause before the result" }
}
```

`mute` by itself does not excuse a required artifact track. An empty reason is invalid. The `artifact-silent` QA rule reports an error for each failing window, even when the preview has voice or music. The timeline build runs the same source check before writing its output, so a normal `yt build` cannot produce a silent required footage beat. Gates report timeline positions for the owner to inspect in Resolve. These commands prepare media and cut paths; they do not build or import a Resolve timeline.
