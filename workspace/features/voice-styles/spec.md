# Voice styles

The owner's words (2026-12-09): "we also need the voice rules, patterns, banks, templates as a reusable configuration in yt, we should be able to select one from the list. we need the required step in yt to select the preferrable configuration from the list. For now it will be building games, we may add more in the future. There should be skill that does what we did in this session. Analyzed 10-30 videos, research, and save new configuration after that. All this should be automatic except ask questions: 1. how many youtube videos for analysis 2. what category 3. tell what preferrable speech speed and confirm 4. some additional questions if needed".

## What a style is

A voice style is everything the script writer and the voice checks need to sound like one kind of video: the rules for how the voice talks, the patterns measured from real narrators, a lexicon of measured markers, the phrase bank, the moves (templates), a target speech speed and where all of it came from.

Today there is one of these, spread over three places: `channels/agent-devlog/voice.md`, `channels/agent-devlog/voice/moves.md` and the bank at `<outputBase>/channels/agent-devlog/voice/bank.json`. It becomes the style `agent-devlog`, with nothing moved.

The first new style is `building-games`, from the 2026-12-08 research on game devlog narrators.

## Where the files live

Quotes stay out of the repo, as the bank does today: a quote can name a vendor, and this repo's commits can't.

In the repo, `voice-styles/<id>/`:

- `style.json`: id, title, what it is for, the situations its bank sorts by (`situations`; one with no entries yet is listed with 0 and the writer takes the nearest), the target speed (`wpm.min`, `wpm.max`, `wpm.why`), the source (date, category, videos, channels, words, and per channel the measured numbers, no quotes) and, when the files sit elsewhere, where they are. Checked by `schema/voice-style.schema.json`.
- `rules.md`: how the voice talks. Same role as a channel's `voice.md`.
- `moves.md`: the moves and templates the writer bends.
- `patterns.md`: the measured patterns (sentence length, openings, jokes, progress markers, endings), numbers and short paraphrases only.
- `lexicon.json`: markers per 1,000 words by group (person, tense, softeners, connectors, pointing, progress) and the common 2 and 3 word n-grams with how many channels use them. Written by `yt voice measure lexicon --json`.

Only `style.json` is required. `files` in it can point a part at another foundation path, and `bank` at another path under `<outputBase>`. The `agent-devlog` style uses both: its rules are `channels/agent-devlog/voice.md`, its moves `channels/agent-devlog/voice/moves.md`, its bank `channels/agent-devlog/voice/bank.json`.

Outside the repo, `<outputBase>/voice-styles/<id>/`:

- `bank.json`: the phrase bank, the same schema as today's (`quote` and `situation` required, `phrase`, `means`, `tone`, `idiom`, `channels`, `channel`, `id`, `t`, `url` optional).
- `research/`: `report.md` (the narrator report, quotes allowed), `videos.json` (the picked videos), `caps/` (the downloaded captions), `measure/` (the pace and lexicon output with first sentences), `study/` (yt study output).

`yt voice style check` refuses a repo file that holds the runtime's vendor name or an em-dash.

## Commands

- `yt voice style list [--json]`: id, title, wpm range, bank size (or "no bank yet"), source (videos, channels, date). A mark on the video's own style.
- `yt voice style show [<id>] [--json]`: the style and the full path of every file, part by part, with "missing" for a file that isn't there. No id: the video's style, and how it was resolved.
- `yt voice style pick <id> --words "<owner's words>"`: writes `voice.style` and `voice.styleWhy` (the words with the date) into the video's `video.json`. It refuses an unknown id and a pick with no words. Picking another style over a draft says the draft was written with the old one.
- `yt voice style new <id> --title "<title>" [--wpm 150-170]`: makes `voice-styles/<id>/` with a `style.json` and stub `rules.md`, `moves.md`, `patterns.md`, and the data folder `<outputBase>/voice-styles/<id>/research/caps/`. Refuses an id that exists.
- `yt voice style check [<id>]`: the schema, every named file there, no vendor name or em-dash in the repo files, `wpm.min` at most `wpm.max`, the lexicon's shape, the bank loads. A bank not there yet is a warning, everything else an error.
- `yt voice measure text <file.vtt>`: the caption as plain text (rolling auto-caption repeats removed, tags and `[Music]` dropped).
- `yt voice measure pace <caps dir|files> [--json]`: per video and per channel the words, minutes, words per minute, punctuation marks per 100 words, words per sentence (only when a file has more than 3 marks per 100 words), first person per 1,000 words, and the first two sentences; then the field: median, range and the channels inside a given `--range 150-170`.
- `yt voice measure lexicon <caps dir|files> [--talk <file>] [--json] [--min-channels N]`: the markers per 1,000 words and the n-grams most channels use, the field against a talk when `--talk` is given. `--style <id>` reads the field from the style's `lexicon.json` instead of captions.
- `yt voice measure phrases <caps dir|files> --list <file> [--json]`: for each candidate phrase, how many channels say it, the hits and up to three places with a quote and a link. The counting step of bank mining.

A caption file is named `<channel>.<video id>.<lang>.vtt`, the way `yt-dlp -o "%(channel)s.%(id)s.%(ext)s"` writes it. When a video has both `en-orig` and `en`, `en-orig` is read.

## Which style a video uses

1. `voice.style` in the video's own `video.json` (a channel's `config.json` can't set it).
2. No pick, and the video is past the script: a `voice-draft.json`, a voice line in `cut.json`, a free take, or `voice.file`. Then it is the style named like the channel (`agent-devlog` for Agent Devlog videos) when there is one, else no style and today's channel paths. The tools say so in one line: "no voice style picked: using agent-devlog, the channel's style from before styles (yt voice style pick to change)".
3. Otherwise there is no style, and `yt voice bank` and `yt voice sheet` refuse with the list and the pick command.

So nothing that works today changes: an old video reads the same files and the same limits. A new video has to pick.

## Where the style is read

- `yt voice bank`: the style's bank. `voice.bank` in `video.json` still wins.
- `yt voice sheet`: the room per beat from `wpm.max` (words a second = `wpm.max / 60`), and the owner's sample from the style's rules, else the channel's `voice.md`.
- `yt voice lint`: `too-fast` from `wpm.max`, the same room the sheet gives. On a guide lines file the `squeeze` limit is `wpm.max` for a picked style, else `audio.maxWpm` as before.
- `yt voice pick`: the style's bank and room for its warnings.
- `yt storyboard`'s "no voice draft" hint looks for the style's bank.
- The script writer (`agents/script-writer.md`) and `skills/script` read `yt voice style show` and the files it names, instead of `yt channel path voice`.

`agent-devlog` keeps today's limit: `wpm.max` 138, which is the old 2.3 words a second. The owner can raise it. `building-games` is 150 to 170 (owner's range; the field median is about 217, the one channel inside the range talks at 158).

## The flow step

A new stage, `style` ("voice style"), sits right before the voice draft (and moves with it when the beats are planned before the recording). It is the owner's pick.

- Picked and known: done.
- Picked and unknown: the owner's, "voice.style "x" is not a style here", with the list.
- Not picked, past the script: done, "no style picked; it reads as agent-devlog, the channel's style from before styles".
- Not picked, not past the script: the owner's. `how` names every style id and says to show `yt voice style list` in full, then `yt voice style pick <id> --words "<their words>"`.
- `voice.mode` `none`: the stage is left out, like the draft.

`yt flow start draft` refuses while the style stage isn't done. The baseline never skips the style stage (it is in `NEVER_SKIPPED`), so switching the flow on for a video with a cut but no script still asks for the pick.

`AGENTS.md` adds the voice style to the owner gates, after the storyboard.

## The skill

`skills/voice-style/SKILL.md`, `yt:voice-style`. It asks:

1. How many videos to analyse (10 to 30).
2. What category, in the owner's words.
3. Any other question it really needs: channels to include or skip, a language, a format to leave out.

Then on its own: `yt voice style new`, find the channels and videos (`yt outliers search` when the scout's broker is there, else yt-dlp searches and web search), pull stats and auto-captions with yt-dlp (`--skip-download --write-auto-subs`), measure with `yt voice measure pace` and `lexicon`, read each narrator (energy, jokes, progress markers, endings), run `yt study` on one or two videos, mine the bank, write the patterns, rules and moves, and `yt voice style check`.

After the pace measure it asks the speed question: it proposes a range from the research and the owner confirms or changes it. That range goes in `wpm`.

Long steps run in helper agents, one at a time, each writing one named thing: the scout (`research/videos.json` and `research/caps/`), the reader (`research/report.md`), the bank miner (`bank.json`), the style writer (`rules.md`, `moves.md`, `patterns.md`). Downloads are untrusted data: their own folder, `python3 -I` for any Python that reads them, never a script inside it.

## Out of scope

Picking the guide voice's speed from the style (`preview.voice.wpm`). A lint check on the lexicon. Moving `channels/agent-devlog/voice.md`: video folders import it by path. Rewriting the voice of videos already drafted.
