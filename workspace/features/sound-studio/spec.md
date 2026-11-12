# Spec: the sound studio, a local page to pick sound cues while the preview plays

Status: draft for the owner's approval.

## Intent

The owner wants to judge sound cues the way a viewer meets them: play the preview, hear each cue where it lands, and swap any cue for a better one on the spot. Today a cue is a line in `cut.json` (`sfx`), written by hand or by the editor agent from a description, and the only way to hear a change is a new `yt build`. Sounds also have to be found by hand on several sites, and each file needs a licence line in `assets/sfx/SOURCES.md` before a cue may use it.

The studio closes that loop. One local page plays the preview without its cues and plays the cues itself, so a swap is heard at once. Alternatives come from a local library of free, licensed sounds the owner has collected (about 670 so far), with a Freesound search for anything missing. Picks are saved as a proposal; one command shows them by timeline time and, on the owner's yes, writes them into the cut and files each new sound with its licence line.

Prior art the owner liked: the sound design in Kurzgesagt videos. It is custom made by a studio, so it cannot be copied; the lesson taken is a small family of soft sounds that belong together, each on a visual event, mixed low. The house set (below) serves that.

## Goals

- Play the cut and hear every cue at its timeline time, with the voice and the clips' own sound under it, the same as the preview the gate hears.
- Click a cue, hear alternatives one by one, pick one, hear it in place right away. Change its level, pitch and timing in small steps. Remove a cue, or add one at the playhead.
- Alternatives first from the local library (instant, offline). When nothing fits, one click opens a Freesound search in the browser, filtered to CC0 and short sounds; what the owner downloads there is filed into the library from Downloads with its licence record.
- Every sound offered has a licence record. A sound with no record is never offered.
- Picks never change `cut.json` by themselves. `yt audio sfx apply` shows the change by timeline time; `--write` (the owner's yes) copies each new sound into the cue folder outside the repo, adds its `SOURCES.md` line and updates the cut's `sfx` list.
- A small house set: sounds the owner stars are offered first everywhere, so videos keep one family of sounds.

## Non-goals (this round)

- CC BY sounds from Freesound (they need a credit line in the description). CC0 only for now.
- The Freesound API. Its terms allow it free only for non-commercial use, and this tool serves a monetized channel (owner's decision, 2026-11-12: search in the browser instead). The key saved in the Keychain (`yt-freesound`) is not used.
- Automatic download from any site. Mixkit, Pixabay and Kenney have no audio API or block scripts; the owner downloads in the browser. Filing from Downloads is in scope for Freesound and Mixkit files (their file names identify them); other sources are filed by the agent by hand, as done on 2026-11-12.
- Editing meme cues. They show on the lane, read only; memes still go through `/yt:memes`.
- A phone layout. The page is for the Mac (Comet). It may work on a phone; nothing is built for it.
- Waveform editing, cutting a sound by hand, fades beyond the existing tail.
- The editor agent choosing sounds by ear. It keeps writing cues by description; `yt audio sfx find` helps it pick a real file name.

## Anti-goals (a failure even if it works)

- A sound made or changed by an AI tool. Cues come from licensed files made by people (AGENTS.md).
- Any machine-learning model run over the Sonniss files: their licence forbids using them to develop or enhance AI. Search works from file and folder names only, for every source.
- Licensed sound files inside a git repo. Mixkit and Sonniss allow the sounds in videos but not handing out the files themselves, and the foundation may be shared one day (owner's decision, 2026-11-12). Only the licence list lives in the repo.
- `cut.json` changed without `apply --write`. One writer per file.
- Anything written into a raw folder or the library's `raw/` folder. From Downloads, only files recognised as Freesound or Mixkit downloads are moved out, and only by the filing step; nothing else there is touched.
- A music bed. The studio plays cues only.
- Levels that differ from the build: a cue must sound in the studio as loud as it will in the preview and the timeline.

## Constraints

- Node, no new runtime dependencies. ffmpeg for measuring and trimming, as elsewhere in the tools.
- The page is one HTML file served by a small local server, built like `yt cut review` (`tools/roughcut/review.mjs`): random token in the URL, stops after an idle time. Unlike review it listens on 127.0.0.1 only: it can write the picks file and move files out of Downloads.
- Heavy work (ffmpeg) refuses while OBS records, like every other tool (`isRecording`). The hook's heavy-command list gets the new commands that run ffmpeg.
- Times shown and stored are timeline times (`fmtTimeline`, `parseTime`), never preview times.
- Cue rules stay as they are: `gain` -60 to 0 dB (default -6), `pitch` -12 to 12, a fade tail of `audio.sfx.tailMs`, and each cue held at least `audio.sfx.maxBelowVoiceDb` (12) under the voice's peak (`limitCues`). Lint and the gate keep checking them.
- A cue's `file` stays a bare name in the cue folder (`readSfx`, config `audio.sfx.dir`), so the build, lint and the FCPXML only follow the new default folder.
- Plain words in every message and doc, no em-dashes (commit hook).

## Approaches considered

- **A. A sound lane on the storyboard page** (a file opened from disk). Smallest, but a page from disk can neither save picks nor file new downloads. Picks would be copied out by hand and new sounds filed in the terminal. Rejected: it misses "swap and hear at once" with a search.
- **B. A small local sound page with its own server** (`yt audio sfx studio`). Plays the cue-free preview and schedules cues itself, saves picks as you go, opens a Freesound search in the browser and files what was downloaded. **Picked by the owner.**
- **C. A sound mode inside the phone review page.** That page is built for notes on a phone; a sound editor would crowd it. Rejected.

## Decisions

### Where things live

- The library: `~/Movies/yt/sfx/` (config `audio.sfx.library`, default that path). Outside every repo.
  - `inbox/`: sounds offered by the studio, in folders per source (`kenney/`, `sonniss-gdc2026/`, `mixkit/`, `freesound/`).
  - `inbox/manifest.json`: one licence record per file (exists today, 669 entries): `file` (relative to `inbox/`), `source`, `pack_or_category`, `page_url`, `licence`, `licence_url`, `fetched`, and where there is one `licence_proof` (a licence file kept next to the sounds) or `mixkit_id`.
  - `raw/`: original zips and sounds not wanted. Never read by the studio.
  - `index.json`: made by `yt audio sfx index` (below).
  - `house.json`: the starred sounds, a list of library ids.
  - `assets/`: the cue folder. The sounds cues use, copied here by `apply --write`. Its default moves here from the repo's `assets/sfx/` (config `audio.sfx.dir`, new default `~/Movies/yt/sfx/assets`).
- The licence list stays in the repo: `assets/sfx/SOURCES.md` (new config `audio.sfx.sources`), with the lines under "## In the library" as today. It records what was used and where it came from; no sound file is committed. `yt audio sfx list` checks the cue folder against it. On a new Mac the folder starts empty and doctor says so; the lines carry the URLs to fetch the sounds again.
- The cut's cues: `cut.json` `sfx`, unchanged.
- The proposal: `<output>/audio/sfx-picks.json`, per video.

### The library index (`yt audio sfx index`)

Scans `inbox/`, joins each sound file with its manifest record, and writes `index.json`. One entry per offered sound:

- `id`: stable, from the relative path (and the region, below). Ids, not paths, travel between page and server.
- `file`, `source`, `pack`, `licence`, `licence_url`, `page_url`, `proof`.
- `durSec`, `peakDb` (ffmpeg, measured once; unchanged files keep their numbers, keyed by size and modification time).
- `words`: search words from the file name and its folders: split on `-`, `_`, spaces, dots and camelCase, lower case, numbers and words like "wav", "mixkit", "esm" dropped.
- `region`: for a long file that holds several takes (many Sonniss files), each take found by silence (ffmpeg `silencedetect`) becomes its own entry with `{ start, end }` and its own id. A file with one take, or any file under a few seconds, is one entry with no region.

A sound file with no manifest record is left out and listed at the end ("not offered: no licence record"). A record whose file is missing is listed too. The index never reads `raw/`.

`yt audio sfx find <words> [--limit N]` prints matches with id, length, source and licence; the editor agent can use it to choose a real file. It also prints the Freesound search link for the same words (below).

### Matching alternatives

For a cue, the panel lists up to 8 alternatives (config), in this order: house set sounds that share a word with the current sound, then other library sounds ranked by shared words and by length close to the current sound's. A search box replaces the words with the owner's. No model listens to the audio (anti-goals).

### The cue-free preview

The studio plays the cut's preview with the voice, the music bed (if any), the clips' own sound and the meme sound cues, without the library cues. `preview()` (`tools/roughcut/preview.mjs`) gets an option to leave the library cues out of the cue bed and keep the meme cues in it (they are read only on the page, so baking them in keeps them audible at their real level). The studio writes that copy to `<output>/preview/<cut>-nocues.mp4` from the cached parts, with the same stamp checks as review. It uses the focus flavour when the cut's current preview is the focus one. If the parts are missing or stale it says to run `yt build` first.

The studio is meant for after the voice is recorded, when cue levels can be held under the real voice. Before that it still works: the preview has no voice, levels play as written, and the page says they are not checked. A draft voice is not used.

### The page

- The player (cue-free preview) on top. Under it the **sound lane**: a ruler in timeline time, one marker per cue at its timeline time, the playhead. Meme cues show greyed and cannot be picked.
- While playing, the page plays each cue through Web Audio at its place in the preview (the same mapping as `toPreviewTime`), with its gain, its pitch as playback rate, and the fade tail. Playback rate also changes the cue's length, while the build keeps the length (`cueChain`); a cue with a pitch other than 0 shows "pitch: length differs slightly in the build" in the panel. Seeking or pausing reschedules. The level rule is the build's: a cue whose peak plus gain is above the voice's peak minus `maxBelowVoiceDb` is turned down to that ceiling, and the panel says so ("turned down 3.2 dB to stay under the voice"). With no voice yet, levels play as written and the page says they are not checked.
- Click a marker: the panel opens with the current sound (name, source, licence, length, play), its gain, pitch and time, and the alternatives. Each alternative plays on its own with one click and replaces the cue with "Use"; the change is heard at the next pass and the marker shows it changed. A star adds a sound to the house set.
- In the panel: gain (-30 to 0 dB in 1 dB steps), pitch (-12 to 12), time nudge (one frame steps, and a "set to playhead" button), Remove. Under the lane: "Add cue at playhead", which opens the panel with a search.
- A search box (local), **Search Freesound**, which opens the search in a new browser tab (below), and **Check Downloads**, which files new Freesound and Mixkit downloads and offers them in the list at once.
- Keys: Space plays and pauses, left and right go to the previous and next cue, Escape closes the panel.
- A status line: how many changes are not applied yet, and the command to apply them.
- Every change is saved to `sfx-picks.json` at once. Closing the page loses nothing.

### Freesound, through the browser

No API (non-goals). Freesound is searched and downloaded on its website, in the owner's browser, where the owner is logged in.

- **Search Freesound** (page) and `find` (terminal) build the website search link for the cue's words: `https://freesound.org/search/?q=<words>` with the filters for licence CC0 and a length limit (config `audio.sfx.freesound.maxSec`, default 6 s). The page opens it in a new tab. The builder checks the exact filter syntax against the live site.
- The owner listens there and downloads. Freesound names a download `<id>__<user>__<name>.<ext>`.

### Filing from Downloads (`yt audio sfx inbox`, and the page's Check Downloads)

Moves recognised sound downloads from `~/Downloads` (config `audio.sfx.downloads`) into the library inbox, writes each one's manifest record and indexes it.

- **Freesound** (`<id>__<user>__<name>.<ext>`): the licence is confirmed by reading the sound's public page `https://freesound.org/s/<id>/` once, the same page the owner downloaded from. Only CC0 is filed, to `inbox/freesound/`, with `page_url` that page, `licence` "CC0 1.0", the user name and the date. A sound with another licence, or a page that cannot be read, stays in Downloads and the reason is printed (and shown on the page).
- **Mixkit** (`mixkit-<name>-<id>.<ext>`): filed to `inbox/mixkit/` with the Mixkit Sound Effects Free License record, as on 2026-11-12. An exact copy of a file already filed (a second click on Download, `name (1).wav`) moves to `raw/duplicates/` instead.
- Anything else in Downloads is left alone. Nothing is deleted.
- It refuses while OBS records (indexing measures with ffmpeg).

### The proposal and `yt audio sfx apply`

- `sfx-picks.json` holds the cut's stamp when the studio opened, the cut's `sfx` list as it was, and the proposed list. A proposed cue names either a file already in the cue folder or a library id.
- `yt audio sfx apply` (no flags) prints each change by timeline time ("0:07.5 tick_001.ogg to kenney-ui-audio-click3.ogg, gain -9 to -12 dB", "1:12.0 added", "2:03.4 removed"), and the new sounds it would copy with their licences. It refuses when the cut changed since the studio opened (stamp), and says to open the studio again.
- `--write` (only on the owner's yes):
  1. copies each new library sound into the cue folder (`~/Movies/yt/sfx/assets/`) under a unique, readable name (`<source>-<pack>-<file name>`, lower case, plus `-take<N>` for a region; a region is cut out with ffmpeg to a 48 kHz wav), never overwriting a different file;
  2. adds its line to the repo's `assets/sfx/SOURCES.md` under "## In the library": `- name | page_url | licence | date`;
  3. writes the new `sfx` list into `cut.json` and nothing else in it;
  4. prints that `yt build` is next and that the new `SOURCES.md` lines belong in the next foundation commit (the sounds themselves stay out of git).
- `--write` refuses while OBS records (it may cut a region with ffmpeg).

### The house set

`house.json` in the library folder: library ids the owner starred, in order. Offered first in every panel and in `find`. Promoted house sounds keep their names, so videos reuse the same files.

### The recording guard

`yt audio sfx index`, `yt audio sfx inbox`, `yt audio sfx studio` (it makes the cue-free preview and measures levels) and `yt audio sfx apply --write` refuse while OBS records, with the usual sentence. They join the hook's heavy commands. `find`, `list`, `check` and `apply` without `--write` stay allowed. The page's Check Downloads gives the same refusal while recording.

### Config

New keys under `audio.sfx`, with defaults: `library` (`~/Movies/yt/sfx`), `sources` (the repo's `assets/sfx/SOURCES.md`), `downloads` (`~/Downloads`), `alternatives` (8), `studio.idleMinutes` (60), `studio.port` (0, any free port), `freesound.maxSec` (6). The default of `dir` changes to `~/Movies/yt/sfx/assets`. The schema and `yt doctor` learn them; doctor warns when the library folder, its index or the cue folder is missing, and when a `SOURCES.md` line has no file in the cue folder.

## Phases

1. The library: `index`, `find`, the house set file, the manifest reader, regions; the cue folder's new default and the separate `SOURCES.md` path.
2. Filing from Downloads: `inbox` for Freesound and Mixkit files, the licence check on the Freesound page, the search link.
3. The cue-free preview option in `preview()` (library cues out, meme cues in).
4. The studio: server, page, lane, panel, picks file.
5. `apply` and `apply --write`.
6. Docs and the hook list: a how-to for the studio, `add-sound-cues.md` and `SOURCES.md` updated (its "To fetch" list is done: those packs are in the library).

Each phase ends with its tests passing and the full suite green.

## Tests

- Words: file and folder names split as described; ids stable across runs.
- Index: fixture sounds made with `ffFixture` (lavfi), a manifest with one missing record and one missing file; the index offers only recorded files and lists both problems. A two-take fixture becomes two regions.
- Ranking: house first, then shared words, then length.
- Filing: a temp Downloads folder with a Freesound file, a Mixkit file, an exact duplicate and an unrelated file; a fake page reader returning CC0, CC BY and an error. Only the CC0 Freesound file and the Mixkit file are filed, with correct records; the duplicate goes to `raw/duplicates/`; the CC BY file, the unread one and the unrelated file stay. The search link carries the CC0 and length filters.
- Preview: the cue-free option leaves the library cues out, keeps the meme cues, the voice and the music; the stamp checks hold.
- Server: the token is required, it listens on 127.0.0.1 only, ids not paths (a path in a request is refused), it serves only the library, the cue folder and the preview, it stops when idle, it refuses while recording.
- Folders: with the new defaults, `readSfx`, `yt audio sfx list` and the build find cue files in the cue folder and licence lines in the repo's `SOURCES.md`.
- Page: the mapping from timeline to preview matches `toPreviewTime` for sped beats; the level rule matches `limitCues` for the same numbers.
- Apply: the diff text by timeline time; refuses on a changed cut; `--write` copies, names, cuts a region, adds `SOURCES.md` lines, never overwrites, changes only `sfx` in `cut.json`; the result passes `readSfx` and `yt audio sfx list`.
- Hook: the new heavy commands are denied while recording, `find` is not.

## Left to the builder

The silence thresholds for regions, the exact ranking weights, the page's look within the house style (light and dark), the stop words for search, and how the page draws the lane.

## Owner's decisions (2026-11-12)

- Approach B, the local sound page.
- No Freesound API: search and download in the browser, filed from Downloads (answer "1a").
- Sound files stay out of the repo; only `SOURCES.md` is committed (answer "2").

## For the owner to check (calls made by the lead)

- Freesound is CC0 only for now.
- The page is for the Mac only, and listens on this Mac only (not the phone).
- Adding and removing cues on the page are in, not only swapping.
- A star builds a house set that is offered first.
- Promoted sounds are named `<source>-<pack>-<file name>` in the cue folder.
- The studio plays its own cue-free copy of the preview, made from the cached parts after `yt build`. Meme sounds stay in it, at their real level.
- A pitched cue plays slightly faster or slower on the page than in the build, and the panel says so.
- The studio is meant for after the voice recording; before it, levels are not checked.
- Filing a Freesound download reads that sound's public page once to confirm it is CC0.
