# Test the motion of one part

Use this when the owner wants to see the motion of one part first, an intro for example, before it goes anywhere near the cut. It is a quick look, not a render the build uses.

## Mark the part

Give each shot of the part a `part` in `motion.json`:

```json
{ "name": "title", "composition": "Card", "part": "intro", "beat": 1, "props": { "lines": [{ "text": "Hi" }] } }
```

`part` is one plain word. `--part intro` picks every shot with it, in cut order: by the cut-list beat each shot draws, and a shot with no beat after those, in list order. A part name nobody uses stops with the list of the parts the file has.

## Run the chain

```
yt motion render --part intro --chain
yt motion render --only title,hook,reveal --chain
yt motion render --part intro --chain --full
```

Run it with `taskpolicy -c utility` and never while OBS records (`yt rec status`). Each shot goes through the normal render path, so the render lock, the OBS refusal and the cache all apply. A shot that did not change is kept, so a round after one note renders one shot and joins again.

The shots are joined in order into one silent mp4 at `<out>/chain/<part>.quick.mp4`, and a contact sheet at `<out>/chain/<part>.quick-joins.png` has one row per join: the last frame of the shot before on the left, the first frame of the shot after on the right. The same frames are kept as PNGs in `<out>/chain/<part>.quick-joins/`. The command prints both paths.

## Size

The default is quick: 640x360 at 30 fps, each shot in `<out>/quick/<name>.quick.mp4`. `--full` builds the chain from the normal 720p60 drafts instead (`<out>/<name>.draft.mp4`).

A quick render is for looking only. It lives in its own folder under its own name, so no build, preview or final picks it up, and `--final` and `--still` do not go with `--chain`. The chain never touches `cut.json`, the preview or Resolve.

## Join checks

Every join is a hard cut, because a transition lives inside its shot. The chain prints warnings, never errors:

- the backdrop changes across a join (one backdrop for the whole video)
- the brightness or one colour channel jumps across a join, from the mean colour of the two frames beside it (limits in `JUMP` in `tools/motion/lib/chain.mjs`, provisional)
- the shots carry more transitions than the video's budget (`motion.transitions.budget`); the count is for this part alone, so it is a lower bound for the whole video

A warning is a thing to look at on the sheet. It is not always wrong.

## The round

1. The owner asks to test the motion of a part first. The lead sends the motion designer.
2. The designer builds only that part's shots, runs the chain, and looks at the mp4 and the join stills.
3. The report gives the mp4, the sheet and the stills at each join, and the warnings.
4. Owner notes go back to the same designer unless it has compacted or sat idle over 5 minutes.
5. Nothing goes into the cut until the owner's verdict. Then the editor adds the beats.

The owner can run the same command with `! yt motion render --part intro --chain`.

Code: `tools/motion/render.mjs`, `tools/motion/lib/chain.mjs`. Tests: `tools/motion/test/chain.test.mjs`, `tools/motion/test/chain-render.test.mjs`.
