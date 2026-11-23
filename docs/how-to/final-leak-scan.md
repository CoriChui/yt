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

OCR results are cached by what is in the frame, in the same cache the gate uses (`qa/ocr-content-cache.json`). A second run on an unchanged preview reads nothing new.

## If it flags too much

Add nothing to a waiver, there is none. Narrow the setting instead: take an app out of `appNames`, or a file type out of `fileExts`, in the video's `video.json`. Then say so in the scratchpad.
