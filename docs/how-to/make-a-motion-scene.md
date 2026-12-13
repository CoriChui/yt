# Make a motion scene

A designed beat looks right when it is built from the kit and a real reference, not invented from a text note. Start from the idea, not from a liked shot: [design-a-motion-shot.md](design-a-motion-shot.md) comes first (one-sentence idea, three visual ideas, one picked with a reason, the hero, then motion). This page is the order of work and the brief to hand to the motion designer agent. The numbers and the rules are in `skills/motion-craft/` (load it first). The scenes and their props are in [render-motion-graphics.md](render-motion-graphics.md).

## Order of work

0. Write the idea first ([design-a-motion-shot.md](design-a-motion-shot.md)): one sentence, three visual ideas, the pick and its reason, the hero. A reference below sets the quality bar and the numbers, not the design.
1. Get a real reference: a screen recording, a screenshot of the look you want, or a clip cut into frames. If you have none, ask the owner. Reference strips are cut from the owner's own recordings or chosen previews, never from other people's videos, and no third-party frame is committed.
2. Measure it. For each move: duration, curve, how far it travels, blur, stagger. Write the numbers down (see `skills/motion-craft/numbers.md` for how they were measured).
3. Pick kit pieces from `tools/motion/hf/_shared/kit.mjs` by name: `kitPage`, `surfaceHtml`, `enterAttrs` (a kind), `wordsHtml`, `headingHtml`. A number the kit lacks becomes a token in `tokens.mjs`, not a literal in the scene.
4. Make a 20 second loop of the hardest moment first. One render, one look.
5. Make three to five versions of that moment. Have the agent check each for equal stagger before anything is shown.
6. Render stills at the start, middle and end of every move, and look at them. Then render the scene.
7. Send notes as one numbered batch with timeline times.

## Rules the brief repeats

- A hard cut is the default. A transition needs a cause and counts against the budget of 3 a video (`motion.transitions.budget`). Declare it on the shot: `"transition": { "type": "iris", "cause": "the click" }`.
- Text the viewer reads stays up for `holdFor(words)`, the one reading-time number (config `story.thresholds`).
- Dim-and-mark only on designed text holds. On footage a highlight is an underline.
- One hero move at a time. A hold stays still; there is no idle drift.
- Colours come from the theme. No literal colours in a scene.
- Every number or name said in the voice is on screen from 0.5 s before to 1 s after the word (`yt audio picture`).

## One backdrop and full height

- Every shot sits on the one backdrop, set in config `look.motion.backdrop` (`centre`, `edge`, `vignette`, `shotHeight`, `radius`, `shadow`, `grid`). The framework default is a neutral dark. A channel puts its own colours in its own config, never in the framework default. The module is `tools/motion/lib/backdrop.mjs`. `kitPage`, the generic scenes, `Focus`, `Card`, the slates and the focus fade colour all read it. The theme prop carries it (`theme.backdrop`), so a scene never draws its own background.
- A shot fills the frame height: 92% (`shotHeight`, a 4% margin above and below). Nothing is reserved for captions. Build the layout for the full 1080 design height: `stack(lines, { grow: true })` sets a short list big enough to fill it; a quote is as big as its width allows.
- Burned-in captions (config `captions`) are only for the final render, so they are left as they are and the preview has no caption strip. The old `qa.captionZone` rule is untouched. When a video burns captions, check by eye that no content sits where they land.
- A hold stays still. `motion.drift` and `motion.peakDrift` are 0 by default; a channel may set a small rate, which is centred on the shot's middle so the layout keeps its margin. A deliberate camera move between two ideas is the `Camera` transition, declared on the shot with a cause.
- Scenes take the kit's token table as the `tokens` prop and the voice's word times as the `times` prop (`[{ word, at }]`, seconds from the shot start, written by the build). Land a line or a card on its word with `startsFor(text, times)` and `onVoice`. A word the voice did not say has no time, so the scene falls back to its own step.
- Checks: `frame-height` warns when a shot's content spans under 85% of the frame height (`qa.height`). `backdrop-mismatch` warns when a shot's edge colour is off the video's most common one (`qa.backdrop`). Both live in `tools/roughcut/lib/qa-height.mjs` and `qa-backdrop.mjs`. `camera-move` flags a whole-picture move over the beat; it allows the config drift rate (0 by default), a beat with `peak`, and a shot that declares a `camera` transition with a cause.

## Write a HyperFrames scene

For a 3D shot, load `skills/3d/` first: the channel's 3D look, the camera, the materials and light, the build steps and what QA skips. It sits on top of this section.

A HyperFrames scene is a folder `tools/motion/hf/<Scene>/` with a `scene.mjs`. The shot names it with `"composition": "<Scene>"` (there is no engine to choose) ([render-motion-graphics.md](render-motion-graphics.md#hyperframes-scenes)). `hf/IntoTheScreen/` is the worked example, `hf/TestCard/` the smallest one.

`scene.mjs` exports `build(props, ctx)` (it may be async). It returns `{ files }`: project paths mapped to text, a Buffer, or `{ file: '/abs/path' }` (copied in, for big files such as clip frames). `index.html` must be among them. The props are baked into the HTML at build time; there are no engine variables.

- `props`: the shot's props with defaults, theme and format, as the engine hands them to a scene. A media prop (`file:`, `dir:`, `frame:`) is already an `_assets/...` name, which is also its path in the project, so `<img src="./${props.image}">` works.
- `ctx.width`, `ctx.height`, `ctx.fps`, `ctx.seconds`: the frame the profile renders (draft 1280x720, final 3840x2160) and the shot's length. The page must write them into its root. The render is checked after the fact and a wrong size, fps or frame count stops with a sentence.
- `ctx.look`: config `look.motion` (or the shot's own theme). Colours and faces come from it, never from literals in the scene. A device's own colour (the grey of a TV) is part of the device.
- `ctx.media`: `{ '_assets/x.mp4': '<absolute path in the project>' }`. The copies are already there when `build` runs, so it can read a clip's length or a picture's size. They are copies (a clone on APFS), so a write to one never reaches the owner's file. `build` must not return a file at a media path; that stops the render.
- `ctx.scratch`: an empty folder outside the project, removed after the shot. Write big made files there and return them as `{ file }`.
- Nothing in the files may point outside the project: no absolute paths, no network URLs. Everything the page loads is a project file.

The shared parts are in `tools/motion/hf/_shared/`. A scene that names `_shared` anywhere gets the whole folder in its render key, so editing a shared file re-renders it.

- `stage.mjs`: `page(ctx, { head, css, body, script })` writes the page with the root at the frame's size, fps and length, the look's backdrop, and a paused GSAP timeline `tl` that spans the shot. `vendor()` gives the pinned GSAP. `esc()` escapes text for HTML.
- `kit.mjs`: the stage of the kit scenes. `kitPage(ctx, { tokens, body, css, script })` adds the embedded faces, the look as CSS variables (`--c-*`, `--h-*`, `--light`, `--glow`, `--shadow`), the one backdrop, grain, and the 1920 x 1080 design box scaled to the frame; `body` is in design units. `wordsHtml`, `headingHtml`, `surfaceHtml` (shaded from one light, `hero` for the one faint glow) and `enterAttrs` write the pieces, every start time as a `data-*` attribute. `await kitFiles()` gives the files the page loads. `kit-browser.mjs` turns the attributes into tweens with the kit tokens and curves.
- `three.mjs`: `await threeFiles()` gives the pinned three.js as one browser script plus `three-stage.js`; `threeHead('own.js')` gives the script tags for `page({ head })`.
- `three-stage.js` (in the page, `window.ThreeStage`): the 3D look the owner picked on 2026-11-13. `renderer()` (ACES tone mapping, sRGB output, soft shadows, a supersample), `environment()` (a dim studio for reflections), `lightRig()` (warm key with a shadow, cool rim, soft fill), `sweepRoom()` (the room in the look's backdrop colours, never shifted by light), `contactShadow()`, the materials `plastic()`, `satin()`, `rubber()`, `glass()`, `emitter()`, `halo()`, `pixelScreen()` (real pixels, nearest neighbour, never tone mapped), `grain()` (drawn last, seeded by the frame number), `push()` (one straight push in on a log curve that lands on a moving frame), `frames()`, `onSeek()` and `ready()`.
- `clip.mjs`: `clipInfo(file)` and `clipFrames(...)`, one PNG per shot frame from a video, so a 3D texture and a full-frame picture run on one clock.

Colours: HyperFrames scene code takes every colour from the look (`ctx.look`, `hf/_shared/look.mjs`) and the tokens, never a literal. `tools/motion/lib/palette.mjs` scans every `.mjs`, `.js`, `.html` and `.css` file under `tools/motion/hf/` for `#rgb`, `#rrggbb` (and the 4 and 8 digit forms), and for `rgb(`, `rgba(`, `hsl(` and `hsla(` with a number first. The test fails with the file, line and literal. Comment lines are skipped. The exempt list is `IntoTheScreen/` and `_shared/three-stage.js` (the 3D stage). An id that reads as hex (`#face`) is flagged too, so rename it. A whole quoted string that is a colour word (`'Gold'`, `"tan"`) is flagged on purpose, even as text; scene text comes from props, so this is rare. For a see-through look colour write `rgb(from var(--shadow) r g b / 0.3)`, as `kit.mjs` does. Any other relative colour (a named or hex origin, a changed channel) is flagged.

Drawing rules (the engine renders frames out of order, in several browsers at once):

- Draw only from the seek time: `ThreeStage.onSeek(t => ...)`. No `requestAnimationFrame`, timers, clock reads or `Math.random`; seed anything random with `ThreeStage.seeded(n)`.
- Put setup the engine must wait for (shader compiles, the first frame) in `ThreeStage.ready('root', promise)`.
- In custom GSAP animation, give a tween an explicit start and end with `fromTo` where its initial state matters. If a later `fromTo` touches a property already animated on the same element, keep it from drawing early (`immediateRender: false`); `kit-browser.mjs` plans this for kit tweens. Check the same frame after seeking forwards and backwards. Do not mix a CSS transform with GSAP's transform on the same element: put one on an inner wrapper instead.
- The last visible frame is before the shot's end time. Land any end state the viewer must see by that frame, and inspect it; do not assume a state reached exactly at `ctx.seconds` appears in the render.
- Fonts: the render key covers only files the scene ships. A system font or a network font can change under the render without a re-render, and a network font breaks offline renders. Put the font files in `_shared/` (or the scene folder), return them in `files` and load them with `@font-face` from the project.

### GSAP plugins in a scene

Use the official GSAP Plugins skill as a reference when a shot calls for a plugin. yt pins GSAP 3.13.0 in `tools/motion/package.json`. Check examples against that version. For example, MorphSVG's `smooth` option requires 3.14 or later. [GSAP Plugins skill](https://github.com/greensock/gsap-skills/blob/aed9cfd3277740755f6bfc1155c7aa645403b760/skills/gsap-plugins/SKILL.md)

Return the plugin's browser file from the pinned `gsap/dist/` package in the scene's `files`. Load it by relative path in `page`'s `head`, after GSAP core, and register it before adding tweens to the paused timeline. Include only the plugins the scene uses. Follow the video's approved ease and durations.

- Use MotionPath when the viewer should see the subject follow a specific route. Draw the guide from the same path used for travel. Check the subject's anchor and heading at departure and arrival, and keep the whole subject in frame along the route.
- Use MorphSVG when a visible object becomes another. Animate the folds, seams, or other details on their own paths if they need to stay visible through the change. Check the frames just before and after the morph as well as the middle, including after seeking backwards. [Local MorphSVG helper](morph-a-shape.md)

### Check the scene

Props are checked before a render: add the scene to `HF_CHECKS` in `tools/motion/lib/props.mjs`, so a missing or wrong prop stops with a sentence (`IntoTheScreen: needs clip`). Give a new scene its own name: `defaults` in `motion.json` are keyed by name.

Look at stills before the video: `yt motion render --only <name> --still --at 1,5,<just after a cut>`. For a 3D shot, put the stills next to the reference it follows at the same times. Then render the draft, and the final once the cut is locked.

QA runs `late-element`, `heading-overlap`, `card-row` and `one-stagger` on a HyperFrames beat, from the scene's own `itemTimes` and heading box (see [render-motion-graphics.md](render-motion-graphics.md#hyperframes-scenes)). A new scene that exports no `itemTimes` gets the default step times, so its timing is on you and the stills. The honesty and text rules still run (`quote-source` on a shot named `Quote`, `illustration-label`, `banned-design-word`, `privacy-props`), and so do the rules on the rendered file (`camera-move`, `loudness-step`, `backdrop-mismatch`, `frame-height`). A scene with a camera move gets a `camera-move` warning unless its beat is a `peak` or the shot declares a `camera` transition with a cause.

A failed draw (a frame that does not decode) fails its own seek only; `ThreeStage.onSeek` starts the next seek from a clean queue, so the render's error names the bad frame instead of every frame after it.

The engine is only ever run as `hyperframes render` and `hyperframes snapshot` (and `--version`). The command guard denies every other subcommand, since they reach the network or an account. It does this everywhere: in a video folder and in this repo, where `tools/motion` has the CLI installed. It sees through `npx`, `pnpm dlx`, `bunx`, `npm exec`, wrappers (`timeout`, `nice`, `stdbuf`, `arch`, `watch`, `caffeinate`, `taskpolicy`, `parallel`, `script`, `find -exec`) and `node`, `bun` or `deno` when the script they start is the package's own bin or entry file. A word that only names the package (`node tools/roughcut/roughcut.mjs hyperframes cut.json`, `grep -r hyperframes docs`) is not a call.

Two more calls pass. `hyperframes telemetry disable` only saves the opt-out to `~/.hyperframes/config.json`; `telemetry enable` stays denied. `yt doctor` warns until that file says `telemetryEnabled: false`, and its fix is `npx hyperframes telemetry disable`, run inside `tools/motion`. Our own renders set `HYPERFRAMES_NO_TELEMETRY` anyway; the opt-out covers a hand-run CLI.

npm commands that only read stay allowed: `npm ls hyperframes`, `npm view hyperframes`, `npm why hyperframes`, `npm outdated`, and `npm ci`. Installing or updating the package by name (`npm install hyperframes@x`) is denied, and so is a call that names a version other than the pin (`npx hyperframes@latest`). To change the version, edit the pin in `tools/motion/package.json`, run `npm install` with no package name in `tools/motion`, then commit the lockfile. (`npm ci` refuses while the lockfile is out of step with the pin.) A render key holds the installed versions of hyperframes, gsap, three, postprocessing, n8ao and esbuild, and a render stops with "run npm ci in tools/motion" when one differs from its pin.

### One render at a time, eight threads

A render also takes one of the two shared heavy-job slots, and proxy builds, drafts and full test runs take the others (see draft-and-proxy-loop.md). Every video render holds one shared render lock, so two sessions never render at once (`tools/core/lib/render-lock.mjs`). The lock is a folder, `~/Movies/yt/_stage-sheet/shorts-motion/.render-lock`, or the one `YT_RENDER_LOCK` names. A shell script takes the same folder with `until mkdir <lock> 2>/dev/null; do sleep 15; done` and removes it after. Inside, `owner.json` says which process holds it, since when and for what. A render that finds the lock taken waits and prints one line a minute. A lock whose process is gone is taken over. A still takes no lock. When a shell already holds it (before `npm test` or a long build), set `YT_RENDER_LOCK_HELD=1` so the renders inside don't wait for it.

HyperFrames runs its own ffmpeg with `-threads` set to every core. Our renders point it at `tools/motion/bin/ffmpeg-capped` (through `HYPERFRAMES_FFMPEG_PATH`), which turns any `-threads` over 8, or 0, into 8 and hands the rest to the real ffmpeg. `YT_FFMPEG_THREADS` changes the cap. An ffmpeg you named in `HYPERFRAMES_FFMPEG_PATH` yourself is the one the wrapper runs.

The guard reads the command line. It can't see a call hidden in an interpreter string (`node -e "..."` that builds the command at run time), inside a script file, or in a command name made at run time. Don't write one: the renderer in `tools/motion/lib/hf.mjs` is the only caller.

## Brief for the motion designer agent

Copy it, fill the angle brackets, send it. End it with the last line, always.

```
Scene: <name of the beat and its cut-list number, with timeline times>
The idea: <one plain sentence a stranger understands>
Three visual ideas, the pick and why: <three lines and the reason>
The hero: <the one thing the eye follows>
What it must show: <one sentence, from the record: what is on screen and why>
Kit pieces: <for example Stage, Surface level 2, Enter tile, Words with times, Mark>
Reference: <path to the strip or recording, and the moment in it, in its own time>
Numbers measured from it: <duration, curve, stagger, drift, hold, as numbers>
Voice times: <the words file, or the lines with their start times>
Hold times: holdFor(words) for every text, from config
Transitions: <none (hard cut) or the type and the cause>
Props kept: <the props that must still load from motion.json>
Do first: a 20 second loop of <the hardest moment>. Then three versions, self-reviewed for equal stagger.
Report: the idea sentence, timeline times of each move, the stills you looked at, anything you were unsure about.
Ask me as many questions as you need before you start.
```

Two more habits: `motion.json` is edited under its lock when two designers share a folder ([lock-motion-json.md](lock-motion-json.md)), and a highlight on a moving unit follows a track ([track-an-object.md](track-an-object.md)).
