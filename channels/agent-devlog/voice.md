# Agent Devlog: how the voice talks

This file loads after the channel rules, for every Agent Devlog video. It sets how the spoken words sound: the hook above all, then the first minute, then the rest. Read it before you write or judge any line the owner will say. "Report rule N" is one of the 15 hook rules in the speech-patterns research (24 openings from 9 creators, plus 10 niche videos), kept in the gta6 video folder. The evidence behind each rule, with its numbers, is in the yt foundation at `docs/explanation/channel-voice.md`. The samples are small, so this is direction, not law. Where a check enforces a rule, the check is named in brackets.

The owner's brief (2026-11-18): the narration has to sound like a person talking live, "as if my head was in the video". Joy, life and some entertainment, not a caption read aloud.

## The hook

- Start talking at once. The first word lands within 2 s of the start (22 of 24 did; median 0.1 s). Report rule 1.
- The first sentence is a statement under 20 words that names the thing or the rule. Never a question, never the channel name. Report rule 2. [yt hook score, yt cut story]
- No hello, subscribe ask, sponsor line, shout-out or "welcome" in the first 20 s. Keep them out of the first 120 s. A short hello after the hook is the owner's choice, 1 to 4 s at most. Report rule 3. [yt hook score, yt cut story]
- Shape: a true joke aimed at the owner, the premise in one line, the result on screen while it is said, one live line in the present tense, then the stake as a rule. Report rules 4, 8 and 10. The model is `cant-park`: "I've never built a city. I can barely park a car. So I typed one sentence into an AI, ... and it built me this. ... I'm driving it right now. Next round, the sentence gets harder. Then harder. Let's see where it gives out."
- Say the stake as a rule, not a promise: "let's see where it gives out", not "until it breaks". The break may not happen. Report rules 7 and 10.
- One number or cost, from the real build (a time limit, a day count, a count of attempts). No spec lists, no model or version names in the first 60 s. Report rule 5.
- The joke and the admission must be true and come from the record. The owner confirms them before recording. Report rule 8.
- No reaction words in the first 20 s: "bro", "wait", "whoa". [yt hook score, yt cut story] Report rule 13.
- Pace for the hook: 170 to 200 words a minute, so at most 66 words in 20 s. This is for the hook only. The rest of the video keeps the channel's pace. Report rule 11. [yt hook score, yt cut story]

## The first minute and after

- "I" more than "you". The owner is the one taking the risk. Say "I" or "my" at least 8 times in the first 60 s, and "you" at least once. Report rule 6.
- At least one stakes word in the first 60 s, in plain words (what could fail). Report rule 7.
- The AI gets a name or a role, and one line it "says". Never frame the video as models racing each other, and never "X versus Y make GTA". Report rule 9.
- Contractions. One idea per sentence. Short sentences. Rewrite any sentence that fails when read aloud. Report rule 14.
- Use a specific first-hand detail from the build over a stock phrase. The tells of a script that sounds fake are "And honestly?", "The result?", "it's not X, it's Y", the same rhythm every line, and no real detail. Report rules 14 and 15.
- Connectives ("because", "but", "so", "then") roughly 15 to 30 per 1,000 words in the first 2 minutes, as "so ... but ..." pairs, not "so we're going to...". This is guidance. The story check keeps its own floor. Report rule 12.
- Banned in the opening: "in this video", "in today's video", "without further ado", "it's worth noting", "let's get started", "smash that like", "like and subscribe", "and honestly?", "the result?", and "it's not X, it's Y". [yt hook score, yt cut story] Report rule 15. After the opening the same list is a warning: keep one only on purpose. [yt cut story]

## Delivery

- Mark at least three stressed words in the hook, where the pitch rises or falls on purpose. Pitch variety is what makes a faceless voice sound alive. Report rule 14, and the Kim and Smilek 2024 study in `docs/explanation/channel-voice.md`.
- Record in short takes, aimed at one friend, not at an audience.
- Play the take back once. Speakers hear more variety in themselves than listeners do.
- Plan the first line. Do not improvise it.

## Not decided here

The pace of the rest of the video (150 to 180 words a minute today) is the owner's call. The report finds 150 slow for a hook and fine as a whole-video average. See open question 1 in `workspace/features/channel-voice/spec.md`.
