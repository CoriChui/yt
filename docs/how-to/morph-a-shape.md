# Morph a shape in a HyperFrames scene

Use a morph when one object visibly becomes the next. Write its cause in the brief. A hard cut remains the default elsewhere.

The pinned GSAP 3.13.0 already includes MorphSVGPlugin. A scene can opt in to the local copy; it is not fetched over the network:

```js
import { page, vendor, morphHead, morphVendor } from '../_shared/stage.mjs'

const body = `<svg viewBox="0 0 1000 600"><path id="hero" d="M100 100 L900 100 L900 500 L100 500 Z"/></svg>`
const script = `
gsap.registerPlugin(MorphSVGPlugin);
tl.to('#hero', { morphSVG: 'M100 300 L900 80 L500 500 L400 300 Z',
  duration: 0.6, ease: 'power2.inOut' }, 2);
`
return { files: { 'index.html': page(ctx, { head: morphHead, body, script }), ...vendor(), ...morphVendor() } }
```

Use a viewBox to scale with the frame, and the video's approved ease and duration. A morph is a transition with a declared cause and counts against its budget. GSAP matches SVG paths, but a mathematically smooth intermediate shape can still fold oddly. Inspect the start, middle and end, the frames around the join, and the subject's framing throughout. The scene's paused timeline must produce the same shape when revisiting a time.
