# Make sound effects

Two ways to get new sounds into the licensed library (`audio.sfx.library`, `~/Movies/yt/sfx` by default) beside the browser downloads `yt audio sfx inbox` already files: generate one, or unpack a bundle. Both write a manifest record per file into `inbox/manifest.json` and then run the index, so `yt audio sfx find` and the studio offer the sound at once. For placing cues in a cut, see [add sound cues](add-sound-cues.md).

## Generate one sound

```
yt audio sfx gen "Small ceramic egg cup set down on a stone window sill, one light clink, close up, dry"
yt audio sfx gen "Robot vacuum driving across a wooden floor, steady soft motor whir" --seconds 6 --loop --name robot-vacuum
yt audio sfx gen "Fridge door thump, soft rubber seal" --plan Creator
```

It calls the ElevenLabs sound generation API (model `eleven_text_to_sound_v3`) and files the mp3 as `inbox/elevenlabs/<name>.mp3`. The name comes from the prompt's first words unless `--name` gives one; a taken name gets " (2)". `--seconds` is 0.5 to 30 (left out, the model picks), `--influence` 0 to 1 is how closely it follows the prompt (0.5 by default), `--loop` asks for a seamless loop.

- The mp3 is 192 kbps; a plan that refuses that format gets 128 kbps.
- The key is read from the Keychain item `elevenlabs-api-key` at call time and never printed or written. Store it with `security add-generic-password -s elevenlabs-api-key -a <account> -w`.
- The record holds the prompt, the model, the format, the length, the date, the plan and the licence: the ElevenLabs paid plan's commercial terms, with the terms URL.
- The licence depends on the plan at the time the sound is made: a sound made on a paid plan keeps its commercial licence after the subscription ends, one made on the free plan never had it. So the record's proof says "generated on <date> ... on the owner's paid ElevenLabs plan (<plan>)". Name the plan with `--plan`, or set it once in `audio.sfx.genPlan`. Don't generate while the subscription has lapsed.
- Generated effects may go in a cut (owner, 2026-12-05). Pick them through the library like any sound, so the cue file gets its `SOURCES.md` line; `yt cut lint` fails a cue file without one.
- Write the prompt as one concrete sound: the thing, the action, the room, how close. One sound per call.

Code: `tools/audio/lib/sfx-gen.mjs`.

## Unpack a bundle

```
yt audio sfx inbox ~/Downloads/Sonniss.com-GDC2024-GameAudioBundle1of9.zip
yt audio sfx inbox ~/Downloads/Some-Pack.zip --source somepack --licence "Some Pack licence, royalty-free" --licence-url https://example.com/licence
yt audio sfx inbox ~/Downloads/Some-Pack/ --source somepack --licence "..." --licence-url https://... --bundle some-pack
```

A bundle is a zip or an unpacked folder. Its sound files and PDFs go to `inbox/<bundle>/` with the bundle's folders kept; the first folder is the record's pack. The Sonniss #GameAudioGDC zips are known: their bundle is `sonniss-gdc<year>` and the licence fields are filled in. Any other bundle needs `--source`, `--licence` and `--licence-url` (`--page` and `--bundle` are optional).

- Names: a zip entry without the UTF-8 flag is read as cp437, then decoded again as UTF-8 (how bundles are made); a byte that isn't UTF-8 becomes "-", and every name is NFC.
- A file already in the inbox at the same size is skipped; one there at another size is left alone and listed as a conflict. Paths that climb out of the folder are refused.
- Every sound with no record yet gets one: the bundle's file name, the licence text and URL, and the proof, which is the licence PDF found in the bundle (one named like a licence, else the only PDF). With no PDF, a proof recorded earlier for the same bundle is used; with neither, the command stops and says so.
- A zip is moved to `raw/<bundle>/` and kept there. A folder is copied, never moved.

Running it again on the same zip records nothing new. Code: `tools/audio/lib/sfx-bundle.mjs` and `tools/audio/py/bundle.py`.

## Check

`yt audio sfx index` prints the sounds offered by source and every file it won't offer with the reason. `yt audio sfx find <words>` searches by file and folder names.
