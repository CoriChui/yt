# Talk over the picture (free take)

For a channel whose `voice.md` says the owner talks freely (Agent Devlog). The owner talks over the finished, voiceless picture. The take is trimmed of repeats, false starts, stalls and dead air, and nothing is reworded. The picture then follows the voice. The spec is `workspace/features/free-take/spec.md`. Never record for the owner.

## Turn it on

In the video's `video.json`:

```
"voice": { "mode": "free" }
```

The default is `"lines"`, the booth with written lines (`record-the-voice.md`). In free mode `yt audio script-check` no longer compares the words with `cut.json`, and `yt audio retime` and `yt voice assemble` stop and point here. Optional tuning is under `voice.free` in `config/defaults.json` (gap length, fade, phrase size).

## The steps

1. Make the no-voice picture, one mp4. Beat 0's `voice` in `cut.json` is the one planned line; the page shows it.
2. `yt voice free record <picture.mp4> [--port N]`. Open the link in the browser on this Mac. The page shows the first line and the picture. R records from the playhead, Space plays and stops, J goes back 5 s. The picture is muted while recording unless "headphones on" is ticked. The take streams to disk, goes to `voice/takes` as a new locked file (the booth's folder and recorder), and a take left open is saved on the next start. Stop the page with Ctrl-C when done. One take or a few: a retake over the same picture needs `--takes` later to pick which to use.
3. `yt voice free trims [--takes seg-0001.wav,seg-0002.wav]` transcribes the takes with whisper (not while OBS records) and prints the proposed trims, one per line with an id, the take time and what it removes. Kinds: `false-start` (a short start, a pause, the same start again), `repeat` (the same words twice in a row), `stall` (um, uh), `dead-air` (a long silence in the talk or at the edges). The owner's own phrases ("honestly", "I mean, look", "like") are never proposed. Nothing is cut yet.
4. Show the list to the owner in full. On their yes: `yt voice free approve all`, or `approve 1,3,5-7` and `reject 2,4`. Your own pick never stands in for theirs. Ask again after a new `trims` run: answers are kept for the same trim, a changed one comes back open.
5. `yt voice free build` refuses while any trim is open. It writes, in `<output>/audio/`:
   - `voice-free.wav`: the trimmed voice, 6 ms fades at each join. Set `voice.file` to it when the owner wants it in the cut.
   - `voice-free.words.json`: `{ word, start, end }` on the trimmed clock, plus `pictureAt` and `take`; `voice-free.txt` the transcript.
   - `voice-free.map.json`: each phrase with `voiceStart`, `voiceEnd`, and `pictureStart`, `pictureEnd`, the picture seconds when it was said.
6. `yt voice free status` says where the video is.

## Picture follows the voice

`pictureStart` is the take's start offset (the playhead when R was pressed) plus the word's time in the take, so it is a second of the picture file as the owner watched it. The picture is assumed to play at normal speed during a take. To retime the cut, move each beat so the phrases that began in it land at their `voiceStart`. `yt voice free retime` does that in two steps.

1. `yt voice free retime [--hook-beats N]` proposes. It prints one line per beat (timeline start and length, before and after), then the problems, and saves the proposal as `<output>/audio/voice-free.retime.json`. `cut.json` is not touched. Show the output to the owner in full.
2. On the owner's yes only: `yt voice free retime --apply` writes `cut.json` from that saved proposal and keeps the old file as `cut.json.bak-<time>` next to it. Then `yt build` and open the new timeline in Resolve. An agent never runs `--apply` on its own pick.

Each beat starts where its first phrase's voice time minus the phrase's lead-in puts it, so the picture under the phrase is the picture it was said over. Only the length of a beat changes (`dur`, `out` or `placeholder`, speed kept), in whole frames. A beat that gets longer is listed: its clip needs that much more source. Sound cues (`sfx`) move with the beat they sit in and keep their offset from its start. A cue that no longer fits a shorter beat goes to the beat's last frame and is listed as a problem. The proposal shows each moved cue's before and after time, and `--apply` writes them. A cue in a kept hook beat stays.

What it keeps as it is and lists as a problem, never guessing: a beat with no phrase over it; a beat whose start an approved trim crosses; a hook beat (up to the first `hookEnd: true`, or the first N with `--hook-beats`), which is locked; a beat that would need under one frame; a phrase that lands a frame or more off its voice time because of those; a voice and a cut that end apart.

It refuses outside free mode, with no map, when `trims.json` is newer than the map or its approved trims differ from the map's (build again), when `cut.json` or the map changed since the proposal, and once a map has been applied. The map's picture times describe the picture as it was recorded, so a second retime on the same map would move an already moved cut. After an apply, make the picture from the new cut, record again and build a new map.

## What the checks do

`yt cut story` takes each beat's voice from the phrases that began inside it (by picture time) and shows its errors as warnings. `yt hook score` also checks the opening of the trimmed transcript against the channel's speech checks, as a warning. Both read `voice-free.map.json`; before a build they read the cut as written.

Why free talk: `channels/agent-devlog/voice.md` and `docs/explanation/channel-voice.md`.
