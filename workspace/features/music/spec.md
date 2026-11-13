# Spec: music, a music lane in the studio, ducking under the voice, music cues as clips in Resolve

Approved by the owner on 2026-11-13, with the defaults below.

Status: approved.

## Intent

The owner asked (2026-11-13): "The music project: a music lane in the studio, using Epidemic; music ducking under your voice; music cues as separate clips in Resolve." The work should run in the background: an agent finds and files candidate tracks, and the owner only listens and picks.

What exists today:

- `cut.json` `music` places cues by beat (`tools/roughcut/lib/music.mjs`): `{ src, from, to, gain, fadeIn, fadeOut, in }`. The preview and the timeline get one bed file as long as the timeline (`musicBed`).
- The bed lands in Resolve as one clip on lane -1 (`tools/roughcut/lib/fcpxml.mjs`). It can't be moved or trimmed per cue. Effect cues are already one clip each on lane -3; that is the model.
- `docs/how-to/add-music.md` says ducking is done in Resolve by hand. Nothing ducks the music in the preview.
- `yt audio sfx add --kind music` files an Epidemic track into the sound library as `epidemic-music`, with a subscription licence record. Nothing else knows about music.
- AGENTS.md, "Look and sound": "No music bed under the voice unless the owner asks."

This spec adds a music library, a music lane in the sound studio, one ducking envelope shared by the preview, the studio and Resolve, one Resolve clip per cue, and an agent step `/yt:music` that proposes candidates.

## Goals

- A music library outside the repo, with a licence record per track that carries the subscription condition.
- Downloads are converted once to 48 kHz with no clipping, so the preview, the studio and Resolve play the same file.
- The studio shows the cut's music cues on their own lane under the sound lane and plays them itself, with their fades and ducking, over a preview with no music bed.
- In the studio the owner can swap a cue's track, try another in-point, drag its start and end beats, set its level and fades, hear the duck, and go back to the cut's own music. Picks are saved; `yt audio music apply` shows them and `--write` writes them.
- Music goes down while the owner speaks and comes back in the pauses. The envelope comes from the voice's word times, so the preview, the studio and Resolve agree.
- Music plays under the voice only where the owner asked, marked per cue with `underVoice: true`. Lint warns about a cue that overlaps the voice without it.
- In Resolve each music cue is its own clip with its in-point, length, fades and duck.
- `/yt:music` picks the spots that need music, searches Epidemic, files 3 to 5 candidates per spot and offers them in the studio. The owner picks. Agents never pick.
- The final checks know when a video uses subscription music.

## Non-goals (this round)

- Music from any source other than Epidemic Sound. The library format allows other sources later; this round files Epidemic only.
- Epidemic's voiceover tools. Never used.
- A music house set or any export of music. Subscription tracks never become house assets (below).
- Beat detection, tempo matching, or cutting a track to the beat by analysis. `EditRecording` (Epidemic's own edit) is the only way a track gets a new length.
- Cues placed off beat boundaries. `from` and `to` stay beat numbers; the in-point (`in`) is the fine control.
- Crossfades between two cues beyond what their own fades give.
- Live audio analysis for ducking (sidechain on the real signal). The envelope is computed from word times.
- Stems (Epidemic offers stems for some tracks). Later, if the owner wants them.
- A phone layout for the studio.

## Anti-goals (a failure even if it works)

- Music under the voice without the owner's ask.
- An agent choosing the track that goes in the cut. Agents propose; only the owner's click in the studio, then `apply --write`, puts a track in `cut.json`.
- A music file in a git repo, or an Epidemic track copied into the house set, a house export, or any folder handed to another project.
- The preview, the studio and the Resolve timeline playing different levels for the same cue. One envelope function feeds all three.
- A ready file that clips. Epidemic downloads can peak above 0 dBFS; conversion turns them down, never clips them.
- Any AI vendor or model name in a music record, a SOURCES line or the packaging.

## Approaches considered

- **A. A music lane in the existing sound studio, per-cue Resolve clips, an envelope from word times.** One page for all sound, one server, the same picks and apply pattern the sound cues use. The page grows, and the preview copy loses its music bed as well as its library cues. **Recommended.** The owner judges sound as a whole: effects and music are heard together, as the viewer hears them.
- **B. A separate music page (`yt audio music studio`).** Cleaner code split. But effects and music can't be heard together while picking, and a second server and page repeat most of the studio. Rejected.
- **C. Keep the one bed and duck in Resolve.** A sidechain compressor set up by hand in Fairlight per video. No code, but the preview and the QA gate never hear the duck, the owner sets it up again every video, and the bed still can't be moved per cue. Rejected: it is what we have now.

For the Resolve side there is a second choice, inside A:

- **A1. Volume keyframes in the FCPXML** on a clip that points at the whole ready track. Trimming in Resolve has the rest of the track as handles, and the duck is visible and editable as a volume curve.
- **A2. A pre-rendered ducked file per cue** (fades, gain and duck baked in), placed as a plain clip. Sounds right in any Resolve version, but the duck can't be edited there and a trim has no handles.

Recommended: build both behind one setting, `audio.music.resolveVolume` (`keyframes` or `baked`). The default is `baked` until a probe import shows that this Resolve version reads the keyframes; then the default flips to `keyframes` and a decision record says so. See "Resolve" below.

## Decisions

### The music library

A separate library: `~/Movies/yt/music/` (config `audio.music.library`). Not the sound library with `kind: music`.

Why separate:

- The sound index cuts long files into takes by silence (`detectRegions`). A track with a quiet break would be cut into pieces.
- Sound alternatives are ranked by words and length close to a short cue. Three-minute tracks would crowd them.
- Music needs fields sounds don't: BPM, moods, genres, the converted ready file, and the gain applied to stop clipping.
- The record shape stays the same as the sound library's, so `licenceProblem`, `sourceFields` and the manifest reader are reused.

Layout:

- `inbox/epidemic/`: the downloads as they came (96 kHz, maybe 32-bit float). Never changed.
- `inbox/manifest.json`: one record per download. Fields as the sound library (`file`, `source`, `pack_or_category` `epidemic-music`, `licence` "Epidemic Sound subscription", `licence_url`, `page_url` (null), `licence_proof` "epidemic music id <uuid>", `epidemic_id`, `title`, `fetched`), plus `ready`, `bpm`, `moods`, `genres`, `edit_of` (the original id when the track came from `EditRecording`), `target_sec` (its asked length), `trim_db` (how much conversion turned it down, 0 or less).
- `ready/`: the converted files, `<title slug>-<first 8 of id>.wav`, 48 kHz stereo 24-bit PCM. This is what cuts point at. The sample peak is at most `audio.music.peakDb` (-1 dBFS): conversion measures the source and turns it down by what it needs (recorded as `trim_db`), then measures the result again.
- `index.json`: one entry per track (no takes): `id` (a stable hash of the inbox path, as the sound index's `entryId`; the Epidemic id is a field, since an edited version shares its original's id), `ready`, `title`, `durSec`, `peakDb`, `lufs` (integrated), `bpm`, `moods`, `genres`, `words` (title, moods and genres), licence fields.

Epidemic tracks never become house assets. The music library has no house set. `isSubscription` already keeps them out of the sound house set and its export; a test makes sure a music record can't get there either.

### Filing

- **Agent downloads** (through the MCP, by id): `yt audio music add <file> --id <uuid> --title "<title>" [--bpm N] [--moods a,b] [--genres a,b] [--edit-of <uuid> --target-sec S]`. It copies the file into `inbox/epidemic/`, converts the ready file, appends the record and re-indexes. It never overwrites; a byte copy of a filed track goes to `raw/duplicates/`; a name clash gets " (2)". It refuses while OBS records.
- **Owner's browser downloads**: `yt audio music inbox` moves Epidemic files from `~/Downloads` (`ES_` names, as `yt audio sfx inbox` knows them) that are at least `audio.music.minSec` (20 s) long into the music library, with `epidemic_id: null` and the proof `epidemic download, id unknown: <file name>`. It prints the `music add` command that adds the id, as sfx inbox does. `yt audio sfx inbox` leaves `ES_` files of 20 s or more alone and says to run `yt audio music inbox`.
- `yt audio sfx add --kind music` stops filing into the sound library and says to use `yt audio music add`. Records it made before stay where they are and are left out of sound alternatives; the how-to says how to file them again.

### Licence lines

Music files are not copied anywhere on apply; the cut points at the ready file. The licence list is `assets/music/SOURCES.md` in the foundation repo (config `audio.music.sources`), same format as the sound list, under "## In the library". `apply --write` adds one line the first time a track is used:

`- <ready name> | https://www.epidemicsound.com/licensing/ | Epidemic Sound subscription (epidemic music id <uuid>) | <YYYY-MM-DD> | publish only while subscribed, on a safelisted channel`

The fifth field is the condition. `parseSources` ignores fields past the fourth, so the existing reader keeps working.

### The cut list

`music` cues keep their fields and gain one: `underVoice` (boolean, default false). The schema and `readMusic` learn it, and it counts in the cut stamp and the storyboard's music hash.

Media keys for library tracks are `music-<title slug>`, pointing at the ready file (`~/Movies/yt/music/ready/<name>.wav`). A clash gets `-2`.

### Ducking

One envelope per cue, a list of points `{ t, db }` on the timeline, made by one pure function in `tools/audio/lib/music-duck.mjs`. It has no imports so the studio page can embed it, as the studio's math is embedded today.

- **Speech intervals** come from the voice's word times: the heard words of the timed recording (`retime.json` names the words file), each word moved to the timeline with its voice piece's `toTimeline`. Before the voice is recorded, a draft preview uses its draft voice's pieces as whole intervals. With no voice at all there is nothing to duck.
- Intervals closer than `minPauseSec` are merged: the music stays down through short pauses and comes back only in real ones.
- Around each merged interval the level ramps down over `attackSec`, ending at the first word, and back up over `releaseSec`, starting at the last word's end.
- A cue with `underVoice: true` goes down by `depthDb` under speech. A cue without it goes down to `floorDb` (silent) under speech. So intro and end music never plays under the voice by mistake: it gets out of the way when the voice comes in.
- The cue's fades are part of the same envelope: from `floorDb` to the cue's gain over `fadeIn`, and back over `fadeOut`.
- Every ramp is linear in dB. The preview builds an ffmpeg `volume` expression from the points (a flat sum of segments, evaluated per frame); the studio uses Web Audio's `exponentialRampToValueAtTime` (linear in dB); Resolve gets the points as keyframes, or a file rendered with the preview's filter.

Config `audio.music.duck`, with defaults: `depthDb` -10, `attackSec` 0.15, `releaseSec` 0.6, `minPauseSec` 1.0, `floorDb` -60.

The artifact's own sound keeps its own duck (`audio.duckDb`) as now.

### Lint

`yt cut lint` warns about a music cue that plays under the voice without `underVoice: true`: "music cue 2 (beats 4 to 9) plays under the voice from 0:41.2 for 12.0 s without underVoice: true. It is held silent there. AGENTS.md: music under the voice only when the owner asks." It counts only overlaps of `audio.music.overlapWarnSec` (1 s) or more. Once the voice is timed, it uses the speech intervals; before that, every beat with a `voice` line counts as speech.

### The preview

- The bed is mixed from the same per-cue chains, now with the envelope instead of `afade`.
- `preview()` gets `musicBed: false`, like `libraryCues: false`. The studio's copy uses both: no library cues, no music. It is written as `<output>/preview/<cut>-nocues-nomusic.mp4`. The meme sounds and the voice stay in it.

### Resolve

What the foundation writes: FCPXML 1.9, checked against Apple's 1.9 DTD before every import (`config.fcpxml.dtd`). That DTD allows volume keyframes on any clip: `adjust-volume` holds `param` elements, and `param` holds `fadeIn`, `fadeOut` and `keyframeAnimation`, whose `keyframe` elements carry `time`, `value` and `interp` (lines 182 to 216 and 333 of the 1.9 DTD).

What Resolve imports is less clear. A search on 2026-11-13 found no Blackmagic document that lists volume keyframes among the FCPXML features Resolve imports.

- A Blackmagic forum thread, "Audio Volume Keyframes not respected when exporting timeline" (forum.blackmagicdesign.com/viewtopic.php?f=21&t=169360, about four years old), is summarised by search as saying Resolve does respect volume keyframes on FCPXML import, while its own FCPXML export drops them. The page refused a direct read, so this is second hand.
- A Creative COW thread (creativecow.net/?p=2448032) reports keyframes lost on FCPXML import into Resolve and says it depends on the FCPXML version, the source and the Resolve version.
- Apple's FCPXML reference documents the `keyframeAnimation` element (developer.apple.com/documentation/professional-video-applications/document-type-definition) but shows no volume example. Whether the value is written in dB or as a linear factor is not stated.

So keyframes may import, but nothing reliable says so. The design:

1. **A probe first.** `yt cut probe-music` writes a 20 s FCPXML with a test tone clip on lane -1 whose volume steps 0, -20, 0, -40 dB by keyframes, plus a 2 s fade in and out. The owner imports it with the usual `yt_import` menu. The import script renders that timeline's audio to a WAV (Resolve's render API), and the probe measures the level in four windows with ffmpeg and prints PASS or FAIL per step, with the measured numbers. If the free Resolve won't render from its script, the owner exports the probe timeline's audio by hand and runs `yt cut probe-music --measure <wav>`. It also tries both value forms (`-20dB` and a linear factor) on two clips, so the result says which form Resolve reads.
2. **Keyframes** (`audio.music.resolveVolume: "keyframes"`, once the probe passes): one asset per ready track; one `asset-clip` per cue, connected like a sound cue, with `start` at the in-point, its length, and an `adjust-volume` whose `amount` param carries the envelope as keyframes (fades included, in the form the probe showed). Trimming in Resolve has the rest of the track as handles.
3. **Baked** (`"baked"`, the default until the probe passes): each cue rendered to its own 48 kHz WAV with the preview's chain (in-point, length, gain, envelope), named `<track>-<hash>.wav` like the effect cues, and placed as a plain clip. The how-to says plainly that the duck can't be edited in Resolve in this mode.

Either way:

- Each cue is one clip on lane -1, named `Music <beat from>-<beat to> <title>`, with `audioRole="music"`. A cue that overlaps the one before it goes on lane -4, so two clips never share a lane at the same time.
- A clip moved in Resolve keeps its own duck shape, which then no longer matches the voice. Moving music is fine for trying things; the fix goes back into the cut through the studio. The how-to says so.
- The hook audio check in `yt_import.lua` looks for one bed file today (`bedFile`). It gets the list of music clip files instead and checks that every music item before the end of the hook is one of them.
- The probe result is recorded as a decision (`docs/decisions/`), with the Resolve version it was run on. `yt doctor` warns when `resolveVolume` is `keyframes` and the Resolve version differs from the one in that record.

### The studio's music lane

`yt audio sfx studio` grows a music lane; the command name stays. The how-to calls it "the studio".

- The page plays `<cut>-nocues-nomusic.mp4`. Under the sound lane, a **music lane**: one bar per cue from its start beat to its end beat, its title, a mark for `underVoice`, and the duck drawn as a thin level line inside the bar. Proposed spots from `/yt:music` that have no track yet show as dashed empty bars.
- Playback: each cue's ready track is played through Web Audio at its place in the preview (`previewTimeOf`), starting at its in-point, through a gain node driven by the envelope (`music-duck.mjs`, embedded). The same master gain as the sound cues follows the video's volume and mute.
- Click a bar: the panel shows the track (title, licence with "subscription", BPM, length), play from the in-point, and:
  - **Alternatives**: proposed candidates for this spot first, then library tracks ranked by shared words (title, mood, genre). A search box takes words or a mood. "Use" swaps the track and is heard at the next pass.
  - **In-point**: a slider over the track's length, steps of 1 s and of one bar when the BPM is known, and "Play from here".
  - **Start and end beats**: drag the bar's ends on the lane; they snap to beat starts and ends. Also buttons for one beat earlier or later.
  - **Level** (-40 to 0 dB), **fade in** and **fade out** (0 to 10 s).
  - **Under the voice**: a switch for `underVoice`. Turning it on is the owner's ask. The panel shows how the cue sounds under speech either way.
  - **Hear without duck**: plays the cue flat until clicked again, to compare. It never saves.
  - **Back to the cut's music**: the cue's track, in-point, beats, level and fades as `cut.json` has them.
  - **Remove**, and "Add music at playhead" under the lane (starts at the beat under the playhead).
- With no voice timed, the lane heading says "no voice timing yet: nothing ducks".
- Changes save at once to `<output>/audio/music-picks.json`. The status line counts sound and music changes and names both apply commands.

### Picks and apply

- `music-picks.json`: `{ version: 1, cut, stamp, base: <cut.music as raw JSON>, baseMedia: <the media keys the base uses>, proposed: [{ from, to, gain, fadeIn, fadeOut, in, underVoice, src?: media key in the cut, id?: library track, base?: index }], updated }`. A cue names exactly one of `src` and `id`.
- `yt audio music apply [cut.json]` prints the changes by timeline time and beat ("0:00.0 beats 1 to 3: Quiet Hours to Paper Lanterns, in 0:12.0 to 0:31.5, gain -12 to -9 dB"), and the licence lines it would add. It writes nothing.
- `--write`, every check first, then: the `SOURCES.md` lines, then `cut.json` with only `music` and the new `media` keys changed (written once, atomically). A media key that exists with another path is never changed; a new one gets `-2`. A key that no cue uses any more is left in `media` (other lists may use it).
- It refuses, writing nothing, when: the picks are for another cut file; the cut changed since the studio opened (stamp, or `music` or `media` differ from `base`); a picked track is gone from the library or its ready file is missing; the result fails `readMusic`; or the music `SOURCES.md` has no "In the library" section.
- `apply --write` runs no ffmpeg, so it is not a heavy command.

### The agent step, `/yt:music`

A command file, `commands/music.md`, like `/yt:memes`. It runs in a video folder, usually as a background agent while the lead does other work.

1. Read the cut (`yt audio music spots`) and the story brief. `spots` prints the places music fits by default: the intro (before the first voice line), breaks (a gap of `audio.music.breakSec` (4 s) or more between voice lines, or a scene change with no voice), and the end (after the last voice line), each with its beats, timeline time and length. Under the voice only where the brief's "Music" section asks for it, by beat or scene. The brief template gains that section.
2. For each spot, write the wanted mood, tempo range and length, in a line each.
3. Search Epidemic through its MCP server (`SearchRecordings`, and `SearchSimilarToRecording` from a good hit). Keep 3 to 5 candidates per spot (`audio.music.candidates`, default 4), each long enough for the spot from some in-point.
4. Download each with `DownloadRecording` into a scratch folder outside every repo, then `yt audio music add` with the id, the title and the BPM, moods and genres from the search result. When a spot needs an exact length and no candidate fits, `EditRecording` may make a fitted version of a candidate, filed with `--edit-of` and `--target-sec`. It is an extra candidate, never a replacement.
5. Write `<output>/audio/music-proposal.json`: per spot, its beats, the mood line, `underVoice` only where the brief asks (with the brief's words), and the candidate track ids with a suggested in-point each. No `pick` field: nothing is chosen.
6. Report under 10 lines: the spots by timeline time, how many candidates each, anything that failed, and the one command for the owner: `yt audio sfx studio`.

The studio reads the proposal: each spot shows on the music lane as an empty bar, and its candidates are listed first. The owner listens, clicks Use, and runs apply. Agents never run `apply --write` for music on their own; it needs the owner's yes, as for sound cues.

Never: the MCP's voiceover tools; an agent-made sound of any kind; a pick written into `cut.json`.

### Final checks

- **`yt audio mixcheck`**, run in a video folder, adds a music line: how many cues, how many under the voice, and the subscription tracks with their ids. When the video uses subscription music it adds a warning: "uses Epidemic Sound subscription music; publish only while the subscription is active and the channel is safelisted". Its existing clipping check stays as it is.
- **`yt packaging check`** prints the same note for a cut with subscription music, as a note, not a problem, so it doesn't block. Optional config `audio.music.subscriptionUntil` (a date, default unset): when it is set and today is past it, the note becomes a problem that blocks.
- **`yt doctor`** checks the music library: the folder, its index, a ready file for every record, and every `SOURCES.md` music line having its ready file. It never reads the Keychain.
- **The build** (`yt build`) prints a note when an `underVoice` cue's ducked loudness is less than `audio.music.belowVoiceLu` (18 LU) under the voice's loudness, from the index's `lufs`, the cue's gain and the duck depth, and the voice's measured loudness.
- **The recording guard**: `yt audio music add`, `inbox` and `index` are heavy commands (ffmpeg). `spots`, `find` and `apply` are not.

### Config

New block `audio.music`, with defaults: `library` (`~/Movies/yt/music`), `sources` (`assets/music/SOURCES.md`), `downloads` (`~/Downloads`), `minSec` (20), `peakDb` (-1), `candidates` (4), `breakSec` (4), `overlapWarnSec` (1), `belowVoiceLu` (18), `resolveVolume` (`baked`), `subscriptionUntil` (null), `duck` (`depthDb` -10, `attackSec` 0.15, `releaseSec` 0.6, `minPauseSec` 1.0, `floorDb` -60). The schema and doctor learn them.

## Phases

1. The music library: `add`, `inbox`, `index`, `find`, conversion, licence lines.
2. The envelope, `underVoice`, lint.
3. The preview: the envelope in the bed, and the no-music option.
4. Resolve: the probe, per-cue clips (keyframes or baked), the hook check.
5. Picks and `apply`.
6. The studio's music lane.
7. `/yt:music`, `spots`, the final checks, the guard, the docs.

Each phase ends with its tests passing and the full suite green.

## Tests

- Conversion: a 96 kHz 32-bit float fixture that peaks above 0 dBFS comes out 48 kHz, 24-bit, peak at or under -1 dBFS, with `trim_db` recorded. A quiet fixture is not turned up.
- Filing: `add` never overwrites; a byte copy goes to `raw/duplicates/`; `inbox` takes long `ES_` files and leaves short ones to sfx inbox (and sfx inbox the reverse).
- Envelope: merged pauses, attack and release placement, `underVoice` depth against the floor, fades, a cue that starts mid-speech, a cue with no speech under it (only fades), points sorted and in range.
- The same envelope gives the same level in ffmpeg (measured on a rendered tone at sample times) and in the page's math (`dbAt`).
- Lint: the overlap warning before and after the voice is timed; none with `underVoice: true`; none under `overlapWarnSec`.
- Preview: speech windows are quieter than pause windows by the depth; the no-music copy has no music.
- FCPXML: one clip per cue on lane -1, an overlapping cue on lane -4, keyframes in the probe's form, baked files with the right length; every file passes the 1.9 DTD.
- Apply: the diff text; refusals leave every file unchanged; `--write` changes only `music` and new `media` keys, never an existing key; licence lines carry the condition.
- Studio: the music routes need the token and take ids, not paths; picks are clamped (beats in range, `to` not before `from`, in-point inside the track, levels and fades in range).
- Final checks: mixcheck and packaging notes for a cut with a subscription track and none without; the date rule; doctor's music check; the guard's new heavy commands.
- A music record can never be starred into the sound house set or exported.

## Left to the builder

The exact ffmpeg expression form, the page's look within the studio's style, how the lane draws the duck line, the bar step for the in-point when the BPM is known, the stop words for music search, and whether long tracks are served to the page as WAV or as a lighter copy (as long as timing stays sample-true).

## Open questions for the owner, with the default if you don't answer

1. **A separate music library** at `~/Movies/yt/music/`, not the sound library. Default: separate.
2. **Music without `underVoice` under speech is held silent**, not ducked. So intro and end music gets out of the way when you start talking. Default: silent.
3. **Resolve: baked files until the probe passes on your Resolve, then keyframes.** The probe needs one import from you. Default: as written.
4. **Duck settings**: 10 dB down, 0.15 s down, 0.6 s back up, pauses under 1 s stay down. Default: these, tuned by ear in the studio later.
5. **Where your ask lives**: a "Music" section in the story brief for the agent, and the `underVoice` switch per cue in the studio. Default: both.
6. **Your browser music downloads**: `ES_` files of 20 s or more go to the music library. I have not seen a real music download name; the builder checks one with you. Default: 20 s.
7. **Subscription date**: set `audio.music.subscriptionUntil` to your renewal date so packaging blocks after it lapses. Default: unset, packaging only reminds.
8. **Tracks already filed as `epidemic-music` in the sound library** stay there, hidden from sound alternatives; you file them again with `music add` if you want them. Default: as written.
9. **Candidates per spot**: 4. `EditRecording` makes a fitted version only as an extra candidate. Default: as written.
