# Clone the voice

The owner's own cloned voice may reach a final cut (decision D1, 2026-11-14). Only the owner's clone: never a stock voice
or anyone else's, and the text is never changed. There are two ways in, both under `yt voice clone`
(`tools/voice/clone.mjs`, spec in `workspace/features/voice-clone/spec.md`):

- `read`: the clone reads the script (text to speech).
- `revoice`: the owner reads in the booth as usual, and the clone re-voices that reading, keeping its timing and level.

A line in the cloned voice is realistic AI media. Its beat carries `synthetic` in the cut list, and the packaging check
then says to tick "Altered or synthetic content" at upload.

## Once: the key and the voice

The key for the voice service lives in the macOS Keychain, in the item `voice.clone.keychain` names (service and account;
episode 1's item, looked up by service only while the account is null). It is read at call time and never printed or
written. If it is missing, the tool prints the one `security add-generic-password` command to run; type the key yourself
when it asks.

Put the id of your cloned voice in the channel's `config.json` (`channels/<id>/config.json`), so every video on the
channel reads with it, or in one video's `video.json`:

```json
{ "voice": { "clone": { "voiceId": "<your clone's id>" } } }
```

A video's own value wins over the channel's; `"voiceId": null` there switches the channel's voice off for that video.
Agent Devlog sets the owner's professional voice on `eleven_v4` at stability 0.5, similarity 0.85, style 0 (owner,
2026-11-23). On a trained professional voice the v4 sliders barely change the read, so pick by ear on a few lines and
don't spend long on them. The older models read lower and flatter with that voice.

It comes only from config, never from a flag. Before the first call the tool reads the voice's record and refuses
anything but a clone (category `cloned` or `professional`); a stock voice is refused.

## See what it would send

```
yt voice clone read --dry-run
yt voice clone revoice --dry-run
```

A dry run counts the lines (or pieces) to make, the ones already cached and the characters (or seconds of audio) it
would send. Nothing leaves the machine and the key is not read.

## Read

```
yt voice clone read [cut.json] [--beats 3,7-9]
```

One request per voice line, with the lines before and after it sent as context so the reading flows, and the words from
`pronounce.json` said the way it says. Each reply is cached in `voice.clone.cache` by its text, voice, model and
settings, so a second run sends nothing. `--beats` makes only those beats' lines. With no saved reading yet, the reading is written once every line
is cached. With a saved reading in the same voice (`voice-clone.json`), `--beats 20` edits it: a line you name is made again only
if its text changed (or it has no take), every other line keeps the take it has (its neighbours are not re-read, whatever they now
say), and the new line is spliced in with the later lines shifted. The reading and `voice-clone.json` are written at once, so a
one-line edit costs one line. A line you did not name keeps its old text in the sidecar even if the cut's text changed. Kept lines are cut from the saved `voice-clone.wav` itself (by the exact sample positions the sidecar records), so they stay as they are; the new line gets the usual 10 ms edge fades. The sidecar gets a `splice` note naming the beats made.

It writes `<output>/audio/voice-clone.wav`: the lines in script order, the model's own silence trimmed, `voice.assemble.gapSec`
between lines. `voice-clone.json` next to it says which beat, line and cached file each stretch is.

The service sometimes ends a line with a pop: its last 10 to 70 ms, about 0.4 s after the last word (15 of 58 lines on
gta6). The reading drops a short sound that far from the speech at either end of a line, then fades each line in and
out over 10 ms, so the joins don't click. A t or a k right after the word is close to it and stays.

For a voice file made before that, or any other one, `yt audio clicks <voice> [words.json]` lists the clicks left alone
in the silence (by recording time, under no word in the words file next to it) and fails when there are any. `--fix`
writes `<stem>.declick.wav` with each one zeroed 30 ms either side. `yt audio transcribe` warns when it hears one.

## Revoice

```
yt voice clone revoice [file]
```

It takes `yt voice assemble`'s reading (default `<output>/audio/voice-assembled.wav`, or a `.clean.wav` of it) and
`voice-assembled.json` next to it. Each piece goes to the service on its own. The reply is lined up with the original by
its loudness curve, cut to the original length, brought to the original level and put back with 10 ms fades; the rest
stays silent. A reply that would need more than +12 dB to reach that level came back near silent, so revoice stops on it
and names the piece instead of lifting its noise (`voice.clone.revoice.maxGainDb`). It writes `voice-revoiced.wav` with `voice-revoiced.json`. Same cache, so a second run sends nothing.

Read and revoice refuse while OBS records.

## Then

The usual chain, as for the booth ([record-the-voice.md](record-the-voice.md)): `yt audio loudness <file> --fix`,
`yt audio transcribe`, `yt audio script-check`, `yt audio retime`, and `voice.file` in `video.json` points at the
`.loud.wav`.

Then mark the cloned beats:

```
yt voice clone mark            # lists the cloned beats with no mark
yt voice clone mark --write    # adds synthetic: "a line in the owner's cloned voice"
```

A beat counts as cloned when the sidecar next to `voice.file` (the part of the name before the first dot, plus `.json`)
names it, by beat number and label. Editing the line afterwards does not make it un-cloned: lint says the text changed and
asks you to re-run the clone or confirm with `mark --write`. `yt cut lint`, and so `yt build`, stops on a cloned beat with no mark, with no waiver, and on a mark
that names an AI vendor or model (`packaging.vendorNames`).

The clone files never use the `draft-` names, so the draft voice check passes them. The booth's guide voice stays a local
draft and never reaches a final.
