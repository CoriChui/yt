# Read a cut as text, and see it on one sheet

Two cheap ways to look at a built cut before anyone opens frames one by one.

## The text view

`yt cut qa` writes a text file next to its report: `<output>/qa/cut-qa.txt` (the name follows the cut file). It is small, about 12 KB for a short cut. One block per beat:

- the beat number, label, timeline start and end, and whether it is footage, a graphic or a placeholder
- the voice line
- the word times, as `word@seconds` on the timeline, once the voice is timed (`yt audio retime`). Before that the top of the file says there are none yet.
- for a designed beat: the scene, its simple props, and when each item comes in
- the text OCR read on screen in that beat (at most 15 lines)
- the flags of that beat

The critic and the QA agent read this file first. They ask for a frame only where a claim has no match in it, for example a number the voice says that is not in the on-screen text.

The on-screen text comes from the OCR of the preview frames, cached by what is in each frame (`ocr-content-cache.json`). A `--changed` run keeps what the last run read for the beats it did not look at, while the beat's label is the same. A beat nobody has read yet says `(not read yet)`.

The code is `tools/roughcut/lib/qa-transcript.mjs`.

## The contact sheet of the built cut

```
yt storyboard --built
```

It takes one frame per beat from the built preview (the focus preview when there is one) at the middle of the beat. Each tile says the beat number and the timeline time, and the label. There is one image per 12 beats (`storyboard.sheetBeats`), written to `<output>/storyboard/<cut>-built-1.png`, `-2.png` and so on (`<cut>-built.png` when the cut fits one image).

It refuses a preview made from another cut list, like the QA step does: run `yt cut preview` first. It never touches the storyboard approval and never writes the paper edit. The plain `yt storyboard` is still the one to approve, because it shows source frames before anything is built.

It runs ffmpeg once per beat, so not while OBS records.
