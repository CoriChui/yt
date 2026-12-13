# yt rea: reverse-engineer someone else's video into a story and craft package

Owner, 2026-12-13: "What can we adopt from the repo to yt. I want new yt feature 'rea'" then "go implement".
Ideas adopted from rea-video (github.com/JuneYaooo/rea-video, Apache-2.0): the story-role set per beat
(rea_video/narrative.py), sampling frames by how much the picture changes (survey.py), sound and picture
hints that point a reader at moments (moments.py), and the layered package for agents (videomd.py, VIDEO.md).
No code is copied; ideas only, credited in the code comments and the how-to.

## Why

Before a scenario, the lead reverse-engineers the outliers it leans on (2026-12-13, the stand-up idea: an agent
improvised a beat sheet from `yt outliers hooks` transcripts, `yt study` numbers and 24-frame contact sheets).
That worked, but nothing made it repeatable, checked, or cheap for the next agent to read. `yt rea` makes it a tool.

## Goals

- One command turns a URL or file into a package an agent reads layer by layer, story first, craft second.
- Story: every beat gets one role from a fixed set, a time span, and evidence (a transcript line or a sheet tile).
  A reader agent writes beats.json; code checks it, as idea-brief / judge.json / idea-score does.
- Craft (optional): captions, sound split, music tempo and voice delivery, from the rea-video CLI when it is
  installed in its own environment. yt never installs it by itself and never needs it for the story part.

## Non-goals

- No shot classification as filmed / AI / coded beyond what rea-video gives when present.
- No remake prompts, no video generation.
- No VLM API calls from yt. The reader is an agent that looks at the sheets.

## Anti-goals

- Never write reference video or frames into a git repo (same guard as yt study).
- Never invent a beat: a beat with no evidence ref fails the check.
- No heavy job while OBS records.

## Commands

    yt rea <url|file> [--out dir] [--craft] [--json]   build the package (study, transcript, sheets, hints, brief)
    yt rea check <package dir>                          check the reader's beats.json, write video/story.md, update VIDEO.md
    yt rea craft <package dir>                          run rea-video on the package's video if installed (REA_VIDEO or rea-video on PATH)

## Package (<output base>/_study/<id>/rea/)

- VIDEO.md: front matter card (title, source, length, cuts, median shot, has transcript, has story, has craft) and a map of files.
- video/timeline.md: one line per shot: start, length, transcript text inside it, hint marks.
- sheets/overview-NN.jpg + sheets.json: tiles with their times printed on them, about one sheet per 4 min, half
  evenly spaced and half at the biggest picture changes (the cuts yt study found).
- transcript.json: timed lines from English subtitles (written, else auto), from the yt outliers hooks code.
- hints.json: loud bursts against the rolling level (laughter, applause, shouts), long silences, holds over 20 s.
  Hints point a reader where to look; they are never beats.
- reader-brief.md: what the reader does: read VIDEO.md, the timeline, the sheets, the hints; write beats.json.
- beats.json (reader): [{ start, end, role, what, evidence: ["t:12.4" transcript line | "s:01-07" sheet tile | "h:3" hint] }]
  roles: hook, context, info, proof, turn, payoff, cta, mood.
- video/story.md (code, after check): the beat sheet, share of runtime per role, where peaks and turns fall.
- craft/ (optional): rea-video's own output, linked from VIDEO.md.

## Checks (yt rea check)

beats.json parses; roles from the set; start < end, inside the video; beats in order, no overlap over 1 s;
the first beat starts before 30 s; each beat has at least one evidence ref that exists in the package.

## Left to the builder

Thresholds for loud bursts and silences; tile size; the sheet layout. Keep them in config/defaults.json under `rea`.
