# Add music

The framework has no music of its own. A video has music only if the owner asks for it. By default there is none, and the artifact's own sound plays low under the voice.

To find and pick Epidemic Sound tracks, use the flow in [pick-music.md](pick-music.md): `/yt:music` or `yt audio music add`, the studio's music lane, then `yt audio music apply --write`. It writes the `music` list below for you. This page is the list's format, how the duck works, and how music gets into Resolve.

A music cue is a `media` key and a `music` list in the cut list:

```json
"media": { "M": "~/Movies/yt/<slug>/music/bed.wav" },
"music": [
  { "src": "M", "from": 1, "to": 3, "gain": -9, "fadeIn": 0.5, "fadeOut": 2 },
  { "src": "M", "from": 44, "gain": -4 }
]
```

`from` and `to` are beat numbers (from 1, both included). Without `to` the cue plays its file once, like a sting. `gain` is in dB. `in` starts that many seconds into the file, or `"in": "continue"` picks the track up where the last cue of the same track stopped. `dynamic: false` keeps the cue at its level whatever the beats are tagged. `lint` warns when a cue's track stops before the cue does. `underVoice: true` lets the cue play under the voice (below). The fields are in [the cut list reference](../reference/cut-list.md). `lint` checks that `src` is a `media` key and the beat numbers exist. A track picked in the studio gets a key `music-<title>` that points at its ready file in the music library.

The preview mixes the cues into one bed. It is redone only when the cues, the beat timings, the voice timing or the files change. Leave a gap in the list where a beat should be silent.

Cues name beats by number, so a beat added, removed or moved later leaves them over the wrong beats. `yt cut timeline` records the beats each cue sits over (`<output>/build/music-anchors-<list>.json`), and `yt cut lint` warns when they have moved. `yt audio music follow` shows the range each cue should have, and says where two cues that touched now leave a hole. `--write` puts the ranges in the cut list, and `--keep` says they are right as they are. A cue whose numbers you change yourself is taken as set.

Music goes down under the voice by itself, from the voice's word times (`tools/audio/lib/music-duck.mjs`): 12 dB down for a cue with `underVoice: true` (it was 10 until 2026-11-14), starting 0.08 s before the first word, and silent for a cue without it. A cue is also dynamic by default: it follows the beats' `ownSound`, `peak` and `shows: "explain"` tags (see [pick-music.md](pick-music.md#dynamic-music)); `dynamic: false` turns that off for a cue. The preview, the studio and Resolve use the same curve, so there is no ducking to set up by hand, in Fairlight or anywhere else. The settings are in [pick-music.md](pick-music.md#the-duck). The music counts in the cut's stamp ([cut-stamps.md](../explanation/cut-stamps.md)).

## Ducking under a draft voice

With no voice timed, nothing ducks. A video that has only a hand-made draft voice can set `audio.music.draftSpeech` to a JSON file of `{ "start", "end" }` spans in timeline seconds, and the music ducks under those spans until the recorded voice is timed (a timed voice always wins). It is a draft aid: the build says when it is used, `yt doctor` and `yt cut qa --final` warn while it is set. The format and the places it reaches are in [pick-music.md](pick-music.md).

## Music in Resolve

`yt cut timeline` gives every music cue its own clip, named `Music <from>-<to> <title>`, on the music lane. A cue that starts before the one before it ends goes on a second music lane, so two clips never share a lane. How the level gets into Resolve depends on `audio.music.resolveVolume`:

- `baked`, the default: each cue is rendered once to its own file in `<output>/build/music/`, with its in-point, length, gain, fades and duck in the file. The duck can't be edited in Resolve, and a trim has no handles.
- `keyframes`: the clip is the whole track from its in-point, and its level is a volume curve of keyframes. The duck shows and can be edited in Resolve, and a trim has the rest of the track as handles. Use it only after the probe below passes on your Resolve.

A clip moved in Resolve keeps its own duck shape, which then no longer matches the voice. Moving music there is fine for trying things; put the change back into the cut list.

With `resolve.hookAudioCheck` on, the import checks that every music clip in the hook is one of this build's files and that every music file of the build is on the timeline. A music clip there is a file the build lists, an older render of one of those tracks (the same name with another hash), or an old one-file bed (`<cut>-music-<hex>.wav`). Sound cues and other audio don't count, even from an Epidemic download or a folder named `music`.

## The keyframe probe, once per Resolve version

Nothing from Blackmagic says whether Resolve reads volume keyframes from an FCPXML file, or in which form. `yt cut probe-music` checks it on your Resolve:

1. Run `yt cut probe-music`. It writes a test timeline (a tone whose level steps 0, -20, 0 and -40 dB by keyframes, once with dB values and once with gain factors) and leaves the probe waiting for Resolve. Nothing runs yet.
2. In Resolve, create an empty project named `yt music probe` (once) and open it. Then Workspace > Scripts > yt_import. In that project the script imports the test timeline and renders its sound. In any other project the probe keeps waiting and the script imports as usual.
3. Run `yt cut probe-music --measure`. It prints PASS or FAIL per step with the measured levels, and which value form Resolve read.

If the render does not start, export the probe timeline's sound by hand (Deliver page, Export Video off, Format Wave, Codec Linear PCM) and run `yt cut probe-music --measure <the exported wav>`.

The steps are judged against the first one, so a steady level difference (pan law, a track level) doesn't fail the probe; `--measure` prints that offset. The probe is usable only when the steps pass and the fade is straight in dB, as the preview plays it. `--measure` saves the result next to the probe, and a new `yt cut probe-music` clears it.

On a usable PASS, set `audio.music.resolveVolume` to `keyframes` and `audio.music.keyframeForm` to the form it names, and record the result and the Resolve version in `docs/decisions/0007-music-volume-in-resolve.md`. Without a usable probe on record the build uses baked files even when `keyframes` is set, and says so in one line: music that Resolve doesn't duck would play at full level under the voice.

The same switch holds the clips' own sound under the voice ([import-into-resolve.md](import-into-resolve.md#the-clips-own-sound-under-the-voice)). Keyframes are not built for clip sound yet, so it stays baked even with a passing probe, and the build says so in one line.
