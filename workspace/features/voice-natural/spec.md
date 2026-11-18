# Agent Devlog voice: natural talk instead of a rule list

## Why

The speech format merged at 34861f3 wrote hooks to a rule list and refused hooks that broke it. The owner, 2026-11-18: "it still sounds not natural, people don't talk like that." And: "There are no rules of how the person speaks, it's just fluent, simple, as if explaining to your close friends the process with excitement and interest."

A bakeoff against the first 60 s of 34 real transcripts (gta6 folder, docs/bakeoffs/2026-11-18-channel-voice-approach.md) put the rule-written format last (53) and picked free talk with one planned first line and warnings only (78.5). The owner approved the change ("yes, send it to video-editing") and picked a worktree.

## The workflow voice.md describes

- The owner talks over the footage as if telling a close friend, in one or a few takes.
- The take is transcribed. The edit cuts repeats, stalls and dead air only, and keeps the owner's own phrases ("honestly", "I mean, look", "it's crazy"). Agents never rewrite lines to a checklist.
- The only planned part is the first line: one sentence that says the thing on screen, said aloud until it sounds like the owner, never written to a template.
- The example is the owner's own spoken sample, not the old cant-park line.

## Checks

- `yt hook score` and `yt cut story` keep the speech checks per channel, but every one is a warning. Nothing refuses, nothing exits 1 for speech.
- Warnings in the first 20 s: a hello, a subscribe ask, "in this video", a sponsor mention, and an opening much longer than 20 s. Other old checks (question first, reaction words, the 66-word cap, banned phrases after 20 s) are dropped or kept as warnings only where they still fit the owner's words; the 66-word cap goes (it would refuse MrBeast).
- The `rulesApplied` gate on creator rules stays as it is.
- The story channel still gets none of these.

## Also

- `docs/explanation/channel-voice.md` becomes background reading and links the bakeoff for why.
- Commands and docs that tell agents to write spoken lines to the rules (hook, paper-edit, build, voiceover script step, shorts, the editor agent) say: start from the owner's words, trim only.

## Done

voice.md rewritten, the checks warn and never refuse, docs and commands point at the owner's words, targeted tests pass, merged to main, channel sessions told.
