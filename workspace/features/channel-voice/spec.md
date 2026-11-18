# Channel voice: one speech format for every Agent Devlog video

Status: built on branch `feature/channel-voice`, 2026-11-18.

## Intent

The owner called the first hook flat: "It's super short without joy, life and entertainment." They asked for one speech format that holds across the whole channel, set per channel in yt, so every video session, command and check uses it. The research is in `research/reports/YouTube hook speech patterns.md` (the gta6 folder; cited below as "report", with its rule numbers 1 to 15). The model hook is `cant-park`, the one the owner picked.

## Goals

- `channels/agent-devlog/voice.md`: the speech format, every rule citing the report.
- Every Agent Devlog video session loads it. New folders get the import from `yt init`. Existing folders get it from `yt channel link --apply`, and `yt doctor` warns when it is missing.
- The commands that write spoken words (hook, paper-edit, build, voiceover, shorts) read it first.
- The rules a script can decide are checks, set per channel, off for any channel without them.
- `docs/explanation/channel-voice.md`: the evidence, condensed, each rule pointing at its numbers.

## Non-goals

- The story channel gets nothing. It has no `voice.md` and no `speech` config.
- No change to the pace of the rest of the video. The hook pace (170 to 200 words a minute) is for the hook only. The channel keeps 150 to 180 elsewhere. The report says 150 is slow for a hook and fine as a whole-video average. Changing the whole-video pace is the owner's call (open question 1).
- No new bullet in `rules.md` (the rules-split test forbids it). The format lives in `voice.md`.
- No check for first-person counts, one number, stakes words, connectives or pitch. They are guidance in `voice.md`, not checks. Report rules 5, 6, 7, 12 and 14 rest on thin samples and some are the report's own choices.
- No change to the existing story rules or thresholds.

## The checks

One config section per channel: `speech.opening` in `channels/agent-devlog/config.json`. A channel without it runs none of this. (`voice` is already taken by the voice booth settings, so the section is `speech`.) Defaults in `config/defaults.json` stay without it.

A pure function, `openingProblems(text, opening)` in `tools/core/lib/speech.mjs`, returns the problems for one opening text. Matching is case-insensitive, on word edges, with ' and the curly apostrophe alike (the same matching as the existing `hook-phrase` check).

- greeting: the text has a greeting. Config `greetings`: hey guys, hey everyone, hi everyone, hi guys, hello, welcome, what's up, good morning. Report rules 2 and 3.
- question-first: the first sentence ends in `?`. Report rule 2.
- banned-phrase: the text has a banned phrase or pattern. Config `bannedPhrases`: in this video, in today's video, without further ado, it's worth noting, and honestly?, the result?, let's get started, smash that like, like and subscribe; and a pattern for "it's not X, it's Y". Report rules 2 and 15.
- reaction-word: the text has a reaction word. Config `reactionWords`: bro, wait, whoa. Report rule 13.
- too-many-words: more words than fit the window at the hook pace. Config `windowSec` 20 and `hookWpmMax` 200, so 66 words. Report rule 11.

"Opening" means:

- `yt hook score`: the candidate's `sentence`, whole. It is the hook, so all of it is in the window. A candidate scored as context (a method question, never the stake) is not checked: it is background, not a hook. Any problem on any other candidate stops the command (exit 1, nothing written), with the candidate id and the problem.
- The script, in `analyzeStory` (`yt cut story`, `yt build`): the voice of every beat that starts before `windowSec`. A beat that runs past the window counts for the share of its words that fall inside it. Each problem is an error finding with the rule id `speech-opening`, naming the beat and the time.

The window is the 20 s the shared rules already hold. The word cap is the top of the hook range, so it only refuses a hook that cannot be said in the window.

## Files that change

- `channels/agent-devlog/voice.md` (new), `channels/agent-devlog/config.json` (`speech`).
- `schema/video.schema.json`, `schema/channel.schema.json` (the `speech` section).
- `tools/core/lib/speech.mjs` (new), `tools/hook/lib/score.mjs`, `tools/roughcut/lib/story.mjs`.
- `tools/init/lib/scaffold.mjs` (voice import for a channel that has `voice.md`), `tools/channel/lib/link.mjs` and `tools/channel/channel.mjs` (backfill, `yt channel path voice`), `tools/doctor/lib/checks.mjs`, `tools/doctor/doctor.mjs` (warn on a missing import).
- `commands/{hook,paper-edit,build,voiceover,shorts}.md` (one line each).
- `docs/explanation/channel-voice.md` (new). Tests next to each tool.

## Proof the model hook passes

A test fixture copies the `cant-park` sentence. The test must pass `openingProblems` with the Agent Devlog config. `yt hook score` writes files into the video folder, so it is not run against the gta6 folder; the same function is run read-only on its `candidates.json` instead.

## Open questions for the owner

1. Pace of the rest of the video. Today 150 to 180 words a minute. The report finds 150 slow for a hook and fine as a whole-video average. Keep it, or raise it?
2. Banned phrases apply to the first 20 s only. Report rule 15 names them for the whole script. Widen the ban to the whole script?
3. "wait" is a hard refusal in the first 20 s, so an honest "we wait for the build" there is refused too. Reword, or narrow it to the interjection?
