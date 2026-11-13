# Signature 3D shots

Five shots that fit "agents build real things", from the report `2026-11-13-hyperframes-3d-seedance.md` (section B6). One is built. The other four are recipes, not code: nothing below exists in the repo until someone builds it, and each needs the owner's yes on its idea and its stills like any designed shot.

Each one keeps the rules in [SKILL.md](SKILL.md): real data or real pixels, one hero, one move with a cause, a hard cut, colours from the look.

## 1. Into the screen (built)

The real game or app plays on a small 3D device. One slow push in, then a hard cut to the same footage at full frame.

- Scene: `tools/motion/hf/IntoTheScreen/`, device `crt-grey` (`tools/motion/hf/IntoTheScreen/crt-grey.js`).
- Props: `clip` (a video), `clipStart`, `cutAt` (default 85% of the shot), `device`. All of them in `docs/how-to/render-motion-graphics.md`.
- Use: the launch moment, at most once a video.
- A new device (a handheld, a cartridge) is a new file beside `crt-grey.js` that sets `window.Devices[name]` and returns its group, its screen material, its glass, its centre, its screen centre and its footprint, like `crt-grey.js` does. Add it to `DEVICES` in `tools/motion/hf/IntoTheScreen/scene.mjs` and its name to `HF_CHECKS` in `tools/motion/lib/props.mjs`.

## 2. Commit city (not built yet)

The session's git log as a field of blocks. Height is lines changed, colour is the test result (the look's `match` and `fail`). The camera tracks along time and lands on the commit the voice names.

- What is real: every block is one real commit, from `git log --numstat`, and its colour comes from the real test log. Nothing is added, merged or smoothed. A number is spoken only when the picture shows it.
- Build: one `InstancedMesh` for the blocks, matte plastic, the stage's light and room. The data is read in `build()` and baked into the page.
- Camera: one track along the time axis, landing on the named commit. The heading says what the picture is.
- The report puts it at about a day the first time, then minutes per video.

## 3. The line that mattered (not built yet)

A real terminal frame from the session's cast, split into rows on thin slabs in depth. A focus pull racks from the scrollback to the one line that matters.

- What is real: the rows are pixels from a real cast frame, drawn into a canvas texture, never retyped.
- Needs depth of field, which the stage does not have yet (see [SKILL.md](SKILL.md), "The look").
- A highlight on footage stays an underline (`docs/decisions/0003-highlight-is-an-underline.md`); the focus does the pointing, not a glow.
- The report puts it at about a day.

## 4. The world, as a miniature (not built yet)

The game's real level data (a tilemap or JSON from the repo) built up into a small voxel diorama, then a hard cut to real gameplay of that level.

- What is real: every block comes from the level file. Nothing is made up to fill gaps.
- Camera: the report suggests a 60 to 90 degree orbit. The channel rule is one straight move, so an orbit needs the owner's yes first.
- The report suggests Blender for the best look. The framework only renders through HyperFrames today, so a first version would be three.js with the stage's materials.
- The report puts it at one to two days the first time.

## 5. The cursor ident (not built yet)

The channel's green chevron and block cursor as a small physical object: matte ceramic, the cursor emissive. It blinks twice and holds 0.8 s. It works as the end card and as the loop seam for Shorts.

- It is a brand asset, so its look, its colours and where it goes are the owner's calls.
- The report suggests rendering it once in Blender with an alpha channel and keeping it as an asset. The framework has no Blender path; ask the owner before building one.
- The report puts it at one to two days, once.
