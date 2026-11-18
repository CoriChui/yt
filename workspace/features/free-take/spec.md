# Free take

The owner talks over the finished, voiceless picture, as if explaining it to a friend. The tools trim the take (repeats, false starts, stalls, dead air) and never reword it. The picture then follows the voice. Why: `channels/agent-devlog/voice.md`. The owner said yes to building this on 2026-11-18.

## Goals

- Record one or a few takes over a given picture file (a no-voice mp4), showing the first planned line and the playing picture only.
- Transcribe the take, propose trims, and cut only what the owner says yes to.
- Write the trimmed voice, its word times, and for each kept phrase where it sat against the picture when it was said.
- Make the story and hook checks read the trimmed transcript as the voice, as warnings only.
- Make a video say it is in free-take mode, and stop the word-for-word tools from failing on it.

## Non-goals

- No rewording, no rewriting, no filler removal beyond stalls (`um`, `uh`). The owner's own phrases stay.
- No automatic retime of `cut.json`. The map file is the data the picture is retimed from; applying it is the next step and the owner's call.
- No live word following and no guide voice in the free page. The booth keeps those.
- No upload, no network, no cloud transcription. Whisper runs on the Mac.

## Free-take mode

`voice.mode` in `video.json`: `"lines"` (default, today's behaviour) or `"free"`. It is in `schema/video.schema.json` and `config/defaults.json`. A channel config may set it for all its videos. In free mode:

- `yt audio script-check` does not compare words with `cut.json`. It prints the transcript size and says why, and exits 0.
- `yt audio retime` and `yt voice assemble` stop with a plain sentence that points at `yt voice free`.
- `yt cut story` takes each beat's voice from the trimmed transcript (the phrases whose picture time falls in the beat), and its errors are shown as warnings. Without a built take it reads the cut as before (the planned first line only).
- `yt hook score` also checks the opening of the trimmed transcript when there is one.

## Commands

All run in the video folder. Files go to `<output>/audio/free/` unless named otherwise. Takes go to `voice.booth.takes` (`voice/takes`), the booth's folder, in the same `seg-NNNN.wav` names.

- `yt voice free record <picture.mp4> [--port N]` starts a local page on 127.0.0.1 under a random token path. It shows beat 0's voice from `cut.json` (the one planned line) and the picture. R records from the playhead, Space plays and stops, J goes back 5 s. The recording reuses the booth's take recorder (`tools/voice/lib/take-recorder.mjs`): streamed to disk, new files only, locked once closed, a take left open is saved on the next start. Writes `free.json`: the picture and the takes with their picture offset.
- `yt voice free trims [--takes seg-0001.wav,...]` transcribes the takes (whisper, same settings as `yt audio transcribe`) into `transcript.json`, then proposes trims into `trims.json` and prints them as a list with ids and times. Nothing is cut.
- `yt voice free approve <ids|all>` and `yt voice free reject <ids>` set the owner's answer per trim (ids like `1,3,5-7`). Trims are written back with `status`: `proposed`, `approved` or `rejected`.
- `yt voice free build` refuses while any trim is still `proposed`. Then it writes `<output>/audio/voice-free.wav`, `voice-free.words.json` (the `yt audio transcribe` format, on the trimmed clock, with a `.source.json` note), `voice-free.txt`, and `voice-free.map.json`.
- `yt voice free status` says which step the video is at and what is left.

## How trims are proposed

From the words of each take, in take time. Kinds, in priority (an overlap keeps the higher one):

1. `false-start`: a short run (up to 8 words) before a pause of 0.5 s or more, followed by a run that begins with the same two words. The earlier run goes.
2. `repeat`: the same 1 to 4 words said twice in a row. The first goes, the last stays.
3. `stall`: `um`, `uh`, `uhm`, `er`, `erm`, `hmm`, `mm`. Words like "honestly", "I mean", "look", "like", "so" are the owner's and are never proposed.
4. `dead-air`: a gap between two words over `voice.free.deadAirSec` (1.2 s), and silence at the start or end of a take over 0.6 s. The trim keeps `voice.free.keepGapSec` (0.5 s) of the gap.

Each trim has `id` (1, 2, 3 in time order, renumbered by every `trims` run), `key` (take, kind, times and words), `kind`, `take`, `start`, `end` (take seconds), `text` (the words it removes), `why`, `status`. Answers are matched by `key`, so an answer survives a second `trims` run; a changed or new trim comes back as `proposed`. A rejected trim stays rejected.

## What build does

For each chosen take (in picture order; takes whose picture ranges overlap need `--takes` to pick), cut the approved trims, join the pieces with a 6 ms fade at every join, and join the takes. It reads the take files and never writes to them.

`voice-free.map.json`:

```
{ "version": 1, "mode": "free", "picture": "<file name>", "voice": "voice-free.wav", "sec": 123.4,
  "takes": [ { "file": "seg-0001.wav", "offset": 0, "voiceStart": 0, "voiceEnd": 61.2 } ],
  "trims": [ "t1-0004" ],
  "phrases": [ { "n": 1, "text": "...", "voiceStart": 0.0, "voiceEnd": 4.1, "pictureStart": 0.3, "pictureEnd": 4.9, "take": "seg-0001.wav" } ] }
```

`pictureStart` and `pictureEnd` are seconds on the picture file's clock at record time: the take's offset (the playhead when R was pressed) plus the word's take time, for the first and last kept word of the phrase. A phrase ends at sentence punctuation, a gap over 0.6 s, or 25 words. The picture follows the voice by moving each `pictureStart` to its `voiceStart`. The picture is assumed to play at 1x during a take; the page records the playhead at the start of the take only.

## Tests

Fake inputs only: a short generated wav, a fake transcriber (the real one is injected, never called in tests), no mic. Also: `yt voice assemble` refuses in free mode. Cover: the take recorder (booth tests still pass), each trim kind, id stability and carry-over of answers, build refusing on `proposed`, the cut sample counts and the map's picture times, mode handling in script-check/retime/assemble/story, the schema.
