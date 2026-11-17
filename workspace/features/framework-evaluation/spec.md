# Framework evaluation

Status: draft for the owner. Branch `feature/framework-evaluation`.

## Why

The tool tests say each part of yt works on its own. Nothing says whether the whole chain still works, whether the helper agents got better or worse after a skill change, or how many problems still reach the owner. The owner asked for testing and evaluation of the whole framework (2026-11-18) and picked the in-house command over an outside eval tool or a plain checklist.

Three parts:

1. A golden run: the yt chain on a frozen copy of episode 1, compared with a saved good run.
2. Agent cases: about 10 small tasks for the critic, the editor, the hook and packaging steps, each with a right answer taken from what the owner really decided on episode 1.
3. A scorecard: one row per video, starting with the glitches that reached the owner.

## Goals

- A change that breaks the chain end to end shows up before it reaches a real video.
- A skill or agent-file change that makes a helper worse shows up as a case that used to pass and now fails.
- Every video gets a row with the same fields, so videos can be compared over time.
- Every glitch the owner reports is counted, not only fixed.

## Non-goals

- No outside eval framework and no direct model API calls. The agents under test run the way they run on a real video.
- No Resolve import in the golden run. `yt doctor --resolve-smoke` already covers Resolve.
- No motion re-renders, no voice synthesis, no uploads in the golden run. It uses the renders and voice files that exist.
- No fixed pass marks for the agent cases yet. The first scored run is the baseline; later runs are judged against it.

## Anti-goals (would make this a failure even if it runs)

- A case whose right answer is not a recorded owner verdict. Every case points to the record: file, date, and the owner's words where they exist. Nothing is made up to fill the set.
- Cases tuned until they pass. A case is fixed only when its record was read wrong, and the fix says so.
- A baseline that updates itself. A new baseline needs `--accept "<why>"`, and the why is logged.
- Token spend on every commit. Agent cases run when a skill or agent file changes, or when the lead asks.
- A heavy job during a recording, or on the fast cores.
- Touching the real episode 1 folder or the nes-rebuild repo. They are read only.

## Approaches

1. **`yt eval` in the foundation (picked by the owner).** Case data lives outside the repo under `~/Movies/yt/_eval/`. Uses the existing tools and agents. The cost is our own code to keep up.
2. An outside eval tool such as promptfoo. Rejected: it tests prompts sent straight to a model API, and our helpers run as sessions with skills and files, so most of what matters would not fit. It also adds a dependency.
3. A checklist plus the scorecard, no automation. Rejected: cheapest, but it does not catch a skill change that quietly makes the critic worse.

## What exists today (facts the builder starts from)

- Episode 1 was cut with the older tool copy in the nes-rebuild repo. Its final cut list is `nes-rebuild/video/scripts/ep1-cut.json`: 67 beats, 159 media entries, about 14 GB of recordings, plus motion renders under `~/Movies/nes-rebuild/motion/` (finals or drafts, picked by the newest render). 44 earlier versions sit next to it as `ep1-cut.before-<change>.json`.
- The current yt story checks already run on a copy of that cut list (tried on 2026-11-18; they returned real findings such as `number-without-picture`). So the format is close enough. Whether the timeline build and the QA gate run unchanged is not yet known.
- Episode 1's voice files are in `~/Movies/yt/nes-rebuild-ep1/audio/`.
- The owner's glitch reports for episode 1 are rows in `nes-rebuild/video/scratchpad.md`: eight "Glitch:" rows on 2026-11-06, the 19:55 note about footage opening wide, and the stale captions on 2026-11-08. Hook and structure bakeoffs with the owner's picks are in `nes-rebuild/video/bakeoffs/`.
- `yt critic` stores critic rounds (`tools/critic/`). `yt hook pick` appends to `hook/picks.jsonl`. `yt tokens` measures token use. The measure ledger has the 48-hour numbers, and the scout ledger (`forecasts.jsonl`) has the forecasts.
- The video-qa skill already has the glitch loop. Its step 8 logs a glitch to `scratchpad.md` as prose, so nothing can count them.
- The helper agents are `agents/critic.md`, `agents/editor.md` and `agents/video-qa.md`.

## Part 1: the golden run

### The frozen copy

`yt eval snapshot ep1 --cut <file> --video <file>` (the lead runs it once) writes `~/Movies/yt/_eval/ep1/`:

- copies of the cut list, the video config and the voice files (small);
- a manifest of every media file the cut list uses: path, size, modification time, and a hash of the first and last MB. The recordings and renders are never copied or moved; the run reads them in place.

A later run checks the manifest first. A missing or changed source is "snapshot broken" (exit 2), never a regression (exit 1), so a moved file is not mistaken for a broken tool.

### The run

`yt eval pipeline` runs the chain on the frozen copy into a temp output folder:

- **Light (default).** Config load, cut checks, the story, honesty and line-vs-picture checks, the timeline build, the packaging check. No renders. Safe to run often.
- **Full (`--full`).** Adds a 720p preview of the whole cut and the QA gate on it, then the escape replays below. Heavy: runs under `taskpolicy -c background`, ffmpeg capped at 6 threads, refuses while OBS records, and refuses while another heavy job runs.

It compares the result with `~/Movies/yt/_eval/ep1/baseline/` and prints a short list:

- findings added or gone, by rule and beat, with timeline times;
- timeline changes: beat count, beat lengths, in and out points;
- gate result, errors and warnings.

No difference: exit 0. Any difference: exit 1 and the list. `--accept "<why>"` makes this run the new baseline and appends the why to `_eval/history.jsonl`. Only the lead accepts, after reading the list.

### Escape replays

Expect few of these (see the settled calls below). For each episode 1 glitch the owner reported, the builder checks whether the bad picture can still be made: an earlier cut version (`ep1-cut.before-*.json`) with the beat as it was, plus a render that still exists. Each one that can be made becomes a replay: the QA gate on that beat only (`--beats`), expecting a named rule to fire. Each one that cannot (the bad render was overwritten) is listed in the snapshot notes with the reason, and still counts on the scorecard.

## Part 2: agent cases

### A case

`~/Movies/yt/_eval/cases/<id>/case.json` plus its input files. A case has:

- `kind`: `critic`, `editor`, `hook` or `packaging`;
- `record`: where the right answer comes from (file, line or date, the owner's words);
- `inputs`: the files the helper gets, the same as on a real video (for the critic: the cut list and brief only);
- `expect`: a check a script can score, no judge model. Examples:
  - critic: the beat the owner cut is among the critic's three lowest scores, or is named as a leave point;
  - editor: given the owner's note with a timeline time and the cut list before it, the named beat changes the way the note asks (removed, shorter, new source), no beat more than one away from it changes, and the cut checks pass;
  - hook: the owner's pick is in the helper's top two;
  - packaging: the owner's chosen title or thumbnail text is in the helper's top three, and the packaging check passes.

The schema for `case.json` and the scorer live in the repo with tests on a fixture case. Case data stays outside the repo, because it is one video's material.

### The first set

About 10 cases, from episode 1 records only: about 3 critic, 3 editor, 2 hook, and packaging only where the owner picked between real options. If the records give fewer, the set is smaller. The builder drafts each case with its record pointer, and the lead checks every pointer against the record before the case goes in.

### Running them

The script prepares and scores; the lead runs the helpers. A script cannot start a helper session, and a headless runner would put the vendor's command name in committed code.

1. `yt eval agents prepare [--kind <k>]` writes a run folder `_eval/runs/<date>-<n>/<case>/` with the inputs and the exact brief for the helper.
2. The lead starts one fresh helper per case, using the same agent file as on a real video, and the helper writes `output.json` in the case's output format.
3. `yt eval agents score <run>` scores every case, appends to `_eval/history.jsonl` and prints what changed since the last run: cases that went from pass to fail, and the reverse.

A case that fails gets one re-run before it counts as a fail, because helpers do not answer the same way twice. Cost: about one helper per case, so about 10 per full run.

`yt eval agents due` lists the kinds whose skill or agent files changed (by git log) since their last scored run. The lead runs those kinds before merging a change to them.

## Part 3: the scorecard

### Counting glitches

`yt eval glitch <video> "<timeline time>" "<what>" [--owner "<owner's words>"] [--rule <id>]` appends a row to `<video>/glitches.jsonl`: date, timeline time, what, the owner's words, the QA rule added. The video-qa skill's step 8 calls it next to the scratchpad line. Only glitches the owner found go in; QA's own catches do not.

### The row

`yt eval card <video>` builds one row from the records and appends it to the channel's `scorecard.jsonl`. The fields:

- glitches that reached the owner (count and list);
- build gate rounds before the cut locked;
- critic rounds, with the first and last total;
- tokens, from `yt tokens`;
- working hours, from session times, with gaps over 30 minutes dropped;
- the forecast and the real 48-hour number, once the measure has it;
- the eval state at the time: last golden run result and last agent run id.

A field with no record is `null` with a reason, never a guess. `yt eval card` with no video prints one line per video. The lead runs it at lock and again after the 48-hour measure.

Episode 1 gets a backfilled row from its scratchpad and logs. Fields its records do not hold stay `null`.

## Constraints

- The vendor's name and its instructions filename never appear in anything committed.
- No em-dashes in docs, commits or output text.
- Heavy jobs: `taskpolicy -c background`, `-threads 6`, one at a time, never while OBS records.
- The real episode 1 folder, the nes-rebuild repo and `sample/` are read only.
- Timeline times in every report, never source times.
- Tests run in the normal suite without agents, renders or the real episode 1 data (fixtures only).
- Docs: `docs/how-to/evaluate-the-framework.md`, and the video-qa skill's step 8.

## Order and dependencies

The scorecard path is per channel, so this builds after `feature/channel-profiles` merges and uses its channel paths. The golden run and the agent cases do not depend on it.

## Settled after the builder check (lead's calls)

- **First task is a probe.** Run the light chain and a one-beat gate on a copy of the episode 1 cut list before anything else is built. Old field names may be mapped in the snapshot's copy by a small converter. If episode 1 needs a change in how the foundation behaves, stop and ask the owner; no episode-1-only code goes into the tools.
- **Most escape replays will not be possible.** The 2026-11-06 glitches were motion render defects, and those renders were overwritten. Full mode is worth its cost for the whole-cut preview plus gate. Replays reuse `yt cut qa --beats` and get no tooling of their own.
- **Case records come first.** The builder's first case step is an inventory: for each candidate, the owner's words, the cut version before it, and for critic cases the brief that existed then. Known records include `bakeoffs/2026-11-10-hook-disassembler.md`, `bakeoffs/2026-11-15-ep1-packaging.md` and the structure bakeoffs from 2026-11-06. A kind with no usable records gets no cases. No input is rebuilt or invented to make a case possible.
- **What the compare ignores.** Timeline names, temp paths and timestamps. Lengths and in and out points are compared after rounding to the cut's frame rate, so they must match to the frame.
- **Paths.** The scorecard uses `channelPaths(config)` from channel profiles, built after that branch merges, so no stub. `glitches.jsonl` sits in the video folder next to `scratchpad.md`, because it is a record like the scratchpad.
- **The manifest.** Files under 50 MB get a full hash. Bigger files get size, modification time and the first and last MB. A re-render under the same name counts as "snapshot broken", which is right: a new snapshot is a deliberate step.
- **Helper briefs and outputs.** `prepare` writes a fixed brief template per kind and points the helper at the same agent file used on a real video. Critic output is the existing critic round format, checked with `yt critic check`. The builder designs the other output formats.
- **Re-runs.** A re-run writes `output.2.json` in the same case folder. A case fails only when both outputs fail. `history.jsonl` keeps both results. `due` reads the last scored run per kind from `history.jsonl`.
- **The episode 1 backfill** may be mostly `null` with reasons. That is fine.

## Left to the builder

- How the light run calls each check: reuse `yt build`'s steps without renders, or call the libraries directly.
- Where gate rounds come from. If `yt build` keeps no log of gate runs, add a one-line append per build to the video's state folder.
- Each case's output format, as long as the scorer can check it without a judge model.

## Lead's calls (for the owner to check)

- Recordings and renders are read in place with a manifest, not copied. Copying 14 GB buys nothing, and the manifest tells a moved file from a broken tool.
- The script prepares and scores; the lead runs the helpers.
- One re-run before a case counts as failed.
- The escape replays live in the golden run's full mode, not in the agent cases, because QA is a script, not a helper.
- No Resolve import in the golden run.
- The glitch rule goes into the video-qa skill, not the shared rules file, to avoid a clash with the channel-profiles rules split.
