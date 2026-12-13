# Check a moving subject against text

Use this check when a moving subject and text share a shot. Give it one CSS selector for the subject and one for the text. Select the tightly drawn element or group rather than a wrapper that fills the frame.

```sh
yt motion overlap motion.json --only flight --hero '#plane' --text '#heading' --timeline-start 12.5
```

This builds the selected shot at its draft size and checks each frame at its own frame rate. Use `--final` to check the full-size layout. You can also pass a trusted, local HyperFrames `index.html` with a paused `root` timeline and omit `--only`. The HTML must already have its local assets.

Each line reports one continuous interval of overlap. The start is the first overlapping frame and the end is the time after the last one. Use `--timeline-start` to place the shot on the cut's clock. Without it, the times are measured from the shot's start. Exit 0 means no overlap, 1 means overlap, and 2 means the check failed to run.

The check uses DOM and SVG bounding boxes clipped to the frame. It skips hidden elements and runs headlessly with the browser offline. Review the flagged frames visually. Rotated shapes and transparent space can enlarge a box, and the check cannot tell which object is painted on top or see through a mask. It measures the canvas element as one box if you select it. It cannot measure objects drawn inside a canvas or a 3D scene. The check writes no render.

This approach was inspired by the bounding boxes in [iArt's canvas starter](https://github.com/iart-ai/motion-skills/blob/eaa73411fc299ef205c89ada88f0d74f018378d1/skills/javascript-animation/templates/starter.html#L229-L236).
