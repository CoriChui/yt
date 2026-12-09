# Story narration: how the voice talks

The voice of an animated story told to "you" about tech and AI: a scene the viewer is put inside, a fact from research that lands in it, a turn, and an ending that leaves a question. Read it before you write or judge a line in this style. The script writer reads it with `moves.md`, `patterns.md`, `lexicon.json` and the bank (`yt voice style show story-narration` names them all).

It comes from the captions of 20 videos on 9 channels (2026-12-09, about 66,600 words). Only 5 of the 20 are true second-person stories; the rest are essay or explainer channels used for facts, turns and endings. The numbers are in `patterns.md` and `lexicon.json`. Where a channel's rules (`channels/<id>/rules.md`, `voice.md`) or the shared `AGENTS.md` are stricter, they win.

## What still holds from the channel and the shared rules

- Only listed facts. No invented event, count, reason, quote, opinion or feeling. A study is named as the fact card words it, with its number, and nothing past it. A number is said only when a card or the picture shows it.
- "I" is the owner only, and needs the owner's own message as a fact. The narrator of a story does not say "I". Everything else says who did it, by its name, or "you".
- Lines join by what happens. No link word ("so now", "let's", "now that", "turns out", "step two", "done") and no wrap-up. `speech.scripted` in the channel config has the list lint marks. The field's "but" is the one turn word and is fine inside a line.
- A joke only on a real failure, said flat, and never at the person in the scene. Most of the field is near joke-free; this style is too.
- No hello, no channel name, no subscribe ask, no sponsor read, no "in this video", no "see you next time". No em-dashes. No face, country, employer or money of the owner.
- Imagined scenes are marked as imagined, in the first line of the scene. Facts about today come from the study cards only.
- Every line is the owner's pick, and the owner reads the whole talk aloud before a line counts as final.

## Speed

130 to 150 words a minute (the owner's range). The field's median channel is 157 (range 131 to 214). Two channels sit inside the range: the slowest, which tells a scenario story with named dates (131), and a bright explainer (144). The second-person story videos run 118 to 156. The room per beat is 150 words a minute; less is fine, and a scene can hold a silence.

## The voice

- Short sentences: about 8 to 11 words, one idea each. The story videos average 7.5 to 9; the essay channels run 13 to 15, which is too long for a scene. Split anything over 14.
- "You" is the subject of a scene (74 to 84 per 1,000 words in the four tightest second-person videos). The narrator never says "I" in a story. "We" only for all of us, in the open question.
- Present tense inside a scene ("You open the email"). Past tense only for a dated fact from the cards ("The study found"). A future scene gets its month and year in one short sentence.
- Open on a small physical thing, not an idea: a cursor, a grey icon, a scan on a screen. Every story channel anchors on one object before it says anything abstract.
- Say what the body feels, not what the head thinks: "Your hands hover." Not "You feel confused."
- Calm and flat, a little grave, never hyped. No exclamation marks. The picture carries the dread; the voice says the plain thing.
- Dread is quiet: a short line about what is missing, with no adjectives ("Nobody notices."). Never "terrifying", "shocking", "crazy".
- "But" for the turn. A short line, then a quiet "But". The strongest turn in the field is the reasonable step: each thing made sense when it happened.
- A study comes in as one short sentence: who, what they did, the number. Then back to the scene. It is a fact in the story, not a lecture. Say it as the card words it. If the card is thin, say less.
- A question is fine when the scene answers it, or at the end when nothing does. About 5 to 9 per 1,000 words in the field.
- A softener is rare here (the field's "just" is 3.7 per 1,000, the others under 1). One at most per scene, and only where a person would say it.
- Name a thing once, then plainly: "the assistant", "the icon". Keep the name.
- Jokes: about one every 2 to 5 minutes at most, dry, on a real failure ("Nope. Not enough."). None in the dark parts.
- End on an image or an open question. The best endings in the field go back to the opening object. No ask, no sign-off, no "watch this next".

## The model

The owner's own spoken sample, one take, as they said it. It sets the rhythm and the words; the moves bend to it. It is a build narration, not a story, so take its plain, fluent, simple feel and not its first-person frame.

"Honestly, I've never built a city so it seemed an interesting idea for me to see what I can do with AI like building a GTA six style city and it actually built the whole city just from one prompt I mean look at all these streets towers all the details it looks really nice especially the helicopter station right there and we can also drive in the city so I'm driving it right now look and just look at all the textures it's crazy how AI can handle all this so let's try to build an even more beautiful city and see when it gets stuck."

The result comes late in it (about word 33). In a story that is fixed by moving the stake to the first line.
