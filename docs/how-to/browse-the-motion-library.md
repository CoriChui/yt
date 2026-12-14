# Browse the motion library and use a recipe

Use this when you want a look for a motion shot, a Short or a video model prompt, and you would rather pick pieces than describe them. The library holds styles, camera moves, lenses, transitions, animations, light and grade, type and sound. You stack a few, get one prompt, and save the stack as a recipe a video can use.

## What is in it

- One JSON file per component in `assets/motion-library/components/`, checked by `schema/motion-component.schema.json`. Each has a category, a name, a description, the prompt words (`piece`), numbers with a source and a tag, text-only examples, a preview, a channel rule note, and links to components that go well with it or clash with it.
- Every number is tagged MEASURED, CONVENTION, OPINION or UNVERIFIED. A number with no real source is UNVERIFIED, and the prompt keeps the word "about" for it. UNVERIFIED is how the library marks weak evidence: a blog figure, a search summary, or a value no tool publishes. The loupe shows an Unverified mark before its source, and `yt motion suggest` adds "some numbers unverified" to the reason for a pick that has one.
- A rule note warns. It never blocks. A style that breaks a channel rule stays in the library, and you decide per video.
- Saved recipes live in `assets/motion-library/recipes/`, checked by `schema/motion-recipe.schema.json`.

## From the terminal

```
yt motion recipes
yt motion prompt <recipe> [--target video|hyperframes|still] [--length <sec>]
yt motion use <recipe>
yt motion suggest "<what the shot says>" [--screen] [--pick id,id,...]
yt motion suggest "<what the shot says>" --references [--screen]
yt motion suggest --references
```

- `recipes` lists what is saved.
- `prompt` prints the composed text. The same recipe gives the same text in the terminal and on the page. A still target leaves out camera, transition, animation and sound pieces and says so in the text.
- `use` runs in a video folder (one with `video.json`). It writes `recipe` (id, name, target, length and the composed prompt) into the folder's `motion.json`. If there is no `motion.json` it starts one from the project template. Outside a video folder it refuses. The motion-craft skill and the editor read `recipe` when it is set.

## Find a reference for one shot

Describe the change the viewer needs to see. For example, run `yt motion suggest "show what changed between two aligned before and after captures" --references`. It searches the local components and upstream indexes. It prints up to three matches, including any rule warnings and the first two examples for each. With no description, it lists the sources and their counts. This lookup only reads the catalogs.

The indexes cover the Shotcraft gallery, Motionmaxxing's guides and review tools, iArt's core and specialist packs, the 43 Garden Motion Showreel style cards, and the 99 Lemo-Opuscar film styles. Shotcraft links include recipe cards and preview variants. Lemo-Opuscar links include the demo films and pinned style guides. A matched reference with an equivalent yt component points to that component. Open a Garden card when its movement or visual structure fits the shot. Each card gives recognizable traits and common mistakes. [Shotcraft index](../../assets/motion-library/references/shotcraft.json) · [Motionmaxxing index](../../assets/motion-library/references/motionmaxxing.json) · [iArt index](../../assets/motion-library/references/iart.json) · [Garden index](../../assets/motion-library/references/garden.json) · [Lemo-Opuscar index](../../assets/motion-library/references/lemo-opuscar.json)

Use a source preview to see how the move works. If the choice could change what the viewer understands, compare short drafts with matching material and timing. Keep reusable techniques in the library with the reason to use them and a source or working example. Add similar treatments as examples on the existing component.

## Start from a suggestion

Use this when there is no recipe yet and you know what the shot says.

```
yt motion suggest "the terminal zooms to the build result" --screen
yt motion suggest "a slow reveal of the finished city" --pick dolly-in,film-grain
```

- It reads the catalog, the channel of the video you are in (the default channel outside a video folder) and your sentence. No model is called, so the same sentence gives the same stack.
- It picks at most one component per category, only where a word of your sentence matches the name, tags or description. A pair that goes together ranks higher. `--screen` ranks components tagged `screen` higher.
- Run in a video folder, it saves the draft in that folder under `motion-drafts/recipes/`, and `yt motion recipes`, `prompt` and `use` find it from there. Outside a video folder it saves into the library's recipes folder.
- It never picks a component with a rule warning, and never two that clash. It lists the best warned matches it left out, so you can add one with `--pick` if you accept the rule note.
- `--pick` names your own components. They go first. An unknown id or two picks that clash stop the command with the reason and save nothing. A pick with a rule warning is kept, and its line shows the warning.
- It saves a draft recipe (status `draft`, your sentence kept in `shot`) with the normal recipe save. The light table lists it with "draft", and it prints the stack with one line of why per pick and the `yt motion prompt <id>` line to run next.

## On the page

```
yt motion library
```

It prints a link. Open it in the browser on this Mac. It works offline, listens on 127.0.0.1 only, and stops after 30 minutes with no use.

- The contact sheet shows every component as a film frame, about three to a row on a wide window, two on a laptop and one on a narrow one.
- The switch at the top shows All, Screen recording or Scene, from each component's `scope`. A component with scope `both` shows under both options, so their counts add up to more than All. Each option shows its count. The page remembers your pick in this browser.
- The chips filter by category (pick several), and the search box finds a name. Press `/` to jump to it. The switch, the chips and the search narrow the sheet together.
- Every preview on screen plays on its own and loops. The last moment of each loop fades into its first frame, so the restart doesn't jump. The ones scrolled out of view pause, and the small ones draw at 30 frames a second so a full sheet stays light. The big preview in the loupe plays at the full rate. With reduced motion on, they all stay stills.
- Click a frame to see it in the loupe on the right: the prompt piece, numbers, examples, the rule note, what it goes with and what it clashes with.
- Drag a frame into the strip, or press Add on its card, or focus it and press A. Add puts it at the end of the strip once. On a frame that is already there it shows its number and points at its slot instead. Drag inside the strip to reorder. With a strip frame focused, Alt and the arrow keys move it and Delete takes it out.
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
- `tools/motion/library/ui/live.js`: live previews. They play a component's own preview params on a made-up subject (an app window, a code editor, a terminal, a dusk film frame, a desk with a toast, a small game scene). The subjects and the kinds each can show are listed under `live` in previews.json.

## Add or change a component

1. Add or edit `assets/motion-library/components/<id>.json`. The file name is the id.
2. Give every number a source and a tag. If you have no source, tag it UNVERIFIED.
3. Set `scope`: `screen` (made for screen recordings), `scene` (designed motion scenes) or `both`. The rule: style, type, sound and transition are `both`, except looks that hide or restyle the screen (3D flips, film damage, puffy or flickering type), which are `scene`. Camera, lens, light and grade, and animation are `scene`, except moves that work on a flat picture (pan, zoom, push, framing, shot sizes), overlay motion (slides, scales, springs, staggers) and the faint finishing layer (grain, vignette, bloom), which are `both`. Recording techniques (cursor, zoom, window frame, privacy patch) are `screen`. `tools/motion/test/library-integrity.test.mjs` names every exception. The loader turns `screen` and `both` into the `screen` tag that `yt motion suggest --screen` and `yt doctor` read, so never write that tag by hand.
4. To play it on a real-looking subject, add `"live": { "subject": "app" }` next to `kind` in its preview. Pick a subject whose `kinds` in previews.json include the preview's kind. A type preview can add `"text"` (up to 3 words) and a pixels preview a `"palette"` of hex colours. If the subject cannot show those params (a camera orbit, say), the page draws the plain preview instead.
5. Run `yt doctor` (the "motion library" line) or `YT_TEST_JOBS=6 taskpolicy -c utility node tools/core/run-tests.mjs 'tools/motion/test/library-*.test.mjs'`. They fail on a schema break (a missing `scope` included), a clash or `goes` id that is not in the library, bad preview params, an em-dash, or the runtime's name.
