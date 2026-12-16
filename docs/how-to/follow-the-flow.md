# Follow the flow

A video folder with `"flow": {}` in its `video.json` tells its session where the video stands and what comes next. You don't run anything. The session gets the stage list when it starts, one line when a stage changes, and (with `flow.drive` on) it is sent on when it stops with work left that isn't yours. A folder without `flow` works as it always did.

## Where it stops for you

- the picks: thumbnail, title, hook, voice style, voice lines, music, sound effects
- the storyboard, with the story brief shown beside it, and the pace (fast, medium or slow) with the lead's pick (`pick-the-pace.md`)
- the final watch in Resolve
- art and other creative calls

Every set of options reaches you with a score on each: the `yt:judge` agent scores them cold before you see them, drops what breaks a strict YouTuber rule and rewrites what it can make true (`check-a-video-against-the-rules.md`). The session runs it without asking.

You record, speak, upload, and say yes to every commit and push. Nothing there changes.

After an approved storyboard and after a finished build the session writes a handoff and stops, so you can clear it. A fresh session goes on from there.

## The stages

The stages are read from the files the tools already write (`tools/flow/lib/stages.mjs`), so nothing is ticked by hand: start, thumbnail, title, hook, story brief, data check, recording, moments, cut, voice style, voice draft, voice lines, storyboard, voice, music and effects, build and final watch, readings. Each one is done, stale, missing, failed, skipped, or waiting for you. A video planned in another file than `cut.json` names it in `flow.beats`.

## Resolve early

The draft goes into Resolve as soon as the first cut and preview exist, and every later round updates Resolve too, not only the mp4 (owner, 2026-12-14: "I want to put to resolve the draft as soon as possible in the yt pipeline, since it's much faster to fix there, since one shot is being fixed not the full video"). So `yt build --draft --resolve` is not held back for the build stage: the session runs it right after the cut, before the voice and sound stages are finished, and again after each of your note rounds. The build stage still reads "a draft" until the final build; the final watch is still yours. The flow's stage list is unchanged, only when the draft import happens.

The import is incremental. Resolve's scripting API can swap the media of a clip (`MediaPoolItem:ReplaceClip`), which keeps its place, in point and length. It cannot ripple or re-time a clip or change the audio lanes. So when only some beats were re-rendered, yt swaps just those clips in the existing timeline (`tools/roughcut/lib/resolve-patch.mjs` picks them). A changed beat length or count, another in point, a voice, music, sound or caption file whose content changed (the same file in a new build folder does not count; clips are matched by content, `contentId` in `resolve-patch.mjs`), a new project or format, a final build, or `yt build --full` gives a new timeline as before. If Resolve refuses the swap, the same click falls back to a full import. Because the media is replaced in the media pool, older timelines that play the same file change with it. Why a length change cannot patch yet: `docs/explanation/resolve-ripple-update.md`. This was written without running it against Resolve: check the first patched round by eye.

## Why the thumbnail comes second

The thumbnail is the first thing after the idea, then the title, then the hook (owner, 2026-12-09: "I also want thumbnail to be second important in the order after idea, then title"). Three reasons:

- The packaging drives the clicks, so it is about half the result. The owner's thumbnail guide puts it this way: why spend 10% of the time on something that decides 50% of the result ([the owner's thumbnail guide](../explanation/thumbnail-guide.md), part one).
- Top creators settle the thumbnail before they make the video, not an hour before it goes live (same guide; bank rules TH69 and TH81).
- A thumbnail planned before recording tells the recording which real moment to catch (TH68). The picture needs a real frame, so the frame has to be filmed.

Both stages write `packaging/candidates.json`: the 3 thumbnail ideas first, then the 10 titles once the thumbnail is picked (`write-packaging-candidates.md`, `make-the-thumbnail.md`). Each is judged by the `yt:judge` agent for the packaging step, on its own part of `judge/packaging.json`: new titles never reopen a picked thumbnail. The glance (`yt packaging glance`) belongs to the thumbnail stage.

A video folder from before this order had one stage, "title and thumbnail" (`candidates` in `flow/state.json` and `flow/baseline.json`). Both new stages read that old entry, so a stage settled, accepted or skipped there stays that way. A folder that never wrote its packaging shows the thumbnail as the next work and nothing after it changes: a stage reads its own files and no later stage waits for it.

## What is held back

- `yt flow start draft` refuses until the voice style stage is done: the owner picks with `yt voice style pick <id> --words "<their words>"` (`pick-a-voice-style.md`). A video already past the script reads as its channel's style and isn't held. The baseline never skips this stage.
- `yt storyboard approve` refuses while a section of `brief.md` is blank or the beats were not checked against the data. Before a recording the `yt:beat-checker` agent makes that check and writes `flow/data-check.json`; after one it is `yt hook check`. A `wrong` finding stays open until the beats change, or the lead writes `"settled": true` on it with the owner's words in `words`.
- `yt build --final` refuses a voice line with no source, and names the beat by its timeline time. A draft build only warns. A line has a source when the owner picked or edited it in `voice-draft.json`, or when its words are the owner's own: a fact of kind `owner`, the words of a voice change, the free take, or the hook sentence you picked. Case, spaces and punctuation don't count; one changed word does.
- An overnight build may pick for you (owner, 2026-12-13: "make overnight include voice music and sound, I want the completed ready to publish video"): voice lines with `yt voice night-pick`, music and effects through their picks files, and the storyboard with `yt storyboard approve --night <night folder> --words "<your words>"`, which works only after an approval of your own and is replaced by your next one. A final build counts both, with a note naming them, and the flow still shows the night's lines as open for you. The morning report lists every night pick (`skills/overnight/morning.md`). Nothing is uploaded.
- Lines that were in the cut when the flow was switched on are in `flow/baseline.json` and are left alone until they change. They count once you have seen that file.

- A stage that waits for your pick (thumbnail, title, hook, voice style, voice lines, storyboard, music and effects) waits for the judge first, and goes stale when its options change after judging: a rewrite, a new candidate, refs re-pointed after recording. A stage you picked before the judge existed stays as it was. At the thumbnail, one with a sketch or frame also waits for `yt packaging glance`, and a changed picture makes the stage stale again.
- `yt flow end <stage>` of a stage that reads as done, and `yt flow accept <stage>`, refuse while the stage's rules check (`rules/<step>.json`) is missing, stale or has a strict YouTuber rule failed without your waiver in your words (a YouTuber note or our-data fail never blocks; every rule of the step, all three groups, needs its entry), or its options are not judged as they are now. `--failed` is never held back.

None of these has a waiver, and an agent never settles a finding or accepts a stage on its own. Shorts are not held back here.

## What an agent may read

Each agent file lists what it reads, and the brief that starts it names the video's own files. Nothing blocks another read; it is an instruction. `capture/` and old transcripts are only for the moments miner.

## Sending a session on

With `"flow": { "drive": true }` a session that stops is sent to the next step, with the stage, the reason and the command. That happens only when the step is an agent's, nothing is paused, over its cap or at a phase boundary, and this turn worked in the folder (an edit there other than `scratchpad.md`, or a `yt` command that does more than read). It doesn't happen when another session's message started the turn, when a question, a refused call, a plan or a background task is open, when the session's last words ask for you, while something is recording, or while a render or heavy job holds its lock. The same step with the same inputs is sent once in a session, and at most 20 steps are sent between two of your messages. Each sent-on turn counts toward the caps.

Your own message comes first. "Stop", "wait", "no" or "not yet" holds that session until your next message. A question ("why is beat 3 so long?") is answered and the turn ends there. A request ("can you fix beat 4?") or "go on" doesn't hold anything.

One session drives a folder at a time (`flow/lease.json`, free again after 30 quiet minutes). When a lock or a recording held it back, the next turn picks it up.

## Switching it on

Add `"flow": {}` to `video.json`. New videos get `"flow": { "drive": true }`, so the session is sent on from the start (owner, 2026-12-10: "go ahead", on switching driving on in `yt init` and the video folders). The first run writes `flow/baseline.json`: the stages that are skipped because the video is past them, the stages taken as they are, and the voice lines that have no source yet. When there is anything in it the flow stays paused until you have seen it. Then say so, and the session runs `yt flow resume` with your words. A video that was already exported or uploaded has everything before its build taken as it is. The file is written once; if it goes missing, the flow asks for it back from git instead of writing a new one.

Say "stop the flow" at any time. The session records your words with `yt flow pause`.

## What it may spend

10M token units between two of your messages and 150M on the whole video, counted the way `yt tokens` counts, and only for the steps the flow started. Over either it stops and says the number. Change them in `video.json`:

```
"flow": { "cap": { "between": 10000000, "video": 150000000 } }
```

## The commands, for agents

```
yt flow                                   the stages, the next step, what was spent
yt flow start <stage>                     before a step
yt flow end <stage>                       after it (--failed "<why>" when it could not be done)
yt flow pause "<the owner's words>"       the owner said to stop
yt flow resume ["<owner's words>"]        the owner said to go on (the words are needed the first time)
yt flow accept <stage> "<owner's words>"  the owner takes a failed or stale stage as it is
```

A step that ends without its stage being done is a failed try. After two failed tries on the same inputs the stage waits for the owner. `accept` on the story brief or the data check only lets it run again: its file still has to be made. A run belongs to the session that started it, and another session can't end it, or start the same stage while that one is about.

`flow/state.json` holds the runs and is not committed (`flow/.gitignore`); `flow/baseline.json` is.
