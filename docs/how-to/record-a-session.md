# Record a session

How to get OBS ready, test each kind of shot, record, drop markers and stop. The `/yt:record-prep` command walks through the same steps. Everything here reads the video's config: `obs` (websocket and Keychain entry), `recording` (scenes, panes, watchdog and preflight thresholds), `apps` and `cast` in `video.json` over `config/defaults.json`.

## Once per machine

- OBS 30.2 or newer, with Settings > Output > Recording Format set to Hybrid MP4. Chapter markers only work there.
- OBS > Tools > WebSocket Server Settings: enabled, port 4455, with a password.
- Put that password in the Keychain yourself: `security add-generic-password -s obs-websocket -a yt -w`. It asks for the password, so it never lands in your shell history. Another service or account goes in `obs.keychain`.
- System Settings > Privacy & Security: allow your terminal app under Screen Recording (the watchdog compares screenshots of the recorded window with what OBS records) and under Accessibility.
- `yt doctor` checks all of this and prints the fix for anything missing.

## Before each recording

1. `yt obs setup` lists the scenes and inputs `recording.scenes` needs that OBS doesn't have yet. `yt obs setup --apply` creates them. It never edits or removes what is already there (`tools/obs/lib/setup.mjs`). A new display input gets the main display's `display_uuid` (from `skills/record/scripts/display-uuid.swift`) and no cursor; without a uuid a display capture records black, so when the script finds none the plan says so.
2. `yt session start` opens the recording window: a new instance of the terminal app (`recording.terminalApp`) with the fixed title `recording.windowTitle`, so it never lands as a tab next to your other work, and the scene's window pattern finds it. Then `yt obs window "yt Terminal"` points the capture at it. It holds the recorded terminal: one zellij pane per entry in `recording.panes`, each a shell inside asciinema, saved to `<video>/casts/`. `recording.layout` puts the panes side by side (`"row"`, the default) or in a grid (`"grid"`: four panes become 2x2, each with twice the line width). The zellij session is named `recording.session`, or `<slug>-rec` when that is not set, so it never shares a name with a working session you named after the video folder. A running session by that name that runs no `yt session pane` is refused, not opened: it may be your own workspace. `yt session start` checks this in your own terminal before it opens the window, so the refusal and any warning show there; on a refusal it exits 1 and opens nothing. The panes and layout are made when the session is first created. When they no longer match `video.json`, attach still opens the session but warns and prints the command that recreates it (`zellij delete-session --force <name>`, then `yt session start`); nothing is closed on its own. The panes don't inherit the agent session's environment (`tools/session/lib/session.mjs`).
3. For an app shot, add it to `apps` (`url`, `scene`, size) and run `yt app open <name>`. It opens a browser window with its own empty profile and its sound in the main process, so the window capture records the sound too, and points the scene's capture at the new window. Optional fields per app: `debugPort` (adds `--remote-debugging-port`, so an agent can drive the window it owns), `x` and `y` (window position, default 80,80) and `browser` (path to another Chrome binary for this app, such as Chrome for Testing; default `browser.path`).
4. Start the agent once in each agent pane, off camera, and answer its first-run questions (folder trust, the video's rule files, tool approvals). Pick the permission mode for the take so it doesn't stop on a prompt on camera. `yt session run <pane> --agent` types the start line for you (see "Recording with no hands").
5. `yt rec test <scene>` for every new kind of shot. It records 10 seconds, then measures the file: distinct pictures a second (a frozen capture has almost none) and the loudness of each audio track listed in the scene's `tracks`. Keep the window moving while it runs. The file stays where OBS wrote it. A terminal scene expects no audio track.

## Recording with no hands

A lead agent can run the whole recording itself. The order, from the video folder:

1. `yt obs setup --apply` (the scenes and inputs OBS lacks).
2. `yt session start` opens the recording window and its zellij session. `yt obs window "yt Terminal"` points the capture at it.
3. For each agent pane: `yt session run <pane> --agent`. It types the agent's start line into that pane and presses Enter: the permission mode comes from `recording.agentMode` (default `acceptEdits`; `--mode <m>` overrides it for one run) and the session is named after the pane. Extra arguments follow `--`. Any other command: `yt session run <pane> -- <command...>`. One argument is typed as a whole command line (pipes and `&&` work); several are words, quoted where the shell needs it.
4. The one question left is folder trust, asked once for each folder the first time. Answer it with `yt session keys <pane> Enter` (the first choice is "yes, trust"). `yt session keys <pane> --text 1 Enter` types text and then presses named keys, one `send-keys` each (`Enter`, `Down`, `"Ctrl c"`). Look at the pane before answering with `yt session screen <pane>`, which prints what it shows now. A mode that asks nothing at all (`bypassPermissions`) is the owner's call, not a default.
5. `yt rec test <scene>` for every new kind of shot, then `yt rec start` and `yt rec preflight` before each on-camera step.
6. Type the on-camera commands with `yt session run`, drop `yt marker` lines as things happen, finish with `yt rec stop`.

`yt session run` and `keys` type only into this video's own recording session (`recording.session`, else `<slug>-rec`): it must be running, its layout must hold `yt session pane` entries, and the pane must be one of them. Any other session, including the owner's own workspace, is refused before a key is sent. They need the pane's shell to be waiting at a prompt: a line typed while something else runs goes to that program.

Recording an agent's own terminal window (one `yt session start` did not open, with a title that keeps changing, like "<folder> | <task>"): OBS's macOS window capture follows a window id, so the title does not matter once it is pointed. `yt obs window <scene> --self` finds the window the caller types in: it walks up from the caller to its terminal app, and takes that app's window when it has one. When the app has several windows (Ghostty runs all its windows in one process) it writes a unique marker title to the caller's own tty, sees which window took it, and puts the old title back. `yt obs window <scene> --pid <pid> [--title <part>]` does it by process: a pid with one window gives it, a pid with several is refused unless `--title` narrows it to one. The id is the macOS window number. OBS caches its window list and leaves out windows other than an app's front tab, so the capture is set with `show_hidden_windows` on, the list is read again, and the id must be in it: a window OBS can't see is an error. After the repoint it asks OBS itself for a frame (`GetSourceScreenshot`, never `screencapture`, which still grabs windows OBS gets no frames from). A blank or failed frame is an error that names the usual cause: a background tab, which OBS never gets frames from even when it is listed. The window has to be in front, or be its own window and not a tab. The scene is remembered in `<out>/state/window-targets.json`, so `yt rec start`, `yt rec check` and the watchdog repoint it by the same process, not by a title pattern. A pattern repoint (`yt obs window <scene>`) takes the scene back. It does not work from inside a zellij pane (no terminal app above the pane); then give the app's pid with `--pid` and a `--title`. Titles read as empty without the Screen Recording permission, and several windows can't be told apart then.

Recording from a tab, or from a session inside zellij, is the case this does not cover. The nes-rebuild route does: start a fresh lead inside a recording pane of `yt session start`'s own window, where the capture is already pointed.

While the build runs, the lead watches it against the storyboard and says in one line when a moment worth recording is coming (a first run, a likely fail, a reveal), including one the storyboard lacks, and offers to start the recording or adjust the storyboard. It starts a recording on its own only at a moment the storyboard already holds. An off-storyboard moment waits for the owner's yes. `yt moment flag` notes each such moment and `yt moment yes` the owner's answer. In a build video, capture also keeps a card, a before and an after for every owner request, so a version nobody filmed can be replayed and recorded later: see `docs/how-to/capture-a-build.md`.

Still needs a human, once per machine:

- macOS Screen Recording and Accessibility for the terminal app (System Settings > Privacy & Security). `yt doctor` warns "screen recording: the terminal may not take window screenshots" until the first is granted.
- The OBS websocket password into the Keychain: `security add-generic-password -s obs-websocket -a yt -w` (it asks for the value).
- OBS: Settings > Output > Recording Format set to Hybrid MP4, and the WebSocket Server on in Tools > WebSocket Server Settings.
- Each folder's trust question the first time an agent starts there (`yt session keys` answers it; a person has to decide whether the folder is trusted).

## Recording

- `yt rec start` checks the live scene's audio (`audio.muted` inputs muted, `audio.live` inputs on) and its last `yt rec test`, then starts OBS, the watchdog and caffeinate. It refuses on a problem; `--force` overrides. It writes `<out>/state/recording.json`, which the guard hooks read to block heavy jobs.
- `yt rec preflight` before every on-camera step. All clear or fix it first. `--allow-floating <n>` and `--ignore-floating <prefix>` relax the floating-pane check.
- `yt marker <what happened>` drops a chapter and logs it in `<out>/state/markers.jsonl` with an id. It prints `Undo: yt marker undo`. OBS can't remove a chapter, so undo voids the marker in the log, and everything that reads markers skips it. Undo only takes your own markers, never the watchdog's.
- `yt rec status` and `yt rec check` look at the recording and the capture without changing anything, except that `check` repoints a stalled window capture.
- `yt rec stop` (which ends by naming the next step, `/yt:moments`) stops OBS, the watchdog and caffeinate, and removes `recording.json`. It then locks the file OBS wrote (`chflags uchg`), and each cast is locked when its pane closes, so a raw file can't be deleted or written over by accident. To move or remove one on purpose, unlock it first: `chflags nouchg <file>`.

## The watchdog

`yt rec start` runs `yt rec watch` in the background. Every 10 seconds it checks that OBS still records, puts agent panes back if they float, notes floating panes, heavy jobs, render lag and dropped frames, and for a window capture compares the window with what OBS records. A stalled or choppy capture is repointed in place (the input is never removed) and gets a marker. Everything goes to `<out>/state/rec.log`. An error in one round is logged and the watch goes on, because a dead watchdog would let the guards think nothing records. If `recording.json` names a watchdog that is gone, the hooks ignore the file and `yt rec status` clears it.

## Casts

`yt cast video <file.cast> [--from T] [--to T] [--speed N]` renders a stretch of a cast to MP4. A cast longer than `cast.maxRenderSec` (10 minutes) needs `--from`/`--to`, or `--all` to render it whole: a 40-minute cast takes agg about 20 minutes. It renders with the terminal's theme and font from `cast` in config. T is seconds or a wall-clock time like `10:42`. It needs `agg` and `ffmpeg`.

`yt cast demo <script.json>` records a labelled demo cast later, for a shot nobody captured: `docs/how-to/record-a-demo-cast.md`.

A cast can show tokens, your user name, the host and private paths. `yt cast redact <file.cast>` writes a copy with those drawn over, and `yt cast video` refuses a stretch that still has any unless you pass `--allow-unredacted`. See `docs/how-to/redact-a-cast.md`.

## When something else uses OBS

There is one OBS and nothing locks it. `yt rec start`, `stop` and `test`, and `yt obs scene`, `window` and `setup --apply` refuse while another program holds a websocket connection to OBS, or while OBS records with no video of ours behind it. They name the program and its pid. This video's own watchdog never counts, and `yt rec stop` still stops our own take after its watchdog died. `--force` goes past the check and prints what it found. Reading commands (`status`, `check`, `setup` without `--apply`) never refuse. Remote apps on another device are not seen.

## A walled agent: the wall test

For a video whose story is an agent working behind a wall, set `wall.enabled`, `wall.cwd` (the walled folder) and `wall.probes` (`{ name, path }`, folders the agent must not write in). `yt wall test` starts the agent headless in that folder, which costs a few calls on your account. First it writes a control file inside its own folder, which must appear, or the run is inconclusive. Then it tries to write a probe file in each probe folder. The disk decides, never the agent's answer, and only the files the test named are removed. A headless agent refuses anything that would ask for permission, so "blocked" includes "would have asked". From then on, `yt rec preflight` fails until a test passes with the wall's settings as they are now (any change to them asks for a new test).

## Shots that need care

- A window capture of a terminal app (Ghostty and the like) freezes while another window covers it: the app stops drawing. Chrome keeps drawing. `yt rec test <scene>` prints a warning when a window scene targets a terminal app: take the terminal from the asciinema cast (`yt cast video`), not from OBS (`tools/rec/lib/shot-test.mjs`).
- A shot whose window opens later: `yt rec start --wait-window` (and `yt rec preflight --wait-window`) treat a missing window as a warning. Recording starts with a stalled capture and the watchdog repoints it when the window exists. Without the flag a missing window ("no window matching ...") refuses the start, even with `--force`. Check the picture with `yt rec check` once the window is open.
