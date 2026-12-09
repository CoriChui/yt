# Why voice styles

Until 2026-12-09 a video's voice came from its channel: `channels/agent-devlog/voice.md` for the rules, `voice/moves.md` for the moves, and the bank at `<outputBase>/channels/agent-devlog/voice/bank.json`. That made one voice per channel. The 2026-12-08 research on game devlog narrators showed a video can want another voice on the same channel: past tense and "I" for the build, short sentences, a time box up front, deadpan jokes on failures. The owner asked for it to be reusable and picked from a list (2026-12-09: "we also need the voice rules, patterns, banks, templates as a reusable configuration in yt, we should be able to select one from the list").

So a style is the unit, not the channel. The spec is `workspace/features/voice-styles/spec.md`.

## What goes where

The repo holds what can be shown to anyone: `voice-styles/<id>/style.json`, the rules, moves, patterns and lexicon. They are numbers and paraphrases. The bank, the passages and the research (captions, the report, first sentences) hold quotes, and a quote can name a vendor, which this repo's commits can't. They live in `<outputBase>/voice-styles/<id>/`, the same reason the old bank lived outside the repo (`docs/explanation/channel-voice.md`).

The `agent-devlog` style points at the old files where they are, because every Agent Devlog video folder imports `channels/agent-devlog/voice.md` by path.

## Why it is a required pick

The writer can't be neutral: a draft in one style reads wrong in another, and the speed limit decides how many words fit a beat. So the pick comes before the draft, and it is the owner's, like the other creative calls. `yt flow` waits for it, and the voice tools refuse a new video without one.

A video drafted before styles keeps working: it reads as its channel's style and says so. Its limits stay the same, because the `agent-devlog` style keeps the old 2.3 words a second (138 a minute).

## Why the speed is a range

Lint used to call anything over 2.3 words a second too fast, so a line at the owner's natural 150 to 170 words a minute got a warning. The speed now comes from the style: `wpm.max` sets the room per beat and the warning. The range is the owner's call; the research only proposes it. Measured speeds from jump-cut videos are the speed of the edit, so a calm narrator below the field's median is normal.

## Why the measures are tools

The counts behind a style (speed, sentence length, person, the small words, how many channels say a phrase) were first worked out with throwaway scripts. As `yt voice measure` they are tested, give the same answer twice, and let the next style be made the same way. Judgment (energy, jokes, which phrases are worth keeping) stays with the helper agents in `/yt:voice-style`.

## Why passages, a monologue and a blind judge

Until 2026-12-09 the writer built each beat's line from phrase templates in the bank, and the lines read as written text. The owner asked for conversational talk several times, and a brief did not change it (owner, 2026-12-09: "it's not about these particular words but the whole conversation in this style"). A brief asks the writer to be better; it does not change what the writer is given or how it works. So the process changed, in three places.

A phrase shows how a person words one thing. It cannot show how talk runs: the aside, the reaction, the sentence that leans on the last one. So a style also has passages, real stretches of 20 to 60 seconds with their situation. They are cut from the same captions by script, so the pick is the same twice, and the owner's own spoken sample is one of them.

The writer then writes the whole talk as a monologue first, from the facts, imitating how the passages flow, and splits it onto the beats afterwards. A line cut from a monologue keeps its joins, which a line written alone for a beat cannot have. The phrase bank stays, for wording inside the monologue.

And the result is tested, not trusted. A writer that has read the passages will believe its own talk sounds said. So a second agent that knows nothing else gets random equal cuts of our talk mixed with held-out real passages (and, when the style has them, scripted voice-overs as a calibration group), with the case and punctuation taken off both, and says for each: real video or model-written. At most 2 of ours come in one packet, so the judge can't spot a cluster about one subject. The packets and the score are scripts with tests, so the cuts, the hidden ids and the counting are the same every time; only the reading is the agent's. The score is the share judged real per group. It is a score, not a gate: it goes to the owner with the draft. The rate check from the spoken pass (`yt voice spoken`) stays as the mechanical floor under it, and `yt voice factcheck` holds each line against its facts.
