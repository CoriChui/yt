# Channel profiles implementation plan

> For agentic workers: use superpowers:subagent-driven-development (or superpowers:executing-plans) to build this task by task. Steps use checkboxes.

Goal: yt serves two channels (`agent-devlog`, `story`), each with its own rules, config, scout settings, data and sign-in, and Agent Devlog behaves exactly as before.

Architecture: `channels/<id>/` holds each channel's tracked files. One resolver (`tools/core/lib/channel.mjs`) turns a channel id into its config layer and paths; loadConfig puts the channel layer between the defaults and video.json. The scout gets its own small resolver (`scout/src/channel.ts`) because it doesn't use loadConfig. Private data keys on the same id, with a fallback to today's paths until the owner runs the migration.

Tech: Node ESM (.mjs, node:test) for tools; TypeScript + vitest for scout; just for scout recipes.

Spec: `workspace/features/channel-profiles/spec.md` (approved by the owner 2026-11-18).

## Global constraints

- No name means `agent-devlog` everywhere. Existing tests pass with no fixture changes beyond moved paths and the Keychain account constant.
- Tests never touch the real Keychain, scout.db or ~/Movies/yt (use the hermetic test home and injected fakes).
- Nothing committed names the AI vendor or its instructions filename. The instructions filename comes from `rtPaths().instructionsFileName`.
- Channel ids, `OWN_CHANNEL_ID` and Telegram thread ids live only in gitignored `channels/<id>/channel.env`. Secrets stay in the Keychain.
- Bullets move between AGENTS.md and rules files word for word.
- A channel config can't set `paths.outputBase`.
- Quota numbers: `youtube.projectQuota` 10000, `youtube.reserve` 2000, Agent Devlog share 5000, story share 3000.
- Full suite runs: `YT_TEST_JOBS=4 taskpolicy -c background npm test`. Check `cd ~/Desktop/web/youtube/video-editing/sample && yt rec status` says recording off first. The only command ever run in sample/ is that one.
- Commit messages plain, no em-dashes, no attribution lines. One commit per task at least.
- The migration `--apply` and `yt channel link --apply` are never run on real data by a builder. The lead runs them with the owner's yes.

## Review focus

1. A video.json with `"channel": "story"` inside a video folder whose instructions file still imports only AGENTS.md: doctor must warn, not pass silently (Task 8 test).
2. Half-migrated data (new folder exists but empty, old folder still full): the resolver must pick the folder that has the data and say which, never read an empty new folder as "no data" (Task 4 test `prefers the old path when the new one is empty`).
3. Measure ranks with old rows (no `channel` field) mixed with story rows: old rows count as Agent Devlog, story rows never enter its median (Task 4 test).
4. A sign-in where Google returns a different channel than `OWN_CHANNEL_ID`: refuse before the token reaches the Keychain, and the error names both ids' last 4 characters only (Task 7 test).
5. `YT_CHANNEL=story` in the scheduler env while someone runs `scout --channel agent-devlog`: the flag wins, and the scout prints the channel it runs for on its first line (Task 6 test).

---

### Task 1: Channel resolver and the config layer

Files:
- Create: `tools/core/lib/channel.mjs`, `schema/channel.schema.json`, `channels/agent-devlog/config.json`, `channels/story/config.json` (only its `channel` block in this task)
- Modify: `tools/core/lib/project.mjs` (loadConfig), `schema/video.schema.json` (add `channel`), `config/defaults.json` (add `youtube.projectQuota`, `youtube.reserve`, with `why` lines)
- Test: `tools/core/test/channel.test.mjs`, extend `tools/core/test/project.test.mjs`

Interfaces, produced:
- `DEFAULT_CHANNEL = 'agent-devlog'`
- `listChannels(foundationRoot = FOUNDATION_ROOT): string[]` (folder names under `channels/` that hold a config.json, sorted)
- `channelId(video: object | null): string` (video.channel or the default; throws `ChannelError` naming the known ids for an unknown one)
- `loadChannelLayer(id, { foundationRoot }): { layer: object, errors: string[] }` (parsed, schema-checked config.json)
- loadConfig's returned `config.channel` is `{ id, name, keychain, paths, quota }` after the merge.

Channel block shape (schema/channel.schema.json):
```json
{ "channel": { "name": "Agent Devlog",
  "keychain": { "youtube": { "account": "agentdevlog" }, "scout": { "service": "agent-devlog-scout", "account": "youtube-analytics" } },
  "paths": { "ideas": "~/Movies/yt/channels/agent-devlog/ideas", "brand": "~/Movies/yt/channels/agent-devlog/brand",
             "ledger": "~/Movies/yt/channels/agent-devlog/packaging-ledger.jsonl", "ranks": "~/Movies/yt/channels/agent-devlog/measure-ranks.jsonl" },
  "quota": 5000 } }
```
Story: name "Story (working name)", keychain `{ youtube: { account: "story" }, scout: { service: "story-scout", account: "youtube-analytics" } }`, paths under `~/Movies/yt/channels/story/`, quota 3000. Other top-level keys reuse video.schema.json's overridable sections by `$ref`; `paths.outputBase` is not allowed.

- [ ] Step 1: failing tests:
  - `loadConfig(null).config.channel.id === 'agent-devlog'` and `config.story` deep-equals defaults' `story` (Agent Devlog's layer changes no number).
  - a fixture video.json with `"channel": "story"` gets the story layer's values, and a video.json value still wins over the channel's.
  - `"channel": "nope"` throws ConfigError whose message contains `agent-devlog, story`.
  - a channel config.json with `paths.outputBase` or a wrong type refuses (ConfigError, file path in the message); with `lenient` the defaults come back with the error listed.
  - `listChannels()` deep-equals `['agent-devlog', 'story']`.
- [ ] Step 2: `node --test tools/core/test/channel.test.mjs tools/core/test/project.test.mjs` fails.
- [ ] Step 3: implement. loadConfig order: defaults, channel layer, video. `paths.raw` keeps its union rule. Expand `~` in `channel.paths` the same way as `paths`. video.schema `channel`: string, pattern `^[a-z0-9][a-z0-9-]*$` (the known-id check is in channelId, so the schema needs no list).
- [ ] Step 4: tests pass; the whole `tools/core` folder passes.
- [ ] Step 5: commit.

### Task 2: The rules split

Files:
- Modify: `AGENTS.md`
- Create: `channels/agent-devlog/rules.md`, `channels/story/rules.md`, `channels/agent-devlog/profile.md` (git mv from `scout/config/channel.md`), `channels/story/profile.md` (from brainstorm-99's draft profile, the story channel's lane; marked draft)
- Modify: `tools/yt/test/agents-brackets.test.mjs` (also loop over `channels/*/rules.md`)
- Test: create `tools/yt/test/rules-split.test.mjs`

Which bullets move: spec section "The rules split". AGENTS.md gets the new first line under its title: "A rule that only fits one channel goes in that channel's rules file." Each channel rules file keeps AGENTS.md's section headings for the bullets it holds. Story rules: the three draft bullets and three "not decided" placeholders from the spec, under a top line "Draft until the owner edits it."

- [ ] Step 1: failing test `rules-split.test.mjs`:
  - every bullet line of `git show 7dd85f5:AGENTS.md` appears exactly once across AGENTS.md + channels/agent-devlog/rules.md (compare trimmed lines starting with `- `). A bullet whose first half stays and second half moves (the honesty first bullet, the method-question bullet) is allowed only as the exact two halves listed in the test.
  - no bullet of channels/agent-devlog/rules.md appears in channels/story/rules.md.
  - AGENTS.md contains none of: `real footage`, `on screen by 0:20`, `OBS`, `dim-and-mark`, `No AI-use disclosure`.
- [ ] Step 2: run, fails.
- [ ] Step 3: move the bullets; `git mv scout/config/channel.md channels/agent-devlog/profile.md`; update every reader of the old path (`git grep -n 'config/channel.md'`); prose readers are Task 10's, so here only code and tests.
- [ ] Step 4: `node --test tools/yt/test/rules-split.test.mjs tools/yt/test/agents-brackets.test.mjs` pass.
- [ ] Step 5: commit.

### Task 3: Story channel switches off build-only checks

Files:
- Modify: `channels/story/config.json`, `tools/roughcut/lib/story.mjs:303-322` (null means off), `scout/src/idea/score.ts:148` (STRANGER_KEYS from config), `channels/story/scout/idea.yaml` (Task 6 creates the folder; if Task 6 isn't done, this task creates `channels/story/scout/idea.yaml` as a copy of the agent-devlog one minus `filmable`)
- Test: `tools/roughcut/test/story-channel.test.mjs`, `scout/src/idea/score.test.ts`

The story layer sets exactly:
- `story.thresholds.artifactShareWarn` 0, `artifactShareError` 0
- `story.thresholds.artifactFirstBy` null, `shorts.story.thresholds.artifactFirstBy` null (story.mjs: null skips `artifact-first` and `built-first`)
- `shorts.story.thresholds.endOnArtifact` false
- `hook.families` {} , `packaging.candidates.genericWords` [], `packaging.candidates.capsAllow` []
- each with a `why` line: "story channel: build-video evidence, not yet researched for this channel (spec 2026-11-18)"

- [ ] Step 1: failing tests:
  - `analyzeStory(cut, storyOptions(storyConfig))` on a fixture cut with no `artifact` beats returns no finding whose rule is in `['artifact-share','artifact-first','built-first','ends-on-artifact']`.
  - the same cut under Agent Devlog's config still returns `artifact-share` at level `error` (unchanged behaviour).
  - scout: `strangerKeys(cfg)` returns the keys listed under `stranger.checks` in the given idea.yaml; for the story file it doesn't include `filmable`; readJudge accepts a judge.json without `filmable` under the story config and refuses it under Agent Devlog's.
- [ ] Step 2: run both, fail.
- [ ] Step 3: implement; story.mjs schema for the thresholds accepts null; `strangerKeys(cfg: IdeaConfig): StrangerKey[]` replaces the constant at every use.
- [ ] Step 4: pass; `node --test tools/roughcut/test/` and `cd scout && npx vitest run src/idea` pass.
- [ ] Step 5: commit.

### Task 4: Per-channel data paths, ledgers and the rank

Files:
- Modify: `tools/core/lib/channel.mjs` (add `channelPaths`), `tools/measure/measure.mjs:102,142`, `tools/measure/lib/rank.mjs` (ledgerRow adds `channel`; rankOf/rankTable filter), `tools/packaging/lib/*` where the ledger row is built
- Test: `tools/core/test/channel-paths.test.mjs`, extend `tools/measure/test/rank.test.mjs`

Interfaces, produced:
- `channelPaths(config, { exists = existsSync, isEmpty }): { ideas, brand, ledger, ranks, profile, scoutConfig, scoutData, legacy: string[] }`
  - new path when it exists and isn't empty; for `agent-devlog` only, else the legacy path when that exists (`~/Movies/yt/ideas`, `~/Movies/yt/brand`, `<outputBase>/packaging-ledger.jsonl`, `<outputBase>/measure-ranks.jsonl`, `scout/data/`); else the new path. `legacy` lists the keys that resolved to old paths.
- rows: `{ ..., channel: 'agent-devlog' }`; `rowChannel(row) => row.channel ?? 'agent-devlog'`.

- [ ] Step 1: failing tests:
  - fresh home: all paths are the new ones, `legacy` empty.
  - only the old ideas folder exists: `ideas` is the old one, `legacy` is `['ideas']`.
  - `prefers the old path when the new one is empty`: new ideas folder exists but empty, old one holds a file: the old one wins.
  - story never falls back to a legacy path.
  - rank: ledger text with two untagged rows, one `agent-devlog` row and one `story` row; `rankOf(agentDevlogRow, rows, rank)` uses 3 earlier rows, the story row's rank uses 0 and says "first video of this channel".
- [ ] Step 2: fail.
- [ ] Step 3: implement; measure and packaging read `channelPaths(config).ranks` / `.ledger`; every command that used a legacy path prints one line: `using the old <key> path <path>: run yt channel migrate agent-devlog to move it`.
- [ ] Step 4: `node --test tools/core/test tools/measure/test tools/packaging/test` pass.
- [ ] Step 5: commit.

### Task 5: `yt channel` command

Files:
- Create: `tools/channel/channel.mjs`, `tools/channel/lib/state.mjs`
- Modify: `tools/yt/lib/dispatch.mjs` (TOOLS.channel)
- Test: `tools/channel/test/channel.test.mjs`

Interfaces, produced:
- `channelState(id, { config, env, exists, keychain }): { id, name, signedIn: boolean, ownChannelIdSet: boolean, data: boolean, legacy: string[] }`
- CLI: `yt channel` prints the id and name for the current folder (default outside a video folder); `yt channel list` prints one line per channel: `<id>  <name>  signed in|not signed in  data|no data`; `yt channel path <key>` prints one absolute path, keys: `profile ideas brand ledger ranks rules scout-config scout-data`, unknown key exits 1 listing the keys.

- [ ] Step 1: failing tests (fake keychain, temp home): `list` shows story as `not signed in` and exits 0; `path profile` in a story video folder prints `.../channels/story/profile.md`; `path nope` exits 1.
- [ ] Step 2: fail. Step 3: implement. Step 4: pass. Step 5: commit.

### Task 6: Scout reads its channel

Files:
- Create: `scout/src/channel.ts`, `channels/<id>/scout/{channels,sources,idea,events}.yaml` (git mv the agent-devlog ones from `scout/config/`; story gets small placeholder files: empty watchlist, two placeholder searches marked "not decided", idea.yaml from Task 3, events.yaml empty list)
- Modify: `scout/src/config.ts:30-47,123,135`, `scout/src/idea/config.ts:33,47`, `scout/src/events/events.ts:31`, `scout/src/index.ts:238`, `scout/src/yt/discovery.ts:57`, `scout/src/db.ts:98`, `scout/src/idea/ledger.ts:26`, `scout/src/session/{scout,finder}.ts`, `scout/src/yt/oauth.ts:37`, `scout/justfile`, `.gitignore` (`channels/*/channel.env`)
- Test: `scout/src/channel.test.ts`

Interfaces, produced:
- `resolveChannel(argv: string[], env: Env, root = SCOUT_ROOT): { id: string; configDir: string; dataDir: string; envFile: string; argv: string[] }` (flag `--channel <id>` beats `YT_CHANNEL`, beats the default; strips the flag from argv; unknown id throws listing ids)
- `applyChannel(ch): void` (reads `channel.env` into process.env without overriding values already set, sets `DATA_DIR` to `ch.dataDir` unless DATA_DIR is set; called once at the top of index.ts before `readConfig`)
- dataDir: `scout/data/<id>/` when it holds scout.db, else for agent-devlog the legacy `scout/data/`.
- First output line of every recipe: `scout: channel <id>`.

- [ ] Step 1: failing tests: flag beats env (Review focus 5); the flag is stripped from argv; legacy dataDir for agent-devlog when `data/agent-devlog/scout.db` is missing; story never uses legacy; `loadSources()` with the story channel reads `channels/story/scout/sources.yaml`; oauth `keychainStore()` names come from the channel's config.json `keychain.scout`.
- [ ] Step 2: `cd scout && npx vitest run src/channel.test.ts` fails.
- [ ] Step 3: implement; default yaml paths become `join(ch.configDir, '<name>.yaml')`; justfile recipes pass `{{args}}` through unchanged so `--channel` reaches node; `yt scout` (dispatch scoutArgsError) accepts a leading `--channel <id>` pair.
- [ ] Step 4: `cd scout && npx vitest run` passes; `node --test tools/yt/test` passes.
- [ ] Step 5: commit.

### Task 7: Sign-in per channel and quota shares

Files:
- Modify: `tools/youtube/lib/client.mjs:8` (ACCOUNT becomes `accountFor(config)`; keep `export const ACCOUNT = 'agentdevlog'` as Agent Devlog's value for the tests), `tools/youtube/lib/login.mjs:91-97`, `scout/src/yt/oauth.ts`, `tools/doctor/lib/checks.mjs`
- Create: `docs/how-to/run-two-channels.md` (includes moving the Google app from Testing to In production; the quota numbers and how to change them)
- Test: `tools/youtube/test/login-channel.test.mjs`, extend `tools/doctor/test/`

Interfaces:
- `accountFor(config): string` (= `config.channel.keychain.youtube.account`)
- `checkTokenChannel({ fetch, accessToken, ownChannelId }): Promise<void>` (one `channels.list?part=id&mine=true` call, 1 unit through the quota ledger; throws `the login is for channel …<last4>, but this channel is …<last4>: sign in again and pick the right channel`)
- login refuses to start when `ownChannelId` is empty: `set OWN_CHANNEL_ID in channels/<id>/channel.env first`.
- doctor: `quota-shares` fails when sum of `channel.quota` over listChannels() + `youtube.reserve` > `youtube.projectQuota`; `channel-signin` warns per not-signed-in channel.

- [ ] Step 1: failing tests (fake fetch, fake keychain): mismatch refuses and the keychain write never happens (Review focus 4); match stores; empty OWN_CHANNEL_ID refuses before any fetch; doctor fails with shares 5000+3000+2000+1 over 10000 and passes at the real numbers; story not signed in is a warning.
- [ ] Step 2: fail. Step 3: implement. Step 4: `node --test tools/youtube/test tools/doctor/test` and `cd scout && npx vitest run src/yt` pass. Step 5: commit.

### Task 8: Instructions imports, `yt channel link`, doctor warning

Files:
- Modify: `tools/init/lib/scaffold.mjs:42`, `tools/init/init.mjs` (accept `--channel <id>`, write it into video.json when not the default), `tools/doctor/lib/checks.mjs`
- Create: `tools/channel/lib/link.mjs`
- Test: extend `tools/init/test/scaffold.test.mjs`, `tools/channel/test/link.test.mjs`

Interfaces:
- planScaffold content: `@<foundation>/AGENTS.md\n@<foundation>/channels/<id>/rules.md\n@AGENTS.md\n`
- `planLink(videoDirs: string[], { readFile }): { dir, file, add: string }[]` (only folders whose instructions file lacks the channel import; the import line goes right after the foundation AGENTS.md line)
- `yt channel link [--apply] <dirs...>`: without `--apply` prints the plan and exits 0; with it writes only those files.
- doctor `channel-rules-import`: warns when the folder's instructions file lacks `channels/<id>/rules.md` for its video.json channel.

- [ ] Step 1: failing tests: scaffold writes 3 imports in that order; a story init writes `"channel": "story"`; `planLink` skips a folder that has the import and doesn't touch other lines; doctor warns for a story video.json whose file imports only AGENTS.md (Review focus 1).
- [ ] Step 2: fail. Step 3: implement. Step 4: `node --test tools/init/test tools/channel/test tools/doctor/test` pass. Step 5: commit.

### Task 9: `yt channel migrate`

Files:
- Create: `tools/channel/lib/migrate.mjs`
- Test: `tools/channel/test/migrate.test.mjs`

Interfaces:
- `planMigration(id, { config, foundationRoot, home, stat }): { moves: { from, to, bytes }[], env: { from, to, keys: string[] } }` (the five moves in spec "Migration"; missing sources skipped; refuses when a destination already holds files)
- `applyMigration(plan, { now, copy, integrity, remove }): { backup: string, moved: number }`: backup to `~/Movies/yt/_backup/<YYYY-MM-DD-HHMM>/` first; copy; compare byte sizes and file counts; `PRAGMA integrity_check` on the copied scout.db must return `ok`; remove the old copy only after every check passes; on any failure, remove nothing and print what failed.
- The env move writes only `OWN_CHANNEL_ID` and `TELEGRAM_THREAD_ID` into `channel.env` and comments them out in scout/.env (`# moved to channels/agent-devlog/channel.env`), never deleting a line.

- [ ] Step 1: failing tests in a temp home with a real small SQLite file: dry run lists 5 moves with sizes and writes nothing; apply leaves a backup, the new files, no old files; a corrupt db copy (truncate the copy via injected `copy`) stops before any remove and old files are intact; a second apply refuses (destinations full).
- [ ] Step 2: fail. Step 3: implement (use `node:sqlite` if present in the repo's Node, else the scout's better-sqlite3 via a child `node` call; check `package.json` engines). Step 4: pass. Step 5: commit.

### Task 10: Commands, skills, templates and docs read the channel

Files (from the grep in the spec; rerun `git grep -n -e 'scout/config/channel.md' -e 'Movies/yt/ideas' -e 'Movies/yt/brand' -- commands skills templates hooks docs scout/docs tools` before starting):
- Modify: `commands/idea.md`, `templates/project/brief.md`, `docs/how-to/find-an-idea.md`, `scout/docs/how-to/run-the-scout.md`, `scout/docs/how-to/scout-in-a-session.md`, `scout/docs/explanation/what-viewers-respond-to.md`, `skills/story-principles/SKILL.md` (one line: its evidence comes from build videos and doesn't yet apply to the story channel), `tools/packaging/test/fold.test.mjs` (parity per channel: each `channels/<id>/scout/idea.yaml` genericWords vs that channel's merged config)
- Test: create `tools/yt/test/channel-paths-prose.test.mjs`: the grep above over those folders returns nothing outside `workspace/` and the migration code.

- [ ] Step 1: failing prose test and parity test. Step 2: fail. Step 3: replace each path with the `yt channel path <key>` call or wording. Step 4: pass. Step 5: commit.

### Task 11: Testing and evaluation

This task proves the anti-goals on real-shaped data. No code ships from it except tests and one script; the lead runs the parts marked "lead".

Files:
- Create: `tools/channel/test/parity.test.mjs`, `tools/channel/test/story-e2e.test.mjs`, `scripts/channel-rehearsal.sh`

- [ ] Step 1: parity test. For every video.json under `tools/*/test/fixtures/` (never the real video folders or sample/), `loadConfig` on `main` (run `git show main:config/defaults.json` into a temp foundation) and on the branch give deep-equal config, minus the new `channel` and `youtube.projectQuota/reserve` keys. This is the "Agent Devlog behaves the same" proof.
- [ ] Step 2: story end to end (hermetic home): `yt init --channel story` a fixture slug; its instructions file has the story rules import; `yt build` checks on a story-shaped cut (narration over designed shots, no artifact beats) give zero build-only findings; `yt channel path ideas` points under `channels/story`; `yt measure` writes its row into the story ranks file only.
- [ ] Step 3: `scripts/channel-rehearsal.sh <scratch-dir>`: copies the real `scout/data/`, `~/Movies/yt/ideas`, `~/Movies/yt/brand` and the ranks file into a scratch home (read-only on the originals), runs `yt channel migrate agent-devlog` dry run then `--apply` there with `HOME` pointed at the scratch home, and prints: file counts and bytes before and after, `PRAGMA integrity_check`, and row counts of every scout.db table before and after. Exit 1 on any difference. (lead: run it under `taskpolicy -c background`; the report goes to the owner before the real migration.)
- [ ] Step 4: ep1 regression (lead): rerun the cut checks on the ep1 scratch copy (`.../scratchpad/ep1-check/`) with the branch's tools and diff `findings.json` against the one saved on 2026-11-18. Expected: identical.
- [ ] Step 5: scout regression (lead): `scout idea-score --dry-run` style read-only run (or the recipe's own dry run) for `agent-devlog` against the rehearsal copy, compare to the same run on main. Expected: same scores.
- [ ] Step 6: full suite once: `YT_TEST_JOBS=4 taskpolicy -c background npm test` and `cd scout && taskpolicy -c background npx vitest run`. Expected: 0 fail (the hooks guard "under 150 ms" timing test may flake under load; rerun it alone).
- [ ] Step 7: evaluation by cold reviewers (lead, after all tasks):
  - one fresh reviewer on the most capable model reads the whole branch diff against the spec's anti-goals, without the plan's reasoning;
  - one fresh agent gets only the story channel's three-import instructions set and a story idea, and is asked to plan the first 30 seconds; the lead checks it asks for no screen recording, no build on screen, no artifact by 0:20. Any build rule it follows is a leak back into the rules split.
- [ ] Step 8: commit the tests and script.

## After the build (lead, owner gates)

1. Show the owner the rehearsal report and the dry run on real data.
2. Merge feature/channel-profiles to main (pre-approved). Push only with a yes. Link and migrate both take their folders from the checkout they run in, so they run from main, after the merge, never from the worktree.
3. From main, right after the merge: show the `yt channel link` plan for existing video folders, apply only with their yes (existing Agent Devlog folders lack the moved rules until then).
4. From main: `yt channel migrate agent-devlog` dry run, then `--apply` only with the owner's yes. Until then the legacy paths cover Agent Devlog.
