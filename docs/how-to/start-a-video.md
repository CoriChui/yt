# Start a new video

Once per machine:

1. In this repo run `./install` in a terminal and say yes to the shell profile block. Where it can't ask (a `!` command in a session), run `./install --yes`.
2. Open a new terminal and run `yt doctor`. Fix anything marked FAIL; each line says how.

In a video folder made before a line joined `templates/project/gitignore`, `yt doctor` warns and names the missing lines. `yt doctor --fix-gitignore` appends them to the folder's `.gitignore` and prints what it added. It never removes or reorders a line.

Per video:

1. Pick the idea with `/yt:idea` (no argument to scout, or your own idea to check it), then `/yt:verdict <id> taken "why"`. See [find-an-idea.md](find-an-idea.md).
2. Make an empty folder for the video, for example `~/Desktop/web/youtube/<slug>`, and open a session in it.
3. Type `/yt:start` and give the pitch id. It shows the pitch, proposes a slug, writes the folder and runs `yt doctor`.
4. Type `/yt:hook` to write and test the hook sentence before any edit work. See [test-a-hook.md](test-a-hook.md).
5. After recording, `/yt:build` runs each editing round. See [edit-a-video.md](edit-a-video.md).

What you get:

- `video.json`: the one config file. Edit it to change paths, wording or thresholds for this video.
- `AGENTS.md`: the pitch and your notes for this video.
- `scratchpad.md`: the incident log and the Decisions list.
- `brief.md`: the story brief to fill in and approve.
- `cut.json`, `motion.json`: the edit's source of truth, empty for now.
- `hook/`, `moments/`, `packaging/`, `measure/`: one folder per stage.
- `~/Movies/yt/<slug>/`: where every render and timeline goes.

Without the scout, `yt init --pitch <id> --fixture <pitch.json>` takes a pitch from a JSON file in the scout's column format. `tools/init/test/fixtures/pitch.json` is an example.
