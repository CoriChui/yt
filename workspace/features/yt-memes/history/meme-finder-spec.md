# meme-finder: design

Date: 2026-11-08. Status: draft for owner review.

Background research: `reports/Meme search skill design.md` (tested findings, sources, exact ffmpeg recipes). This doc says what to build. The report says how the pieces behave. Where they differ, this doc wins.

## Intent

The owner makes YouTube videos and wants memes in them, the loud gaming/"brainrot" kind: reaction clips (galaxy brain, guy crying, "a few moments later", The Rock eyebrow, streamer clips) and meme sounds (fahhh, vine boom, dun dun dun, screaming chicken, "67", bruh). The hard part is not downloading. It is remembering which meme fits a moment, then finding a clean copy.

So: a global agent skill. The owner pastes a whole video script. The skill splits it into beats, suggests memes for the beats that want one, and after the owner approves, downloads clean copies, processes them, and hands back a folder of numbered files plus a beat list. Every meme the owner approves goes into a personal vault, so next time it is instant and searchable by situation.

Personal use only. It is a tool for one creator's edits, not a platform.

## Goals

- Paste a script, get a per-beat meme plan in one step.
- Nothing is downloaded until the owner approves the plan.
- Files come out ready to drag into an editor: numbered in beat order, trimmed, levelled.
- The vault grows with every video and is searched first.
- Works from any project folder (global skill).
- No API keys needed.

## Non-goals (v1)

- Real-time trend feeds or scraping the internet for new memes.
- A web UI, plugin for an editor, or timeline/XML export.
- Generating memes with AI (captioned images, AI video).
- Pre-keyed alpha video. Green-screen clips stay green; the editor keys them.
- Cutting memes out of long compilations.
- Embeddings or a vector DB.

## Anti-goals (would make it a failure even if it runs)

- Suggesting memes that don't exist, or the wrong clip under the right name, without the owner noticing. Every new meme gets a preview before it's accepted.
- Padding: a meme on every line. Info beats get no meme by default, and density follows the owner's setting.
- Silent failure: a scraper that finds nothing and says nothing.
- Asking permission for every search. Invoking the skill authorizes searches and downloads of public media; the checkpoints are the plan and the pick.
- Using browser cookies or logged-in accounts.

## Constraints

- macOS. yt-dlp 2026.10.26, deno 2.9.8 (YouTube needs a JS runtime), ffmpeg 8.1, python 3.11, uv, node. Scripts use the Python standard library only, so no install step.
- YouTube via yt-dlp works today without cookies or PO tokens (tested, ~20 requests, one IP). It can break. Myinstants is HTML scraping with no API. Both are fragile by nature.
- Copyright: most meme clips and sounds come from copyrighted shows, games and streamers. A monetized video can get Content ID claims. The skill can't judge that; it records the source and shows a one-line reminder at pick time.
- Skill text and generated files must not contain the agent runtime's name (owner rule for anything that might leave the machine).

## Approaches considered

- **A. One skill with a few small scripts (chosen by owner).** SKILL.md holds rules and the flow; Python/shell scripts do search, download, ffmpeg and vault I/O; the model does judgment. Fragile parts are code that can be fixed in one place, and runs behave the same each time.
- B. Skill plus a local MCP server for search/download. Cleaner tool calls, but more setup and a restart before tools appear. Not worth it for one user.
- C. Skill only, model writes yt-dlp/curl commands each run. Fastest to start, but inconsistent and guardrails get skipped.

## Locations (decided)

- Skill: `<user skills folder>/meme-finder/` (global, real files).
- Vault: `~/MemeVault/` (global, the owner's data, separate from skill code so the skill can be reinstalled).
- Per-video output: `./memes/` inside whatever folder the skill is run from, or a path the owner gives.
- This spec and the plan: `/Users/konstantintsoy/Desktop/web/youtube/memes/workspace/features/meme-finder/`. No git repo (owner wants a global tool; no repo was set up).

```
<user skills folder>/meme-finder/
  SKILL.md                  rules + flow, short; key rules in the first screen
  taste.md                  owner settings and bans (written by onboarding)
  references/meme-list.md   curated meme names (see below)
  scripts/
    search.py               clip + sound search, JSON out
    fetch.py                download approved picks into the raw cache
    process.sh              ffmpeg trim + level + naming
    vault.py                add / query / mark-used, regenerates index.md
~/MemeVault/
  vault.jsonl               source of truth
  index.md                  generated, one line per entry, read by the model
  assets/<slug>/<file>      approved files
  raw/                      download cache by source id
<run folder>/memes/
  script.txt, beats.md, beats.csv, 01-....mp4, 03-fahhh.wav, ...
```

## Flow (decided)

0. **Gate.** Read `taste.md`. If it has no `Confirmed-by:` line, ask the onboarding questions once and write the answers: which editor (stored for v2; v1 formats are the same for all), clips / sounds / both, keep clip audio or not, meme density (light / medium / heavy), banned categories, sound format (wav / mp3). Run a preflight: yt-dlp version, python ≥ 3.11, deno on PATH, ffmpeg present. On failure, print the exact fix and stop.
1. **Input.** Owner pastes the script. Save it as `script.txt` in the run's output folder.
2. **Plan.** The model splits the script into beats. For each beat: what it is really about, an emotion tag, and whether it wants a meme. Info-bearing beats default to none. Candidate sources in order: vault (`index.md`), then `meme-list.md`, then model memory, which is labelled "unverified" and must come with a search query. No repeats in one video. Respect density and bans.
3. **Checkpoint A: plan approval.** Show the plan as a short list per beat: script excerpt, the meme(s), clip or sound, why it fits. Owner strikes, swaps or adds. Nothing downloads before this.
4. **Search.** One batch over all approved beats. Vault hits skip search.
5. **Checkpoint B: pick.** For each new meme show 1-3 candidates: title, channel, duration, views, URL, plus a preview (a frame image the model also looks at for clips; local playback with `afplay` for sounds). Offer "take all top picks". Show the copyright reminder once per pick screen.
6. **Fetch + process.** Download picks into `raw/`, process with the v1 recipe, write numbered files and `beats.md` / `beats.csv` (beat, script excerpt, file, source URL, trim range).
7. **Commit to vault.** Add each approved meme with situations and emotion tags taken from the beat it was used for. Regenerate `index.md`. Report dropped beats and why.

Bans and setting changes the owner states mid-run are written to `taste.md` immediately and apply for the rest of the run.

No-retry rule: a method that fails once switches to the next method; a second failure drops that beat and says so. YouTube 403 / sign-in / bot errors stop the run with a clear message.

## Meme list (decided shape, content to be reviewed by owner)

`references/meme-list.md`, about 60-100 entries to start. Seeded from the owner's examples and well-known gaming/brainrot memes; the owner reviews it before first real use. Per entry: name, aliases, kind (clip / sound / both), search query, fits-when (plain situations), first-seen year. Entries from 2025 or later carry a note: don't explain from memory, use the listed fits-when.

## Search rules (decided)

Clips: yt-dlp flat search, 8 results, two queries (`<name> green screen`, `<name> meme`) merged by video id. Keep a result only if its title contains the meme-specific words (not "meme" or "green screen"). Drop under 1 s; penalise over 20 s rather than drop (long ones get a trim range). Penalty words: compilation, all versions, remix, phonk, reacts, highlights, tutorial, "1 hour", "over N times". Probe the top 3 for resolution; prefer ≥ 720p; views break ties. Dedupe across beats.

Sounds: myinstants search page with a browser User-Agent, MP3 paths by regex, same title-word filter, rank by title match then views. Zero regex matches is an error, not "no results". Fallback: YouTube `<name> sound effect` + audio extraction. Last resort: ask the owner for a link.

## Processing (decided defaults, all settings)

From the report's section 5: `-ss` before `-i` and re-encode; keep source frame rate; h264 + aac 48 kHz MP4; two-pass loudnorm for clips with audio; sounds get silence trim, short fade, peak-normalise to about -4 dBFS (setting), WAV or MP3 per `taste.md`. Edge trimming of clips only with the guards listed in the report. File names `NN-slug.ext`, `NNa/NNb` for multiple items on one beat; beat id and source URL in the file's comment metadata.

## Vault (decided)

`vault.jsonl`, one object per meme: id, name, aliases, kind, file, source_url, source_query, duration_s, situations, emotions, tags, first_seen, approved_on, used_in, times_used, rating, notes. `index.md` is regenerated from it: `id | name | kind | situations | tags`. The model reads `index.md` to match by meaning. SQLite only if the vault passes ~300 entries (v2).

## Calls made after the builder review (owner to check)

These were open questions a reviewer raised. Each is a default the owner can overrule.

1. **Vault reuse.** The model matches beats to vault entries by meaning from `index.md`. Vault matches appear in the Checkpoint A plan labelled "from vault", and the owner can strike them there. They skip search and Checkpoint B. When a name has several variants ("yeah boy"), the vault keeps the one the owner picked and it is final unless the owner says "different one".
2. **What the vault stores.** The approved source clip or sound, cut to the meme's range at source quality and not levelled. Each run processes from the vault copy into that run's format. Changing the sound format or level later never needs a new download.
3. **Trim ranges.** Clips of 20 s or less are used whole, with guarded edge trim only. The owner trims to taste in the timeline. For longer clips the pick screen shows the duration and asks for a range ("0:04-0:09") or "whole". The model never guesses a range it can't see.
4. **"Take all top picks".** Previews are made for the top candidate of every beat before the pick screen: a frame for clips, a playable file for sounds. "Take all" accepts what was shown. Previews of the 2nd and 3rd candidates are made only on request.
5. **Odd sources.** A clip with no audio stays silent (`-an`) and gets no loudness pass. Vertical clips keep their shape. HDR or 10-bit sources are converted to 8-bit SDR yuv420p.
6. **Editor.** v1 output is the same for every editor: MP4 (h264/aac) and WAV or MP3 per `taste.md`. Onboarding stores the editor answer for later (v2 alpha or timeline export) and doesn't change formats in v1.
7. **No-retry chain.** For clips: top candidate download, then the next candidate. For sounds: myinstants, then YouTube, then ask the owner. Each step down the chain is one switch. A second failure drops the beat and reports it. A YouTube 403, sign-in or bot error stops the whole run.
8. **Resuming.** There is no job file. The raw cache and the vault make a rerun skip whatever is already done.
9. **Preview delivery.** Frames are written to `<run>/memes/preview/` and opened with `open` (Preview). The model reads the same images. Sounds play with `afplay`.

## Left to the builder

- Exact SKILL.md wording and length, as long as the gate, the two checkpoints, no-download-before-approval and the no-retry rule sit in the first screen.
- Script CLI shapes and JSON field names beyond those above.
- Scoring details inside the stated filters.
- Whether `process.sh` is shell or Python.
- How the frame preview is extracted and shown.
- The first 60-100 meme-list entries (owner reviews them).

## Done means

One dry run on a real script from the owner: plan shown, approved, files land in `./memes/`, vault has entries, and a second run on the same script reuses the vault without searching.
