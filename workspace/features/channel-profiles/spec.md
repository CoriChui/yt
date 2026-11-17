# Channel profiles

Status: draft for the owner's review, 2026-11-18. Nothing is built until the owner says yes.

## Why

The owner runs Agent Devlog and plans a second channel: narrated "what if" stories about AI and the future, told in the owner's voice over AI-made pictures and video, for a general audience. No screen recordings, nothing built on camera. The YouTube channel and its name don't exist yet.

yt serves one channel today and never says which. The channel is implied by one scout folder, one Keychain sign-in, one ideas folder and one rules file. A second channel would mix its ideas, forecasts, stats and rules into Agent Devlog's, and the build checks would refuse every story video (they want the thing being built on screen by 0:20).

Goal: one owner, two channels, each with its own rules, config and data. yt knows which channel a video belongs to and uses that channel's rules, numbers, data and sign-in.

## Goals

- A video names its channel in video.json. A scout command names it with `--channel`. No name means Agent Devlog, so every existing video and command works as before.
- Each channel has its own: rules file, profile (what the channel is, audience, lane), config numbers, scout watchlist and searches, idea score settings, scout database, forecast ledger, ideas folder, packaging ledger, brand folder and YouTube sign-in.
- AGENTS.md keeps only the rules both channels share. Agent Devlog's build rules move to its own rules file, unchanged in wording.
- A video session loads the shared rules, then its channel's rules, then its own notes.
- Agent Devlog's existing data moves into its channel folders without loss, only with the owner's yes, with a backup first.
- The story channel exists as a profile from day one (draft rules, draft profile, empty data), ready for its first idea run once the owner signs it in.

## Non-goals

- No users, logins or access control. One owner.
- No research for the story channel (its evidence, hook families, thresholds, watchlist). It starts with placeholders and gets its own research later.
- No brand, name or YouTube channel creation for the story channel. The owner does that.
- No change to the render, QA, audio, voice, motion, Resolve or OBS tools. They key on the video folder and stay shared.
- No new scout research method. The story channel uses the same scout with its own searches.

## Anti-goals (failure even if it works)

- Any existing video, test or command behaves differently for Agent Devlog after the change.
- Any data lost or overwritten in the move: scout.db, forecasts, ideas, brand.
- One channel's stats, forecasts or ledger rows end up in the other's numbers (a story video ranked against Agent Devlog's median).
- A sign-in for one channel used for the other without anyone noticing.
- The story channel silently inherits a build-only rule or check.

## Approaches

1. **A folder per channel in the repo plus a config layer (picked).** `channels/<id>/` holds the channel's tracked files (rules, profile, config, scout settings). Private data stays in gitignored or out-of-repo folders keyed by the same id. loadConfig gains one layer: defaults, then the channel, then the video. Fits the rules split (rules are a markdown file, not JSON), keeps one copy of every tool, and loadConfig is the one switch point for the yt tools. The scout is separate: it reads env into a module singleton (scout/src/config.ts:30-47) and finds its yaml files by cwd-relative or module-relative paths (config.ts:123,135, events/events.ts:31, idea/config.ts:33,47, index.ts:238, yt/discovery.ts:57), so it needs its own small channel loader.
2. **Channel blocks inside config/defaults.json**, like the existing `shorts` block. Smallest change, but the rules, profile and scout yaml files don't fit in JSON, so half the channel would still live elsewhere.
3. **A second copy of the foundation per channel.** No code change, but every fix lands twice and the copies drift. Rejected.

## The rules split (owner approved the shape, 2026-11-18)

AGENTS.md opens with a new line: "A rule that only fits one channel goes in that channel's rules file." Bullets move word for word; only the moved ones leave AGENTS.md.

Stays in AGENTS.md (shared):
- Who decides what: all.
- Honesty: never invent events, results, counts or quotes (first half of the first bullet); feelings and the owner's lines come only from the record; joke pictures and never name the tool; a number is spoken only when the picture shows it.
- Disclosure: the synthetic-content box for realistic AI media, and never naming the model or vendor in packaging.
- Privacy and secrets: all.
- Nothing public without the owner: all.
- Recording: only "No heavy jobs while recording" (it's machine-wide).
- The scratchpad: all.
- The story: test the hook; a method question is context, not a stake (its second sentence about the first 20 seconds moves); an angle that wins clicks, talk and attention; 3 to 5 peaks; entertaining over complex (minus "Name and show the tools"); "I" is the owner only; the ladder; the voice-to-picture round; thresholds are provisional.
- Look and sound: hard cut by default and the transition budget; no idle drift; a designed shot starts from its idea; no label chips; music, effect cues, memes, loudness; colours keep one meaning, one backdrop; draft resolutions; quality first.
- Talking to the owner, Outward text, Working with agents: all.

Moves to `channels/agent-devlog/rules.md`:
- Honesty: every claim on screen points to real footage, a log, a report or a render; a demo recorded later; checking voice lines against session logs, test runs and panes; a capture gap is said once; a made-up picture says "illustration" in its heading.
- Disclosure: no AI-use disclosure, the owner's call for the channel (2026-11-15).
- Recording: everything except the heavy-jobs line.
- The story: the first 20 seconds show the artifact working; show the thing being built (0:20, 30%, last shot); real chronology; the one preview exception; name and show the tools.
- Look and sound: about 75% real footage; real footage proves, designed pictures explain; screen and game footage alone on the backdrop; dim-and-mark only on designed text, underline on footage (decision 0003).

New `channels/story/rules.md`, marked draft until the owner edits it:
- Predictions and what-ifs are labelled as the owner's view, not news.
- No copying films, shows or characters.
- The owner's own voice (owner leaning, 2026-11-18). A cloned voice or photo-real AI video gets the synthetic-content box (already shared).
- Placeholders, each saying "not decided": AI-use disclosure line, long videos or Shorts or both, topic range.

The bracketed check names stay with their bullets. The existing AGENTS.md bracket test (every named check exists) runs over AGENTS.md and every `channels/*/rules.md`.

## Shape

### Channel id and selection

- A channel id is a short internal slug: `agent-devlog` and `story`. It never appears publicly, so the story channel's public name can change without moving anything. The public name lives in the channel's config.
- video.json gets an optional `channel` key (schema: one of the folder names under `channels/`). Missing means `agent-devlog`. An unknown id refuses with the list of known ids.
- Scout commands take `--channel <id>`; the env var `YT_CHANNEL` does the same for scheduled runs. Default `agent-devlog`. One scout process serves one channel (its config is built at import), so two channels means two scheduler processes.
- `yt channel` prints the channel for the current folder; `yt channel list` lists them with their state (signed in or not, data present or not).

### Files per channel

Tracked, in `channels/<id>/`:
- `rules.md`: the channel's rules (above).
- `profile.md`: what the channel is, audience, lane, standing rules, angles. Agent Devlog's is today's `scout/config/channel.md`, moved.
- `config.json`: the channel layer over config/defaults.json. Same schema as video.json's overridable sections, plus a `channel` block: `name`, `keychain` names, `paths` (ideas, brand, ledger, ranks), `quota` share. A channel can't change `paths.outputBase` (lead's call): video folders stay under one base for both channels. Agent Devlog's file holds only its `channel` block, so its numbers stay the defaults.
- `scout/`: `channels.yaml` (watchlist), `sources.yaml`, `idea.yaml`, `events.yaml`. Agent Devlog's are today's files, moved.

Private:
- `scout/data/<id>/`: scout.db, forecasts.jsonl, finder/, pack.md. Gitignored (scout/data already is).
- `channels/<id>/channel.env`: gitignored. The channel's own YouTube channel id (`OWN_CHANNEL_ID`) and Telegram thread. Shared keys (API key, model settings, timezone) stay in scout/.env.
- Out of the repo, under `~/Movies/yt/channels/<id>/`: `ideas/`, `brand/`, `packaging-ledger.jsonl`, `measure-ranks.jsonl`.

Video output folders stay `~/Movies/yt/<slug>`. `yt init` refuses a slug whose output folder already exists, whatever its channel.

### Config layering

loadConfig: defaults, then `channels/<id>/config.json`, then video.json. The channel id comes from video.json (or the default). Same validation as video.json: a bad channel config refuses, never merges. Every tool that uses loadConfig gets the channel layer for free, hooks included.

The story channel's config.json starts by switching off the build-only checks (artifact share, artifact first, ends on the artifact, artifact-first hook families) and emptying the niche lists that came from build-video research (hook families, `genericWords`, `capsAllow`). The builder takes the exact keys from config/defaults.json and lists them in the plan.

### Sign-in

From the 2026-11-18 research (`~/.claude/reports/2026-11-18-youtube-multichannel-oauth.md`): Google asks which channel at consent; one token serves one channel; one OAuth client serves both; quota is per cloud project and shared.

- Tokens: one per channel. Agent Devlog keeps its current Keychain names (`agentdevlog` for yt youtube, `agent-devlog-scout` for the scout), so no new sign-in. The story channel's names come from its config.json.
- The OAuth client and API key stay one shared Keychain entry each.
- After every sign-in, yt checks which channel the token belongs to (`channels.list mine=true`) against the channel's `OWN_CHANNEL_ID` and refuses a mismatch, before storing it.
- Quota: both channels draw on one cloud project's day (10,000 units by default; the scout key is also used by the product-ideas tools, health.ts:70). Lead's call: config/defaults.json gets `youtube.projectQuota` 10000 and `youtube.reserve` 2000 for other tools. Agent Devlog keeps today's scout budget (`YT_DAILY_BUDGET`, 5000); the story channel starts at 3000. `yt doctor` fails when the channel shares plus the reserve exceed the project quota. The owner can change any of these numbers.
- A channel with no `OWN_CHANNEL_ID` yet (the story channel today) is "not signed in": `yt doctor` and `yt channel list` warn, never fail. Sign-in refuses to start until `OWN_CHANNEL_ID` is set, so the channel check can never be skipped (lead's call).
- Moving the Google app from Testing to In production (ends weekly re-sign-ins) is an owner step, written as a how-to, not code.

### Measure and ledgers

- The packaging ledger and the measure ranks file (`measure-ranks.jsonl`, today `<outputBase>/measure-ranks.jsonl`, measure.mjs:102) both move to the channel's folder. Rows without a channel field count as `agent-devlog` (lead's call).
- The measure rank compares a video only with earlier videos of the same channel.
- `own_*` scout tables need no channel column, because each channel has its own database.

### Video folder instructions

- `yt init` writes the runtime's instructions file with three imports: AGENTS.md, `channels/<id>/rules.md`, then the video's AGENTS.md.
- Existing video folders import AGENTS.md only, so after the split they would lose Agent Devlog's build rules. `yt channel link` adds the channel import to existing video folders' instructions files. It shows the list first and runs only with the owner's yes. It touches only that one gitignored file per folder.
- `yt doctor` warns when a video folder's instructions file misses its channel's rules import.

### Commands, skills and prose

- Commands, templates, skills and hooks that name `scout/config/channel.md` or `~/Movies/yt/ideas` read the active channel's path instead (`yt channel path profile`, `yt channel path ideas`).
- The idea score's stranger checks come from the channel's idea.yaml. The story channel drops `filmable` (it is "can be filmed for real", which a story video never is).
- skills/story-principles stays shared. Its SKILL.md says its evidence comes from build videos and does not yet apply to the story channel.
- The `genericWords` parity test compares each channel's idea.yaml with that channel's config, not with the global defaults.

### Migration (owner's yes, one step at a time)

`yt channel migrate agent-devlog` has a dry run (the default) that lists every move with sizes. With `--apply`, it copies first, checks sizes and the SQLite integrity, then removes the old copy only after the check passes. A dated backup of scout/data and the ideas folder goes to `~/Movies/yt/_backup/` first.

- `scout/data/{scout.db, forecasts.jsonl, pack.md, finder/}` to `scout/data/agent-devlog/`
- `~/Movies/yt/ideas/` (17 MB) to `~/Movies/yt/channels/agent-devlog/ideas/`
- `~/Movies/yt/brand/` to `~/Movies/yt/channels/agent-devlog/brand/`
- `<outputBase>/measure-ranks.jsonl`, if present, to `~/Movies/yt/channels/agent-devlog/`
- `OWN_CHANNEL_ID` and the Telegram thread from scout/.env to `channels/agent-devlog/channel.env`

Until the owner runs it, the code reads the old locations when the new ones are missing, so nothing breaks in between. The tracked moves (`channel.md`, the four yaml files) are ordinary commits on the branch.

## Constraints

- Agent Devlog stays the default everywhere. The full test suite passes with no fixture changes beyond moved paths and the Keychain account constant (`ACCOUNT` in tools/youtube/lib/client.mjs becomes a per-channel lookup; tests that assert `agentdevlog` keep asserting it as Agent Devlog's value).
- Tests never touch the real Keychain, scout.db or ~/Movies/yt (the hermetic test home already exists).
- No vendor name and no instructions filename in anything committed. The code already names the instructions file through `rtPaths()`.
- Secrets stay in the Keychain. Channel ids and Telegram thread ids are private and stay in gitignored env files.
- Heavy test runs go through `taskpolicy -c background` with `YT_TEST_JOBS=4`.

## Left to the builder

- The exact schema for `channels/<id>/config.json` (reuse video.schema.json's sections where possible).
- How the scout reads `--channel` (a small wrapper around its config singleton is fine).
- The `yt channel` subcommand layout beyond what's named above.
- The list of build-only keys the story channel switches off.

## Open for the owner (not needed before building)

- AI-use disclosure for the story channel: none (like Agent Devlog) or a line? The 2026 inauthentic-content crackdown is a reason to think about it.
- The story channel's format: long videos, Shorts or both. Topic range: only AI and the future, or wider.
- Does the Epidemic Sound plan cover a second channel? Some plans cover one channel per platform. The owner checks the plan page.
- The story channel's public name and handle.
