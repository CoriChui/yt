# Check the cut

`yt build` runs the checks in a fixed order and stops at the first failure (the list is in [edit-a-video.md](edit-a-video.md)). Every check is also a command, `yt cut <step>`, so you can run one alone. This page says what each gate means and what to do when it fails.

Run them in a video folder. Reports name a beat as `beat 3 "label" at 0:07.5 (source A 1:27:51)`. The first time is the timeline. The checks that read footage do not run while OBS records.

## Before any render

`yt cut lint` checks the cut list against `schema/cut.schema.json` and the reader's own rules. It needs no footage. Fix everything it names first. Among its warnings: a media key shared by beats in different states, and a beat playing another shot's clip with no reuse mark (`docs/how-to/repoint-one-beat.md`).

`yt cut story` checks the shape of the story from the cut list alone: no footage, no ffmpeg. It exits 1 when a rule is an error. A cut list with no `shows` tags still runs, with every beat reported as `untagged`. The rules, with the setting that moves each one in `story.thresholds` (defaults in `config/defaults.json`, a `video.json` or the cut's own `story.thresholds` override them):

- `artifact-share`: the artifact is at least 30% of tagged runtime (warn below, error below 20%).
- `artifact-first` and `built-first`: the first artifact beat, and the first beat with `built: true`, start by 20 s (warn).
- `artifact-last`: one of the last two beats shows the artifact, or a card with `over: "artifact"` (warn).
- `goal-early`: a `goal` beat starts by 30 s (error if none, warn if late).
- `peaks`: at least 3 peaks of at least 2 kinds (warn).
- `status-line`: a voice of 5 words or fewer, or only sentences of 4 or fewer, and no peak (warn).
- `connectives`: because, but, so, then, which at least 15 per 1,000 spoken words (warn).
- `number-without-picture`: a number the voice says is not on screen (error).
- `plain-footage-narration`: footage over 6 s with a voice and no push-in, underline or `held` (warn).
- `shot-length`: the median shot over `shotMedianMaxSec`, or fewer than `shortShotMinPct` percent of shots under `shortShotSec` (2 s) (warn). Both numbers come from the video's pace (`pace` in `video.json`, set with `yt pace set`; the numbers for fast, medium and slow are under `story.paces.levels` in `config/defaults.json`, see `pick-the-pace.md`). A cut's own `story.thresholds` still win over the pace. With no pace picked the check warns once and uses medium. A shot is a beat of the cut list. The report always prints the median shot and the share under 2 s. The numbers are provisional: three reference videos in one niche had median shots of 1.2, 2.5 and 3.2 s.
- `explain-designed`: `explain` must be a graphic or footage with a highlight (error).
- `end-card`: trailing cards over 6 s in total without `over: "artifact"` (warn).
- `reading-time`: the words a beat puts on screen need longer than the beat is on screen (warn). Reading time is `readBaseSec` (2) plus one second per `readWordsPerSec` (3) words, defined once in `tools/core/lib/reading.mjs`. A graphic's words are the text its shots in `motion.json` draw; a footage beat's are its `held` label. `verify` text is proof for the OCR check, not reading, and the voice is never counted. Raise `readBaseSec` or lower `readWordsPerSec` for slower reading.
- By ear (`tools/core/lib/by-ear.mjs`): can a listener follow the voice with no picture? Heuristics for plain English, all warnings. The beats' voice lines are read as one track, so a sentence may run over several beats; a finding sits on the beat its sentence starts in.
  - `fragments`: more than `fragmentPctMax` (25) percent of sentences have no verb, once the cut has `fragmentMinSentences` (10). A verb is an auxiliary, a form of a common verb, a word after a subject pronoun, or a long word ending in -ed; one-word replies ("No.", "Who?") are not counted. The report prints the share.
  - `gapped-clause`: a clause that skips its verb, "and she, a drill".
  - `gag-list`: `gagSubjectsMin` (3) comma-joined clauses with different subjects in one sentence.
  - `bare-possessive`: a clause led by hers, yours, theirs, mine, ours or "his" before a verb, with no "her X" or "your X" in it or the sentence before.
  - `squeeze`: a reading over `audio.maxWpm` (180) words a minute, the same readings `yt audio script` flags too fast.
  - `shot-fit`: `fitRunBeats` (8) voiced beats in a row, each with a line of `fitWordsMax` (8) words or fewer, on shots within `fitSpreadSec` (0.5 s) of each other. The lines were cut to the shots; the line should set the shot length. `fitRunBeats: null` turns it off.
- `brief-template`: a spine section of `brief.md` (the question, the goal, the turn, the payoff, which is the Ending section) is missing, empty or still holds the template's own text (warn, never an error). The warning names each one. These are what a late change is checked against, so answer them before the cut grows. A video with no `brief.md` gets no warning (`tools/roughcut/lib/story-inputs.mjs`).

These numbers are provisional. They change when the channel's own retention data replaces them.

`yt cut coverage` checks that every decision in the Decisions list of `scratchpad.md` maps to a beat (`decisions` on the beat) or to an explicit entry in `cuts` with a reason. Each decision is one line, `- D1 (YYYY-MM-DD HH:MM): what was decided`. A list line in that section that starts like a decision (`- D2: no date`, `* D3 ...`, `- **D5** ...`) but is written another way is not read, so coverage names it by line number and fails, and `yt storyboard` notes it. Any other list line there, such as a dated glitch note, is not a decision and is skipped.

A decision that maps to no beat fails with a hint of where it may belong, read from its words: the scenes whose name or id it shares a word with ("Monday", "S02"), with their beat range, and the beats whose label it names by shot id or by a rare framing (`suggestBeats` in `tools/roughcut/lib/coverage.mjs`). A word that sits in more than half the scene names says nothing and is dropped. The hint only suggests: add the decision to the beats it really covers yourself, or to `cuts` with the reason.

## Numbers and names in the voice

`yt cut honesty` checks that every non-placeholder beat has `evidence`, that an illustration says "illustration" in its own heading or in the voice, and that every number and name in the voice is on screen. A number is on screen when it is in `numbersShown`, in `verify`, in the graphic's own text, or in the text OCR reads from the beat's frames.

Bare counts of things need no picture. The phrases in `story.numberAllow` are skipped. Each is a case-insensitive regular expression, and `{number}` stands for a numeral or a spoken number. The defaults cover rates ("sixty times a second", "twenty-four frames per second") and a number with a plural noun: "a hundred lines", "three agents", "40 files". Measurements are still checked: percentages, money, time spans and durations, multipliers ("three times faster"), scores, points, versions, and a number with no noun after it. The count pattern is a negative lookahead over those unit words. Add a unit to it to check more, or drop the entry to check every number. Add a phrase only for a rate or a count the viewer needs no picture for. The decision is [0004](../decisions/0004-bare-counts-need-no-picture.md).

## Against the footage

Timecodes worked out from logs can be wrong. A clip can name the text that must be on screen while it plays:

```json
{ "label": "Result", "src": "A", "in": "51:48", "dur": 6, "verify": "12 of 12", "search": 90 }
```

`yt cut verify` reads one frame a second from `search` seconds before the clip to `search` seconds after it, reads the text with on-device OCR, and says per clip:

- `ok`: every text is on screen at some point while the clip plays.
- `moved`: the text is there, but outside the clip. It prints a new `in`. `--write` puts those into the cut list. Run verify again after.
- `missing`: the text is nowhere in the searched footage. Widen `search`, pick text that is really on screen (a pasted prompt shows as a paste marker, not its text), or look for a frozen stretch.
- `unchecked`: the clip names no text.

It exits with 1 while any clip is `moved` or `missing`. Proof frames and `report.json` go to `<output>/verify/` (a proof frame only for a clip that names `verify` text), and read text is cached in `<output>/verify/ocr-cache.json`, so a second run only reads new windows. Each clip gets a key from its file (size, mtime), span, `verify` text and voice. A second run keeps the row and proof frame of every clip whose key is the same, and when no key changed and `report.json` is newer than the cut list it skips the step with one line (`nothing changed since the last pass, skipped`). `--write` and `--only` always run. Matching ignores case, spacing and line wraps. With two panes side by side, text from the other pane can land in the middle of a wrapped line, so pick text that sits on one line.

`yt cut verify --sweep` reads whole recordings for leak words (`privacy.leakWordsFile` in `video.json`, a file outside the repo) and for frozen or choppy stretches. It writes `<output>/verify/safe-ranges.json`, and `yt cut lint` then warns about every beat that crosses an unsafe span. A frame the OCR could not read counts as unsafe ("text not read") and is read again on the next run. The sweep is slow and refuses while OBS records.

## The QA gate

`yt cut qa` reads the shot plans in `<output>/focus` and the preview from `yt cut preview --focus`, and writes `<output>/qa/<cut name>-qa.html` and `.json`: a card per flag with the beat, the timeline time, the rule, a still and the evidence. The same inputs give the same flags. It exits with 1 when any error is left. The rules are named in `skills/video-qa/SKILL.md`. Settings are in [tune-qa-rules.md](tune-qa-rules.md).

A plain `yt cut qa` (with or without `--gate` or `--draft`) reads only the beats that changed since the last run and carries the stored flags and waivers of the others into the report, so the counts still cover the whole video. A beat counts as changed when its render, its cut list entry (picture, voice, speed, waiver) or one of its sound cues changed. A retime that only moves a later beat in time does not change it. The rules that compare beats (repeated picture, near-duplicate, replayed footage, continuity, loudness steps) are worked out again for the beats next to a changed one. The first line says what ran, for example `incremental: 3 beats scanned, 117 beats carried over`.

- `--full` reads every beat, like the old run.
- `--final` always reads every beat, so nothing ships on carried results.
- `--beats 3,5` reads only those beats.
- Everything is read again when the QA rules changed, when there is no earlier report, or when the last run was a draft and this one is not (or the other way round).
- A beat inserted in the middle shifts the numbers of the beats after it, so those are read again too.
- `yt build --all` runs the gate with `--full`.

An error is something to fix. A warning is something to look at. A note is information. A rule that is new to the framework starts as a warning. `pane-flicker` is an error ([0006](../decisions/0006-pane-flicker-is-an-error.md)).

- `--gate` prints only the errors, and it turns a `stale-preview` warning into an error, so a gate never passes on frames that are not the ones in the timeline. Warnings do not block it.
- A preview built from another cut list (or with no stamp) is never read: one error `preview-stale`, no findings from the old file, and the first line of the qa output says `PREVIEW IS STALE: built HH:MM ...`. A current run starts with `preview read: <file>, built HH:MM`.
- `--changed` checks only the beats whose render changed since the last run. The other beats keep the flags of their last run, so the report still covers the whole cut. A beat that is new, renamed or checked for the first time counts as changed. All beats are checked again when the QA code or its settings changed.
- `--beats 8,13` picks beats by hand and drops the flags of the others. `yt build --all` checks every beat.
- `--baseline` stores a few frames per beat in `<output>/qa/baseline/` once a cut looks right. Later runs compare against them and list beats that changed, so a fix for one beat that quietly changed another shows up. Run it again after a change you meant to make.
- `--preview <file>` judges another preview file.
- `--draft` (`yt build --draft` passes it) turns a `voice-approved` error into a warning that starts with `draft:`, so the gate opens before the owner has approved the voice. The report says `--draft`. Nothing else changes, and privacy stays an error. See [edit-a-video.md](edit-a-video.md#a-draft-build).

The first run reads the text in every sampled frame, which takes a minute or two. Results are cached by frame content (`<output>/qa/ocr-content-cache.json`), so later runs are quick. The frame and clip reads run through a pool of 8 ffmpeg processes (`tools/roughcut/lib/ffpool.mjs`). Do not run the gate while recording.

## Waivers

Some flags are on purpose: a floating pane that is the subject of the shot. Say so on the beat, with the reason, and the flag moves to a "waived" list at the bottom of the report:

```json
{ "label": "Published", "...": "...", "qa": { "allow": ["floating-pane"], "why": "the pane is the subject" } }
```

The rules, from `tools/roughcut/lib/qa-waivers.mjs`:

- A waiver needs a written reason in `why`. Without one it is an error of its own (`waiver`).
- A name must be a known rule or a family. A family is the part of a rule before its dash, so `"spot"` waives `spot-flicker`, `spot-jump`, `spot-short`, `spot-boxes`, `spot-slide` and `spot-text`. An unknown name is an error.
- Privacy rules (`privacy`, `privacy-account`, `privacy-path`, `privacy-leak`, `privacy-text`) cannot be waived. Fix what is on screen.
- Jerks inside one recording (`lib/qa-jerk.mjs`, `qa.jerk`): `recording-rewind` (a beat starts before the previous one ended), `recording-skip` (a forward skip under 1.5 s), `recording-flash` (a footage beat under 1 s between two beats of one recording), `recording-cut-edge` (a window starting within 0.3 s after a camera cut in its source; give the cut times in `cut.sourceCuts`, keyed by media key or file path). Two media keys on one file count as one recording, and `cut.excerpts` (`{ KEY: { of, at } }`) maps an excerpt clip back to its recording. All errors. Waive with the rule name or the family `recording`, and a reason. `camera-kick` and `camera-bounce` are the same style of rule for a designed shot's footage window; the gate reads each designed shot's own render (a motion piece's `out/motion/*.draft.mp4`, a focus render) at 960 px wide, central 30%, 30 fps, fits scale and shift frame to frame (`lib/qa-kick-footage.mjs`, at most 30 s a shot, cached per file content in the qa folder as `kick-footage-cache.json`) and runs the detector on that. A shift is in px of the 960 px frame; a hard cut is told from a move by the leftover error (`qa.jerk.cutErr`) and left out. A card slide is skipped when the shot lists it as `props.slides: [[from, to]]`; otherwise waive.
- A cut that really is in the footage, such as a command printing its result in the middle of a beat, is waived with `in-beat-jump`.
- Every waived error goes to the owner with its reason. `yt cut qa --gate` and the end of `yt build` print one `waived error:` line for each, and the QA agent's report repeats them.
- On a gate, the report lists waivers whose beat's source file changed since the last gate, because the reason may no longer hold.

Waive a real exception. Do not ignore the gate.

## Order before an import

Render, build the timeline, rebuild the preview, `yt cut qa --gate`, look at the changed frames, import, read the import report. `yt build` keeps this order.
