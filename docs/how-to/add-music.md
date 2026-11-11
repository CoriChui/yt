# Add music

The framework has no music of its own. A video has music only if the owner asks for it. By default there is none, and the artifact's own sound plays low under the voice.

Put the music file in `media` with a key, and place it with a `music` list in the cut list:

```json
"media": { "M": "~/Movies/yt/<slug>/music/bed.wav" },
"music": [
  { "src": "M", "from": 1, "to": 3, "gain": -9, "fadeIn": 0.5, "fadeOut": 2 },
  { "src": "M", "from": 44, "gain": -4 }
]
```

`from` and `to` are beat numbers (from 1, both included). Without `to` the cue plays its file once, like a sting. `gain` is in dB. `in` starts that many seconds into the file. The fields are in [the cut list reference](../reference/cut-list.md). `lint` checks that `src` is a `media` key and the beat numbers exist.

`yt cut timeline` renders one bed as long as the timeline, `<cut name>-music.wav` next to the FCPXML, and connects it under the first clip on its own audio lane, so it lands on a second track in Resolve. The preview mixes the same bed in. Both redo the bed only when the cues, the beat timings or the files change. Leave a gap in the list where a beat should be silent.

Ducking under the voice is done in Resolve once the voice is recorded. The music counts in the cut's stamp ([cut-stamps.md](../explanation/cut-stamps.md)).
