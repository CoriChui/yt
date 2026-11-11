# Memes as a yt stage

Status: draft for owner review. Date: 2026-11-11.

## Why

The owner wants memes in their videos: the loud gaming and brainrot kind. That means reaction clips (galaxy brain, The Rock eyebrow, "a few moments later") and meme sounds (vine boom, fahhh, bruh). The hard part is remembering which meme fits a moment, then finding a clean copy.

A meme finder exists today as a separate tool: `/meme:find` in the user skills folder (`<user skills folder>/meme`). It is Python 3.11 with the standard library only and has 172 tests. Its design is in `~/Desktop/web/youtube/memes/workspace/features/meme-finder/spec.md`. It works on a pasted script, splits the script into its own beats, and writes numbered files to `./memes/`.

That doesn't fit how videos are made now:
- The edit lives in `cut.json`, with timeline times.
- Outputs must sit under `~/Movies/yt/<slug>/`, the only place the App Store build of Resolve can read.
- The owner reads every time as a timeline time.

The owner wants memes to be part of the yt framework, not a separate tool. The command reads the current cut, suggests memes, and shows them in the preview. A dry run shows the suggestions in chat only. Another argument puts them straight into the timeline.

The design comes from a bakeoff of four designs. The report is `~/Desktop/web/youtube/memes/docs/bakeoffs/2026-11-11-memes-in-yt.md`. The owner picked "merged": the proposed design (a preview video of a meme copy of the cut, plus an approve page, applied through the editor) with the native-track design's sound handling grafted in.

## Goals

- One typed command, `/yt:memes`, with three modes:
  - **Default:** suggest memes, fetch them, render a preview video of the cut with the memes in, and show a page where the owner strikes or swaps each one. `cut.json` and Resolve stay untouched.
  - **`--dry-run`:** suggestions in chat only, by timeline time. Nothing is downloaded or rendered.
  - **`--apply`:** every suggested meme goes into the cut through the editor, then `yt build --resolve`.
- Suggestions come from the current cut (beats, voice lines, timeline times), not a pasted script.
- Clip memes and sound memes both reach Resolve, at the times the preview showed.
- The vault keeps growing across videos and is searched first.
- The separate `meme` plugin is gone once this passes.

## Non-goals

- A true overlay track for clips (a meme over the picture). Clips go between beats. Revisit after a real video if the owner wants overlays.
- Generating memes with an image or video tool.
- Real-time trend feeds.
- Changing how the suggester judges taste (`references/meme-list.md` and the vault work as today).
- Any upload or posting.

## Anti-goals

- **A meme in the cut that the owner didn't ask for.** Default and `--dry-run` never touch `cut.json`. Only `--apply` does, and only because the owner typed it.
- **A meme the preview showed that is missing from Resolve, or lands somewhere else.**
- **A meme louder than the rule.** No meme, clip or sound, peaks less than 6 dB under the voice.
- **Silent failure.** A search or fetch that finds nothing says so.
- **Breaking the build checks for videos without memes.**

## Owner calls (decided)

1. **`--apply` is the yes.** Typing `--apply` is the owner's yes for every suggested meme. They go into the cut right away. The owner removes any they don't want later, by timeline time, in a normal `/yt:build` round.
   - `commands/paper-edit.md` step 5 ("keep whatever it finds out of the cut until the owner approves each one") changes to say this.
   - Record the owner's words in the scratchpad Decisions list.
2. **Meme loudness: 6 dB under.** Every meme, clip or sound, peaks at least 6 dB under the voice's peak. Library sound cues keep their 12 dB rule.
   - AGENTS.md gets one sentence for this, in the "Look and sound" section.
   - Owner's words: "6db under".
3. **Merged design** (the bakeoff pick).
4. **Build in a worktree** on `feature/yt-memes`.

## Approaches considered

All scores are out of 100. The bakeoff report has the matrix.

- **A. Proposed: 71.** A preview video of a meme copy of the cut, an approve page, and apply through the editor. Clip memes are beats.
  - Weak on sound-only memes: it had no way to carry them.
  - It held memes at 12 dB under, which mutes the joke.
- **B. Options page: 58.** Each meme is an option on the sketch page.
  - The owner sees a storyboard over a draft voice, not the real cut.
  - It needs the same Resolve export work anyway.
- **C. Native track: 64.** A new `memes` list on its own video and audio lanes, through the preview and the FCPXML.
  - The best sound handling.
  - Too much new build before any meme has been used in a real cut.
- **D. Minimal: 62.** A chat list, a simple page and a patch for the editor. Real timeline work deferred.
  - The cheapest option.
  - The preview isn't the cut, and sound memes don't reach Resolve.
- **Picked: A with C's sound handling: 72.** Clip memes stay beats (A). Sound memes become sfx cues with their own loudness ceiling (C). sfx cues go into the FCPXML (C). Every meme carries a vault id, which gives provenance and lets the checks skip it.

## How it works (decided)

### Where things live

- **Code.** `tools/meme/` in the yt repo:
  - The Python scripts moved from the old plugin folder (`<user skills folder>/meme/scripts/`), with their tests and fixtures, and `references/meme-list.md`.
  - A `bin/meme` wrapper that runs `python3 -I`.
- **Dispatch.** `yt meme ...` is registered in `tools/yt/lib/dispatch.mjs` as an `exec` tool, the same way `scout` is.
- **The command.** `commands/memes.md`, typed only (`disable-model-invocation: true`).
- **Settings.** A `memes` block in `config/defaults.json`, overridable in `video.json`:
  - `density`: light, medium or heavy. Default medium.
  - `media`: clips, sounds or both. Default both.
  - `bans`: a list.
  - `maxBelowVoiceDb`: 6.
  - `soundMaxSec`: 2.
  - `vault`: default `~/MemeVault`.
  - `taste.md` and its onboarding questions go away. The editor question no longer matters, since the output is always Resolve.
- **The vault.** Stays at `~/MemeVault` (or the `MEME_VAULT` env value), shared across videos. Format unchanged.
- **Per-video files** under `<output>/memes/`, where `<output>` is `~/Movies/yt/<slug>`:
  - `proposal.json`: the suggestions. It carries the cut list's stamp, like other derived files.
  - The processed clip and sound files.
  - `cut.memes.json`: the meme copy of the cut.
  - `index.html`: the review page.
  - `preview/`: the frames the page uses.
  - The meme preview video goes wherever `yt cut preview` puts a preview for that cut file.

### Arguments

`/yt:memes [--dry-run | --apply] [--density light|medium|heavy] [--media clips|sounds|both]`

- `--density` and `--media` override the config for this run only.
- `--dry-run` and `--apply` together is an error.
- An unknown option: say which, list the valid ones, stop.

### Suggest (all modes)

1. Run in a video folder with `cut.json`. Read it the way `readCut` does, so every beat has its timeline start and its voice line.
2. Choose which beats want a meme, following density and bans. A reaction after a line, a fail or a twist fits. A beat that carries the proof of the build gets no meme on its key moment.
   - Candidate memes come from the vault index first, then `meme-list.md`, then memory labelled "unverified" with a search query (as today).
   - No repeats in one video.
3. Search, as today. Clips use yt-dlp search with the title-word filter. Sounds use myinstants, then a YouTube fallback.
   - Vault hits skip search.
   - The no-retry rule stays: one switch to the next method, a second failure drops that meme and says so.
   - A YouTube block stops the run.
4. Write `proposal.json`. For each meme:
   - Number, kind (clip or sound) and name.
   - The beat it reacts to: label and timeline time.
   - Where it goes:
     - A clip goes in as a new beat after that beat.
     - A sound goes in at a timeline time, by default right after the voice line ends.
   - Why it fits, in one line.
   - Source title, URL and duration.
   - Up to 2 runner-ups.

### `--dry-run`

Stop after step 4 of Suggest; don't write files beyond `proposal.json`. Search runs, so every line shows a real source. The chat report has one line per meme: timeline time, the beat label, the meme, clip or sound, and why. It also lists any memes that were dropped and why. Nothing is downloaded or rendered.

### Default (preview)

1. Suggest.
2. Fetch and process the top pick for each meme into `<output>/memes/`.
   - Clip processing is as today: re-encode, keep the frame rate, two-pass loudnorm.
   - Sounds get silence trim, a short fade, and are cut to `soundMaxSec`.
   - New approved memes go into the vault as today.
3. Write `cut.memes.json`: a copy of `cut.json` with each clip meme as a beat and each sound meme as an sfx cue, both tagged with the vault id (see the cut list below).
4. Run `yt cut preview cut.memes.json`.
5. Write `index.html`. For each meme:
   - Its number, the beat label and its timeline time in the meme cut.
   - The meme name, why it fits and the source link.
   - A short clip of the meme preview video around it, so the owner sees and hears it in context.
   - The runner-ups' frames.
   - A strike box and a swap choice. The page builds a short text the owner pastes back ("strike 2, 5; swap 3 to runner-up 1").
6. Report in chat: the page path, the meme count by kind, the timeline length change, anything dropped, and a one-line copyright reminder (sources are copyrighted; Content ID can claim a monetised video).

**Owner edits.** If the owner pastes strikes or swaps, update `proposal.json` and run the default again. Only changed memes are fetched again.

### `--apply`

1. Take the current `proposal.json` if its cut stamp matches `cut.json`. Otherwise run Suggest, fetch and process first.
2. Send the memes to the video's one editor agent, `editor-<slug>`, resumed by message.
   - The editor writes them into `cut.json` exactly as `cut.memes.json` has them.
   - The editor is the only writer of `cut.json`.
3. Run the rest of a normal round (commands/build.md): the critic reads cold, then `yt build --resolve`.
4. Record the owner's `--apply` in the scratchpad Decisions list.
5. Report as a build round does:
   - Each meme by its new timeline time.
   - The gate result.
   - The timeline name, and whether Resolve has it.

### The cut list

- **New optional beat field `meme`: a vault id.** A beat with `meme` is a footage beat whose `src` is a media key pointing into `<output>/memes/`. Rules:
  - Lint fails a `meme` beat whose id is not in the vault, or whose file is missing.
  - `honesty` skips it: no `evidence` needed, because it is not a claim about the build.
  - `footage-dates` skips its media.
  - `verify` doesn't apply.
  - It counts as a reaction for the story checks. Whether it counts toward artifact share or a kind of its own is the builder's call; it must not count as artifact.
- **New optional sfx field `meme`: a vault id.**
  - With `meme`, `file` is a name in `<output>/memes/` instead of the library, and provenance comes from the vault instead of `assets/sfx/SOURCES.md`.
  - Its ceiling is `memes.maxBelowVoiceDb` (6) under the voice peak, instead of `audio.sfx.maxBelowVoiceDb` (12).
  - Library cues are unchanged.
- **Clip meme audio** obeys the same 6 dB ceiling against the voice peak, in the preview and in Resolve.
- **With no recorded voice yet,** there is nothing to measure against. Levels stay as processed, and the preview says so, as it does for library cues today.

### Resolve

- **sfx cues reach the FCPXML.** Every cue, library and meme, becomes a connected clip on its own audio lane, hung on the spine clip at its start frame the way voice pieces are, with role effects.
  - This closes today's gap: "the cues are in the preview mix, not yet in the FCPXML".
  - Each cue's level in Resolve matches the preview mix within 1 dB. That includes the turn-down the voice ceiling applied and the tail fade.
  - Pitch is not carried to Resolve. The preview may keep it; a pitched cue is named in the build output.
  - The FCPXML still passes the DTD check.
- **Clip memes** reach Resolve as normal beats, audio included. `fcpxml.mjs` keeps beat audio unless `mute` is set.

### Checks and guards

- **Guard hook.** Any `yt meme` call that downloads or runs ffmpeg is a heavy command, blocked while OBS records. `--dry-run` is allowed.
- **Doctor.** `yt doctor` checks python3 3.11 or newer and deno. yt-dlp and ffmpeg are already checked.
- **Tests.** The Python tests run from `node --test`, through one Node test file that runs `python3 -m unittest` in `tools/meme/`. New Node code gets Node tests. `skills.test.mjs` must pass for `commands/memes.md`.
- **Text rules.** No em-dashes, no banned words, no runtime name in any committed file. Moved files are scanned too.

### Docs and rules

- New `docs/how-to/add-memes.md`.
- `docs/reference/cut-list.md`: the `meme` fields.
- `docs/how-to/add-sound-cues.md`:
  - meme cues and the 6 dB rule.
  - Remove "not yet in the FCPXML".
- `AGENTS.md`, "Look and sound": one sentence. Memes come from the owner's vault with their source recorded, sit at least 6 dB under the voice, and sound memes are short.
- `commands/paper-edit.md` step 5: offer `/yt:memes`. `--apply` is the owner's yes.
- `agents/editor.md`: one line on placing memes from `cut.memes.json` exactly as given.

### Retiring the old tool

Once the yt version passes its tests and one default run on the sample video:
- Delete the old plugin folder (`<user skills folder>/meme`).
- The vault stays.
- The old spec stays in the memes folder as history.

## Calls made after the builder review (owner to check)

1. **Inserted beats renumber what points at beats.** One function inserts clip meme beats, and it also:
   - shifts every beat number that comes after: music `from` and `to`, `motion.json` shot `beat`, and any other beat-number field the cut reader knows;
   - shifts every timeline-time field after the insert point: sfx `at`.
   
   `cut.memes.json` gets a matching `motion.memes.json`, so the preview stays right. `--apply` gives the editor both files. The editor is already allowed to change `motion.json`. `voiceAt` is relative to its beat and does not move. Decisions are labels, not numbers.
2. **Clip meme loudness is set at build time, not baked in.** The processed clip keeps its loudnorm level. The preview mix and the FCPXML (a volume adjust on that beat's clip) turn it down to 6 dB under the voice peak. This is the same idea as `limitCues` for sfx. A new voice take never means a new download. A clip whose frame rate differs from the timeline plays at its right length in both the preview and Resolve.
3. **When a check fails during `--apply`.**
   - A build failure is fixed like any round, cause first.
   - The critic's points about memes are reported, not acted on: the owner's `--apply` is the yes.
   - A meme that breaks a hard rule that can't be fixed is dropped and named in the report. For example, private text in its frames, or a level it can't meet.
   - The editor never drops a meme quietly.
4. **Story checks.** Meme beats count toward runtime and pacing, because they are on the timeline. They get no `shows`, so they never count toward artifact share. A test proves that adding meme beats to the sample doesn't change any check except the runtime-based ones.
5. **`--dry-run` times are the current cut's times.** They point at frames the owner can check now in the Resolve timeline. The report ends with one line saying how much longer the cut would get with the clip memes in. The preview page and the `--apply` report use the meme cut's times, because that cut exists by then. (The owner asked for a recommendation; this is it.)

## Left to the builder

- Python or Node for each new piece: the cut reader, the proposal writer and the page. Python is fine where the old scripts already do the work.
- Exact `proposal.json` and page layout, within the content listed above.
- How the story checks count a meme beat, within the rule above.
- The FCPXML lane number and how the level is written.
- How the strike/swap text is parsed.
- Which old scripts change or go: `export.py`'s numbered files and `beats.csv` are no longer needed.

## Done means

On the sample video folder (`~/Movies/yt/sample` and its video folder):
- `--dry-run` lists memes by timeline time.
- The default run renders a meme preview video and a page, and leaves `cut.json` untouched.
- `--apply` puts every meme into `cut.json` through the editor.
- `yt build --resolve` passes, and Resolve gets a timeline where each meme sits at the time the preview showed, at the right level.

The owner then runs it on a real video.
