# Audit of the YouTube-craft rule book (R1 to R150)

Written 2026-11-17. Read-only audit. Nothing here changes a rule. It says what to adopt, change, test or drop before any of it goes into our tools.

## How I graded

- Grade A: numbers shown by two or more creators, or by YouTube staff. Grade B: numbers from one creator, or named examples from several. Grade C: own experience. Grade D: opinion only.
- Very little is real data. The notes tag many rules "data-shown", but I checked them: they are client numbers said aloud with no method (for example "60 to 70% leave in 10 seconds in some videos"). So A is rare and mostly staff.
- Creator counts are inflated in three ways. One idea is counted under several loose wordings (R2, R22, R113 with R117). Interviews chain: Alter summarises MrBeast, Colin and Samir host Galloway, so these are not independent. Some "creators" sell a service (strategy, an agency, a tool), so they gain from certain advice.
- Almost everything comes from face channels with an audience, in entertainment or vlog formats. The few staff statements are the best evidence, and they are statements, not published data.
- Our own numbers (SKILL.md, config) have a flaw too: about 300 outlier winners, one rater, no non-winners. They tell us what winners look like, not what causes a win.
- Verdicts: ADOPT (true as is), ADAPT (true with a change), TEST (check on our data), ALREADY (we hold it), REJECT (wrong or empty for us).
- Kinds: SCRIPT (a count, a duration, a word list), AGENT (a critic or reviewer judges), GATE (an owner decision), HABIT (a process step), STRATEGY (a channel-level call).
- Each entry: topic, grade, verdict, kind. Then the bias, then the reason or the change.

## 1. Every cluster

R1 (idea: draft title and thumbnail first). Grade B. ADAPT. Kind: GATE.
- Bias: Count is fair, but Galloway, MrBeast and Alter's MrBeast summary overlap. Big face channels, yet a title is a promise, so it transfers.
- Change: Write a rough one-line title and a thumbnail sketch at the idea gate. Final art stays after the cut and uses a real frame. Drop an idea whose promise has no visible result.

R2 (retention: open and close loops). Grade B. ALREADY. Kind: AGENT.
- Bias: Count looks loose: "tease next", "re-hook per segment" and "close loops" are three ideas. Mostly entertainment. Trinder says skip teases for educational viewers.
- Why: Held in SKILL.md "Peaks and tension" (open loop, no more than two wins in a row). Small add: end each segment on a pointer to the next.

R3 (idea: find outliers). Grade B. ALREADY. Kind: HABIT.
- Bias: Outlier lists are winners only (survivorship). Cheap and faceless.
- Why: Held in SKILL.md intro and the scout tools. Extend from hooks to topics. Also pull non-winners (proposals.md item 3).

R4 (idea: ask why the outlier worked, add a twist). Grade B. ADOPT. Kind: HABIT.
- Bias: Named examples, no face needed. Guards against wrong lessons from survivors.
- Do: Add two lines to the idea brief: why it worked, what is our twist. An agent can check the lines exist.

R5 (title: package makes a promise the video keeps). Grade A. ALREADY. Kind: AGENT.
- Bias: Staff say a misleading title or thumbnail cuts watch time (ubFTkoJkNX4). Not bound to a format.
- Why: Held in SKILL.md "Packaging" and AGENTS.md "Honesty". Critic check: the thumbnail picture appears in the first minute.

R6 (hook: confirm the promise in 5 to 10 s). Grade B. ADAPT. Kind: SCRIPT.
- Bias: "Data" is client talk ("60 to 70% leave in 10 s in some videos"), no method. Staff agree early loss costs most. Entertainment and face channels.
- Change: Ours is 20 s for the artifact. Tighten: the first 10 s show the picture the thumbnail promised. Move `artifactFirstBy` toward 10 as a warning first. Check on our replay curves.

R7 (script: one-page simple structure). Grade C. ALREADY. Kind: AGENT.
- Bias: The "data-shown" tag is a quote, not data. Generic story craft from entertainment.
- Why: Held in SKILL.md shape (hook, setup, attempts, turn, payoff). Nothing to add.

R8 (algorithm: one audience per channel). Grade B. ADAPT. Kind: STRATEGY.
- Bias: Staff say no category penalty, so the fear is overstated. They still say think of a channel as a brand.
- Change: Keep the advice, drop the fear. Write the lane in one sentence (see R41) and keep each video inside it. No need to hide old videos.

R9 (idea: pick topics you can stay with). Grade C. ADOPT. Kind: GATE.
- Bias: Testimony from face channels. True for anyone doing weeks of work.
- Do: Already the owner's call (AGENTS.md "Who decides"). Add one gate question: could we make ten of these?

R10 (title: thumbnail opens the gap, title closes it). Grade B. ADAPT. Kind: SCRIPT.
- Bias: Count fair. Named examples from big channels. No staff view.
- Change: Add a check: thumbnail words must not repeat title words (a word-overlap count). A judge reads whether the two do different jobs.

R11 (idea: broad appeal, curse of knowledge). Grade B. ADAPT. Kind: GATE.
- Bias: Devlog topics are narrow by nature, so this is the hard one for us. Same advice fights "start narrow" (R85).
- Change: At the idea gate, say the idea to one non-dev in one line. Narrow lane, broad framing: the title names a result a stranger wants.

R12 (thumbnail: glance test at phone size). Grade B. ADOPT. Kind: SCRIPT.
- Bias: Platform fact (most views are on phones). Includes YouTube Creators 2022.
- Do: Render the thumbnail at about 168x94 px. Script checks text height and element count. A judge reads it once.

R13 (hook: open with a picture, works on mute). Grade B. ADAPT. Kind: AGENT.
- Bias: The autoplay claim is MrBeast's and staff did not confirm it. The mute test is cheap and sound.
- Change: Held in part (SKILL.md "strongest picture"). Add: the first frames echo the thumbnail. Critic watches the opening with sound off.

R14 (thumbnail: three elements at most, one focus). Grade B. ALREADY. Kind: AGENT.
- Bias: Face channels, but "an object as the character" is already our rule.
- Why: Held in SKILL.md "Packaging". Add "three elements" to the critic's thumbnail question.

R15 (hook: cut throat-clearing). Grade B. ADOPT. Kind: SCRIPT.
- Bias: Count fair. Plain and format-free.
- Do: Word list on the first 30 s of the script: welcome, subscribe, in this video, let's get started, background. Also no logo stinger. AGENTS.md covers only endings.

R16 (idea: daily research habit, swipe file). Grade C. ADOPT. Kind: HABIT.
- Bias: Own experience. Our scout already plays this role.
- Do: Keep the scout outlier file as the swipe file. Add a "why I liked it" note per saved item.

R17 (script: keep struggle and failure). Grade B. ALREADY. Kind: AGENT.
- Bias: Ours is stricter: never invent anything.
- Why: Held in SKILL.md "Peaks and tension" and AGENTS.md "Honesty".

R18 (algorithm: the algorithm is the audience). Grade B. ALREADY. Kind: STRATEGY.
- Bias: Staff agree (per-viewer recommendations). Not actionable alone.
- Why: Held in SKILL.md "Three signals". No change.

R19 (script: capture first, write after). Grade C. ALREADY. Kind: HABIT.
- Bias: Own experience of vloggers. Our footage is real, so it fits.
- Why: Held: voice lines are checked against the record (AGENTS.md "Honesty"). The brief gate stays, but it plans the shape, not the facts.

R20 (channel: time-box, batch, templates). Grade C. ADAPT. Kind: HABIT.
- Bias: Own experience from solo creators. We already have tools as systems.
- Change: Add a round cap on edit loops. The "repeat until clean" voice-to-picture rule has no stop. Owner picks the cap.

R21 (script: 4th to 6th grade reading level). Grade B. ADAPT. Kind: SCRIPT.
- Bias: Hoyos's data is scraped top Shorts. Long-form use is opinion. Strong fit: the narrator is non-native.
- Change: Add a warning in `yt cut story`: mean sentence length and count of long words. Use sentence length, not a grade formula, because tech terms skew grades. Read aloud once.

R22 (script: give the viewer a reason to care). Grade C. ALREADY. Kind: AGENT.
- Bias: Count loose: every story source says some form of "stakes".
- Why: Held in SKILL.md "The hook" and "Peaks and tension".

R23 (series: end with a pointer to the next episode, steady slot). Grade B. ADAPT. Kind: HABIT.
- Bias: Ed Lawrence reports 70 to 80% end-screen retention on his own channel. Staff talk about session time. A small channel has few next videos to point at.
- Change: Our shape already ends on "what is next". Add: end screen points to our best related video, and track its click rate. Fixed slot: see R135.

R24 (idea: brainstorm 30 to 100, cut by criteria). Grade C. ALREADY. Kind: GATE.
- Bias: Own method of TV-scale teams. One owner will not write 100.
- Why: Held in AGENTS.md (bakeoff, idea gate). Do not copy the 30 to 100.

R25 (title: proven shapes (contradiction, superlative, every X)). Grade C. ADAPT. Kind: AGENT.
- Bias: Big channels, and exaggeration is the survivor's habit. Risk of overclaim.
- Change: Keep a shape only when the video proves it with a number it shows. "Every X" only if countable. Judged in the packaging check.

R26 (idea: know what only you offer, mix niches). Grade C. ADOPT. Kind: STRATEGY.
- Bias: Testimony. For us the edge is real agent runs on screen.
- Do: Put it in the lane sentence (R41): agents building real things, shown live.

R27 (retention: do not chase one number). Grade B. ALREADY. Kind: HABIT.
- Bias: Staff agree (no single metric).
- Why: Held in SKILL.md intro (thresholds provisional).

R28 (shorts: hook under 3 s, visual, mute, topic at once). Grade B. ADAPT. Kind: AGENT.
- Bias: All Shorts evidence is on-camera creators from 2022 to 2024. The mute and clarity parts still transfer.
- Change: We have no Shorts rules. Draft: the first frame shows the result or odd moment, no spoken intro, text of 3 words or fewer. A critic checks it.

R29 (channel: money after views, no early deals). Grade C. ADOPT. Kind: STRATEGY.
- Bias: Own experience. Our rules already ban money in public material.
- Do: No sponsor in early videos. SKILL.md "Endings" says credits and sponsor reads are the cliff.

R30 (script: link beats with but and therefore). Grade B. ALREADY. Kind: SCRIPT.
- Bias: Named craft (South Park rule). Our own data agrees.
- Why: Held in SKILL.md and config. Note: SKILL.md says 25 to 35 per 1,000, config threshold is 15. Align them.

R31 (script: alternate conflict and context). Grade C. ALREADY. Kind: AGENT.
- Bias: Opinion-level craft.
- Why: Held in SKILL.md "Peaks and tension".

R32 (hook: open mid-action). Grade B. ALREADY. Kind: AGENT.
- Bias: Craft shared by all story sources.
- Why: Held in SKILL.md "The hook".

R33 (script: plan the ending, loop to the opening). Grade C. ALREADY. Kind: AGENT.
- Bias: Opinion-level. Planning the ending first can clash with real chronology.
- Why: Held in SKILL.md callback rule. Rule: a callback only when it really happened.

R34 (script: story over polish, handmade feel). Grade C. ADAPT. Kind: GATE.
- Bias: Talking-head and vlog creators. Our edge is designed motion (owner's Shorts bar).
- Change: Keep "story first" as order of work: no motion polish before the story is locked. Drop "handmade". Owner decides.

R35 (idea: ride a big topic or name). Grade B. ADAPT. Kind: AGENT.
- Bias: General advice from other niches. Our own data says AI as the headline lifts 0.56 (n=107).
- Change: Keep ours for the AI headline. Ride a known non-AI thing (a famous game, a known puzzle). AGENTS.md bans naming the AI model or vendor in the title. TEST that angle (see list).

R36 (idea: AI for ideas only, not final text). Grade C. ALREADY. Kind: GATE.
- Bias: Testimony. The LOLA paper (65% at best) supports distrust of model picks.
- Why: Held in AGENTS.md "Who decides" and "Outward text". Owner picks, agents draft options.

R37 (channel: many videos early, weekly, about 100). Grade C. REJECT. Kind: STRATEGY.
- Bias: Own experience from short-form and vlog creators. Our builds are long. Other sources say fewer and better (R56).
- Why: Reject the weekly and 100 targets. Keep "improve one thing per video" (R63).

R38 (idea: outside eyes before committing). Grade C. ADAPT. Kind: HABIT.
- Bias: Own experience. Our cold viewer is an agent. An agent cannot be bored.
- Change: Add one real non-dev person for the idea and title, and a peer at our size for the hook.

R39 (analytics: CTR and view duration fall as reach grows). Grade A. ADOPT. Kind: HABIT.
- Bias: Three staff sources agree. Not format-bound.
- Do: Add to the measure loop: read CTR with average view duration, and never swap a thumbnail on low CTR alone.

R40 (pacing: cut dull moments, at least 10%). Grade C. ADAPT. Kind: AGENT.
- Bias: Own experience. A fixed 10% is arbitrary.
- Change: Replace the quota with a rule: cut any line the picture already says. Existing dips (SKILL.md) and `plainFootageSec` support it.

R41 (channel: define viewer and value first). Grade C. ADOPT. Kind: STRATEGY.
- Bias: Own experience. Our docs name no target viewer.
- Do: Write one lane sentence: who watches, what they get. Owner decision.

R42 (title: re-package an old underperformer once). Grade B. ADAPT. Kind: HABIT.
- Bias: Staff say a change gives no algorithm boost, only audience reaction.
- Change: Allowed once per video, with a big change, logged. Test & Compare is desktop only and slow on small channels.

R43 (thumbnail: three real concepts, native A/B test). Grade A. ADAPT. Kind: HABIT.
- Bias: Staff: the test ranks by watch time, not CTR. Chucky reports 30 of 30 on a mouth test. The concept advice is B.
- Change: Make big differences between variants. A small channel will often see "performed same". Log variants ourselves (proposals.md item 1).

R44 (algorithm: make viewers watch another video). Grade B. TEST. Kind: HABIT.
- Bias: Ed Lawrence 70 to 80% end-screen figure is one channel. MrBeast is a different scale.
- Why: Measure end-screen click rate and returning viewers on our first videos before building around it.

R45 (series: YouTube becomes a TV platform). Grade A. ADOPT. Kind: STRATEGY.
- Bias: YouTube's own trends report and staff. Galloway cites 23% to over 50% TV share for clients.
- Do: Supports long-form. Not a reason to pad (R137). Our phone-size text check already covers TV.

R46 (script: end when it is built, soon after reveal). Grade B. TEST. Kind: SCRIPT.
- Bias: Entertainment sources. Our median ending is 58 s, range 15 to 100 s (outliers, descriptive).
- Why: Measure the last-minute retention of our first videos. Add a warning when the tail after the last payoff passes about 45 s. Keep "ends on the artifact".

R47 (idea: borrow formats from other media). Grade B. ADOPT. Kind: HABIT.
- Bias: Named examples, no face.
- Do: Note the borrowed format in the brief (a race, a duel, a countdown, a versus).

R48 (series: repeatable format with name and look). Grade B. ADOPT. Kind: STRATEGY.
- Bias: Count fair. Series bias: face channels with fan bases.
- Do: Define one show shell: constraint, artifact, attempts, result. Fixed title pattern and thumbnail frame. We have no series rule.

R49 (thumbnail: 2 to 5 words). Grade C. TEST. Kind: SCRIPT.
- Bias: Creators: opinion. Ours: 3 to 6 beat 0 to 2, but winners only, one rater.
- Why: Keep 3 to 5 as default. Test 0 words against 3 or 4 words once Test & Compare gives data. Word count is a script check.

R50 (thumbnail: do not count on your face). Grade A. ALREADY. Kind: AGENT.
- Bias: Staff say the system does not count faces. 1of10 (vendor) says faces and no faces perform alike.
- Why: Held (faceless channel, SKILL.md "Packaging"). Nothing to add.

R51 (thumbnail: repeatable frame, change one slot). Grade B. ADOPT. Kind: GATE.
- Bias: Named examples. No face needed.
- Do: Fix one thumbnail frame (backdrop, object position, text zone). Owner art call. Change one slot per video.

R52 (pacing: never hold one static shot). Grade B. ALREADY. Kind: SCRIPT.
- Bias: Face-channel numbers (3 to 5 s per clip) fit talking heads, not screen recordings.
- Why: Held in SKILL.md (a long shot changes something every 1 to 2 s; median beat 10 s or less).

R53 (retention: read the graph, fix the cause). Grade B. ALREADY. Kind: HABIT.
- Bias: Named examples. Shape beats percent.
- Why: Held in SKILL.md intro. New step: log the cause and the fix for each dip.

R54 (thumbnail: bright, saturated, high contrast). Grade C. TEST. Kind: AGENT.
- Bias: Big channels. Trinder says viewers now distrust loud colours. Our look is the owner's dark stage.
- Why: Check contrast against the neighbours in a search grid (R88). No colour rule change.

R55 (algorithm: small channel gets a small test pool). Grade B. ADOPT. Kind: STRATEGY.
- Bias: Nate Black's test period is unconfirmed. Staff say new channels still get shown.
- Do: Fits a narrow lane (R41). No launch batch needed.

R56 (channel: fewer, much better videos). Grade B. ADOPT. Kind: STRATEGY.
- Bias: Named examples. Fits long builds.
- Do: Hold a steady slot, not a fast one. See conflict list in section 3.

R57 (thumbnail: plan the shots before you record). Grade B. ADOPT. Kind: HABIT.
- Bias: Named examples. On-screen recording makes this cheap.
- Do: Mark thumbnail frames in the scratchpad when they happen. Only real frames.

R58 (script: make a dull topic matter). Grade C. ADAPT. Kind: AGENT.
- Bias: Own experience. Our person is the owner's decisions, not a face.
- Change: Tie to a result the viewer wants. Use the owner's decisions with reasons (SKILL.md "I" rule).

R59 (pacing: risers, hits, dense sound changes). Grade C. REJECT. Kind: SCRIPT.
- Bias: Gaming and entertainment, 2021. The same editors cut 75% of music on one film.
- Why: Keep our cue budget in AGENTS.md. Neither side has data.

R60 (script: do not manufacture drama). Grade B. ALREADY. Kind: AGENT.
- Bias: Ours is stricter.
- Why: Held in AGENTS.md "Honesty" (never write how something felt).

R61 (script: show the roadmap or finish line). Grade B. ADAPT. Kind: AGENT.
- Bias: Named examples. A roadmap must be real.
- Change: Use a designed map of attempts, only from the plan on record at that time. The voice says it, not a label chip.

R62 (analytics: do not judge in the first hours). Grade A. ADOPT. Kind: HABIT.
- Bias: Staff in two sources.
- Do: Compare at the same age against our last 10. No edits before that. Evergreen videos peak late.

R63 (analytics: change one thing at a time). Grade C. ADOPT. Kind: HABIT.
- Bias: Own experience. With few videos we cannot isolate causes.
- Do: Value is the log, not the proof. Record the one change per video.

R64 (retention: do not trade story for tricks). Grade B. ALREADY. Kind: AGENT.
- Bias: Several sources. Staff weigh satisfaction over raw time.
- Why: Held in AGENTS.md "Look and sound" and "Entertaining over complex".

R65 (title: write 10 to 50 variants, pick by vote). Grade C. ADAPT. Kind: GATE.
- Bias: Own method of teams. Our judge tied 77/76/75 on 10 titles (proposals.md).
- Change: Write 10. Pick three by human vote (a non-dev), not by one judge. Judges under 8 points apart count as a tie.

R66 (retention: no hard calls to action early). Grade B. ALREADY. Kind: AGENT.
- Bias: Own experience. Hoyos says subscribe asks convert (her data). Staff say subscribing is a weak signal.
- Why: Held in SKILL.md "Endings". One soft ask, at the end.

R67 (algorithm: satisfaction counts, not only watch time). Grade A. ADOPT. Kind: STRATEGY.
- Bias: Two staff episodes and the official recommender post.
- Do: Principle only. It backs honest packaging and a clear ending.

R68 (title: short, about 50 to 60 characters). Grade B. ALREADY. Kind: SCRIPT.
- Bias: Beluga 33 characters, our median 50, Galloway now allows 60. Vendor data finds over 90 worst.
- Why: Held in SKILL.md. Add a script warning above 60 characters.

R69 (title: do not write for search). Grade B. TEST. Kind: HABIT.
- Bias: 5 to 10% search share is from big strategist clients. A new channel may see more.
- Why: Read the traffic-source tab after 10 videos. Until then write for people, with the plain nouns they would type.

R70 (pacing: let a strong video run long). Grade B. TEST. Kind: STRATEGY.
- Bias: Galloway client data and TV trend. A 300,000 video vendor study sees decline past 24 minutes. Staff say no preference.
- Why: Length follows the story. Log length against average view duration on our videos. No target either way.

R71 (analytics: know where views come from). Grade B. ADOPT. Kind: HABIT.
- Bias: Data from Hoyos, MrBeast, Galloway. Platform-agnostic.
- Do: Before diagnosing, read source, device and country in Studio (private use only). Staff add: TV share.

R72 (channel: language-light stories, dub). Grade A. TEST. Kind: STRATEGY.
- Bias: YouTube trends report, staff (80% of watch time dubbed), Galloway. All for channels that already have viewers.
- Why: Our visual-first style fits. Test multi-language audio after the first video with real traffic. A dubbed AI voice may need the synthetic-content box (AGENTS.md "Disclosure").

R73 (thumbnail: a paused moment before something happens). Grade B. ADOPT. Kind: AGENT.
- Bias: Named examples. Fits screen recording.
- Do: Pick a real frame just before the result. The frame must be real (AGENTS.md "Honesty").

R74 (analytics: write down why it won or lost). Grade B. ADOPT. Kind: HABIT.
- Bias: Named examples. AGENTS.md scratchpad logs mistakes, not results.
- Do: Add a post-publish log: result against expectation, likely cause, one lesson.

R75 (hook: open a question, keep opening loops). Grade B. ALREADY. Kind: AGENT.
- Bias: Named examples.
- Why: Held in SKILL.md "The hook" and "Peaks and tension".

R76 (pacing: slow down, one simple visual per point). Grade B. ALREADY. Kind: SCRIPT.
- Bias: Real tension with R52. Ours sits on the slow side.
- Why: Held (one idea per frame; `readBaseSec` and `readWordsPerSec`).

R77 (thumbnail: homemade can win). Grade B. ADAPT. Kind: GATE.
- Bias: Face channels. Pulls against Alter and Leo. Our look is designed.
- Change: A cropped real frame with a simple treatment. Owner art call.

R78 (script: wrap a point in a small story or image). Grade C. ADOPT. Kind: AGENT.
- Bias: Opinion-level craft.
- Do: Critic prompt: does each point have one concrete image? Echoes SKILL.md "a plain definition at the moment of need".

R79 (series: when a video wins, make it again). Grade B. ADAPT. Kind: STRATEGY.
- Bias: Named examples. Needs a first win. Our own sample says episode 1 usually wins (15 of 19), which is selection bias.
- Change: Repeat the format with a new subject, not the same story. Do it only after a win against our own last 10 (R100).

R80 (retention: keep the second half strong). Grade B. ALREADY. Kind: AGENT.
- Bias: Named examples.
- Why: Held in SKILL.md (a peak in every third).

R81 (channel: quota for experiments). Grade B. ADOPT. Kind: STRATEGY.
- Bias: Named examples.
- Do: One video in five tries a new hook family or format. Pairs with R130.

R82 (script: show, do not tell). Grade B. ALREADY. Kind: AGENT.
- Bias: Plain craft.
- Why: Held in SKILL.md and AGENTS.md "Seeing beats numbers". Add the sound-off test.

R83 (pacing: no music under everything). Grade B. ALREADY. Kind: SCRIPT.
- Bias: Named examples.
- Why: Held in AGENTS.md (music plan, ducking, LU gap).

R84 (shorts: separate audience from long). Grade B. ADOPT. Kind: STRATEGY.
- Bias: On-camera Shorts creators. Hoyos also says one Short lifted a long video 10K to 600K. Count looks inflated: one idea, two opposite claims.
- Do: Treat Shorts as discovery. Do not expect carry-over. Measure subscribers gained per Short.

R85 (channel: start narrow, then widen). Grade B. ADOPT. Kind: STRATEGY.
- Bias: Named examples. Fights R11 and R86.
- Do: Resolution: narrow lane, broad framing in each title.

R86 (title: package broad). Grade B. ADAPT. Kind: AGENT.
- Bias: Trinder warns the core viewer must still see it is for them.
- Change: Name the result in plain words. No tool jargon in the title.

R87 (title: name the outcome, not the mechanism). Grade B. ALREADY. Kind: AGENT.
- Bias: Named examples.
- Why: Held in SKILL.md "The hook" (a method question is not a stake).

R88 (thumbnail: judge next to its competitors). Grade B. ADOPT. Kind: HABIT.
- Bias: Named examples. Cheap.
- Do: The scout already pulls thumbnails. Build a strip of ours among them for the owner to judge.

R89 (thumbnail: start from psychology). Grade C. ADOPT. Kind: HABIT.
- Bias: "80 to 90% psychology" is a slogan, not data.
- Do: Write the one feeling (curiosity, desire, fear) as a sentence before any design.

R90 (hook: do not pay off the title in the intro). Grade B. ALREADY. Kind: AGENT.
- Bias: Contradicts R6 (see Where creators disagree, item 1).
- Why: Held: show the thing working, keep the question open.

R91 (hook: a short trailer-style preview). Grade B. ADAPT. Kind: AGENT.
- Bias: Staff like it. Galloway warns long sizzles fail.
- Change: Allowed if short and said plainly in the voice ("this is where it ends up"). No label chip.

R92 (script: drip-feed context). Grade B. ALREADY. Kind: SCRIPT.
- Bias: Named examples.
- Why: Held (setup cap near 35 s, SKILL.md).

R93 (series: launch with several videos at once). Grade B. REJECT. Kind: STRATEGY.
- Bias: Alter's four-video launch is unconfirmed. Staff say new channels still get shown.
- Why: Not required, and our builds are slow. Keep only: the first video shows the lane.

R94 (thumbnail: a familiar interface stops the scroll). Grade B. ADAPT. Kind: GATE.
- Bias: Leo and Alter and Galloway disagree on uncropped screenshots. Our privacy scan matters.
- Change: A cropped real UI frame. Keys and names covered (AGENTS.md "Privacy"). Owner art call.

R95 (shorts: plan the Short with the long video). Grade B. ADAPT. Kind: HABIT.
- Bias: Named examples.
- Change: Mark Short-sized beats in the cut list. A Short is a real beat, labelled as such in the voice.

R96 (algorithm: a faceless channel can win). Grade B. ALREADY. Kind: STRATEGY.
- Bias: Named examples. No sample of AI devlogs.
- Why: Held (faceless; SKILL.md "Packaging").

R97 (pacing: make the picture match the voice). Grade B. ALREADY. Kind: AGENT.
- Bias: Plain craft.
- Why: Held in SKILL.md "Shot choices".

R98 (shorts: post about daily, judge by uploads). Grade C. REJECT. Kind: STRATEGY.
- Bias: Hoyos and Flynn, on camera. Smith found four a day cut quality.
- Why: Reject daily. Our motion bar and long builds forbid it. Use a weekly Short from the long video.

R99 (hook: write several hooks, test them). Grade C. ALREADY. Kind: GATE.
- Bias: Own method.
- Why: Held (`/yt:hook`). Skip "write the last line first": the ending comes from the record.

R100 (analytics: outlier score on our own videos). Grade C. ADOPT. Kind: SCRIPT.
- Bias: Needs about 10 videos before the median means anything.
- Do: Add own-video views against own median to the scout DB. Flag 3x or more.

R101 (script: write like you talk to one friend). Grade C. ADOPT. Kind: HABIT.
- Bias: Own experience. Fits a non-native narrator.
- Do: Short plain sentences. Read the script aloud once and mark stumbles.

R102 (script: know, feel, do before writing). Grade C. ADAPT. Kind: AGENT.
- Bias: Own experience. "Feel" clashes with AGENTS.md (never write how something felt).
- Change: Use "know" and "do" only. The viewer's feeling is never claimed.

R103 (pacing: test the cut on about ten people). Grade B. ADAPT. Kind: HABIT.
- Bias: Own experience. Our critic is an agent.
- Change: Get two or three real viewers for the hook and the first minute. Owner picks them.

R104 (channel: learn by making). Grade C. ADOPT. Kind: STRATEGY.
- Bias: Own experience. This audit is the opposite.
- Do: Stop collecting rules. Ship, then measure.

R105 (script: plan before you shoot). Grade C. ALREADY. Kind: GATE.
- Bias: Own experience.
- Why: Held (AGENTS.md "Owner gates, in order").

R106 (pacing: do not chase perfection). Grade C. ALREADY. Kind: HABIT.
- Bias: Own experience.
- Why: Held (the ladder in SKILL.md). See R20 for the round cap.

R107 (analytics: diagnose a flop (click, watch, idea)). Grade B. ADOPT. Kind: HABIT.
- Bias: Staff Todd agrees.
- Do: Three-question card in the post-publish log.

R108 (channel: build loyalty, not trend views). Grade D. REJECT. Kind: STRATEGY.
- Bias: Opinion. Creators split (item 16). No action follows.
- Why: Nothing to build or check.

R109 (hook: best material in the first 30 to 60 s). Grade B. ALREADY. Kind: AGENT.
- Bias: Named data of two creators. Our 7 of 25 first-3% peaks agree.
- Why: Held. Fold into the R6 change.

R110 (analytics: do not benchmark against others). Grade A. ALREADY. Kind: STRATEGY.
- Bias: Galloway data and staff agree.
- Why: Held (SKILL.md intro).

R111 (shorts: keep a similar length, find your best). Grade B. TEST. Kind: HABIT.
- Bias: Hoyos 34 s, Flynn 60 to 90 s. No shared number.
- Why: After 10 Shorts read our own length curve.

R112 (algorithm: no long or short preference). Grade A. ADOPT. Kind: STRATEGY.
- Bias: Staff and Galloway.
- Do: Backs long-form. No chase of Shorts. Read the device mix.

R113 (idea: spend 10 to 30% of time on idea and package). Grade B. ADAPT. Kind: HABIT.
- Bias: Chucky says 50 concepts per video is "excessive". Galloway warns against over-planning. Count is inflated with R117.
- Change: Our cost is tokens, not hours. Fixed packaging pass: rough at the idea gate, finalists at cut lock.

R114 (shorts: hook, foreshadow, but/therefore, climax, no outro). Grade B. ADAPT. Kind: AGENT.
- Bias: Two on-camera creators.
- Change: Template draft for our Shorts. The foreshadow line must be true. Test on the first 5 Shorts.

R115 (hook: topic clarity first, curiosity second). Grade B. ALREADY. Kind: AGENT.
- Bias: Shorts-heavy. Our mystery family has the top lift (2.86, n=14).
- Why: Held ("words a stranger gets"). Tension with our mystery data is small-sample.

R116 (idea: check demand, floor and ceiling). Grade B. ADOPT. Kind: HABIT.
- Bias: Named method. Outlier-only data inflates the ceiling.
- Do: Scout query on similar videos: median and top. Judge "real and recent" by eye.

R117 (thumbnail: packaging is half the game). Grade B. ADAPT. Kind: HABIT.
- Bias: Same idea as R113 counted again (Galloway twice).
- Change: Merged with R113. A slogan, no number.

R118 (shorts: a repeatable series template). Grade B. ADOPT. Kind: STRATEGY.
- Bias: Two creators.
- Do: One fixed Short template with a name.

R119 (hook: promise, proof, plan, persona). Grade B. ADAPT. Kind: AGENT.
- Bias: Two creators. Persona needs a face.
- Change: Proof is the real run. Persona is the one-line lane. Plan is the roadmap (R61).

R120 (shorts: a visible mechanism to the end). Grade B. ADAPT. Kind: AGENT.
- Bias: Two creators.
- Change: Allowed only if it shows real data. No decorative timers or count chips.

R121 (shorts: loop the end into the start). Grade B. TEST. Kind: AGENT.
- Bias: Counting changed on 2025-03-31 (a replay counts as a view), so loops inflate views, not satisfaction.
- Why: Compare loop and no-loop on engaged views.

R122 (shorts: 90 to 100% average view). Grade C. REJECT. Kind: STRATEGY.
- Bias: Hoyos 2022 to 2023, young on-camera audience. Staff say no single metric.
- Why: No target. Keep reading the second-by-second curve.

R123 (title: Title Case, no caps, no exclamation). Grade C. ADOPT. Kind: SCRIPT.
- Bias: Taste, two sources.
- Do: Cheap script warning. No cost if wrong.

R124 (hook: address the viewer's situation). Grade C. ADAPT. Kind: AGENT.
- Bias: Two creators. Our "I" rule is for decisions.
- Change: The hook may speak to the viewer's question. "I" stays for owner decisions.

R125 (script: two columns, words and visuals). Grade B. ALREADY. Kind: AGENT.
- Bias: Plain craft.
- Why: Held (cut list; SKILL.md "Shot choices").

R126 (pacing: speed up boring footage). Grade B. ADAPT. Kind: AGENT.
- Bias: All sources are before 2023. Essential for hours-long agent runs.
- Change: Allowed, said plainly once in the voice (AGENTS.md "Honesty"). No clock chip.

R127 (series: loose buckets, not strict numbers). Grade B. ADAPT. Kind: STRATEGY.
- Bias: Splits Flynn and Trahan from Galloway.
- Change: Two to four buckets (game builds, tool builds, agent duels). Episodes stand alone.

R128 (series: a goal, a time frame, stakes). Grade B. ADOPT. Kind: STRATEGY.
- Bias: Named examples.
- Do: Use only real goals from the record.

R129 (series: running jokes and rivalries). Grade C. ADAPT. Kind: AGENT.
- Bias: Two sources.
- Change: Only recurring events that really happened. Never engineered.

R130 (channel: 80% core, 20% experiments). Grade C. ADOPT. Kind: STRATEGY.
- Bias: Own experience.
- Do: Pairs with R81.

R131 (algorithm: a flop does not punish the next video). Grade A. ADOPT. Kind: STRATEGY.
- Bias: Two staff episodes.
- Do: No panic repackaging.

R132 (channel: plan 18 to 24 months). Grade C. ADOPT. Kind: STRATEGY.
- Bias: Own experience from strategists.
- Do: Set the first review point after about 12 videos.

R133 (script: borrow from film and TV). Grade C. REJECT. Kind: STRATEGY.
- Bias: Pre-2023. No checkable content.
- Why: Overlaps R7 and R30. Nothing to build.

R134 (shorts: Shorts and long on one channel). Grade B. ADOPT. Kind: STRATEGY.
- Bias: Staff Todd and Galloway.
- Do: Do not open a second channel.

R135 (analytics: post when your audience is online). Grade C. TEST. Kind: HABIT.
- Bias: Own experience. Needs audience data we lack.
- Why: After 10 videos read the "when viewers are on YouTube" card. Hold a steady slot until then.

R136 (analytics: use the Studio tabs). Grade C. ADAPT. Kind: HABIT.
- Bias: Opinion. The 2020 tour is out of date.
- Change: Pull reach data from the bulk reports into the scout DB (proposals.md item 4).

R137 (retention: do not stretch for watch time). Grade C. ADOPT. Kind: AGENT.
- Bias: Opinion plus staff in one clip.
- Do: Supports the dips list. Do not pad to reach a length.

R138 (pacing: match the edit style to the package). Grade C. ADAPT. Kind: AGENT.
- Bias: One creator, three videos.
- Change: One critic question: does the edit keep the promise of the package?

R139 (title: say the exact, slightly odd number). Grade C. ALREADY. Kind: SCRIPT.
- Bias: One creator. Our numbers come from the record.
- Why: Held (SKILL.md "effort as a number"). Never round or make odd.

R140 (series: each episode stands alone). Grade B. ADOPT. Kind: AGENT.
- Bias: One strategist, named examples. Fits our "episode 2 gets fewer views".
- Do: One-line catch-up in the hook. Never "as we said last time".

R141 (thumbnail: show something not in the video). Grade D. REJECT. Kind: AGENT.
- Bias: One creator. Staff and others say accurate.
- Why: AGENTS.md "Honesty" wins.

R142 (hook: re-cut the order, move a later section up). Grade C. REJECT. Kind: AGENT.
- Bias: Galloway, pre-2023, client retention data.
- Why: Real chronology stays. Use a short, plainly spoken preview (R91).

R143 (pacing: text on screenshots to show the timeline). Grade C. REJECT. Kind: SCRIPT.
- Bias: One creator, 2021.
- Why: AGENTS.md bans chips. Say it in the voice.

R144 (idea: test it in one sentence). Grade C. ALREADY. Kind: GATE.
- Bias: One creator.
- Why: Held (SKILL.md "The hook").

R145 (analytics: likes and comments per 1,000 views). Grade C. TEST. Kind: HABIT.
- Bias: One creator.
- Why: Measure on our first 10 videos. See if it predicts later views.

R146 (idea: do not take ideas from comments). Grade C. ADAPT. Kind: HABIT.
- Bias: One creator. We have no audience yet.
- Change: Read comments for what viewers doubted, not for the next topic.

R147 (analytics: write expected views before publishing). Grade C. ADOPT. Kind: HABIT.
- Bias: One creator.
- Do: One line in the log (1 to 10 against our last 10).

R148 (pacing: slow motion on still B-roll). Grade C. REJECT. Kind: SCRIPT.
- Bias: One creator, 2021, photo B-roll.
- Why: AGENTS.md: a hold stays still.

R149 (retention: no ending words in the middle). Grade C. ADOPT. Kind: SCRIPT.
- Bias: One creator.
- Do: Word list in the script check: in conclusion, to wrap up, at the end of the day.

R150 (tail: use the subscription feed as a clean control). Grade A. ADOPT. Kind: HABIT.
- Bias: Staff in three sources. The book has no R150 line. This is the single tail item.
- Do: Compare against the subscription feed to tell a content problem from a packaging problem.

## 2. Gaps

Topics creators stress that our rules do not cover:

- Target viewer and one lane (R41, R8, R85). Our docs name no viewer.
- Series and show format (R48, R127, R128, R140). Only one stat in SKILL.md (episode 1 beats later ones).
- Cadence and upload slot (R56, R37, R98, R135).
- End screens and the next video (R23, R44).
- Shorts, almost all of it (R28, R84, R95, R111, R114, R118, R120 to R122, R134).
- The measure loop after publish: compare to our last 10 at the same age, expected views, why it won or lost, flop diagnosis (R62, R63, R74, R100, R107, R147, R150). AGENTS.md logs mistakes, not results.
- Idea research and demand check (R16, R116, R4, R47).
- A thumbnail system: phone-size test, repeat frame, competitor strip (R12, R51, R88).
- Title craft: split jobs, variants, length, case (R10, R65, R68, R123).
- Reading level and sentence length (R21, R101).
- Throat-clearing and ending words (R15, R149).
- Translation and dubbing (R72). It touches our "Disclosure" rule if the dub is an AI voice.
- Length of long videos (R70). We have no length view.
- Search share and traffic sources (R69, R71).
- Comments, subscribe asks, community (R66, R146). SKILL.md only treats comments as evidence.
- Launch of a new channel (R93). Staff say no batch needed, so this gap is fine.

Topics ours cover that no creator mentions:

- Real chronology and "never invent" as hard rules. Creators touch honesty only for thumbnails and "keep the struggle".
- No on-screen label chips, one backdrop, one meaning per colour, hold stays still.
- Privacy and secrets: no face, country, employer, money, keys on screen, covering text with a patch.
- The AI-disclosure box, and the ban on naming the AI model or vendor in packaging.
- Loudness numbers, music ducking, effect cue budgets (R59 and R83 are the only touch).
- The artifact on screen by 0:20 and 30% or more of runtime, and "the working thing is the last thing we see".
- Hook families with lift numbers, the three-signal test (clicks, talk, attention), method question versus stake.
- The unfinished-prototype statement (67% of 42 first videos showed one; 82% of those beat their median).
- Reading time for quotes, no bare status lines, the "I" rule.
- Recording rules (OBS first, no heavy jobs while recording) and the gate order itself.

## 3. Contradictions with our measured data

Our side is "measured" only on winners, by one rater. So I call a side better only where it has more than that.

- Thumbnail words (R49). Ours: 3 to 6 beat 0 to 2. Creators: 0 to 5, zero is fine if the action is clear. Neither has real data. Ours is closer to our niche, and the ranges overlap at 3 to 5. Keep 3 to 5, test zero against it.
- AI as the headline (R35). Ours: 0.56 lift, n=107. Creators: ride a big topic. Ours is better here. It compares inside one outlier set and the sample is large, while theirs is advice from other niches. Caveat: the owner's own title pick matches the AI pattern (proposals.md). That is a trade-off, not an error.
- Time to the artifact (R6, R109). Ours: 20 s. Creators: 5 to 10 s. The creator side is better on direction (client data, Chucky, staff on early loss), but its numbers are anecdotes. Tighten toward 10 s and check on our replay curves.
- Ending length (R46). Ours: median 58 s from the last story beat to the last frame. Creators: end soon after the reveal (about 30 s). Ours only describes winners. Nobody shows that a long wordless tail helps. Test it.
- Series (R23, R48). Ours: episode 1 beats later ones in 15 of 19 series. Creators: bingeable series work. Our stat is biased: a series is found because episode 1 was a hit. Creators' proof is also thin. Treat both as weak. Make each episode stand alone (R140).
- Hook family (R115). Ours: mystery has the top lift (2.86, n=14). Creators: topic clarity first, vague suspense fails. n=14 is small, and their evidence is Shorts. Both weak. Keep "words a stranger gets", keep the mystery family in the test set.
- Effect cues (R59). Ours: about 4 a minute, story moments only. Creators: dense hits. Ours is a taste rule, not data. Theirs is gaming, 2021. No winner. Keep ours, check retention later.
- Connectives. SKILL.md says 25 to 35 per 1,000. Config says 15. This is our own mismatch. The owner should pick one number and write why.
- Shot rhythm (R52, R76). Ours: median beat 10 s or less, a change every 1 to 2 s in long shots. Creators: 3 to 5 s clips. Different units. Ours is measured on reference editors of screen-based stories, so ours is better for us.
- Title length (R68). Ours: median 50. Creators now allow 60. No conflict. Set a 60 warning.
- Faces. Ours: "not proven". Staff: faces not counted. No conflict.

## 4. The 10 conflicts in rules.md, re-judged

- R1, package first. Recommend: change the gate order. Put a rough title and thumbnail sketch at the idea pick, final art after the cut. Cheap, filters bad ideas, no honesty cost. Owner decides.
- R25, proven title shapes. Keep ours. Use a shape only when the video proves it with a number it shows. Exaggerate, then pull back to what is true.
- R34, story over polish. Split it. Keep "story first" as the order of work. Reject "handmade". Our motion craft is the edge, and the owner already set the bar. Owner decides.
- R35, ride a big topic. Keep ours for the AI headline. Allow riding a known non-AI thing. Test it once, because SKILL.md lists "naming tools" as not proven.
- R49, thumbnail words. Keep 3 to 5. Test zero against it when Test & Compare has data. Our evidence is weak, theirs is weaker.
- R59, risers and hits. Keep ours. The creator evidence is gaming from 2021. Our budget is cheap and the owner's taste.
- R141, show what is not in the video. Reject. Ours is right. Only one creator says it, and staff and others say the opposite.
- R142, re-cut the order. Reject. Real chronology stays. Take the safe part: a short preview, said plainly in the voice (R91). Owner decides if the preview is allowed.
- R143, text on screenshots for the timeline. Reject. It breaks the chip rule. Say the day in the voice.
- R148, slow motion on stills. Reject. One creator, photo B-roll. A hold stays still.

## 5. The 15 changes most likely to move views or retention

Ranked by guess of effect for a new, small channel. Clicks come first because a new channel has few impressions to waste. Grades are for the evidence, not for the effect.

1. Thumbnail craft at phone size: three elements, one real cropped frame, a paused moment before the result, judged in a strip among competitors (R12, R14, R73, R94, R88, R57). Grade B.
2. Rough title and thumbnail at the idea gate, one-line promise, drop ideas with no visible result (R1, R144, R10). Grade B.
3. Broad framing test: one non-dev hears the idea and title, the title names a result in plain words (R11, R86, R38, R87). Grade B.
4. First 10 seconds: show the picture the thumbnail promised, no throat-clearing (R6, R15, R13, R109). Grade B.
5. Title and thumbnail do different jobs, 10 variants, three picked by a human vote, big differences between test variants (R10, R65, R43). Grade B (A for how the native test works).
6. Plain reading level for a non-native narrator: short sentences, long-word count, read aloud (R21, R101). Grade B.
7. Cut every line the picture already says, and speed up process footage with one plain line in the voice (R40, R126, R82). Grade C.
8. Roadmap and stakes in the hook, from the real plan on record (R61, R119, R22). Grade B.
9. Standalone episodes, one show shell, end screen to the best related video (R140, R48, R23, R44). Grade B.
10. A Shorts rule set: visual hook under 3 s, plan with the long video, one template, loose length until our own data (R28, R95, R114, R118). Grade B, from on-camera creators.
11. The measure loop: same-age comparison to our last 10, expected views, one change per video, post-publish log, subscription feed as control (R62, R63, R74, R147, R39, R150). Grade A.
12. One lane sentence: viewer and value (R41, R8, R85). Grade B.
13. Language-light and dubbing test after the first real traffic (R72, R45). Grade A for the trend, untested for us.
14. Short tail after the last payoff and a strong second half (R46, R80, R137, R149). Grade B to C.
15. Fix-cause step on retention dips, and re-package once, late, with a big change (R53, R42). Grade B.
