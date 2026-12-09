---
name: scenario
description: Launcher only: it starts the yt:scenario-writer agent, which does the work, and the yt:scenario-checker agent, which reads it cold. Never do this work inline. Together they turn an animated video's approved brief into scenario.md: every scene and every shot, timed, with the plate, the moves, the props, every word on screen and every sound, before any plate, pose or scene is made. The owner approves it like the brief. Use in a yt video folder for an animated story once the brief is approved, when the owner asks for a scenario, scenes, shots or a shot list, or when the brief or an owner note changed since scenario.md.
argument-hint: "[full | light | revise] [the owner's words, or notes by shot id or timeline time]"
---

# The scenario

Arguments: $ARGUMENTS

Run this in the video folder of an animated story (one with `video.json` and an approved `brief.md`). A recorded video gets its cut from its moments and has no scenario. The writing is done by `yt:scenario-writer` (`agents/scenario-writer.md`) and the reading by `yt:scenario-checker` (`agents/scenario-checker.md`), with an optional cold read by `yt:age-panel` (`agents/age-panel.md`), so the lead stays light. Helpers don't start helpers: the lead starts each one.

The brief has beats; the cut needs shots. The scenario is the step between them. After the owner's yes, the stills, the plates, the stand-in cut and the scenes all come from it.

Before you start: `yt flow` says the hook, the title and thumbnail and the brief are done. A blank brief section is filled first. `video.json` has `"scenario": "scenario.md"`, which tells the flow this video is animated (a scenario stage after the brief, no recording, no moments). A wordless video also has `"voice": {"mode": "none"}`. Add either only on the owner's yes.

Run `yt rules checklist scenario` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/scenario.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary scenario`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note. Put the checklist text in the agent's brief.

## The mode

The first word of the arguments. With none: `full` when this channel has no approved scenario of this video's format yet, else `light`.
- `full`: three angle drafts, two judges, a merge, a check, a fix. About seven runs at opus. For a new format, a first episode, or when the owner asks.
- `light`: one draft, a check, a fix. About three runs.
- `revise`: the owner's notes on `scenario.md`, then a check, and a fix when it finds something.

## Effort

The agents run at effort `high` (their files). In `full` mode, start the three drafts and the merge with effort `xhigh`: holding every shot, the timing, the threads and the rules at once is where more thinking pays (owner, 2026-12-04). The judges, the check and the fixes stay at `high`, and so does all of `light` and `revise`.

## The steps

1. **Drafts.** `full`: start three fresh `yt:scenario-writer` agents at once, tasks `draft comedy`, `draft story` and `draft production`. Each brief: the video folder, its task, the path `<output>/scenario/drafts/<angle>.md`, and the owner's words above. No writer sees another draft. `light`: one writer, task `draft all`, which writes `scenario.md`. `revise`: one writer, task `revise`, with the notes as the owner gave them.
2. **Judges** (`full` only). Two fresh `yt:scenario-checker` agents at once, task `judge`, numbered 1 and 2, with the three drafts and nothing from the writers' reports. Each writes `<output>/scenario/judge-<n>.md`.
3. **Merge** (`full` only). One fresh `yt:scenario-writer`, task `merge`, with the drafts and both judge reports. It writes `scenario.md`.
4. **Check.** One fresh `yt:scenario-checker`, task `check`, on `scenario.md`. It writes `flow/scenario-check.json`.
5. **Fix.** When the check has a `wrong` or a `risk`: one fresh `yt:scenario-writer`, task `fix`, then check again. Two fix rounds at most. What is still open goes to the owner with the rest.
6. **Age panel** (optional: a new format, a story with a topic a viewer may not know, or when the owner asks). One fresh `yt:scenario-writer`, task `stories`, writes `<output>/scenario/stories.md`. Then one fresh `yt:age-panel` (`agents/age-panel.md`) with that file only reads it as a 12-year-old, an adult who never uses AI and a 70-year-old, and writes `<output>/scenario/age-panel.md`: interesting and easy per scene, where each got lost, the weakest scene and three moments with a fix. Its fixes are proposals. A fix the lead takes goes to a fresh writer, task `revise`, with the panel's moment and fix as the note, then a check again. One that touches the spine or the ending is an owner call. Show the grid and the three moments with the rest.
7. **Show the owner,** in the chat: the logline; the runtime, scenes and shots; every item of What changed from the brief in full, since each one is their call; the Owner calls with their options; the open findings; the NEW plates and poses by count, with the three riskiest; in `full` mode each draft's total from both judges; the age panel's grid and weakest moments when it ran. Give the path to `scenario.md`. Never paste the whole file.
8. **Notes** by shot id or timeline time go back through `revise`. Record the owner's yes only with their words: `flow/scenario-approved.json` (`{ "scenario": "<first 16 of shasum -a 256 scenario.md>", "words": "<their words>", "at": "<now, ISO>" }`), which the flow reads, and a Decisions row in `scratchpad.md` (`- Dn (YYYY-MM-DD HH:MM): scenario approved, "<their words>"`). The yes covers the file as it was. A later change needs a new one.
9. **After the yes,** each its own step: the owner's stills for the riskiest NEW poses and the first plate (art calls), the plate prompts, then a fresh `yt:editor` lays out one beat per shot block with stand-in shots (`"standin": true`), then `/yt:paper-edit`, then a fresh `yt:motion-designer` per build unit, riskiest first.

## Rules

- Never two writers on `scenario.md` at once. Drafts run side by side because each has its own file.
- Never settle a finding, accept an owner call or pick an option for the owner.
- Once the storyboard of the cut is approved, `cut.json` is the timing truth and the editor makes the changes. `scenario.md` stays the design record, and changes only through `revise`.

Report under 10 lines: the mode, the path, runtime and shots, the counts of changes and owner calls, the open findings, and the next step.
