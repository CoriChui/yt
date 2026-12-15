# Pick sound cues

The sound studio is a local page where you hear each cue of a cut over the preview and swap it for another sound on the spot. Use it after the voice is recorded and the cut is built, when the cues exist or the sound plan has proposed some, and you want to choose them by ear. How a cue is written, and how loud it may be, is in [add-sound-cues](add-sound-cues.md).

## The steps, in order

1. `yt audio sfx inbox` files the Freesound and Mixkit sounds you downloaded by hand from `~/Downloads` (`audio.sfx.downloads`) into the library. It reads each Freesound sound page once to check the licence, and files a sound only when the page says CC0. Anything else stays in Downloads and is listed with the reason. Epidemic Sound downloads (`ES_<title> - Epidemic Sound.wav`) are filed too, under a subscription licence; see [Epidemic Sound](#epidemic-sound). An Epidemic download of 20 s or more (`audio.music.minSec`) is music: it stays in Downloads with the line `music: run yt audio music inbox`, which files it into the music library ([pick-music.md](pick-music.md)). Nothing is deleted. A byte-for-byte copy of a filed sound goes to `raw/duplicates/`. It runs `index` itself when it filed something.
2. `yt audio sfx index` measures every file in the library with ffmpeg and writes `index.json`. It prints how many sounds it offers per source, and a `not offered` line for each file it skips, with the reason: `not a playable format`, `could not be read`, or `file missing` (in `manifest.json` but not on disk). A file cut into takes gets each take's own level. Run it again after you add sounds. A file with no record, or an incomplete one, is offered too: no licence record is required (owner, 2026-12-15: "remove this license feature we are 30 subs channel what are you talking about").
3. `yt audio sfx find soft click` searches the index by file and folder names only and prints the best matches, then a link to the same search on the Freesound website. `--limit N` changes how many it prints (default `audio.sfx.alternatives`, 8).
4. `yt build` makes the normal preview. The studio needs it.
   Optional: `/yt:sfx` in the video folder writes a sound plan first. It picks the story moments that earn an effect, inside the budget, and files 2 to 4 candidate sounds for each (house set, library, then Epidemic). It writes `<output>/audio/sfx-proposal.json` and never picks a sound (`agents/sound-designer.md`).
5. `yt audio sfx studio [cut.json] [--port N]` opens the page. It prints a local address; open it in your browser.
6. `yt audio sfx apply [cut.json]` shows the picks as changes to the cut list. It writes nothing.
7. `yt audio sfx apply [cut.json] --write` writes them. Only the `sfx` key of `cut.json` changes.

For a Short, give its list to the studio, `apply`, `check` and `moments`: `yt audio sfx apply shorts/<name>/cut.json`. The picks, the sound plan (`sfx-proposal.json`) and the tones then live in the Short's own output folder, and the long video's are never read or written. The library and the cue folder stay shared, so a Short's cues are files of the same folder.
8. `yt build` again, to hear the new cues in the preview and the timeline.

`index`, `inbox`, `studio` and `apply --write` refuse while OBS records, and the recording guard denies them too. Run them after `yt rec stop`. `find`, `list` and `apply` without `--write` are light and may run any time.

## What the page shows

Each cue of the cut, at its timeline time, with the file, gain and pitch. You can play the preview, swap a cue for one of the alternatives, change its gain or pitch, and hear it in place.

- It plays the preview without the library cues, and plays the cues itself in the page. Meme sounds stay in the preview and are not edited there.
- The cues follow the video's volume and mute. The video plays at normal speed only, since the cues are timed for it.
- After a swap, `Back to the cut's sound` puts the cue's original sound back, so you can compare the two.
- Each cue has a `Story moment` field: the few words that say what it marks. A new cue needs one before a sound can be used, and `yt cut lint` fails a cue without one. A moment typed here is saved with the cue and written by `apply --write`.
- The sound plan's proposed cues are dashed green marks on the lane. Click one to open it as a new cue with its moment and role filled in; its candidates come first in the alternatives, marked `(proposed)`. Use makes it a cue, and its dashed mark goes. A proposed cue you don't use is not written anywhere.
- Under the lane, the budget (`audio.sfx.budget`): the effects in the cut against how many it may have, then one box per minute with its count and its cap (6 in the first minute, 8 after). A minute over its cap is red. Meme cues and cues with a `sound-budget` waiver are not counted. See [add-sound-cues](add-sound-cues.md#the-budget).
- It refuses when the normal preview is missing or stale, and says to run `yt build` first.
- It saves every change as you make it, and the last change is saved when you close it.
- It listens on `127.0.0.1` only, on a random address, and stops after 60 idle minutes (`audio.sfx.studio.idleMinutes`). `--port` picks a port; the default lets the system choose one.

## Freesound, through the browser

The studio and `find` print a Freesound search link, limited to CC0 sounds of at most 6 seconds (`audio.sfx.freesound.maxSec`). Open it in your own browser, listen, and download the sound there. Then run `yt audio sfx inbox`. The tool uses no Freesound API and no key: the API's terms allow free use only for non-commercial projects, and the channel is monetized. So it uses the website search link, and reads the public sound page of each file you download. Only CC0 is filed, so no credit line is ever owed.

## Epidemic Sound

The channel pays for an Epidemic Sound subscription. Its sounds are good to use, with conditions:

- A video is cleared only if it is published while the subscription is active, and the channel is safelisted with Epidemic. Trial downloads are not cleared.
- So the licence is a subscription licence, not a forever one. The record says `Epidemic Sound subscription`, and the sound's SOURCES line carries that text, so the condition stays visible next to the file.
- Epidemic sounds never join the house set. The house page lists them without a star (`subscription: not for the house set`), the server refuses a star, and the export refuses one that got into `house.json`. A house export never includes an Epidemic sound.
- They are offered everywhere else: `find` lists them, and the studio shows the licence in the alternatives row and in the current cue's line. `apply --write` copies the file into the cue folder and writes its SOURCES line.
- Epidemic WAVs are 96 kHz stereo, some 32-bit float, and a few peak above 0 dBFS. The index, the studio and the preview handle that; nothing needs converting first.

Neither Epidemic's search nor its download gives a track page address, so the records have no page. A record made by `add` has `page_url: null` and `licence_proof: "epidemic sfx id <uuid>"` (`epidemic music id <uuid>` for music). The id is a UUID, like `efe0683e-4f9a-4958-845a-33fc1b11000c`. The SOURCES line then uses the licence page as its URL and puts the proof after the licence: `Epidemic Sound subscription (epidemic sfx id <uuid>)`. The line never carries an empty field or the word null.

### The MCP route

An agent downloads the track through the Epidemic MCP server, by track id, into a scratch folder. Then it runs `yt audio sfx add <file...> --source epidemic --id <uuid> --title "<title>" [--page <url>]`. Music doesn't go here: it goes to the music library with `yt audio music add` ([pick-music.md](pick-music.md)).

- It copies each file into `inbox/epidemic/` and appends a record to `inbox/manifest.json`: licence text, licence URL (`https://www.epidemicsound.com/licensing/`), the id, the title, the proof and the local date. Then it re-indexes.
- `--page` is only for an address you really have, and only `https://www.epidemicsound.com/...` is accepted. Then `page_url` and the proof are that address.
- `--kind music` refuses and names `yt audio music add` instead. Tracks it filed as `epidemic-music` before the music library existed stay in the sound library and are left out of the sound alternatives. To use one as music, run `yt audio music add` on its file in the sound library's `inbox/epidemic/`, with its id and title. It copies the file, so the old record stays as it is.
- Only sound files (wav, mp3, ogg, flac, m4a) are taken. It never overwrites: a name clash gets ` (2)`, and a copy of a file already filed goes to `raw/duplicates/` with no new record. It copies, so the source file stays. The manifest is read first and a broken one refuses before anything is copied. It is written atomically. If a copy fails part-way, what was copied is recorded and indexed, and the half-written file of the failed copy is removed. If the manifest itself cannot be written, the error says which files were copied and not recorded. It refuses while OBS records, and the recording guard denies it too.

### The browser route

Download the sound on the Epidemic site and run `yt audio sfx inbox`. Epidemic names the file `ES_<title> - Epidemic Sound.wav` (or `.mp3`), and inbox files it into `inbox/epidemic/` with the title from the name, `epidemic_id: null` and the proof `epidemic download, id unknown: <file name>`. It lists it as `filed without an Epidemic id`. A music track's download is named after its artist (`ES_<title> - <artist>.wav`); it is 20 s or more, so it is left for `yt audio music inbox`. A stem (`ES_<title> STEMS <STEM> - <artist>.wav`) is left in Downloads for `yt audio music stems`.

To give it the id, run `yt audio sfx add <the filed file> --source epidemic --id <uuid> --title "<title>"` on the file in `inbox/epidemic/`. Inbox prints the command. Because the bytes are the same as the filed file, `add` writes the id and the proof on that record instead of making a copy. The sound is offered either way; the id only completes the record.

## Where the files live

- The library: `~/Movies/yt/sfx` (`audio.sfx.library`). Filed downloads sit in `inbox/<source>/` with a licence record each in `inbox/manifest.json`. The index is `index.json`.
- The cue folder: `~/Movies/yt/sfx/assets` (`audio.sfx.dir`). A cue's `file` is a name in this folder. A sound you pick from the library is copied here when you run `apply --write`. The first `apply --write` makes the folder, so a new Mac has none until then.
- The sound plan: `<output>/audio/sfx-proposal.json`, per video, from `/yt:sfx`. `yt audio sfx moments` counts it with the cut's own cues. It carries the cut's stamp; after a retime, tighten or beat change, `moments` and the studio say the plan is old (its times may be off), and `/yt:sfx` makes a new one.
- The picks: `<output>/audio/sfx-picks.json`, per video. When a new set replaces old picks, the old file is moved aside to `sfx-picks.old-<YYYYMMDD-HHMMSS>.json`. Nothing is overwritten.
- When the cut changes but its sound cues do not (a voice edit, a retime), your picks stay. A pick on a beat whose start did not move is untouched. A pick on a beat that moved goes with the beat, and the studio prints one line for it so you can confirm it. Picks made before the file recorded beat times are kept as they are, with a line saying their time is not confirmed.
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

## A voice line edited before the retime

`yt cut preview` (and so the studio's own preview) no longer stops when a beat's voice line changed since the voice was timed. It plays that beat on the old timing and puts one warning in its output naming the beats. Pick sounds on it, then run `yt audio retime` before the build: `yt build`, the timeline and the audio steps still refuse a changed line. After the retime your picks follow their beats (see above).
