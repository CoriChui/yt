# Import a 3D prop into HyperFrames

Use a GLB when the shot needs a modeled device, a set piece, or a joint with an authored move. Choose the prop for what it reveals. The channel's pose-sheet rules still apply to characters.

1. Export a self-contained glTF 2.0 binary (`.glb`) with embedded buffers and textures. Use a plain export with no Draco, Meshopt or KTX2 compression. Give the scene the asset as a `file:` prop in `motion.json`. yt copies it into the HyperFrames project and `build` receives its relative `_assets/…` name.
2. Use `threeHead()` for the page and add `...await threeFiles({ glb: true })` alongside `...vendor()` in the files it returns. Pass the resolved asset name to the page script with `JSON.stringify(props.model)`.
3. Keep the shot's camera and lighting setup. With `model` set to that asset name, this page script loads a clip named `Open` and starts it half a second into the shot.

```js
let prop

function drawAt(t) {
  prop.seek?.(t - 0.5)
  renderer.render(scene, camera)
}

const ready = (async () => {
  prop = await ThreeGLB.loadProp(model, { clip: 'Open' })
  scene.add(prop.object)
  await renderer.compileAsync(scene, camera)
  drawAt(0)
})()
ThreeStage.ready('root', ready)
ThreeStage.onSeek(async t => {
  await ready
  drawAt(t)
})
```

For a static model, call `ThreeGLB.loadProp(model)`. For an animated one, pass the exact exported clip name. `seek` holds the first pose before clip time zero and the last pose after its end. The renderer may ask for the last pose and then jump back to the first in the same browser.

Check stills just before the move, partway through it and at the end. Look for the prop staying whole in frame and its authored movement doing the work the story needs. If the shot uses a canvas post pass such as the stage's grain, call it from `drawAt` with the same shot time.

Based on the [Three.js loader](https://threejs.org/docs/pages/GLTFLoader.html) and [animation documentation](https://threejs.org/docs/pages/AnimationMixer.html), with the [threejs-skills loaders guide](https://github.com/CloudAI-X/threejs-skills/blob/0e181866f095b5f06d005133876e926515390d95/skills/threejs-loaders/SKILL.md) as a reference.
