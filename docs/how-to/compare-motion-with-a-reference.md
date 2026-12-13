# Compare motion with a reference

Use a reference the owner chose and a rendered shot. The comparison shows the same elapsed moments in each video, side by side. It helps a designer see timing and framing; it does not measure visual quality or create a shot.

```sh
yt motion compare reference.mp4 shot.mp4 --out comparison.png --reference-start 2 --render-start 0 --duration 3 --samples 6
```

The starts align the two videos, in seconds within each input. Omit them to start both at zero. Duration defaults to the shorter remaining section. The sheet samples the middle of each equal part of that duration, so it avoids seeking past the last frame. Labels show elapsed time after the aligned starts. Samples default to six and can be between two and twelve. Each image keeps its aspect ratio. The command needs ffmpeg, ffprobe and Python Pillow.

The output must be a new PNG. The command refuses to overwrite it and does not alter either input. It checks that the requested section exists in both videos. Review the full motion as well: a few frames cannot show every change or prove that the motion matches.

Keep the reference private and follow the channel's reference rules. Do not commit frames from someone else's video. See `docs/how-to/design-a-motion-shot.md` for the idea-first process and `docs/how-to/test-the-motion-of-one-part.md` for motion chain tests.
