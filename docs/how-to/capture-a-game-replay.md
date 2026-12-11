# Film a game replay with a follow camera

For a game that plays its replays in the browser, like Chrono Divide (Red Alert 2). The replay plays headless, a camera plan aims it at the fights, and every frame is a full screenshot, so the footage is as sharp as the device pixel ratio you pick (3x on a 1280x720 page is 3840x2160). Nothing opens on screen and nothing plays out loud.

It came out of the Red Alert 2 video, where it was built by hand first. What that taught is in the scratchpad of `~/Desktop/web/youtube/ai-vs-ai-rts` (the "capture" entries).

## The three commands

```
yt capture plan <track.json> --side Red [--hold 12] [--override 816:76,133:selloff] [--out aims-red.json]
yt capture calibrate <game.json> --replay <match.rpl> --out <dir> --profile <dir> [--dpr 3] [--speed 3.3] [--frames 300]
yt capture replay <game.json> --replay <match.rpl> --plan aims-red.json --out <dir> --profile <dir> [--dpr 3] [--slow-from 815] [--end 838]
```

They work in any folder, a video folder or not. Paths are taken from where you run them. A hand script around them or around ffmpeg runs under `yt job run --heavy` (`run-a-long-job.md`). Calibrate and replay are heavy jobs: they wait for a free heavy-job slot, refuse while OBS records, and run ffmpeg at utility priority with 8 threads (x264, `faster`, CRF 16).

## 1. The game config

Everything about one game is in its config. The Chrono Divide one is `config/capture/chrono-divide/game.json` in the foundation:

- `url`, `viewport` (CSS pixels) and `fps` of the footage.
- `load.steps`: the clicks that load a replay. `clickText` clicks the text (`{replayStem}` is the replay's file name without `.rpl`), `upload` puts the replay in a file input, `click` is a point, `press` a key, and `waitMs` waits after a step. A page that won't load is tried again (`load.retries`).
- `clock`: where the game's own clock is (`crop`, CSS pixels), its digit templates, and how its ink looks. The clock is how the capture knows the game time.
- `minimap`: the constants that turn a map tile into a minimap point. A click there moves the camera.
- `mousePark`: where the mouse waits after a click, off the picture.
- `replayBar`: where the replay buttons are (back, play, pause, forward). Kept for reference, the capture doesn't click them.
- `speed`: the default speed in game seconds per video second (3.3 looked natural for Red Alert 2), the slow-motion speed, and a first guess of the page clock scale for each DPR.

For another game, copy that folder and change the values. The clock templates are cut from crops of the real clock: a JSON file of 8x13 digit masks.

## 2. The browser profile

The game files live in a browser profile, so the capture opens Chrome on that profile (`--profile`, or `profile` in the config). Make one profile by hand once, with the game's own files imported and the game's resolution set to fill the page. Then copy it for each camera you film at the same time: Chrome locks a profile while it's open. The capture picks the newest headless Chrome on the Mac. Name one with `--chrome` if the profile was made with a newer one.

## 3. The track and the plan

A track says where each side's objects are each game second and what died where:

```json
{ "starts": { "Red": { "x": 77, "y": 134 }, "Blue": { "x": 88, "y": 31 } },
  "deaths": [{ "t": 223.4, "side": "Blue", "rx": 86, "ry": 107, "name": "HTNK" }],
  "seconds": [{ "t": 0, "pos": { "Red": [[77, 134]], "Blue": [[88, 31]] } }] }
```

For Chrono Divide, `config/capture/chrono-divide/track.mjs` makes it from the replay in a few seconds, through the game's bot API package:

```
CD_GAME_API=~/Desktop/web/youtube/ai-vs-ai-rts/bot/node_modules/@chronodivide/game-api MIX_DIR=~/Games/ra2 \
  node config/capture/chrono-divide/track.mjs match.rpl track.json
```

`yt capture plan` turns it into a camera plan, a list of `{ t, rx, ry, why }`:

- `--side Red` follows one side: its fights, else its army on the march, else its base. Film one plan per side for two cameras.
- `--side both` is one camera for the match: the fight, else the front where the armies are closest, else the army furthest from home, else the bases in turn.
- `--hold 12`: the camera stays at least this many game seconds, unless a fight starts.
- `--override t:rx,ry[:why]` replaces the plan from game second t on. The Red Alert 2 rounds used it to hold on a base while it sold itself off. It can be given more than once.

## 4. Calibrate the speed

The game moves by the page clock, and the capture slows that clock down (`timewarp.js`) so the game waits while each frame is filmed. How far it gets per frame depends on how long a screenshot takes. That changes with the DPR, with the Chrome version and with whatever else runs on the Mac. In the first 4K run, two cameras at once played 15% faster than one alone did in its test.

So calibrate first, the same way you will film: the same `--out`, the same `--dpr`, and as many other captures running as there will be. It plays the start of the replay in passes of `--frames` frames, reads the clock, and changes the page clock scale until the footage plays within 3% of `--speed`. It writes `<out>/calibration.json` and a throwaway `calibration.mp4`. For two cameras, start both calibrations at once, each with its own profile and out folder.

`yt capture replay` reads that file. It refuses to start without one at the same DPR, and it says so when the number of other captures running isn't the one it was calibrated with. `--ts` sets the scale by hand and skips the file.

## 5. Film

`yt capture replay` loads the replay, aims the camera at each plan point when the game clock reaches it, and writes into `--out`:

- `follow.mp4`: the footage.
- `clock/<frame>.png`: a crop of the game clock at every aim, and one at the end, to check the time by eye.
- `aims-log.json`: fps, frames, endFrame, the end game second, slowFrom and slowStartFrame, the speeds asked and the page clock scales used (baseTs, slowTs), the speeds measured from the clock, badClockReads, warnings, and each aim with its frame, videoS, estGame, the plan time and why.

The clock is read every 5 frames and never goes backwards or jumps more than 5 game seconds, so a bad read is skipped and counted. When the Mac is busy, one frame can take so long that the game really is far ahead. Three reads in a row that agree are then taken as the new time, so the camera doesn't stop following. `--end` is where the match ends in game seconds; without it the capture reads the replay's total time off the clock. It films 100 frames past the end. `--slow-from` switches to slow motion (`--slow-speed`, 1.1 game seconds per video second for Red Alert 2) from that game second to the end. Slow motion is not the real speed, so never present it as such in the voice.

When the measured speed is more than 5% off the asked one, it says so in the output and in `warnings`. Calibrate again and film again.

## 6. When the capture stops, and the end line

A refilm once kept filming frozen frames after the game ended, then ffmpeg closed and the script died with EPIPE and no exit line. The capture now guards against that itself:

- It stops after `--frozen` identical frames in a row (default 60, `endWatch.frozenFrames` in the game config), or when the game clock has not moved for `endWatch.stallReads` clock reads (default 80, so 400 frames). A stop after the replay's end is `game-end`, `frozen-after-end` or `stalled-after-end`. A stop before it is `early` and adds a warning.
- If ffmpeg dies, writes stop and the capture ends with `encoder-died`. No EPIPE crash.
- The last line is always `capture end: <ok|early|failed>, ended at game <s> s (frame <n>) by <reason>`. It is also in `aims-log.json` as `ended`. A failed run exits 1.
- `--progress <file>` appends `HH:MM <out folder> <line>` for the start, the result and the end line, so one log follows many captures. This replaces the `echo ... >> progress.log` wrappers.

For `yt job` (the sibling branch that guards long jobs): the end line comes from `endLine()` in `tools/capture/lib/guard.mjs`, and the capture slot is still taken with `acquireHeavySlot` in `game-replay.mjs`. A job wrapper can keep that line and the exit code as its own.

## 7. Refilm, per-side, override and queue

- A refilm with fixed aims is `--plan <aims.json>` (any plan file, made by hand or by `yt capture plan`), so there is no separate refilm script. Per-side cameras are `yt capture plan --side Red` and `--side Blue`, one `replay` for each with its own `--profile` and `--out`.
- `--preload <file>[=name]` puts a file in the page's own storage (OPFS) before the game loads, then reloads. `--preload none=<name>` removes one. The Red Alert 2 rule rounds needed their custom rules file there, or the player refuses the replay. Which file belongs to which run is the video's call: pass it here. It can be given more than once.
- `yt capture queue <log> --when "<text>" -- <replay args>` waits for a new line holding the text in a log (a match ended), waits until no other capture runs, then films. `--from-start` also counts lines already there. One command per capture; start several to film a series, they wait their turn.

## 8. Is the subject in frame

```
yt capture verify <capture-dir> --events events.jsonl --box 24,12
```

Events are JSON lines: `{ "id": "dogs-ko", "t0": 465, "t1": 475, "rx": 77, "ry": 134 }`, or `"track": [{ "t": 465, "rx": 77, "ry": 134 }, ...]` for a subject that moves. The check samples every half game second of the window, finds where the camera was aimed (the last aim in `aims-log.json`), and counts the share of samples where the subject is inside the camera box. The box is half the view in the map's diamond axes (u = rx - ry, v = rx + ry); give it with `--box halfU,halfV` or as `"view": { "halfU": .., "halfV": .. }` in the game config with `--game`. Measure it once from a still. It writes `verify.json` (yes at 80% or more, no under 20%, partial between) and exits 1 when a moment is `no`. A window outside the filmed range is `no` and says "not filmed". It checks the aim, not the picture, so a camera that never arrived (a bad click) still shows as in frame.

Not wired yet: `yt moments` reading `verify.json` to mark `subject: yes|no|partial`, and `yt build` warning on a beat that uses a `no` moment.

## Checks

The guards (end watch, end line, dead encoder, preload, queue wait, verify) are tested in `tools/capture/test/guard.test.mjs`. The rest is in `tools/capture/test/game-replay.test.mjs`: the config checks, the minimap formula, the clock reader on real crops at 1.5x and 3x, the speed math, and the plans against the ones the first Red Alert 2 footage was filmed with. The real browser run is skipped unless you name a profile and a replay:

```
YT_CAPTURE_SMOKE_PROFILE=<a copy of the profile> YT_CAPTURE_SMOKE_REPLAY=<match.rpl> YT_TEST_JOBS=6 taskpolicy -c utility npm test -- tools/capture/test/game-replay.test.mjs
```
