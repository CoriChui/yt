# Starting a night

Part of the night skill ([SKILL.md](SKILL.md)).

The night always starts. Run these first; anything red gets fixed, and what can't be fixed in 3 tries gets its fallback, a `pick`, and the night goes on.

| Red | Fix, then fallback |
|---|---|
| Permission prompt or a refused command | another allowed way to the same result; none: the beats that need it become placeholders. Never work around the refusal itself |
| The artifact's server is down | start it on a free port |
| Capture black or frozen | load wait, then the stepped clock, then a longer warm-up, then stills |
| Clone fails (key, credits, service) | `yt voice clone apply --dry-run` to see why; still failing: the guide voice, and the night is a draft |
| Guide voice fails | its Python and input format, then `yt`'s own `say` fallback |
| A test beat fails a check | fix it; still failing: simplest version, go on with the rest |
| Disk low | remove only files this night made; under 10 GB: shorter clips, no intermediates |
| On battery | go on, note it |
| OBS recording | voice, lists and checks first; renders when it stops. Never stop the owner's recording |
| Missing input (line, picture, build) | nearest one the files do have, `pick`; none: placeholder |
| Another session holds the folder | work in the copy, as always |

Tell the owner the reds in one line each if they are there. Don't wait for an answer.

1. `night init N --beats <all> --stop HH:MM --cap <M tokens>`. Not given: 07:00 (or 6 hours from now if that's less than 6 away) and 60. Don't ask.
2. Schedule a check every 10 minutes in this session with the prompt `/yt:overnight check N`. It fires only while the session is idle, so keep long jobs in the background and end the turn.
3. `caffeinate -i -s` in the background until the stop time. Check OBS (`yt rec status`), disk (30 GB), power, the artifact's server.
4. Work in a copy: `N/video` holds the cut, lines, `video.json` (output inside `N`; `preview.voice.engine: "guide"` only when the video has no `voice.clone.voiceId`, since then the guide voice is the night's voice and the night ends as a draft). The real video files are read only. Make it with `night copy <real video> N/video --link <folder> ...`: plain files are copied, and only folders no command writes into (captures, source media) are linked. Never symlink a single file: `yt storyboard --draft` wrote the real `paper-edit.md` through such a link. Run `night guard N/video` after the copy and before every build; it fails on a linked file or a link nobody asked for. `night` itself refuses to write through a link out of `N`. Copy any folder of the artifact you'll edit to `N/backup` first, then edit only behind a flag that is off by default.
5. Every command kind of the night once, for real: capture, render, the clone on one line (or the guide voice), draft, frame check. This is where permission prompts show.
6. Three beats end to end (a shot of the artifact, a designed shot, a still) through the checks below.
7. Tell the owner: start, stop, cap, what will be stand-ins, what is skipped, and whether the night can end final (clone on) or only as a draft (guide voice).
