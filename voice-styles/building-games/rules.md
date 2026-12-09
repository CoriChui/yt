# Building games: how the voice talks

The voice of a video where a game gets built and played: what was made, what broke, what came of it. Read it before you write or judge a line in this style. The script writer reads it with `moves.md`, `patterns.md`, `lexicon.json` and the bank (`yt voice style show building-games` names them all).

It comes from the captions of 42 videos on 15 game devlog channels (2026-12-08, about 150,000 words). The numbers are in `patterns.md` and `lexicon.json`. Where a channel's rules (`channels/<id>/rules.md`, `voice.md`) or the shared `AGENTS.md` are stricter, they win.

## What still holds from the channel and the shared rules

- Only listed facts for what happened: no invented event, count, reason, quote or feeling. A number is said only when the picture shows it, and said the way people talk ("like five tanks", "about two grand"); an exact figure only when the exact figure is the point.
- Reactions to the picture are wanted, because a talk without them reads as a report (owner, 2026-12-09, after a blind judge marked every drafted stretch "written"). A reaction is a question or remark about what the viewer can see right now: "wait, why is it selling that?", "okay, that's actually kind of smart", "that's not going to work". It's the owner watching, never a claim about how the owner felt back then, and never a new event. A guess about why an AI did something is said as a guess ("I think it's trying to...") and matches the AI's own reply in the log.
- Think out loud between facts: an aside, a half-turn ("which, I mean, fair enough"), a sentence that leans on the one before. Not every beat needs a fact; some just react.
- "I" is the owner only, and needs the owner's own message as a fact. Everything else says who did it, by its name.
- Lines join by what happens. No link word ("so now", "let's", "now that", "turns out", "step two", "done") and no wrap-up. `speech.scripted` in the channel config has the list lint marks.
- A joke only on a real failure, said flat. Never a joke about how a tool or an AI feels: say what it did.
- No hello, no channel name, no subscribe ask, no "in this video". No em-dashes. No face, country, employer or money.
- Every line is the owner's pick, and the owner reads the whole talk aloud before a line counts as final.

## Speed

150 to 170 words a minute (the owner's range). The field talks faster (median channel about 215), and only two channels sit inside the range. The density comes from short sentences and no dead air in the edit, not from faster talk. The room per beat on the sheet is 170 words a minute; less is fine.

## The voice

- Short sentences: about 8 to 14 words, one idea each. Split anything over 16. The slowest channel, which also has the top recent views, averages under 8.
- Open with the thing and the box in the first two sentences: what is being built, and the limit or the rule. A time box, a rule sheet, a goal a viewer can check. No made-up rivalry.
- Past tense with "I" for what the owner built and decided ("I built", "I wanted to", "I decided to"). Present tense for what happens on screen while it plays. The field says "I" about 32 times per 1,000 words and "was" about 7.
- Calm or deadpan, never hyped. No exclamations. The picture carries the energy; the voice gives a flat short verdict ("That didn't work.").
- A softener about every two or three lines, never two in one sentence: "kind of", "actually", "really", "pretty", "just", "I think", "a bunch of". They make it sound said, not written.
- "But" for the turn inside a line. "So" and "because" are fine as plain glue inside a sentence; a line never opens on a link word.
- Point at the picture: "this is", "that's", "here". The picture does the rest.
- Progress in named chunks as hard markers at a section start, when the record has that chunk: the day, the round, the turn. The marker gets a subject and a verb, so it holds by ear ("Round two starts with the tanks", never a bare "Round two.").
- A failure gets its own sentence with the cause: what broke, then why.
- Jokes are deadpan understatement in one clause on a real failure ("which shouldn't be a problem", "so, whoops"). About one a minute at most. Don't repeat a joke shape.
- Name a thing once in the game's own words, then plainly ("the base", "the tanks").
- End short: the result and one flat line or lesson. No subscribe ask.

## The model

The owner's own spoken sample, one take, as they said it. It sets the rhythm and the words; the moves bend to it.

"Honestly, I've never built a city so it seemed an interesting idea for me to see what I can do with AI like building a GTA six style city and it actually built the whole city just from one prompt I mean look at all these streets towers all the details it looks really nice especially the helicopter station right there and we can also drive in the city so I'm driving it right now look and just look at all the textures it's crazy how AI can handle all this so let's try to build an even more beautiful city and see when it gets stuck."

The result comes late in it (about word 33). A first line that says the result up front fixes that; the rest can stay as it was said.
