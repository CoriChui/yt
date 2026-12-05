# Plan: yt trace tools

Spec: `workspace/features/yt-trace-tools/spec.md`. Branch `feature/yt-trace-tools`. Nothing committed until the owner says yes.

1. Config: `trace` defaults in `config/defaults.json`, the story channel's `trace.body` and `character` in `channels/story/config.json`, a `## Sheet prompt` section in `channels/story/dot/CHARACTER.md`.
2. `tools/trace/`: `py/` (geom, colour classes, trace_shot, trace_body, trace_score, trace_eyes, sheets), `lib/` (limb, figure, lint, config), `trace.mjs` (run, lint, eyes, contact, sil). Tests: limb maths parity JS and python, classifier against the fixture crop, a synthetic sheet end to end (register, body, fit, polish, score), lint on a fake shot.
3. `tools/motion/shotcheck.mjs` + `py/shotcheck.py`: cause, proportion, continuity. Tests on synthetic frames and a tiny generated mp4.
4. `tools/prompt/`: `prompt.mjs`, `lib/scenario.mjs` (shot block), `lib/moments.mjs` (heuristics), `lib/sheet.mjs` (template). Tests on the real S14-06/08/09 text.
5. `tools/audio/lib/sfx-gen.mjs` + `sfx gen` in sfx.mjs. Mocked fetch and Keychain.
6. `tools/audio/lib/sfx-bundle.mjs` + `py/bundle.py`, `sfx inbox <zip|folder>`. Temp dirs, generated zips with and without the UTF-8 flag.
7. Dispatch (`trace`, `prompt`), usage comments, docs/how-to (3 files), motion-craft pointers.
8. Full suite with `taskpolicy -c utility`, YT_TEST_JOBS=6.

## Status

- Done: 1 (config), 2 (yt trace, 11 tests; lint matches the video's own lint on S14-08/09), 3 (cause, proportion, continuity, 5 tests), 4 (yt prompt sheet, 8 tests), 5 and 6 (sfx gen, sfx inbox bundles, 9 tests; the bundle name decoding maps all 168 sounds of the real GDC2024 1of9 zip onto the files already filed), 7 (three how-tos, motion-craft pointer, known-mistakes 28).
- Open for the owner: AGENTS.md and add-sound-cues.md still say no generated or agent-made cue; `yt audio sfx gen` files generated sounds into the library. The rule needs the owner's call before a generated sound goes in a cut.
- Lead check (2026-12-05): the pixel proportion check called S14-08 v1 (rejected for stilts) "cropped" on every frame. Added the pose-data leg check (`yt trace lint`, `yt motion proportion --shot`): it FLAGs v1 (0.80 to 0.81 body heights in frame, cut; cut legs FLAG past 0.6, canon 0.78) and passes S14-08 (0.22), S14-09 (0.37) and S14-06 (lying legs not measured). Story canon set to 0.78 from the turnaround sheet. Regression fixtures in tools/trace/test/fixtures/legs.
- Known limits: the pixel check still can't see legs on a dark plate (it says "cropped" or "unclear" and points to `--shot`).
