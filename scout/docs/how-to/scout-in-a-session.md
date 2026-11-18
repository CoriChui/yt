# Scout in a session

The main way to run the scout: collect from a terminal, then have the coding assistant in the same session
turn the evidence into pitches and talk them through with you. No model API key is needed for this.
Setup and the optional scheduler (`just dev`, Telegram) are in [run-the-scout.md](run-the-scout.md).

In a foundation session, `/yt:idea` runs this loop for you and scores every idea from visible parts, with a
growth outlook and a report page: see the foundation's `docs/how-to/find-an-idea.md`.

## The loop

1. **Collect.** `just scout` runs every collector, then prints the evidence pack (also saved to
   `data/<channel id>/pack.md`). `just pack` prints it again without collecting.
2. **Write pitches.** The assistant reads the pack and the channel profile (`yt channel path profile`) and writes 3 to 8 pitches to a
   scratch JSON file (format below). Every pitch cites refs from the pack, names a Short to cut from it and
   where to post the build. For the strongest ones it checks search demand with `just suggest <topic>` and
   an existing video with `just made <topic>`. `just suggest` saves what it finds, so any line it prints
   can be cited as a `q:` ref. It reads the verdicts in the pack's Recent pitches section
   as your taste: more like what you liked or took, less like what you skipped. Each pitch names the angle
   that carries it (in `whyNow`), from the list in
   [what-viewers-respond-to.md](../explanation/what-viewers-respond-to.md).
   Every pitch is packaged before it counts: a clickable title, a thumbnail note, the search the video
   competes in, and 2 or 3 outlier videos that show the packaging works (the packaging gate, below). Once the
   drafts exist, `just find-outliers "<search>" "<search>" ...` runs the outlier finder once per pitch's
   search and imports the results (about 1 to 3 minutes a search); each pitch then cites at least one video
   found by its own search. An idea that can't be packaged is dropped.
3. **Save and discuss.** `just add-pitches <file>` saves them and prints each one's short id and rank, or
   why it was rejected. Talk them through. Record what you think with
   `just verdict <id> <taken|skipped|liked> "reason"`; the reason matters, it steers the next round.
4. **Package the one you take.** Run `just find-outliers` on a few close variants of its search, then draft 3 title
   and thumbnail options from what worked there, starting from the pitch's packaging. Tag the top results by
   angle first; the 3 options should cover at least two angles.
5. **Link the upload.** When the video is out, `just shipped <pitch-id> <video id or link>`. The pack's
   "Your videos" line then shows the planned title next to the shipped one, with the private numbers once
   analytics is connected ([connect-youtube-analytics.md](connect-youtube-analytics.md)).
6. **Optional: push to Telegram.** `just digest` sends the last 24 hours of saved pitches that pass the bar
   (rank 9 or more and one axis at 4 or more), leaving out ones you skipped. `--dry-run` prints instead.

Run `just scout` at least once a day while you are looking for the next video. Breakout videos work from a
single run; rising signals and new search suggestions need history.

## The pack

Sections, each capped: breakout videos (15), packaging outliers (15, imported finder results, best score
first), rising signals (20), new search suggestions (30), viewer requests (15), your videos (with analytics
when connected), recent pitches (20) with their packaging title and your latest verdict, channels worth adding.
The header shows YouTube units used today, each collector's last result and the upcoming dated events
(`Upcoming (60 days)`, from `channels/<id>/scout/events.yaml`; see [run-the-scout.md](run-the-scout.md)).

Refs are what a pitch cites:

- `v:<videoId>`: a video the scout has seen.
- a signal id such as `hn:41234567` or `github:1440705679`: a community, release, game-chart or Wikipedia-views signal. Copy it from the pack.
- `q:<suggestion>`: a YouTube search suggestion, for example `q:ai builds roguelike`.
- `c:<commentId>`: a viewer request on a breakout video.
- `o:<videoId>`: an imported outlier-finder video. Only for `packaging.outliers`.

Pitch ids show as 8 characters; every command that takes an id accepts that prefix.

## Pitch file format

A JSON array. Every field is required except `risk` and `duplicateOf`.

```json
[
  {
    "title": "AI agents build a roguelike in 48 hours",
    "build": "Three agents split design, code and art and ship a playable roguelike on itch.io.",
    "whyNow": "Roguelike builds are breaking out and 'ai builds roguelike' just appeared in search.",
    "axes": ["entertaining", "trendy"],
    "evidence": ["v:SVn2z-IzFNY", "q:ai builds roguelike"],
    "scores": { "entertaining": 4, "useful": 3, "trendy": 5 },
    "effortDays": 4,
    "trendLifeDays": 10,
    "risk": "Needs an art style that doesn't look like a copy of a known game.",
    "short": "The first time the agents' game crashes on the boss fight.",
    "promote": ["itch.io", "r/roguelikedev", "Show HN"],
    "duplicateOf": null,
    "packaging": {
      "title": "I Gave 3 AI Agents 48 Hours to Ship a Roguelike",
      "thumbnail": "Three robot icons around a burning dungeon map, a big '48h' timer",
      "query": "ai builds roguelike",
      "outliers": ["o:hqbmKtal_ac", "v:SVn2z-IzFNY"]
    }
  }
]
```

- `scores`: 1 to 5 each, strict (5 is rare). Rank is their sum.
- `duplicateOf`: the id of an earlier pitch this repeats. A repeat within 30 days is saved only when its
  evidence is at least twice as strong, marked "rising again". Without it, an exact title match within 30
  days counts as the repeat.
- Unknown refs are dropped with a warning; a pitch with no known ref is rejected.
- `packaging` (the packaging gate): `title` is the clickable title, separate from the working `title` above;
  `thumbnail` says what the thumbnail shows; `query` is the search the video would compete in. `outliers`
  needs 2 or 3 different refs, each an imported finder video (`o:`) or a collected video that is a current
  breakout, 3x its channel's usual or more (`v:`). A missing or unresolved one rejects the pitch and says
  which. Two more rules keep the packaging honest:
  - At least one outlier is an `o:` video that `just find-outliers` found with the pitch's `query`
    (case and extra spaces don't matter).
  - One video backs at most 2 pitches saved in the last 7 days, counting earlier pitches in the same file.
    The rejection names the video.

## Commands and what they cost

Each `just <recipe>` also runs from any folder as `bin/scout <recipe>` (it follows symlinks, so a link on
PATH works too); `bin/scout --summary` lists the recipes.

| Command | YouTube quota |
| --- | --- |
| `just scout` | about 60 to 100 units (watchlist, up to 10 comment reads, own videos); the discovery searches add up to 1,200 more, at most once every 10 hours and only from 06:00 |
| `just pack` | none |
| `just add-pitches <file>` | none |
| `just verdict <id> <word> ["reason"]` | none |
| `just suggest <topic>` | none (unofficial endpoint) |
| `just find-outliers <search>...` | none (this recipe runs the finder by hand, so it uses `yt-dlp`); results and a 7-day cache in `data/<channel id>/finder/<search>/` |
| `just made <topic>` | about 101 units |
| `just idea-gather <idea.json>` | about 225 units when the channel baselines and video details come from the Data API (searches stay on `yt-dlp`, 0 units); 0 when cached, or when it falls back to `yt-dlp` (no key, or no budget left). The finder prints which path ran |
| `just digest`, `just weekly` | none |
| `just import-outliers <file>...` | none |
| `just shipped <id> <video>` | none |
| `just auth-youtube` | none (Analytics and Reporting API quotas are separate) |

## Known limits

- The suggestion endpoint is unofficial and can change or rate limit without notice; a failure only empties
  that pack section.
- Viewer requests are matched by patterns ("can you make", "do X next", "tutorial"), so some requests are
  missed and some noise gets through.
- Your videos' click rate, retention and traffic need a one-time sign-in
  ([connect-youtube-analytics.md](connect-youtube-analytics.md)); without it the pack shows public views,
  likes and comments only.
