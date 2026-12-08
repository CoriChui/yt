---
name: story-principles
description: Evidence on what makes a video like this land (hooks, peaks, pacing, showing the thing, endings, packaging), with sample sizes and how strong each finding is. Use in a yt video folder when writing or judging a hook, a story brief, a script, a cut or packaging.
---

# Story principles

The rules live in the foundation's `AGENTS.md`. This is the evidence behind them, so a judgment can say why. Numbers come from about 300 outlier videos, 3,000 comments on 15 videos and the replay heatmaps of 25, rated by one person. Every threshold is provisional until the channel's own retention data replaces it: one video's dip is a note, two is a rule.

This evidence comes from build videos. It does not yet apply to the story channel.

## The hook

- A method question ("how do you do X under limit Y?") describes the work. It is not a stake. The viewer needs a question about the result, a person or a mystery. In one past episode a method question was carried through ten edit versions untested; scoring the versions on structure never caught it, because every one inherited it.
- So: test the hook sentence on its own, against outlier data, across angle families, before any edit work. Give it a bakeoff round of its own (`/yt:hook`). Never ask a rubric to grade the hook against itself.
- The first 20 seconds: the artifact working or the odd thing happening, plus one sentence naming the question about the result, in words a stranger gets. The method comes after, as the answer.
- In 7 of 25 videos the first 3% was the replay maximum: spend the hook on the strongest picture.
- Creator advice for this stage, with grades: `creator-rules.md`, section Hook.

## Three signals

An angle that wins clicks, talk and attention is safe to lead with; one that wins only clicks is a title, not a video.

- Clicks: angle lifts are in config (`hook.families`). AI as the headline lifts below average (0.56, n=107). A constraint or a person alone is flat (about 1.1); it frames a story but needs a result or a question on top.
- Talk: the thing itself is the top comment subject (17% of comments, 30% of likes). Creator personality, admiration and struggle together are about 20%. Quoted moments are gaps between what was said and what happened. Skepticism is 24% of comments on AI videos. Exactness is a trust word, not a cheer word (1.4% of comments).
- Attention: explanations with a designed visual peak (24% of peaks); results 16%; a single joke line is the most common top peak. Comparisons peak only when the sides differ and are labelled. Dips: plain footage under narration, end cards, dense talk with no visual, setup.

## Showing the thing

- The thing being built, working: on screen by 0:20, 30% or more of the runtime, and the last thing we see. Comparable videos ran 32 to 76%. Say how you counted.
- One artifact-heavy hit drew praise; two artifact-light ones drew skeptics (n=3, weak).

## Pacing and voice

- Reference editors cut with median shots of 1.7 to 20 s. Keep the median beat at 10 s or less; a long shot changes something every 1 to 2 s.
- Speak at 150 to 180 words a minute where the voice speaks; every beat long enough for its line.
- The narration must be followed by ear alone, with no picture. Every sentence has a subject and a verb ("and she, a drill" is not one). One gag a sentence, never three in a comma list. Name a thing before you lean on it ("her decoy" before "hers"). The line sets the shot length, not the reverse: a story cut into one short piece per 2 s shot was "hard to grasp the sense" (what-if-boss-ai, 2026-12-07) at a connective rate inside the range. `yt cut story` and `yt voice lint` warn on `fragments`, `gapped-clause`, `gag-list`, `bare-possessive`, `squeeze` and `shot-fit`.
- Connective words (because, but, so, then) at 25 to 35 per 1,000 words in comparable scripts; bare status lines ("Built. Judged.") at about 0%. Strong evidence: all three comparison groups agree. `yt cut story` warns under 15 per 1,000, a floor under that range. Fix delivery, not content: a plain definition at the moment of need, a question before an explanation, a doubt before a reveal.
- Pair each number with an object. Speak a number only when the picture shows it.
- Creator advice for this stage, with grades: `creator-rules.md`, sections Script and Cut.

- Shape: hook (constraint, artifact, goal; 20 to 30 s), a short setup with designed visuals, attempts that each end in a result told with its consequence, the turn (a failure or a twist), the payoff on the artifact, what is next over the artifact.
- No bare status lines. Tell a result with what it means. A callback is a plain statement ("That fix from the start? This is it."), never a question.
- Quotes get reading time, with the voice off their words. The reading time is one number (`story.thresholds.readBaseSec` and `readWordsPerSec`), checked by `yt cut story` as `reading-time`. Silence is fine at the biggest result.
- "I" is for the owner, and it reports a decision, a doubt or a cost, never admin ("I carry it"). Give the goal by 0:30 and decisions with a reason ("I didn't like X, so").
- Honesty answers skepticism: the method (a wall, a judge, hidden tests) gets one line and one picture, as the answer to "it just copied". Not a section.
- No jargon a viewer cannot see. If a term has no picture, use a plain word or show it first.

## Peaks and tension

- Plan 3 to 5 peaks of at least two kinds (reveal, fail, twist, labelled difference, dry joke, quotable odd moment), one in every third of the video, each with a setup in the 30 seconds before it.
- Never more than two wins in a row without a risk, a doubt or a reaction. A stretch of "it worked" with no open loop was the likeliest big drop in a past cut.
- Plant the real drama early as an open loop. Keep real chronology; reversing it cost a candidate several honesty repairs.
- A setup stretch with no person, joke or result reads as distant. Cap it near 35 s; the human problem first, the definition second.

## Shot choices

- Pick the footage at the moment the line appears, check it (`yt cut verify`), give it a push-in or a spotlight. Colours keep one meaning across the video.
- Artifact footage must be smooth. A source that changes picture less than once a second is held pictures: mark it `held`, keep it short, and say so. Prefer a labelled render from the real code, or a new session with its real date, over stretching choppy footage.
- A motion scene explains one mechanism, revealed in the order the voice says it.
- Cards are short, three lines at most. The end screen runs over the artifact, not a still card.
- A comparison peaks only when the sides differ and are labelled. An exact match gets one short verdict at the payoff.

## Choosing and critiquing

- Restate an ambiguous creative ask in one line, or a quick sketch, before building it.
- For any choice that changes picture or pacing, go up the ladder: fact-check the claim against logs or the real code; sketches and the pacing strip (`yt cut preview <spec>`); the owner picks; the real render; then a hard fact check and a cold viewer. Do not skip a rung.
- The critique pass before the owner sees a cut: `yt cut story`, `yt cut verify`, `yt cut focus --plan`, `yt motion check` (every text readable at phone size), then each voice line against the record (numbers from judge or test runs, times from session logs, who typed what from the panes). A line with no source is cut or rewritten.
- After every structural change, match voice to picture again (every said number, name and result is on screen near its word) and repeat until a round comes back clean. Hook beats the owner locked are out of scope.
- Grade with `rubric.md` against the comparison set, not in a vacuum. Then a cold reviewer watches the cut and is given the cut, never your conclusions.
- `yt cut beat` draws a few beats for a quick look; `yt cut qa` is the gate.

## Endings

- Median ending (last story beat to last frame) 58 s, range 15 to 100 s.
- The order that works: the last story beat shown and held, one short statement, a wordless tail on a designed image. The strongest end on the result held with nothing said over it.
- The cliff is at credits or a sponsor read, not the last story beat. Stacked asks keep attention at the floor.
- A question to viewers comes before the sign-off, never as the last line.

## Unfinished work

- 67% of 42 first videos showed a prototype; 82% of those beat their channel's median. Nobody complained it was unfinished. Say plainly, once, near the end, what is in, what is not and what comes next; one short self-aware true line; one question about the artifact.
- Episode 1 beat the later-episode median in 15 of 19 series. Expect episode 2 to get fewer views.

## Packaging

- Titles: the constraint named, first person for builds, effort as a number. Median winner 50 characters. Never overclaim ("perfectly", "first try", "fully automated").
- A time frame in the title ("in 7 days", "in one day", "I spent 2 years") is the one finding that held in a pre-registered test: hit 35, weak 11 of 129 same-channel pairs (see Hits against weak videos). It must be true: no time frame for a video that had no deadline. Without one, the closest true stand-in is effort as a count (rounds, runs).
- Naming the AI in the title picks who clicks, not how many: inside AI channels hits and flops both name it (hit 3, weak 4 where they differ).
- Thumbnails: 3 to 5 words beat 0 to 2. An object as the character works for a faceless channel. Identical side-by-sides score low; a before/after with a clear change leaned positive within channels (23 vs 11, not significant after correction). Keep the bottom-right corner clear for the duration badge.
- Creator advice for this stage, with grades: `creator-rules.md`, section Packaging.

## Hits against weak videos (2026-12-06)

Two studies of same-channel pairs (a hit at 3x or more of its channel's median against a weak video at 0.5x or less, same format), coded blind to views. Round 1: 40 pairs, about 45 features, nothing survived correction. Round 2: 129 new pairs from 165 game-dev and AI-build channels, 7 pre-registered hypotheses, one-sided sign test, Holm correction. Report: `2026-12-06-hits-vs-weak-r2/report.md` in the owner's reports folder. These are long videos; for Shorts they are a guess.

- Holds: a time frame in the title (above, Packaging).
- Exploratory, worth acting on: the subject fills the opening frame (hit 55, weak 28). A busy opening frame did not help (weak busier 77 vs 51), brightness made no difference. So in the first seconds make the hero big, not the effects many.
- Did not hold: an open loop in the first 60 s (33 vs 21), fewer setup sentences before the stake (44 vs 48), setbacks per 10 minutes (64 vs 60), a number in the first 20 s (26 vs 23), a bright and busy opening (62 vs 66). Keep these as craft choices, not as levers on views.
- Hits were longer in 85 of 129 pairs; raw counts of anything (setbacks, beats) mostly measure length.
- Shorts (2026-12-05, 54 outlier Shorts on the same ground): 51 were voiced, median 1.21x their channel; the 3 text-only ones ran 0.65 to 0.86x. Keep the voice.

## Grading a whole cut

Use `rubric.md` next to this file: ten weighted dimensions, scored against the comparison set, each with the cheapest fix that would raise it.

## Not proven yet

The channel's own retention and click-through; stake-first against method-first hooks on this channel; whether naming tools in a story title helps (within AI channels it did not separate hits from flops); faces on thumbnails; what feels finished. Build no hard rule on these.

Creator advice for after publish, and the claims still being tested, with grades: `creator-rules.md`, sections After publish and Testing.
