# How the foundation fits together

This repo is the shared base for every video. No video is made inside it. Each video lives in its own folder that the owner makes and opens by hand, and that folder reaches everything here live.

Three pieces load into every session once `./install` has run:

- `bin/yt`, on PATH. One command for every tool: `yt doctor`, `yt init`, `yt pitch`, and later `yt build`, `yt rec` and the rest. The code is in `tools/<name>/`, with pure functions in `lib/` and tests in `test/`.
- The commands in `commands/`, one file per owner gate (`idea`, `hook`, `candidates`, `packaging`, `memes`, `verdict`, `shipped`), called as `/yt:<name>`. A command only runs when the owner types it (`disable-model-invocation: true`), because the owner decides at it.
- The skills in `skills/`: knowledge and procedures that load on their own when the work needs them. The procedures are `build`, `paper-edit`, `moments`, `record-prep`, `voiceover`, `music`, `sfx` (these two launch the `sound-designer` agent), `shorts`, `start` and `after-publish` (which hands the reading to the `analyst` agent); each is also invocable as `/yt:<name>` with the same arguments, and each stops at the owner's gates. `moments` hands its work to the `moments-miner` agent in `agents/`. The knowledge is `story-principles`, `video-qa`, `motion-craft`, and `3d` for 3D shots in HyperFrames. A skill never replaces a check: checks stay in `yt` and the hooks. `tools/yt/test/skills.test.mjs` keeps the two apart: a typed-only gate can't sit in `skills/`, and a procedure can't sit in `commands/`.
- The guard hooks in `hooks/guard.mjs`. Before a shell command or a file write they check the rules a script can decide: no uploads, `git push` needs a yes, no heavy jobs while recording, raw footage is never deleted or overwritten, commits carry no em-dashes and never name the agent runtime. Outside video folders and this repo they do nothing.

A video folder is any folder with a `video.json` (`tools/core/lib/project.mjs` walks up to find it, or reads `YT_PROJECT`). Its values sit on top of `config/defaults.json`; `schema/video.schema.json` says what is allowed. Outputs (renders, timelines, QA reports) go to `~/Movies/yt/<slug>/`, because the App Store build of Resolve can only read `~/Movies` by itself.

The rules every video follows are in `AGENTS.md`. Each video folder gets a small untracked instructions file that imports that file first and then the video's own `AGENTS.md`, so the shared rules always apply and the video only adds what is specific to it. `yt doctor` fails when another instructions file sits above the video folder, since every session there would read it too. The exception is a video kept inside its own project's repo (a release video next to its game): that repo's file only warns.

Files the agent runtime needs under its own name (the plugin manifest, the hook wiring, the per-video instructions file) are generated and untracked, because that name never goes into a committed file. `tools/core/lib/foundation.mjs` is the one place that builds it.

Why it is shaped this way: `docs/decisions/0001-foundation-shape.md`. What was tested before building on it: `docs/decisions/0002-runtime-spike-results.md`.
