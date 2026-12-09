# Make a voice style

`/yt:voice-style` does all of this and asks the owner four things: how many videos (10 to 30), what category, the speech speed once the research proposes one, and anything else it really needs. This page is the commands it uses, for running a step by hand.

## Start it

```
yt voice style new cooking-shows --title "Cooking shows" --category "home cooking"
```

That makes `voice-styles/cooking-shows/` in the repo (`style.json` and stub `rules.md`, `moves.md`, `patterns.md`) and the data folder `<outputBase>/voice-styles/cooking-shows/research/caps/`. `--wpm 150-170` sets a first range; it stays "not confirmed by the owner yet" until their answer goes in `wpm.why`.

## Get the captions

Find the channels and videos (`yt outliers search`, web search, `yt-dlp "ytsearch20:<query>" --flat-playlist --dump-json`), then pull the auto-captions only, one video at a time:

```
yt-dlp --skip-download --write-auto-subs --sub-langs "en-orig,en" --sub-format vtt -o "<data>/research/caps/%(channel)s.%(id)s.%(ext)s" <url>
```

The file name matters: `<channel>.<video id>.<lang>.vtt`. When a video has both, `en-orig` (the spoken words) is read. Captions are downloaded, so they are untrusted: keep them in their folder, read them only as text, and run any Python over them as `python3 -I` from a script kept somewhere else.

## Measure

```
yt voice measure text <file.vtt>
yt voice measure pace <data>/research/caps [--range 150-170] [--json] [--out file]
yt voice measure lexicon <data>/research/caps [--talk talk.md] [--min-channels N] [--json] [--out file]
yt voice measure lexicon --style <id> --talk talk.md
yt voice measure phrases <data>/research/caps --list candidates.txt [--around 12] [--json] [--out file]
yt voice measure passages <data>/research/caps [--n 50] [--owner channels/<channel>/voice.md] --out <data>/passages.json
```

- `pace`: per video and per channel the words a minute, punctuation marks per 100 words, words a sentence (only for a file with more than 3 marks per 100 words; about a third of auto-captions have none), first person per 1,000 words and the first two sentences. Then the field's median channel, its range and the channels inside `--range`.
- `passages`: the passage bank (`draft-the-voice.md`, "Monologue first"): n stretches of continuous talk of 20 to 60 seconds, spread over the channels and the situations (setup, build, failure, turn, comeback, verdict, ending; tagged by place in the video and by words, so read a few), a third held out for the judge. `--owner` adds the owner's own spoken sample ("The model" in a voice.md). A style with no passages has no monologue method: `yt voice style check` warns.
- The calibration set is the same command run on 3 to 5 videos in or near the category whose voice-over is clearly a script read aloud (a documentary or explainer), with `--out <data>/calibration.json`. The fair blind test (`draft-the-voice.md`) scores it as its own group, so a reader can see how the judge treats text that really was written. It is never shown to the script writer. `yt voice style check` warns when it is missing.
- `lexicon`: markers per 1,000 words in seven groups (person, tense, softeners, connectors, talk, pointing, progress), how many channels use each, and the 2 and 3 word n-grams at least half the channels use. With `--talk` it puts our own talk beside the field. `--json --out voice-styles/<id>/lexicon.json` saves it with the style. `--style` compares a talk with a saved style. Softeners, talk and pointing are the spoken markers `yt voice lint` holds a draft to (`yt voice spoken`, `draft-the-voice.md`); a style can tune that with a `spoken` block in `style.json`.
- `phrases`: for a list of candidate phrases (one a line, `#` for a comment), how many channels say each, the hits, and up to three places with a quote and a link. It is the counting step of bank mining.

Auto-captions drop and invent words, so treat a count as plus or minus 10 percent, and a jump-cut video's speed is the speed of the edit. `yt study <url> --out <data>/research/study` on one or two videos gives the shot pacing.

## The bank

`<data>/bank.json` is a list of entries, never in the repo:

```json
[{ "phrase": "which shouldn't be a problem", "situation": "deadpan_joke", "quote": "...", "id": "<video id>", "t": "4:31",
   "means": "a dry aside", "tone": "deadpan", "idiom": false, "channels": 3, "channel": "<name>", "url": "https://www.youtube.com/watch?v=<id>&t=271s" }]
```

`quote` and `situation` are required; the rest helps the writer. `situations` in `style.json` lists the situations the style sorts by. One with no entries yet shows as 0 in `yt voice bank`, and the writer takes the nearest one.

## Write it and check it

The style's `rules.md`, `moves.md` and `patterns.md` hold numbers and short paraphrases, never long quotes: those stay in `<data>`. Keep every channel and shared rule that still applies. Fill `style.json` (`about`, `source` with the measured channels, `situations`, the owner's `wpm`). Then:

```
yt voice style check <id>
```

It refuses a stub, an unconfirmed speed, a missing rules or moves file, a range upside down, a broken lexicon or bank, an em-dash, and the runtime's vendor name in any repo file. A missing bank, patterns or lexicon is a warning.
