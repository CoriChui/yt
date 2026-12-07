# Zoom on the hero

`yt zoom` makes a tracked close-up of a gameplay clip: the hero stays in the middle of the frame and the pixels grow by a whole number, so pixel art stays sharp.

```
yt zoom clip.mp4 close.mp4 --key r:200-255,g:60-170,b:0-90 --zoom 4 --offset 0,12
yt zoom clip.mp4 close.mp4 --rect 600,300,40,40
```

## How it works

1. It finds the hero in every frame. `--key` is a colour range per channel (`r:200-255,g:60-170,b:0-90`, a channel left out accepts everything); the hero is the median position of the pixels inside it. `--rect x,y,w,h` takes a fixed spot in source pixels instead, for a hero that stays put. Give exactly one.
2. A frame where fewer than `--min-pixels` (30) pixels match takes the last position found, and the first frames take the first one found. The summary line says how many frames missed. `--ignore-top N` skips the first N rows, for a score bar in the same colour as the hero.
3. It smooths the path with a centred moving average of `--smooth` seconds (0.5), so the camera glides.
4. It adds `--offset dx,dy` (source pixels, default 0,0) to the centre, so the hero can sit a little above or below the middle.
5. It crops `1/zoom` of the frame around that point, kept inside the frame, and scales it back to the source size with nearest-neighbour. `--zoom` (4) is a whole number that divides the width and the height: 1280x720 at 4x is a 320x180 crop.

The output is H.264 yuv420p, tv range (bt709), at the source size and frame rate, with no audio. `--crf` (16) sets the quality. The encode runs at utility priority with 8 threads. The summary line prints the frame count, the missed frames, the range the camera covered and the output path.

## Finding the key

Take a frame of the clip, pick a few pixels of the hero and set a range with some room around them. Compression moves colours a little, so a range 20 or so wide on each side holds. If the camera jumps, the key is catching something else: narrow it or use `--ignore-top`. If it says the key matched nothing, the range is off.

## Reading the path

The tracker finds the hero by colour only. It does not know about other things in that colour, such as a fire effect or a UI icon. Check the close-up once by eye before it goes in a cut.

Tests: `node --test tools/zoom/test/zoom.test.mjs` (a synthetic moving square).
