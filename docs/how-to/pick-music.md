# Pick music

Music comes from Epidemic Sound, through the channel's subscription. An agent can propose tracks, but only you pick one: you click Use in the studio and run `apply --write` yourself. How a music cue is written in the cut list is in [add-music.md](add-music.md).

## The flow, in order

1. Get candidates into the music library, one of two ways.
   - `/yt:music` in the video folder. It reads the spots and the story brief's "Music" section, searches Epidemic through its MCP server, files 3 to 5 tracks per spot (`audio.music.candidates`, 4 by default) and writes `<output>/audio/music-proposal.json`. It never picks a track (`agents/sound-designer.md`).
   - By hand: download a track on the Epidemic site and run `yt audio music inbox`, or file an agent's download with `yt audio music add <file> --id <uuid> --title "<title>" [--bpm N] [--moods a,b] [--genres a,b]`.
2. `yt build`. The studio plays the preview without the music, and the build makes it.
3. `yt audio sfx studio`. The page has a music lane under the sound lane (below).
4. `yt audio music apply` shows your music picks by timeline time and beat, with the licence lines it would add. It writes nothing.
5. `yt audio music apply --write` writes them: the new `SOURCES.md` lines first, then the `music` list and any new `media` keys in `cut.json`. Nothing else in the cut changes. A music cue that was not in the studio's picks (added to `cut.json` after the studio opened, for example a city sound) is kept as written, after the others, and the output says so. Apply appends, it does not replace the list. A cue you take out in the studio is still removed. A cue the studio did show, changed by hand since, still stops it: open the studio again.
6. `yt build` again, to hear the music in the preview and get it into Resolve.

For a Short, give its list: `yt audio music apply shorts/<name>/cut.json`. The studio (`yt audio sfx studio shorts/<name>/cut.json`) then keeps the music picks in the Short's own output folder, and apply reads them there.

`yt audio music spots` prints the places music fits by default: the intro (before the first voice line), the breaks (4 s or more with no voice, `audio.music.breakSec`, or a silent stretch of 1 s or more at a scene change) and the end (after the last voice line). Each comes with its beats, timeline time and length. `--json` prints the same as data.

`add`, `inbox`, `index`, `stems` (when it files or sums) and `extend` convert tracks with ffmpeg, so they refuse while OBS records and the recording guard denies them. `spots`, `find` and `apply` are light and run any time.

## The music lane in the studio

Each music cue is a bar from its start beat to its end beat, with its title. A spot from `/yt:music` that has no track yet is a dashed empty bar. Click a bar to open its panel:

- Alternatives: the spot's proposed candidates first, then library tracks that share a word (title, mood, genre). The search box takes words or a mood. Use swaps the track.
- The in-point: a slider, steps of 1 s, and of one bar when the BPM is known, and Play from here.
- Start and end beats: drag the bar's ends, or use the one beat earlier or later buttons.
- Level (-40 to 0 dB), fade in and fade out (0 to 10 s).
- Under the voice: the `underVoice` switch.
- Hear without duck plays the cue flat until you click it again, to compare. It never saves.
- Back to the cut's music puts the cue back as `cut.json` has it. Remove takes the cue out, and Add music at playhead starts a new one on the beat under the playhead.

Every change saves at once to `<output>/audio/music-picks.json`. Nothing in the studio writes `cut.json`.

## The duck

Music goes down while you speak and comes back in the pauses. The level curve comes from the voice's word times (`tools/audio/lib/music-duck.mjs`), and the preview, the studio and Resolve use the same curve. Before the voice is recorded, a draft preview uses the draft voice's lines. With no voice timed, nothing ducks, and the lane says so, unless the video names a draft speech file (next section).

The settings are in `audio.music.duck`: `depthDb` -12 (how far a cue with `underVoice` goes down; it was -10 until 2026-11-14, owner decision D4, and a video can set its own in video.json), `leadSec` 0.08 (the dip starts this long before the first word, so a first syllable is never under full music), `attackSec` 0.15 (down, ending `leadSec` before the first word), `releaseSec` 0.6 (back up after the last word), `minPauseSec` 1 (a shorter pause stays down) and `floorDb` -60.

## Ducking before the voice is recorded

A video with a hand-made draft voice (a computer-read take laid on a Resolve track by hand) can tell the music where that voice speaks. Set `audio.music.draftSpeech` in video.json to a JSON file, a path with `~` allowed, or relative to the video folder:

```json
{ "audio": { "music": { "draftSpeech": "draft-speech.json" } } }
```

The file is a list of spans in timeline seconds: `[{ "start": 4.2, "end": 7.9 }, { "start": 9.0, "end": 12.4 }]`. While no voice is timed (no `voice.file`, or it is set but not retimed yet), the Resolve music clips, the preview's music bed, the studio's music lane, `yt cut lint` and `yt audio music spots` use these spans in place of the voice's words, with the same duck curve. A timed voice always wins: once `yt audio retime` has run, the file is ignored. The build, the preview and lint say "music ducks under the draft speech in <file>, not the recorded voice" whenever the spans are in use.

This is for drafts. `yt doctor` warns while `audio.music.draftSpeech` is set, and `yt cut qa --final` flags `draft-speech-in-final` (a warning). Remove the setting when the recorded voice is timed. It does not reach the clip's own sound: that still ducks only under a timed voice.

## Dynamic music

A cue follows the story by default (`audio.music.dynamic.enabled`). It reads the tags of the beats it plays under:

- a beat with `ownSound: true`: the music is off for that beat, because the beat's own sound is the point;
- a beat with a `peak` (a reveal, a result, a joke): the music drops out `dropBeforeSec` (0.5 s) before the beat starts and comes back `returnAfterSec` (0.8 s) after it starts, so the moment lands in silence. `dropOn` (a list of peak kinds, unset by default) limits this to those kinds: a montage of `difference` beats every 10 s otherwise drops the music every 10 s. The beats stay peaks for `yt cut story`;
- a beat that `shows: "explain"`: `explainExtraDb` (-4 dB) deeper under speech, so the words stay clear;
- every other beat: the usual duck. The intro and the end play at the cue's full level.

It is one more curve in the same envelope, so the preview, the studio and Resolve (baked and keyframes) play the same level. In the studio, a cue's panel has a "Dynamic (follows the story)" switch, which is your override, and the lane's level line shows the dips. In the cut list the switch is `dynamic: false` on a cue.

Retagging a beat under a dynamic cue changes its sound, so it makes the storyboard approval stale (the music fingerprint counts the `peak`, `shows` and `ownSound` tags of the beats from the cue's `from` to its `to`). A cue with `dynamic: false` ignores the tags and does not.

## Continue

`"in": "continue"` makes a cue pick its track up where the last cue of the same track stopped. Use it for one track per chapter, with another track or the game's own sound in between. The place is worked out from the earlier cue's `in` and how long that cue plays on the timeline (beat speed included), so changing the earlier cue moves the later one. A cue with no earlier cue of the same track is a lint problem. The studio shows the resolved place, and moving the start point there turns the cue into a fixed one.

## A track that is too short

`yt cut lint` warns when a cue's track (its length minus `in`) is shorter than the cue: "the track stops at 0:10.0; extend it (yt audio music extend) or shorten the cue". A short track otherwise just stops. A cue with no `to` (a sting) is not checked. Do not loop a short calm track to cover a long span; it gets monotonous. Shorten the cue, pick a longer track, or make a longer version of it.

`yt audio music extend <track id> --sec 300` makes a version at least 300 s long as a new library entry. It plays the track up to a point, jumps back a whole number of bars (from the track's BPM, which must be on record) to where the music sounds most alike, plays on, and ends on the track's own ending. The jump is an equal-power crossfade of 1.2 s. Of the stretches 30 s or longer whose match is 0.93 or better, the longest wins, so it repeats as few times as it can. A track with no good match is refused with the best match it found. It prints where it jumps and how good the match is; listen to the join in the studio before you use it. The settings are `audio.music.extend`: `minSimilarity` 0.93, `crossfadeSec` 1.2, `minStretchSec` 30. They come from nes-rebuild episode 1: a 22 s stretch repeated 13 times at a match of 0.985 was too monotonous, and one 92 s stretch at 0.935 was not heard as a repeat.

`--epidemic` prints the steps for an edit from Epidemic instead: the `EditRecording` call for that length (300 s at most), and the `yt audio music add ... --edit-of <id> --target-sec S` line that files it.

## No drums: stems

Epidemic sells each track with its stems (bass, drums, instruments, melody, sometimes vocals). To take the drums out, sum the other stems:

1. Download the track's stem bundle (`DownloadRecording` with the bundle format through the MCP server, or the stems download on the site). Its files are named `ES_<title> STEMS <STEM> - <artist>.wav`, next to the full mix `ES_<title> - <artist>.wav`.
2. `yt audio music stems <track id> --from <bundle.zip or its folder>` copies the stems to `inbox/stems/<track id>/`. Each stem must be as long as the track, or nothing is filed. `yt audio music stems <track id>` lists the filed ones.
3. `yt audio music stems <track id> --keep bass,instruments,melody` sums those stems into a new entry, "<title> (no drums)" (or the name given with `--as`). Its licence record and `SOURCES.md` line say which stems of which recording it is made from.

Never subtract a stem from the full mix. Epidemic's full mix is mastered, so it is not the sum of its stems: in episode 1, subtracting the drums left them 3 dB louder than before. `inbox` leaves a stem file in Downloads with the line saying to file it with `stems`.

## Under the voice

A cue plays under the voice only with `underVoice: true`, and only where you asked for it: in the brief's "Music" section for `/yt:music`, or with the switch in the studio. Such a cue goes down by `depthDb`. A cue without it is held silent while you speak, so intro and end music gets out of the way when the voice comes in. `yt cut lint` warns about a cue that overlaps the voice by 1 s or more without it (`audio.music.overlapWarnSec`).

## In Resolve

Every music cue is its own clip, named `Music <from>-<to> <title>`. `audio.music.resolveVolume` picks how its level gets there:

- `baked`, the default: each cue is rendered to its own file with its in-point, length, gain, fades and duck. The duck can't be edited in Resolve, and a trim has no handles.
- `keyframes`: the clip is the whole track from its in-point, with the curve as volume keyframes. Use it only after `yt cut probe-music` passes on your Resolve ([add-music.md](add-music.md)).

A clip you move in Resolve keeps its own duck shape, which then no longer matches the voice. Moving music there is fine for trying things. Put the change back through the studio, so the next build ducks it right.

## The subscription condition

Epidemic tracks are licensed by the subscription. A video is cleared only when it is published while the subscription is active and the channel is safelisted with Epidemic. So:

- Every music `SOURCES.md` line ends with the condition: `publish only while subscribed, on a safelisted channel`.
- `yt audio mixcheck` (in the video folder) prints a music line with the cues, the cues under the voice and the subscription tracks with their ids, and a warning with the condition.
- A cue file in the music library, or in the sound library's `inbox/epidemic/`, that the music index does not name (a stale index, or an old Epidemic music file from the sound library) counts as subscription music too. Both checks name it and print the condition. Run `yt audio music index`, or add the track.
- `yt packaging check` prints the same as a note, which does not block. When the cut has music but the music index can't be loaded, it notes that subscription music could not be checked. Set `audio.music.subscriptionUntil` to your renewal date (`YYYY-MM-DD`) and the note becomes a problem that blocks once that date has passed.
- Epidemic tracks never join the house sound set or its export.

## Where the files live

- The music library: `~/Movies/yt/music` (`audio.music.library`). `inbox/epidemic/` holds the downloads as they came, `inbox/stems/<track id>/` a track's stems, `inbox/derived/` the versions made here (stem sums, longer versions), `inbox/manifest.json` a licence record per track, `ready/` the converted 48 kHz files cuts point at, and `index.json` the measured tracks.
- Per video, in `<output>/audio/`: `music-proposal.json` from `/yt:music` and `music-picks.json` from the studio.
- Baked music clips for Resolve: `<output>/build/music/`.
- The licence list: `assets/music/SOURCES.md` in the foundation repo (`audio.music.sources`).

`yt doctor` warns when the library, its index, a record's ready file or a `SOURCES.md` line's ready file is missing, and when `keyframes` is set but no usable probe result is on record, or the Resolve version is not the one the probe passed on.

## What goes in git

Only text. `cut.json` in the video's repo, and the lines `apply --write` adds to `assets/music/SOURCES.md`, which go in the next foundation commit. A music file is never put in a repo.

## Picks and a retime

Saved picks follow a voice re-read (`yt audio retime --write`) without opening the studio again. Music cues sit over beats by number, so the picks still land when the beat count is the one the studio saw. Sound picks keep their beat and their offset into it: apply moves each pick with its beat, using the beat starts the studio saved in `sfx-picks.json`. Apply refuses only when a beat is gone or new, or when a pick file has no record of the old beats (an older file). Then open the studio once.
