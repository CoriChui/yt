---
name: script
description: Launcher only: it starts the yt:script-writer agent, which does the work. Never do this work inline. The agent drafts the voice for a cut in lines mode: two or three versions per beat, made from templates of real spoken lines and the beat's facts. The owner picks every line. Use in a yt video folder in lines mode when a script or voice lines are wanted, or when yt storyboard says beats have no voice draft. In free mode it makes the talking sheet instead.
argument-hint: "[the beats, and the owner's words about the voice, if any]"
---

# The voice draft

Arguments: $ARGUMENTS

Run this in a video folder (one with `video.json` and `cut.json`). Not for a Short. The writing is done by the `yt:script-writer` agent (`agents/script-writer.md`), so the lead session stays light.

Stop if `yt rec status` says a recording is running.

If `voice.mode` is `free` in `video.json`: no lines are drafted. Do step 1, run `yt voice sheet`, give the owner the talking sheet's path, and stop. The owner talks over the picture in their own words (`docs/how-to/talk-over-the-picture.md`).

Before anything: `yt voice style show` must name a style. If it says to pick one first, show the owner every style from `yt voice style list` in full (title, speed, bank, source, and what `yt voice style show <id>` says it is for) and stop for their pick; record it with `yt voice style pick <id> --words "<their words>"`. Never pick for them.

Run `yt rules checklist script` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/script.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary script`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note. Put the checklist text in the agent's brief.

In lines mode:

1. **Facts.** The lead fills `voice-facts.json`: per beat label, what can be said, each with an id and a source (the brief, a scratchpad decision, a moment, a log, the change list). The owner's own messages go in word for word with `"kind": "owner"`; they are the only ground for an "I". Nothing from a draft or an old line counts as a fact. Ask the owner only for what no source has.
2. **The sheet.** `yt voice sheet`. It names the beats with no facts.
3. **The writer.** Hand the job to `yt:script-writer`: the video folder path, the voice style's id, the beats, the arguments above as the owner's words. Never two writers at once.
4. **The judge.** Start the `yt:judge` agent with the video folder and the step `script`, never the writer's report. It scores every version 0 to 10 against `yt rules checklist script` and story-principles, rewrites one that fails a YouTuber rule when the beat's facts allow a true version, drops it otherwise, and writes `judge/script.json` and `rules/script.json`. Not an owner gate. `yt rules judgment script` must pass; new versions from the writer mean the judge again.
5. **Show every version in full** with its judge score (a dropped one with the rule it broke), beat by beat with its timeline time, next to the line the cut has now if any, with lint's warnings and the open `[...]` questions. A bank line is never shown as the owner's words.
6. **Record the pick only on the owner's words:** `picked` and `words` in `voice-draft.json`, and `edited` when they changed the line. Or give them the link from `yt voice pick`, where they pick and edit themselves; never pick there for them. Run `yt voice lint` again; a picked line may not keep a `[...]`.
   A beat left at "None" goes back to the writer, who answers the owner's comment, and its new versions go to the judge before the owner sees them.
6. **The passes.** With every line picked: a fresh writer for a talk pass, then one for a consistency pass, one at a time. The owner answers each on the page `yt voice pass` prints or with a yes; then `yt voice pass apply --write`. Never answer for them. `yt voice swap` changes one word everywhere the same way. The owner then reads the whole talk aloud, and their words go in with `yt voice talk --aloud` (`docs/how-to/hold-the-script-together.md`).
7. **Into the cut.** Send the picked lines to a fresh `yt:editor`, then `yt voice approve` and `yt voice claims` as always (`docs/how-to/approve-voice-lines.md`). A cloned reading keeps its `synthetic` mark.

Report under 10 lines. The how-to is `docs/how-to/draft-the-voice.md`.
