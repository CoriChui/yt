# Write a scenario for an animated video

An animated video has no recording, so its cut can't come from moments. The scenario is the step between the approved brief and the cut: every scene and every shot, timed, with the plate, the moves, the props, every word on screen and every sound. The owner approves it like the brief.

## Set the video up

In `video.json`, on the owner's yes:

- `"scenario": "scenario.md"` marks the video as animated. `yt flow` then adds a scenario stage after the brief and skips the recording and the moments (`tools/flow/lib/stages.mjs`).
- `"voice": { "mode": "none" }` for a wordless video. The flow then skips the voice draft, the lines and the voice. A character's murmurs are sound cues, not voice lines.

## Run it

`/yt:scenario [full | light | revise] [the owner's words]` (`skills/scenario/SKILL.md`).

- `full`: three `yt:scenario-writer` drafts (comedy, story, production), two `yt:scenario-checker` judges, a merge, a check and a fix. Use it for a new format or a first episode. The drafts and the merge run at effort `xhigh`; the rest at `high`.
- `light`: one draft, a check and a fix, all at `high`.
- `revise`: the owner's notes by shot id or timeline time, then a check.

The writer's rules and the file's sections are in `agents/scenario-writer.md`. The checker's rubric and its output are in `agents/scenario-checker.md`. On the story channel both read `channels/story/animation.md`.

## What the flow reads

- `scenario.md`: missing, or stale when `brief.md`, the hook pick, the packaging pick or the video's `AGENTS.md` changed after it.
- `flow/scenario-check.json`, written by the checker. Its `scenario` field is the first 16 hex characters of the file's SHA-256. A `wrong` finding without `settled` and the owner's `words` keeps the stage stale.
- `flow/scenario-approved.json`: `{ "scenario": "<same hash>", "words": "<the owner's words>", "at": "<ISO time>" }`. The lead writes it only with the owner's words. Any change to the file needs a new yes.

## After the yes

The owner's stills for the riskiest new poses and the first plate come first. Then the plate prompts, then the editor lays out one beat per shot block with stand-in shots, then `/yt:paper-edit`, then one motion designer per build unit, riskiest first.
