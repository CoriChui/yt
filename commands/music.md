---
name: music
description: Propose Epidemic Sound music for the cut. Finds the spots that want music (intro, breaks, end, and under the voice only where the story brief asks), files 3 to 5 candidate tracks per spot into the music library and writes them as a proposal the studio shows. Never picks a track. Run it in a video folder with a cut list.
argument-hint: "[extra words for the mood, if any]"
disable-model-invocation: true
---

# Music for this cut

Arguments: $ARGUMENTS

Run this in a video folder (one with `video.json` and `cut.json`). It often runs as a background helper while the lead does other work.

This command proposes. It never picks. The owner listens in the studio, clicks Use on the track they want, and runs `yt audio music apply --write` themselves. You never write `cut.json`, never write `music-picks.json`, and never run `yt audio music apply --write`.

`<output>` is the video's output folder: `paths.output` in `video.json` if it is set, else `~/Movies/yt/<slug>`. `<library>` is the music library: `audio.music.library` in the config, `~/Movies/yt/music` by default.

1. **Check the recorder.** Run `yt rec status`. If OBS is recording, stop and tell the owner: filing a track converts it with ffmpeg, which would make the recording stutter. The guard refuses `yt audio music add` while recording anyway.
2. **Read the spots.** Run `yt audio music spots`. It lists the places music fits by default, each with its beats, timeline time and length:
   - `intro`: the beats before the first voice line;
   - `break`: silent beats between voice lines that last `audio.music.breakSec` (4 s) or more, or last 1 s or more at a scene change;
   - `end`: the beats after the last voice line.
   Use `yt audio music spots --json` when you want the numbers as data.
3. **Read the story brief** (`brief.md` in the video folder), its "Music" section above all. Music goes under the voice only where that section asks for it, by beat or by scene. Each such ask becomes a spot of its own with `underVoice: true`, and its `ask` holds the brief's words exactly. With no Music section, or one that asks for nothing under the voice, no spot is under the voice. If the section says no music at all, write an empty proposal (`{ "spots": [] }`) and report that.
4. **Say what each spot wants**, one line each: the mood, a tempo range in BPM, and the length it has to fill. Use the brief, the beat labels and the argument words. This line is the spot's `mood`.
5. **Look in the library first.** `yt audio music find <mood words> --min-sec <spot length>` lists tracks already filed. A good one is a candidate as it is, with no new download.
6. **Search Epidemic Sound** through its MCP server: `SearchRecordings` with the mood words and the tempo range, then `SearchSimilarToRecording` from a good hit. Keep 3 to 5 candidates per spot (`audio.music.candidates`, 4 by default). Each must be long enough for the spot from some in-point. Prefer tracks that sound different from each other, so the owner has a real choice.
7. **Download and file each candidate.**
   1. `DownloadRecording` by the track id, into a scratch folder outside every git repo (for example one made with `mktemp -d`). Never into the video folder or the foundation.
   2. `yt audio music add <the downloaded file> --id <track id> --title "<title>" --bpm <bpm> --moods <a,b> --genres <a,b>`, with the BPM, moods and genres from the search result. It copies the file into the library, converts it to 48 kHz so it never clips, writes its licence record and re-indexes. Leave out a field the search result didn't give.
   3. Find the track's index id: the entry in `<library>/index.json` whose `file` is the `epidemic/...` name `add` printed after `added:`. That `id` (not the Epidemic id) is what the proposal names. When `add` says the track is a duplicate, it is filed already: use the entry with that `epidemicId`.
   4. When the brief or the owner wants a track without drums (or without another part), download its stem bundle too (`DownloadRecording` in the bundle format, into the same scratch folder) and run `yt audio music stems <index id> --from <the bundle>`, then `yt audio music stems <index id> --keep <the other stems>`. The sum is one more candidate. Never subtract a stem from the full mix: the mix is mastered and the result is wrong.
   5. When a spot is longer than a good candidate, `yt audio music extend <index id> --sec <the spot's length>` makes a longer version that repeats a long stretch from a matched bar (it needs the track's BPM). It is one more candidate, and the report says where it jumps and how good the match is. If it refuses (no good match), say so in the report.
   6. When a spot needs an exact length and no candidate fits, `EditRecording` may make a fitted version of one candidate. File it with `yt audio music add <file> --id <its id> --title "<title> (edit)" --edit-of <the original id> --target-sec <the length>`. It is one more candidate, never a replacement for the original.
8. **Write the proposal** to `<output>/audio/music-proposal.json` (make the folder if needed). The studio reads exactly this shape:
   ```json
   { "spots": [
     { "from": 1, "to": 2, "mood": "calm, a little curious; 80-100 BPM; 9 s",
       "underVoice": false, "ask": null,
       "candidates": [ { "id": "<music index id>", "in": 0 }, { "id": "<music index id>", "in": 12.5 } ] } ] }
   ```
   - `from` and `to` are beat numbers from 1, both included, from `spots` or the brief's ask.
   - `underVoice` is `true` only for a spot from the brief's Music section, and then `ask` holds the brief's words. Otherwise `underVoice` is `false` and `ask` is `null`.
   - `in` is a suggested in-point in seconds, so the part that plays fits the spot: `in` plus the spot's length stays inside the track. Use 0 when you have no reason for another start.
   - There is no `pick` field and no order of preference. Nothing is chosen.
9. **Report** in under 10 lines: each spot by timeline time with its beats and how many candidates it has, anything that failed (a search with no fitting track, a download or a filing that failed, with its error line), and the one command for the owner: `yt audio sfx studio`. The studio shows each spot as an empty bar on the music lane with its candidates listed first.

## Hard rules

- Never pick a track. Never write a pick into `cut.json` or `music-picks.json`, and never run `yt audio music apply --write`. That needs the owner's own yes.
- Music under the voice only where the brief's Music section asks for it.
- Epidemic Sound only, through its MCP server or the owner's own downloads. No sound made by an AI tool of any kind, and the server's voiceover tools are never used.
- Nothing from Epidemic goes into a git repo, the house sound set or a house export. Files stay in the music library.
- No AI vendor or model name in a title, a mood line or anything else you write.
- Refuse while OBS records (step 1). `stems` and `extend` refuse too. Show the owner timeline times, never source times.
- A search or a download that fails once is retried once at most; a second failure drops that track and the report says so. Never loop.
