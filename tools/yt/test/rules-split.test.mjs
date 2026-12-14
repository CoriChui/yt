import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const read = f => readFileSync(join(FOUNDATION_ROOT, f), 'utf8')
const bullets = text => text.split('\n').map(l => l.trim()).filter(l => l.startsWith('- '))

// The original file, before the split.
const original = execFileSync('git', ['show', '7dd85f5:AGENTS.md'], { cwd: FOUNDATION_ROOT, encoding: 'utf8' })

// Bullets that were cut in two: the full original, the half that stays shared, the half that moved.
const SPLITS = [
  {
    whole: '- Never invent events, results, counts or quotes. Every claim on screen points to real footage, a log, a report, or a render from real code. [yt build: honesty, line vs picture]',
    shared: '- Never invent events, results, counts or quotes.',
    moved: '- Every claim on screen points to real footage, a log, a report, or a render from real code. [yt build: honesty, line vs picture]'
  },
  {
    whole: '- A method question ("how do you do X under Y?") is context, not a stake. The first 20 seconds show the artifact working or the odd thing happening, plus one sentence naming a question about the result, in words a stranger gets.',
    shared: '- A method question ("how do you do X under Y?") is context, not a stake.',
    moved: '- The first 20 seconds show the artifact working or the odd thing happening, plus one sentence naming a question about the result, in words a stranger gets.'
  },
  {
    whole: '- Entertaining over complex. Name and show the tools. Slide real documents past as texture; do not read them. Dense screens of numbers are a dip, not depth. Seeing beats numbers.',
    shared: '- Entertaining over complex. Slide real documents past as texture; do not read them. Dense screens of numbers are a dip, not depth. Seeing beats numbers.',
    moved: '- Name and show the tools.'
  },
  {
    whole: '- About 75% real footage plus simple designed visuals. Tasteful, not AI-looking. Hard cuts, motion inside the shot, one idea per frame, 0 to 3 words of text. A hard cut is the default. A push, iris, carry or camera move needs a cause (what became what) and counts against the video\'s transition budget.',
    shared: '- Tasteful, not AI-looking. Hard cuts, motion inside the shot, one idea per frame, 0 to 3 words of text. A hard cut is the default. A push, iris, carry or camera move needs a cause (what became what) and counts against the video\'s transition budget.',
    moved: '- About 75% real footage plus simple designed visuals.'
  }
]

// Bullets the owner added after the split, word for word. A new rule goes here on purpose, never by accident.
const ADDED = [
  // 2026-12-15, owner: yt picks the voice lines itself
  "- yt picks voice lines itself with `yt voice auto` (owner, 2026-12-15: \"I want it to pick lines automatically without me\"), judged by a panel of at least 3 Codex judges with different rubrics. The owner's existing pick is one more candidate and is replaced only when the panel proves another version better by a clear margin (\"Whatever fits better proved by subagents\"); `--undo-auto <beat>` restores it, and the owner's own words are never replaced. It writes 8 versions per beat as stretch monologues, the facts are truth and not wording, room is enforced, the writer sees the frames, silent beats are skipped, and a blind real-or-model check runs before `--apply` (a model-sounding line gets one more rewrite). The owner\'s `yt voice verdict` likes and rejects steer the writer and the panel: unclear and untrue never come back. See `docs/how-to/pick-lines-automatically.md`.",
  "- yt picks the lines itself with `yt voice auto` (owner, 2026-12-15: \"I want it to pick lines automatically without me\"): a panel of at least 3 Codex judges scores every version, the owner's own pick is one more candidate and is replaced only when the panel proves another version better by a clear margin (\"Whatever fits better proved by subagents\"), and `--undo-auto <beat>` puts it back. The owner's own words, and lines marked \"keep my words\", are never replaced. It writes 8 versions per beat as stretch monologues, the facts are truth and not wording, room is enforced, the writer sees the frames, silent beats are skipped, and a blind real-or-model check runs before `--apply` (a model-sounding line gets one more rewrite). The owner\'s `yt voice verdict` likes and rejects steer the writer and the panel: unclear and untrue never come back. See `docs/how-to/pick-lines-automatically.md`.",
  // 2026-12-14, owner: the calls on labels, reply cards, music, framing, voice and previews
  "- A line and its picture match at the word. When the voice names a thing, that thing is on screen at that word (owner, 2026-12-14: \"look at them scattered into the trees - you don't show it, instead show apocalypse tanks\").",
  "- Never show the same moment from two cameras back to back (owner, 2026-12-14: \"it seems you show almost the same shot at around 10:19 and 10:22\"). Angles in a row must show different moments.",
  "- After a voice change (a regenerated or replaced line), swap it in and show the owner a preview first. The rechecks run after the owner has seen it (owner, 2026-12-14: \"don't recheck after regenerating voice just replace it and show the preview to me first\").",
  "- Punch in on the detail and go back wide as a rhythm, not only when a line names a thing. Show one result from 2 to 4 angles in a row, each a different moment (never the same moment from two cameras back to back, see AGENTS.md). Cut away quickly to the doc, the code, the prompt or a reaction.",
  "- Labels on game footage only when it isn't clear what or whose a thing is. A unit or a side plainly in frame needs no tag (owner, 2026-12-14: \"we have too much unnecessary labels, show only when it's not clear\").",
  "- Reply cards are small: a lower third or a side panel. The footage stays visible and the real text stays (owner, 2026-12-14: \"i don't like these bigass cards\").",
  "- No music on rule cards (owner, 2026-12-14: \"there is unnecessary music like sound at 4:29 at the start of engineer round\", then \"should go too\").",
  "- Every game shot fills the frame width the same way: crop each one to the full width (owner, 2026-12-14, picked \"crop every game shot to fill the full width\"). This sets how \"cropped to its picture\" above is done for game footage.",
  "- No camera pushes or kicks on footage, and none on reveals (owner, 2026-12-14: \"again these camera push in jerks in the ending, remove them\"). The slow push above stays for stills and designed holds only.",
  // 2026-12-14, owner: every voice line in lines mode comes from yt voice live in the video's style
  "- In lines mode every voice line an agent writes is made by `yt voice live` in the video's own style (`voice.style`), never by hand (owner, 2026-12-14: \"update yt to always generate lines from the style programmatically enforce it\"). The owner's own words are exempt, and so are bank lines that carry the style when `voice.method` is `bank`. A line out of style is a lint error and stales the voice draft; in the cut it warns in a draft build and stops a final one. The fix is `yt voice live --restyle --beats <label>`. [yt voice live, yt flow, yt build]",
  // 2026-12-14, owner: helpers load the video's own rule files
  "- A helper gets the video's own rule files without the brief naming them: `yt rules helper` prints, after the channel rules, the video's `AGENTS.md`, `shot-requirements.md`, the standing section of `editor-notes.md` and the files in `rules.files` of `video.json` (owner, 2026-12-14: \"i asked a few times to make pointing to all config files programmatic\"). [yt rules helper]",
  // 2026-12-14, owner: helpers hit the handoff with nothing built; one job per brief, act first and read narrowly
  "- One job per helper agent (owner, 2026-12-14: five helpers stopped at the 150k handoff with nothing built, given four to six items each, and every relay re-reads about 50k of setup). A brief carries one job, like \"fix the 52 joins\" or \"build shot 14\", never six things, and names the exact files and beats to read. More jobs mean more agents, one after another.",
  "- Act first, read narrowly (owner, 2026-12-14: five helpers read rules, skills, the handoff, the scratchpad, `cut.json` and frames, and handed over at 150k with nothing built). Read only the files and beats your brief names, make your first change early (before about 90k), and read more only when a change needs it. A helper that has built nothing by 90k has read too much.",
  // 2026-12-13, owner: the overnight build picks voice, music and effects and makes the final
  "- One exception, for an overnight build only (owner, 2026-12-13: \"make overnight include voice music and sound, I want the completed ready to publish video\"). The night takes the top-scored voice line, music track and effect per spot as night picks, approves its own finished cut with `yt storyboard approve --night`, and makes the final. It never replaces a pick or approval of the owner's, every night pick is listed in the morning report and swappable, and the upload stays the owner's. See `skills/overnight/SKILL.md`. [yt voice night-pick, yt storyboard]",
  // 2026-12-12, owner: the pace is picked per video, not fixed by the channel (commit 898e054b)
  "- How fast the video cuts is picked per video, not fixed by the channel (owner, 2026-12-12). The owner picks fast, medium or slow at the storyboard stop with the lead's pick beside it, and `yt cut story` reads the shot lengths from it. See `docs/how-to/pick-the-pace.md`. [yt cut story]",
  // a helper's report with no frames behind it was taken as a check
  '- A helper\'s "all correct" with no frame named for each beat counts as not checked. Send it back for the frame per beat.',
  // 2026-12-01, owner, on the slick motion bar: "it's still ugly, no kinetic type, no transitions, no motion design", "how make these instructions always persistent, not me telling you each time"
  "- Every designed shot and every Short meets the slick bar in `docs/explanation/slick-motion-bar.md` before the owner sees it (owner, 2026-12-01, after about ten rounds of \"ugly\"): always moving, one hero carrying the story, kinetic type, caused transitions, subjects whole in the frame. The lead briefs the motion designer with the story of the whole piece and the bar, never a list of panels or a layout, and never shows the owner static tiles, a slideshow or a mockup with no animation. Where the kit can't reach the bar, the designer writes a HyperFrames piece of its own in the video folder.",
  // 2026-12-09, owner, after learning nobody had judged the title and thumbnail against the rules: "this should be automatic part of the yt"; then on the rules tiers and the flow block: "2, apply this to all rules sections"
  "- Every set of options goes to the judge before the owner sees it (owner, 2026-12-09: \"this should be automatic part of the yt\"). The lead sends the judge agent, without asking, whenever a step has options for the owner (idea, hook, voice style, the brief with the storyboard, voice lines, music, effects, Shorts, title and thumbnail) and again after any change to them. It scores each option against every rule on the step's checklist, and the owner sees every option with its score. The checklist cuts no rule and has three groups (owner, 2026-12-09: \"2, apply this to all rules sections\"): strict YouTuber rules, where a failing option is rewritten or dropped and any other fail is fixed or waived in the owner's words; YouTuber notes, the weaker tier and grade; and our data. A fail in the last two is a note. With `flow` on, a stage is not ended or accepted while its rules check is missing, stale or has a strict fail without the owner's waiver. [yt rules judgment, yt flow]",
  // 2026-11-20, owner picked option D of the motion-test bakeoff: "I want to say let's first test motion design for the intro and you should understand it", "is there a way to get even faster results to iterate more", "I want this as part of the yt"
  "- When the owner asks to test the motion of a part first (an intro, say), the lead sends the motion designer. The designer builds only that part's shots and runs `yt motion render --part <name> --chain`. The report gives the mp4 and the stills at each join. Owner notes go back to the same designer unless it has compacted or sat idle over 5 minutes. Nothing goes into the cut until the owner's verdict.",
  // 2026-11-20, owner approved the designer habits: one ease and one set of durations per video, with a warning when a designed shot strays
  "- One ease and one set of durations for every designed shot in a video (`motionStyle` in video.json, set by the owner). A designed shot whose tweens use another ease or a duration outside the set gets a warning. [yt motion render]",
  // 2026-11-19, owner: "The recording can start in the middle of the build, from the beginning depending on the storyboard. The session should also advice when the best time to record, even if it's not a part of the storyboard. We can adjust the storyboard."
  "- While a build runs, the lead watches it against the storyboard and tells the owner in one line when a moment worth recording is coming (a first run, a likely fail, a reveal), including one the storyboard lacks, and offers to start the recording or to adjust the storyboard. It starts a recording on its own only at a moment the storyboard already holds; an off-storyboard one waits for the owner's yes.",
  "- Answer with yt when yt can answer. Before answering any question about a video or a channel (views, retention, reach, ideas, what to make next, packaging, the cut, voice, music, sound, QA), check whether a yt tool covers it (`yt` with no arguments lists them, `docs/how-to/` explains them) and run it. Answer from its output and name the command. Notes, memory and earlier answers don't replace a yt tool that covers the question. If none does, or it fails, say so in the answer.",
  "- A video session does its own foundation work (owner 2026-11-26: \"all work related to this session must be done here\", then \"it should work like this generally in all yt sessions\"). When the video needs a yt tool fixed or a new feature, the lead briefs one of its own agents to change this repo on a feature branch in its own worktree under `~/Desktop/web/youtube/yt-worktrees/`, with the related tests. It does not send the work to a foundation session. Every commit and merge here still needs the owner's yes. A bug that can wait still goes to `yt bug report \"<what happened>\"` (add `--cmd` and `--log`), and the video carries on. See `docs/how-to/report-a-foundation-bug.md`.",
  // 2026-11-23, owner approved the framework report's owner-style lessons (2.10): "Say prompt, not note. Don't state the obvious"; "Fix the grammar and style of my words, I'm not a native speaker"; "if we can't visualize it, drop it, users won't understand"; "Do not repeat the same before/after twice"
  "- Use the viewer's word. Leave out what a viewer of this kind of video already knows or can't see, like a code diff or a step number.",
  "- Fix the grammar and style of the owner's words in voice lines and on-screen text, since the owner is not a native speaker. Logs and quotes keep their words as typed.",
  "- A comparison holds attention only when its two sides look clearly different at a glance. If the difference can't be seen, replace the shot or cut it. Never show the same before and after twice.",
  // 2026-11-21, owner: "do all autonomously with your recommendations", "Don't stop, keep working"; approved 2026-11-23 (report 2.9)
  "- When the owner hands over autonomy (\"do it all, keep working\"), the lead writes a queue file of next steps in the video folder, runs one cheap watcher (a script, not a model turn) and answers \"what's left\" from that file. It never ends a turn with work queued.",
  // 2026-11-19, no cd outside the worktree in a lead session (report 2.12), approved 2026-11-23
  "- Check the real reference before the look is locked: photos of the real place, the real product, the primary source. A look built on generated pictures first gets rebuilt later.",
  "- Log each owner request in the scratchpad's Changes list with a size: small swaps a beat, medium adds or moves one, large changes the question, the goal, the turn, the payoff, the look target or the artifact. No request is refused. Only a large one gets the question \"new story, or next episode?\", and a new story goes on at once with brief.md rewritten to match.",
  "- A look or detail ask with no clear end (\"add all details\", \"keep improving the city\") gets a checkpoint when it is logged: after about 10 steps, or at a point named then. The lead shows the owner stills and the cost so far (`yt tokens`), and the owner says \"go on\" or \"enough\". A checkpoint, not a stop: the current step finishes, and the next waits for the answer. Handing over the order of work is not such an ask.",
  "- The lead never `cd`s outside its own worktree: teammates follow its working directory, and the worktree guard then blocks all their shell commands. Use absolute paths, or a subshell `( cd ... && yt ... )`.",
  // 2026-11-24, owner on the Agent Devlog pace: "We want this fast pace action driven video guide to be real guard rails and always lead me to its implementaton"
  "- The pace is fast and driven by action (owner, 2026-11-24: \"We want this fast pace action driven video guide to be real guard rails and always lead me to its implementaton\"). The median shot is about 3 s or less and a good share of shots are under 2 s, with long stretches broken by bursts of short shots. Every pace warning names the fix and the command that makes it. Thresholds are provisional, from 3 reference videos in one niche. [yt cut story]",
  "- Punch in on the detail and go back wide as a rhythm, not only when a line names a thing. Show one result from 2 to 4 angles in a row. Cut away quickly to the doc, the code, the prompt or a reaction.",
  "- A slow push is allowed on a still or a hold, up to the `motion.drift` cap (`motion.peakDrift` on a peak). Wipes, whips and push-ins run through the video inside the channel's transition budget (`motion.transitions.budget`), each with a cause.",
  "- Big numbers over the picture (\"1,112 ROOMS\") and system labels (\"PHASE 2\") are allowed as designed type, when the number or the name comes from the record.",
  // 2026-11-28, owner: "every time the browser is launched it gets focused really annoys me, blocking me"
  '- No visible browser windows, ever (owner 2026-11-28: "every time the browser is launched it gets focused really annoys me, blocking me"). A window takes the owner\'s focus. Every agent browser runs headless: Playwright Chrome headless still renders on the GPU, the same look. No headed runs, no inspector, no opening a URL in the owner\'s browser; give them the link or a screenshot. [hook: visible browser]',
  // 2026-11-30, owner on the automatic flow: "1 yes, 2 only picks, storyboard and final watch"
  "- A video with `flow` in its `video.json` runs its steps on its own (owner, 2026-11-30: \"only picks, storyboard and final watch\"). The session does the next step `yt flow` names without being asked, with `yt flow start` before it and `yt flow end` after it, and stops for the owner's picks, the storyboard with the brief, the final watch, art and creative calls, and everything else in these rules that needs their yes. \"Stop the flow\" is `yt flow pause` with their words, right away. Nobody switches the flow on, accepts a stage or resumes a paused flow without the owner's words. See `docs/how-to/follow-the-flow.md`. [yt doctor]",
  // 2026-11-30, owner's "yes go" to the script writer rule
  "- Every voice line an agent writes is the script writer's and the owner's pick (owner's yes, 2026-11-30). The owner's own lines stay out of the writer's hands. With `flow` on, a line that is neither warns in a draft build and stops a final one. [yt build]",
  // 2026-12-07, token diet: a big picture is refused inside a helper agent
  "- Inside a helper agent a picture with more pixels than a 1280x720 frame is refused: read a smaller copy, a crop, or one contact sheet for several frames. Every picture is re-read with each later message. [hook: big pictures]"
]

// Original bullets the owner dropped on purpose (2026-12-11, "Drop the demo-recorded-later rule").
const DROPPED = new Set([
  "- A demo recorded later is fine when the voice presents it as how a tool works, never as the original moment. Never present a new session as an earlier one; a fresh session is labelled with its real date."
])

// Original bullets the owner changed later: the original, then its wording now. Changed on purpose, never by accident.
const CHANGED = new Map([
  // 2026-12-11, owner dropped the demo-recorded-later rule and shortened the capture gap rule (commit 11e3d0a7)
  ["- A capture gap is said once, in the voice or the description. Never cover it with other footage dressed up as the missing moment.", "- A capture gap is said once, in the voice or the description."],
  // 2026-12-01, owner on yt archive: "Recordings are uploaded and removed from the disk"
  ["- Never delete or overwrite raw recordings or casts. [hook: raw folders]", "- Never delete or overwrite raw recordings or casts. The one exception is `yt archive clean` on the owner's words for that video: it removes a recording only after it is in the bucket with the same hash (owner, 2026-12-01: \"Recordings are uploaded and removed from the disk\"). Never by hand, and casts in the repo stay. [hook: raw folders]"],
  // 2026-11-30, owner on the automatic flow: "only picks, storyboard and final watch"; 2026-12-01 "go ahead with your picks" (brief and storyboard are one stop); 2026-12-09 "we need the required step in yt to select the preferrable configuration from the list" (the voice style); 2026-12-09 "I also want thumbnail to be second important in the order after idea, then title"
  ["- Owner gates, in order: the idea pick, the hook, the story brief, the storyboard, each art or creative call, the packaging, the upload. Nothing moves past a gate without a named yes.", "- Owner gates, in order: the idea pick, the thumbnail, the title, the hook, the story brief, the voice style (picked from `yt voice style list` before the voice draft), the storyboard, each art or creative call, the packaging, the upload (owner, 2026-12-09: \"I also want thumbnail to be second important in the order after idea, then title\"). The story brief is shown with the storyboard as one stop, and one yes covers both. Nothing moves past a gate without a named yes."],
  // 2026-12-08, owner on the upload hook: "remove this hook forever"
  // 2026-11-29, owner on yt youtube writes run by agents: "i want auto yes and full programmatic managing"
  // 2026-11-30, owner's yes to agents uploading as Private; going public stays the owner's
  ['- Agents never upload, publish, post, release or push. The owner does. An agent may prepare files. [hook: uploads denied, git push asks]', '- Agents never publish a post, release or push on their own. The owner does, or says yes for that one. An agent may prepare files, and may upload a video to YouTube or make it public only on the owner\'s yes for that video. No hook blocks a YouTube upload any more (owner, 2026-12-08: "remove this hook forever"), so that yes is the guard; `yt youtube upload-private` still asks every time (owner, 2026-11-30: "yes"). Once a video is up, an agent may change its details (title, description, thumbnail, captions) and the channel\'s description and banner with `yt youtube ... --yes` (owner, 2026-11-29: "i want auto yes and full programmatic managing"). An itch.io push and an Instagram post stay blocked. [hook: publish denied, git push asks]'],
  // 2026-11-23, owner on the model name ban in packaging: "drop the ban, no warning"
  ["- Never name the AI model or the vendor product in the title, thumbnail or description. The only way past this is an owner-approved exception for one video, in its own video.json: `\"packaging\": { \"allowModelName\": { \"why\": \"<owner's words>\", \"date\": \"YYYY-MM-DD\" } }`. An agent never adds or edits it; only the owner does, with their words. [yt packaging check]", "- Model and vendor names are fine in the title, thumbnail, description and voice (owner, 2026-11-23: \"drop the ban, no warning\")."],
  // 2026-11-21, owner: "what if we put the tracks in the resolve ... and work with resolve instead of rendering" replaced the 720p drafts call (report 2.2)
  ["- Until the cut is locked, motion drafts render at 720p and previews at 1080p. Push-ins only on about three peaks.", "- Test cuts are real-time screen captures of the real run where a shot can be captured that way, judged on the Resolve timeline. Frame-exact 4K renders are for shots the owner has locked. Motion drafts of shots that can't be captured still render at 720p and previews at 1080p until the cut is locked. Push-ins only on about three peaks, unless the channel's rules set a faster pace."],
  // 2026-11-23, owner approved the handoff rule rewrite (report 1.3): handoffs are for quality, the cost rule is the 5 minute cache
  ["- Resume an agent only while its context is under about 150k. After that it writes a handoff and a fresh agent takes over.", "- Handoffs are for quality, not for cost: a long chain of summaries loses detail, and a fresh agent reads the files cleanly. A helper agent hands over at 150k context (owner, 2026-12-07: a cap, then compaction; picked 200k): a hook tells it when, it writes its handoff and ends, and the lead starts a fresh agent of the same type from that handoff. At 200k its context is compacted and it re-reads the handoff first. The editor reads `cut.json`, so it gets 200k for the handoff and 250k for the compaction (owner, 2026-12-14). A main session is never capped: at 150k and every 50k after it the same hook nudges it once, and at its next stop it tells the owner in one line, writes a handoff and suggests a clear (owner, 2026-12-08: \"add warning\"). The nudge gives the context size and suggests a handoff and a /clear at a natural break, nothing more, and from 250k the Stop hook says the size to the owner in one line at every stop. It only warns and never tells the session to stop work or refuse a task or an agent (owner, 2026-12-14: \"start now you shouldn't stop just give warnings\"). [hook: agent context] Don't resume a large agent after more than 5 minutes idle: the cache has expired and its whole context is written again."],
  // 2026-11-23, same (report 1.3)
  ["- Measure with `yt tokens`. Over about 150k to 200k context per message and a few hundred messages: hand over. See `docs/how-to/keep-token-use-down.md`.", "- Measure with `yt tokens`. Idle gaps of over 5 minutes at a large context cost the most, so batch messages to a running agent. See `docs/how-to/keep-token-use-down.md`."],
  // 2026-11-19, owner: "The OBS and resolve fully automated, the recording fully automated whatever the agent needs can be controlled."
  ["- The Resolve import and prune run only in the video's own project. With another project open they refuse; they never switch projects on their own. [yt build: resolve]", "- The Resolve import and prune open the video's own project themselves, saving the open one first, and never change another project. [yt build: resolve]"],
  // 2026-11-18, owner on the vendor name in video folders: "that was for my projects code, here skip this rule"; 2026-11-20, owner: "change the general rule to only be applied to commits"; 2026-11-23, owner: "remove all vendor exceptions", "drop the check"
  ["- The vendor's name and its instructions filename never appear in anything committed. [commit hook, yt doctor]", "- The vendor's name is fine in a video folder, its commits included (owner, 2026-11-23: \"drop the check\"). The foundation repo keeps it out of its own commits. The instructions filename never appears anywhere committed. [commit hook, yt doctor]"],
  // 2026-11-19, helper agents that run on their own: the motion designer, the sound designer, the analyst and the moments miner join the list of fresh helpers; 2026-11-30, the script writer joins (voice modes, owner: "approve the doc, write the build plan"); 2026-12-01, the beat checker joins (automatic flow, owner: "go ahead with your picks"); 2026-12-04, the scenario writer and checker join (owner: "yes install it with that split")
  ["- A fresh helper agent per task (editor, critic, QA). The cut list is the editor's contract; `editor-notes.md` and the handoff carry memory between rounds. The brief is the task plus a pointer to the handoff and the files it needs. The agent sends one final report in the owner's short format and ends.", "- A fresh helper agent per task (editor, motion designer, critic, QA, sound designer for music and effects proposals, script writer for a voice draft in lines mode, scenario writer for an animated video's scenes and shots and scenario checker which judges and checks it cold, beat checker for the planned beats against the data, analyst for readings after upload and questions about views, moments miner after a recording, judge for every set of options before the owner sees it, spoken judge for the blind read of a voice script, age panel for an animated story read cold, pose tracer for an animated video's character shots). The lead sends the motion designer, without waiting to be asked, for any new or changed designed shot (graphic, transition, designed hold, 3D, a Short's motion), not for cut trims, voice timing or sound. Helper agents don't start other helpers. The editor adds or changes the beat and writes `cut.json`; the designer builds the shot and writes `motion.json`; the lead sends one, then the other, never both at once. Scene files under `tools/motion/hf/` stay foundation work. The cut list is the editor's contract; `editor-notes.md` and the handoff carry memory between rounds. The brief is the task plus a pointer to the handoff and the files it needs. The agent sends one final report in the owner's short format and ends."],
  // 2026-11-19, owner exception for the tones of a data-sonification shot: "Allow the exception"
  ["- Music under the voice only where the video's music plan puts it: ducked under every word and at least 18 LU below the voice (audio.music). The artifact's own sound plays low under the voice. Quiet effect cues are allowed on story moments only (a reveal, a result, a fail, a deliberate transition, a joke), never on text or boxes appearing and no typing ticks: about 4 a minute, at most 8 in any minute and 6 in the first minute, each naming its moment, from the licensed library only (memes: next line), at least 12 dB under the voice, nothing agent-made. [yt cut lint]", "- Music under the voice only where the video's music plan puts it: ducked under every word and at least 18 LU below the voice (audio.music). The artifact's own sound plays low under the voice. Quiet effect cues are allowed on story moments only (a reveal, a result, a fail, a deliberate transition, a joke), never on text or boxes appearing and no typing ticks: about 4 a minute, at most 8 in any minute and 6 in the first minute, each naming its moment, from the licensed library only (memes: next line), at least 12 dB under the voice. Generated effects are allowed when filed in the library with a licence record by `yt audio sfx gen` (owner, 2026-12-05: \"allow them since I may buy a new subscription\"); other agent-made sound is not, except the sonification tones below. The other exception is the tones of a data-sonification shot (owner exception 2026-11-19): they stay at least 12 dB under the voice, never peak above it, play only inside their shot, and the whole sonified shot counts as one effect cue. [yt cut lint]"],
  // 2026-11-24, owner picked a fast pace for Agent Devlog (slow push on holds, big numbers and labels), "real guard rails"; the shared rule now lets a channel relax both
  ["- No idle drift on designed shots: a hold stays still. A deliberate camera move between ideas is fine, and so is a faint glow behind one hero object.", "- No idle drift on designed shots: a hold stays still. A deliberate camera move between ideas is fine, and so is a faint glow behind one hero object. A channel's rules may allow a slow push on a hold, up to its `motion.drift` cap."],
  ["- No on-screen label chips (dates, tags, counts, \"real audio\") and no source or date captions under a shot. Facts the viewer must have for honesty go in the voice, in a graphic's own heading, or in the description notes.", "- No on-screen label chips (dates, tags, counts, \"real audio\") and no source or date captions under a shot. Facts the viewer must have for honesty go in the voice, in a graphic's own heading, or in the description notes. A channel's rules may allow big numbers and labels over the picture as designed type."],
])

const agents = bullets(read('AGENTS.md'))
const devlog = bullets(read('channels/agent-devlog/rules.md'))
const story = bullets(read('channels/story/rules.md'))
const count = (list, b) => list.filter(x => x === b).length

test('every original bullet lands exactly once in AGENTS.md or the Agent Devlog rules', () => {
  const split = new Map(SPLITS.map(s => [s.whole, s]))
  const problems = []
  for (const b of bullets(original)) {
    if (DROPPED.has(b)) continue
    const pieces = split.has(b) ? [split.get(b).shared, split.get(b).moved] : [CHANGED.get(b) ?? b]
    for (const p of pieces) {
      const n = count(agents, p) + count(devlog, p)
      if (n !== 1) problems.push(`${n}x: ${p.slice(0, 70)}`)
    }
  }
  assert.deepEqual(problems, [])
})

test('the split halves each land in the right file', () => {
  for (const s of SPLITS) {
    assert.equal(count(agents, s.shared), 1, s.shared.slice(0, 50))
    assert.equal(count(devlog, s.moved), 1, s.moved.slice(0, 50))
  }
})

test('the shared and channel files add no bullet the original did not have', () => {
  const known = new Set(bullets(original))
  for (const s of SPLITS) { known.add(s.shared); known.add(s.moved) }
  for (const b of ADDED) known.add(b)
  for (const b of CHANGED.values()) known.add(b)
  assert.deepEqual([...agents, ...devlog].filter(b => !known.has(b)), [])
})

test('no Agent Devlog rule leaks into the story rules', () => {
  assert.deepEqual(devlog.filter(b => story.includes(b)), [])
})

test('AGENTS.md holds no build-only wording', () => {
  const text = read('AGENTS.md')
  for (const w of ['real footage', 'on screen by 0:20', 'OBS', 'dim-and-mark', 'No AI-use disclosure']) {
    assert.equal(text.includes(w), false, w)
  }
})

test('AGENTS.md opens with the channel-rules line', () => {
  const lines = read('AGENTS.md').split('\n')
  assert.equal(lines[0], '# Rules for every video made with the yt foundation')
  assert.equal(lines[2], "A rule that only fits one channel goes in that channel's rules file.")
})

test('the story rules are marked draft, keep the shared view rule and list what is not decided', () => {
  const text = read('channels/story/rules.md')
  assert.match(text, /Draft until the owner edits it\./)
  assert.ok(story.some(b => b.includes("Predictions and what-ifs are labelled as the owner's view")))
  const open = text.split('## Not decided')[1]
  assert.ok(open, 'a Not decided section')
  const openBullets = bullets(open)
  assert.ok(openBullets.length >= 1)
  assert.equal(openBullets.filter(b => !b.includes('not decided')).length, 0)
})

test('the profiles are in place and the old scout path is gone', () => {
  assert.equal(existsSync(join(FOUNDATION_ROOT, 'channels/agent-devlog/profile.md')), true)
  assert.equal(existsSync(join(FOUNDATION_ROOT, 'scout/config/channel.md')), false)
  assert.match(read('channels/story/profile.md'), /Draft until the owner edits it\./)
})
