# Study reference videos

`yt refs` builds a small library of outlier videos for one idea. It measures them, has an agent code what a tool can't measure, and writes a report. The idea, candidates and hook steps read that report. Code: `tools/refs/`.

```
yt refs find [--query "<q>"]... [--lane] [--format long|shorts] [--refresh]
yt refs fetch [--refresh]
yt refs code [--calibrate]
yt refs deep [--n 5] [--ids a,b] [--wait] [--collect] [--ask]
yt refs report
yt refs status
```

Inside a video folder the study goes in `refs/`. Outside one, add `--out <dir>` to every command. That folder must not be in git: the command refuses a path inside a repo.

The report shows winners only. It tells you what the winners share, not what makes a win. Every report says so.

## Start: three front doors

`yt refs find` turns one of these into a list of searches (`refs/queries.json`):

1. In a video folder, with no flags: the pitch's `packaging.query`, the idea's `searches`, and queries the finder agent adds.
2. `--query "..."`, as often as you like.
3. `--lane`: the channel's sweep queries (`sweepQueries` in its scout `sources.yaml`). Themes are not read. Use it before a pitch exists.

`--format shorts` studies Shorts. Long videos and Shorts are never mixed in one study.

Rows from `hook/outliers/outliers.json` and the idea's finder folder are read first. Only missing searches run again.

## The loop

Each command that needs an agent writes a brief and stops. You start the agent, then run the same command again. It checks the answers and stores the good ones. A bad answer for one video is listed for a redo, and the rest of the batch is kept.

Briefs hold other channels' text, so they live in `<output base>/_study/_refs/briefs/<study key>/`, never in a git folder. The study key is the video folder's name, or 12 characters of a hash of the `--out` path.

1. `yt refs find` collects candidates and writes the finder brief. Start `yt:refs-finder` with it. It writes `refs/concept.json`: a score from 0 to 3 for each candidate (3 same concept, 2 close, 1 keywords only, 0 unrelated).
2. `yt refs find` again checks the scores and picks the set into `refs/set.json`. If too few survive, it writes another finder brief (two extra rounds at most). Under the target, the study goes ahead and shows its real n.
3. `yt refs fetch` gets wave 1 for every picked video the library lacks. No video file is downloaded, only the audio, and that is deleted after transcription. See the next section.
4. `yt refs code` writes brief files for `yt:refs-coder` (batches of 5, only the fields that are stale). Start the agent on each. Run `yt refs code` again to check and store the answers.
5. `yt refs report` writes `refs/report.json` and `refs/report.md`.

`fetch` and `deep` refuse while OBS records.

### What is a proven reference

A video is kept in the proven lane when all of these hold:

- Its multiple is at least 3. The multiple is its views over the median lifetime views of its channel's last 30 videos of the same format. Baseline videos under 28 days old are skipped, a channel needs at least 10 of them, and a baseline median under 1,000 views drops the channel.
- Its concept score is 2 or 3.
- No channel has more than 2 videos in the set.
- It is 14 days to 3 years old, and at least half the set is from the last 12 months.

`yt refs` works out the multiple itself from the channel listings `yt outliers` already caches.

The trending lane is separate: videos 6 hours to 7 days old with at least 100,000 views, or at least 3 times their channel's feed baseline from 20,000 views. At most 3 per channel and 10 rows. Trending rows never count in a bar and never support a thumbnail claim. They are demand evidence for the idea, the title and the hook.

The cut-offs are in `refs` in `config/defaults.json`, each with a `why`. Most are provisional until the first live runs.

## What fetch does

For each video, one `yt-dlp --skip-download` call keeps counts, followers, upload time, length, tags, chapters, the replay heatmap (or null with the reason) and the storyboard layout. It also saves the thumbnail and the storyboard sheets.

The transcript comes from the first source that works:

1. The audio, transcribed on this Mac by parakeet-mlx. English only. The audio is deleted afterwards.
2. Supadata captions.
3. YouTube's own captions (written subs first, then the auto original track).
4. whisper-cli, only when its voice-activity model file exists.

Each transcript records its source. A video with a transcript is left alone. `--refresh` fetches again.

Measures (`measures.json`) cover reach, the title (length, a number, a time frame, an AI named, first person), the thumbnail (words, a face, colours, contrast), pace from the transcript, the heatmap peaks and how often the picture changes. Controls are 3 ordinary videos near each proven channel's median. They get a snapshot, the thumbnail and the measures (the title and thumbnail fields), but no sprite sheets and no transcript, so each outlier can be set against its own channel.

The library is shared between studies. A video's lane only goes up (proven over trending over control). A control that a later study picks as proven is fetched again for its sheets and transcript. The multiple belongs to the study: the report reads it from `set.json`, not from the library.

## Where the files go

- The study, `refs/` in the video folder (or the `--out` folder): `queries.json`, `candidates.json`, `concept.json`, `set.json`, `report.json`, `report.md`. Ids, titles, numbers and field values only. Never a description, transcript or quote.
- The library, `<output base>/_study/<id>/refs/` for each video: `snapshot.json`, `transcript.json`, the thumbnail, the sheets, `measures.json`, `coded.json`, later `deep.json`. These are heavy and hold other channels' pictures and words, so they stay outside git.
- Shared: `<output base>/_study/_refs/` holds the briefs, the deep logs and `calibration.json`.

Another channel's video, frames, thumbnails or transcript text never go into a git folder.

## Coded fields and calibration

The coder answers fixed options (format, hook angle family, the stake time, the peak kind at each replay peak, the ending, and so on) and gives evidence for each: `t:<sec>` for a transcript time, `p:<sheet>-<tile>` for a frame. The code rejects an unknown option, a missing evidence ref and a time outside the video.

`yt refs code` also writes `hook/outlier-tags.json` when the video has a study. Its rows are `{ "id", "family", "from": "refs" }`. They replace the title-only tags for those ids. A video with no study still gets title-only tagging from `/yt:hook`.

`yt refs code --calibrate` has a second coder re-code 40 to 60 pooled videos. A field where the two agree below 0.667 is marked weak in every report. The result is in `<output base>/_study/_refs/calibration.json`. Each normal run also double-codes 3 proven videos as a spot check. Run the calibration once, then again when `yt refs status` lists stale rubric versions.

## Wave 2: the deep read

Wave 1 downloads no video file. Wave 2 downloads a 480p copy (an estimate: tens of MB for a 20 minute video) and runs `yt rea` on it, to get shot lengths, beats, a colour read per beat and sound changes. It feeds the brief, script, cut and sound steps.

- `yt refs deep --ask` prints the one-line ask with the top references by multiple.
- `yt refs deep --wait` runs the read in the foreground and exits when it ends. An agent starts it as a background command, so it hears when the read is done. The default is the top 5. `--n` changes the count, `--ids a,b,c` picks the videos. Fewer than 3 is refused: that is no pattern.
- Without `--wait`, `yt refs deep` starts the read detached and prints its pid and log. Nothing tells you when it ends; you have to watch the log.
- The read holds a heavy slot. When a second slot is free it builds two videos at a time, and it looks again each time a video ends. The machine allows two heavy jobs across all sessions, so it never takes more. Each video's package is the same either way.
- When the read ends (on stdout with `--wait`, and in the log in `<output base>/_study/_refs/`), it prints one line per video still to read: `start a reader with <package>/reader-brief.md, then run yt rea check <package>`. Start one reader per video, all at once. There is no reader agent type: use a general agent on sonnet. See [reverse-engineer-a-video.md](reverse-engineer-a-video.md) for what the reader does.
- `yt refs deep --collect` writes `deep.json` for each read video. Run it once the readers' checks pass. A video with no checked beats still gets `deep.json`, graded per 30 s window, and `--collect` lists it again with its reader brief.
- A recording stops the batch before the next video. Run it again after.

Deep numbers show as ranges with n, never one median, at 3 to 5 videos. A recent yt-dlp may need a JavaScript runtime to download; `yt doctor` warns when the yt-dlp version is old.

`/yt:record-prep` asks the owner about the deep read once, before a recording, when fewer than 3 references are deep-read. A no, or no answer, never stops anything. The ask comes back at the next record-prep.

## Status and the flow warning

`yt refs status` lists what is fetched, coded and deep-read, which videos have a stale rubric version, which lane the study is in, and whether the report is older than the set.

In a video folder with `refs/`, `yt flow` prints a line like `refs: 20 fetched, 3 deep-read`. It can add `report older than the set` or `queries changed since the set`. It is a warning. It never blocks a stage and there is no refs stage.

## How the steps read it

- Idea: cite how many references fit the concept, their multiples with ages, and the trending count as demand evidence. Say why it worked and what our twist is.
- Candidates and the judge: the title and thumbnail lines are a bar and a range. Only the time frame in a title has a pre-registered test behind it. A candidate on the median of every field gets a note, never a fail.
- Hook: facts can cite the report. `refs:<field>` is a line of the report, `refs:<id>#<field>` is one video in it, and `refs:trending:<field>` is a trending line. They back "the references do X" only. They are never evidence for a claim about our video, and thumbnails take none. `yt hook score` fails a `refs:` ref that is not in `refs/report.json`.

Never present one median as the target. When under 60% of a group agree on a trait, the report prints "no consensus" for it.

## Free tiers

- Supadata: 100 credits a month, 1 per transcript. The key is the Keychain entry `supadata-api-key`. Without it, only the Supadata step is skipped. YouTube's own captions and whisper still run.
- Apify: $5 a month of free credit. It is a fallback for metadata and sheets when YouTube blocks this IP. It stays off until `refs.apify.actor` is set in the config to an Apify YouTube scraper, and the Keychain entry `apify-api-token` must exist.
- vidIQ: `yt refs` does not use it.

`yt doctor` checks parakeet-mlx, the yt-dlp version, both keys and the face helper. Each one only warns.

## What it does not do

- It does not show other channels' CTR, retention or traffic sources. Those are private. The heatmap, the multiple and likes and comments per view stand in.
- It does not track channels over time.
- It never counts a video toward a bar before the concept check passes it.
- It never fetches a library video again unless you pass `--refresh`. Two exceptions: a trending video is fetched once more when it is 14 days old, and a control that a study needs as proven is fetched for its sheets.
- It never starts an agent. It writes the brief, you start the agent.
