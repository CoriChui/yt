# Pick a voice style

Every video picks a voice style before its voice draft. The style is how the script writer talks and what `yt voice lint` holds the lines to: the rules, the moves, the phrase bank and the target speed. Why styles exist: `docs/explanation/voice-styles.md`.

## See the list

```
yt voice style list
```

One line a style: id, title, speed, bank size and where it came from. A `*` marks the one this video uses. `yt voice style show <id>` prints what it is for, the speed and why, the measured channels, and the full path of every file. With no id it shows this video's style and how it was found.

Today there are two:

- `agent-devlog`: the Agent Devlog voice from before styles (`channels/agent-devlog/voice.md`, `voice/moves.md`, the old bank). Up to 138 words a minute, the old 2.3 words a second.
- `building-games`: game devlog narrators, 150 to 170 words a minute.

## Pick one

The pick is the owner's, with their words:

```
yt voice style pick building-games --words "<their words>"
```

It writes `voice.style` and `voice.styleWhy` (the words with the date) into the video's `video.json`. A channel's `config.json` can't pick for its videos. Picking another style over an existing `voice-draft.json` says so: ask the script writer for new versions if the lines should change.

## A video that has no pick

- A new video: `yt voice bank` and `yt voice sheet` refuse and list the styles, and `yt flow` waits for the owner at the voice style stage. `yt flow start draft` refuses until the pick.
- A video already past the script (it has a `voice-draft.json`, voice lines after the first beat in `cut.json`, a free take or a `voice.file`): it reads as the style named like its channel (`agent-devlog` on Agent Devlog), and the voice tools say so in one line. Nothing changes for it until someone picks.
- A pick that isn't a style here: every voice tool refuses it by name.

## What the style changes

- `yt voice bank` reads the style's bank. `voice.bank` in `video.json` still wins.
- `yt voice sheet` gives each beat room for `wpm.max` words a minute, and takes the owner's sample from the style's rules.
- `yt voice lint` warns `too-fast` past the same room. On a guide lines file the `squeeze` limit is a picked style's `wpm.max`, else `audio.maxWpm`.
- The script writer reads the style's rules, moves, patterns and lexicon.

To make a new style, see `make-a-voice-style.md`.
