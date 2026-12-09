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

## Judge the list first

Run `yt rules checklist style` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/style.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary style`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note.

The `yt:judge` agent does this, with the video folder and the step `style`. It scores every style 0 to 10 for this video against the checklist and story-principles, drops a style that breaks a YouTuber rule for it, and writes `judge/style.json` and `rules/style.json`. It runs before the owner sees the list, without asking. `yt rules judgment style` prints every style with its score; show the owner that, in full. A new style added later makes the judgment stale.

## Pick one

The pick is the owner's, with their words:

```
yt voice style pick building-games --words "<their words>"
```

It writes `voice.style` and `voice.styleWhy` (the words with the date) into the video's `video.json`. It refuses a style the judge dropped, and warns when the list is not judged. A channel's `config.json` can't pick for its videos. Picking another style over an existing `voice-draft.json` says so: ask the script writer for new versions if the lines should change.

## A video that has no pick

- A new video: `yt voice bank` and `yt voice sheet` refuse and list the styles, and `yt flow` waits for the judge, then the owner, at the voice style stage. `yt flow start draft` refuses until the pick.
- A video already past the script (it has a `voice-draft.json`, voice lines after the first beat in `cut.json`, a free take or a `voice.file`): it reads as the style named like its channel (`agent-devlog` on Agent Devlog), and the voice tools say so in one line. Nothing changes for it until someone picks.
- A pick that isn't a style here: every voice tool refuses it by name.

## What the style changes

- `yt voice bank` reads the style's bank. `voice.bank` in `video.json` still wins.
- `yt voice sheet` gives each beat room for `wpm.max` words a minute, and takes the owner's sample from the style's rules.
- `yt voice lint` warns `too-fast` past the same room. On a guide lines file the `squeeze` limit is a picked style's `wpm.max`, else `audio.maxWpm`.
- The script writer reads the style's rules, moves, patterns and lexicon.

To make a new style, see `make-a-voice-style.md`.
