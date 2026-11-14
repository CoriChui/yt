# Remotion phase-out: every motion shot on HyperFrames

On 2026-11-13 the owner said "We don't want to use renotion". Asked how far to take it, they said yes to a phase-out:
- New shots use HyperFrames only.
- The kit, the QA rules and the voice sync are ported into the foundation.
- Remotion is deleted last, so old videos can still re-render until then.

On the look, the owner said "yes, go" to this:
- Each shot type is copied one-to-one, keeping its props, layout and timing.
- The shared stage gets one look upgrade, approved once on a single sheet.
- Bigger redesigns come later, one shot type at a time, only where the owner asks.

On 2026-11-14 the owner found the first sheet's look still dull ("look dull", after a bright blue-stage reference video) and asked for brighter, more colourful, more interesting. Shown three themes on real ep1 lines (`~/Movies/yt/_stage-sheet/themes/sheet-themes.png`), they picked "A blue stage". That is now the shared stage look (see below).

Stage 1 (the adapter, `workspace/features/hyperframes-3d/spec.md`) is in main. The inventory this spec is built on is `2026-11-13-remotion-phase-out-inventory.md` in the owner's reports folder.

## Why

- The owner judged HyperFrames better on design in the 2026-11-11 blind bakeoff.
- Ep1 (nes-rebuild) made its motion in HyperFrames with project-local tools.
- The foundation kit is still Remotion, and the owner called its look flat and dashboard-like.
- Two engines mean two sets of scene code, keys, QA paths and skills. One engine is less to keep right.

## Goals

- All shot types run on HyperFrames with the same props, so an existing `motion.json` renders with no edits other than the engine flip.
- The shot types are Card, Lines, Quote, Picture, Doodle, Deck, Notes, StandIn and Focus.
- Voice sync works on HyperFrames: scenes read the word-timed `times` exactly as the Remotion scenes do (`startsFor`, `onVoice`).
- QA is as strong on a HyperFrames shot as it is on a Remotion shot today. No `hf-props` skip note is left.
- `yt cut focus`, `yt cut beat`, the storyboard drafts, the preview and the Resolve import work end to end on HyperFrames.
- Afterwards, the repo has no Remotion code, dependency, doctor check, skills fetch or doc page.

## Non-goals

- New shot types, or camera-move and spotlight redesigns of a shot type. These are later art passes, each with its own owner gate. That includes the shots on the theme sketch that have no shot type yet (hook card, big number, scoreboard, pipeline, verdict): they get their own feature after this one.
- Changing nes-rebuild. Its ep1 pieces and its own Remotion scenes stay its own. Nothing in nes-rebuild is edited. Its `tools/hyperframes` is read only as a reference.
- 60 fps finals. The profiles stay as they are.
- Changing `IntoTheScreen` or the `yt:3d` rules.

## Anti-goals

These count as failures even if the code works:
- An old cut list needs hand edits to render.
- A QA rule that catches a fault on a Remotion shot misses the same fault on the HyperFrames version.
- An owner approval quietly stays on a beat whose picture changed.
- The new look is shipped without the owner's yes on the sheet.

## Approaches considered

1. **A one-to-one copy of today's kit look.** It's the fastest, and QA and the reference strips stay valid. But it carries over the flat look the owner already rejected.
2. **A redesign per shot type, in the ep1 style.** It looks best, but needs ten art approvals. It also mixes the engine change with the look change, so when a shot looks wrong nobody can tell which caused it.
3. **Picked: copy the structure, and upgrade the shared stage once.** Props, layout, timing and reveal order are copied, so old cut lists, QA and voice sync keep their meaning. The shared stage (backdrop, light, depth, fonts, palette) is upgraded once, in the ep1 style, and every shot type inherits it. The owner approves one sheet.

## The shared stage (`tools/motion/hf/_shared/`)

A plain DOM and GSAP kit that the shot types build on. It holds:
- The stage at the profile size, the backdrop (`look.motion.backdrop`), the surface, enter and exit moves, word reveals, wire, mark and the transitions. They read `motion.tokens`, `grain`, `drift` and `transitions` through the same `tokensFromConfig` as today.
- A `times` helper: the pure `kit/timing.mjs` moves to `lib/`, so both engines use one copy while both exist.
- **Embedded fonts.** Inter and JetBrains Mono as woff2 under `hf/_shared/fonts/`, plus Instrument Serif Regular and Italic (version 1.000, from github.com/Instrument/instrument-serif), all under the SIL Open Font License, with the licences listed. The fonts are part of the render key. No system font is used.
- **The blue stage (owner pick, 2026-11-14).** The sketch is `~/Movies/yt/_stage-sheet/themes/` (`themes.html`, tokens in `notes.txt`, theme A). Each colour keeps one meaning:
  - backdrop: a radial blue gradient, lit above centre (#3d6dff, #1f45e0, #1736c4, #0b1a6b at the corners) with faint grain;
  - card: white fading to #eef2ff, a 1 px top highlight, soft navy shadows;
  - ink #0b1440 on cards, dim #5d6694, white for words straight on the stage;
  - accent #2148f0, always Instrument Serif italic: the one emphasised word;
  - number #ffd23a: yellow on the stage, a yellow chip with ink numerals inside a card;
  - fail #e8333f (a red chip inside a card), match #0f9a52.
  One light direction and layered depth stay. Holds stay still (no idle drift). The faint glow behind one hero object stays allowed.
- **A palette check**, after nes-rebuild's `check-palette.mjs`. Scene code takes colours only from the look and tokens. A stray hex or rgb literal fails the test suite. Colours keep one meaning across the video.

## Owner gate: the stage sheet

After the shared stage and the first three shot types (Card, Lines, Quote), the builder renders one comparison sheet:
- each of the three as today's Remotion still next to the HyperFrames still, at the same props and the same frame;
- plus a 1080p preview mp4 of the three.

The owner says yes, or gives notes. No other shot type is ported on the new stage before that yes. If the owner prefers the old look, work stops there and the owner decides what's next. Remotion stays meanwhile.

Outcome: the first sheet (2026-11-13, the ep1-style upgrade) read as dull. The owner picked the blue stage from a three-theme sketch instead (2026-11-14). Stage 2b below puts it on the real Card, Lines and Quote, and the owner checks one real-render sheet before stage 3.

## Stages

Each stage ends with its tests green and is reviewed before the next one starts.

1. **Move the pure helpers out of `tools/motion/src/`.**
   - The helpers: `backdrop`, `heading`, `standin`, `popMotion`, `deck`, `layout`, `quoteMarks`, `notesText`, `loop`, and `kit/{tokens,ease,timing,transition-math,colors}`.
   - They move into `tools/motion/lib/`, and every import is rewired.
   - No behaviour change: Remotion render keys stay byte-identical except for moved file paths. The builder says which keys change and why.
2. **Build the shared stage**, with fonts, the look upgrade and the palette check. Then port Card, Lines and Quote. Then the owner gate. (Done, 2026-11-13.)
2b. **Put the blue stage on the shared stage.**
   - The colours above become `look.motion` keys with defaults, and the palette check knows them. Instrument Serif joins the embedded fonts.
   - Card, Lines and Quote take the new look with the same props, layout and reveal times. Lines' `fail`, `match` and `dim` tones use the fail, match and dim colours. Quote's `highlight` words are the accent (Instrument Serif italic). A Card or Lines line marks an accent word only through an existing prop; no new prop is added in this stage.
   - Render one sheet of the three, today's Remotion still next to the blue-stage still, plus a 1080p preview. The owner checks it before stage 3 starts.
3. **Port Picture, Doodle, Deck, Notes and StandIn**, each with its `HF_CHECKS` entry. For each, a test shows that its reveal times match the Remotion scene's for the same props and `times`.
4. **Bring QA up to strength on HyperFrames:**
   - `heading-overlap`, `card-row`, `late-element` and `one-stagger` run on HyperFrames shots;
   - reveal times come from the HyperFrames scene's own timing (`revealedItems`), which `picture-sync.mjs` also uses;
   - the glyph-outline lint reads HyperFrames scene sources, not `.tsx`;
   - the `reference-distance` strips are cut again from HyperFrames renders;
   - the `notHf` and `isHfShot` skips are gone.
5. **Port Focus.** `yt cut focus` and `yt cut beat` make HyperFrames Focus shots. Footage plays as video in the page, not one PNG per frame, and must be frame-exact: a test compares stills at known frames against ffmpeg's frames of the source. A 4K render may take no more than twice the Remotion render's time on the same shot. If it can't meet both, the builder stops and reports, with measurements, before trying nes-rebuild's ffmpeg-stage idea.
6. **Flip the default.**
   - A shot with no `engine` renders on HyperFrames.
   - `cut-hash.mjs` treats a missing engine as `hyperframes`. Approvals on beats whose picture changes go stale and show as stale, never as approved.
   - Re-render `sample/motion.json` (1 Card), and say what the release video's 3 StandIn drafts need. Their files live in the owner's output folder, and they're re-rendered only on the owner's yes.
   - KitPreview is retired, not ported.
7. **Delete Remotion:**
   - the Remotion dependencies, `react` and `react-dom`, and the `studio` script;
   - `src/*.tsx`, `index.ts` and `Root.tsx`;
   - the Remotion branch of `render.mjs`, and `makeMedia` with `public/_assets`;
   - `sceneHash` and `sceneFile`;
   - `checkRemotion`;
   - the remotion skills fetch and `motion.skillsRepo`, `skillsCommit`;
   - the `remotion render` heavy command;
   - Remotion tests and docs;
   - the downloaded `skills/remotion-*` copies in the foundation's checkouts. These folders are gitignored and fetched from upstream. The owner said yes to deleting them (2026-11-13), so agents stop loading skills that tell them to write Remotion.

   Docs and skills (`make-a-motion-scene`, `render-motion-graphics`, `add-focus-moves`, `foundation.md`, `motion-craft`, `video-qa`, `3d`) are rewritten for HyperFrames. A grep for "remotion" outside git history and the old feature specs finds nothing.

## Constraints

- The pinned versions stay: hyperframes 0.9.40, gsap 3.13.0, three 0.186.0, postprocessing 6.39.6, n8ao 2.0.2, esbuild 0.28.1. No new runtime dependencies.
- The HyperFrames guard, telemetry env and render-only calls from stage 1 stay as they are.
- Each stage keeps `npm test` green, and Remotion shots keep working until stage 7.
- No heavy job while OBS records. Renders refuse while OBS records, as today.
- Text in code, docs and commits uses plain words, no em-dashes, and never the vendor word. No attribution lines.
- Nothing in nes-rebuild, the owner's Resolve project or `sample/` is touched, except the stage 6 re-render of `sample/motion.json` through `yt motion render`.

## Calls made for the builder (lead's calls, not the owner's)

These answer the builder check. The owner can overrule any of them.

- **Focus approvals and files.**
  - Stage 5 adds an engine marker to a Focus beat's fingerprint in `cut-hash.mjs`, so approvals on Focus beats go stale when the picture changes.
  - HyperFrames Focus renders get new file names, with the engine in the hash. The Remotion files that Resolve timelines point to are never overwritten.
- **Focus on the sheet.** Focus inherits the shared stage, because the channel uses one backdrop per video. One Focus still from a real clip goes on the stage sheet next to its Remotion still. Footage stays the hero: no glow over the picture, only around it.
- **`"engine": "remotion"`.**
  - Between stages 6 and 7, an explicit `remotion` still renders on Remotion, as an escape hatch.
  - After stage 7, it renders on HyperFrames with one printed note. It's hashed as `hyperframes`, so the approval goes stale, which is honest. No old list needs a hand edit.
- **Fonts.**
  - `look.motion.font` and `mono` default to Inter and JetBrains Mono, both embedded.
  - A face that isn't embedded fails the render with a sentence naming the key and the embedded faces.
  - The width ratios in `layout.mjs` are measured from the embedded fonts and set once. Wrap points that move show on the stage sheet.
- **Depth is shading only:** light, shadow and layered surfaces. Every element keeps the position and size the shared geometry helpers compute, so `heading-overlap` and `card-row` stay true.
- **Palette check scope.**
  - It covers `hf/_shared/` and the ported shot types. `IntoTheScreen` and its 3D files are left out, per the non-goals, and listed as exempt in the check.
  - The new colours (glow, light tint, shadow) become `look.motion` keys with defaults, so the owner can see and override them.

## Left to the builder

- The shared stage's internal API, as long as each shot type's props and reveal timing match the Remotion scene's.
- How to measure reveal-time parity in tests.
- The exact light and depth values, within the channel rules. The owner judges them on the sheet.
- How Focus seeks video frames, within the frame-exact and time limits above.
