# Agent Devlog: how the voice talks

This file loads after the channel rules, for every Agent Devlog video. It is about how the spoken words come to be. Read it before you write or judge any line the owner will say.

There are two modes (`voice.mode` in `video.json`). Everything in this file is for both, except where a section says one.

The owner talks the way they would explain the work to a close friend: fluent, simple, with real interest. In free mode there is no script and no template. In their words (2026-11-18): "There are no rules of how the person speaks, it's just fluent, simple, as if explaining to your close friends the process with excitement and interest."

## Free mode: how a voice track is made

- The owner talks over the footage, in one take or a few. They say what they see and what they think.
- The take is transcribed. The edit cuts repeats, stalls and dead air, and nothing else. The owner's own phrases stay ("honestly", "I mean, look", "it's crazy").
- Agents do not rewrite the owner's lines to a checklist, a style or a template. A line the owner said is the line. If one needs changing, the owner says it again.
- The one planned part is the first line. It is one sentence that says the thing on screen. Say it aloud until it sounds like the owner, then record it. Do not write it to a template.
- Everything else is the owner's talk, trimmed.

## Lines mode: a draft the owner picks from

A new rule from 2026-11-30, for lines mode only. The owner read scripts built four ways and picked the one that "searches the bank, makes templates, fills them", then said "approve the doc" to this change.

- The `yt:script-writer` agent drafts two or three versions per beat. It makes templates from real spoken lines (`yt voice bank`) and fills them with the beat's facts (`voice-facts.json`). `docs/how-to/draft-the-voice.md` has the steps, `voice/moves.md` the moves.
- The sample below still sets the rhythm and the words. A template bends to it.
- Only listed facts. "I" needs the owner's own message. What only the owner knows stays in brackets until they answer.
- Lines join by what happens. Not by a link word ("so now", "let's", "now that", "step two", "done", "turns out") and not by a wrap-up at the end. `speech.scripted` in `config.json` has the list lint marks.
- A joke in about one beat in four, from a real failure or a funny observation of the picture. Keep it true. Other lines say what is happening, what is next or what came of it.
- A draft line from the owner, left as a comment, is rephrased with templates. With "keep my words" it only gets its grammar and syntax fixed.
- A thing gets its plain name first, and keeps it.
- The owner reads the whole talk aloud before a line counts as final.
- No line reaches the cut without the owner's pick, in their words. After that, an agent doesn't rewrite it. The one exception is an overnight build (owner, 2026-12-13: "make overnight include voice music and sound, I want the completed ready to publish video"): it takes the top-scored line as a night pick (`yt voice night-pick`) for a beat the owner hasn't picked, the clone reads it, and the owner sees and can swap every one in the morning.
- yt picks the lines itself with `yt voice auto` (owner, 2026-12-15: "I want it to pick lines automatically without me"): a panel of at least 3 Codex judges scores every version, the owner's own pick is one more candidate and is replaced only when the panel proves another version better by a clear margin ("Whatever fits better proved by subagents"), and `--undo-auto <beat>` puts it back. The owner's own words, and lines marked "keep my words", are never replaced. It writes 8 versions per beat as stretch monologues, the facts are truth and not wording, room is enforced, the writer sees the frames, silent beats are skipped, and a blind real-or-model check runs before `--apply` (a model-sounding line gets one more rewrite). The owner's `yt voice verdict` likes and rejects steer the writer and the panel: unclear and untrue never come back. See `docs/how-to/pick-lines-automatically.md`.
- The owner reads the lines in the booth, or the clone reads them. A cloned line is marked `synthetic`.

## Say what is on screen

Owner, 2026-12-13: "the simpler, in place funnier the lines, the more interesting it is to watch. Use day to day english, with more phrasal verbs" and "we need more lines more about funny observation, instead of technical explanation".

Use everyday English. Let the picture give you the funny observation. Explain the workings only when the viewer needs them to follow it. A reaction to the picture is fine; never invent an event, or what the owner or anyone else felt or said.

## Setup, suspense and reactions

owner, 2026-12-15 (C366): "This is much better like almost all Youtubers use it and you think this is bad why and that's why your prompts and your lines are weak".

The narrator may set a moment up and react to it, the way YouTubers do: "what happened next was not what I expected", "and then it got weird", "I did not see that coming". About one beat in four. Honesty still holds: no invented events, results, counts, quotes or other people's feelings, and the reaction must fit what really happened. Say a surprise only where the result was really unusual, and say a setup only where a payoff follows.

In 13 outlier videos, about 46,000 caption words: about 2.4 on-screen lines and 1.9 reaction words per 100 words, at most 0.56 technical words, and about 1.2 phrasal verbs. Sentences average about 10 words; half have 8 or fewer. Our first draft had 0.7 on-screen lines, no reaction words and 0.93 technical words per 100. These are style hints from captions, not proof of what keeps viewers watching. `yt voice lint` counts wording cues; the judge checks the actual picture and gives a true, funny observation more credit than a dry explanation.

A line that reacts to the picture in a few words lands. A long explanation reads flat, even with the same delivery (owner, 2026-12-14: "i like how you changed voice for enginners round, its funny and interesting to watch, but the dogs round still flat"). Keep dull rounds short and let the picture talk.

A line must be clear at once. If a viewer has to stop and decode it, cut or rewrite it (owner, 2026-12-14, on the "Rocketeers for a ceiling" line: "what kind of line is this ... i don't get it").

## Patterns from the top outliers

Owner request C367, 2026-12-15. Read from the captions of 4 outlier videos: Mortal Kombat with two AI models (107x), ChatGPT plays Pokémon (2032x) and 4 AIs in Buckshot Roulette (25x), plus the Stellaris video for what to avoid. A small sample, so a lead and not proof. The line writer's rules and the spoken judge's rubric carry them.

- The opening says the premise in one breath, plus a narrator reaction: "I put the four smartest AIs in the world in Buckshot Roulette, a game where you shoot people... led to an ending that blew my mind."
- Explain only what the picture can't show, short and concrete: "Nobody's holding a controller here. The game pauses five times a second." Never describe what is visible.
- A round's rules go as a short numbered list with stakes: "Rule number three, if we wipe, the run is over. No resets, no excuses."
- One fairness line where it fits: "To keep things honest, ChatGPT had its own referee check over all of it."
- Stay quiet during the action. A fight beat may have no line, and the game's own sound carries it.
- Don't read out lists of settings or specs. That was the flattest stretch in the Stellaris video.

## Verbless sentences

Owner, 2026-12-15 (C375): "yes, relax fragment rule".

Short verbless sentences are how these narrators really talk ("Thorn versus Charmander.", "Round three, fight.", "Congratulations, Gemini."). yt's own check over about 1,600 sentences from the captions of 5 outlier videos found 14.2% of them verbless. A per-line limit of 20% failed a line of 1 to 3 sentences on a single fragment, which would have dropped about 1 in 4 outlier lines.

So a single line never fails on fragments. The check runs over a stretch of the script (10 beats, `yt voice lint`) and over the whole cut (`yt cut story`), and warns above 25% (`story.thresholds.fragmentPctMax`). The owner's own lines are never counted.

## Report speech in your own words

Owner, 2026-12-13: "add as a rule never do a direct speech".

Report what a model, a card or the rules sheet said in your own words. Never quote it after a colon or in quote marks in the voice. Cards on screen keep the real words. `yt voice lint` warns on direct speech; a colon used as an aside is fine.

One exception, owner, 2026-12-15 (C367). The strongest outlier (four AIs in Buckshot Roulette, 25x) lets the AIs' own real words carry the drama, and the owner rejected our dry quotes of orders ("ChatGPT said: build barracks"). Routine orders are never quoted. A real, short, surprising or funny sentence from a model's own reply may be quoted in the voice or shown on its reply card: a wrong belief, an overconfident plan, a strange choice in its own words. Nothing is ever invented or paraphrased as a quote. `yt voice quotes` mines those sentences from the replies on record into `quotes.json` and `quotes.md`, scored by a Codex panel, with the round, game time, side, file and line of each. `yt voice lint` lets an exact quote of a sentence in `quotes.json` pass (allowed: true, a panel score of 4 or more); every other quote or colon still warns. See `docs/how-to/quote-the-models.md`.

## The model

This is the owner's own spoken sample, one take, as they said it:

"Honestly, I've never built a city so it seemed an interesting idea for me to see what I can do with AI like building a GTA six style city and it actually built the whole city just from one prompt I mean look at all these streets towers all the details it looks really nice especially the helicopter station right there and we can also drive in the city so I'm driving it right now look and just look at all the textures it's crazy how AI can handle all this so let's try to build an even more beautiful city and see when it gets stuck."

It runs on and it repeats a little. That is fine. The one thing to fix is that the result comes late (about word 33). A planned first line that says the result up front does that, and the rest can stay as it was said.

## Naming the AI

This is for the planned first line, for any line the owner asks an agent to write, and as a hint the owner can keep in mind while talking. It never rewrites a line the owner said.

- Call the model by its name when it is the one doing the work on screen: "Gemini wrote the level", not "the AI wrote the level". Then keep using the name.
- Say "AI" once, to set up the idea, or for a group of models ("five AIs").
- Skip "agent" unless the viewer can see several of them working. Otherwise it is jargon they can't see.

Where this comes from (2026-11-23): the auto-captions of 22 outlier videos on AI building and playing, about 59,000 words. Per 1,000 words, they say a model name 6.8 times, "AI" 4.6 times and "agent" 0.5 times. 17 of the 22 name a model, and once one is acting, they repeat its name. "Agent" is frequent in only 3, where agents are the premise. The titles of 1,582 outliers found by AI searches since 2025 point the same way: a model name scored 3.8x the channel's usual views against 2.9x without, and "AI" scored 2.6x against 3.7x. Winners only and a small sample, so this is a lead, not proof.

## In a build video

- The voice is a free take (`yt voice free`, `docs/how-to/talk-over-the-picture.md`) when `voice.mode` is `free`. With no mode set, it's lines.
- The owner is not a native speaker and not an emotional talker. Never plan the voice around live or acted emotion in the delivery. The narrator's setup and reactions in the words are fine (see "Setup, suspense and reactions"). The reactions come from the owner's typed words to the agents (on the record, with times, on the capture cards), the picture, the game's own sound and the cut's timing. A calm short verdict is fine. The voice bakeoff that settled this is in the nes-rebuild ep2 folder, `bakeoffs/2026-11-26-voice-capture.md` (free take over a hybrid and a live voice).
- The same sound from one session to the next: normal volume with the mic close (ep1 sounded muffled from mic distance). Never push louder; `yt audio level` and `yt audio loudness --fix` set the level. Don't force the pronunciation: redo the one line, not the take. Same mic spot, chair and gain, and one sitting per video.
- Follow-up, untested: `yt voice clone revoice` with the channel's clone would make every session sound the same. `docs/how-to/clone-the-voice.md` covers `read` and the booth's `revoice` only, not a free take. It needs a test of 3 or 4 lines first. Any cloned line is marked `synthetic`.

## What the tools say

`yt hook score` and `yt cut story` only warn, and only about the first 20 s: a hello, a subscribe ask, "in this video", a recap of an earlier episode, a word that runs down the subject ("boring"), a sponsor mention, or an opening that runs far past 20 s. A warning is a prompt to look, not a refusal. The owner decides.

Why it is built this way: `docs/explanation/channel-voice.md`.
