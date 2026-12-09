---
name: music
description: Launcher only: it starts the yt:sound-designer agent, which does the work. Never do this work inline. The agent proposes Epidemic Sound music for the cut: finds the spots that want music, files 3 to 5 candidate tracks per spot and writes a proposal the studio shows. Never picks a track. Use in a yt video folder with a cut list when music for the cut is wanted, or when a retime, tighten or new beats left the existing proposal stale.
argument-hint: "[extra words for the mood, if any]"
---

# Music for this cut

Arguments: $ARGUMENTS

Run this in a video folder (one with `video.json` and `cut.json`). This skill is a launcher. The work is done by the `yt:sound-designer` agent, so the lead session stays light.

Hand the job to `yt:sound-designer` with this brief: the video folder path, the part to do (music), the arguments above as the owner's words, and a pointer to `brief.md`. Start it in the background when the lead has other work. It cannot ask the owner anything, so it returns every choice in its report.

Run `yt rules checklist music` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/music.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary music`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note. Put the checklist text in the agent's brief.

The agent proposes and never picks. The owner listens in the studio, clicks Use, and runs `yt audio music apply --write` themselves. The procedure, the rules and the file shapes are in `agents/sound-designer.md`; the how-to is `docs/how-to/pick-music.md`.

If the owner wants both music and effects, send one brief with part: both, or start the second only after the first reports. Never run two sound designers at once.

When the agent's report comes back, start the `yt:judge` agent with the video folder and the step `music`, never the sound designer's report. It scores every candidate 0 to 10 against `yt rules checklist music` and story-principles, drops one that breaks a YouTuber rule, and writes `judge/music.json` and `rules/music.json`, replacing the designer's. `yt rules judgment music` must pass before the owner opens the studio; a new proposal means the judge again. Not an owner gate. Then pass both reports on in under 10 lines, with each candidate's score, with the one command for the owner: `yt audio sfx studio`. Relay its "what the owner must decide" lines unchanged, including any stale-stamp or missing-build note.
