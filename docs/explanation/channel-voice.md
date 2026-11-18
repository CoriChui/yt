# Why the Agent Devlog voice sounds the way it does

This explains the speech format in `channels/agent-devlog/voice.md`: what the evidence says, how strong it is, and which parts became checks. The format loads in every Agent Devlog video folder. The checks are set in `channels/agent-devlog/config.json` under `speech.opening`, and they run in `yt hook score` and in the story check (`yt cut story`, `yt build`). The story channel has none of this.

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
- First sentence is a statement that names the thing, never a question: none of 24 opened with a question; 11 opened on a result, claim or "this is the thing" line (report rule 2). Check: `question-first`.
- No greeting, subscribe, sponsor or "welcome" in the first 20 s: 16 of 24 had none for 60 s; none of the niche top 3 had one in 120 s, and 3 of the bottom 7 did within 20 s (report rule 3). Check: `greeting`. The report found no retention data on greetings, so this rests on the pattern, not a test.
- Show the premise and the result on screen while it is spoken (report rule 4). Not a check: it is about the picture.

Voice:

- "I" beats "you" in 20 of 24 openings (median 8 against 3.5). All three niche breakouts said "I" 10 to 15 times in 60 s, against 6 for the weaker seven (report rule 6). Guidance only.
- A stakes word: 21 of 24. The stakes are more often time and effort than money (report rule 7). Guidance only.
- A number: 23 of 24, but the niche breakouts used few (0, 2 and 5 in 60 s) and four of the weaker seven used 9 to 11, mostly specs. One cost or rule works; a spec list does not (report rule 5). Guidance only.
- A self-aimed joke or honest admission is nearly universal ("I completely underestimated my adversary", "That could have gone better"). It has to be true (report rule 8). Guidance only.
- The AI gets a name or role. Five "ChatGPT versus X make GTA" videos treat models as racers and read as copies; the 26.5x video names its AI (report rule 9). Guidance only.
- Say the harder rounds as a rule in one short sentence (report rule 10). Guidance only.
- Reaction words ("bro", "wait", "whoa") have a median of zero in the top openings. The 3.1x and 0.4x niche videos burst into them after the claim (report rule 13). Check: `reaction-word`.

Pace:

- The 24 openings run a median 186 words in the first 60 s and about 208 words a minute while speaking. Voice-only creators run slower: median 174 words in 60 s, about 200 speaking. The niche breakouts ran 151, 186 and 205 (report, pacing section).
- So the hook pace is 170 to 200 words a minute (report rule 11, which marks the range as the report's own choice). Check: `too-many-words`, at 200 words a minute over 20 s, which is 66 words. A hook that cannot be said in 20 s is refused.
- The channel's 150 to 180 for a whole video is kept. Speed studies show comprehension holds well above 150 (Murphy et al. 2021: about the same at 1.5x and 2x), and the claims that 130 to 160 is "optimal" come from marketing blogs with no data. Whether to raise the whole-video pace is the owner's call.
- Connectives ("because", "but", "so", "then"): median 24.4 per 1,000 words in the first 2 minutes, range 4.8 to 47.5. The niche breakouts averaged 16 and the weaker seven 26. The report suggests 15 to 30, its own choice (report rule 12). Guidance only. The story check keeps its own floor.

Delivery:

- Pitch variety, not volume or speed, raised felt engagement for a speaker with no face in the Kim and Smilek 2024 studies, and it raised the wish to watch the next lecture (d = 0.97, hypothetical intent). It did not change quiz scores. The effect is from students and lectures, so expect a smaller, noisier one here (report rule 14).
- Speakers think they sound more varied than listeners hear, so the take is played back once (report rule 14).
- Heavily reworked writing is what lets a calm narrator work (Kurzgesagt). A build channel records against a finished screen capture and has no such rewrite time, so it plans the first line and uses pitch (report, delivery section).

Words to avoid:

- The ban list comes from forum complaints about scripts that sound AI-written: "And honestly?", "The result?", "it's not X, it's Y", plus "in today's video", "without further ado" and "it's worth noting" (report rule 15). The evidence is anecdote, not data. Check: `banned-phrase` is an error in the opening (`yt hook score`, `speech-opening` in `yt cut story`). After the first 20 s the same list is a warning, `speech-banned`, so an honest line can stay. The owner picked that on 2026-11-18.
- The cheap opposite is one specific first-hand detail from the build.

## What the checks do and do not do

They look at the first 20 s only. They are errors, not warnings, because the owner's brief made the opening the most important part of the channel. A check can refuse an honest line: "we wait for the build" in the first 20 s fails `reaction-word`. The fix is to reword it. Whether to narrow that is an open question in `workspace/features/channel-voice/spec.md`.

The checks do not judge whether a hook is good. Pitch, the true joke and the live feel are for the owner to hear. The model is the hook the owner picked, `cant-park`, which passes every check (52 words, no greeting, no question first).

## Where it applies

- `yt init` adds the import to a new Agent Devlog folder. For an existing folder, `yt channel link --apply <folder>` adds it, and `yt doctor` warns when it is missing.
- `yt channel path voice` prints the file, or exits 1 for a channel without one.
- The hook, paper-edit, build, voiceover and shorts commands read it before they write spoken words.
- The story channel has no `voice.md` and no `speech` config. It will get its own when it has its own research.

## When to change it

Thresholds are provisional until the channel's own retention data replaces them. One video's dip is a note; two is a rule (the shared rules). When a hook records and the retention curve of its first 60 s is in, compare it with the report's numbers and change the format here.
