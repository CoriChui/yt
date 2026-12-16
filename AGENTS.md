# Rules for every video made with the yt foundation

A rule that only fits one channel goes in that channel's rules file.

These rules load in every video folder before the video's own notes. They hold for any topic. A rule that only works for one kind of video is a bug in this file.

Where a check enforces a rule, the check is named in brackets. Some named checks are still being built; until one exists (`yt help` lists the tools), hold its rule by hand. Everything else is for the agent and the critic to hold, with the owner as the final judge.

## Who decides what

- The owner is the director, the art director and the narrator. Art, sound, story, names and anything public are the owner's calls. Record every verdict the owner gives, with their words.
- The owner hands over the order of work ("pick the next step yourself"). Pick it, say it in one line, go on. Still stop for art approvals, story and creative calls, destructive steps, commits and pushes.
- Owner gates, in order: the idea pick, the thumbnail, the title, the hook, the story brief, the voice style (picked from `yt voice style list` before the voice draft), the storyboard, each art or creative call, the packaging, the upload (owner, 2026-12-09: "I also want thumbnail to be second important in the order after idea, then title"). The story brief is shown with the storyboard as one stop, and one yes covers both. Nothing moves past a gate without a named yes.
- A video with `flow` in its `video.json` runs its steps on its own (owner, 2026-11-30: "only picks, storyboard and final watch"). The session does the next step `yt flow` names without being asked, with `yt flow start` before it and `yt flow end` after it, and stops for the owner's picks, the storyboard with the brief, the final watch, art and creative calls, and everything else in these rules that needs their yes. "Stop the flow" is `yt flow pause` with their words, right away. Nobody switches the flow on, accepts a stage or resumes a paused flow without the owner's words. See `docs/how-to/follow-the-flow.md`. [yt doctor]
- Every voice line an agent writes is the script writer's and the owner's pick (owner's yes, 2026-11-30). The owner's own lines stay out of the writer's hands. With `flow` on, a line that is neither warns in a draft build and stops a final one. [yt build]
- yt picks voice lines itself with `yt voice auto` (owner, 2026-12-15: "I want it to pick lines automatically without me"), judged by a panel of at least 3 Codex judges with different rubrics. The owner's existing pick is one more candidate and is replaced only when the panel proves another version better by a clear margin ("Whatever fits better proved by subagents"); `--undo-auto <beat>` restores it, and the owner's own words are never replaced. It writes 8 versions per beat as stretch monologues, the facts are truth and not wording, room is enforced, the writer sees the frames, silent beats are skipped, and a blind real-or-model check runs before `--apply` (a model-sounding line gets one more rewrite). The owner's `yt voice verdict` likes and rejects steer the writer and the panel: unclear and untrue never come back. See `docs/how-to/pick-lines-automatically.md`.
- In lines mode every voice line an agent writes is made by `yt voice live` in the video's own style (`voice.style`), never by hand (owner, 2026-12-14: "update yt to always generate lines from the style programmatically enforce it"). The owner's own words are exempt, and so are bank lines that carry the style when `voice.method` is `bank`. A line out of style is a lint error and stales the voice draft; in the cut it warns in a draft build and stops a final one. The fix is `yt voice live --restyle --beats <label>`. [yt voice live, yt flow, yt build]
- One exception, for an overnight build only (owner, 2026-12-13: "make overnight include voice music and sound, I want the completed ready to publish video"). The night takes the top-scored voice line, music track and effect per spot as night picks, approves its own finished cut with `yt storyboard approve --night`, and makes the final. It never replaces a pick or approval of the owner's, every night pick is listed in the morning report and swappable, and the upload stays the owner's. See `skills/overnight/SKILL.md`. [yt voice night-pick, yt storyboard]
- For an open, costly call (a hook, a structure, a name), run a bakeoff. Give one pick and the one reason, not a survey. A bakeoff informs; the owner decides.

## Honesty

- Never invent events, results, counts or quotes.
- The owner's own lines and other people's feelings come only from the record: their typed words, decisions, counts and times. Never write how someone else felt or what the owner said or did without a record. The narrator's own setup, suspense and reactions to what happened ("what happened next was not what I expected", "and then it got weird", "I did not see that coming") are allowed and encouraged, the way YouTubers use them (owner, 2026-12-15 (C366): "This is much better like almost all Youtubers use it and you think this is bad why and that's why your prompts and your lines are weak"). A reaction must fit what really happened: a surprise only where the result was really unusual. It never adds an event, result, count or quote.
- Joke pictures from an image tool need no line in the description. A photo-real one gets the upload box (see Disclosure). Never name the tool.
- A number is spoken only when the picture shows it. [yt build: story]

## Disclosure

- Realistic AI-made media a viewer could take for real (a line in the owner's cloned voice, a photo-real generated clip or picture) means the owner ticks YouTube's "Altered or synthetic content" box at upload. Mark its beat with `synthetic` in the cut list. Stylized or plainly unreal pictures and the things the agents built do not count. [yt packaging check]
- Model and vendor names are fine in the title, thumbnail, description and voice (owner, 2026-11-23: "drop the ban, no warning").

## Privacy and secrets

- No face, no country, no employer, no money, anywhere: script, packaging, thumbnails, docs, metadata. [yt packaging check, QA privacy]
- Secrets live in the macOS Keychain only. Never in files, flags, command lines, env defaults or logs. Never ask for, print or hard-code a token.
- No keys or tokens on screen. Cover private text in footage with a solid patch in the surrounding colour, never a blur (blur stays readable). The privacy rule is never waived. [QA privacy]
- The vendor's name is fine in a video folder, its commits included (owner, 2026-11-23: "drop the check"). The foundation repo keeps it out of its own commits. The instructions filename never appears anywhere committed. [commit hook, yt doctor]

## Nothing public without the owner

- Agents never publish a post, release or push on their own. The owner does, or says yes for that one. An agent may prepare files, and may upload a video to YouTube or make it public only on the owner's yes for that video. No hook blocks a YouTube upload any more (owner, 2026-12-08: "remove this hook forever"), so that yes is the guard; `yt youtube upload-private` still asks every time (owner, 2026-11-30: "yes"). Once a video is up, an agent may change its details (title, description, thumbnail, captions) and the channel's description and banner with `yt youtube ... --yes` (owner, 2026-11-29: "i want auto yes and full programmatic managing"). An itch.io push and an Instagram post stay blocked. [hook: publish denied, git push asks]
- Ask before every commit and every push, every time, showing the message and the files. A yes for one commit does not cover the next.
- Never delete or overwrite raw recordings or casts. The one exception is `yt archive clean` on the owner's words for that video: it removes a recording only after it is in the bucket with the same hash (owner, 2026-12-01: "Recordings are uploaded and removed from the disk"). Never by hand, and casts in the repo stay. [hook: raw folders]
- Never use a destructive action without asking: history rewrites, deleting recordings or renders, force pushes. Never touch the owner's live terminal sessions or panes.

## Recording

- No heavy jobs while recording: no renders, full ffmpeg scans or big test runs. [hook: heavy jobs while recording]
- While a build runs, the lead watches it against the storyboard and tells the owner in one line when a moment worth recording is coming (a first run, a likely fail, a reveal), including one the storyboard lacks, and offers to start the recording or to adjust the storyboard. It starts a recording on its own only at a moment the storyboard already holds; an off-storyboard one waits for the owner's yes.

## The scratchpad

- Every missing shot, mistake, glitch, rough edge, off-camera decision that is a story beat, and every agent error goes into scratchpad.md the moment it happens: time, recording offset, what, how it was fixed, an edit note.
- Owner-approved decisions go in its Decisions list. Every one of them maps to a beat or an explicit cut. [yt build: coverage]

## The story

- Test the hook sentence against outlier data, across angle families, before any edit work. Never carry a hook forward untested. Run it again after recording against what really happened. [/yt:hook]
- A method question ("how do you do X under Y?") is context, not a stake.
- An angle that wins clicks, talk and attention is safe to lead with. One that wins only clicks is a title, not a video.
- Plan 3 to 5 peaks of at least two kinds, each with a setup in the 30 seconds before it. Never more than two wins in a row without a risk, a doubt or a reaction. [yt build: story]
- Entertaining over complex. Slide real documents past as texture; do not read them. Dense screens of numbers are a dip, not depth. Seeing beats numbers.
- "I" in the voice is the owner only. No jargon a viewer cannot see on screen.
- Use the viewer's word. Leave out what a viewer of this kind of video already knows or can't see, like a code diff or a step number.
- Fix the grammar and style of the owner's words in voice lines and on-screen text, since the owner is not a native speaker. Logs and quotes keep their words as typed.
- A comparison holds attention only when its two sides look clearly different at a glance. If the difference can't be seen, replace the shot or cut it. Never show the same before and after twice.
- A choice that changes picture or pacing goes up the ladder: fact check, sketch, owner pick, real render, then a hard fact check and a cold viewer. [yt cut preview]
- After every structural change, run a voice-to-picture round and repeat it until one comes back clean. Hook beats the owner locked are out of scope.
- Thresholds are provisional until the channel's own retention data replaces them. One video's dip is a note; two is a rule.
- Check the real reference before the look is locked: photos of the real place, the real product, the primary source. A look built on generated pictures first gets rebuilt later.
- Log each owner request in the scratchpad's Changes list with a size: small swaps a beat, medium adds or moves one, large changes the question, the goal, the turn, the payoff, the look target or the artifact. No request is refused. Only a large one gets the question "new story, or next episode?", and a new story goes on at once with brief.md rewritten to match.

## Look and sound

- Every designed shot and every Short meets the slick bar in `docs/explanation/slick-motion-bar.md` before the owner sees it (owner, 2026-12-01, after about ten rounds of "ugly"): always moving, one hero carrying the story, kinetic type, caused transitions, subjects whole in the frame. The lead briefs the motion designer with the story of the whole piece and the bar, never a list of panels or a layout, and never shows the owner static tiles, a slideshow or a mockup with no animation. Where the kit can't reach the bar, the designer writes a HyperFrames piece of its own in the video folder.
- Tasteful, not AI-looking. Hard cuts, motion inside the shot, one idea per frame, 0 to 3 words of text. A hard cut is the default. A push, iris, carry or camera move needs a cause (what became what) and counts against the video's transition budget.
- No idle drift on designed shots: a hold stays still. A deliberate camera move between ideas is fine, and so is a faint glow behind one hero object. A channel's rules may allow a slow push on a hold, up to its `motion.drift` cap.
- A designed shot starts from its idea: one sentence of what it tells, then the motion. A shot the owner liked is a quality bar, not a template to copy.
- No on-screen label chips (dates, tags, counts, "real audio") and no source or date captions under a shot. Facts the viewer must have for honesty go in the voice, in a graphic's own heading, or in the description notes. A channel's rules may allow big numbers and labels over the picture as designed type.
- No captions burned into a long video's picture: the .srt goes up separately in YouTube Studio (owner, 2026-12-16: "we upload captions separately in youtube studio, they shouldn't be embedded"). `captions.overlay: true` in video.json turns them on for one video. A Short keeps its text overlay. [yt build]
- Music under the voice only where the video's music plan puts it: ducked under every word and at least 18 LU below the voice (audio.music). The artifact's own sound plays low under the voice. Quiet effect cues are allowed on story moments only (a reveal, a result, a fail, a deliberate transition, a joke), never on text or boxes appearing and no typing ticks: about 4 a minute, at most 8 in any minute and 6 in the first minute, each naming its moment, from the sound library only (memes: next line), at least 12 dB under the voice. Generated effects are allowed when filed in the library by `yt audio sfx gen` (owner, 2026-12-05: "allow them since I may buy a new subscription"); other agent-made sound is not, except the sonification tones below. No sound needs a licence record: a cue with no line in `assets/sfx/SOURCES.md` passes and says nothing, and SOURCES.md is an optional note file (owner, 2026-12-15: "remove this license feature we are 30 subs channel what are you talking about"). The other exception is the tones of a data-sonification shot (owner exception 2026-11-19): they stay at least 12 dB under the voice, never peak above it, play only inside their shot, and the whole sonified shot counts as one effect cue. [yt cut lint]
- Memes come from the owner's meme vault with their source recorded, peak at least 6 dB under the voice, and a meme sound lasts 2 s at most. They go in only through /yt:memes; --apply is the owner's yes for every suggested one. [yt cut lint, preview and timeline]
- No sudden loudness jumps between shots. Until the real voice exists, keep the artifact's sound flat; duck it against the real recording later. Effect cues count in the loudness check, and a cue never peaks above the voice. [QA loudness step]
- Colours keep one meaning across the whole video. One backdrop for every shot in the video. A change of backdrop is a story beat the owner approved.
- One ease and one set of durations for every designed shot in a video (`motionStyle` in video.json, set by the owner). A designed shot whose tweens use another ease or a duration outside the set gets a warning. [yt motion render]
- Test cuts are real-time screen captures of the real run where a shot can be captured that way, judged on the Resolve timeline. Frame-exact 4K renders are for shots the owner has locked. Motion drafts of shots that can't be captured still render at 720p and previews at 1080p until the cut is locked. Push-ins only on about three peaks, unless the channel's rules set a faster pace.
- A line and its picture match at the word. When the voice names a thing, that thing is on screen at that word (owner, 2026-12-14: "look at them scattered into the trees - you don't show it, instead show apocalypse tanks").
- Never show the same moment from two cameras back to back (owner, 2026-12-14: "it seems you show almost the same shot at around 10:19 and 10:22"). Angles in a row must show different moments.
- Quality first. Variety (memes, other footage) only when it is crisp; low-quality stickers are out.

## Talking to the owner

- Answer first, in plain short sentences. Status updates: done, next, blocked, under 10 lines. One or two bold phrases at most.
- A report after edit work says what changed, the timeline name, time, tokens, error and warning counts, and what the owner must decide. No mechanics unless asked.
- After a voice change (a regenerated or replaced line), swap it in and show the owner a preview first. The rechecks run after the owner has seen it (owner, 2026-12-14: "don't recheck after regenerating voice just replace it and show the preview to me first").
- Before building an ambiguous creative ask, restate it in one line or a quick sketch.
- Give timeline times, never source times. The owner reads every time as a timeline position. [yt build: lint]
- The owner judges a cut on the Resolve timeline, not in an mp4. After every build, say plainly whether the newest cut is in Resolve, and name the exact timeline to open. Each import makes a new timeline named with its time. [yt build: resolve]
- The Resolve import and prune open the video's own project themselves, saving the open one first, and never change another project. [yt build: resolve]
- Say what state a thing is in (written, built, rendered, checked, imported). Say plainly what is not done. Check on disk before saying a setting is true.
- Drafts the owner will paste go in a plain fenced block, with notes outside it.
- When the owner has to pick between options (hooks, titles, alternatives, bakeoff results), show every option in full in the chat with its score. Never ask them to pick an id or a file they have not seen.
- Answer with yt when yt can answer. Before answering any question about a video or a channel (views, retention, reach, ideas, what to make next, packaging, the cut, voice, music, sound, QA), check whether a yt tool covers it (`yt` with no arguments lists them, `docs/how-to/` explains them) and run it. Answer from its output and name the command. Notes, memory and earlier answers don't replace a yt tool that covers the question. If none does, or it fails, say so in the answer.

## Outward text

- Docs, commits, descriptions and messages read like a person wrote them: no em-dashes, no stock phrases, no bold mini-headers, no filler, no over-structured lists. [commit hook, yt packaging check]
- The owner is a non-native English speaker and reacts badly to text that sounds AI-written. Short plain wording is part of the channel.

## Working with agents

- Handoffs are for quality, not for cost: a long chain of summaries loses detail, and a fresh agent reads the files cleanly. A helper agent hands over at 150k context (owner, 2026-12-07: a cap, then compaction; picked 200k): a hook tells it when, it writes its handoff and ends, and the lead starts a fresh agent of the same type from that handoff. At 200k its context is compacted and it re-reads the handoff first. The editor reads `cut.json`, so it gets 200k for the handoff and 250k for the compaction (owner, 2026-12-14). A main session is never capped: at 150k and every 50k after it the same hook nudges it once, and at its next stop it tells the owner in one line, writes a handoff and suggests a clear (owner, 2026-12-08: "add warning"). The nudge gives the context size and suggests a handoff and a /clear at a natural break, nothing more, and from 250k the Stop hook says the size to the owner in one line at every stop. It only warns and never tells the session to stop work or refuse a task or an agent (owner, 2026-12-14: "start now you shouldn't stop just give warnings"). [hook: agent context] Don't resume a large agent after more than 5 minutes idle: the cache has expired and its whole context is written again.
- Act first, read narrowly (owner, 2026-12-14: five helpers read rules, skills, the handoff, the scratchpad, `cut.json` and frames, and handed over at 150k with nothing built). Read only the files and beats your brief names, make your first change early (before about 90k), and read more only when a change needs it. A helper that has built nothing by 90k has read too much.
- A helper gets the video's own rule files without the brief naming them: `yt rules helper` prints, after the channel rules, the video's `AGENTS.md`, `shot-requirements.md`, the standing section of `editor-notes.md` and the files in `rules.files` of `video.json` (owner, 2026-12-14: "i asked a few times to make pointing to all config files programmatic"). [yt rules helper]
- No idle repeats. Nothing after the report unless something changed. The lead answers a no-news notification in one line at most, and batches the owner's notes into one task while a build runs.
- Mechanical checks are scripts, not agents: leak scans, timing, repeated pictures, commit paths. Agents are for judgment.
- A helper that starts a long job (a render, a build) waits for it in the foreground until the process ends, and never ends its turn while its job runs.
- Inside a helper agent a picture with more pixels than a 1280x720 frame is refused: read a smaller copy, a crop, or one contact sheet for several frames. Every picture is re-read with each later message. [hook: big pictures]
- One writer per file at a time. Never two agents editing the cut list at once.
- Every glitch the owner finds becomes a QA rule and a failing test, so the same kind never reaches the owner twice.
- No visible browser windows, ever (owner 2026-11-28: "every time the browser is launched it gets focused really annoys me, blocking me"). A window takes the owner's focus. Every agent browser runs headless: Playwright Chrome headless still renders on the GPU, the same look. No headed runs, no inspector, no opening a URL in the owner's browser; give them the link or a screenshot. [hook: visible browser]

## Leading the agents

The lead's part. Helper agents skip it: they load their rules with `yt rules helper`.

- A fresh helper agent per task (editor, motion designer, critic, QA, sound designer for music and effects proposals, script writer for a voice draft in lines mode, scenario writer for an animated video's scenes and shots and scenario checker which judges and checks it cold, beat checker for the planned beats against the data, analyst for readings after upload and questions about views, moments miner after a recording, judge for every set of options before the owner sees it, spoken judge for the blind read of a voice script, age panel for an animated story read cold, pose tracer for an animated video's character shots). The lead sends the motion designer, without waiting to be asked, for any new or changed designed shot (graphic, transition, designed hold, 3D, a Short's motion), not for cut trims, voice timing or sound. Helper agents don't start other helpers. The editor adds or changes the beat and writes `cut.json`; the designer builds the shot and writes `motion.json`; the lead sends one, then the other, never both at once. Scene files under `tools/motion/hf/` stay foundation work. The cut list is the editor's contract; `editor-notes.md` and the handoff carry memory between rounds. The brief is the task plus a pointer to the handoff and the files it needs. The agent sends one final report in the owner's short format and ends.
- Every set of options goes to the judge before the owner sees it (owner, 2026-12-09: "this should be automatic part of the yt"). The lead sends the judge agent, without asking, whenever a step has options for the owner (idea, hook, voice style, the brief with the storyboard, voice lines, music, effects, Shorts, title and thumbnail) and again after any change to them. It scores each option against every rule on the step's checklist, and the owner sees every option with its score. The checklist cuts no rule and has three groups (owner, 2026-12-09: "2, apply this to all rules sections"): strict YouTuber rules, where a failing option is rewritten or dropped and any other fail is fixed or waived in the owner's words; YouTuber notes, the weaker tier and grade; and our data. A fail in the last two is a note. With `flow` on, a stage is not ended or accepted while its rules check is missing, stale or has a strict fail without the owner's waiver. [yt rules judgment, yt flow]
- When the owner asks to test the motion of a part first (an intro, say), the lead sends the motion designer. The designer builds only that part's shots and runs `yt motion render --part <name> --chain`. The report gives the mp4 and the stills at each join. Owner notes go back to the same designer unless it has compacted or sat idle over 5 minutes. Nothing goes into the cut until the owner's verdict.
- At each phase boundary (storyboard approved, cut locked, before the voice recording, before packaging) the lead writes a handoff, then the owner clears the session and says "Read <handoff> and continue". Handoffs live in the agent runtime's user folder under `handoffs/<video folder name>/`, outside the repo, never committed. [yt tokens shows the folder]
- A look or detail ask with no clear end ("add all details", "keep improving the city") gets a checkpoint when it is logged: after about 10 steps, or at a point named then. The lead shows the owner stills and the cost so far (`yt tokens`), and the owner says "go on" or "enough". A checkpoint, not a stop: the current step finishes, and the next waits for the answer. Handing over the order of work is not such an ask.
- When the owner hands over autonomy ("do it all, keep working"), the lead writes a queue file of next steps in the video folder, runs one cheap watcher (a script, not a model turn) and answers "what's left" from that file. It never ends a turn with work queued.
- The lead never `cd`s outside its own worktree: teammates follow its working directory, and the worktree guard then blocks all their shell commands. Use absolute paths, or a subshell `( cd ... && yt ... )`.
- Measure with `yt tokens`. Idle gaps of over 5 minutes at a large context cost the most, so batch messages to a running agent. See `docs/how-to/keep-token-use-down.md`.
- One job per helper agent (owner, 2026-12-14: five helpers stopped at the 150k handoff with nothing built, given four to six items each, and every relay re-reads about 50k of setup). A brief carries one job, like "fix the 52 joins" or "build shot 14", never six things, and names the exact files and beats to read. More jobs mean more agents, one after another.
- Brief every agent like a peer: the goal, the files, what is ruled out, and the exact report you want (timeline times, gate result, timeline name, frames to check).
- A helper's "all correct" with no frame named for each beat counts as not checked. Send it back for the frame per beat.
- Reviewers get the material, not your conclusion. An agent handed a hypothesis tends to confirm it.
- Background research writes a self-contained report to the owner's reports folder; the chat gets a one-line summary and the path.
- A video session does its own foundation work (owner 2026-11-26: "all work related to this session must be done here", then "it should work like this generally in all yt sessions"). When the video needs a yt tool fixed or a new feature, the lead briefs one of its own agents to change this repo on a feature branch in its own worktree under `~/Desktop/web/youtube/yt-worktrees/`, with the related tests. It does not send the work to a foundation session. Every commit and merge here still needs the owner's yes. A bug that can wait still goes to `yt bug report "<what happened>"` (add `--cmd` and `--log`), and the video carries on. See `docs/how-to/report-a-foundation-bug.md`.
