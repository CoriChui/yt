# Draft quickly, and measure a shot while you build it

This is for the slow part of a motion test: looking at footage and at a shot you are building. It covers the heavy-job lock, proxies, `yt draft`, `yt motion measure`, the starter scenes and the one-ease setting.

## Why it was slow

One test round spent most of its time decoding 4K footage to cut contact sheets, while other sessions ran renders and test suites at the same time. The fix is to decode the big files once into small ones, look at those, and keep the machine from being overloaded.

## The heavy-job lock

At most two heavy jobs run at once across every session: renders, proxy builds, draft assembly and a full `npm test`. Renders also still hold the render lock, so only one render runs at a time. The code is `tools/core/lib/heavy-lock.mjs` and `tools/core/lib/render-lock.mjs`. A hand script that calls ffmpeg or node itself takes a slot with `yt job run --heavy` (see `run-a-long-job.md`).

- Slots are folders next to the render lock (`.heavy-slots`, or `YT_HEAVY_LOCK`). Each has an `owner.json`. A slot whose process is gone is taken over.
- A job that finds both slots taken waits and prints one line a minute saying who holds them.
- Before heavy work the lock looks at the 1-minute load average. Above 18 it waits up to 3 minutes for the load to drop, then goes on with a warning. It never waits for ever.
- `YT_HEAVY_MAX` changes the number of slots. `YT_HEAVY_LOCK_HELD=1` says the caller already holds a slot. `npm test` sets it for the tests it runs.
- A job that runs inside another job of the same process shares its slot.
- A test run with a file named, like `npm test -- tools/x/test/a.test.mjs`, is not a full run and takes no slot.

## Proxies

A proxy is a small copy of a source video: 360 pixels on the short side, 30 fps, every frame a keyframe, no sound. With every frame a keyframe a seek costs one small frame, not seconds of 4K.

- They live in `~/Movies/yt/_cache/proxies` (or `YT_PROXY_DIR`), outside git. The name has a hash of the source's path, size and change time, so an edited source gets a new proxy and the old one just sits there.
- They are built the first time a draft needs one, under a heavy slot, with the decoder capped at 2 threads. The code is `tools/motion/lib/proxy.mjs`.
- On one 100 s 1080p60 file the first build took about 18 s on a lightly loaded machine. Every later use costs milliseconds.
- Proxies are for drafts, stills and contact sheets only. A final render never reads one.
- Nothing deletes old proxies. How long to keep them is the owner's call.
- A still from a source seeks to the time and reads one frame (`proxyStill`). It never decodes the frames before it one by one.

## yt draft

```
yt draft shots.json [--out folder]
```

`shots.json` lists the shots in order:

```
{ "shots": [
  { "src": "~/Movies/yt/clip-a.mp4", "in": 12, "dur": 3, "label": "open" },
  { "src": "~/Movies/yt/clip-b.mp4", "in": 40, "out": 42.5 },
  { "src": "card.png", "dur": 2 }
] }
```

`in` is the second of the source the shot starts at. Give `dur` (how long it plays) or `out` (where it stops). A picture takes `dur` only. Paths are relative to the list file. A shot that runs past the end of its source stops the draft with the real length.

You get three files in the folder (`draft` next to the list by default):

- `draft.mp4`, silent, 640x360, 30 fps.
- `contact.jpg`, one labelled frame per shot, taken in the middle of the shot. More than 24 shots make more sheets.
- `plan.txt`, every shot by timeline time and where it came from. The same plan prints to the terminal.

Measured on a 15 s draft of six shots from one 100 s 1080p60 file: 0.4 s once the proxy existed, 18 s for the first run including the proxy. That is a measurement on a quiet machine, not a promise under load.

A draft judges cut rhythm, order and timing. It does not show blur, fine type or 60 fps feel. A 720p60 check still comes before the owner sees a cut.

## yt motion measure

```
yt motion measure <shot.mp4 | shot name> [--per-frame] [--json] [--width 1280] [--final]
```

Run it on every draft of a designed shot while you build. It reads every frame and prints a few lines. A shot name is looked up in the video folder's `motion.json` and measured from its draft render (`--final` for the final one). Lines that need a look start with `FLAG`:

- `blink`: up to 4 frames whose brightness or ink departs from a steady picture that is the same before and after.
- `blank` and `blank end`: frames with almost no ink in a shot that has ink elsewhere, mid-shot or at the end.
- `muddy`: frames with less than half the shot's usual contrast.
- `small text`: letter height under 2.5% of the short side.
- `edge`: ink within 30 px of the frame edge, with the time span.
- `empty area`: an empty rectangle over 30% of the frame at the fullest moment or near the end.

The other lines are brightness, ink share, frame-to-frame change and the biggest jumps, glyph heights, and how much of the frame the largest cluster of ink fills. Ink means pixels that differ from the frame's own backdrop, by luma only, so it finds things to look at and does not judge them. A hard cut shows up as a jump and sometimes as a muddy frame. Text height is the height of letter-shaped marks grouped by baseline, so a line of lower case reads smaller than its capitals.

On the 2026-11-20 swiss test, it flagged the blank end on most of the shots, and on the critic round's file it flagged the muddy frame at 3.93 s. Those files are not in the tests. The tests use small generated videos.

A video larger than 1280 wide is shrunk for the reading, and the pixel numbers are scaled back to the source.

## Starter scenes

`yt motion starters` lists three working scenes in `tools/motion/hf/`: `StarterDepth` (a 3D camera move with depth of field), `StarterLight` (light and material) and `StarterShader` (shader transitions). They were seeded from the 2026-11-11 showreel. Use one as a composition in `motion.json`, or read it as the working example. Each has a `starter.json`. All three are `unjudged`. The owner decides which count as judged starters, and writes the words in `judgedBy`. An agent never marks one judged.

A shader transition only shows in a real render, never in a still.

## One ease and one set of durations

In `video.json`:

```
"motionStyle": { "ease": "out", "durations": [0.25, 0.5, 0.9], "tolerance": 0.04, "why": "<the owner's words>" }
```

`ease` is a kit ease name (`tools/motion/lib/kit/ease.mjs`). A designed shot built from declarative tweens (`data-tween` on its page) is read back after it builds. A move that eases with another curve, or lasts a time that is not within the tolerance of one of the durations, prints a warning, and the render goes on. A linear opacity fade may stay linear, and tweens under 0.12 s are not checked. A scene that moves things with its own script instead of `data-tween` is not read.
