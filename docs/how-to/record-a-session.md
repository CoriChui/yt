# Record a session

How to get OBS ready, test each kind of shot, record, drop markers and stop. The `/yt:record-prep` command walks through the same steps. Everything here reads the video's config: `obs` (websocket and Keychain entry), `recording` (scenes, panes, watchdog and preflight thresholds), `apps` and `cast` in `video.json` over `config/defaults.json`.

## Once per machine

- OBS 30.2 or newer, with Settings > Output > Recording Format set to Hybrid MP4. Chapter markers only work there.
- OBS > Tools > WebSocket Server Settings: enabled, port 4455, with a password.
- Put that password in the Keychain yourself: `security add-generic-password -s obs-websocket -a yt -w`. It asks for the password, so it never lands in your shell history. Another service or account goes in `obs.keychain`.
- System Settings > Privacy & Security: allow your terminal app under Screen Recording (the watchdog compares screenshots of the recorded window with what OBS records) and under Accessibility.
- `yt doctor` checks all of this and prints the fix for anything missing.

## Before each recording

1. `yt obs setup` lists the scenes and inputs `recording.scenes` needs that OBS doesn't have yet. `yt obs setup --apply` creates them. It never edits or removes what is already there (`tools/obs/lib/setup.mjs`).
2. `yt session start` opens the recording window: a new instance of the terminal app (`recording.terminalApp`) with the fixed title `recording.windowTitle`, so it never lands as a tab next to your other work, and the scene's window pattern finds it. Then `yt obs window "yt Terminal"` points the capture at it. It holds the recorded terminal: one zellij pane per entry in `recording.panes`, each a shell inside asciinema, saved to `<video>/casts/`. `recording.layout` puts the panes side by side (`"row"`, the default) or in a grid (`"grid"`: four panes become 2x2, each with twice the line width). The zellij session is named `recording.session`, or `<slug>-rec` when that is not set, so it never shares a name with a working session you named after the video folder. A running session by that name that runs no `yt session pane` is refused, not opened: it may be your own workspace. `yt session start` checks this in your own terminal before it opens the window, so the refusal and any warning show there; on a refusal it exits 1 and opens nothing. The panes and layout are made when the session is first created. When they no longer match `video.json`, attach still opens the session but warns and prints the command that recreates it (`zellij delete-session --force <name>`, then `yt session start`); nothing is closed on its own. The panes don't inherit the agent session's environment (`tools/session/lib/session.mjs`).
3. For an app shot, add it to `apps` (`url`, `scene`, size) and run `yt app open <name>`. It opens a browser window with its own empty profile and its sound in the main process, so the window capture records the sound too, and points the scene's capture at the new window.
4. Start the agent once in each agent pane, off camera, and answer its first-run questions (folder trust, the video's rule files, tool approvals). Pick the permission mode for the take so it doesn't stop on a prompt on camera.
5. `yt rec test <scene>` for every new kind of shot. It records 10 seconds, then measures the file: distinct pictures a second (a frozen capture has almost none) and the loudness of each audio track listed in the scene's `tracks`. Keep the window moving while it runs. The file stays where OBS wrote it. A terminal scene expects no audio track.

## Recording

- `yt rec start` checks the live scene's audio (`audio.muted` inputs muted, `audio.live` inputs on) and its last `yt rec test`, then starts OBS, the watchdog and caffeinate. It refuses on a problem; `--force` overrides. It writes `<out>/state/recording.json`, which the guard hooks read to block heavy jobs.
- `yt rec preflight` before every on-camera step. All clear or fix it first. `--allow-floating <n>` and `--ignore-floating <prefix>` relax the floating-pane check.
- `yt marker <what happened>` drops a chapter and logs it in `<out>/state/markers.jsonl` with an id. It prints `Undo: yt marker undo`. OBS can't remove a chapter, so undo voids the marker in the log, and everything that reads markers skips it. Undo only takes your own markers, never the watchdog's.
- `yt rec status` and `yt rec check` look at the recording and the capture without changing anything, except that `check` repoints a stalled window capture.
- `yt rec stop` stops OBS, the watchdog and caffeinate, and removes `recording.json`. It then locks the file OBS wrote (`chflags uchg`), and each cast is locked when its pane closes, so a raw file can't be deleted or written over by accident. To move or remove one on purpose, unlock it first: `chflags nouchg <file>`.

## The watchdog

`yt rec start` runs `yt rec watch` in the background. Every 10 seconds it checks that OBS still records, puts agent panes back if they float, notes floating panes, heavy jobs, render lag and dropped frames, and for a window capture compares the window with what OBS records. A stalled or choppy capture is repointed in place (the input is never removed) and gets a marker. Everything goes to `<out>/state/rec.log`. An error in one round is logged and the watch goes on, because a dead watchdog would let the guards think nothing records. If `recording.json` names a watchdog that is gone, the hooks ignore the file and `yt rec status` clears it.

## Casts

`yt cast video <file.cast> [--from T] [--to T] [--speed N]` renders a stretch of a cast to MP4. A cast longer than `cast.maxRenderSec` (10 minutes) needs `--from`/`--to`, or `--all` to render it whole: a 40-minute cast takes agg about 20 minutes. It renders with the terminal's theme and font from `cast` in config. T is seconds or a wall-clock time like `10:42`. It needs `agg` and `ffmpeg`.

A cast can show tokens, your user name, the host and private paths. `yt cast redact <file.cast>` writes a copy with those drawn over, and `yt cast video` refuses a stretch that still has any unless you pass `--allow-unredacted`. See `docs/how-to/redact-a-cast.md`.

## When something else uses OBS

There is one OBS and nothing locks it. `yt rec start`, `stop` and `test`, and `yt obs scene`, `window` and `setup --apply` refuse while another program holds a websocket connection to OBS, or while OBS records with no video of ours behind it. They name the program and its pid. This video's own watchdog never counts, and `yt rec stop` still stops our own take after its watchdog died. `--force` goes past the check and prints what it found. Reading commands (`status`, `check`, `setup` without `--apply`) never refuse. Remote apps on another device are not seen.

## A walled agent: the wall test

For a video whose story is an agent working behind a wall, set `wall.enabled`, `wall.cwd` (the walled folder) and `wall.probes` (`{ name, path }`, folders the agent must not write in). `yt wall test` starts the agent headless in that folder, which costs a few calls on your account. First it writes a control file inside its own folder, which must appear, or the run is inconclusive. Then it tries to write a probe file in each probe folder. The disk decides, never the agent's answer, and only the files the test named are removed. A headless agent refuses anything that would ask for permission, so "blocked" includes "would have asked". From then on, `yt rec preflight` fails until a test passes with the wall's settings as they are now (any change to them asks for a new test).
