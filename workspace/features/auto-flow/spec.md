# Spec: an automatic flow for every video session

Status: approved by the owner on 2026-11-30 ("go ahead with your picks"), with the picks marked below.

## Intent

The owner, 2026-11-30, as relayed by the nes-rebuild session: "What can we do to make all yt sessions to run an automatic flow, applying all necessary tools, without me specifying each time what to do, since I forget". And: "1 yes, 2 only picks, storyboard and final watch, do it in video editing session. I don't want to run yt next myself each time". In the foundation session the owner answered the confirming questions with "yes go".

Today `yt` has no command that says where a video stands. Each stage has its own files and its own skill, and the owner has to remember which comes next.

## Goals

1. **A stage reader**, a plain script with no model. Per video folder every stage is `done`, `stale`, `missing`, `failed` or `owner`, with the reason and the command or agent for the next step.
2. **The hooks run it, never the owner.**
3. **The session runs the next steps itself**, each with the right agent, and is sent back when it stops with work left.
4. **Gates refuse skipped steps.**
5. **Small and quiet.** The owner asked (relayed) "so there will be extra data on every message?". Session start prints the stage list once. A prompt prints nothing unless a stage changed. Outside video work nothing is printed.

## Where it stops for the owner

The owner stops are the picks (hook, title and thumbnail, voice lines, music, sound), the storyboard and the final watch. Added in the confirming question and accepted with "yes go": art and other creative calls. Only the owner records, speaks, commits, pushes, uploads or shows anything to others. The idea pick is a pick, so a new video still starts with the owner.

The rules file lists one more gate, the story brief. The owner's answer leaves it out. The owner's pick: the brief is shown together with the storyboard, as one stop, and the rules bullet changes to match.

Phase boundaries stay: at storyboard approved, cut locked, before the voice recording and before packaging the lead writes a handoff and stops, so the owner can clear the session. The flow never drives past one in the same session.

## The stages

Read from files that exist today, in this order. The reader works out the evidence; a person never ticks a stage.

- start: `video.json`
- hook: `hook/candidates.json` scored, `hook/pick.json`. Owner pick.
- candidates: `packaging/candidates.json` with `pick` filled. Owner pick.
- brief: every section of `brief.md` differs from `templates/project/brief.md`. ep2's was still the blank template.
- data check: the hook has outlier data, and the beats were checked against it (see the calls below).
- record: owner. Done when a recording stopped after the plan.
- moments: `moments/moments.json` newer than the last stopped recording, `yt hook check` run since.
- cut: `cut.json` with beats.
- facts and voice draft: `voice-facts.json` and a `voice-draft.json` for the current beats (lines mode), or the talking sheet (free mode).
- lines: every drafted beat picked. Owner pick.
- storyboard: a sheet for the current cut, then a live entry in `storyboard/approvals.jsonl`. Owner.
- voice, music and sound: today's approvals and proposals, with their stamps. Owner picks; the recording is the owner's.
- build: `yt build` green on the current cut and imported. Final watch: owner.
- after upload: the readings due in `measure/shipped.json`.

A stage with an owner stop is never run past. A phase boundary counts as crossed once a later session starts in the folder, or a handoff newer than the stage exists in the handoffs folder. A Short is not a stage of the long video and stays out of version 1.

**Planned storyboards.** ep2 plans in `storyboard-src.py` and `storyboard-v2.json` and its `cut.json` is not the real one, so a reader that knows only `cut.json` misses it. `flow.beats` in `video.json` names the file that holds the beats. Its content hash stands in for the cut's until the cut is real.

**Stale** means the content hash of a stage's inputs changed since its output was made: the beats changed after the script, the hook pick changed after the candidates. Where a tool already keeps a fingerprint (the storyboard, the sound proposal) that one is used. Elsewhere the flow records input hashes when a step ends. With no record it falls back to file times and says "by time".

What each output depends on (a change in any of these makes it stale):

- candidates: `hook/pick.json`
- data check: the beats and the hook pick
- moments: the last stopped recording
- voice draft and talking sheet: `voice-facts.json` and the text and labels of the beats
- storyboard: its own cut fingerprint
- music and effects: their own stamp
- build: `cut.json`, `motion.json`, the voice file

The beats' hash is today's `cutHash` for a real cut. For a `flow.beats` file it is the hash of that file's content, since its shape differs.

## The tool

`yt flow` is for agents and hooks; the owner never needs it.

- `yt flow [--json]`: the stages and the next step.
- `yt flow start <stage>` and `yt flow end <stage> [--failed "<why>"]`: an agent's run, with its input hashes. Kept in `flow/state.json`, gitignored.
- `yt flow pause "<owner's words>"` and `yt flow resume`: the owner can say "stop the flow" in chat, and the lead records it.

A step runs again only when its inputs changed. The same stage with the same inputs is tried once; a second failure is `failed`, and waits for the owner.

## The hooks

- **Session start.** The stage list, at most 1,500 characters, also after a clear or a compaction. Today's summary (slug, open scratchpad items) stays inside the same limit.
- **Started outside a video folder** (nes-rebuild's root): one line for each unshipped video folder up to three levels down. Nothing drives until the session edits a file in one, which is how a session is tied to a folder today.
- **Prompt.** One line of at most 200 characters, only when a stage changed since the last print.
- **Agent start.** A general agent told to act as one of our agent files gets one line naming the right type and the file's model and effort. Not a refusal: a session started before the agent file existed doesn't have the type (it happened to the script writer on ep2). Three script runs took medium instead of high through a general agent.
- **Agent stop.** The agent's effort and model are compared with its file. For a helper the effort is read from the hook input, else from its own log, which has an `effort` field. A mismatch prints one line, logs it in `scratchpad.md`, and leaves the stage `failed` until it is run again at the right effort or the owner accepts it.
- **Stop.** Built last. Sends the session back with at most 600 characters (the stage, why, the command or agent), only when every point below holds:
  - the flow is on for this folder, not paused and under its cap, and this session holds the folder's lease (one driving session per folder: `flow/lease.json` with the session id and a time, renewed by each hook, free again after 30 quiet minutes; a second session never takes a live one)
  - the next step is an agent's, not the owner's and not past a phase boundary
  - this turn edited a file in the folder or ran a `yt` command there, so a plain conversation ends normally
  - the turn did not start with another session's message
  - the last message asks nothing, and no question, denied call, plan approval or background task is open
  - nothing is recording, and no other heavy job or render holds its lock. Read from the recording state files, never from `yt rec status`: that one clears the state when OBS isn't running, which is right for a person and wrong for a hook
  - this stage with these inputs has not been sent back before in this session

Every hook fails open: an error lets the session stop and prints one line. The runtime also ends a run of blocks by itself, but its count resets at each tool call, so the flow keeps its own.

## Gates

- `yt storyboard approve` refuses with a blank brief or no data check.
- The final build refuses without a live storyboard approval (it does today) or with an unsourced voice line.
- A voice line has a source: a picked or edited line of `voice-draft.json`, or the owner's own spoken or typed words from the record. An agent-written line outside the draft is an error in a final build and a warning in a draft build, in either voice mode. Lines already in a cut when the flow is switched on are listed once and left alone.
- The privacy gates are unchanged, and no gate here may be waived by an agent.

This is the script writer rule the owner confirmed with "yes go": every agent-written line goes through the script writer; the owner's own lines stay out. The skills that skip it today (build, paper edit, hook, shorts, and the editor's free-mode rule) change to match.

## Token cap

Counted by `yt tokens` in its weighted units, main session and helpers, from the first flow-started step. Two whole videos used 253M (motion-design-comparison) and 792M (gta6).

The owner's pick: 10M between two of their messages and 150M for the whole video. Above either the flow stops, says what it spent and asks. In `video.json` as `flow.cap`. Only steps the flow started count, between `yt flow start` and `end`, helpers included, across all of the video's sessions and the foundation worktrees they open. At motion-design-comparison's pace (253M in 51 active hours) 10M is about two hours of work; at gta6's it is about one. 150M is about three fifths of what the cheaper of those two videos used, so a whole video driven by the flow would likely reach it and ask.

## The beat check gets its own agent

The data check for a planned storyboard has no agent today. ep2's ran as a general agent on a long prompt, at the session's medium effort, and read some reports only in part. It still found a wrong line in the storyboard that mattered. It becomes an agent file with its effort, a listed set of inputs read in full, and a claim check on its findings afterwards. Its output is `flow/data-check.json`.

## Facts and beats

Facts travel by beat label. When beats are merged, renamed or dropped, the reader names the facts with no beat and the beats with no facts, and the voice draft is stale. Nothing is pruned without a listing, and version ids must not repeat ids of older picks. `yt voice sheet` leaves out facts whose beat is gone.

## Agents' inputs

Each stage lists the files its agent may read, and the brief names them. Two runs read a copied `capture/prompts.jsonl` with old lines in it because they were told to read their folder. Version 1 is instruction only: nothing blocks another read.

## Switching it on

ep2's `voice.mode` is `free` and its notes say no drafted lines, while the owner now wants every line from the writer (relayed). The reader reports that as a conflict and waits. Not decided: the owner was asked and no pick was offered. Nobody switches the mode for them.

Switching it on writes a baseline: every stage with no evidence that comes before the furthest stage that has it reads `skipped`, and is never driven. gta6 has no voice draft and an empty `moments/`, and it is past both, so without this the Stop hook would push a session to redo finished work. The baseline is shown to the owner before the first drive.

New videos get `"flow": {}` from `yt init`. Existing videos need one `video.json` edit each. First trial is ep2, then the rest after the owner has seen one full stretch. Off means today's behaviour exactly.

## Order of work

1. The reader and `yt flow`, with ep2, gta6 and motion-design-comparison as fixtures (copies, trimmed).
2. Session start and prompt lines, with size limits and tests.
3. Agent start and stop checks.
4. The gates, and the skill and rules changes.
5. The Stop hook, behind `flow.drive` (off until the trial).

## Non-goals

A daemon or a headless runner, a dashboard, anything that presses a button in Resolve or OBS, a critic loop, Shorts, picking for the owner.

## Anti-goals

- The session is pushed on while the owner wants to talk, or a recording runs.
- A loop, or a step run twice on the same inputs.
- A gate passed because a script saw a file that isn't real.
- Text that grows the context on every message.

## Approaches

- A, write it into the skills and rules only. Cheapest, but skills already say the next step and they go unused. The moments-miner was never called in gta6 or motion-design-comparison (audits relayed earlier).
- B, a stage reader run by the hooks, with a Stop hook last. **Picked**, offered with the order "reader and session start first, Stop hook last".
- C, a headless runner that starts sessions itself. Most automatic, but it spends with nobody near, and it can't ask.

## My calls, to check

- Data check = an `outliers.md` in any `hook/outliers*/` folder that holds every outlier the picked hook's facts point at (ep2 and motion-design-comparison have several such folders, and which is newest doesn't matter), and `yt hook check` (after recording) or a `flow/data-check.json` (before recording, naming the beats' hash and the sources used) exists for the current beats. The second file is new; ep2's `storyboard-check.md` shows what it should hold.
- The brief is checked for filled sections, not for quality.
- A task notification may lead to the next step; a message from another session may not.
- Seven-day readings are announced, and the analyst runs them.

## Known unknowns

- Does the Agent tool's input ever carry the effort? The docs list prompt, description, type and model only, so effort is checked afterwards.
- The Stop input fields come from a summary of the hooks docs page. The first build step checks them against a real run.
- New hook events go in `tools/install/lib/render.mjs`, which writes the generated `hooks/hooks.json`, and the doctor check that reads it. Each machine runs the install once, and a running session needs a restart, so the trial starts a fresh ep2 session.
- If the hook input has no effort for a helper, the check reads it from the helper's own log, which nes-rebuild says carries it. If neither has it, only the agent type is checked and the spec's effort promise is dropped, and the owner is told.

## After the review (2026-12-01)

The reviewer found 15 things. What changed against the text above:

- The owner's message is read first. Stop, wait, no, not yet: that session holds until their next message. A question is answered and the turn ends. Only the kind is kept, not the words.
- A closing message that asks in words (no question mark) stops it too, and so does a hook input with no message or no task list.
- A scratchpad edit or a yt command that only reads is not work in the folder.
- `yt flow resume` needs the owner's words the first time, and the baseline's voice lines count from then on. The baseline is written once; a missing one is asked back from git.
- `accept` on the brief or the data check lets it run again. It never stands in for the file.
- An exported or uploaded video has everything before its build taken as it is.
- A run belongs to its session. State writes take a short lock, and each command or edit of a driving session renews its lease.
- A sent-on turn is a run, so it counts toward the caps.
- The hook sentence the owner picked is a source for a voice line. `prompts.jsonl` is not: the owner quoting a bad line would make it sourced.
- `flow/.gitignore` is written with the folder, and a handoff filed under the repo's name counts for a video inside it.

Left as it is: a fact of kind `owner` is a record an agent writes, and the draft's two-failure limit can miss when the facts change between tries (the 20-send limit holds).
