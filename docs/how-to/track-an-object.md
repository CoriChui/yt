# Track an object so a highlight follows it

A unit or a building in game footage moves, or the view scrolls. A ring placed by hand is wrong from the second frame on. `yt motion track` follows one object through a clip, writes a box for every frame, and the Focus scene draws a ring on that box (owner, 2026-12-10: "the highlights are not precise ... the units are moving, so I want the highlight to move as well").

## Set up once

The tracker is OpenCV's CSRT in its own Python environment, never the system Python. `yt doctor` shows a `motion track` line and the command if it is missing:

```
uv venv ~/Library/Caches/yt/motion/track --python 3.11
VIRTUAL_ENV=~/Library/Caches/yt/motion/track uv pip install "opencv-contrib-python-headless==5.1.0.95" numpy
```

`YT_TRACK_PYTHON` points at another interpreter. CSRT lives in the contrib build (`opencv-contrib-python-headless`), not in plain `opencv-python`. Why CSRT: it keeps a box on a small object that turns and changes size, which the faster classic trackers (KCF, MOSSE) lose. It runs at about 25 fps at 1080p, so the picture is scaled down to `--work-width` (1920) for tracking and the boxes come back in the media's own pixels.

## Track

```
yt motion track capture/follow.mp4 --from 40.2 --to 44 --seed 1552,843,56,96 --id rifleman
yt motion track capture/follow.mp4 --from 40.2 --to 44 --point 1580,891 --size 56,96 --id rifleman
```

- `<media>`: the video file. `--from` and `--to` are seconds in it.
- The seed is the object's box at `--from`, in the media's own pixels: `--seed x,y,w,h` (top left and size), or `--point x,y --size w,h` (centre and size). Read it off a still of the first frame. A tight box on the object beats a loose one.
- Output goes to `tracks/` in the video folder (`--out` changes it): `<id>.json` and `<id>.sheet.png`. `--id` defaults to the file name and the start time.
- `--smooth k` (default 2) averages each box over 2k+1 frames, centred, with no lag. 0 turns it off.
- `--max-jump` (1.5) and `--min-score` (0.25) decide when it is lost (below).

Look at the sheet before you use the track. It shows up to 8 frames across the range, each cropped around the box, with the box drawn and its time.

## When the track is lost

The track is lost when CSRT says so, when the box jumps further in one frame than `--max-jump` times its longer side, or when the picture under the box stops looking like the object (`--min-score`, correlation with the seed patch, which follows slow change). Then:

- the command prints where and why (`the object was lost at 1.2 s into the range ... : the picture under the box stopped looking like the object`) and exits 1;
- the file is still written with the good frames, `"ok": false` and `"lost": { "t", "frame", "reason" }`;
- the last tile of the sheet is the failing frame, in red.

Seed again at a later time with a tighter box, or lower `--max-jump` for a fast unit. A track that was lost is never silently stretched: a ring stops where the track stops.

## The track file

```
{ "version": 1, "id": "...", "src": "/abs/media.mp4", "width": 3840, "height": 2160, "fps": 25,
  "from": 40.2, "to": 44, "tracker": "CSRT", "smooth": 2, "seed": { "t": 0, "box": [x, y, w, h] },
  "ok": true, "lost": null,
  "frames": [[t, x, y, w, h, score], ...] }
```

The file also carries `"tracks": [ { "id": "<id>", "label": "<id>", "frames": [ { "t": 0, "box": [x, y, w, h] }, ... ] } ]`, the same boxes in the shape `yt cut qa` reads for its highlight-off-object check (a shot names the file in `props.trackFile` and the track in a highlight's `track`). `fps`, `width` and `height` sit at the top level for it. Both lists are written together and hold the same boxes.

`t` is seconds from `from`, not from the start of the media. `x, y, w, h` are the box in the media's pixels (top left). `score` is 1 on the first frame, then the picture match, 0 to 1 (a drop is a warning sign even before a loss). `tools/motion/lib/track.mjs` reads it: `boxAt(track, t)` blends between frames, `rectAt(track, t, { fit, cam, pad })` returns the rectangle in the scene's frame.

## A ring that follows it (Focus)

Add `follow` to a Focus shot's props in `motion.json`:

```
"props": { "video": "file:~/clip.mp4", "fit": {...}, "samples": [...],
  "follow": [ { "file": "tracks/rifleman.json", "offset": 0, "pad": 8, "spot": "pass", "at": 0.4 } ] }
```

- `file`: the track file, relative to the motion list. The render reads it into the shot, so a new track renders the shot again.
- `offset`: seconds into the clip where the track starts (the track's `from` minus the clip's start in the media). The clip plays at the shot's `rate`; the ring follows the clip's time, not the shot's.
- `pad` (frame px, default 6) grows the ring. `spot` is the ring colour, as in Focus. `at` is the shot time the ring appears.
- The ring sits in the camera's own layer, so a push-in or a glide moves it with the picture and it stays on the object. It disappears once the track is lost.
- The track must be of the clip the shot plays (the same crop). A track of the full recording does not fit a cropped clip.

For a scene that draws outside the camera, take the rect through the camera yourself: `rectAt(track, t, { fit, cam: { s, tx, ty } })` gives the box after the camera (translate, then scale from the top left, as `focusAt` returns it).

## Not done

One object per track. Several units are several tracks and several `follow` entries. A view scroll with no object to hold (a building on the ground) is not what CSRT does best; seed the building and check the sheet.
