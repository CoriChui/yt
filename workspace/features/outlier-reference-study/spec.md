# yt refs: a reference library of outlier videos, used from idea to cut

Owner, 2026-12-16: "can we have outlier videos as references for all ... We get everything we can from them like
transcript, thumbnail, title, views, retention ... frames etc. If we can we should also extract video style, colors,
storyboard. you give me the rubrics. Then we make deep analysis, find mediane for top outliers, dividey by groups if
needed." Then: "I want to get data once, and build upon it", "top 5 still matter", "snake now", approach "A",
"it doesn't start with idea, i want it to incremental ... when we finally starting building you don't block me, but
ask to deep rea some of the videos", "we need a way to catch transcripts consistently", "let's go free now",
"go with your picks" (2026-12-17).

Research behind the numbers here: the runtime's reports folder (reports/2026-12-16-outlier-reference-study-research.md) (14 agents,
claims verified or marked unverified). Transcript test: 2026-12-17, 3 Snake outliers, below.

## Why

Each step gathers its own references today: `yt outliers search` ranks by views against the channel median, the hook
step tags titles by word alone, `yt study` and `yt rea` break down one video on request. Nothing fetches the same
videos once, codes them the same way, and hands every step the same evidence; the next idea starts from zero.
The search alone also misleads: the top Snake row (`hook/outliers/outliers.json`) is a 6.8-hour speedrun compilation
from a channel whose usual video gets 45 views, scored 4,489x.

## Goals

- From a query (three front doors, below), collect about 20 concept-matched proven outliers and up to 10 trending ones.
- Fetch everything public about each once, into a shared library that grows across videos.
- A transcript for every video, from one consistent source.
- Code each video on one versioned rubric; report bars and ranges, never one target.
- Two waves: wave 1 (cheap) feeds idea, thumbnail, title, hook. Wave 2 (deep `yt rea` on 3 to 5) is offered when
  building starts and feeds brief, script, cut, pace and sound.
- Never block the owner.

## Non-goals

- No CTR, retention or traffic sources of other channels (private). The heatmap, the multiple, likes and comments per
  view stand in, and every report says so.
- No daily tracking and no channel watchlist in this version (deferred; needs a scheduler owner).
- No paid service. Free tiers only: Supadata 100 credits/month, Apify $5/month credit, vidIQ 150 credits/month.
  If one is ever paid, vidIQ Boost (the only source of view history and a wide outlier index). 1of10 has no API.
- No new voice style from references (one channel voice); narration is measured as script notes only.

## Anti-goals

- Never write another channel's video, frames, thumbnails or transcript text into a git repo or a video folder that
  is in git. Video folders get ids, titles, numbers and field values only (titles are the longest quoted text).
- Never block a flow stage on the study. No new flow stage.
- Never count a video toward a bar before it passes the concept check.
- Never present one median as "the target". Under 60% agreement among the top videos prints "no consensus".
- Never refetch a library video unless asked (`--refresh`), except the one trending re-fetch below.
- Never run a deep job while OBS records; deep jobs take a heavy slot.

## Commands

    yt refs find [--query "<q>"]... [--lane] [--format long|shorts]   collect candidates, write the concept brief, then
                                                                        (run again) check scores and pick the sets
    yt refs fetch                     wave 1 for every picked video the library lacks
    yt refs code                      write coder briefs; run again to check and store answers
    yt refs deep [--n 5] [--ids a,b]  wave 2: yt rea on the chosen videos, in the background, heavy slot
    yt refs report                    bars, ranges, groups; writes refs/report.md and refs/report.json
    yt refs status                    what is fetched, coded, deep; stale rubric versions; which lane

A CLI never starts an agent. Where a step needs one it writes a brief and stops; the lead starts the agent; the same
command run again checks and stores the answer (the `yt rea` / `yt rea check` shape). Two new agents in `agents/`,
both Sonnet: `yt:refs-finder` (queries and concept scores) and `yt:refs-coder` (coded fields).

Two places (lead's call):
- The study, per video folder: `refs/` holds `queries.json`, `candidates.json`, `concept.json` (finder answers:
  `[{id, score, reason}]`), `set.json` (picked ids, lane, multiple, age), `report.md`, `report.json`. Ids, titles,
  numbers and field values only. Outside a video folder `--out <dir>` holds the same files and must not be in git.
  The report covers this study's set only; pooled statistics across the library are a later feature.
- The library, one for all channels: `~/Movies/yt/_study/<id>/refs/` (the foundation's output base, as `yt study`
  uses today), heavy and per-video files only. Refuses a path inside git.

Agent answers are checked per video: a video with a bad answer (unknown option, missing evidence ref, time outside the
video) is rejected and listed for a redo; the rest of the batch is stored. `concept.json` is checked the same way.

## Start input

One internal shape: `queries[] + format + channel`. Three front doors:
1. Default in a video folder: the pitch's `packaging.query` plus `idea.searches`, plus queries the finder adds.
2. `--query "..."` (repeatable) from the owner.
3. `--lane`: the channel's sweep queries and current themes, before any pitch exists.

Existing finder rows (`hook/outliers/outliers.json`, the idea's finder folder) are read as candidates first; only
missing queries are searched again.

## Collection

Proven lane (bars and ranges):
- Pull 30 to 40 candidates, keep 20 to 24 that score 2 or 3 on concept fit.
- Age 14 days to 3 years, at least half from the last 12 months. Long and Shorts never mixed.
- At most 2 per channel.
- Multiple = views / median lifetime views of the channel's last 30 same-format videos, skipping baseline videos under
  28 days old and other scored hits, with at least 10 baseline videos. `yt refs` computes this itself from the
  channel listings `yt outliers` already caches; it does not change `score.mjs` or old finder rows, whose score is
  used only to order candidates (lead's call). Drop channels with a baseline median under
  1,000 views. Rank on log10(multiple) capped at 100x; show the raw value and the age beside it.

Trending lane (idea, title, hook only; never in bars, never a thumbnail bar):
- Age 6 hours to 7 days. Keep if views >= 100k, or ratio to channel median >= 3 and views >= 20k.
- Found by search with the upload-date filters (today, this week) sorted by views, then each channel's RSS feed
  (`/feeds/videos.xml?channel_id=`, free, no quota) for publish time, views and a baseline (median of feed videos at
  least 7 days old, min 5).
- Velocity = views / max(6, age hours). Max 3 per channel, up to 10 rows. Drop streams and videos over 2 hours.
- Cut-offs are provisional until 2 or 3 live runs; then locked in config with a `why`.
- A trending video that a ref points at is fetched once more at 14 days old and may then join the proven lane.

Concept check: the finder scores each candidate 0 to 3 from title, description, duration and the thumbnail the search
already saved: 3 same concept, 2 close (same format, different subject or the reverse), 1 keywords only, 0 unrelated.
Under 20 kept after two extra query rounds, the study goes ahead and every line shows its real n.

## Wave 1: fetch (no video download)

Per video:
- One `yt-dlp --skip-download --dump-single-json`. Keep counts, followers, upload time, duration, tags, description,
  chapters, heatmap (or null with reason), storyboard layout and fragment URLs. Drop formats and caption lists.
- Thumbnail: `maxresdefault`, else `sddefault`, else `mqdefault` from i.ytimg.com.
- Storyboard sheets (sb0, 320x180, about one frame per 10 s) from the fragment URLs by plain HTTP.
- Transcript, the ladder (tested 2026-12-17 on 3 Snake outliers):
  1. Audio only (bestaudio, about 1 MB/min), transcribed locally by parakeet-mlx: 9 s for a 15-minute video; on a
     near-wordless gameplay video it wrote 5 true words. This is the transcript every measure uses.
  2. If the audio download fails: Supadata native (same text as YouTube's captions in the test; 1 credit; HTTP 206
     and no charge when a video has none), then YouTube captions requested as written subs, then `en-orig`, never
     plain `en` first (plain `en` returned 429 in the research and the test; `en-orig` came through).
  3. whisper-cli only with voice activity detection on: without it, it wrote "I'm sorry" dozens of times over the
     gameplay video.
  Each transcript records its source. Parakeet wrote 3 to 10% fewer words than the captions on talking videos; the
  builder checks a few passages by hand before pace measures are trusted. Audio is deleted after transcription.
- Apify (free credit) is the fallback for metadata and sheets if YouTube blocks this IP; keys in Keychain
  (`apify-api-token`, `supadata-api-key`), read at call time, never written to files or logs.

Library, outside git, keyed by video id: `<outputBase>/_study/<id>/refs/` with `snapshot.json` (slim, about 10 KB),
`transcript.json`, `thumb.jpg`, `sprites/`, `measures.json`, `coded.json`, later `deep.json`. Every record carries
`schema_version`, `rubric_version`, `fetched_at` and `lane`. The `insideGit` refusal of `yt study` applies.

## The rubric

`config/refs-rubric.json`, versioned. Each field: id, group, source (tool, model, deep), type, options, how measured or
the coder's question. A version bump makes `yt refs status` list stale fields; `yt refs code` recodes only those.

Tool-measured (`measures.json`):
- Reach: views, multiple, age, likes and comments per view, followers, length.
- Title: characters, a number, a time frame, an AI named, first person.
- Thumbnail: words on it (OCR), face or not, top 3 colours, contrast.
- Pace: words per minute and connectives per 1,000 words from the transcript; chapter count.
- Heatmap: positions of the 3 highest replay points as a share of runtime; is the first 3% the maximum.
- Picture, from the sheets: share of tiles that change from the one before; main colours; screen, face or graphics
  share (classifier or left to the coder: builder's choice).

Model-coded (`coded.json`), fixed options, each answer with evidence (`t:<sec>` transcript, `p:<sheet>-<tile>` frame):
- Format: race, challenge, build, experiment, tutorial, reaction.
- Hook: angle family (`yt hook families`), seconds until the stake is said, what is on screen in the first 20 s.
- Story: attempts, turn and its kind, the peak kind at each of the 3 heatmap peaks (reveal, fail, twist, labelled
  difference, joke, other), ending type.
- Packaging fit: do the first 10 s show what the thumbnail promised.
- Style: face on camera, narration, edit (meme-heavy, clean), music under talk.
The code checks options, that evidence refs exist and times fall inside the video. Reliability: once, a calibration
pass (`yt refs code --calibrate`, result in `~/Movies/yt/_study/_refs/calibration.json`) where a fresh second coder
re-codes 40 to 60 pooled videos; a field below agreement 0.667 is marked weak in every
report until fixed. Each study after that double-codes 3 new videos as a spot check.

Deep (`deep.json`, wave 2 only): `yt rea --out` writes its package into the library folder; `deep.json` points to it
and holds the normalized fields: the `yt rea` package and reader beats, shot lengths, a grade read per beat
(brightness, saturation, warm or cool), sound changes from rea hints.

## Wave 2: the deep ask

- Where: one line in `/yt:record-prep` (before recording, since study and rea refuse while OBS records), and a
  `warning:` line in `yt flow` ("refs: 20 fetched, 0 deep-read"). Never a gate.
- The ask: "Deep-read 5 of the references now? (top 5 by multiple: ...)". Default 5, minimum 3, the owner can swap
  ids. On yes, `yt refs deep` runs in the background in a heavy slot; on no or silence, work goes on and the ask comes
  back at the next record-prep.
- A full 480p download per video (about 55 MB for 20 minutes). Needs the yt-dlp JavaScript runtime (deno is
  installed); `yt doctor` checks it. Upgrade yt-dlp to 2026.12.12 after confirming how it was installed, with the
  test suite run.
- Deep numbers show as ranges with n, never one median, at n of 3 to 5.

## The report

- Comparison: each proven outlier against ordinary videos of its own channel (within-channel control pairs: the
  channel's baseline videos near its median, fetched as metadata and titles, thumbnails coded the same way). This
  replaces "3x vs the rest", which was empty for Snake (all 40 rows were 8x or more).
- Numbers: median, 25th to 75th percentile and n. One-of and yes/no fields: share per option. At n of 20 everything is
  descriptive; the report says so and adds a survivorship line (outlier-only sets show what hits share, not what
  causes a hit).
- Groups by format with at least 8 videos; smaller groups are notes.
- Heatmap: where peaks fall and the coded peak kinds at them.
- Trending lane: its own short table, marked "not in bars".
- Every line citable in `report.json` as `refs:<field>` with lane, n and value.
- Caveats line: private metrics missing, snapshot dates, weak fields, n under 20, transcript sources.

## How the steps read it

- Idea (`/yt:idea`): concept-fit count, multiples with ages, trending count, as demand evidence; R4 shape (why it
  worked, our twist).
- Thumbnail and title (`/yt:candidates`, the judge): the title and thumbnail fields as a bar and range; the packaging
  glance strip can show proven-lane thumbnails. Only the time frame in the title held in a pre-registered test
  (story-principles); the rest are bars, not rules.
- Hook: coded hook families written to `hook/outlier-tags.json` (`[{id, family}]`), replacing title-only tagging;
  `localAngleStats` reads it unchanged.
- Brief, script, cut, sound: deep data and the coded story fields; pace stays owner-picked, references add one line
  to the `yt pace` menu.
- Fact refs: a `refs:` kind joins `evidence:`, `o:`, `planned:`, `moment:` in `schema/hook-candidates.schema.json`
  and the packaging titles, as support for "the references do X" only. The idea validator later.
- Every step that uses a bar writes what it does differently and why. A candidate matching the median on every field
  gets a note, never a fail.

## What ships in this feature (lead's call)

Now: `yt refs` and its two agents; the `today` window; the hook tags; the `refs:` fact kind in the hook and packaging
schemas; the record-prep ask and the flow warning; the idea and candidates skills reading the report as evidence;
`yt doctor` checks. Later, each its own small change: the idea validator's `refs:` kind, the `yt pace` menu line,
brief and script reading deep data, the watchlist, pooled library statistics.

## First run

ai-plays-snake, before recording, as the last task of the build. Then each Snake step already done (thumbnail, title,
hook, brief) is held against the report, and any line the report contradicts is shown to the owner. Nothing picked
changes on its own.

## Constraints

- Node inside the yt foundation: `tools/refs/`, dispatched from `tools/yt/lib/dispatch.mjs`, tests in
  `tools/refs/test/` (`YT_TEST_JOBS=6`). Reuse `tools/outliers` (search, polite yt-dlp wrapper, windows, score),
  `tools/study`, `tools/rea`, `tools/core/lib/heavy-lock.mjs`.
- Add a `today` window to `tools/outliers/lib/windows.mjs` (the `hour` filter returned junk in the research).
- Thresholds in `config/defaults.json` under `refs`, each with a `why`.
- parakeet-mlx installed with `uv tool install parakeet-mlx`; `yt doctor` checks it and its model.
- Heavy jobs at utility priority, at most two at once.

## Approaches

- A, picked: `yt refs` built on `yt outliers`, `yt study`, `yt rea`, library in `_study/<id>/`. Most up-front work;
  reuses the plumbing; the library grows; answers come from a yt tool.
- B: a separate tool with its own database outside yt. Easier cross-idea queries; repeats search and storage; steps
  read a second system.
- C: a written procedure, no code. Runs today; not repeatable, medians by hand, nothing builds up.

## Left to the builder

The yt-dlp upgrade method, after `which yt-dlp` shows how it was installed (it is at /opt/homebrew/bin, likely brew).

The OCR, face and colour tools (local, free); the frame classifier or leaving it to the coder; the brief layouts;
how flow notices a changed query set; how the within-channel controls are sampled (count and distance from the
median), recorded as a config value with a `why`.
