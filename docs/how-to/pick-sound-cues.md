# Pick sound cues

The sound studio is a local page where you hear each cue of a cut over the preview and swap it for another sound on the spot. Use it after the voice is recorded and the cut is built, when the cues exist but you want to choose them by ear. How a cue is written, and how loud it may be, is in [add-sound-cues](add-sound-cues.md).

## The steps, in order

1. `yt audio sfx inbox` files the Freesound and Mixkit sounds you downloaded by hand from `~/Downloads` (`audio.sfx.downloads`) into the library. It reads each Freesound sound page once to check the licence, and files a sound only when the page says CC0. Anything else stays in Downloads and is listed with the reason. Nothing is deleted. A byte-for-byte copy of a filed sound goes to `raw/duplicates/`. It runs `index` itself when it filed something.
2. `yt audio sfx index` measures every file in the library with ffmpeg and writes `index.json`. It prints how many sounds it offers per source, and a `not offered` line for each file it skips, with the reason: `not a playable format`, `no licence record`, `licence record incomplete` (no licence, or neither a page URL nor a licence URL), `Freesound sound is not CC0`, `could not be read`, or `file missing` (in `manifest.json` but not on disk). A file cut into takes gets each take's own level. Run it again after you add sounds.
3. `yt audio sfx find soft click` searches the index by file and folder names only and prints the best matches, then a link to the same search on the Freesound website. `--limit N` changes how many it prints (default `audio.sfx.alternatives`, 8).
4. `yt build` makes the normal preview. The studio needs it.
5. `yt audio sfx studio [cut.json] [--port N]` opens the page. It prints a local address; open it in your browser.
6. `yt audio sfx apply [cut.json]` shows the picks as changes to the cut list. It writes nothing.
7. `yt audio sfx apply [cut.json] --write` writes them. Only the `sfx` key of `cut.json` changes.
8. `yt build` again, to hear the new cues in the preview and the timeline.

`index`, `inbox`, `studio` and `apply --write` refuse while OBS records, and the recording guard denies them too. Run them after `yt rec stop`. `find`, `list` and `apply` without `--write` are light and may run any time.

## What the page shows

Each cue of the cut, at its timeline time, with the file, gain and pitch. You can play the preview, swap a cue for one of the alternatives, change its gain or pitch, and hear it in place.

- It plays the preview without the library cues, and plays the cues itself in the page. Meme sounds stay in the preview and are not edited there.
- The cues follow the video's volume and mute. The video plays at normal speed only, since the cues are timed for it.
- After a swap, `Back to the cut's sound` puts the cue's original sound back, so you can compare the two.
- It refuses when the normal preview is missing or stale, and says to run `yt build` first.
- It saves every change as you make it, and the last change is saved when you close it.
- It listens on `127.0.0.1` only, on a random address, and stops after 60 idle minutes (`audio.sfx.studio.idleMinutes`). `--port` picks a port; the default lets the system choose one.

## Freesound, through the browser

The studio and `find` print a Freesound search link, limited to CC0 sounds of at most 6 seconds (`audio.sfx.freesound.maxSec`). Open it in your own browser, listen, and download the sound there. Then run `yt audio sfx inbox`. The tool uses no Freesound API and no key: the API's terms allow free use only for non-commercial projects, and the channel is monetized. So it uses the website search link, and reads the public sound page of each file you download. Only CC0 is filed, so no credit line is ever owed.

## Where the files live

- The library: `~/Movies/yt/sfx` (`audio.sfx.library`). Filed downloads sit in `inbox/<source>/` with a licence record each in `inbox/manifest.json`. The index is `index.json`.
- The cue folder: `~/Movies/yt/sfx/assets` (`audio.sfx.dir`). A cue's `file` is a name in this folder. A sound you pick from the library is copied here when you run `apply --write`. The first `apply --write` makes the folder, so a new Mac has none until then.
- The picks: `<output>/audio/sfx-picks.json`, per video. When a new set replaces old picks, the old file is moved aside to `sfx-picks.old-<YYYYMMDD-HHMMSS>.json`. Nothing is overwritten.
- The licence list: `assets/sfx/SOURCES.md` in the foundation repo.

## What goes in git

Only text. `assets/sfx/SOURCES.md` is committed, and `apply --write` adds a line there for each new sound (name, URL, licence, date). Commit that with the next foundation commit. No sound file is ever put in a repo.

`yt doctor` warns when the library folder, the index or the cue folder is missing, and when `SOURCES.md` lists a sound the cue folder lacks. A missing library or index is fixed by `yt audio sfx index`. A missing cue folder needs nothing until you pick a sound: the first `yt audio sfx apply --write` makes it. A sound `SOURCES.md` lists can be fetched again from its URL there.
