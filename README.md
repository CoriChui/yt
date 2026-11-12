# yt foundation

The shared base for every video on the channel: the `yt` command, the `/yt:` commands and skills, the guard hooks, the config schema and the rules in `AGENTS.md`. Each video lives in its own folder and loads this repo live.

Start here: `docs/how-to/start-a-video.md`. How it fits together: `docs/explanation/foundation.md`.

Tests: `npm test`. It runs at low priority on half the cores (`YT_TEST_JOBS=4 npm test` to change that), gives each run its own temp folder and removes it at the end. One file: `npm test -- tools/roughcut/test/qa-gate.test.mjs`.
