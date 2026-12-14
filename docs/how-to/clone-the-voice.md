# Clone the voice

The owner's own cloned voice may reach a final cut (decision D1, 2026-11-14). Only the owner's clone: never a stock voice
or anyone else's. The cut's voice text is never changed. There are two ways in, both under `yt voice clone`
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
if its text, pronunciation rules or delivery changed (or it has no take), every other line keeps the take it has (its neighbours are not re-read, whatever they now
say), and the new line is spliced in with the later lines shifted. The reading and `voice-clone.json` are written at once, so a
one-line edit costs one line. A line you did not name keeps its old text in the sidecar even if the cut's text changed. Kept lines are cut from the saved `voice-clone.wav` itself (by the exact sample positions the sidecar records), so they stay as they are; the new line gets the usual 10 ms edge fades. The sidecar gets a `splice` note naming the beats made.

It writes `<output>/audio/voice-clone.wav`: the lines in script order, the model's own silence trimmed, `voice.assemble.gapSec`
between lines. `voice-clone.json` next to it says which beat, line and cached file each stretch is.

### Read through the ElevenLabs MCP (half the credits)

The CLI can't use the lead session's MCP connection, so it is two steps (`tools/voice/lib/clone-mcp.mjs`):

1. `yt voice clone read --mcp-jobs [--beats ...]` writes `<output>/audio/clone-mcp-jobs.json`: per line the text, key and
   `save_as` path, plus the voice, model and settings. Nothing is sent and no key is read.
2. The lead session makes each line with the MCP speech tool (`creative_generate_speech`, `generations_count` 1, the voice
   and model from the file, then the settings) and saves the audio as `<save_as>.<ext>` in `<output>/audio/mcp-inbox/`.
3. `yt voice clone read --mcp-import` (or `apply --mcp-import`) turns those files into the normal cache files and goes on
   as usual. A line missing from the inbox stops the run, naming it; `--allow-api` makes just those with the API at full price.

The MCP tool takes stability and similarity only. It sends no neighbouring-line context and no pronunciation dictionary,
so a line the dictionary changes is listed `apiOnly` in the jobs file, and a non-zero `style` is named as ignored. Compare a
few lines against an API read before switching.

### A flat delivery

Owner, 2026-12-13: "you do the over emotional intonation. the jokes usually pronounced with flat voice".
After listening, the owner picked B: the same model with a delivery tag and a full stop at the end.
Set this in `video.json`:

```json
{ "voice": { "clone": { "read": {
  "model": "eleven_v4",
  "settings": { "stability": 0.7, "style": 0 },
  "deliveryTag": "[deadpan]",
  "flatEnds": true
} } } }
```

`deliveryTag` defaults to no tag. `flatEnds` defaults to false. A beat's `voiceTag` in `cut.json` overrides the tag;
`"voiceTag": "[flatly]"` picks another delivery and `"voiceTag": ""` turns the tag off for that beat.

`yt voice clone tagtest --beats 1,46,166 --tags deadpan,flatly,dryly [--dry-run]` says each of those lines with each tag and joins them (per line, each tag in order, 0.8 s gaps) into one file under `<output>/audio/`, printing the file and the order. The dry run counts the characters. Nothing enters the reading or the cut list.

Read, takes and apply prepend the tag only to the text sent to the service, after pronunciation replacements.
`flatEnds` changes final `?` or `!` marks to `.` in that request only. The neighbouring lines stay plain context.
The cut's voice text, script, captions, transcripts, script-check and honesty checks keep the original words and punctuation.
The cache includes the sent text, so a changed tag makes a new read. Old takes with another delivery are refused.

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

Read, revoice, apply and takes refuse while OBS records.

## A Short

A Short may be read by the clone too (owner, 2026-11-25: "Yes, everywhere"). It is disclosed the same way: every cloned
beat carries `synthetic`, and the owner ticks the synthetic box when the Short is uploaded. A Short has no booth, so
`read` is the way in; `revoice` works on the booth's reading and stays on the long cut.

Name the Short's list, or run from its folder with no list:

```
yt voice clone read shorts/<name>/cut.json --dry-run
yt voice clone read shorts/<name>/cut.json
yt audio loudness <output>/shorts/<name>/audio/voice-clone.wav --fix
cp <output>/shorts/<name>/audio/voice-clone.loud.wav shorts/<name>/voice.wav
cp <output>/shorts/<name>/audio/voice-clone.json shorts/<name>/voice.json
yt voice clone mark shorts/<name>/cut.json --write
yt audio transcribe shorts/<name>/voice.wav
yt audio retime <output>/shorts/<name>/audio/voice.words.json shorts/<name>/cut.json --write
yt audio captions shorts/<name>/cut.json
```

The read takes the Short's own `voice` lines and writes into the Short's output folder,
`<output>/shorts/<name>/audio/`, never the long video's. The same cache serves both, so a line the long cut already
read costs nothing. A Short's reading is always `shorts/<name>/voice.wav`, and the sidecar next to it is
`shorts/<name>/voice.json`: that is why the clone's note is copied there, and `mark` reads it from there. Until
`voice.wav` exists, `mark` says there is nothing to mark. `yt audio` writes what it makes from either file
(the `.loud.wav`, the words file) into the Short's audio folder too. `yt cut lint` and `yt cut qa` stop on a cloned
Short beat with no mark (`shorts-synthetic-unmarked`, never waivable).

`yt voice booth`, `approve` and `claims` still refuse a Short's list: they hold the long video's booth state and
approvals.

## The whole way in one command

```
yt voice clone apply --dry-run
yt voice clone apply --beats 3,7-9
yt voice clone apply shorts/<name>/cut.json
```

Run it after the owner has said yes to the lines: it changes the reading the cut plays, the cut's timing and, on the long
video, `voice.file`. It runs the read, the chain, `yt audio loudness --fix`, transcribe, script, script-check,
`retime --write`, points `voice.file` at the finished reading and runs `mark --write`. A step that fails stops it. A word
script-check hears differently doesn't: it is printed, and you listen to that line.

The chain is `voice.clone.chain`, an ffmpeg audio filter run on the reading before loudness (null runs none). Agent
Devlog's is the push into a fast limiter the owner approved by ear. It writes `voice-clone.chain.wav`, then
`voice-clone.chain.loud.wav`.

A line that didn't change keeps its old word times, moved along with it, so one new line doesn't re-time the captions of
the others. The lines the words were heard with are kept in `<stem>.lines.json`. `--dry-run` sends and writes nothing.

When `voice.file` is the owner's own recording, apply refuses; `--replace` points it at the clone and leaves the recording
where it is. A Short's `voice.wav` that isn't a clone reading is never written over: move it away first.

## Pick between takes of a line

```
yt voice clone takes --beat 13 -n 3
yt voice clone takes --beat 13 --use 2
```

The first makes three more takes of beat 13's line with other seeds (each one is paid for) and puts them in
`<output>/audio/takes/beat-13/` to listen to. Take 0 is the line as the reading has it. The second puts take 2 in the
reading, cutting only that line again; the rest stays as it was. Then run `yt voice clone apply --beats 13`. Takes are
only added, never deleted, so `--use 0` goes back. A take of an older text or another delivery is refused. The seed is best
effort at the service: the same seed can still read differently.

## Fix how a word is said

The clone can say a word in a way the owner doesn't want (owner, 2026-11-30: the t in "caught" came out crisp and sounded
British). Add the word to the pronunciation list in the channel's `config.json`:

```json
{ "voice": { "clone": { "pronunciation": [
  { "word": "caught", "phoneme": "ˈkɑt", "alphabet": "ipa" },
  { "word": "Nginx", "alias": "engine x" }
] } } }
```

A phoneme rule says how the word sounds (`ipa`, or `cmu-arpabet`). An alias rule swaps in other words to say. Words match
as whole words in any case. One video can add words of its own with `voice.clone.pronunciationAdd` in its `video.json`;
an entry there for the same word replaces the channel's. Phoneme rules work on `eleven_v4`, not on every model.

The rules go to the voice service as one pronunciation dictionary, named by the channel and the rules (`yt-<channel id>-<hash>`).
`read` makes it the first time and names it on every line it sends. A dictionary is never changed: new rules make a new one,
so a word added for one video can't reach another video's reading. Its id and version are kept in the clone cache folder
(`pronunciation-<name>.json`), which holds no secrets. To make it by hand, or to see the rules:

```
yt voice clone pronunciation --dry-run
yt voice clone pronunciation
```

Check a rule by ear before you trust it. On `eleven_v4` the phoneme /ˈkɑɾ/ for "caught" was read as "car", the alias "cawd"
was heard as "cored", and a rule for the phrase ("caught in", /ˈkɑɾɪn/) worked.

Only a line that holds a listed word gets a new cache key, so a new rule re-reads just those lines. Run `read` again and
the rest stay cached. Re-reading changes a line's length: run `yt audio retime` afterwards, as after any read.

## Then

The usual chain, as for the booth ([record-the-voice.md](record-the-voice.md)): `yt audio loudness <file> --fix`,
`yt audio transcribe`, `yt audio script-check`, `yt audio retime`, and `voice.file` in `video.json` points at the
`.loud.wav`.

Then mark the cloned beats:

```
yt voice clone mark            # lists the cloned beats with no mark
yt voice clone mark --write    # adds synthetic: "a line in the owner's cloned voice"
```

`yt audio retime` takes a text reading's line edges from this sidecar. A copy of the same length (louder, a click fixed) uses them as they are. A copy at another tempo uses them scaled, when the heard line starts show it is one tempo change (2% or more, at least 4 lines). A trimmed or cut copy keeps the transcript's edges, and retime says so.

A beat counts as cloned when the sidecar next to `voice.file` (the part of the name before the first dot, plus `.json`)
names it, by beat number and label. Editing the line afterwards does not make it un-cloned: lint says the text changed and
asks you to re-run the clone or confirm with `mark --write`. `yt cut lint`, and so `yt build`, stops on a cloned beat with no mark, with no waiver, and on a mark
that names an AI vendor or model (`packaging.vendorNames`).

The clone files never use the `draft-` names, so the draft voice check passes them. The booth's guide voice stays a local
draft and never reaches a final.

## A one-line change does not rebuild the whole reading

`yt voice clone apply` keeps the chained and levelled file from the last apply. When only some lines changed (same text and take bytes means unchanged), it chains and levels just the changed lines at the gain already on the file, transcribes just those stretches, moves every other line and its words over as they were, then runs retime as before. It measures the loudness of the whole file once at the end and notes it if it moved more than 0.5 LU. A removed line leaves the lines after it as they were; a changed length moves what follows.

It falls back to the whole rebuild, with one line saying why, when there is no earlier apply, when the voice, model, chain, delivery or loudness target changed, or when the levelled file is gone. `--full` forces the whole rebuild.
