# Draft the voice before recording

There are two ways to make the voice. `voice.mode` in `video.json` says which: `lines` (or nothing) is a script the owner picks from, `free` is talk over the finished picture.

First the video needs a voice style, the owner's pick (`pick-a-voice-style.md`). Without one, `yt voice bank` and `yt voice sheet` refuse a new video and list the styles.

## Both modes: the facts

`voice-facts.json` in the video folder says what may be said, per beat label:

```json
{ "the jump fails": [
  { "id": "f1", "text": "the hero fell through the floor", "source": "scratchpad 14:02" },
  { "id": "f2", "text": "it's broken anyway", "source": "capture/prompts.jsonl", "kind": "owner" } ] }
```

`kind: owner` is the owner's own message, word for word. `yt voice sheet` writes `<output>/audio/voice-sheet.md` and names the beats with no facts. Beat labels must be unique.

## Free mode

The sheet is a talking sheet: what is on screen and up to three prompts per beat, the owner's own messages first, then the other facts on one line. Nothing on it is a line to read. Then record with `yt voice free record` (`talk-over-the-picture.md`).

## Lines mode

1. `/yt:script` (or the storyboard's own hint, "N beats have no voice draft") sends the `yt:script-writer` agent.
2. The agent reads the style (`yt voice style show`) and the whole phrase bank with `yt voice bank --part N`, makes templates from real lines told in the same situation, fills them with the facts and writes `voice-draft.json` (`schema/voice-draft.schema.json`): 2 or 3 versions a beat.
3. `yt voice lint` warns. It never refuses.
4. The owner picks, in the chat with their words or on a page: `yt voice pick` prints a link to this Mac. Per beat it shows the frame, the line the cut has now, every version with lint's warnings (scripted words marked, the writer's `note` and its own suggestion shown), the facts behind them and how many words fit. A click picks, the line can be edited there, and the owner's words are optional. Each answer is saved at once as `picked`, `words` and `edited` in `voice-draft.json`, nothing else is written, and `cut.json` is not touched. "Now" keeps the cut's line. "None" takes no version and leaves a comment: the writer then rephrases it with templates, or, with "keep my words" ticked, fixes only the grammar and syntax. Copy picks gives every pick with its full text. A line with an open `[...]` can't be picked, and a pick made on an older version of the draft is refused until the page is reloaded.
5. The passes over the whole script and the read aloud: `hold-the-script-together.md`.
6. A fresh editor puts the picked lines in `cut.json`. Then `yt voice approve`, `yt voice claims`, and the recording: the booth (`record-the-voice.md`) or the clone (`clone-the-voice.md`).

## What lint looks for

- `copied-words`, `copied-sentence`: 8 words in a row, or a whole sentence of two words or more, from one bank quote, also when commas set it off.
- `unknown-bank`, `bank-not-read`, `bank-missing`: a key that isn't there, a part whose code wasn't handed back, no bank on this Mac.
- `no-fact`, `unknown-fact`: nothing backs the line, or the fact is not this beat's.
- `too-fast`: over the style's `wpm.max` words a minute of the beat (a run-on line has the time of all its beats). A video drafted before styles keeps the old 2.3 words a second.
- `opener`: "look", "okay" or "well" opens more than two sentences in ten beats, in the picked lines or in one version letter.
- `repeat-opener`: "but", "so" or "also" opens lines close to each other.
- `scripted`: a word the channel's `speech.scripted` lists. No list, no warning.
- `term`, `not-shown`: another name for a thing in `voice.terms`, or a thing the beat's picture doesn't name.
- `time-word`, `stock`, `em-dash`, and `placeholder` on a picked line.
- `beat-gone`, `beat-missing`: the cut changed since the draft.
- `old-pick-id`: a version has the id of the line picked for another beat.
- By ear (`tools/core/lib/by-ear.mjs`, heuristics for plain English): `fragment` (more than `story.thresholds.fragmentPctMax`, 20%, of the line's sentences have no verb: "Double.", "Day one."), `gapped-clause` ("and she, a drill"), `gag-list` (`gagSubjectsMin`, 3, comma-joined clauses with different subjects in one sentence), `bare-possessive` ("Hers waves" with no "her X" before it).

`yt voice lint voice/lines.json` reads a guide lines file (`{ lines: [{ n, slug, text, slotStart, slotEnd }] }`, the guide voice's input) as one track: the by-ear checks, `fragments` over the whole track, and `squeeze` on a line over a picked style's `wpm.max`, else `audio.maxWpm` (180), words a minute of its slot.

It can't hear whether a line is true or funny. Read every line against its facts.

## The bank

Real lines said in other people's videos, with the situation each was said in. It's not in this repo, because the quotes name vendors: it is the voice style's, at `<outputBase>/voice-styles/<id>/bank.json` (the `agent-devlog` style keeps the old `<outputBase>/channels/agent-devlog/voice/bank.json`), or where `voice.bank` in `video.json` points. `yt voice bank` lists the situations, a style's empty ones with 0, and `--situation <name>` prints one. The moves and word counts are the style's (`yt voice style show`). A style with no bank has no writer; `make-a-voice-style.md` makes one.
