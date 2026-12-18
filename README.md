# yt

A production kit for YouTube videos made with coding agents. One `yt` command, a set of
agent skills and helper agents, and guard hooks that hold the rules a script can check.
The agents do the work; the owner picks at every gate.

No video is made in this repo. Each video gets its own folder with a `video.json`, and that
folder loads everything here live.

## How it works

- `bin/yt` is one CLI for every tool: scouting ideas, testing a hook, recording with OBS,
  building the cut, the voice, music and effects, QA, the Resolve import and the YouTube
  upload. Code is in `tools/<name>/`, pure functions in `lib/`, tests in `test/`.
- `skills/` hold the procedures (build, paper edit, record, voiceover, music, Shorts,
  overnight) and the knowledge (story principles, motion craft, 3D, QA). They load when
  the work needs them.
- `agents/` are fresh helpers with one job each: editor, motion designer, critic, judge,
  script writer, sound designer, QA, analyst and more.
- `commands/` are the owner's gates, typed by hand: `/yt:idea`, `/yt:hook`,
  `/yt:packaging`, `/yt:verdict`, `/yt:shipped`.
- `hooks/guard.mjs` runs before every shell command and file write: no uploads without a
  yes, `git push` asks, no heavy jobs while recording, raw footage is never deleted.
- `AGENTS.md` is the rule book every video follows.

A video's settings sit on top of `config/defaults.json`, checked against
`schema/video.schema.json`. Renders and timelines go to `~/Movies/yt/<slug>/`.

## The gates

Nothing moves past a gate without the owner's named yes:

```
idea -> thumbnail -> title -> hook -> voice style -> brief + storyboard
     -> art calls -> packaging -> upload
```

Every set of options goes to a judge agent first, so the owner sees each one with its score.
With `flow` on in `video.json`, the steps between gates run on their own (`yt flow`).

## A video, start to finish

```
you:  /yt:idea                      scout outliers, pick an idea
you:  mkdir ~/videos/<slug> and open a session there
you:  /yt:start                     writes video.json, brief.md, cut.json, runs yt doctor
you:  /yt:hook                      hook sentence tested against outlier data
yt:   yt rec                        OBS recording, scenes from video.json
yt:   yt moments, yt build          moments mined, cut built, critic + QA, Resolve import
you:  judge the cut on the Resolve timeline, give notes by timeline time
yt:   voice, music, effects, Shorts, packaging
you:  /yt:shipped                   after upload; 48 h and 7 d readings follow
```

## Install

Needs macOS, Node 22.12 or newer, DaVinci Resolve and OBS.

```
git clone https://github.com/CoriChui/yt.git
cd yt && npm install && ./install
yt doctor
```

`./install --dry-run` shows what it would change first. Then follow
[`docs/how-to/start-a-video.md`](docs/how-to/start-a-video.md).

## Docs

- [How it fits together](docs/explanation/foundation.md)
- [How-to guides](docs/how-to/), one task per file
- [Decisions](docs/decisions/)

## Tests

```
npm test
npm test -- tools/roughcut/test/qa-gate.test.mjs
```

Runs at low priority with its own temp folder and HOME, so no test touches real renders
or caches. `YT_TEST_JOBS=4 npm test` sets the worker count.

## License

MIT
