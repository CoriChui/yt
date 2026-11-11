# Spec: a playable timeline on the storyboard page

Status: approved by the owner on 2026-11-12 ("approve"), with the lead's calls as written. The owner's decisions of 2026-11-12 are in it, marked "owner". Everything marked "lead's call" or "builder's call" is a smaller choice made so the builder does not need to ask. Branch feature/storyboard-timeline. No code in this document.

## Intent

Today `yt storyboard` makes one same-size card per beat. Length shows only as text (`tools/storyboard/lib/sheet.mjs:34`). Before recording, every card is text. The owner cannot see the shape of the video, how much of it is still fake, or how it plays.

The owner asked for the whole video as a timeline above the cards, with a play button, real pictures where they exist, and a clear sign of what is still a stand-in. The same page should grow from plan to final cut.

The test case is `/Users/konstantintsoy/Desktop/web/youtube/motion-design-comparison`: 36 beats, all placeholders, 4:32.0, 7 scenes, 6 peaks, 9 voice lines, decisions D1 to D10 in its scratchpad. `yt cut story` on it says artifact 75.4%, process 10.7%, explain 10.3%, card 3.7%, goal at 0:11.0, peaks at 0:00.0, 0:45.0, 0:57.0, 1:12.0, 3:15.0 and 3:29.0, and one error (explain-designed, beats 4, 5, 20 and 30). The page must show these same numbers.

## Goals

- One clock. Scenes, beats, voice, picture types and decisions on one time axis, in timeline time (m:ss.s), with the same numbers as `yt cut story`.
- An index list and a side panel under the lanes, so any beat can be read in full.
- A status on every beat: card, stand-in or final. The owner sees at a glance how much is still fake.
- Press play and a draft video runs with a playhead moving over the lanes. Click to seek. Keys for previous and next beat.
- Motion graphics that do not depend on recording are rendered for real early and reused in the final.
- Beats that still lack a picture show a drawn, labelled stand-in, never rehearsal footage.
- A temporary computer voice reads the planned lines so the owner hears the pace, in the draft only.
- Before recording, the voice lane shows estimated lengths and says so. After recording, it shows measured ones and says so.

## Non-goals

- No phone layout. Laptop only.
- No change to `yt storyboard approve`, `status`, or the approval record. The owner still says yes in chat.
- No separate timeline page.
- No timeline library, no React, no OpenTimelineIO, no new runtime dependency.
- No editing in the page. It is a viewer.
- No retention overlay, no music or sound-cue lanes. (The research report listed both as later phases. Nothing in the owner's decisions asks for them.)
- The PNG contact sheet does not change.
- No voice waveform in this wave (see Phase 5).

## Anti-goals

- Never use rehearsal footage, or any recording, as a stand-in. It would train the owner's eye before the blind test.
- Never let a stand-in pass for a real picture. Every one says "stand-in" and "illustration" inside its own graphic.
- Never let the computer voice reach a final cut, a final preview, or a file the QA gate reads.
- Never let the page disagree with `yt cut story` or `yt cut lint` on a time, a share or a peak.
- Never draw an estimate as if it were measured.

## Constraints

- AGENTS.md holds: honesty, no invented events, timeline times only, no em-dashes, a made-up picture says "illustration" in its heading, privacy, nothing public without the owner.
- The page is a template string in an `.mjs` file with inline CSS and small vanilla JS, like `sheet.mjs`. No CDN. The only runtime dependencies stay `ajv` and `roughjs` (`package.json`).
- Everything from the cut list is escaped. Text reaches the page's JS only as data (a JSON block with `<` escaped), and the JS writes it with `textContent`.
- Outputs go under the video's output folder, `config.paths.output`, which is `~/Movies/yt/<slug>/` (`config/defaults.json:2`). For the test case that is `~/Movies/yt/motion-design-comparison/storyboard/`. Nothing is written in the repo.
- Tests are `node:test`, next to the code, like the rest of `tools/storyboard/test/`.
- ffmpeg, `say` and Remotion renders refuse while OBS records.
- Drafts render at 1080p until the cut is locked (AGENTS.md). Motion drafts are 1280x720 (`tools/motion/render.mjs` header) and are upscaled in the draft video.

## Approaches considered

A. One page, hand-written SVG lanes plus a draft MP4 in a `<video>` (the owner's pick). The lanes are drawn on the server as static SVG, so they show even if JS fails. A little JS handles selection, keys and the playhead. The draft video is made by building on `yt cut preview`. Cost: the draft needs ffmpeg and a step to refresh it. The lanes need no ffmpeg, so the page is useful before anything renders.

B. A separate timeline page built on a library such as vis-timeline. Less drawing code, and zoom for free. Rejected by the owner ("same page, above the cards"). It also needs a bundled 529 KB library built around dates, not seconds, and the fit was never checked. A hand-drawn SVG for 36 to 80 beats is small.

C. Play the motion beats live with Remotion Player and skip the draft video. It would show real motion beats at full quality. It needs a React bundle and a build step, file:// loading was never tested, and footage and placeholders would still need a second path. Not chosen. It stays possible later behind the same playhead, because the playhead only needs a time source.

The owner's decisions pick A. The research report's choice of a draft MP4 with an SVG playhead is the same one.

## Decisions

Owner (2026-11-12, "go with your recommendations" for everything under the first three):
- The timeline goes into the same storyboard HTML page, above the cards.
- It plays, with a playhead on the lanes.
- Approval stays in chat. Laptop only.
- Lanes on one clock; index list with a side panel; per-beat status card, stand-in or final; one page that grows from plan to final.
- Early real renders of motion that does not depend on recording.
- Drawn, labelled stand-ins. No rehearsal footage.
- A temporary computer voice, preview only, replaced by the real voice.
- Draft MP4 in a `<video>`, SVG playhead, click to seek, keys for previous and next beat.
- Hand-written SVG and plain JS. No libraries.
- Real seconds as timeline time, the same numbers as `yt cut story`.

Lead's calls (listed again at the end, so the owner can check them):
- The voice speed is the config's 165 words per minute and the voice is Samantha (see "The temporary voice").
- A beat with a current render of the real scene counts as "final", even at draft size (see "Status").
- `yt storyboard --draft` makes the draft video. A plain `yt storyboard` never makes it.
- The draft is 1080p, so it shares cached segments with `yt cut preview`.
- Keys: left and right arrows for previous and next beat, space for play and pause.
- The retention overlay and the waveform are out of this wave.

## The page

Top to bottom, above the existing card grid, which stays as it is:

1. Header. Title, total length, beat count, cut hash (8 hex, the same one as the cards), approval state at the time the page was made ("not approved yet", "approved", or "stale, with the changed beats by timeline time", from `approvalStatus`, `tools/storyboard/lib/approval.mjs`), and a count of status: "12 final, 6 stand-in, 18 card". The header says plainly that the approval line is as of when the page was made.
2. Numbers line. From `analyzeStory`: artifact, process, explain, card and person share, first artifact time, goal time, peak count and types, each beside its target (config `story.thresholds`, `config/defaults.json:18-23`). Findings that name no beat are listed here with their level.
3. Player. The `<video>` with play and pause, a time readout in timeline time, and the beat name under it. When there is no draft, or it is stale, the area says so in one line and gives the command. The lanes still work.
4. Lanes, in this order, all on one x axis:
   - Ruler. Ticks every 10, 30 or 60 s by total length, labelled m:ss. Findings from `analyzeStory` sit on the ruler as small markers at their beat start, error or warn. The playhead runs through every lane.
   - Scenes. Bands made by grouping consecutive beats with the same `scene` (the paper edit does the same, `tools/roughcut/lib/paper.mjs:36-39`).
   - Beats. One block per beat, width proportional to its seconds, fill from `look.sketch.kinds` by `shows` (`config/defaults.json:70-76`), a diamond on a peak coloured by `look.sketch.peaks`, the beat number inside when it fits, and the status shown by outline and mark, not colour alone (builder's call on the exact marks; they must work in greyscale and sit in a fixed legend).
   - Voice. One segment per voice line, placed at beat start plus `voiceAt` (default `audio.lead`, 0.25 s), as long as the line takes. A line that ends after its beat ends is drawn in the warning colour, the same rule `voicePlan` warns about (`tools/roughcut/lib/voice-mix.mjs:48-51`). The lane title names the source: "estimated, 165 words a minute", "draft voice, measured", or "recording, measured".
   - Picture share. One thin full-width strip, each beat's seconds in its `shows` colour. Untagged beats are grey. A beat with `meme` is not counted as untagged (same as `story.mjs:199`).
   - Decisions. A tick on every beat that carries `decisions`, labelled with the ids (D1, D2). Open ones (named in the scratchpad but on no beat and in no `cuts` entry) are listed in the side panel's empty state.
5. Index list. One row per beat, grouped by scene: time, number, label, length, shows swatch, status word, peak, an "over" flag when its voice line overruns. Selecting a row selects the same beat in the lanes.
6. Side panel for the selected beat. Its frame (or card text), the full voice line, goal flag, evidence, note, decisions with their scratchpad text, verify status, the short beat hash, the status and why ("no render yet: the source frame stands in", "stand-in drawn, not footage"), and the picture source in words.

Scale. The lanes fit the page width. At 36 beats and 4:32 on a 1100 px lane, one second is about 4 px, so a 4 s beat is 16 px. Every block gets a minimum width (`storyboard.timeline.minBlockPx`, default 6). When the minimum makes the lane wider than the page, the lane scrolls sideways inside its box and the playhead scrolls with it. Phase 0 checks this on a synthetic 80-beat, 15-minute cut before any other code. A beat is always reachable from the index list, so a thin block is never the only way in.

Interaction (lead's call on keys):
- Click a block or an index row: select the beat and seek to its start.
- Click the ruler or any lane background: seek to that time.
- Left arrow and right arrow: previous and next beat, selecting and seeking. Space: play and pause. The keys do nothing while the page has no draft video, except that arrows still move the selection.
- The playhead follows `video.currentTime` through `requestAnimationFrame`. Time on the lanes is the cut's timeline time, mapped per beat (see "The draft video"), so it never drifts.
- All the pointer and key logic lives in small pure functions (click x to time, time to beat, next and previous beat, playhead x), exported from a module and also inlined into the page, so tests run the same code the browser runs (builder's call on how to inline).

Accessibility, short: the SVG carries a `<title>`, the beat blocks are focusable with a visible focus ring, and the index list is the text fallback.

## Data each lane reads

The model is built by one pure function, `buildTimeline`, in `tools/storyboard/lib/timeline.mjs`. It takes injected inputs and returns per-beat records and summary data. A second pure function, `timelineHtml`, in `tools/storyboard/lib/timeline-html.mjs`, draws it. `sheetHtml` (`sheet.mjs:25`) gets one new option and puts the timeline before `<main>`.

A catch the builder must not miss: `readCut` returns times, kinds and media, but drops `shows`, `peak`, `voice`, `goal`, `evidence`, `decisions` and `built` (`tools/roughcut/lib/cut.mjs:37-121`). The storyboard already works from the raw beats next to the read ones (`tools/storyboard/storyboard.mjs:116-127`). The model does the same: read beats for times, raw beats for story fields.

- Times. `timelineStarts` and `fmtTimeline` (`tools/roughcut/lib/timeline.mjs:11, 21`). Frame-rounded, the same clock as the FCPXML export. Never sum `placeholder` values by hand.
- Shares, first artifact, goal, peaks, findings. `analyzeStory` (`tools/roughcut/lib/story.mjs:168-315`). Its inputs are assembled today inside `runStory` (`tools/roughcut/cut.mjs:88-106`): `starts`, `shownText` from the motion shots and the verify OCR text, `readText` from `beatReadText`. Move that assembly into one shared helper that both `yt cut story` and the page call. Then the numbers cannot differ. One thing to settle while doing it: `runStory` reads `<root>/motion.json` (`cut.mjs:134-138`), while the storyboard finds the list with `motionListFor` (next to the cut, else the root). In a video folder they are the same file; use `motionListFor` in the helper.
- Scenes. Raw `scene`.
- Voice estimate. Start is beat start plus `voiceAt ?? audio.lead`. Length is `spokenWords(voice)` at `config.preview.voice.wpm` (165). This is the formula the meme beats already use (`tools/meme/lib/beats.mjs:24-31`). Put it in one shared function used by both. `spokenWords` reads numerals as spoken (`story.mjs:91-92`).
- Voice measured. Priority: the real timed recording, then the draft voice, then the estimate. The real one is `voicePieces` from `tools/audio/lib/retime.mjs:125`, reached through `voicePlan` (`voice-mix.mjs:38`), only when `config.voice.file` is set and `loadTiming` (`retime.mjs:165`) succeeds. `loadTiming` throws when the timing is stale. The page catches that, falls back, and says why in the lane title. It must never crash the storyboard. The draft voice lengths come from the draft sidecar (below), so the page does not run ffprobe.
- Picture share lane. Per beat `shows` and length from the same records as `analyzeStory`.
- Peaks. `peak` per beat, valid values `PEAKS` (`story.mjs:18`).
- Decisions. Beat ids from raw `decisions`. Texts from `decisionsFrom` on `<root>/scratchpad.md` (`tools/roughcut/lib/coverage.mjs:5`). Open ones from `coverage` (`coverage.mjs:18`). A missing scratchpad drops the lane quietly, it is not an error here (the `yt cut coverage` command is where it is one).
- Verify status. `<output>/verify/<cut>/report.json` rows `{ beat, label, src, status }`, matched by number, label and source the way `paperEdit` does (`paper.mjs:22-27`). The storyboard already reads this file (`storyboard.mjs:138-141`). The full row schema is unchecked: the builder reads a real file first.
- Approval state and changed beats. `approvalStatus` (`approval.mjs`), with `motion`, as `status` does (`storyboard.mjs:81`).
- Beat hash. `beatHashes` (`tools/roughcut/lib/cut-hash.mjs:47`), first 8 characters.
- Frames and status inputs. `planFrames` (`tools/storyboard/lib/frames.mjs:58-100`) and `extractFrames` (`frames.mjs:125-143`), as today.

## Status per beat

Three values: card, stand-in, final. The beat's picture decides it, not its label. `planFrames` knows why it chose each picture, so it returns a `status` and a `why` on every entry, instead of the page reading its `note` text. Rules, in order:

1. A placeholder with no motion shot: card. A source that is missing on disk: card, with the problem in `why` and flagged as an error.
2. A beat whose motion shot has `standin: true`: stand-in, whether it is a placeholder or not.
3. Any beat that fell back to its source frame because the render is missing or old (the "no render yet" and "out of date" cases at `frames.mjs:84-96`): stand-in.
4. A footage beat with a real source, a push-in with a current focus render, a graphic with a current render: final.

A graphic with a current render of the real scene is final even at draft size (lead's call). The scene will not change when the final render runs, only its size, and the owner asked to see how much is still fake. The side panel adds "draft size" in that case.

A placeholder beat can have a real shot rendered early. The cut list still says `placeholder`, so the build still uses its slate. Today `planFrames` returns the card before it looks at a shot (`frames.mjs:71`), so the early render would never show. Change the order: a placeholder with a shot shows the shot's render. The panel says "real render, not wired into the cut yet". The cut hash already counts the shot for placeholder beats (`cut-hash.mjs:27-29`), so wiring one in changes the approval, as it should.

The test case has four such beats waiting. Beats 4, 5, 20 and 30 are `shows: explain` placeholders, and `yt cut story` errors on them (`explain-designed`) until they are motion beats. Rendering and wiring them clears that error, and the page shows it clear.

## Early renders and stand-ins

Early renders need no new code in the renderer. They are `yt motion render <motion.json> --only <name>` on a shot whose scene does not need recording (titles, cards, the scoreboard layout). The page picks them up through `planFrames`. The process step belongs in `commands/paper-edit.md` and `docs/how-to/judge-a-storyboard.md`.

Stand-ins are drawn, not filmed:
- A stand-in is a shot in the motion list with `"standin": true`, drawn by one new scene, `StandIn`, in `tools/motion/src/`, built on the kit (`tools/motion/src/kit/`), so it uses the one backdrop and the token table. It draws a plain layout (for example four panes) with moving text, from props: pane count, pane captions, a short line of text. Builder's call: one generic scene with a pane count and captions, not one scene per layout.
- Its heading, inside the graphic, reads "STAND-IN, illustration" plus what it stands for. This is the AGENTS.md rule, and the `illustration-label` QA rule (`tools/roughcut/qa.mjs:202`) must pass on it.
- It carries no `file:`, `dir:` or `frame:` prop, so no recording can get into it. A check refuses a `standin: true` shot that has one (lint level, in `tools/motion/lib/props.mjs` `sceneProblems`).
- A stand-in shot replaces itself: when the real scene exists, the owner or editor puts the real shot on that beat, and the stand-in shot goes. One shot per beat (`shotsByBeat` keeps the first, `shot-beats.mjs:6-15`).
- A stand-in never goes to Resolve. The FCPXML and the real preview still use the slate for a placeholder. Only the storyboard draft shows it. The builder greps `build` and `timeline` for every place that renders or lists shots, and makes sure a `standin` shot is not rendered as final there.

## The draft video

It is made by `yt storyboard --draft`. A plain `yt storyboard` stays as fast as today and writes the page with whatever draft exists.

How it is made. Extend `preview()` (`tools/roughcut/preview.mjs:59-121`), do not copy it. Two injected options, both off by default so `yt cut preview` behaves exactly as now:
- A picture per beat. For a beat with a motion render or a stand-in render, the part is cut from that render (a "focused" read from 0 for the beat's length, as `previewInput` already does for slates and focus renders, `preview.mjs:51-54`). Otherwise the beat is what it is today: footage from its source, or the slate for a placeholder (`preview.mjs:79-83`). Slates must exist first (`yt cut timeline`); the draft step makes them if missing instead of failing, builder's call.
- A voice override. The draft voice pieces replace the real voice plan.

Where it goes. `<output>/storyboard/<cut>-draft.mp4`, never `<output>/preview/<cut>.mp4`. `builtPreview` (`tools/storyboard/lib/built.mjs:18-25`) and the QA gate look only in `preview/`, so the draft can never be picked as the cut's preview. Segment parts stay in the shared `preview/parts/` cache at 1080p (height is part of the key, `preview.mjs:88`), so a draft after a real preview reuses most parts. Setting is `storyboard.draftHeight`, default 1080.

Its sidecar. `<output>/storyboard/<cut>-draft.json` holds: the cut hash, the voice key (voice name, wpm, hash of the lines), `draftVoice: true`, per beat `{ n, previewStart, previewLen }`, and per voice line its measured seconds. The video also gets the existing `.cut-stamp.json` (`stamp.mjs:29`).

How the page uses it. The page embeds the video only when the stamp matches the cut now (`checkStamp`, `stamp.mjs:44`) and the video's length is within `preview.maxLengthDiffSec` (0.5) of the cut's. Otherwise it says "the draft is out of date, run yt storyboard --draft" and leaves play off. A playhead over lanes that no longer match would mislead. The playhead position is `beat start + (video time - previewStart[n])`, clamped to the beat, so a frame of rounding per beat (the timeline floors each beat to whole frames, `timeline.mjs:6-8`; the preview cuts exact seconds) never builds up.

When it refreshes. Only when asked. The page header says whether the draft is current. The `/yt:paper-edit` step runs `yt storyboard --draft` once the cut or the voice lines change (`commands/paper-edit.md`, step 1). Segments are cached, so a one-beat change re-cuts one part and the concat.

## The temporary voice

macOS `say` exists on this machine (`/usr/bin/say`, checked 2026-11-12). Voices Samantha (en_US) and Daniel (en_GB) are installed. The config already names the draft voice: `preview.voice` is `{ "name": "Samantha", "wpm": 165 }` (`config/defaults.json:78`). Use it. No new setting. The framework already makes draft voices this way in two places: the sketch preview makes one wav per line (`tools/roughcut/sketch.mjs:176-185`, cached by text and voice) and `yt audio picture --draft` makes one joined file (`tools/audio/audio.mjs:377-401`). Take the sketch's per-line method, because each line must start at its beat. Move `tts` into a shared module so both use it (builder's call). Do not reuse the joined file: it needs whisper to find line starts.

How it is placed. Each line plays at its beat's start plus `voiceAt ?? audio.lead`, through `voiceMixArgs` (`voice-mix.mjs:78`), with the lines joined into one wav and a list of pieces. A line longer than its beat runs on into the next, and the page marks it (the warning colour in the voice lane). The video's length does not change. That matches what the real voice would do before `yt audio retime` grows the beat.

On the test case, with 165 words a minute and the 0.25 s lead, five of nine lines run past their beat: beats 3, 4, 6, 7 and 34, at 0:11.0, 0:18.0, 0:30.0, 0:36.0 and 4:10.0 (worked by hand from the word counts; beat 4 is over by about half a second). The page must show these, because that is the point of hearing the pace before recording. Exact flags are computed by the model, not hard-coded in the test.

Never in a final cut. This is enforced, not hoped for:
- The draft voice files live in `<output>/audio/draft-*` and in the shared cache, and are never `config.voice.file`. A new QA rule, `draft-voice-in-final` (error, not waivable), fails `yt cut qa --final` and `yt build --final` when `voice.file` points at a draft file or its folder, or when the preview file the gate reads has a draft-voice sidecar. A matching check goes in `yt doctor`. This makes the comment at `tools/audio/audio.mjs:371` ("the draft is never voice.file") a tested rule.
- The draft video is a different file from the one the gate reads (see above), and the preview function's draft options are off unless `yt storyboard --draft` passes them.
- The same rule family refuses a final that still contains a `standin` shot or a placeholder.
- A test builds a draft, points `voice.file` at the draft wav, and expects the gate to refuse.

If `say` is missing (not macOS, or voices removed) the draft is made without voice and the page says "no draft voice: say not found". It does not fail.

## The recording guard

- `yt storyboard` already refuses while OBS records (`storyboard.mjs:89`, via `isRecording`, `hooks/lib/context.mjs:16`), and the hook denies it as a heavy command (`config/defaults.json:162`, `hooks/lib/decide.mjs:99`). `--draft` runs inside that command, so it is covered. Keep the same message.
- `isRecording` is also checked inside the draft step itself, not only at the command line, because the draft step may be called from other code (builder's call: the same pattern as `runSketch`, `sketch.mjs:366-370`).
- Two gaps found while reading, fix them (the rule is to fix bugs found, not ask):
  - `yt cut preview <cut.json>` has no recording check of its own. Only the spec form does (`runSketch`). The hook's heavy list names `ffmpeg`, `yt build` and `yt storyboard`, not `yt cut preview`. Add the check to `preview()`'s command path (`tools/roughcut/cut.mjs:206-227`) with the same message.
  - `yt motion render` has no recording check (`tools/motion/render.mjs` and `motion.mjs` do not call `isRecording`). The hook's list has `remotion render` but not `yt motion render`. Early renders make this a routine command. Add the check, and add the command to `heavyCommands`.

## Phases

The research report's phases fit, with one reorder: playback moves ahead of real-frame layers, because the owner asked for play first, and the real-frame layers only matter once there is a recording.

Phase 0. Scale check, a day at most. Hand-draw the SVG for the 36-beat test case and for a synthetic 80-beat, 15-minute cut. Pick the minimum block width, the scroll rule and the tick spacing. Look at both in a browser (the browser agent takes screenshots). Output: the three numbers in config and a one-line note in the plan.

Phase 1. The core timeline, no ffmpeg, no draft. Shared story helper extracted from `runStory`; shared voice estimate; `buildTimeline` and `timelineHtml`; `sheetHtml` option; wired into `storyboard.mjs` before the page is written. Lanes: ruler with findings, scenes, beats, voice (estimated), picture share, index list, side panel, selection and keys without a video. Config keys and `schema/video.schema.json:102` (it has `additionalProperties: false` and does not even list `sheetBeats` today; add the new keys and that one). `docs/how-to/judge-a-storyboard.md` updated.

Phase 2. Status and decisions. `status` and `why` from `planFrames`; the placeholder-with-shot order change; decisions lane and open decisions; verify status and approval state and changed beats in the header and panel; legend. This is where the page starts telling "how much is fake".

Phase 3. The draft video and the temporary voice. `--draft`, the two `preview()` options, the sidecar, the stamp check, the player, playhead, seek, keys; shared `tts`; the lane title for draft-measured voice; the `draft-voice-in-final` rule and doctor check; the two recording-guard fixes. After this phase the owner can press play on the test case and hear the pace.

Phase 4. Stand-ins and the early-render routine. The `StandIn` scene, the `standin` flag and its lint, the "no footage in a stand-in" check, the final-cut refusal, the process text in `commands/paper-edit.md`. The lead renders the first real early scenes of the test case as the first use.

Phase 5. After recording (designed here, built when a recorded video exists; the test case has none). Voice lane from `voicePieces`, with the stale-timing fallback already built in Phase 1. A voice waveform from self-computed peaks (decode to mono PCM, about 200 min and max pairs per line, one SVG path) only if the owner asks once they have seen measured lanes. No example exists to test it on, so it is not built blind.

## Tests

`node:test`, in `tools/storyboard/test/` unless noted. The builder writes the test first for each item.
- Model against an inline fixture, a trimmed copy of the all-placeholder test case (the test case folder is read only; do not point a test at it). Block widths proportional to seconds; scenes grouped; peaks and shares equal `analyzeStory`; the page's numbers equal the shared helper's, and a spawned `yt cut story --json` on the fixture agrees (`tools/roughcut/test/`).
- The voice estimate equals the meme beats' formula (`tools/meme/test/beats.test.mjs:32`), overrun flags are the ones the formula gives, and measured voice replaces it when a timing exists. A stale timing falls back and says so.
- Status: one test per rule above, including the placeholder-with-shot case and a missing source.
- Escaping: a label, a voice line and a decision text with `<`, `"`, `&` and `</script>` never reach the page unescaped (as in `sheet.test.mjs`, first test).
- Pure interaction functions: click x to time, time to beat, previous and next at the ends, playhead x with the per-beat mapping and a one-frame rounding gap.
- Draft: stale stamp or wrong length means no `<video>`; a page without a draft still renders all lanes; the preview options off give a byte-for-byte same argument list as today; the draft refuses while recording (a fake state file, as `hooks/test/guard.test.mjs:46` does); `say` stubbed as in `tools/audio/test/audio.test.mjs:87`; no `say` gives a silent draft and a note.
- The final-cut rules: `draft-voice-in-final`, a `standin` shot or placeholder in a final, and a `standin` shot with a `file:`, `dir:` or `frame:` prop. Add the rule to `tools/roughcut/test/qa-rules-docs.test.mjs` the way the others are.
- A docs test in the style of `tools/storyboard/test/docs.test.mjs:9-14` for the new text: names every command, no em-dashes, no banned words.
- Manual, in the builder's report: one browser check on the test case and on the 80-beat fixture (screenshots of the page, the console clean, play, seek and the keys working).

## Left to the builder

Each of these is the builder's call unless it says otherwise: the exact marks for the three statuses; tick spacing; colours of the warning state (from the sketch look, `config/defaults.json:70-76`); whether the lanes scroll or wrap in one extra row; the shared helper's file and names; how the pure interaction functions are inlined; whether `StandIn` takes four fixed layouts or a pane list; whether the draft step makes missing slates itself; the sidecar's exact field names; wording of the page's messages, in plain short English.

## For the owner to check (lead's calls that change what they see)

- A real early render counts as "final" even at draft size, and a placeholder beat with one shows as final with "not wired into the cut yet".
- The temporary voice is Samantha at 165 words a minute, from the existing config. Five of the nine test-case lines will show as overrunning at that pace.
- `yt storyboard --draft` is a separate step. A plain `yt storyboard` stays fast and shows the last draft if it still matches.
- The retention overlay and the waveform are left out of this wave.

Owner-only questions: none block the build. The call that most changes the page is the first one above.
