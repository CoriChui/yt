# The Shorts style bakeoff

Once per video, when `video.json` has no `shorts.style` (step 2 of [SKILL.md](SKILL.md)).

- A short reference study for this video's topic: what strong Shorts on the same ground do with type, colour and motion.
- 2 or 3 distinct directions, each a full `shorts.style` (face, weight and its measured `advance`, palette roles, backdrop, entrance and exit, motion, captions, and, when white type has to read over light footage, `typeShadow` for mid-tone footage or `typePlate` (`{ "opacity": 0.85, "padX": 22, "padY": 6, "radius": 8 }`, a stage-colour box hugging each line and the counter) for bright footage; captions need nothing here: with a type column or counter they go in the kit's own `captionSlot`, y 1070 to 1250, never in the type's slot); a direction may instead use the text block (`"text": { "mode": "block" }`, see docs/how-to/make-shorts.md): one left-aligned block in the upper middle with the key phrase in accent, the spoken words in ink and an accent bar under the current word, in place of both the type column and the captions, each rendered on one real beat of this video at 1080x1920.
- The lead looks at the frames first. Then the owner picks at the style gate (gate 3), seeing every direction as frames and a clip.
- The pick goes in `video.json` `shorts.style`. The owner's words go in the scratchpad Decisions.
- A video uses another video's style only when the owner says so, with their words recorded.
