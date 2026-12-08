# Why voice styles

Until 2026-12-09 a video's voice came from its channel: `channels/agent-devlog/voice.md` for the rules, `voice/moves.md` for the moves, and the bank at `<outputBase>/channels/agent-devlog/voice/bank.json`. That made one voice per channel. The 2026-12-08 research on game devlog narrators showed a video can want another voice on the same channel: past tense and "I" for the build, short sentences, a time box up front, deadpan jokes on failures. The owner asked for it to be reusable and picked from a list (2026-12-09: "we also need the voice rules, patterns, banks, templates as a reusable configuration in yt, we should be able to select one from the list").

So a style is the unit, not the channel. The spec is `workspace/features/voice-styles/spec.md`.

## What goes where

The repo holds what can be shown to anyone: `voice-styles/<id>/style.json`, the rules, moves, patterns and lexicon. They are numbers and paraphrases. The bank and the research (captions, the report, first sentences) hold quotes, and a quote can name a vendor, which this repo's commits can't. They live in `<outputBase>/voice-styles/<id>/`, the same reason the old bank lived outside the repo (`docs/explanation/channel-voice.md`).

The `agent-devlog` style points at the old files where they are, because every Agent Devlog video folder imports `channels/agent-devlog/voice.md` by path.

## Why it is a required pick

The writer can't be neutral: a draft in one style reads wrong in another, and the speed limit decides how many words fit a beat. So the pick comes before the draft, and it is the owner's, like the other creative calls. `yt flow` waits for it, and the voice tools refuse a new video without one.

A video drafted before styles keeps working: it reads as its channel's style and says so. Its limits stay the same, because the `agent-devlog` style keeps the old 2.3 words a second (138 a minute).

## Why the speed is a range

Lint used to call anything over 2.3 words a second too fast, so a line at the owner's natural 150 to 170 words a minute got a warning. The speed now comes from the style: `wpm.max` sets the room per beat and the warning. The range is the owner's call; the research only proposes it. Measured speeds from jump-cut videos are the speed of the edit, so a calm narrator below the field's median is normal.

## Why the measures are tools

The counts behind a style (speed, sentence length, person, the small words, how many channels say a phrase) were first worked out with throwaway scripts. As `yt voice measure` they are tested, give the same answer twice, and let the next style be made the same way. Judgment (energy, jokes, which phrases are worth keeping) stays with the helper agents in `/yt:voice-style`.
