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
```

- `recipes` lists what is saved.
- `prompt` prints the composed text. The same recipe gives the same text in the terminal and on the page. A still target leaves out camera, transition, animation and sound pieces and says so in the text.
- `use` runs in a video folder (one with `video.json`). It writes `recipe` (id, name, target, length and the composed prompt) into the folder's `motion.json`. If there is no `motion.json` it starts one from the project template. Outside a video folder it refuses. The motion-craft skill and the editor read `recipe` when it is set.

## On the page

```
yt motion library
```

It prints a link. Open it in the browser on this Mac. It works offline, listens on 127.0.0.1 only, and stops after 30 minutes with no use.

(The page part of this how-to is finished with the page: chips, search, the strip, drag and drop, generate, save.)

## The pieces behind it

- `tools/motion/lib/library/compose.mjs`: the composer (`compose`, `clashesOf`, `suggest`). Pure code with no imports, so the page loads the same file the terminal uses. Section order is style, light and grade, type, camera, lens, animation, transition, sound.
- `tools/motion/lib/library/catalog.mjs`: loads and checks the files.
- `tools/motion/lib/library/server.mjs`: the page server.
- `assets/motion-library/previews.json`: the preview kinds the page draws and their params.

## Add or change a component

1. Add or edit `assets/motion-library/components/<id>.json`. The file name is the id.
2. Give every number a source and a tag. If you have no source, tag it UNVERIFIED.
3. Run `yt doctor` (the "motion library" line) or `YT_TEST_JOBS=4 taskpolicy -c background node tools/core/run-tests.mjs 'tools/motion/test/library-*.test.mjs'`. They fail on a schema break, a clash or `goes` id that is not in the library, bad preview params, an em-dash, or the runtime's name.
