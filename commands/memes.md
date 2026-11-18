---
name: memes
description: Suggest meme clips and meme sounds for the current cut, by timeline time. Default shows them in a preview video and a page where the owner strikes or swaps; --dry-run lists them in chat only; --apply puts every one into the cut through the editor. Run it in a video folder with a cut list.
argument-hint: "[--dry-run | --apply] [--density light|medium|heavy] [--media clips|sounds|both]"
disable-model-invocation: true
---

# Memes for this cut

Arguments: $ARGUMENTS

Run this in a video folder (one with `video.json` and `cut.json`). The memes come from the cut as it is now, by timeline time. Only `--apply` changes the cut, and only because the owner typed it. Default and `--dry-run` never write `cut.json` and never touch Resolve.

`<output>` is the video's output folder: `paths.output` in `video.json` if it is set, else `~/Movies/yt/<slug>`. Everything this command makes goes in `<output>/memes/`.

1. **Read the arguments.** Valid: `--dry-run`, `--apply`, `--density light|medium|heavy`, `--media clips|sounds|both`. `--density` and `--media` change this run only; the defaults are the `memes` block of the video's config (`density` medium, `media` both). `--dry-run` with `--apply` is an error: say so and stop. An unknown option or a bad value: say which, list the valid ones, and stop.
2. **Suggest** (every mode). Skip this in `--apply` when the proposal is fresh: `yt meme check` passes and does not say the cut changed.
   1. Read the beats: `yt meme beats`. Each has its number, label, timeline start and end, voice line and where the voice ends. If it fails, the folder is not a video folder: stop.
   2. Look at what the owner already has: `yt meme vault find "<name>"` for a name, and the index at `<vault>/index.md` (one line per meme: id, name, kind, situations, tags). The vault is `memes.vault` in the config, or `MEME_VAULT` if that is set.
   3. Read `tools/meme/meme-list.md` in the foundation (`$(yt root)/tools/meme/meme-list.md`): one meme per line with its search query and a fits-when text.
   4. Choose the beats that want a meme. A reaction after a line, a fail, a twist or a joke fits. Density: light is the strongest few moments, medium is the clear joke beats, heavy is most joke beats. No meme on a beat that carries the proof of the build, and none on its key moment. Plain narration gets none. Beats that already have `meme` set are memes already: suggest none after them, and count them for the no-repeat rule. Never use a meme the owner banned (`memes.bans`) and never use one twice in one video. `--media clips` means no sounds, and `--media sounds` means no clips.
   5. Pick the meme for each beat in this order: the vault, then the list, then memory. A meme from memory is "unverified": say so in its `why`, give a search query, and drop it if the search finds nothing. Never invent a meme name. For a list meme with year 2025 or later, or unknown, use the fits-when text as written and do not explain it from memory. Unsure means leave the beat empty.
   6. Search each meme that is not already in the vault: `yt meme search clips "<query>"` or `yt meme search sounds "<query>"`, using the list's query. It prints `{"name", "words", "results": [up to 3]}`. Read the titles. Drop a result that is clearly another meme, a compilation or a reaction video. Run `yt meme search preflight` once if searches fail oddly: its stderr lines name the fix.
      - Clips that find nothing: try one alias from the list, once. A second miss drops that meme and the report says so.
      - Sounds search myinstants first and switch to YouTube by themselves when it finds nothing. If the sound search fails for another reason, show the stderr line and run `yt meme search clips "<query> sound effect"` once. If that also fails, drop the meme.
      - Two memes that return the same video: keep it for one.
      - The no-retry rule: a method that fails once switches to the next method, a second failure drops that meme and the report says so. Never loop.
      - Exit code 3 means YouTube blocked the search. Stop the whole run, report what is done, and tell the owner to try later or update yt-dlp (`brew upgrade yt-dlp`). If the same yt-dlp error hits two memes in a row, stop the same way.
      - Never use browser cookies or a logged-in account.
   7. Write `<output>/memes/proposal.json` yourself (create the folder). Shape, one object in `memes` per meme, numbered from 1:
      ```json
      { "memes": [
        { "n": 1, "kind": "sound", "name": "vine boom", "id": "vine-boom",
          "after": 4, "at": 63.2, "why": "the claim lands and the voice stops",
          "pick": 0,
          "candidates": [ { "title": "...", "url": "...", "durSec": 1.4, "source": "myinstants" } ] } ] }
      ```
      - `after` is the beat number the meme reacts to. A clip goes in as a new beat after it and takes no `at`. A sound goes at `at`, a timeline time in seconds; leave it out to start right after that beat's voice line ends. `id` is the name in lowercase with dashes.
      - `candidates` has up to 3 entries. Copy `title`, `url`, `durSec` (the search's `duration`) and `source` from the search JSON; for a myinstants sound the `url` is its `mp3_url`. `pick` is the index of the one you choose. A vault hit needs one candidate too: its vault entry's `source_url`, with `source` set to `youtube` or `myinstants` by the URL's host.
      - For a clip longer than 20 s, set `section` (a range like `"0:04-0:09"`) only when you can see the range. Never guess one. When you can't see it, leave `section` out and say in the report that the meme is long.
      - A sound lasts 2 s at most (`memes.soundMaxSec`). It is cut to that length when it is fetched.
   8. Run `yt meme check`. Fix every line it prints in the file and run it again. It also says when the cut changed since the proposal was made.
3. **`--dry-run`.** Run `yt meme list` and stop. Nothing is downloaded or rendered. Report: one line per meme (timeline time, the beat label, the meme, clip or sound, why), the memes that were dropped and why, and the line about how much longer the cut gets with the clip memes in. These are the current cut's times: the owner can check them now in the Resolve timeline.
4. **Default (preview).** Run these in order, and stop at the first one that fails:
   1. `yt meme get`. It downloads and processes the top pick of each meme into `<output>/memes/`, and switches to the next candidate once when a download fails. A meme it cannot get is marked dropped and named in its output. Exit code 3 means YouTube blocked it: stop, report what is done, and tell the owner to try later.
   2. `yt meme cut`. It writes `<output>/memes/cut.memes.json` (and `motion.json` there when the cut has a motion list). It never writes the video's own `cut.json`.
   3. `yt cut preview <output>/memes/cut.memes.json`. It writes `<output>/preview/cut.memes.mp4`.
   4. `yt meme page`. It writes `<output>/memes/index.html` and prints its path.
   5. Look at a frame of the first meme in the preview yourself. A clip that shows the wrong thing counts as one failure: swap it to the next candidate with `yt meme edit "swap <n> to <k>"` and run these four again, once. A second failure drops it.
   
   Report under 10 lines: the page path, the meme count by kind, how much the timeline length changed (the last line of `yt meme list`, which uses the search durations), each dropped meme with its reason, the long clips with no range, and this line: "Most meme clips and sounds are copyrighted, and a monetised video can get Content ID claims." Times in this report are the meme cut's times.
   
   **When the owner pastes edits** ("strike 2, 5; swap 3 to runner-up 1"): run `yt meme edit "<their text>"`, then run this default again from `yt meme get` (it only fetches what changed). Do not redo Suggest.
5. **`--apply`.** The owner's `--apply` is their yes for every suggested meme. Nothing more is asked.
   1. Make sure the proposal is fresh (step 2 says how). With none, or a stale one, run Suggest first.
   2. **Always run `yt meme get`,** even with a fresh proposal. A proposal from `--dry-run` has no files yet, and after a swap the old file would be stored under the new pick's URL. `get` reuses files that did not change, so it is cheap. Exit code 3 stops the run as in step 4.
   3. **Record the decision first.** Add one line to the scratchpad Decisions list in its exact format, with the next free number: `- D<n> (YYYY-MM-DD HH:MM): --apply, "<the owner's words>"`. `yt cut coverage` maps each decision to a beat or a cut, so apply names it on the memes.
   4. `yt meme apply --decision D<n>`. Stop here if it exits 1 (it prints the lint problems), as step 4 stops. It stores each meme in the vault, writes `<output>/memes/cut.memes.json` and `<output>/memes/motion.json` with the real vault ids, and lints them. It prints each meme with its new timeline time, then a `dropped:` line for any it had to give up. It adds `D<n>` to `decisions` on every meme beat and on the beat each sound reacts to. It never writes `cut.json`.
   5. **Run the round as `skills/build/SKILL.md` steps 2 to 6 do.** Start a fresh editor named `editor-<slug>-<round>`, never keep one alive across rounds, never run two at once. Its brief is a pointer to the latest handoff and `editor-notes.md`, plus this task: place `<output>/memes/cut.memes.json` and `<output>/memes/motion.json` exactly as given, copy `cut.memes.json` over `cut.json` (and `motion.json` over the video's motion list only when apply printed a `motion:` line), change nothing else in them. It reports once and ends. Only the editor writes `cut.json`. Don't start the motion designer in the same round; if a designer round is open, finish it first.
   6. **Critic, cold,** build.md step 3, with `yt critic add`. Its points about the memes are reported, not acted on: the owner's `--apply` is the yes. Pass any other point to the editor in one message, once at most.
   7. `yt build --resolve`, build.md step 4, then look at frames (step 5) and update `editor-notes.md` (step 6). A build failure is fixed cause first, like any round. A meme that breaks a hard rule that can't be fixed (private text in its frames, a level it can't meet) is dropped and named in the report. The editor never drops one quietly.
   8. Report under 10 lines, as build.md step 7 does: each meme by its new timeline time (the meme cut's times), the memes dropped and why, the critic's points about memes, the gate result, and the exact timeline name and whether Resolve has it. Add the copyright line from step 4.

## Hard rules

- No-retry: a method that fails once switches to the next method; a second failure drops that meme and says so. Never loop. On any non-zero exit, show the owner the stderr line first.
- A YouTube block (exit code 3) stops the whole run. Report what is done.
- No meme on the proof moment of the build. Info beats and plain narration get none.
- Follow density and bans. A ban or a setting the owner states mid-run applies for the rest of the run.
- No meme twice in one video.
- A meme from memory is labelled "unverified". Never invent a name.
- Memes are at least 6 dB under the voice and a meme sound lasts 2 s at most. The build holds both; do not set levels by hand.
- Show the owner timeline times, never source times.
- `yt meme get`, `page` and `apply` download or run ffmpeg. The render in `yt cut preview` is heavy too. None of these may run while OBS records. The guard refuses the `yt meme` ones (also `fetch` and `process`); it does not catch `yt cut preview`, so check `yt rec` status before the preview. If one is refused or OBS is recording, stop and tell the owner.
