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

## Epidemic Sound

The channel pays for an Epidemic Sound subscription. Its sounds are good to use, with conditions:

- A video is cleared only if it is published while the subscription is active, and the channel is safelisted with Epidemic. Trial downloads are not cleared.
- So the licence is a subscription licence, not a forever one. The record says `Epidemic Sound subscription`, and the sound's SOURCES line carries that text, so the condition stays visible next to the file.
- Epidemic sounds never join the house set. The house page lists them without a star (`subscription: not for the house set`), the server refuses a star, and the export refuses one that got into `house.json`. The house set stays forever-licensed.
- They are offered everywhere else: `find` lists them, and the studio shows the licence in the alternatives row and in the current cue's line. `apply --write` copies the file into the cue folder and writes its SOURCES line with the licence and the track page.

Both routes end in the same command, `yt audio sfx add <file...> --source epidemic --id <epidemic id> --title "<title>" [--page <url>] [--kind sfx|music]`. It copies each file into `inbox/epidemic/` and appends a record to `inbox/manifest.json`: the licence text, the licence URL (`https://www.epidemicsound.com/licensing/`), the track page (from `--page`, else built from the id: `.../sound-effects/tracks/<id>/` for sfx, `.../track/<id>/` for music), the id, the title and the local date. `--kind music` files it as `epidemic-music`. Then it re-indexes.

The same rules as `inbox` apply. It never overwrites: a name clash gets ` (2)`, and a copy of a file already filed goes to `raw/duplicates/` with no new record. It reads the manifest first and refuses a broken one before anything is copied, and writes it atomically. It copies, so the source file stays where it was. It refuses while OBS records.

The MCP route: an agent downloads the track through the Epidemic MCP server, by track id, into a scratch folder. Then it runs `yt audio sfx add` on the file with that id and the track's title.

The browser route: download the sound on the Epidemic site (choose WAV or MP3 in your account preferences), then run `yt audio sfx add` on the file in `~/Downloads` with the id from the track page address. `yt audio sfx inbox` does not pick these files up. Epidemic's file names are not documented, so it cannot tell them from other downloads, and `add` is the only way in.

## Where the files live

- The library: `~/Movies/yt/sfx` (`audio.sfx.library`). Filed downloads sit in `inbox/<source>/` with a licence record each in `inbox/manifest.json`. The index is `index.json`.
- The cue folder: `~/Movies/yt/sfx/assets` (`audio.sfx.dir`). A cue's `file` is a name in this folder. A sound you pick from the library is copied here when you run `apply --write`. The first `apply --write` makes the folder, so a new Mac has none until then.
- The picks: `<output>/audio/sfx-picks.json`, per video. When a new set replaces old picks, the old file is moved aside to `sfx-picks.old-<YYYYMMDD-HHMMSS>.json`. Nothing is overwritten.
- The licence list: `assets/sfx/SOURCES.md` in the foundation repo.

## What goes in git

Only text. `assets/sfx/SOURCES.md` is committed, and `apply --write` adds a line there for each new sound (name, URL, licence, date). Commit that with the next foundation commit. No sound file is ever put in a repo.

`yt doctor` warns when the library folder, the index or the cue folder is missing, and when `SOURCES.md` lists a sound the cue folder lacks. A missing library or index is fixed by `yt audio sfx index`. A missing cue folder needs nothing until you pick a sound: the first `yt audio sfx apply --write` makes it. A sound `SOURCES.md` lists can be fetched again from its URL there.

## House sounds

The house sounds are the channel's regular sounds: taps, swishes, reveals, fails. You pick them once by ear from the library and reuse them in every video, and in outside projects through an export.

### Picking them

`yt audio sfx house [--max-len S] [--fade S] [--port N]` opens a local page, the same way the studio does. It needs an index (`yt audio sfx index`). It only plays files, so it runs while OBS records.

- One tab per kind: `tap, click, swish, whoosh, reveal, fail, impact, pop` (`audio.sfx.house.kinds`), plus any kind already starred. `Add kind` makes a new tab from a word; it stays after its first star.
- Each tab lists the kind's house sounds first, numbered the way export names them (`tap-1`, `tap-2`), then up to 16 library sounds whose names share a word with the kind (`audio.sfx.house.perKind`). The search box looks for other words inside the tab.
- Each row shows the name, source, licence, length and level, with Play and a star. A star puts the sound in the house set under that kind; a second click takes it out. The arrows move a house sound up or down. That order is the order of the export numbers.
- A subscription sound (its licence says "subscription") is listed without a star. The house set stays forever-licensed.
- A house sound that is no longer in the library says so, and can only be taken out.
- Stars from before kinds existed show in a `no kind yet` tab. Star each of them under a kind, then take it out there.
- `Play as the build plays it` plays every sound cut at `--max-len` seconds, with a linear fade over the last `--fade` seconds. It starts on when `--max-len` is given. A longer row says `cut at 0.9 s`; its length still shows the real one.

The stars live in `house.json` next to the index (`~/Movies/yt/sfx/house.json`).

### Exporting them

`yt audio sfx house export <folder> [--kinds a,b] [--max-len S]` writes the house sounds as `<kind>-<n>.wav` (48 kHz), numbered from 1 in star order, and a `SOURCES.md` with one licence line per file. A take is cut to its own span. It never overwrites: it refuses a folder that already has any `<kind>-<n>` file or `SOURCES.md`, and a folder inside a git repo. With `--max-len` nothing is cut, but sounds longer than it are named. It refuses while OBS records.

### For an outside build like nes-rebuild

nes-rebuild's episode 1 plays each effect cut at 0.9 s with a 0.1 s fade, and rotates through numbered files per role (`<role>-<k>.wav`), so swapping the files is enough. Pick with its trim, then export into a folder outside any repo, and point its `folder` setting there. `--kinds` limits the export to the kinds that build uses.

```
yt audio sfx house --max-len 0.9 --fade 0.1
yt audio sfx house export <folder> --max-len 0.9
```

nes-rebuild sets its own variants and gains. Nothing here hooks into its build.
