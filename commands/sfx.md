---
name: sfx
description: Propose sound effects for the cut, on story moments only and inside the budget (about 4 a minute). Picks the moments that earn an effect, finds 2 to 4 candidate sounds for each (house set, library, then Epidemic Sound) and writes them as a proposal the studio shows. Never picks a sound. Run it in a video folder with a cut list.
argument-hint: "[extra words about the sound, if any]"
disable-model-invocation: true
---

# Sound effects for this cut

Arguments: $ARGUMENTS

Run this in a video folder (one with `video.json` and `cut.json`). It often runs as a background helper while the lead does other work.

This command proposes. It never picks. The owner listens in the studio, clicks Use on the sound they want, and runs `yt audio sfx apply --write` themselves. You never write `cut.json`, never write `sfx-picks.json`, and never run `yt audio sfx apply --write`.

`<output>` is the video's output folder: `paths.output` in `video.json` if it is set, else `~/Movies/yt/<slug>`. `<library>` is the sound library: `audio.sfx.library` in the config, `~/Movies/yt/sfx` by default.

The rules (AGENTS.md, "Look and sound"): effects go on story moments only (a reveal, a result, a fail, a deliberate transition, a joke). Never on text or boxes appearing, and no typing ticks. About 4 a minute on average, at most 8 in any minute and 6 in the first minute (`audio.sfx.budget`). Fewer is fine. A minute with no effect at all is fine too: the voice, the music and the artifact's own sound carry most of a video.

1. **Check the recorder.** Run `yt rec status`. If OBS is recording, stop and tell the owner: filing a sound measures it with ffmpeg, which would make the recording stutter. The guard refuses `yt audio sfx add` while recording anyway.
2. **Read the moments.** Run `yt audio sfx moments --json` once to get the cut's `stamp` (it goes in the proposal), then `yt audio sfx moments` to read. It lists each beat with a `peak` tag (reveal, fail, twist, difference, joke, quote) and each scene change, by timeline time, then the budget: how many effects the cut has in each minute and how many are left.
3. **Read the story brief** (`brief.md` in the video folder), its "Sound" section if it has one. A moment the brief asks for comes first. If the section says no effects, write an empty proposal (`{ "cues": [] }`) and report that.
4. **Choose the moments**, strongest first, until the budget is used or the strong moments run out:
   - a peak the voice points at (the line says it happens) beats a peak it doesn't;
   - a reveal or a result beats a scene change; a scene change earns a sound only when it is a deliberate transition, not just a new shot;
   - never two effects closer than 0.4 s (`minGapSec`), and leave the existing cues where they are (they count against the budget too);
   - watch the beat around the moment in the preview and put `at` on the frame where it happens, in timeline seconds. A swish may lead its move by up to 150 ms.
   Give each a `moment`, a few plain words that say what happens ("the lid falls off"), and a `role`, one of the house kinds (`audio.sfx.house.kinds`: tap, click, swish, whoosh, reveal, fail, impact, pop). No role for text appearing.
5. **Find 2 to 4 candidates for each**, in this order:
   1. The house set: the sounds starred under that role in `<library>/house.json` (`{ "sounds": [{ "id", "kind" }] }`). These are the channel's own sounds and come first.
   2. The library: `yt audio sfx find <role and moment words>`. Prefer round sounds with a soft attack and a low-mid pitch; skip anything with click, tick, beep or blip in the name.
   3. Epidemic Sound through its MCP server: `SearchSoundEffects` with the role and moment words, `SearchSimilarToSoundEffect` from a good hit. `DownloadSoundEffect` by id into a scratch folder outside every git repo (for example one made with `mktemp -d`), then `yt audio sfx add <file> --source epidemic --id <uuid> --title "<title>"`. Find its index id: the entry in `<library>/index.json` whose `file` is the `epidemic/...` name `add` printed after `added:`. An Epidemic sound is used per video and never joins the house set.
   Use the index `id` of each sound, never a path. Prefer candidates that sound different from each other, so the owner has a real choice.
6. **Write the proposal** to `<output>/audio/sfx-proposal.json` (make the folder if needed). The studio reads exactly this shape:
   ```json
   { "stamp": "<stamp from yt audio sfx moments --json>", "cues": [
     { "at": 12.25, "beat": 4, "moment": "the lid falls off", "role": "fail",
       "candidates": [ { "id": "<sound index id>" }, { "id": "<sound index id>" } ] } ] }
   ```
   - `at` is a timeline time in seconds, inside the cut. `beat` is the beat number from 1.
   - `moment` is required: the studio leaves out a cue without one.
   - `stamp` is the cut's stamp when you made the plan. After a retime or a tighten the studio and `moments` say the plan is old; run `/yt:sfx` again then.
   - There is no `pick` field and no order of preference among the candidates. Nothing is chosen.
7. **Check the count.** The proposed cues plus the cut's own cues must fit the budget: no minute over its cap in `yt audio sfx moments`, counted with your proposal. If they don't fit, drop the weakest moments, not the strongest.
8. **Report** in under 10 lines: how many cues you proposed and the effects per minute with them, each cue by timeline time with its moment, anything that failed (a search with no fitting sound, a download or a filing that failed, with its error line), and the one command for the owner: `yt audio sfx studio`. The studio shows each proposed cue as a dashed mark on the sound lane with its candidates listed first.

## Hard rules

- Never pick a sound. Never write a pick into `cut.json` or `sfx-picks.json`, and never run `yt audio sfx apply --write`. That needs the owner's own yes.
- Story moments only, inside the budget. No effect on text, boxes or a card appearing, and no typing ticks.
- Licensed sounds only: the house set, the library, or Epidemic Sound through its MCP server. Never make, generate or synthesise a sound, and the server's voiceover tools are never used.
- Nothing from Epidemic goes into a git repo, the house sound set or a house export. Files stay in the sound library.
- No AI vendor or model name in a moment or anything else you write.
- Refuse while OBS records (step 1). Show the owner timeline times, never source times.
- A search or a download that fails once is retried once at most; a second failure drops that sound and the report says so. Never loop.
