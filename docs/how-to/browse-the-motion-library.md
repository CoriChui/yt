# Browse the motion library and use a recipe

Use this when you want a look for a motion shot, a Short or a video model prompt, and you would rather pick pieces than describe them. The library holds styles, camera moves, lenses, transitions, animations, light and grade, type and sound. You stack a few, get one prompt, and save the stack as a recipe a video can use.

## What is in it

- One JSON file per component in `assets/motion-library/components/`, checked by `schema/motion-component.schema.json`. Each has a category, a name, a description, the prompt words (`piece`), numbers with a source and a tag, text-only examples, a preview, a channel rule note, and links to components that go well with it or clash with it.
- Every number is tagged MEASURED, CONVENTION, OPINION or UNVERIFIED. A number with no real source is UNVERIFIED, and the prompt keeps the word "about" for it.
- A rule note warns. It never blocks. A style that breaks a channel rule stays in the library, and you decide per video.
- Saved recipes live in `assets/motion-library/recipes/`, checked by `schema/motion-recipe.schema.json`.

## From the terminal

```
yt motion recipes
yt motion prompt <recipe> [--target video|hyperframes|still] [--length <sec>]
yt motion use <recipe>
yt motion suggest "<what the shot says>" [--screen] [--pick id,id,...]
```

- `recipes` lists what is saved.
- `prompt` prints the composed text. The same recipe gives the same text in the terminal and on the page. A still target leaves out camera, transition, animation and sound pieces and says so in the text.
- `use` runs in a video folder (one with `video.json`). It writes `recipe` (id, name, target, length and the composed prompt) into the folder's `motion.json`. If there is no `motion.json` it starts one from the project template. Outside a video folder it refuses. The motion-craft skill and the editor read `recipe` when it is set.

## Start from a suggestion

Use this when there is no recipe yet and you know what the shot says.

```
yt motion suggest "the terminal zooms to the build result" --screen
yt motion suggest "a slow reveal of the finished city" --pick dolly-in,film-grain
```

- It reads the catalog, the channel of the video you are in (the default channel outside a video folder) and your sentence. No model is called, so the same sentence gives the same stack.
- It picks at most one component per category, only where a word of your sentence matches the name, tags or description. A pair that goes together ranks higher. `--screen` ranks components tagged `screen` higher.
- It never picks a component with a rule warning, and never two that clash. It lists the best warned matches it left out, so you can add one with `--pick` if you accept the rule note.
- `--pick` names your own components. They go first. An unknown id or two picks that clash stop the command with the reason and save nothing. A pick with a rule warning is kept, and its line shows the warning.
- It saves a draft recipe (status `draft`, your sentence kept in `shot`) with the normal recipe save. The light table lists it with "draft", and it prints the stack with one line of why per pick and the `yt motion prompt <id>` line to run next.

## On the page

```
yt motion library
```

It prints a link. Open it in the browser on this Mac. It works offline, listens on 127.0.0.1 only, and stops after 30 minutes with no use.

- The contact sheet shows every component as a film frame. The chips filter by category (pick several), and the search box finds a name. Press `/` to jump to it.
- A preview plays only while you hover or focus a frame. With reduced motion on, it stays a still.
- Click a frame to see it in the loupe on the right: the prompt piece, numbers, examples, the rule note, what it goes with and what it clashes with.
- Drag a frame into the strip, or press its plus, or focus it and press A. Drag inside the strip to reorder. With a strip frame focused, Alt and the arrow keys move it and Delete takes it out.
- Clashes show in red under the strip. They warn, they never block. The buttons next to them suggest pieces that go with what you have.
- Pick the target and the length, then Generate prompt. Copy prompt gives the exact text `yt motion prompt` prints for the same recipe.
- Save as recipe asks for a name and saves through the server. It then shows `yt motion use <id>` with a copy button. If the name is taken, it asks before it replaces the old one.
- The saved recipes button opens the list. Click one to load it into the strip.
- If a library file is broken, a small "problems" button shows the list. The page still works with the rest.

## The pieces behind it

- `tools/motion/lib/library/compose.mjs`: the composer (`compose`, `clashesOf`, `suggest`). Pure code with no imports, so the page loads the same file the terminal uses. Section order is style, light and grade, type, camera, lens, animation, transition, sound.
- `tools/motion/lib/library/catalog.mjs`: loads and checks the files.
- `tools/motion/lib/library/server.mjs`: the page server.
- `assets/motion-library/previews.json`: the preview kinds the page draws and their params.

## Add or change a component

1. Add or edit `assets/motion-library/components/<id>.json`. The file name is the id.
2. Give every number a source and a tag. If you have no source, tag it UNVERIFIED.
3. Run `yt doctor` (the "motion library" line) or `YT_TEST_JOBS=4 taskpolicy -c background node tools/core/run-tests.mjs 'tools/motion/test/library-*.test.mjs'`. They fail on a schema break, a clash or `goes` id that is not in the library, bad preview params, an em-dash, or the runtime's name.
