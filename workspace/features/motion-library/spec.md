# Motion library: the light table

## Why

The owner wants one place to browse motion design components (styles, camera moves, lenses, transitions, animations, light and grade, type, sound). They want to pick several, stack them, and get one full prompt they can reuse. Owner, in their words: "I browse the style, animations, transitions etc. Pick one, it generates a comprehensive full prompt that I can reuse. So I can tell the yt or use command to set this prompt manually". And: "it should feel like constructor where I append different components to one prompt (D&D will help). At the end run generation for the new prompt summarizing all components. Also for each component there should be category, name description, examples. You also suggest what to add". Categories show as chips. The look is the light table (picked 2026-11-18 from three working mockups). Examples are the small built previews inside each frame ("enough for examples").

## Goals

- A local page, opened with `yt motion library`, in the light table look of `ref/dir-c-light-table.html`.
- Category chips (multi-select, with counts) and search over the catalog.
- Drag a frame (or press a key) to add it to the strip. Drag to reorder, remove with a key or a button.
- Each component shows its category, name, description, a built preview that plays on hover or focus, its prompt piece, its numbers with their source, examples (named reference works, text only), and a channel rule note.
- Clash warnings in the strip (two camera moves in one shot, pixel art with motion blur, and so on) and a "suggested to add" row.
- Target (video model shot, HyperFrames scene, still) and shot length as inputs.
- Generate builds one prompt from the strip: a one-line summary of the whole look first, then one section per category, in a fixed order, with the numbers kept. A still target leaves out camera, transition, animation and sound pieces and says so.
- Save the strip as a named recipe. `yt motion use <name>` hands it to the video in the current folder, so the editor and the motion agents build from it.

## Non-goals

- No stills or clips from real works. No downloads, no licences to track.
- No agent rewrite inside the page. The composer is plain code, so the same strip always gives the same prompt. The owner can still ask an agent to rework a prompt afterwards.
- No lint of rendered motion against a recipe (later, from the research report's feature list).
- No hosting. 127.0.0.1 only.

## Anti-goals

- A generic component gallery look. The light table mockup is the quality bar.
- Rule notes that block. A style that breaks a channel rule is still in the library. The note warns, and the owner decides per video.
- Numbers without a source. A number with no source is tagged UNVERIFIED and shown that way.

## Constraints

- Node ESM in `tools/motion/`, no new framework, no build step. Follow the existing local page pattern in `tools/audio/lib/sfx-server.mjs` (127.0.0.1, random token path, idle stop) and open the page the way the sound pages do.
- Works offline: vendor the three fonts (Big Shoulders Display, Newsreader, JetBrains Mono, all OFL) under the page's own folder, with their licence files.
- Plain words in every string the owner sees. No em-dashes anywhere in UI text or data. Never the AI vendor's name or its instructions filename.
- Motion in the page follows the design-craft budget: UI motion under 300 ms with ease-out, hover previews only, `prefers-reduced-motion` stops the previews and the develop reveal.
- Tests with `node tools/core/run-tests.mjs`, under `taskpolicy -c background` with `YT_TEST_JOBS=4`.

## Approaches considered

1. Light table page plus a deterministic composer shared by the page and the CLI (picked). The same strip gives the same prompt, it works offline, and it can be tested.
2. Page plus an agent call that rewrites the stack into prose. Reads nicer, but it costs tokens, needs a key and gives a different prompt each run. Left for later, on top of approach 1.
3. CLI only, recipes edited by hand. Cheapest, but it drops what the owner asked for (browse, drag, chips).

## Data

All JSON, one file per entry, checked by a schema in `schema/`.

- `assets/motion-library/components/<id>.json`: `id`, `cat` (one of: style, camera, lens, transition, animation, light-grade, type, sound), `name`, `desc`, `piece` (the prompt words), `numbers` [{ `v`, `src`, `tag`: MEASURED | CONVENTION | OPINION | UNVERIFIED }], `examples` [{ `label`, `ref` }], `preview` (a preview kind the page knows how to draw, plus its params), `rule` (ok | warn), `ruleNote`, `goes` [ids that go well with it], `clashes` { id: reason }, `house` (true for the channel's own defaults, such as flat stage and hard cut).
- `assets/motion-library/recipes/<id>.json`: `id`, `name`, `target`, `lengthSec`, `components` [ids in strip order], `created`, `prompt` (the composed text at save time, for reading), `note` (optional).
- Seed: start from the 24 components in `ref/motion-data.js` (convert their category names to the ids above). Then add from the research report the research report "Motion design library full coverage" in the owner's reports folder until each category has at least 6 components and the catalog has 60 or more. Entries with real numbers go first (pixel art timings, on-twos, bleach bypass, lens math, Material springs, the token proposal in "Recommended design"). Everything else is tagged UNVERIFIED. Each entry names its source.

## The composer

`tools/motion/lib/library/compose.mjs`, pure functions, imported by the CLI and served to the page as an ES module.

- `compose({ components, target, lengthSec })` returns `{ summary, sections: [{ cat, text }], dropped: [{ id, why }], clashes: [...], text }`.
- `clashesOf(components)` and `suggest(components, catalog)` for the page and the CLI.
- Section order: style, light-grade, type, camera, lens, animation, transition, sound. The summary is one sentence built from the style and the strongest pieces.
- Numbers keep their values and units. UNVERIFIED numbers keep the word "about".

## Commands

- `yt motion library` starts the page server and opens it. It prints the URL.
- `yt motion recipes` lists the saved recipes.
- `yt motion prompt <recipe> [--target video|hyperframes|still] [--length <sec>]` prints the composed prompt.
- `yt motion use <recipe>` in a video folder writes the recipe id and its composed prompt into the folder's `motion.json` under `recipe`. It prints what it wrote. It refuses outside a video folder.
- The motion-craft skill and the motion agent briefs read `motion.json`'s `recipe` when it is set.
- `yt doctor` (or the tests) fails on a component or recipe file that breaks the schema, points a clash or `goes` at a missing id, or holds an em-dash.

## The page

Port `ref/dir-c-light-table.html` into `tools/motion/library/ui/` (html, css, js split as the builder sees fit). Keep its look and behaviour. Change only what the move needs:

- Read the catalog from the server (`GET <token>/api/components`), not `motion-data.js`.
- Use `compose.mjs` for generate, clashes and suggestions.
- Save recipes through the server (`POST <token>/api/recipes`), not browser storage. List and load saved recipes. Browser storage only for small conveniences (last chips, last target).
- Show the exact `yt motion use <id>` line after a save, with a copy button.
- Fix the mockup's weak spot: at 1100 by 800 the strip leaves room for only about 1.5 rows of frames.

## Left to the builder

File split inside `tools/motion/library/`, the preview kinds and their drawing code, the port number logic, the summary wording, test layout.

## Done means

- `yt motion library` opens the light table with the full seeded catalog, offline.
- Drag, reorder, clashes, suggestions, generate and save work in a real browser, with no console errors, at 1440 and 1100 wide.
- `yt motion prompt` and the page give the same text for the same recipe.
- `yt motion use` writes into `motion.json` in a test video folder, never into a real one during tests.
- Schema checks, composer tests and server tests pass. The full suite passes.
- A how-to in `docs/how-to/` (browse the motion library and use a recipe).
