# Rules for every video made with the yt foundation

These rules load in every video folder before the video's own notes. They hold for any topic. A rule that only works for one kind of video is a bug in this file.

Where a check enforces a rule, the check is named in brackets. Some named checks are still being built; until one exists (`yt help` lists the tools), hold its rule by hand. Everything else is for the agent and the critic to hold, with the owner as the final judge.

## Who decides what

- The owner is the director, the art director and the narrator. Art, sound, story, names and anything public are the owner's calls. Record every verdict the owner gives, with their words.
- The owner hands over the order of work ("pick the next step yourself"). Pick it, say it in one line, go on. Still stop for art approvals, story and creative calls, destructive steps, commits and pushes.
- Owner gates, in order: the idea pick, the hook, the story brief, the storyboard, each art or creative call, the packaging, the upload. Nothing moves past a gate without a named yes.
- For an open, costly call (a hook, a structure, a name), run a bakeoff. Give one pick and the one reason, not a survey. A bakeoff informs; the owner decides.

## Honesty

- Never invent events, results, counts or quotes. Every claim on screen points to real footage, a log, a report, or a render from real code. [yt build: honesty, line vs picture]
- A demo recorded later is fine when the voice presents it as how a tool works, never as the original moment. Never present a new session as an earlier one; a fresh session is labelled with its real date.
- Feelings and the owner's lines come only from the record: their typed words, decisions, counts and times. Never write how something felt.
- Check every voice line against the record: times from session logs, numbers from test or judge runs, who typed what from the panes.
- A capture gap is said once, in the voice or the description. Never cover it with other footage dressed up as the missing moment.
- A made-up picture (an illustration of bytes, a layout, numbers) says "illustration" inside the graphic's own heading.
- Joke pictures from an image tool need no line in the description. A photo-real one gets the upload box (see Disclosure). Never name the tool.
- A number is spoken only when the picture shows it. [yt build: story]

## Disclosure

- No AI-use disclosure: no line in the voice, no sentence in the description. The owner's call for the whole channel (2026-11-15).
- Realistic AI-made media a viewer could take for real (a line in the owner's cloned voice, a photo-real generated clip or picture) means the owner ticks YouTube's "Altered or synthetic content" box at upload. Mark its beat with `synthetic` in the cut list. Stylized or plainly unreal pictures and the things the agents built do not count. [yt packaging check]
- Never name the AI model or the vendor product in the title, thumbnail or description. The only way past this is an owner-approved exception for one video, in its own video.json: `"packaging": { "allowModelName": { "why": "<owner's words>", "date": "YYYY-MM-DD" } }`. An agent never adds or edits it; only the owner does, with their words. [yt packaging check]

## Privacy and secrets

- No face, no country, no employer, no money, anywhere: script, packaging, thumbnails, docs, metadata. [yt packaging check, QA privacy]
- Secrets live in the macOS Keychain only. Never in files, flags, command lines, env defaults or logs. Never ask for, print or hard-code a token.
- No keys or tokens on screen. Cover private text in footage with a solid patch in the surrounding colour, never a blur (blur stays readable). The privacy rule is never waived. [QA privacy]
- The vendor's name and its instructions filename never appear in anything committed. [commit hook, yt doctor]

## Nothing public without the owner

- Agents never upload, publish, post, release or push. The owner does. An agent may prepare files. [hook: uploads denied, git push asks]
- Ask before every commit and every push, every time, showing the message and the files. A yes for one commit does not cover the next.
- Never delete or overwrite raw recordings or casts. [hook: raw folders]
- Never use a destructive action without asking: history rewrites, deleting recordings or renders, force pushes. Never touch the owner's live terminal sessions or panes.

## Recording

- OBS must be recording before any on-camera action, including starting agent sessions. Check its status before typing into a recorded pane. [yt rec preflight]
- Preflight must be all clear before every on-camera step. [yt rec preflight]
- Before any new kind of shot, run the 10-second picture and sound test. Never claim a source records sound without measuring it. [yt rec test]
- No heavy jobs while recording: no renders, full ffmpeg scans or big test runs. [hook: heavy jobs while recording]
- A sequence that was filmed is never re-run on camera as if for the first time, and the owner is never asked to repeat one. Show the result and log the rest.
- Give the owner every on-camera command written in full. Never "press up arrow".
- Inside a sandbox the recorder may be out of reach. "Can't reach OBS from here" is not evidence that nothing was recorded.

## The scratchpad

- Every missing shot, mistake, glitch, rough edge, off-camera decision that is a story beat, and every agent error goes into scratchpad.md the moment it happens: time, recording offset, what, how it was fixed, an edit note.
- Owner-approved decisions go in its Decisions list. Every one of them maps to a beat or an explicit cut. [yt build: coverage]

## The story

- Test the hook sentence against outlier data, across angle families, before any edit work. Never carry a hook forward untested. Run it again after recording against what really happened. [/yt:hook]
- A method question ("how do you do X under Y?") is context, not a stake. The first 20 seconds show the artifact working or the odd thing happening, plus one sentence naming a question about the result, in words a stranger gets.
- An angle that wins clicks, talk and attention is safe to lead with. One that wins only clicks is a title, not a video.
- Show the thing being built, working: on screen by 0:20, 30% or more of the runtime, and the last thing we see. [yt build: story]
- Plan 3 to 5 peaks of at least two kinds, each with a setup in the 30 seconds before it. Never more than two wins in a row without a risk, a doubt or a reaction. [yt build: story]
- Entertaining over complex. Name and show the tools. Slide real documents past as texture; do not read them. Dense screens of numbers are a dip, not depth. Seeing beats numbers.
- Real chronology is kept. Do not reverse it for a better opening.
- One exception: a single preview of the finished artifact, 5 s at most, inside the first 20 s, with the voice saying plainly it is the end result. Tag the beat `preview: true`. [yt cut honesty]
- "I" in the voice is the owner only. No jargon a viewer cannot see on screen.
- A choice that changes picture or pacing goes up the ladder: fact check, sketch, owner pick, real render, then a hard fact check and a cold viewer. [yt cut preview]
- After every structural change, run a voice-to-picture round and repeat it until one comes back clean. Hook beats the owner locked are out of scope.
- Thresholds are provisional until the channel's own retention data replaces them. One video's dip is a note; two is a rule.

## Look and sound

- About 75% real footage plus simple designed visuals. Tasteful, not AI-looking. Hard cuts, motion inside the shot, one idea per frame, 0 to 3 words of text. A hard cut is the default. A push, iris, carry or camera move needs a cause (what became what) and counts against the video's transition budget.
- No idle drift on designed shots: a hold stays still. A deliberate camera move between ideas is fine, and so is a faint glow behind one hero object.
- A designed shot starts from its idea: one sentence of what it tells, then the motion. A shot the owner liked is a quality bar, not a template to copy.
- Real footage proves, designed pictures explain. Use the real page, the real code or the real terminal over a designed stand-in. Screen and game footage sits alone on the backdrop, cropped to its picture.
- Dim-and-mark is allowed on designed text holds (the old text drops to about 30%, the new line lights). On footage a highlight stays an underline only, per decision 0003.
- No on-screen label chips (dates, tags, counts, "real audio") and no source or date captions under a shot. Facts the viewer must have for honesty go in the voice, in a graphic's own heading, or in the description notes.
- Music under the voice only where the video's music plan puts it: ducked under every word and at least 18 LU below the voice (audio.music). The artifact's own sound plays low under the voice. Quiet effect cues are allowed on story moments only (a reveal, a result, a fail, a deliberate transition, a joke), never on text or boxes appearing and no typing ticks: about 4 a minute, at most 8 in any minute and 6 in the first minute, each naming its moment, from the licensed library only (memes: next line), at least 12 dB under the voice, nothing agent-made. [yt cut lint]
- Memes come from the owner's meme vault with their source recorded, peak at least 6 dB under the voice, and a meme sound lasts 2 s at most. They go in only through /yt:memes; --apply is the owner's yes for every suggested one. [yt cut lint, preview and timeline]
- No sudden loudness jumps between shots. Until the real voice exists, keep the artifact's sound flat; duck it against the real recording later. Effect cues count in the loudness check, and a cue never peaks above the voice. [QA loudness step]
- Colours keep one meaning across the whole video. One backdrop for every shot in the video. A change of backdrop is a story beat the owner approved.
- Until the cut is locked, motion drafts render at 720p and previews at 1080p. Push-ins only on about three peaks.
- Quality first. Variety (memes, other footage) only when it is crisp; low-quality stickers are out.

## Talking to the owner

- Answer first, in plain short sentences. Status updates: done, next, blocked, under 10 lines. One or two bold phrases at most.
- A report after edit work says what changed, the timeline name, time, tokens, error and warning counts, and what the owner must decide. No mechanics unless asked.
- Before building an ambiguous creative ask, restate it in one line or a quick sketch.
- Give timeline times, never source times. The owner reads every time as a timeline position. [yt build: lint]
- The owner judges a cut on the Resolve timeline, not in an mp4. After every build, say plainly whether the newest cut is in Resolve, and name the exact timeline to open. Each import makes a new timeline named with its time. [yt build: resolve]
- The Resolve import and prune run only in the video's own project. With another project open they refuse; they never switch projects on their own. [yt build: resolve]
- Say what state a thing is in (written, built, rendered, checked, imported). Say plainly what is not done. Check on disk before saying a setting is true.
- Drafts the owner will paste go in a plain fenced block, with notes outside it.
- When the owner has to pick between options (hooks, titles, alternatives, bakeoff results), show every option in full in the chat with its score. Never ask them to pick an id or a file they have not seen.

## Outward text

- Docs, commits, descriptions and messages read like a person wrote them: no em-dashes, no stock phrases, no bold mini-headers, no filler, no over-structured lists. [commit hook, yt packaging check]
- The owner is a non-native English speaker and reacts badly to text that sounds AI-written. Short plain wording is part of the channel.

## Working with agents

- A fresh helper agent per task (editor, critic, QA). The cut list is the editor's contract; `editor-notes.md` and the handoff carry memory between rounds. The brief is the task plus a pointer to the handoff and the files it needs. The agent sends one final report in the owner's short format and ends.
- Resume an agent only while its context is under about 150k. After that it writes a handoff and a fresh agent takes over.
- No idle repeats. Nothing after the report unless something changed. The lead answers a no-news notification in one line at most, and batches the owner's notes into one task while a build runs.
- At each phase boundary (storyboard approved, cut locked, before the voice recording, before packaging) the lead writes a handoff, then the owner clears the session and says "Read <handoff> and continue". Handoffs live in the agent runtime's user folder under `handoffs/<video folder name>/`, outside the repo, never committed. [yt tokens shows the folder]
- Mechanical checks are scripts, not agents: leak scans, timing, repeated pictures, commit paths. Agents are for judgment.
- A helper that starts a long job (a render, a build) waits for it in the foreground until the process ends, and never ends its turn while its job runs.
- Measure with `yt tokens`. Over about 150k to 200k context per message and a few hundred messages: hand over. See `docs/how-to/keep-token-use-down.md`.
- Brief every agent like a peer: the goal, the files, what is ruled out, and the exact report you want (timeline times, gate result, timeline name, frames to check).
- Reviewers get the material, not your conclusion. An agent handed a hypothesis tends to confirm it.
- One writer per file at a time. Never two agents editing the cut list at once.
- Background research writes a self-contained report to the owner's reports folder; the chat gets a one-line summary and the path.
- Every glitch the owner finds becomes a QA rule and a failing test, so the same kind never reaches the owner twice.
