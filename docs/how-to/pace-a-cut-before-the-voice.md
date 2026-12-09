# Pace a cut before the voice is recorded

`yt voice pace` sets beat lengths from the guide voice, so there is a cut to talk over and to draw against. It writes a proposal next to the audio files. `cut.json` changes only with `--write`.

```
yt voice pace                              # <output>/audio/pace-cut.json: pauses by kind
yt voice pace --booth                      # <output>/audio/booth-cut.json: room to talk
yt voice pace --shots voice-shots.json     # beats cut to the phrase
yt voice pace --estimate                   # lengths from the words, no guide voice
```

Nothing here runs unless it is asked for, and every setting is off by default. The real times come from the recorded voice, through `yt audio retime` (`time-the-voice.md`).

## Order of work

This order is not yet proven on a recording.

1. Lock the lines (`hold-the-script-together.md`) and read them aloud.
2. Record the voice in the booth, over `booth-cut.json`.
3. Time the cut to the voice (`time-the-voice.md`).
4. Draw the designed shots as 360p drafts, timed to the voice. They are for judging timing and idea, so don't polish them. Finals keep their rules.
5. The owner watches the whole cut and records the shots they don't like. The drafts they do like go on to a final.

## Room in the booth

Not yet proven on a recording. A cut as long as the guide reading rushes a person.

```json
"voice": { "booth": { "room": { "before": 1, "after": 2 } } }
```

That is seconds before and after the line, at most 3 in all. Without it there is no room and `--booth` says so. The booth copy drops silent beats, music and effects, and plays a clip that is too short slower. Build its preview with `yt cut preview <booth-cut.json> --no-voice`.

## Pauses by kind

```json
"voice": { "pauses": { "join": 0.2, "line": 0.6, "peak": 1.5, "joins": ["the second half"] } }
```

- `join`: the line goes on into the next beat (`voiceContinues`, or a label listed in `joins`).
- `peak`: the beat has `peak`.
- `line`: every other line.

The numbers above only show the shape. Set them by ear for each video.

## Shots cut to the phrase

`voice-shots.json` gives a beat several shots, each starting where its phrase is said:

```json
{ "<beat label>": [ { "phrase": "first words", "src": "A", "in": 12.5 }, { "phrase": "later words", "src": "B", "in": 3, "speed": 1.2 } ] }
```

Where a phrase starts is an estimate from its place in the line, not a measured time. Check it again after retime. A recording that is too short holds its last frame, and the output says by how many frames.

To hear the whole cut's guide lines placed on the timeline as one wav, with each line that runs past its slot named, run `yt voice guide` (`docs/how-to/mix-the-guide-voice.md`).
