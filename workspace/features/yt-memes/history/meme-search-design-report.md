# Meme search skill design

Date: 2026-11-08. Machine: macOS, yt-dlp 2026.10.26, ffmpeg 8.1, deno 2.9.8, python 3.11.

Labels used below: "tested" means someone ran it in this research. "Source" means a URL says it. "Inferred" means reasoning, not measured.

## 1. Verdict

The pipeline works, but not as drawn. The plumbing is fine. Taste is the weak part.

What works (tested): plain yt-dlp search, metadata and downloads with no cookies and no PO token plugin. myinstants search with plain curl, returning direct MP3 paths. ffmpeg trim and loudness steps.

What must change:

1. Drop the myinstants MCP. It is a speaker-playback tool with no download tool and no LICENSE file (source: https://github.com/austenstone/myinstants-mcp, server.js read). Write a small own scraper.
2. Do not let the model free-recall memes as the main path. The b-roll-finder author says agent-found memes "have failed every time" and forbids the agent from sourcing them (source: https://github.com/louisedesadeleer/b-roll-finder SKILL.md, re-read in verification). Our skill does the opposite on purpose, so it needs guards: a curated meme list, a vault of approved memes, and a user pick on every new meme.
3. A found title is not proof of the right clip. yt-dlp search always returns something (tested with an invented meme: it returned unrelated 35M-view videos). Match on meme-specific words only, then show the user a preview.
4. Do not hard-code a clever ranking formula or a "1 meme per 15-25 s" rule. Both are unvalidated. Use simple filters and user-tunable settings.
5. Do not force 30 fps, do not auto-trim edges without guards, and do not peak-normalise sounds to -1 dBFS. All three were refuted or weakened in review.
6. Copyright is the real risk for a monetized channel. Flag it per clip at approval time, not once in a README.

## 2. Recommended skill design

Name: `meme-finder`. Install at `<user skills folder>/meme-finder/`. Personal skill, so it works in all projects (source: the runtime's skills docs).

### File layout (v1, kept small)

```
<user skills folder>/meme-finder/
  SKILL.md                  # under ~150 lines, rules and flow first
  taste.md                  # onboarding answers, bans, editor, density
  references/meme-list.md   # curated names, aliases, kind, query, fits-when
  scripts/
    search.py               # clips (yt-dlp) and sounds (myinstants), JSON out
    fetch.py                # download approved picks, cache raw files
    process.sh              # ffmpeg trim and normalise
    vault.py                # add, query, mark-used; writes index
~/MemeVault/
  vault.jsonl               # source of truth
  index.md                  # generated digest the model reads
  assets/<slug>/...         # approved files
  raw/                      # download cache
<videos>/<video-slug>/memes/
  beats.json, beats.md, beats.csv, 03-fahhh.mp3, 07-spongebob-later.mp4 ...
```

Add `validate_plan.py`, `contact_sheet.py`, `export.py` only when needed. Nine scripts up front is too many (skeptic review of the architecture track).

The skill lives apart from the vault. The skill folder is code you can reinstall. The vault is your data.

### Flow with checkpoints

0. Gate. Read `taste.md`. If it has no `Confirmed-by:` line, ask onboarding questions once: editor (CapCut, Premiere or Resolve), clips/sounds/both, audio on clips, how dense memes should be, banned categories, vault path. Pattern copied from b-roll-finder (source: its SKILL.md, "STEP 0" gate, verified).
1. Input. User pastes the whole script. Save as `script.txt`.
2. Split and propose. Model groups the script into beats, writes what each beat is really about, and marks info-heavy beats as "no meme". Vault is queried first. Then `meme-list.md`. Only then model memory, labelled "unverified". No downloads yet.
3. Checkpoint A: plan approval. User strikes, swaps or adds names. Nothing is downloaded before this.
4. Fetch. Scripts search and download the approved names, in one batch. Vault hits cost nothing.
5. Checkpoint B: pick. For each new meme show 1-3 candidates with title, channel, duration, views, URL, and a preview (extracted frame for clips, local `afplay` for sounds). Vault hits skip this checkpoint. Offer "approve all top picks".
6. Commit. Copy picks into the vault with situation tags. Export numbered files plus the beat list. Report dropped beats and why.

Rules in the first screen of SKILL.md, so they survive compaction (only the first 5,000 tokens of a skill are re-attached; source: docs above): never download before plan approval; bans are written to `taste.md` at once; no-retry (first failure switches method, second drops the beat); never deliver a clip without looking at a frame; never invent a meme name.

Permissions: `allowed-tools: Bash(<skill dir>/scripts/*)` is a documented pattern, but the grant clears on the next user message, and the bare `/*` wildcard form was not tested (skeptic review). Test it. Fall back to scoped rules in settings.json.

### Scripts versus model

Scripts (deterministic): search and JSON output, filters, download with cache, ffmpeg, vault read/write, file numbering, preflight checks.

Model (judgment): beat splitting, "what is this really about", meme or no meme, naming candidates, rejecting wrong results from metadata, reading the extracted frame, choosing trim ranges, applying bans.

### Vault index format

One JSONL file is the source of truth. Generate `index.md` from it. Skip SQLite until the vault passes about 300 entries; FTS5 with the porter tokenizer works in system python3.11, SQLite 3.40.1 (tested).

Fields per entry: `id`, `name`, `aliases[]`, `kind` (clip|sound), `file`, `source_url`, `source_query`, `duration_s`, `situations[]` (plain phrases like "smug reaction to a failure"), `emotions[]`, `tags[]`, `first_seen`, `approved_on`, `used_in[]`, `times_used`, `rating`, `yt_dlp_version`, `notes`.

`index.md` is one line per entry: `id | name | kind | situations | tags`. The model reads it and matches by meaning. The ~30-40 tokens per line estimate is inferred, not measured.

## 3. Sourcing

### Clips (YouTube via yt-dlp)

Setup that worked on 2026-11-08 (tested, one home IP, about 20 requests): yt-dlp 2026.10.26 with deno 2.9.8, no cookies, `PO Token Providers: none`. A JS runtime is required for YouTube now (source: https://github.com/yt-dlp/yt-dlp/wiki/EJS). Release 2026.10.26 needs Python 3.11 (source: https://github.com/yt-dlp/yt-dlp/releases/latest).

Search: `yt-dlp --flat-playlist -J "ytsearch8:<query>"`. 12 of 12 searches returned 8 results (tested), and a re-run of 4 new ones also worked. Flat output has id, title, duration, views, channel, but no resolution. Probe the top 3 non-flat (about 1-2 s each). `ytsearchdate` fails in this version (tested), so do not use it.

Query by type, chosen up front:
- Reaction clips: `<name> green screen` and `<name> meme`, merged by id. The green screen form was cleaner for 5 of 6 memes (tested).
- Sounds: `<name> sound effect`. The green screen form returns explosions for "vine boom" (tested).

Ranking: keep it simple. Do not ship the 12-set-fitted weights as "tuned"; the track never coded or tuned them.
- Require the meme-specific words in the title. Ignore "meme" and "green screen" as match words.
- Drop under 1 s. Penalise, do not hard-drop, over 20 s. Real wanted clips sit near that line (a 28 s Homelander laugh, a 16 s Say Wallahi). Trim long ones with `--download-sections`.
- Penalty words: compilation, all versions, remix, phonk, reacts, highlights, tutorial, "over N times", "1 hour".
- Prefer 720p or better. Views break ties. Do not require 50k+ views, since correct niche templates exist (a Mike Wazowski template had about 4k).
- Dedupe across beats by video id (the same Plankton clip appeared in two different searches).

Download one approved clip (tested, 5.2 s, h264 720p + aac):

```
yt-dlp --no-playlist -f "bv*[vcodec^=avc1][height<=720]+ba[ext=m4a]/b[ext=mp4]/b" \
  --merge-output-format mp4 --sleep-requests 1 --sleep-interval 3 --write-info-json -o "raw/%(id)s.%(ext)s" URL
```

Use `--download-sections "*START-END"` only for long sources. It gave exactly 4.0 s and 7.0 s cuts in two tests, but `--force-keyframes-at-cuts` re-encodes and took 16.6 s for a 7 s clip. Section download was only tested at 360p and 720p on single videos, so keep a fallback: download the whole video at low resolution and cut locally.

### Sounds

Primary: myinstants, with an own scraper (~30 lines).
- Search: `https://www.myinstants.com/en/search/?name=<q>` with a browser User-Agent. Returned HTTP 200 for all queries, 36 results per page (tested, then re-tested with a generic UA).
- Regex: `play\('(/media/sounds/[^']+)'` for the MP3 path and the `instant-link` anchor for the title. Full URL is `https://www.myinstants.com` plus the path. MP3s download with no auth (tested).
- The instant page has `og:audio` and a view count in the meta description (tested).
- robots.txt does not disallow `/search` or `/media` (tested). The ToS page returned 404 at `/en/terms/`, so ToS is unchecked.
- Fail loudly if the regex finds 0 matches. Never fail silently.

Relevance is weak (tested in verification). For "homelander laugh" the top hits were not laughs. "vine boom" had bruh sounds in 2nd and 3rd place. So: filter by title words, rank by title match then views, fetch view counts for all matches that pass the filter (not just the top 3), allow next page, and always let the user hear them (`afplay`). Try query variants before falling back.

Quality varies. One sampled file was -26.8 LUFS and quiet. Another was clipping at +4.9 dBTP (tested). Always process.

Fallback: `yt-dlp "ytsearch5:<name> sound effect"`, then `-x --audio-format wav`. Search noise is high (compilations, 25-30 s results, 1-hour loops). Use a duration filter as a soft warning. Audio extraction quality from YouTube was not tested. Last fallback: ask the user for a link.

### Other sources

Not in v1. Findings, for the record:
- Freesound API needs a key (401 without a token, tested) and uses CC licences with attribution. Fine for generic SFX only.
- 101soundboards, Voicy and Pixabay return Cloudflare 403 to curl (tested).
- Tenor API: shutdown reported (source: https://www.shacknews.com/article/149852/google-tenor-api-service-discontinued-twitter-discord-whatsapp-bluesky). One verification call returned 400 API_KEY_INVALID, which neither confirms nor refutes it. Treat as likely dead.
- KLIPY: unverified whether clips have audio or what the terms allow. GIPHY clips: gated per one third-party source, unverified.
- Know Your Meme: ToS forbids aggregation per search snippet of https://knowyourmeme.com/terms-of-service (last updated 2014), `/memes/trending` returns 404 (tested). Use it only for the model to look up what a meme means on request.
- TikTok, Google Trends, Imgflip: not useful here (Imgflip is 100 static image templates, tested).

### Freshness plan

v1: no feeds. Ship `meme-list.md`, seeded by hand and reviewed by the user. Mark every entry with a first-seen year. For any entry from 2025 or later, tell the model not to explain it from memory.

Seed ideas:
- The user's example list.
- The 2025 "6-7" meme and "Say Wallahi" (6-7 was named Dictionary.com Word of the Year 2025 per https://www.wkbw.com/us-news/culture/what-does-67-mean-dictionary-com-just-made-it-the-word-of-the-year; origin dates conflict between sources, so do not state one).
- Chapter titles from the YouTube video omV5m5ZXkLg, "100 POPULAR MEMES FOR FUNNY EDITING" (tested: 92 chapters, uploaded 2022-12-22, so old). Names are messy ("galaxy brain meme (you didn't have to cut me off)"), so clean by hand. The model already knows most of them.

v2 feeds, all optional and candidate-only (a human approves each row):
- myinstants `/en/index/us/` weekly (tested 200). It is mostly generic sounds (fart, ding, punch), so it is a weak "new meme" signal. `/en/trending/us/` redirects with 302, so use `curl -L` or the index page.
- YouTube compilations with chapters, parsed from `yt-dlp -J`. Only 2 of 8 checked had chapters, and the sample is too small to estimate a yield. Never follow links in descriptions (one carried a Drive link).
- Reddit `.rss` of r/MemeTemplatesOfficial: returned 429 once, then 200 (tested). Flaky, mostly image templates. Skip unless wanted.

## 4. Meme matching

### Procedure per beat

1. Split into beats of one sentence or one idea.
2. Write one line: what is this beat really about. Add an emotion tag (fail-denial, waiting, smug, shock, relief).
3. Joke-bearing or info-bearing? Default info-bearing to NO MEME. In the test script, technical exposition got none, as did plain narration.
4. Look up the vault by emotion and situation. Reuse before new.
5. Then `meme-list.md`.
6. Then model memory, labelled "unverified". The model must give a search query and must not explain the meme from memory.
7. Check repeats: do not suggest the same meme twice in one video (Mr Bean waiting was proposed twice in the test).
8. Check density against the user's setting from `taste.md`. No default number is validated. A "1 per 15-25 s" figure was only a guess drawn from a chat-sticker paper (https://arxiv.org/abs/2507.00891, read as a snippet).
9. Propose 1-3 candidates and wait for approval.

### Per-beat output

```
beat_id, script_start, script_end (char offsets), text,
reading, emotion, type: clip|sound|both|none, none_reason,
candidates: [ {name, kind, why_it_fits, source: vault|list|memory,
               query, disambiguation_note} ],
timing: before|on|after the line
```

Render it as a short table-like list for the user. Validate offsets against `script.txt` in a script.

### Hit rate observed

Tested by the model acting as the skill on a 15-beat sample script (AI rebuilds Super Mario). It proposed 28 names. 0 were invented. 24 had a strong YouTube match. 4 were weak or ambiguous: "yeah boy" (several different clips), "I got you homie" (a 790k-view upload exists, origin untraced), Mike Wazowski face (top hits under 5k views), and Surprised Pikachu green screen (no clean template). 2 of 15 beats got no meme by design.

Read this with care. The skeptic review marked it uncertain. The names mostly came from the user's own list, so it is the easy case. The same model wrote the script, picked the memes and judged the hits. "Strong" was the proposer's own reading of titles. Nothing tested whether a meme is funny or fits the line. A blind test on 30+ less famous or newer memes is still needed.

### Avoiding hallucinated memes

- Name from the vault and `meme-list.md` first. Free recall is last and labelled.
- A meme list written by the model from memory does not fix this. The user must review it, or it must be seeded from real sources.
- Existence check: top-3 titles must contain the meme-specific words. Never accept "got results". The invented "cheese wizard slap" search proved results always come back (tested).
- If a name maps to several clips (yeah boy), show 2-3 variants with channel and views. Store the choice in the vault so it is asked once.
- Persist bans. If the user says "no memes about X", write it to `taste.md` immediately (copied from b-roll-finder).
- Say "unsure" instead of filling a beat.

## 5. Processing recipe (v1)

Ask which editor the creator uses first. Nothing was tested in any editor.

### Clips

Always put `-ss` before `-i` and re-encode. Stream copy is unsafe: tested with one keyframe, `-c copy` gave extra frames hidden behind an edit list, and with `-ss` after `-i` the video stream was lost. Sparse keyframes caused that, so typical YouTube files would usually keep video, but re-encoding is still right.

Pass 1, measure loudness (skip if the clip has no audio):

```
ffmpeg -ss S -t D -i in.mp4 -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -vn -f null -
```

Pass 2, encode with the measured values:

```
ffmpeg -ss S -t D -i in.mp4 -vf format=yuv420p -c:v libx264 -crf 18 -preset medium \
  -movflags +faststart \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=..:measured_TP=..:measured_LRA=..:measured_thresh=..:offset=..:linear=true,aresample=48000" \
  -ac 2 -c:a aac -b:a 192k out.mp4
```

Changes from the track's version, after review:
- Keep the source frame rate. Do not add `fps=30`. A test showed it drops half the frames of 60 fps gaming clips. Force constant frame rate only if the source is variable, at its own rounded rate, capped at 60.
- Always `aresample=48000` after loudnorm. Its output defaults to 192 kHz (tested).
- `linear=true` can silently fall back to dynamic mode. Check the output with ebur128 and log a warning.
- Clips with no audio: skip the audio steps (use `-an` or add silence). Not tested.

### Edge trimming (optional, guarded)

Detect with `blackdetect=d=0.1:pix_th=0.10` and `silencedetect=noise=-50dB:d=0.2`. The review refuted the unguarded version: a silent clip reads as 100% silence and would be trimmed to nothing. Guards:
- Skip if there is no audio track.
- Skip if silence covers more than about 80% of the clip.
- Cap the trim at about 1 s per edge.
- Handle video and audio edges separately. Do not cut video because audio is quiet.
- Leave a 30 ms pre-roll. Treat tail black as touching the end if `end >= total - 0.1` (tail was reported about 33 ms short).

### Sounds

Trim leading and trailing silence (tested: 1.9 s to 0.733 s):

```
silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,areverse,
silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse
```

Then add `afade=t=out:d=0.015`, `aresample=48000`, and write `pcm_s16le` WAV. Add an MP3 copy (`libmp3lame -q:a 2`) if size or CapCut needs it. Make format a setting.

Level: do not use loudnorm under about 1 s (tested: a 0.3 s sound measured -inf). Peak-normalise with `volumedetect` and `volume=`. The track suggested -1 dBFS, but that is likely too loud next to -16 LUFS speech. Default to about -6 to -3 dBFS peak until checked by ear against a real voiceover. Expose it as a setting. Fix hot files like the clipping "67" by lowering gain before limiting.

### Green screen

Keep the green MP4 and let the editor key it. ProRes 4444 with alpha was about 40x larger in the test (44.9 MB vs 1.1 MB for 5 s). Pre-keying also removes green parts of the subject (seen in the test). Optional `--key` flag for ProRes 4444 `.mov` can wait for v2. A single corner sample gave a close key colour in the test (0x00b241 vs 0x00b140) but is fragile on real, uneven green screens.

### Naming

`NN-name.ext`, zero-padded, with `03a`, `03b` for several items on one beat. Put beat id, situation and source URL in `-metadata comment=` (persisted in MP3 and MP4, tested). The vault stays the source of truth. Also write `beats.csv`/`beats.md` with beat, script position, file, source URL, start/end.

### Defer

Timeline EDL, FCPXML or Premiere XML (formats differ per editor, none tested; Premiere cannot import CSV markers per an Adobe forum thread). PNG sequences, WebM alpha, AI matting, and PySceneDetect as a dependency. Scene detection found hard cuts in a synthetic test, but real compilations were never tried. Do not trust YouTube chapters as per-meme markers (one video checked, chapters were generic).

## 6. Risks and open questions

Copyright. Meme clips and sounds are mostly ripped from copyrighted shows, games and streamers. Using them in a monetized video can draw Content ID claims. "No copyright" in a title is not a licence. The skill should store the source URL and show a one-line warning at pick time. It cannot judge the risk itself, and no per-source risk tiers were researched.

Fragility.
- yt-dlp and YouTube: PO token and SABR enforcement is still rolling out (source: https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide, https://github.com/yt-dlp/yt-dlp/issues/12482; 2026 SABR status unverified). Testing was one IP, about 20 requests. A 30-beat run (about 60 searches, 30 downloads) was not tested. Guests are limited to roughly 300 videos per hour (source: yt-dlp Extractors wiki). Add a preflight (yt-dlp version, Python 3.11+, deno on PATH, one test fetch), backoff, and a resumable job list. On 403 or sign-in errors, stop and tell the user. Never use browser cookies. As a last resort suggest the bgutil provider (source: https://github.com/Brainicism/bgutil-ytdlp-pot-provider). `yt-dlp -U` does not work for brew or pip installs, so print the right upgrade command instead.
- myinstants: HTML scraping, class names can change, ToS not found, heavy-use limits unknown (only 15 rapid requests tested).

Open questions:
- Which editor does the creator use? It decides formats. CapCut alpha support is reported inconsistently by vendor blogs and forums, with no official source.
- Does the model's taste hold on a real script? No test judged humor or fit.
- Which "yeah boy" and which "I got you homie" does the user mean?
- Clip quality: titles cannot detect watermarks, burned-in captions or music overlays. A preview is the only check.
- Mixed aspect ratios (vertical Shorts), HDR sources and 10-bit clips have no policy yet.
- Does the permission pattern for bundled scripts work after the first message? Needs a test.

## 7. Build order

### v1 (smallest useful)

1. `SKILL.md` with the gate, rules, and the A/B checkpoints. `taste.md` with the editor question.
2. `meme-list.md` with about 60-100 entries from the user's list plus reviewed additions, each with kind, aliases, query, fits-when, first-seen year.
3. `search.py`: YouTube clip search (two query forms, merge by id, simple filters, probe top 3) and myinstants sound search (regex, title filter, view counts). Preflight included. JSON out, loud failure on 0 matches.
4. `fetch.py` and `process.sh` with the recipes above. Raw cache by video id.
5. `vault.py` with add and query, JSONL plus generated `index.md`.
6. Export: numbered files, `beats.md`, `beats.csv`.
7. One dry run on a real script from the creator. Do this before writing more docs.

### v2

- Contact sheet of frames for clips; local audio preview helper.
- `validate_plan.py` and `beats.json` schema checks.
- Freshness feeds (myinstants index, chaptered compilations), candidate-only.
- Compilation cutting with scene detection plus user-confirmed ranges.
- YouTube sound fallback with audio extraction quality tested.
- Optional ProRes 4444 `--key`; timeline export once the editor is known.
- SQLite FTS5 after about 300 vault entries; embeddings only if misses show up.
- Rating and demotion of bad vault entries; per-clip copyright notes.
