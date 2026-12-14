---
name: 3d
description: The channel's rules for a 3D shot and how to build one as a HyperFrames scene with three.js (light, materials, camera, restraint, determinism, stills, render, what QA skips). Use in a yt video folder when you plan, build, change or judge a 3D shot, before you write any scene code. The lead never builds a shot itself: it sends the yt:motion-designer agent, which reads this first.
---

# 3D shots

Load this before you write a 3D scene (the motion designer agent does, for any 3D shot). Load `skills/motion-craft/` too: the idea comes first, and a camera move counts against the transition budget.

The 3D look is the owner's pick from the 2026-11-13 bakeoff: "keep D's framing and taste and add A's surfaces". D was the channel's own 3D rules (framing, camera, timing, palette, restraint). A was the threejs-skills set (materials and light). `tools/motion/hf/IntoTheScreen/` is the first scene that does both, and the look lives in `tools/motion/hf/_shared/three-stage.js`. Build from those two. Do not invent a look from adjectives.

One rule sits above the rest: real pixels are the hero. The 3D object is a frame around real footage, a real terminal or real data. It never looks like a stock tech promo. The owner's review taught the same thing again: the glass sheen on the screen must fade as the push lands, so the game's blacks stay black.

Every number below is a start value. If the owner's eye and a number disagree, the owner wins. Write down why.

## When to use 3D

- A 3D shot needs a reason from the record: real footage on a device, real data as an object, a real line lifted out of a real terminal. A made-up 3D picture says "illustration" in its heading.
- Every other shot is a flat HyperFrames scene, where depth is CSS (`skills/motion-craft/SKILL.md`, rule 11).
- Write the idea first (`docs/how-to/design-a-motion-shot.md`): one sentence, three visual ideas, the pick and why, the hero.
- "Into the screen" is for the launch moment, at most once a video. The other signature shots are in [signature-shots.md](signature-shots.md).

## The look

- Light: one warm key from the top left with a soft shadow, a cool rim from behind on the right, a soft fill, and an environment. `ThreeStage.lightRig` and `ThreeStage.environment` set them up. Numbers in [materials-and-light.md](materials-and-light.md).
- Environment: built in code, never downloaded. A dim room at about 0.4 to 0.6, not a bright studio. Turn the environment over the move (`scene.environmentRotation`), not the object, so highlights sweep across it.
- Tone mapping: ACES (the stage) or AgX. One for the whole video, exposure about 1, applied once.
- Colour: the look's colours only, from `ctx.look`. The room is the look's backdrop (`centre` and `edge`), drawn unlit, so light never shifts it. One small object may carry the accent (the power light in the look's `match` colour). Colours keep one meaning. A device's own grey is part of the device.
- Surfaces: matte or satin plastic, rubber, and at most a thin glass cover over a screen. No chrome, no glass blobs, no iridescence, no wet look.
- Grain: fine, about 2% each way, a new seeded pattern each frame, drawn last (`ThreeStage.grain`).
- Ground: the key's soft shadow plus a dark blob where the object touches (`ThreeStage.contactShadow`).
- At most one glow in a frame: a small halo around one emitter (`ThreeStage.halo`).

Depth of field, bloom and ambient occlusion are channel rules when a shot uses them, but none is in the stage yet. IntoTheScreen ships without them: the contact shadow grounds the set, and the focus pull was hard to see in the bakeoff. If a shot needs one:

- Depth of field: one focus pull over the camera move (for example from the front edge to the screen), never a constant blur. If you can see bokeh discs, it is too much.
- Bloom: only on the one emissive thing. Intensity about 0.3 to 0.5, threshold 0.85 or more, small radius. If the real pixels go soft, cut it.
- Ambient occlusion: subtle. It grounds the object and darkens the seams, never dirties them.
- postprocessing and n8ao are pinned in `tools/motion/package.json` and count in the render key, but `tools/motion/hf/_shared/three.mjs` does not bundle them. Add them to its bundle first. A composer tone maps the whole frame, so the real pixels and the room then need a mask to stay exact (D needed one). Grain still goes last. Ask the owner before you add any of the three.

## The camera

- A long lens: vertical field of view about 14 to 30 degrees (35 to 85 mm). IntoTheScreen uses 24. No fisheye, no wide swoop.
- One move with a cause. Write the cause as a comment above the camera code ("we move in because the game is the thing that was built").
- One straight push, one direction. No orbit, no whip, no overshoot. `ThreeStage.push` does it: the distance falls on a log curve so the subject grows at an even rate, the start is soft, and the last half second speeds up about 30%, so the move lands on a moving frame.
- Land the move on a hard cut. Do not slow to a stop and wait. No fade, wipe or iris into the cut. After the cut the real footage plays at full frame on the same backdrop, on the same clock.
- Fade the glass as the push lands: `glass.fade(1 - smooth(0.25, 0.55, s))` on the push progress `s`. On a 10 s IntoTheScreen shot the sheen is gone by about 5 s.
- No idle drift. A hold stays still: no breathing, no float, no wobble.
- QA warns `camera-move` on a shot that pushes in. Mark the beat a `peak`, or declare the move on the shot (`"transition": { "type": "camera", "cause": "into the game" }`), which counts against the budget of 3.

## Restraint

- One hero object, simple shapes. A small TV is a box, a bezel, a rounded screen, two knobs, feet. Do not model every screw.
- No lens flares, light leaks, floating particles, neon grid floors, glowing rings, orbiting icons, gradient orbs or lens dirt.
- 0 to 3 words of text, usually none.
- Real pixels are mapped, never redrawn: nearest neighbour, never tone mapped (`ThreeStage.pixelScreen`).
- The test: could this shot sit in any SaaS ad? If yes, cut it or make it specific to the real build.

## Build it in this framework

1. Make `tools/motion/hf/<Scene>/scene.mjs`. It exports `build(props, ctx)` and returns `{ files }` with an `index.html`. The contract is in the header of `tools/motion/lib/hf-shot.mjs` and in `docs/how-to/make-a-motion-scene.md` ("Write a HyperFrames scene"). Give the scene its own name: `defaults` in `motion.json` are keyed by name across both engines.
2. Write the page with `page(ctx, { head: threeHead('device.js'), css, body, script })` from `tools/motion/hf/_shared/stage.mjs` and `tools/motion/hf/_shared/three.mjs`, and return `{ ...vendor(), ...(await threeFiles()) }` with your own files. A device can live in its own file, like `tools/motion/hf/IntoTheScreen/crt-grey.js`.
3. Real footage: `clipFrames()` from `tools/motion/hf/_shared/clip.mjs` writes one PNG per shot frame into `ctx.scratch`; return them as `{ file }` values and load them in the page with `ThreeStage.frames`. Shot time t shows clip time `clipStart + t`, on the screen and after the cut.
4. For the page script, copy `script()` from `tools/motion/hf/IntoTheScreen/scene.mjs` as the starting point and change what your shot needs. Keep its order:
   - `ThreeStage.renderer({ canvas, width, height, scale, exposure })` (exposure 1 by default);
   - `ThreeStage.environment(renderer, scene, { intensity })` (intensity 0.45 by default);
   - `ThreeStage.sweepRoom(scene, { centre, edge })` with the look's backdrop colours;
   - the device, then `ThreeStage.contactShadow(scene, footprint)` with `{ x, z, width, depth }` under it;
   - `ThreeStage.lightRig(scene, { target, ground })`: `target` is a `THREE.Vector3` at the hero's middle, `ground` the room's edge colour. Optional `key`, `rim` and `fill` objects (`{ color, intensity, at }`, plus `shadowBox` on the key) change one light;
   - the camera and `ThreeStage.push`, then `ThreeStage.grain`.
   Draw in `ThreeStage.onSeek` and register setup with `ThreeStage.ready('root', renderer.compileAsync(scene, camera).then(() => drawAt(0)))`.
5. Colours from `ctx.look`, sizes from `ctx.width` and `ctx.height`. Nothing points outside the project: no absolute paths, no network. Fonts ship as files.
6. Check the props: add the scene to `HF_CHECKS` in `tools/motion/lib/props.mjs`, so a wrong prop stops with a sentence.
7. Test it like `tools/motion/test/into-the-screen.test.mjs`: build output, a stop on a bad clip, a short real render that skips when headless Chrome is missing.

Determinism. The engine renders frames out of order, in several browsers at once.

- Every visible value is a function of the seek time. `ThreeStage.onSeek(t => ...)` gets it; seeks run one behind the other and the engine waits for each.
- No `requestAnimationFrame`, `setAnimationLoop`, timers, `Date.now`, `performance.now` or `Math.random`. Seed anything random with `ThreeStage.seeded(n)`; the grain seeds from the frame number.
- `ThreeStage.renderer` keeps the drawing buffer (`preserveDrawingBuffer`) so the engine can read every frame. It draws at `scale` times the frame; IntoTheScreen passes 2 up to 1080 lines and 1 at 4K.
- `page()` gives a paused GSAP timeline `tl` that spans the shot. A 3D scene draws from the seek time instead of tweens on `tl`.
- A failed draw (a frame that does not decode) fails its own seek only.

## Stills, render, QA

- Add the shot to the video's `motion.json`: its `name`, `"composition": "<Scene>"` (no `engine` needed), its `beat` and its props (`docs/how-to/render-motion-graphics.md`, "HyperFrames scenes"). In the video folder the list defaults to `motion.json`; the commands below name it anyway.
- Stills first: `yt motion render <motion.json> --only <name> --still --at 1,5,<just after the cut>`. Look at them yourself, next to the reference at the same times. Check: the first frame shows the device, the sheen is gone as the push lands, the game's blacks stay black, the cut lands on the frame you meant, no drift, flare or text you did not mean.
- Then the draft: `yt motion render <motion.json> --only <name>` (1280x720). `--final` (3840x2160) once the cut is locked. A 10 s IntoTheScreen shot at 60 fps takes about 3 s a still, 10 s a draft, 35 s a final. Every still pulls all the clip's frames first.
- Never render while OBS records. The render refuses.
- The engine is only ever called as `render` and `snapshot`, through `tools/motion/lib/hf.mjs`. Never run another HyperFrames subcommand. The command guard denies them everywhere, in a video folder and in this repo, through runners and wrappers. Two exceptions: `hyperframes telemetry disable` (it only saves the opt-out; `yt doctor` asks for it), and npm commands that only read (`npm ls hyperframes`, `npm view hyperframes`, `npm why hyperframes`, `npm outdated`, `npm ci`).
- To change a version, edit the pin in `tools/motion/package.json`, run `npm install` with no package name in `tools/motion`, then commit the lockfile. `npm ci` refuses until the lockfile matches the pin. `npm install hyperframes@x` and `npx hyperframes@<another version>` are denied.
- The guard reads the command line only. A call hidden in an interpreter string or a script file gets past it, so never write one.
- The render key covers the scene folder, all of `tools/motion/hf/_shared/`, the props, the media, the profile and the installed versions of hyperframes, gsap, three, postprocessing, n8ao and esbuild. A version that differs from its pin stops the render: run `npm ci` in `tools/motion`. Edit a shared file and every 3D shot renders again.
- QA judges a HyperFrames beat like any other: `late-element`, `heading-overlap`, `card-row` and `one-stagger` run on it, and `reference-distance` reads the scene's `<scene>.hyperframes.json` strip. Reveal times come from the scene's own schedule. The honesty and text rules run too: `quote-source`, `illustration-label`, `banned-design-word`, `privacy-props`, and so do the rules on the rendered file (`camera-move`, `loudness-step`, `backdrop-mismatch`, `frame-height`). A 3D scene (IntoTheScreen) has no item schedule of its own, so only the `at` values in its props count. Timing inside a 3D scene is still on you and the stills.

## More

- [glb-props.md](glb-props.md) covers using an original model as a prop or set piece and seeking its baked animation from shot time.
- [materials-and-light.md](materials-and-light.md): materials, environment, lights, shadows, colour management, with the stage's numbers.
- [signature-shots.md](signature-shots.md): the five signature 3D shots. One is built.

Sources: the channel rules come from the channel-3d entry of the 2026-11-13 3D skills bakeoff; the material and lighting craft is rewritten from threejs-skills by CloudAI-X (https://github.com/CloudAI-X/threejs-skills, MIT licence); the signature shots and taste rules come from the report `2026-11-13-hyperframes-3d-seedance.md` (sections B6 and B7).
