# Pick the pace

How fast a video cuts depends on the video. A montage can run on 1 s shots. Game or screen footage the viewer has to follow needs time to read (owner, 2026-12-12: "drop the rule globally, it may vary from video to video"). So the pace is a per-video pick, not a channel rule.

## The three paces

The numbers are in `config/defaults.json`, under `story.paces.levels`. They are provisional picks.

- fast: the median shot is 3 s or less and at least 30% of shots are under 2 s. This was the Agent Devlog channel's old fixed pace.
- medium: the median shot is 5 s or less and at least 15% of shots are under 2 s.
- slow: the median shot is 8 s or less. No minimum of short shots.

## Where it is asked

At the storyboard stop, where the owner already sees the story brief. The lead shows all three with its own pick and one reason:

```
yt pace --pick slow --because "the game footage needs time to read"
```

When the owner answers, record their words:

```
yt pace set slow --words "<their words>"
```

That writes `pace` and `paceWhy` in `video.json`. `yt pace clear` takes it back out. `yt storyboard` and `yt storyboard approve` remind the lead while no pace is set, `yt flow` names it in the storyboard step, and `yt doctor` warns.

## What reads it

`yt cut story` takes `shotMedianMaxSec` and `shortShotMinPct` from the pace (rule `shot-length`). With no pace set it warns once and uses medium, not fast. A cut's own `story.thresholds` in `cut.json` still win, so one video can tune a number without changing its pace.

There is no per-part pace. The check reads the whole cut. A fast hook inside a slow video would need a part marker on the beats first, and nothing has asked for it yet.

To change the numbers, edit `story.paces.levels` in `config/defaults.json` (or a channel's config), and replace them with a `yt study` reading or the channel's own retention data when there is one.
