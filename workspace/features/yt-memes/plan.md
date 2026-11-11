# Memes as a yt stage: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/yt:memes` reads the current cut, suggests memes, and shows them three ways: a preview video with a review page (default), a chat list (`--dry-run`), or straight into `cut.json` through the editor (`--apply`). Clip and sound memes both land in Resolve at the previewed time and level.

**Architecture:** The tested Python meme scripts move into `tools/meme/py/`. A Node entry, `tools/meme/meme.mjs`, is registered as `yt meme`. It owns the cut-facing work: beats, proposal, insert, page and apply. It shells out to Python for search, fetch, process and the vault. The cut list gains an optional `meme` field on beats and on sfx cues. The sfx cues get per-cue ceilings and are rendered as files, so the preview and the FCPXML use the same audio. The command file `commands/memes.md` drives the model's part: picking beats and memes, and writing the proposal.

**Tech Stack:** Node 22.12 or newer with `node --test` and ajv (already a dependency). Python 3.11 standard library with unittest. ffmpeg 8.1. yt-dlp with deno.

**Spec:** `workspace/features/yt-memes/spec.md` (approved, `fd7388e`). Read it before any task.

## Global Constraints

- **Banned word.** The runtime's name (assembled in `tools/core/lib/foundation.mjs` as `runtimeName()`) and its instructions filename never appear in any committed file or commit message. Write `<user skills folder>` where a path would need it.
- **No em-dashes** in any committed text. `tools/core/lib/text-rules.mjs` `findEmDashes` and `findBannedWord` are the checks.
- **Meme loudness:** every meme, clip or sound, peaks at least `memes.maxBelowVoiceDb` = 6 dB under the voice's peak. Library cues keep `audio.sfx.maxBelowVoiceDb` = 12.
- **Meme sounds** are at most `memes.soundMaxSec` = 2 s long.
- **Config defaults:** `memes: { density: "medium", media: "both", bans: [], maxBelowVoiceDb: 6, soundMaxSec: 2, vault: "~/MemeVault" }` in `config/defaults.json`. `video.json` can override them. `MEME_VAULT` in the environment beats `memes.vault`.
- **Outputs** go under `<output>/memes/`, where `<output>` is `config.paths.output` (`~/Movies/yt/<slug>`).
- **Writes to `cut.json`.** Default and `--dry-run` never write `cut.json` or touch Resolve. Only the editor agent writes `cut.json` and `motion.json`.
- **`--apply` is the owner's yes** for every suggested meme. A meme is dropped only for a hard rule that can't be met, and is always named in the report.
- **Times.** Times shown to the owner are timeline times. `--dry-run` shows current-cut times plus one line for the length change. The page and `--apply` show meme-cut times.
- **Guard hook.** Any `yt meme` call that downloads or runs ffmpeg (`get`, `page`, `apply`) is a heavy command.
- **Tests.** Python tests stay runnable with `python3 -m unittest discover -s tools/meme/py/tests -t tools/meme/py`. They run inside `npm test` through one Node test.
- **Commits.** Ask the owner before every commit. The commit steps below assume a yes.

## Review Focus

1. **Voice after inserted beats.** After clip meme beats are inserted, every voice piece still plays on its own line in the preview and in the FCPXML. No line lands on a meme beat. (Task 7, test `voice pieces keep their beats after inserts`.)
2. **No recorded voice yet.** Meme ceilings are skipped with one note, not an error, in the preview and the timeline build. (Task 5, test `no voice: meme levels as processed, one note`.)
3. **A stale proposal.** A proposal whose cut stamp doesn't match `cut.json` is refused by `get`, `cut` and `page` with a message naming `/yt:memes` again. `--apply` re-suggests instead of applying a stale one. (Task 3, test `stale proposal is refused`.)
4. **Missing files at build.** A meme file deleted from `<output>/memes/` after `--apply` makes `yt cut lint` name the beat or cue and its timeline time, not crash in the preview. (Task 4, test `missing meme file is a lint problem`.)
5. **Several memes after one beat, or a meme after the last beat.** Clip memes after the same beat keep proposal order. A sound meme after the last line stays inside the cut. (Task 7, tests `two clips after one beat keep order` and `sound after the last line stays in the cut`.)

---

### Task 1: Move the Python meme code into the repo

**Files:**
- Create: `tools/meme/py/{common,search,fetch,process,vault}.py`, copied from `<user skills folder>/meme/scripts/`.
- Create: `tools/meme/py/tests/` (all tests and `fixtures/` except `test_export.py` and `test_docs.py`).
- Create: `tools/meme/meme-list.md`, copied from `references/meme-list.md`.
- Create: `tools/meme/test/python.test.mjs`.
- Modify: `tools/meme/py/process.py`, the `sound` subcommand.

**Interfaces:**
- Produces: `python3 -I tools/meme/py/<script>.py ...` with the same CLIs as today, plus `process.py sound ... --max-sec <float>`.

- [ ] **Step 1: Copy the files.** Leave out `export.py`, `test_export.py`, `test_docs.py`, `taste.md`, `SKILL.md`, `__pycache__` and the plugin manifest. Fix test imports that point at `scripts/` so they point at `tools/meme/py/`.
- [ ] **Step 2: Write the failing Python test.** In `tests/test_process.py`, add `test_sound_max_sec_trims`: a 4 s sine processed with `max_sec=2.0` has a duration ≤ 2.0 s, measured with ffprobe and allowing 0.05 s.
- [ ] **Step 3: Run it.** `python3 -m unittest discover -s tools/meme/py/tests -t tools/meme/py`. Expected: the new test fails, and every other test passes (live tests skipped).
- [ ] **Step 4: Implement.** Add `max_sec: float | None = None` to `process_sound` and `--max-sec` to the `sound` parser. Trim after the silence trim and before the fade, so the fade lands on the new end.
- [ ] **Step 5: Write `tools/meme/test/python.test.mjs`.** It holds two tests:
  - `python meme tests pass`: run the discover command and assert exit 0. Skip with a message when `python3 --version` is under 3.11.
  - `meme files carry no banned word or em-dash`: run `findBannedWord` and `findEmDashes` over every file under `tools/meme/` except `py/tests/fixtures/`.
- [ ] **Step 6: Run.** `node --test tools/meme/test/python.test.mjs`. Expected: PASS.
- [ ] **Step 7: Commit.** `git add tools/meme && git commit -m "Meme tool: move the Python search, fetch, process and vault code into the repo"`

### Task 2: `yt meme` entry, config, doctor and guard

**Files:**
- Create: `tools/meme/meme.mjs`, `tools/meme/lib/py.mjs`, `tools/meme/test/meme-cli.test.mjs`.
- Modify: `tools/yt/lib/dispatch.mjs` (add `meme: 'meme/meme.mjs'`), `tools/yt/test/dispatch.test.mjs`.
- Modify: `config/defaults.json` (the `memes` block, and three patterns in `guard.heavyCommands`), `schema/video.schema.json` (the `memes` object, `additionalProperties: false`).
- Modify: `tools/doctor/lib/checks.mjs` and `tools/doctor/doctor.mjs` (python3 3.11 or newer, deno on PATH), with a test in `tools/doctor/test/`.

**Interfaces:**
- Produces: `pyArgs(sub: string, args: string[], { config }) -> { cmd: 'python3', argv: string[], env: object }` in `lib/py.mjs`. It maps `search|fetch|process|vault` to `py/<script>.py`, adds `-I`, and sets `MEME_VAULT` from `memes.vault` (with `~` expanded) unless the env already has it.
- Produces: `memeSettings(config) -> { density, media, bans, maxBelowVoiceDb, soundMaxSec, vault }`, exported from `lib/py.mjs`.
- Produces: `meme.mjs` subcommands. `search|fetch|process|vault` pass through to Python. Later tasks add `beats|check|list|edit|get|cut|page|apply`. An unknown subcommand prints the usage line and exits 2.

- [ ] **Step 1: Write the failing tests.**
  - `pyArgs maps vault find to vault.py with -I`.
  - `MEME_VAULT from config unless set`.
  - `unknown subcommand exits 2 with usage`, by spawning `node tools/meme/meme.mjs nope`.
  - `dispatch resolves meme`.
  - `config memes block validates and has the spec defaults`: assert the exact values from Global Constraints.
  - `heavyCommands match yt meme get, page and apply but not beats or list`: use `matchesAny` from `hooks/lib/decide.mjs`, or the same regex test the hooks use.
  - `doctor: python under 3.11 fails with the brew fix`.
- [ ] **Step 2: Run them.** `node --test tools/meme/test tools/yt/test/dispatch.test.mjs tools/doctor/test`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Write the code and config above. The guard pattern is `\byt\s+meme\s+(?:get|page|apply)\b`.
- [ ] **Step 4: Run.** Run the same command, then `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "yt meme: the entry, the memes config, doctor checks and the guard"`

### Task 3: Beats, the proposal and the dry-run list

**Files:**
- Create: `tools/meme/lib/beats.mjs`, `tools/meme/lib/proposal.mjs`, `schema/meme-proposal.schema.json`, and `tools/meme/test/{beats,proposal}.test.mjs`.
- Modify: `tools/meme/meme.mjs` (`beats`, `check`, `list`, `edit`).

**Interfaces:**
- Consumes: `readCut` (`tools/roughcut/lib/cut.mjs`), `timelineStarts` (`tools/roughcut/lib/timeline.mjs`), `cutStampOf` (`tools/roughcut/lib/stamp.mjs`), `validate` (`tools/core/lib/validate.mjs`), `fmtTimeline`.
- Produces: `memeBeats(raw, read, { config }) -> [{ n, label, start, end, voice, voiceEnd, shows, peak, evidence, meme }]`.
  - Times are timeline seconds.
  - `voiceEnd` is `start + voiceAt + spoken length`. Spoken length comes from the voice plan pieces when the voice is timed, else from word count at `config.preview.voice.wpm`. It is null for an unvoiced beat.
- Produces the proposal shape (`<output>/memes/proposal.json`):

  ```json
  { "cutStamp": "<cutStampOf>", "memes": [ { "n": 1, "kind": "clip|sound", "name": "galaxy brain", "id": "galaxy-brain",
      "after": 4, "at": null, "why": "...", "pick": 0,
      "candidates": [ { "title": "...", "url": "...", "durSec": 3.2, "source": "youtube|myinstants" } ],
      "file": null, "raw": null, "section": null, "durSec": null, "struck": false, "vaultId": null } ] }
  ```

  - `after` is the beat number the meme follows, in the current cut.
  - For a sound, `at` is a current-cut timeline time. When `at` is null, it defaults to the `voiceEnd` of beat `after`.
  - `pick` is the index of the chosen candidate.
  - `file`, `raw`, `section`, `durSec` and `vaultId` are filled by later tasks.
- Produces: `readProposal(file, { raw, root }) -> { proposal, stale: boolean }`, `checkProposal(p) -> string[]`, `listLines(p, beats) -> string[]`, and `applyEdit(p, text) -> { proposal, problems }`.

- [ ] **Step 1: Write the failing tests.**
  - `memeBeats gives timeline starts and voice ends`: on `sample/cut.json`, beat 1 starts at 0, and every `end` equals the next beat's `start`.
  - `checkProposal refuses a clip with at, a sound past the cut end, a pick out of range, a duplicate id`.
  - `stale proposal is refused`: change one beat's `dur`, and `readProposal().stale` is true. (Review Focus 3.)
  - `listLines`: one line per non-struck meme, `0:42.1 beat 5 "label": galaxy brain (clip), why`. The last line is `With the clip memes in, the cut gets 6.4 s longer.`, the sum of picked clip candidates' `durSec`.
  - `applyEdit parses "strike 2, 5; swap 3 to 1"`: memes 2 and 5 struck, meme 3 `pick` 1. An unknown number becomes a problem, not a throw.
- [ ] **Step 2: Run them.** `node --test tools/meme/test`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  - The CLI subcommands:
    - `yt meme beats [cut.json]` prints `memeBeats` as JSON.
    - `yt meme check` validates against the schema and `checkProposal`, prints problems and exits 1 on any.
    - `yt meme list` prints `listLines`.
    - `yt meme edit "<text>"` writes the edited proposal.
  - Every command reads `<output>/memes/proposal.json`.
  - `check` writes `cutStamp` when it is missing.
- [ ] **Step 4: Run.** `node --test tools/meme/test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "yt meme: beats with timeline times, the proposal, the dry-run list and strike/swap edits"`

### Task 4: The cut list accepts memes

**Files:**
- Modify:
  - `schema/cut.schema.json`: a beat `meme` field and an sfx item `meme` field, both `{ "type": "string", "pattern": "^[a-z0-9][a-z0-9-]*$" }`.
  - `tools/audio/lib/sfx.mjs` `readSfx`.
  - `tools/roughcut/lib/cut.mjs`: pass `memeDir`.
  - `tools/roughcut/lib/honesty.mjs`, `tools/roughcut/lib/footage-dates.mjs`, `tools/roughcut/lib/story.mjs`.
  - `tools/roughcut/lib/lint.mjs`: the vault and file checks.
- Create: `tools/meme/lib/vault.mjs`, which reads `vault.jsonl`.
- Tests: `tools/audio/test/sfx.test.mjs`, `tools/roughcut/test/{lint,footage-dates,story}.test.mjs`, a new `tools/roughcut/test/honesty.test.mjs` if there is none, and `tools/meme/test/vault.test.mjs`.

**Interfaces:**
- Produces: `memeDir(config) -> string` = `path.join(config.paths.output, 'memes')`, exported from `tools/meme/lib/vault.mjs`.
- Produces: `vaultIds(vaultPath) -> Set<string>`, which reads `vault.jsonl`. A missing file gives an empty set.
- Changes: `readSfx(list, { ..., memeDir })` returns `{ at, file, gain, pitch, meme }`. A cue with `meme` resolves `file` in `memeDir`, and the library check is skipped for it.
- Changes: in `lint(raw, { config, vault })`, `vault` is a `Set` of ids and defaults to `vaultIds(memeSettings(config).vault)`.

- [ ] **Step 1: Write the failing tests.**
  - `readSfx: a meme cue resolves in memeDir and skips the library`.
  - `readSfx: a library cue is unchanged`.
  - `honesty skips meme beats`: no "needs evidence" for a beat with `meme`.
  - `footage dates skip meme beats`: a meme beat with an odd-dated file gives no problem.
  - `story: meme beats are not counted as untagged`: the untagged warning counts only non-meme beats.
  - `lint: a meme beat whose id is not in the vault is a problem naming the beat and its timeline time`.
  - `missing meme file is a lint problem` (Review Focus 4), for both a beat and a cue.
- [ ] **Step 2: Run them.** `node --test tools/audio/test tools/roughcut/test tools/meme/test`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** In honesty, footage dates and the story untagged count, skip beats where `b.meme` is set. Lint reads the vault once per call.
- [ ] **Step 4: Run.** `npm test`. Expected: PASS, with no change in other tests.
- [ ] **Step 5: Commit.** `git commit -m "Cut list: meme beats and meme sound cues, skipped by honesty, dates and story, checked against the vault"`

### Task 5: Meme loudness in the preview

**Files:**
- Modify: `tools/audio/lib/sfx.mjs` (`limitCues`, `sfxBed`), `tools/roughcut/preview.mjs`.
- Create: `tools/roughcut/lib/meme-levels.mjs`.
- Tests: `tools/audio/test/sfx.test.mjs`, `tools/roughcut/test/preview-sfx.test.mjs`, and a new `tools/roughcut/test/meme-levels.test.mjs`.

**Interfaces:**
- Changes: `limitCues(placed, peaks, ceilingOf)`. `ceilingOf(cue) -> number | null` replaces the single ceiling. Library cues use `voicePeak - 12`, and meme cues use `voicePeak - memes.maxBelowVoiceDb`. The notes text is kept. Update every caller.
- Produces: `memeBeatGains(read, { config, voicePeak, peakOf }) -> { gains: { [beatIndex]: dB }, notes: string[] }`, in `meme-levels.mjs`.
  - It gives a gain only for clip beats whose raw beat has `meme`.
  - The gain is `min(0, voicePeak - maxBelowVoiceDb - peakOf(file))`.
  - With `voicePeak` not finite, it returns no gains and one note: `no voice to compare the memes with: their levels are as processed, not checked`.
- Changes: `preview.mjs` applies `gains[i]` as `volume=<dB>dB` on that beat's segment audio. The segment cache key includes the gain.

- [ ] **Step 1: Write the failing tests.**
  - `limitCues: a meme cue at -2 dB with voice peak -1 is turned down to -7`.
  - `limitCues: a library cue keeps the 12 dB ceiling`.
  - `memeBeatGains: clip peak -1, voice peak -3 gives -8 dB`.
  - `no voice: meme levels as processed, one note` (Review Focus 2).
  - `preview segment key changes with the meme gain`.
- [ ] **Step 2: Run them.** `node --test tools/audio/test tools/roughcut/test/meme-levels.test.mjs tools/roughcut/test/preview-sfx.test.mjs`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Write the changes above. The voice peak comes from `peakDb(voiceFile)`, measured once per preview.
- [ ] **Step 4: Run.** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Meme loudness: a 6 dB ceiling under the voice for meme cues and meme clip beats in the preview"`

### Task 6: Sound cues and meme levels in the FCPXML

**Files:**
- Modify:
  - `tools/audio/lib/sfx.mjs`: split the per-cue chain out of `sfxFilter`, and add `renderCueFiles`.
  - `tools/roughcut/lib/fcpxml.mjs`: a `cues` parameter and `beatGains`.
  - `tools/roughcut/build-timeline.mjs`.
- Modify: `docs/how-to/add-sound-cues.md`: delete the "not yet in the FCPXML" line, and add meme cues with their 6 dB rule.
- Tests: `tools/roughcut/test/fcpxml.test.mjs`, `tools/audio/test/sfx.test.mjs`.

**Interfaces:**
- Produces: `cueChain(cue, inputIndex, { tailMs }) -> string`, the ffmpeg chain for one cue without `adelay`. `sfxFilter` uses it, so the preview is unchanged.
- Produces: `renderCueFiles(cues, files, { tailMs, outDir }) -> [{ ...cue, file: absWav, durSec }]`.
  - It writes one 48 kHz stereo wav per cue, named by a hash of the cue and the source file's mtime. Trim, tail fade, pitch and gain are baked in, from the same limited cues the preview used.
  - It reuses existing files.
- Changes: `buildFcpxml(cut, probes, bed, overlay, voice, extras = { cues: [], beatGains: {} })`.
  - Each cue `{ file, startFrame, durFrames, name }` becomes an asset plus a connected `asset-clip` on `lane="-3"` with `audioRole="effects"`. It hangs on the spine element containing `startFrame`, before markers, like `voiceLines`.
  - `beatGains[i]` writes `<adjust-volume amount="<dB>dB"/>` on that beat's clip.
  - A cue past the end goes into `problems`, the way voice pieces do.
- Changes: `build-timeline.mjs` places the cues at whole-frame timeline starts. It limits them with the same `ceilingOf` and voice peak as the preview, renders them with `renderCueFiles` into `<output>/build/cues/`, computes `memeBeatGains`, and passes both.

- [ ] **Step 1: Write the failing tests.**
  - `fcpxml: two cues become lane -3 connected clips at their frames, inside the right spine element, before the marker`.
  - `fcpxml: a meme beat gets adjust-volume`.
  - `fcpxml with cues passes the DTD check`: use the existing validate helper the fcpxml tests use.
  - `sfxFilter output unchanged after the cueChain split`: compare with a fixed string recorded before the change.
  - `renderCueFiles: rendered cue peak equals the preview's limited level within 1 dB`, with real ffmpeg on a generated tone.
- [ ] **Step 2: Run them.** `node --test tools/roughcut/test/fcpxml.test.mjs tools/audio/test`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Write the changes above.
- [ ] **Step 4: Run.** `npm test`. Then `cd sample && yt cut timeline`, which must still pass with the sample's cues, if it has any. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "FCPXML: sound cues on their own audio lane at the preview's levels, and the meme clip gain"`

### Task 7: Insert memes into a copy of the cut

**Files:**
- Create: `tools/meme/lib/insert.mjs`, `tools/meme/test/insert.test.mjs`.
- Modify: `tools/meme/meme.mjs` (`cut`).

**Interfaces:**
- Consumes: the proposal (Task 3), `memeDir` (Task 4), `parseTime` and `fmtTimeline`.
- Produces: `insertMemes(raw, motion, proposal, { memeDir }) -> { cut, motion, map }`. Only memes that are not struck and have a `file` are inserted.
  - **A clip** becomes a beat placed after beat `after`:

    ```json
    { "label": "meme: <name>", "src": "meme-<id>", "in": 0, "dur": <durSec>, "meme": "<id>" }
    ```

    `media["meme-<id>"]` is the absolute file path. Clips after the same beat keep proposal order.
  - **Beat numbers shift by the number of clips inserted before them:**
    - `music[].from` and `music[].to`;
    - numeric `motion.shots[].beat` (a label stays as it is).
  - **Timeline times after an insert point** shift by the inserted seconds: `sfx[].at`.
  - **A sound** becomes `{ "at": <time>, "file": "<basename>", "meme": "<id>", "gain": 0 }`, with its time moved into the new timeline.
  - `map` gives each meme's number its new timeline time, for the page and the report.
- Produces: `yt meme cut` writes `<output>/memes/cut.memes.json` and `<output>/memes/motion.json`. The motion list goes next to the cut copy, because `shot-beats.mjs` looks there first.

- [ ] **Step 1: Write the failing tests.**
  - `a clip after beat 2 renumbers music and numeric motion beats and shifts later sfx`.
  - `two clips after one beat keep order` (Review Focus 5).
  - `sound after the last line stays in the cut` (Review Focus 5).
  - `struck and unfetched memes are left out`.
  - `voice pieces keep their beats after inserts` (Review Focus 1): on `sample/` with a fixture timing, `voicePieces` before and after give the same lines on the same original beats, each beat index shifted by the inserts.
  - `the result passes lint with a vault set holding the ids`.
- [ ] **Step 2: Run them.** `node --test tools/meme/test/insert.test.mjs`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Write `insertMemes` as a pure function, and have the CLI write the two files.
- [ ] **Step 4: Run.** `node --test tools/meme/test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "yt meme cut: a copy of the cut with the memes in, beat references and later times moved with it"`

### Task 8: Fetch and process the picks

**Files:**
- Create: `tools/meme/lib/get.mjs`, `tools/meme/test/get.test.mjs`.
- Modify: `tools/meme/meme.mjs` (`get`).

**Interfaces:**
- Consumes: `pyArgs` (Task 2), the proposal (Task 3), `memeSettings`.
- Produces: `getMemes(proposal, { memeDir, settings, run }) -> { proposal, dropped: [{ n, name, why }] }`.
  - `run(sub, args) -> { status, stdout, stderr }` is injected, so tests can fake it.
  - **A clip:** `fetch clip <url>`, then `process clip <raw> <memeDir>/<id>.mp4`.
  - **A sound:** `fetch sound <url>`, then `process sound <raw> <memeDir>/<id>.wav --max-sec <soundMaxSec>`.
  - On success it fills `file`, `raw`, `section` and `durSec` (ffprobe through `fileSeconds`).
  - **No-retry chain:** a failed candidate moves `pick` to the next candidate once. A second failure drops the meme with the reason.
  - **Exit code 3** from Python (YouTube blocked) stops everything and throws `YouTubeBlocked`.
  - It skips memes whose `file` exists and whose `pick` and `url` are unchanged.
- Produces: `yt meme get` refuses a stale proposal and writes the proposal back.

- [ ] **Step 1: Write the failing tests**, all with a fake `run`:
  - `get fills file and durSec for a clip and a sound`;
  - `a failed first candidate switches once to the next`;
  - `a second failure drops with the reason`;
  - `exit 3 stops the run`;
  - `unchanged memes are not fetched again`.
- [ ] **Step 2: Run them.** `node --test tools/meme/test/get.test.mjs`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `node --test tools/meme/test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "yt meme get: fetch and process each pick into the video's meme folder, one switch then drop"`

### Task 9: The review page

**Files:**
- Create: `tools/meme/lib/page.mjs`, `tools/meme/test/page.test.mjs`.
- Modify: `tools/meme/meme.mjs` (`page`).

**Interfaces:**
- Consumes: the proposal, `map` from `insertMemes` (Task 7), and the meme preview at `<output>/preview/cut.memes.mp4`.
- Produces: `pageHtml(proposal, map, { clips, beats }) -> string`. It is a self-contained page that needs no server: inline CSS and a small inline script.
  - **One row per non-struck meme:**
    - number, beat label, meme-cut time, name, why;
    - the source link;
    - a `<video controls>` of `clips[n]`;
    - runner-ups: YouTube `https://i.ytimg.com/vi/<id>/hqdefault.jpg` thumbnails for clips, `<audio>` with the candidate URL for sounds;
    - a strike checkbox and a swap select.
  - **A "Copy edits" button** builds text in the `applyEdit` grammar (`strike 2, 5; swap 3 to 1`).
- Produces: `yt meme page`:
  - refuses when the meme preview is missing or its stamp isn't `cut.memes.json`'s;
  - cuts `clips[n]` (2 s before to 2 s after each meme, from the meme preview) into `<output>/memes/page/NN.mp4`;
  - writes `<output>/memes/index.html`;
  - prints its path.

- [ ] **Step 1: Write the failing tests.**
  - `page lists each meme with its meme-cut time and leaves out struck ones`.
  - `copy text matches the applyEdit grammar`: extract the script's builder and feed it to `applyEdit`.
  - `page refuses a missing or stale meme preview`.
  - `page has no em-dash and no banned word`.
- [ ] **Step 2: Run them.** `node --test tools/meme/test/page.test.mjs`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `node --test tools/meme/test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "yt meme page: one page to see each meme in context and strike or swap it"`

### Task 10: Apply

**Files:**
- Create: `tools/meme/lib/apply.mjs`, `tools/meme/test/apply.test.mjs`.
- Modify: `tools/meme/meme.mjs` (`apply`).

**Interfaces:**
- Consumes: `getMemes`, `insertMemes`, `pyArgs` (for `vault add` and `vault used`).
- Produces: `applyMemes(proposal, raw, motion, { memeDir, run, slug }) -> { cut, motion, ids, dropped }`.
  - For each meme with a `file`, it runs `vault add --entry <json> --file <raw> [--section]`. The entry is `name`, `aliases: []`, `kind`, `source_url`, `source_query: name`, `situations: [the beat's voice line]`, `emotions: []`, `tags: []`.
  - It sets `vaultId` from the returned id (variants like `-2` included), then rebuilds the cut copy with `insertMemes`, so `meme` fields hold the real ids.
  - It runs `vault used <id> --video <slug>`.
- Produces: `yt meme apply`:
  - writes `cut.memes.json` and `motion.json` in `<output>/memes/` with the real ids;
  - lints that cut with the vault;
  - prints the two paths for the editor, then each meme's new timeline time, then the dropped ones.

- [ ] **Step 1: Write the failing tests**, with a fake `run` and a temp vault:
  - `apply adds each meme to the vault and writes its real id into the cut`;
  - `a vault add failure drops that meme and names it`;
  - `the applied cut passes lint`.
- [ ] **Step 2: Run them.** `node --test tools/meme/test/apply.test.mjs`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "yt meme apply: store each meme in the vault and write the cut copy the editor places"`

### Task 11: The command, rules and docs

**Files:**
- Create: `commands/memes.md`, `docs/how-to/add-memes.md`.
- Modify: `commands/paper-edit.md` step 5, `agents/editor.md`, `AGENTS.md` ("Look and sound"), `docs/reference/cut-list.md`, and `tools/yt/test/skills.test.mjs` (add `memes` to the stage commands that must exist).

**Interfaces:**
- Produces: `commands/memes.md` frontmatter:
  - `name: memes`
  - `description: ...`, saying it runs in a video folder
  - `argument-hint: "[--dry-run | --apply] [--density light|medium|heavy] [--media clips|sounds|both]"`
  - `disable-model-invocation: true`
- Body: the flow from the spec, in this order:
  1. Arguments, with the error for both flags and for an unknown option.
  2. Suggest, using `yt meme beats`, the vault index (`yt meme vault find` and `<vault>/index.md`), `tools/meme/meme-list.md` and `yt meme search clips|sounds`. Write `proposal.json`, then `yt meme check`.
  3. `--dry-run`: `yt meme list`, report, stop.
  4. Default: `yt meme get`, `yt meme cut`, `yt cut preview <output>/memes/cut.memes.json`, `yt meme page`. Report the page path, counts, length change, dropped memes and the copyright line. When the owner pastes edits: `yt meme edit "<text>"`, then run the default again.
  5. `--apply`: use the current proposal if fresh, else suggest and get first. Then `yt meme apply`, resume `editor-<slug>` with the two paths and the instruction to place them exactly, run the critic cold, run `yt build --resolve`, record the owner's `--apply` in the scratchpad Decisions list, and report by timeline time with the timeline name.
  6. The hard rules: no-retry, a YouTube block stops the run, no meme on the proof moment, density and bans, no repeats, unverified memes labelled.
- Rules text to add:
  - **AGENTS.md "Look and sound":** `Memes come from the owner's meme vault with their source recorded, peak at least 6 dB under the voice, and a meme sound lasts 2 s at most. They go in only through /yt:memes; --apply is the owner's yes for every suggested one. [yt cut lint, preview and timeline]`
  - **paper-edit step 5:** `Memes, only when the owner asks: offer /yt:memes on this cut. --dry-run lists them, the default shows them in a preview, --apply puts every suggested one in (that is the owner's yes).`
  - **agents/editor.md:** `When /yt:memes hands you a cut copy and its motion list, place them exactly as given: copy them over cut.json and motion.json and change nothing else in them.`

- [ ] **Step 1: Write the failing test.** Add `memes` to the stage list in `skills.test.mjs`, then run `node --test tools/yt/test/skills.test.mjs`. Expected: FAIL (`missing commands/memes.md`).
- [ ] **Step 2: Write the files.** Write the command, the docs and the rule lines above.
- [ ] **Step 3: Run.** `npm test`, then `git grep -i -E "$(node -e "import('./tools/core/lib/foundation.mjs').then(m=>console.log(m.runtimeName()))")" -- . ':!node_modules'`. Expected: PASS, and no hits.
- [ ] **Step 4: Commit.** `git commit -m "/yt:memes: the command, the meme rule in AGENTS.md, the editor and paper-edit lines, and the how-to"`

### Task 12: End-to-end on the sample, then retire the old tool

**Files:**
- Modify: `workspace/features/yt-memes/spec.md` only if the run shows a design gap (raise it with the owner first).

- [ ] **Step 1: Dry run.** In `sample/`, run `/yt:memes --dry-run`. Expected: memes listed with current-cut times and the length line. `cut.json` is unchanged (`git diff --quiet sample/cut.json`).
- [ ] **Step 2: Default run.** Run `/yt:memes`. Expected:
  - the meme preview mp4 and `index.html` exist;
  - `cut.json` is unchanged;
  - frames pulled at each meme's time show the meme;
  - the measured meme peaks are at least 6 dB under the voice, or the no-voice note is shown.
- [ ] **Step 3: Apply.** Run `/yt:memes --apply`. The editor places the copy, and `yt build --resolve` passes. Expected: the FCPXML has each meme beat and each meme cue at the time the page showed, and a cue lane.
- [ ] **Step 4: Restore the sample.** Put `sample/cut.json` and `sample/motion.json` back with `git checkout -- sample/cut.json sample/motion.json`, after the owner has seen the result.
- [ ] **Step 5: Retire the old tool.** Ask the owner, then delete `<user skills folder>/meme`. The vault stays.
- [ ] **Step 6: Report.** Tell the owner what ran, the gate result, the timeline name, and what is not done.
