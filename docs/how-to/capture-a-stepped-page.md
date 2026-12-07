# Film a page on its own clock

For a page on this Mac that moves by itself: a game, a chart, a demo. The page only moves when the capture steps it, so a slow screenshot can't change the speed, and the same seed gives the same clip. It runs headless. Nothing opens and nothing plays.

It needs a headless Chrome and the motion tools' packages (`yt doctor` says how), and it won't start while OBS records. Run it in the video folder:

```
yt capture stepped shots.json [--only a,b] [--again]
yt capture sound <output>/stepped/a.json --cues cues.json
```

`capture.mode: final` doesn't stop it. It films pages and never touches the recording.

## The shots file

```json
{ "base": "http://127.0.0.1:5199/", "width": 1280, "height": 720, "fps": 30, "seed": 1,
  "ready": "window.loaded === true", "style": ".debug { display: none }",
  "shots": [ { "id": "wave", "url": "index.html", "seconds": 4, "warm": 2,
    "actions": [ { "t": 0.5, "press": "Space" }, { "t": 1, "down": "ArrowRight" }, { "t": 2, "up": "ArrowRight" } ],
    "standin": "scripted play" } ] }
```

- `url` must be a file, 127.0.0.1 or localhost. Anything else is refused.
- `ready`: an expression that is true once the page has loaded. Without it a clip can start black.
- `start`, `each`, `eval`: page code to run once before the warm-up, before every frame, or at a time. `before` (for the whole file) runs before the page's own code.
- `warm`: seconds stepped before the first frame. `speed`: times real speed. `tick` (60): the page's steps a second.
- `log`: an expression read once a frame, for sound. `minDifferent` (0.1): the share of frames that must differ.

Random numbers, `performance.now`, `Date.now` and animation frames follow the stepped clock. Timers stay real so a page can load, so a page that moves by `setInterval` isn't deterministic.

## What it checks

The clip goes to `<output>/stepped/<id>.mp4`, with a json file that has its frames, its different frames and the page's errors. Too few different frames (frozen or black), or black for more than half the clip, is a problem and the command exits 1. A clip is never written over: `--again` makes `<id>-2`. Look at frames yourself as well. Moving pictures can still be the wrong ones.

## Sound

Screenshots have no sound. `log` names what happened in each frame: null, a name, a list of names, or `{ "name", "gainDb" }`. `cues.json` gives each name a sound file:

```json
{ "hit": "sounds/hit.wav", "step": { "file": "sounds/step.wav", "gainDb": -6 } }
```

`yt capture sound` puts them at their times in a wav next to the clip and holds the peak at -1 dB. A name with no sound is listed. It's a mix made from the log, not a recording of the page, so listen to it, and say so if the voice claims otherwise.

A scripted run is not the owner's run. Mark its beat with `standin` and the reason (`judge-a-storyboard.md`).
