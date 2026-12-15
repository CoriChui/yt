# Unmark a beat

A footage beat drawn by a Telestrator shot plays a marked render: the raw clip with brackets, rings or names on it. `yt cut unmark` points the beat back at the raw footage, cropped the same way, so the picture is the same without the marks.

```
cd <video folder>
yt cut unmark 111
```

The beat must play a render that a `Telestrator` shot in `motion.json` made. The shot is found by the render's file name first (`<name>.mp4` or `<name>.draft.mp4`), and only then by the beat number it names. A shot's beat number goes stale when beats move, so the file name wins.

## What it makes

The shot's `props.video` is the raw clip and `props.fit` is `{ x, y, k }`. The scene shows the window of the raw clip that starts at (x, y) and is 1920/k wide, so ffmpeg cuts that window, scales it to the marked render's size and frame rate, and keeps the marked render's sound. The file lands in `pieces/media/<render name>-unmarked.mp4` and the beat gets a media key of its own, `<old key>_UNMARKED`.

A raw clip shorter than the marked render holds its last frame for the rest. The report and the beat's note say how long.

## Checked on the real cut

On beat 111 of the Red Alert 2 cut, the fit is x 86, y 49, k 1.09966. The unmarked clip matches the marked render's framing (the crop window is 1746 x 982 at 86, 49). A by-hand file cropped at y 45 sits 4 px higher than the marked render, so it is not the same framing.

## After it

A snapshot of `cut.json` and `editor-notes.md` is taken first, the cut list is written, a note goes on the beat and into `editor-notes.md`, and `yt cut lint` runs. Overlays on the beat are not touched.
