# Preview options before choosing

Use this when a beat or a stretch could be done two or three ways and you want to see them before anyone renders one. A sketch preview takes a minute or two. A real render of each option takes about 25.

```
cd <video folder>
yt build                                   # the sketch reads the cut's preview video
yt cut preview preview-options.json        # a spec with "options" makes the page
yt cut preview preview-options.json --no-voice
```

`yt cut preview` looks at the file. A cut list (it has `beats`) makes the preview video, as before. A spec (it has `options` and no `beats`) makes the sketch page. Nothing else changes.

## What you get

One page, `<output>/previews/<slug>/index.html`. It opens from disk and needs no server. For each option:

- Its idea sentence, if the option has an `idea`: one line under the heading, above the clips. For a motion shot it is the sentence the shot is built from (see [design a motion shot](design-a-motion-shot.md)). An option without one shows no line.
- A pacing strip: the cut as it is now, and the cut with the option's sketches in place of the beats it replaces. Block colours are the beat kinds (`shows`), a diamond marks a peak.
- The beats as they are now: a clip of the cut's preview and a still of each, with the same draft voice.
- The sketches, rough and hand-drawn, each with its seconds, its voice line and its check badge.
- A boardomatic: the sketches at their real seconds, the voice line as a subtitle, over a draft voice (macOS `say`).
- The option's check badge: holds, fails or not checked yet. A failing option stays on the page, marked, at the bottom.

A voice line that needs more time than its sketch has is flagged on the page and in the terminal. That means the seconds in the spec are too short for the words.

## Notes on the page

Under the options there is a notes box. Pin a frame of the current clip or of the sketch, write the note, add it, and copy all of them as one numbered batch with timeline times. See [review notes](review-notes.md).

## Steps

1. Fact-check the claim an option makes first (a log, a re-run of the real code). Put the source in the option's `check.source`. A checked option without a source is refused.
2. Write the spec. See [the spec format](../reference/preview-spec.md). Start from the beats the option replaces; `keptBeat` in `tools/roughcut/sketch.mjs` makes a panel that keeps a beat as it is, if you build the spec with a script.
3. Run the command. Look at the strip first, then each option.
4. The owner picks. Then change the cut list and run `yt build`.

## It refuses when the preview is not this cut

The "now" pictures come from the cut's preview video. The sketch stops, and says why, when:

- there is no preview yet (run `yt build`);
- the preview was made from another cut list (its stamp is not the cut list's now);
- the preview and the cut list differ in length by more than `preview.maxLengthDiffSec` (0.5 s). A build running at that moment is the usual cause. Never build a sketch while a build runs.

It also stops while OBS records, like a build. It never writes `next-import.lua` or any other import file, never touches Resolve and never edits the cut list. The page carries the cut list's stamp (`index.html.cut-stamp.json`), and its footer says which one.

## Look and voice

Both come from config, so a video can change them in `video.json`.

- `look.sketch`: `paper`, `ink`, `graphite`, `rule`, `font`; `colors`, the names a part may use (`"color": "fail"`; any other value is read as a CSS colour); `kinds`, the strip colour of each `shows` kind; `peaks`, which colour name marks which peak.
- `preview.voice`: the macOS voice `name` and its `wpm`. Set `preview.voice` to `null` for a page with no voice. `preview.leadSec` is the pause before a line.

Colour names carry no meaning of their own. Give each one a meaning for your video and keep it for the whole video.

## Where things land

- Page and stamp: `<output>/previews/<slug>/`.
- Cached voice lines, stills and clips: `<output>/previews/.cache/`. Safe to delete.
- One line per run in `<output>/build/timings.jsonl` (kind `sketch`).
