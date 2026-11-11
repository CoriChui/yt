# Spec: motion foundation wave

Status: approved by the owner on 2026-11-11 ("ok" to the lead's pick on every open call below: approach A; AGENTS.md items 1, 2, 3, 5, 6, 7 yes and 4 unchanged; drift allowed, capped in config; neutral default backdrop with the owner's navy in their channel config; captions only in the final render; sound cues yes, library only; at most 3 transitions per video; test the word-timing model before switching; batch frame QA built but off; phone notes on the local page only; one reading-time number, `reading.mjs`, which the kit reads). Branch feature/motion-foundation. No code in this document.

## Intent

The owner compared five reference videos with their episode and said: "We need the strong foundation for motion design, improving our skills and tools." The references' "animation, transitions, motion design look much better than ours". After three preview rounds the owner picked the v3 style ("3rd"). From the same episode work: "bg is dull in many shots ... We need it to be consistent", and "Check every frame, use full height, why are we keeping free space".

The owner approved doing these as one wave in this framework: spec first, then as few builds as possible.

Why it looked worse, from the measured reports (the diagnosis to design against):

- Scenes animated once, then held still. About 60% of runtime was near-still, against 5 to 20% in the references.
- Every scene was invented alone from text notes. No shared kit, no reference clip, no style written in numbers.
- QA checked correctness (voice matches picture, leaks, height) and never the look.
- No sound effects. No finishing layer (layered shadow, light, grain). One spring and one fixed stagger for every move. Idle drift too small.
- Restraint rules removed depth and life (see "Rules that would change").

Read before touching code, all in the owner's reports folder (the lead gives the path): `2026-11-11-motion-foundation-package.md` (the brief), `2026-11-11-motion-measured.md` (15 moments in numbers), `2026-11-11-motion-craft.md`, `2026-11-11-motion-tools-check.md`, `2026-11-11-refvid-compare.md`, `2026-11-10-youtube-backgrounds.md`, `2026-11-10-video-editing-better-ways.md`. Reference kit, read only, ported by hand: `/Users/konstantintsoy/Desktop/web/youtube/nes-rebuild/tools/motion/src/v3/` (kit.tsx, transitions.tsx, times.mjs, chain.mjs, Preview.tsx). Reference commits in that repo: 5b3920b and 61f9f97 (kit), 0ac6483 (backdrop), 41de887 and dd588ab (full height), cfc3c62 (Resolve prune).

## Goals

- A written look in numbers that every motion agent loads, so a new scene starts from the same measured spec.
- One shared kit and one transitions module, so scenes are assembled from pieces, not invented.
- One backdrop for every shot, in every tool that draws one.
- Shots and scenes use the frame height. No reserved caption strip.
- The look is checked by a tool, against numbers and reference frames, not only by the owner's eye.
- Sound effects from a licensed library, one quiet cue per visual event.
- Cheaper, faster review loops: transcript first, contact sheets, batch frame checks, phone notes.

## Non-goals

- No change to the story gates, the hook test, the packaging checks or the privacy rules.
- No new scenes. The six scenes (Picture, Doodle, Lines, Quote, Deck, Notes) are rebuilt on the kit with their props kept. Card and Focus keep their roles.
- No Three.js and no postprocessing library. Depth is CSS 3D, layered shadow and a grain tile (tools check report).
- No music. The music rule stays as it is.
- No cloud rendering, no Resolve Studio purchase.
- Not redoing wave 4: voice word timing and `yt audio picture` exist (commit 77d9b05). This wave reads their output.

## Anti-goals

- Never copy the nes episode's backdrop colours or content as framework defaults. The navy vignette is a starting value in `look.motion`, set by the owner per channel, not a law.
- Never let an agent make sound effects (synthesised or generated). They come out loud and samey. Only files from the library, each with a SOURCES line.
- Never AI-looking motion: no bounce on everything, no glow on everything, no wipe or push without a cause, no gradient-orb backdrops. AGENTS.md says "tasteful, not AI-looking" and that stays.
- Never trade honesty for life. Motion does not add, reorder or imply anything the footage and the record do not show.

## Rules that would change in AGENTS.md (owner calls, not decided here)

The package says over-strict restraint removed depth and life. Some restraint is in AGENTS.md lines, most is in code and config. Each item is a separate call.

1. Look line. Old: "About 75% real footage plus simple designed visuals. Tasteful, not AI-looking. Hard cuts, motion inside the shot, one idea per frame, 0 to 3 words of text."
   Proposed: keep it and add: "A hard cut is the default. A push, iris, carry or camera move needs a cause (what became what) and counts against the video's transition budget."
2. Sound line. Old: "No music bed under the voice unless the owner asks. The artifact's own sound plays low under the voice."
   Proposed: add "Quiet effect cues are allowed: one per visual event, from the licensed library only, at least 12 dB under the voice, nothing agent-made."
3. Loudness line. Old: "No sudden loudness jumps between shots. Until the real voice exists, keep the artifact's sound flat; duck it against the real recording later."
   Proposed: add "Effect cues count in the loudness check, and a cue never peaks above the voice."
4. Quality line. Old: "Quality first. Variety (memes, other footage) only when it is crisp; low-quality stickers are out."
   Proposed: unchanged. Listed so the owner sees it was considered.
5. Colour line. Old: "Colours keep one meaning across the whole video."
   Proposed: add "One backdrop for every shot in the video. A change of backdrop is a story beat the owner approved."
6. New line under Look: "A designed hold may sit near-still for at most about 4 seconds; after that something drifts, builds or pulses." This writes down the habit the diagnosis names (animate once, then freeze).
7. New line under Look: "Dim-and-mark is allowed on designed text holds (the old text drops to about 30%, the new line lights). On footage a highlight stays an underline only, per decision 0003." There is no conflict with 0003, which is about footage. The scope sentence goes into AGENTS.md so a builder cannot misread it.

Restraint in code and config the owner may relax:

- `qa.camera` (`maxMove` 0.015) and the `camera-move` warning on designed beats: the whole picture may not scale or shift. v3 uses a slow stage drift and a camera over one canvas. Proposal: exempt the drift the kit applies, keep the warning for unplanned moves.
- `qa.stillPicture` (`maxSec` 3, `cardMaxSec` 6, provisional): proposal keep. The new dead-stretch check (part 1, item 6) covers designed scenes.
- `Picture` `push` ("only for a story peak" in its header comment). Proposal: allow a drift of about 0.5% per second on any designed hold, keep 2% per second for story peaks.
- `TIMING` in `tools/motion/src/theme.ts` (one stagger, 0.08 s). Replaced by the token table in part 1. No AGENTS.md line holds it, so no owner call.

## Approaches

A. Port v3 as the new base, rebuild the six scenes on it. The kit goes to `tools/motion/src/kit/`. Each scene is rewritten once on the kit with its props kept, so existing `motion.json` files still load. Most consistent result. Cost: all six scenes change at once, so every cached render invalidates (renders are keyed on scene code, see `render.mjs`) and the scene tests change together. The scenes are small (22 to 81 lines each), so the risk is moderate.

B. Keep the scenes, add the kit beside them. New scenes use the kit, old ones stay. Lowest risk now. Cost: two looks in one video, which is the problem the owner named ("We need it to be consistent"). The old scenes would not get fixed in practice.

C. Rules and QA first, kit later. Cheap. But rules without a kit are what failed before: agents read numbers and still invent each scene alone. The owner would also wait longer for a visible change.

Recommendation: A. The complaint is about the look, and only the scenes change the look. The diagnosis says the cause was no shared kit. To limit the risk, the kit lands first in its own batch with tests and a preview page, and the scene rebuild is the next batch, one scene per file. The rules skill costs almost nothing and describes the same numbers, so it ships in the kit batch.

## The five parts

### Part 1. Motion foundation

1. Motion rules skill. New `skills/motion-craft/SKILL.md` with `numbers.md` and `known-mistakes.md`. Content: the token tables from `motion-measured.md` section 2 (duration by element size, easing by kind of move, stagger rules, blur, skew, drift, overshoot only on small tiles, dim level 25 to 30%, a measured hold time of `0.4 + 0.33 * words` seconds; see open call 11, since the framework's one reading-time number is in `tools/core/lib/reading.mjs`, 2 s plus 1 s per 3 words), one hero move at a time, the transition recipes, and "measure the reference, then build" (three preview rounds cost about 1.5 hours; measuring first saves one). The known-mistakes list starts with the ten gaps in the measured report. A repeated owner note goes into it, not only into the video. Owner rules per channel stay in AGENTS.md. The skill names no episode content.
2. Shared kit, `tools/motion/src/kit/`. Port from v3 kit.tsx (337 lines): easing table, durations by kind, `durFor`, three springs (calm, tile, pop), the `chain` overlap sequencer, `crowd` stagger, `onVoice`, blur-to-sharp tracked text with letters one frame apart, speed-driven motion blur, `Surface` (layered shadow, light gradient, inner highlight), a seeded `Grain` tile, a `Scene` wrapper with idle drift, `Enter` by kind (tile, label, card, big, strip, layout), `Wire` with travelling dots, `Mark` for dim-and-mark, `bump` for arrival pulses. Everything reads `useCurrentFrame()` and no wall clock, so renders stay deterministic.
3. Transitions, `tools/motion/src/kit/transitions.tsx` (v3: 150 lines): Push, Iris from a point, Carry (one object across the cut), Camera over one canvas, match on direction. Hard cut stays the default. A shot may declare a `transition` in `motion.json`; a QA rule counts them against the budget.
4. Sound pass. New `tools/audio/sfx.mjs` and `tools/audio/lib/sfx.mjs`. An `sfx` list in the cut list (`{ at, file, gain, pitch? }`, placed like the music cues in `tools/roughcut/lib/music.mjs`), its own track per type, short tails, mixed into the preview with the voice duck that exists (`audio.duckDb`). Library in `assets/sfx/` with `SOURCES.md` (name, URL, licence, date). Sources in order: Kenney (CC0), Freesound filtered to CC0, YouTube Audio Library. About 16 sounds. CC0 gives legal safety, not Content ID immunity (tools check report), so the mix adds a short tail and a level change and SOURCES lets a claim be disputed in minutes. Kenney blocked a scripted fetch in the report, so those files are downloaded by hand in a browser.
5. Word-level voice timing. Reuse, do not rebuild. `tools/audio/lib/whisper.mjs` (`wordsFromWhisper`, built for whisper's `-ojf` output) and `tools/audio/lib/align.mjs` (script words matched to spoken words) exist. This wave adds only the hand-off to scenes: per shot, the start of each script word, written during `yt build`, and a `times` prop that the kit's tracked text and `chain` read in place of fixed steps. The whisper flags in the package (`-ml 1 -sow -dtw large.v3.turbo -ojf`, ggml-large-v3-turbo-q5_0) get tested on the sample voice first. If `-dtw` fails with the q5_0 file, drop it. `audio.model` now names the full turbo file, so a model change is visible in config.
6. Look QA, new `tools/roughcut/lib/qa-look.mjs`. Rules: `dead-stretch` (a designed beat near-still longer than `motion.deadSec`, using the gray-frame sampling in `qa.inBeat`), `one-stagger` (equal start gaps across more than six siblings), `linear-move` (constant-speed move that is not a line or a drift), `reference-distance` (sampled frames of a scene against its reference strip). Thresholds in `qa.look`, marked provisional like `stillPicture`. Reference strips live in `skills/motion-craft/refs/` and are cut from the owner's chosen v3 previews, never from the third-party reference videos, so no outside frames are committed. Each rule gets a failing test first (AGENTS.md: every glitch becomes a QA rule and a failing test).
7. Prompt habits, written in the skill and in `docs/how-to/make-a-motion-scene.md`: real references (a screen recording, a screenshot, a frame-by-frame breakdown); end a motion prompt with "ask me as many questions as you need"; make three to five versions and self-review for dead time; test a 20 second loop before a full scene. A brief template for the `yt:editor` agent names the scene, the kit pieces and the reference strip.
8. Frame-pinned batched review. Numbered notes with timeline times, sent as one batch. A preview page shows current against new, side by side, before anything enters the cut. It reuses the options page that `yt cut preview` already builds (`docs/how-to/preview-options.md`).

Config keys: `motion.tokens` (overridable per channel), `motion.transitions.budget` (3), `motion.deadSec` (4), `motion.grain` (0.02), `motion.drift` (0.005 per second), `qa.look`, `audio.sfx` (`dir`, `maxBelowVoiceDb` 12, `tailMs`). The existing `motion` key in config holds only `skillsRepo` and `skillsCommit`, so the new keys sit under it.

Proof on the sample: the sample's `motion.json` renders through the kit. `yt cut qa` fires the look rules on a deliberately still fixture scene and passes on a kit scene. The sfx mix is measured with the existing loudness step.
What the sample lacks: a real voice with word times (it has `voiceover.txt` only), enough designed beats to test a transition budget, and real sound to judge cues by ear. The builder makes a short test voice with the draft voice (`preview.voice`) and labels it a test.

### Part 2. One background for every shot

Reference: nes 0ac6483 (navy vignette, shot at 88% of frame size, 8 px corners, soft shadow) and the backgrounds report. The report's findings: flat or near-flat dark wins; one backdrop for the whole video; the same backdrop on cards and footage; grid faint or none; grain 0 to 2%.

Build: one module `tools/motion/src/backdrop.mjs` (port of the nes file, 30 lines) returns the backdrop style, the shot rectangle and the frame chrome from `look.motion.backdrop`. Callers in this repo that draw a backdrop today: `Focus.tsx` (the `stage` branch: glow, dot grid, 18 px radius, shadow), `Frame` in `parts.tsx` (flat `theme.stage`), `Picture.tsx` (blurred copy for `contain`), `Doodle.tsx`, `Deck.tsx`, and `tools/roughcut/lib/slate.mjs` (flat `slatePaper`) with `focus.mjs` (`fade.color` from `look.motion.stage`). All read the one module. Slates draw it through ffmpeg (a pre-rendered PNG is simplest).

Config keys: `look.motion.backdrop` = `{ centre, edge, vignette, shotHeight, radius, shadow, grid }`. Defaults are a neutral dark; `shotHeight` 0.88 until part 3 raises it to 0.92; `radius` 8; grid off. QA: new rule `backdrop-mismatch` samples the empty edge of each beat and flags a beat whose edge colour differs from the video's most common edge colour by more than a tolerance. Full-bleed footage beats are skipped.

Proof on the sample: render the six scenes, one footage focus shot and one slate, and compare edge colours. Lacks: the sample has little real footage, so the footage shot uses the fixture clips.

### Part 3. Full height

Reference: nes 41de887 and dd588ab (no caption reserve, shots fill 92% of frame height, width-limited scenes laid out taller).

Build: the caption strip stops being reserved. `qa.captionZone` (top 0.78, used by `caption-overlap` in `qa-camera.mjs`) becomes a bottom margin and a window-height pair, as nes did, and a new `frame-height` warning (nes `lib/qa-height.mjs`, 121 lines) lists beats whose content spans under 85% of the frame height. Scene side: `stack` in `layout.mjs` takes a fill value (0.92) in place of the 1080 box with its 140 margin. `Frame` in `parts.tsx` keeps the 1920 x 1080 design box, and scenes lay out to its full height. nes also added `tools/motion/fill.mjs` (76 lines), which measures a scene's real content height and writes `props.fill`. Port it only if layout alone cannot do the six scenes. Width-limited scenes (a Lines stack, a Deck) get stacked or columned layouts.

Burned-in captions (config `captions`, `MarginV=24`) are not touched here. See the open calls.

Config keys: `qa.height` (`minShare` 0.85, `bottomMargin`), `look.motion.backdrop.shotHeight` 0.92.
Proof on the sample: `frame-height` passes on all six scenes and fires on a half-height fixture. Lacks: a real captioned episode.

### Part 4. Resolve timeline prune

Reference: nes cfc3c62 (`prune-resolve.mjs`, 79 lines; `prune.lua`, 106 lines).

Build: `tools/roughcut/prune-resolve.mjs` and `tools/roughcut/resolve/prune.lua`, run as `yt cut prune-resolve`. It lists old rough-cut timelines beyond the newest N, and the pool clips only those timelines used. Dry run by default; `--apply` deletes. It never touches clips under the `paths.raw` folders. A deletion needs the owner's yes (AGENTS.md: no destructive action without asking), so the dry-run list is shown first.

Config keys: `resolve.prune` = `{ keepNewest: 3 }`.
Proof on the sample: the plan (which timelines and clips) is pure JS, tested on fixture data. The Lua call needs a live Resolve, so the owner runs the dry run once by hand. `--apply` is not run by a builder.

### Part 5. Open items of the better-ways report

Already done and not repeated: fresh agent per task, changed-frame leak scan, word timing and voice to picture (wave 4).

1. Transcript first, frames on demand. One text file per cut (about 12 KB): cut list, word times, layout data and on-screen text from the OCR cache. Written next to the QA json by `tools/roughcut/lib/qa-report.mjs`. The critic and QA agents read it, and ask for a frame only where a claim has no machine match.
2. Contact sheets for the critic. `yt storyboard` already tiles frames (`storyboard`: 3 columns, 640 px tiles). Add a mode for a built cut: one frame per beat, beat number and timeline time on the tile, one image per 12 beats.
3. Batch runs for bulk frame QA. A `--batch` mode for the voice-to-picture and look frame checks: write the requests, read the results later. It needs a key in the Keychain and sends frames to an outside service for money, so the owner turns it on. Build the writer and reader, keep the in-process path as default.
4. Pin and test the Resolve version. `resolve.maxTestedMajor` (20) and `yt doctor` already warn on a newer major (`tools/doctor/lib/checks.mjs`). Add `resolve.pinnedVersion` and a smoke test that imports a one-clip fixture and confirms the Lua script ran. The report's claim that Free 21.1 dropped Python scripting comes from third-party pages only. This framework uses Lua, so the smoke test is the real answer.
5. Phone review notes on the local preview page. Tap a moment, type a note, saved as a timeline time plus text in `<output>/review-notes.json`, then read as one numbered batch (part 1, item 8). Local only, no hosted review service. It is new page code, so it goes last in its batch.

Proof on the sample: items 1, 2 and 4 on the sample cut. Item 5 by opening the page on the owner's phone (the owner's check). Item 3 cannot be proved without a key and approval.

## Build order

Constraint: as few batches as possible, and no two parallel builders share a file. Files several parts touch: `Focus.tsx` and `parts.tsx` (parts 2, 3), `config/defaults.json` (all), `tools/roughcut/qa.mjs` (parts 1, 2, 3, 5), AGENTS.md (part 1 only, after the owner's calls).

Batch 0: the owner's calls (below). No builder starts before the approach is picked.

Batch 1, three builders in parallel, new files only, no shared files:
- Builder K: part 1 items 1, 2, 3, 7 (skill, kit, transitions, prompt habits). Under `skills/motion-craft/` and `tools/motion/src/kit/`, with tests and a kit preview page.
- Builder S: part 1 items 4, 5 (sound, voice-word hand-off). Under `tools/audio/` and `assets/sfx/`.
- Builder R: part 4 and part 5 items 1, 2, 4 (prune, transcript view, contact sheet, Resolve pin). Under the Resolve files of `tools/roughcut/`, `qa-report.mjs`, `tools/storyboard/`, `tools/doctor/`.
Each builder hands the lead its own block of config keys. The lead merges the three blocks into `config/defaults.json`, so no two builders edit it.

Batch 2, two builders in parallel, after batch 1 merges (they need the kit):
- Builder B: parts 2 and 3 together: `backdrop.mjs`, full height, the six scenes rebuilt on the kit, `Focus.tsx`, `parts.tsx`, slates, `qa.captionZone` to the height rules. One writer for the scene files, since backdrop and height both change them. The biggest build.
- Builder Q: part 1 items 6, 8 and part 5 items 3, 5 (look QA, review batch, batch mode, phone notes). Touches `qa.mjs` and the preview page, not the scenes. The reference strips are cut from builder B's first render, so Q starts with the rules and tests and adds the strips at the end. `backdrop-mismatch` and `frame-height` stay with B, and Q waits for B to finish `qa.mjs` edits before it edits that file, or B hands those two rules to the lead as separate files that Q's batch registers.

Batch 3: the owner watches the sample preview, sends notes as one numbered batch, one editor fixes them. Then docs: the how-to pages and a decision record for the backdrop and the sound rule, once the owner approves them.

Total: two build batches, one owner review, one fix round. Part 4 can move from batch 1 to batch 2 if batch 1 is too crowded.

## Open owner calls, most important first

1. Approach A, B or C. Recommend A.
2. The AGENTS.md changes, items 1 to 7 above. Recommend yes to 1, 2, 3, 5, 6, 7. Item 4 stays.
3. Relax the `camera-move` warning for the kit's stage drift and allow a slow drift on any designed hold. Recommend yes, with the drift capped by the config number.
4. Backdrop colour and shot height. The backgrounds report says dark navy, centre 6 to 10% lighter, shot 85 to 92% of height. The owner's episode used navy. Recommend a neutral default in the framework and the owner's colour in their channel config, so the framework holds no episode colour.
5. Burned-in captions with full height. A caption burned over the bottom of a 92% shot covers content. Recommend captions only in the final render, or a hairline strip kept only for videos that burn captions. The owner decides.
6. Sound effects at all, and the two loudness lines. Recommend yes, with a 12 dB floor under the voice and the licensed library only.
7. A transition budget per video. Recommend 3, each with a cause.
8. Word timing model: ggml-large-v3-turbo-q5_0 in place of the current file. Recommend test first, switch only if word times improve and `-dtw` works.
9. Batch mode for frame QA sends frames to an outside service. Recommend build the writer and leave it off until the owner turns it on.
10. Phone review on the local page only, no hosted review links. Recommend yes.
11. Reading time. The kit's measured hold (0.4 s plus 0.33 s a word) is much shorter than the framework's reading-time rule from 2026-11-11 (2 s plus 1 s per 3 words, `story.thresholds.readBaseSec` and `readWordsPerSec`). There must be one number. Recommend keeping the one rule in `reading.mjs` and making the kit read it: the measured hold is how long text sits in fast showcase reels, not how long a first-time viewer needs.

## Rules for builders

- Never write the AI tool's vendor name, or the name of its instructions file, in anything committed: code, docs, comments, SOURCES files, commit messages, branch names. A commit hook blocks scratchpad paths under `/private/tmp` in commit commands, so keep those out of commit commands.
- Never read `/Users/konstantintsoy/Desktop/web/youtube/nes-rebuild/research/`. The `src/v3` kit and the listed commits are readable. Port by hand, and do not copy the episode's colours or content.
- Every sound and font ships under a licence that allows monetised use (CC0 or similar) with a line in a SOURCES file: name, URL, licence, date. No file without a line. Fonts are system fonts today (`look.motion.font`); a new font needs the same line and an OFL-style licence.
- Each QA rule comes with a failing test written first.
- No heavy jobs (full renders, ffmpeg scans, big test runs) while the owner records.
- Commits are pre-approved in this repo: explicit paths (`git commit -m ... -- <paths>`), then check `git show --stat HEAD`. Never push, merge or rewrite history without the owner's yes.
- One writer per file at a time. Config edits go through the lead.
- Report in the owner's short format: done, next, blocked, with timeline times where a time is meant.

## What this spec could not ground in the framework's code

- Wave 4's word output is now in place: `retime.json` names the words file from `yt audio transcribe`, and `tools/audio/lib/picture-sync.mjs` moves each word onto the timeline through the voice pieces the captions use. Part 1, item 5 reads that, not a new file.
- nes `fill.mjs` and `qa-height.mjs` were read only through commit stats, not line by line. The builder reads them before porting.
- The look numbers were measured on the reference videos and the nes kit, not on this sample, so "the look in numbers" is true for those moments only. The skill should say so, and `qa.look` thresholds stay provisional.
- Sound, word timing and phone review cannot be proved on the sample without a real voice and a phone.
