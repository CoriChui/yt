# Follow the flow

A video folder with `"flow": {}` in its `video.json` tells its session where the video stands and what comes next. You don't run anything. The session gets the stage list when it starts, one line when a stage changes, and (with `flow.drive` on) it is sent on when it stops with work left that isn't yours. A folder without `flow` works as it always did.

## Where it stops for you

- the picks: hook, title and thumbnail, voice lines, music, sound effects
- the storyboard, with the story brief shown beside it
- the final watch in Resolve
- art and other creative calls

You record, speak, upload, and say yes to every commit and push. Nothing there changes.

After an approved storyboard and after a finished build the session writes a handoff and stops, so you can clear it. A fresh session goes on from there.

## The stages

The stages are read from the files the tools already write (`tools/flow/lib/stages.mjs`), so nothing is ticked by hand: start, hook, title and thumbnail, story brief, data check, recording, moments, cut, voice draft, voice lines, storyboard, voice, music and effects, build and final watch, readings. Each one is done, stale, missing, failed, skipped, or waiting for you. A video planned in another file than `cut.json` names it in `flow.beats`.

## Switching it on

Add `"flow": {}` to `video.json` (new videos have it). The first run writes `flow/baseline.json`: the stages that are skipped because the video is past them, the stages taken as they are, and the voice lines that have no source yet. When there is anything in it the flow stays paused until you have seen it. Then say yes and the session runs `yt flow resume`.

Say "stop the flow" at any time. The session records your words with `yt flow pause`.

## What it may spend

10M token units between two of your messages and 150M on the whole video, counted the way `yt tokens` counts, and only for the steps the flow started. Over either it stops and says the number. Change them in `video.json`:

```
"flow": { "cap": { "between": 10000000, "video": 150000000 } }
```

## The commands, for agents

```
yt flow                                   the stages, the next step, what was spent
yt flow start <stage>                     before a step
yt flow end <stage>                       after it (--failed "<why>" when it could not be done)
yt flow pause "<the owner's words>"       the owner said to stop
yt flow resume                            the owner said to go on
yt flow accept <stage> "<owner's words>"  the owner takes a failed or stale stage as it is
```

A step that ends without its stage being done is a failed try. After two failed tries on the same inputs the stage waits for the owner. `flow/state.json` holds the runs and is not committed; `flow/baseline.json` is.
