# Why the Agent Devlog voice sounds the way it does

Background reading for `channels/agent-devlog/voice.md`. The voice file is short on purpose. In free mode the owner talks naturally, the edit trims and only the first line is planned. In lines mode the owner picks from a draft. In both the checks only warn. This page keeps the research that came before, and what changed after it.

## What changed on 2026-11-18

The first version of the voice file turned the research below into a rule list, and the checks refused openings that broke it. The owner heard the result and said "it still sounds not natural, people don't talk like that." They also said there are no rules for how a person speaks: it is fluent, simple, "as if explaining to your close friends the process with excitement and interest."

A bakeoff on the first 60 s of 34 real transcripts (24 from 9 top creators, 10 niche AI-city videos) scored the rule-written format last (53). Free talk with one planned first line and warnings only scored first (78.5). The report is in the gta6 video folder: `docs/bakeoffs/2026-11-18-channel-voice-approach.md`. Its main points: the owner's filler rate (2.8 per 100 words) sits inside the creators' range; a 66-word cap in 20 s would refuse MrBeast; only 4 of the weak niche openings failed on greetings or subscribe asks, so strict checks buy little over warnings.

So the checks in `channels/agent-devlog/config.json` under `speech.opening` are warnings: a greeting, a subscribe ask, "in this video", a recap of an earlier episode (`recap`), a word that runs down the subject (`negative`), a sponsor mention, and an opening past `longSec`. The recap and negative checks came from the 2026-12-08 channel read: the roguelike episode opened "In the previous episode..." and "Honestly, it's boring", and lost 31% of viewers by 0:16 against 56 to 60% still watching at 0:30 on the videos that opened on the result. One video, so it is a warning, not a rule. The question-first, reaction-word and word-cap checks are gone. A stock phrase after the first 20 s is still a warning (`speech-banned`). They run in `yt hook score` and in the story check (`yt cut story`, `yt build`), and none of them changes an exit code. The story channel has none of this.

## What changed on 2026-11-30

Lines mode got a script draft (`docs/how-to/draft-the-voice.md`). Free mode stayed as it was. The owner wanted "two complete options, full scripts draft and free form".

The phrase bank comes from the captions of 78 videos on 61 channels (591 lines, 32 situations). How a writer should use it was tested on ten beats of one video, by the same model and effort:

- A hand-picked sheet of 99 phrases: closest to the owner's sample, repeats its openers. 63k tokens.
- The whole bank and the findings: sharper, about twice the tokens (125k).
- Findings only, no bank: calm and plain. 64k.
- Templates from the whole bank: the most personality, and the most at risk of copied sentences and invented reasons. 122k. The owner picked this one.

Each way has one script, and nobody scored the last three; the owner's pick is the only thing that separates them. Before that, two blind judges compared models and efforts. The same script scored 81.1 in one round and 73.2 in another, so gaps under about 8 points mean nothing. One model came first among three at high effort in both judges' lists. Higher effort showed no gain.

The lint's checks exist because of what the test showed: "Very strategic." came through whole from the bank, and every writer added a reason no fact gave.

The sections below are the research as it stood before 2026-11-18. Read them as evidence and direction, not as rules for the owner to follow.

## Where it came from

On 2026-11-18 the owner found the first hook flat: "It's super short without joy, life and entertainment. We are not welcoming users, we are not excited." They asked for research across top YouTubers and for one format that holds across the channel.

The research is a report in the gta6 video folder, `research/reports/YouTube hook speech patterns.md`, with notes next to it. Below, "report rule N" is one of its 15 hook rules. The notes hold the counts and video ids.

## What the evidence is, and how strong

- Top creators: captions of 24 openings from 9 build, engineering and gaming creators (Rober, Reeves, Code Bullet, Lague, Dani, MrBeast, Fireship, Stuff Made Here, Blackthornprod). Counted by script, first 60 s each.
- The niche: 10 of 23 planned videos in the "AI builds a city or GTA" lane. 13 caption downloads were rate-limited, and the middle tier (7.9x to 22.5x) is missing. The top 3 videos (1405x, 26.5x, 14.5x the channel median) are the lead.
- Published work: one measured study of voice (Kim and Smilek 2024: two randomized studies, 139 and 204 students) and a speed study (Murphy et al. 2021).
- Nothing here shows that a trait causes more views. The sets are most-viewed picks, so survivorship applies, and title, thumbnail and channel size also drive outlier scores. Treat it as direction.

## Rules and their numbers

Opening, first words:

- Talk within 2 s: 22 of 24 did, median 0.1 s (report rule 1).
- First sentence is a statement that names the thing, never a question: none of 24 opened with a question; 11 opened on a result, claim or "this is the thing" line (report rule 2).
- No greeting, subscribe, sponsor or "welcome" in the first 20 s: 16 of 24 had none for 60 s; none of the niche top 3 had one in 120 s, and 3 of the bottom 7 did within 20 s (report rule 3). Now a warning: `greeting`, `subscribe`, `sponsor`. The report found no retention data on greetings, so this rests on the pattern, not a test.
- Show the premise and the result on screen while it is spoken (report rule 4). Not a check: it is about the picture.

Voice:

- "I" beats "you" in 20 of 24 openings (median 8 against 3.5). All three niche breakouts said "I" 10 to 15 times in 60 s, against 6 for the weaker seven (report rule 6). Guidance only.
- A stakes word: 21 of 24. The stakes are more often time and effort than money (report rule 7). Guidance only.
- A number: 23 of 24, but the niche breakouts used few (0, 2 and 5 in 60 s) and four of the weaker seven used 9 to 11, mostly specs. One cost or rule works; a spec list does not (report rule 5). Guidance only.
- A self-aimed joke or honest admission is nearly universal ("I completely underestimated my adversary", "That could have gone better"). It has to be true (report rule 8). Guidance only.
- The AI gets a name or role. Five "ChatGPT versus X make GTA" videos treat models as racers and read as copies; the 26.5x video names its AI (report rule 9). Guidance only.
- Say the harder rounds as a rule in one short sentence (report rule 10). Guidance only.
- Reaction words ("bro", "wait", "whoa") have a median of zero in the top openings. The 3.1x and 0.4x niche videos burst into them after the claim (report rule 13). No longer checked.

Pace:

- The 24 openings run a median 186 words in the first 60 s and about 208 words a minute while speaking. Voice-only creators run slower: median 174 words in 60 s, about 200 speaking. The niche breakouts ran 151, 186 and 205 (report, pacing section).
- So the hook pace is 170 to 200 words a minute (report rule 11, which marks the range as the report's own choice). The word cap that used 200 words a minute over 20 s (66 words) is gone. The pace now only turns words into seconds for the `long-opening` warning.
- The channel's 150 to 180 for a whole video is kept. Speed studies show comprehension holds well above 150 (Murphy et al. 2021: about the same at 1.5x and 2x), and the claims that 130 to 160 is "optimal" come from marketing blogs with no data. Whether to raise the whole-video pace is the owner's call.
- Connectives ("because", "but", "so", "then"): median 24.4 per 1,000 words in the first 2 minutes, range 4.8 to 47.5. The niche breakouts averaged 16 and the weaker seven 26. The report suggests 15 to 30, its own choice (report rule 12). Guidance only. The story check keeps its own floor.

Delivery:

- Pitch variety, not volume or speed, raised felt engagement for a speaker with no face in the Kim and Smilek 2024 studies, and it raised the wish to watch the next lecture (d = 0.97, hypothetical intent). It did not change quiz scores. The effect is from students and lectures, so expect a smaller, noisier one here (report rule 14).
- Speakers think they sound more varied than listeners hear, so the take is played back once (report rule 14).
- Heavily reworked writing is what lets a calm narrator work (Kurzgesagt). A build channel records against a finished screen capture and has no such rewrite time, so it plans the first line and uses pitch (report, delivery section).

Words to avoid:

- The ban list comes from forum complaints about scripts that sound AI-written: "And honestly?", "The result?", "it's not X, it's Y", plus "in today's video", "without further ado" and "it's worth noting" (report rule 15). The evidence is anecdote, not data. In the first 20 s "in today's video" and "in this video" now warn as `in-this-video`. After the first 20 s the stock list is a warning, `speech-banned`, so an honest line can stay.
- The cheap opposite is one specific first-hand detail from the build.

## What the checks do and do not do

They look at the first 20 s only, and every one is a warning. A warning can be wrong about an honest line, and then the owner keeps the line. The checks do not judge whether a hook is good. Pitch, the joke and the live feel are for the owner to hear. The model is the owner's own spoken sample, quoted in `voice.md`, which raises no warning.

## Where it applies

- `yt init` adds the import to a new Agent Devlog folder. For an existing folder, `yt channel link --apply <folder>` adds it, and `yt doctor` warns when it is missing.
- `yt channel path voice` prints the file, or exits 1 for a channel without one.
- The hook, paper-edit, build, voiceover and shorts commands read it first. The hook and Shorts commands start from the owner's words and trim only. The other three do the same in free mode, and in lines mode they use the lines the owner picked, edited or said.
- The story channel has no `voice.md` and no `speech` config. It will get its own when it has its own research.

## When to change it

Thresholds are provisional until the channel's own retention data replaces them. One video's dip is a note; two is a rule (the shared rules). When a hook records and the retention curve of its first 60 s is in, compare it with the report's numbers and change the format here.
