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

## The age panel (optional)

A story built on a real topic a viewer may not know can be read cold before the owner sees it. A `yt:scenario-writer` with task `stories` writes `<output>/scenario/stories.md`: the hook line, then one plain paragraph per scene. A `yt:age-panel` agent (`agents/age-panel.md`) gets that file only and reads it as a 12-year-old, an adult who never uses AI and a 70-year-old: per scene what it is about, whether the topic came across, what was funny, where they got lost, and interesting and easy from 1 to 5. It ends with the weakest scene and three weak moments, each with a fix, in `<output>/scenario/age-panel.md`. The lead takes a fix through `revise` and a check. It is step 6 of `skills/scenario/SKILL.md`.

## A big scenario

A long video's `scenario.md` can pass 400 KB, more than a writer can read in one run. Above 100 KB the writer reads by shot id and scene (`grep -n '^\*\*S03-07\*\*' scenario.md`, then that range), writes one scene per part in `<output>/scenario/work/` and joins them with a script, and writes a shot kept as built as a short reference (`- reuse: KEPT S01-02 (as built, 2.2 s)` and its purpose). See A big scenario in `agents/scenario-writer.md`.

## Shot ids after a rewrite

A rewrite that keeps built clips for one day and writes new shots for another must not give a new shot the id of a built clip still in use. A reuse line names the built id (`- reuse: KEPT S02-01`, even under a new id), a new shot is `- reuse: NEW` and its clip is built into its own folder, and the editor marks the beats: `"reuse": "<built id>"` for a reuse, `"standin": "new shot not built yet"` and a media key of its own for a new shot. `yt cut lint` warns on a clip of another shot with no reuse mark and on a key shared by beats in different states (`docs/how-to/repoint-one-beat.md`).

## What the flow reads

- `scenario.md`: missing, or stale when `brief.md`, the hook pick, the packaging pick or the video's `AGENTS.md` changed after it.
- `flow/scenario-check.json`, written by the checker. Its `scenario` field is the first 16 hex characters of the file's SHA-256. A `wrong` finding without `settled` and the owner's `words` keeps the stage stale.
- `flow/scenario-approved.json`: `{ "scenario": "<same hash>", "words": "<the owner's words>", "at": "<ISO time>" }`. The lead writes it only with the owner's words. Any change to the file needs a new yes.

## After the yes

The owner's stills for the riskiest new poses and the first plate come first. Then the plate prompts, then the editor lays out one beat per shot block with stand-in shots, then `/yt:paper-edit`, then one motion designer per build unit, riskiest first.
