# Run the final leak scan

The normal QA gate reads a frame every quarter second. The final scan reads every frame the picture changes in, once, before anything goes to the owner for the upload. It is for what must never be public: the machine's user name in a path, temp folders of the agent runtime, model names, leak words, app title bars and file listings.

## When it runs

- `yt build --final` runs it in the QA step. So does `yt cut qa --final`.
- A normal build does not. It only runs the cheap half, the props check.
- The props check (`privacy-props`) reads the text of every designed shot in `motion.json`, on every build. File references (`file:`, `image`, `src`) are not read, they are never shown as text.

## What it finds

Each hit is an error and cannot be waived. The message names the kind and the place, never the private text. Fix what is on screen: cover it with a solid patch in the surrounding colour, never a blur.

- home path: the user name or home folder inside an absolute path (the name is read from the machine at run time, it is not in any file).
- temp path: a temp folder of the agent runtime, such as the system temp root with the runtime's name and the user id, or a `.<runtime>/` folder.
- leak word: a word from the leak-words file (`privacy.leakWordsFile`), Latin whole words and other scripts anywhere in the line.
- title bar: an app name from `privacy.finalScan.appNames` in the top band of a footage frame, or a line matching `titlePatterns` (emulator ids and the like). Designed shots are not checked for title bars.
- file listing: an `ls -l` row, or three or more bare file names in one frame (`listingMin`, `fileExts`). A line of prose that names a file is not a listing.

Model and vendor names are fine on screen (owner, 2026-11-23). Only the bug-report scrubber still removes them, using `privacy.blurWords`, `privacy.finalScan.modelNames` and `packaging.vendorNames`.

## Settings

All in `config/defaults.json` under `privacy.finalScan`. A `video.json` can override any key.

- `fps`: `"all"` (default) keeps every frame that differs from the last kept one, so a new line of text always has its frame. A number reads a frame every 1/n seconds instead.
- `gapSec`: frames of one kind this close are one hit.
- `titleBand`, `appNames`, `titlePatterns`, `fileExts`, `listingMin`. `modelNames` adds names for the bug-report scrubber only.

## Speed

After a scan, the beats it read and found clean are remembered in `qa/<cut>-final-scan.json` (hashes only, no text). The next final scan reads the beats whose picture changed and skips the rest. The gate says how many beats it read and how many it reused.

`yt cut preview` hashes every finished frame of a beat, before the burned-in label and the encode, and writes the result next to the preview (`<preview>.pictures.json`). So a beat counts as changed when anything in its picture did: the recording, the in and out, the zoom, an overlay, a cover patch, a shot's new render, its length or the preview's size. A beat that only moved keeps its picture and is skipped. A longer label is a changed picture too, so a beat whose number gains a digit is read again.

Everything is read again when the leak words, the patterns, `privacy.finalScan`, `privacy.ocrLanguages`, `qa.pixels`, the OCR program, ffmpeg, macOS or the scan's own code changed. It is also read whole when the preview has no picture record (it was made by an older version), isn't from the current cut list or isn't the file the record was made for, and when the leak-words file can't be read.

A beat with a leak or another privacy flag, or with a frame the OCR couldn't read, is never remembered. A run that stops half way remembers nothing. A frame that can't be read is an error of its own, since nobody knows what is in it.

`yt cut qa --final --full-scan` reads every beat, and so does `yt build --final --all`.

Parts cached before this existed have no picture hash, so their beats are read every time until the part is made again. To fix that at once, delete `preview/parts` and build.

OCR results are also cached by what is in the frame, in the cache the gate uses (`qa/ocr-content-cache.json`). A frame that couldn't be read isn't kept there.

## If it flags too much

Add nothing to a waiver, there is none. Narrow the setting instead: take an app out of `appNames`, or a file type out of `fileExts`, in the video's `video.json`. Then say so in the scratchpad.
