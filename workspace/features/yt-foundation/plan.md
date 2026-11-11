# yt foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the foundation repo that every video folder loads live: the `yt` CLI, the `/yt:*` skills, the guard hooks, the config schema and the scaffolder, then port the episode 1 pipeline onto it phase by phase.

**Architecture:** This repo is a plugin-shaped directory with neutral folder names (`bin/`, `tools/`, `skills/`, `agents/`, `hooks/`). `install` generates the untracked runtime files (plugin manifest named `yt`, hook wiring) and a shell-profile block that loads the repo in every session. Each video folder has a `video.json` that the tools and hooks find by walking up from the current folder.

**Tech Stack:** Node 22 ESM (no build step), `node:test`, ajv for JSON Schema, macOS `security`, `sqlite3`, `osascript`, ffmpeg. Later phases: Remotion (pinned), whisper.cpp, OBS websocket v5, asciinema.

**Spec:** `workspace/features/yt-foundation/spec.md`

This plan covers phase 0 (spike) and phase 1 (skeleton) task by task. Phases 2 to 7 are outlined at the end and get their own task-level sections in this file, revised in place, when the phase before them lands, because they port code whose shape depends on the phase 1 interfaces and the spike results.

## Global Constraints

- Never write the agent vendor's word (any casing) or its instructions filename in any committed file, path, identifier, comment or commit message. In this plan `<rt>` means that word in lowercase and `<RT>` in uppercase. Code that needs it (manifest folder `.<rt>-plugin/`, instructions file `<RT>.md`, env var `<RT>_CODE_PLUGIN_DIRS`) builds it at run time from parts, in one place: `runtimeName()` in `tools/core/lib/foundation.mjs`. `yt doctor` greps the repo to prove the word never appears.
- No em-dashes, stock phrases or bold mini-headers in docs, skill text, commit messages or any outward text.
- Secrets only in the macOS Keychain. Never in files, flags, argv, env defaults or logs. Error messages name the service and account, never the value.
- Every subprocess call uses `execFile`/`spawn` with an argument array. No shell strings (paths contain spaces: OBS writes `2026-11-08 18-17-00.mp4`, Resolve lives in `/Applications/DaVinci Resolve.app`).
- Node >= 22.12. One runtime dependency in phase 1: `ajv`, pinned to an exact version (`npm view ajv version` at install time, written without `^`).
- Tests: `npm test` runs `node --test 'tools/**/test/*.test.mjs' 'hooks/test/*.test.mjs'`. Pure functions in `lib/`, I/O in entry files, same as nes-rebuild.
- Never read `~/Desktop/web/youtube/nes-rebuild/research/`. Never copy names, quotes or cartridge-specific content from `nes-rebuild/video/`.
- The scout (now `scout/` in this repo) never runs its scheduler, digest or anything that sends messages. Its database is opened with `sqlite3 -cmd 'PRAGMA query_only=ON'` (a `-readonly` open fails on the WAL file once its side files are gone).
- Commits: the owner pre-approved every commit in this repo on 2026-11-09. Commit finished, tested work and report the ids. Pushes, merges and history rewrites still need a yes each time. Never push.
- Resolve: do not upgrade past 20.x. The doctor warns when the installed major version is above `resolve.maxTestedMajor` (20).

## Review Focus

1. A session in a folder that is not a video folder and not this repo: every hook exits 0 with no output, in under 150 ms. Tests in Task 6.
2. A broken or partial `video.json` (bad JSON, missing `slug`, wrong type): tools print the file path, the JSON pointer and the problem, then exit 1. Hooks fall back to `config/defaults.json` so the guards still apply, and add a one-line warning. Tests in Tasks 3 and 6.
3. `yt init` in a folder that already has some of the files: nothing is overwritten, the command lists every conflict and exits 1. Tests in Task 8.
4. Running `./install` twice: the shell-profile block appears once, generated files are rewritten in place, nothing else in the profile changes. Tests in Task 7.
5. A pitch id that is missing, ambiguous as a prefix, or a scout database that does not exist: the error names the id or the database path and suggests `just pack` in the scout. Tests in Task 8.

---

## Phase 0: Spike

### Task 0: Prove the runtime assumptions

Nothing here is kept as product code. Work in an untracked `spike/` folder (add it to `.gitignore`). Each check ends with a written result.

**Files:**
- Create: `spike/` (untracked)
- Create: `docs/decisions/0002-runtime-spike-results.md`

- [ ] **Step 1: Minimal plugin without a committed manifest.** In `spike/plugin/` make `skills/ping/SKILL.md` (frontmatter `name: ping`, `description: spike ping`, body "Reply with PING-OK.") and a generated untracked manifest `.<rt>-plugin/plugin.json` with `{"name":"yt","version":"0.0.0"}`. Start a headless session with the plugin-dir env var pointing at `spike/plugin` and ask it to list available commands. Expected: `/yt:ping` exists. Then delete the manifest and repeat. Record which name the commands get without it.
- [ ] **Step 2: Hook deny in the owner's permission modes.** Add `hooks/hooks.json` (untracked) with a PreToolUse Bash hook that denies any command containing `spike-blocked`. Ask a headless session to run `echo spike-blocked`, once in default mode and once in bypass mode. Expected: denied both times. Check the current hook output format in the runtime's hooks docs first (context7 or the docs site) and record the exact JSON used.
- [ ] **Step 3: PATH inside hooks.** Put a script `yt-spike-path` in a folder that is on PATH only through the shell profile. Have the hook call it by bare name. Record whether it resolves; if not, record that hook commands must use absolute paths.
- [ ] **Step 4: Instructions import from outside the folder.** In a temp video folder write `<RT>.md` containing `@<abs path>/spike/AGENTS.md`, where that file says "When asked for the sentinel, reply SENTINEL-42". Ask a headless session for the sentinel. Record whether it answers and whether an approval prompt appeared.
- [ ] **Step 5: Resolve 20.2.2 menu import.** Copy `nes-rebuild/tools/roughcut/resolve/nes_rebuild_import.lua` into `spike/` as `yt_import.lua`, change only its paths to a spike folder under `~/Movies/yt/spike/`, hand-write a 2-clip FCPXML from two 3-second ffmpeg test clips (`testsrc2`, `sine`), install it into Resolve's script folder, click the menu item with osascript as nes-rebuild's `resolve.mjs` does, and read the report. Tell the owner first that Resolve will open a spike project. Expected: `items=2 offline=0 markers=2 of 2`.
- [ ] **Step 6: Write the results.** `docs/decisions/0002-runtime-spike-results.md` in MADR format: one section per check with the result, the exact config that worked, and what changes in this plan if a check failed (the prefix falls back to `yt-<stage>` skill names; hooks use absolute paths; manual Resolve import becomes the default). Update Tasks 6 to 9 below if any result changes them.
- [ ] **Step 7: Commit after the owner's yes.**

```bash
git add .gitignore docs/decisions/0002-runtime-spike-results.md
git commit -m "Record runtime spike results"
```

---

## Phase 1: Skeleton

### Task 1: Repo base and the `yt` dispatcher

**Files:**
- Create: `package.json`, `bin/yt`, `tools/yt/yt.mjs`, `tools/yt/lib/dispatch.mjs`, `tools/yt/test/dispatch.test.mjs`
- Modify: `.gitignore` (add `spike/`, `hooks/hooks.json`, the generated manifest folder pattern written as `.*-plugin/`)

**Interfaces:**
- Produces: `TOOLS: Record<string, string>` (subcommand to entry file, relative to `tools/`), `resolveTool(name: string): {entry: string} | {error: string}`, and the shell entry `yt <tool> [args...]`. Later tasks add entries to `TOOLS`.

- [ ] **Step 1: Write the failing tests**

```js
test('resolveTool finds a registered tool', () => {
  assert.deepEqual(resolveTool('doctor'), { entry: 'doctor/doctor.mjs' })
})
test('resolveTool rejects an unknown tool with the list', () => {
  const r = resolveTool('nope')
  assert.match(r.error, /unknown tool "nope"/)
  assert.match(r.error, /doctor/)
})
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL, `resolveTool` not defined.
- [ ] **Step 3: Implement.** `TOOLS = { doctor: 'doctor/doctor.mjs', init: 'init/init.mjs', pitch: 'init/pitch.mjs' }`. `yt.mjs` spawns `node <entry> ...args` with inherited stdio and passes the exit code through; `yt` and `yt help` print one line per tool; unknown tool exits 2. `bin/yt` is a 3-line sh shim like `nes-rebuild/tools/bin/roughcut`. `package.json`: `"type": "module"`, `"private": true`, `"engines": {"node": ">=22.12"}`, the test script from Global Constraints, `ajv` pinned.
- [ ] **Step 4: Run** `npm test`. Expected: PASS. Also `bin/yt help` lists doctor, init, pitch.
- [ ] **Step 5: Show the owner the commit (message "Add the yt command entry") and commit after the yes.**

### Task 2: Foundation paths and the runtime name

**Files:**
- Create: `tools/core/lib/foundation.mjs`, `tools/core/test/foundation.test.mjs`

**Interfaces:**
- Produces: `FOUNDATION_ROOT: string` (absolute, from `import.meta.url`), `runtimeName(): string` (lowercase, assembled from parts), `rtPaths(): { manifestDirName: string, instructionsFileName: string, pluginDirsEnv: string }`.

- [ ] **Step 1: Write the failing tests**

```js
test('rtPaths derives every runtime name from runtimeName', () => {
  const rt = runtimeName()
  const p = rtPaths()
  assert.equal(p.manifestDirName, `.${rt}-plugin`)
  assert.equal(p.instructionsFileName, `${rt.toUpperCase()}.md`)
  assert.equal(p.pluginDirsEnv, `${rt.toUpperCase()}_CODE_PLUGIN_DIRS`)
})
test('FOUNDATION_ROOT contains package.json', () => {
  assert.ok(existsSync(join(FOUNDATION_ROOT, 'package.json')))
})
test('the runtime word is not written literally in this repo', () => {
  // git grep for runtimeName() with -i must return no matches
})
```

The third test runs `git grep -i -n <runtimeName()>` over tracked files and asserts empty output; it is the same check `yt doctor` runs.

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** in `foundation.mjs`. `runtimeName()` joins character parts; the module comment says why without naming it.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit after the owner's yes** ("Add foundation paths").

### Task 3: Config: defaults, schema, root finder, loader

**Files:**
- Create: `config/defaults.json`, `schema/video.schema.json`, `tools/core/lib/project.mjs`, `tools/core/lib/validate.mjs`, `tools/core/test/project.test.mjs`, `tools/core/test/fixtures/` (good and broken `video.json` files)

**Interfaces:**
- Consumes: `FOUNDATION_ROOT`.
- Produces:
  - `findProjectRoot(startDir: string): string | null` walks up to `/` looking for `video.json`.
  - `resolveProjectRoot({ cwd: string, env: object }): string | null` uses `env.YT_PROJECT` when set (error if it has no `video.json`), else `findProjectRoot(cwd)`.
  - `loadConfig(root: string | null): { config: object, errors: string[] }`. With `root` null returns defaults only. Deep-merges `config/defaults.json` with `video.json` (objects merge, arrays and scalars replace), expands `~`, sets `paths.output` to `<paths.outputBase>/<slug>` when absent.
  - `validate(schemaName: 'video', obj: object): string[]`, messages shaped `video.json: /recording/fps must be integer`.
  - `expandHome(p: string, home?: string): string`.

`config/defaults.json` holds only what phase 1 reads:

```json
{
  "paths": { "outputBase": "~/Movies/yt", "raw": ["raw", "casts"] },
  "scout": { "root": "~/Desktop/web/youtube/brainstorm", "db": "data/scout.db", "fixture": null },
  "guard": {
    "denyCommands": ["googleapis\\.com/upload/youtube", "\\byoutube\\b.*\\bupload\\b", "\\bbutler\\s+push\\b"],
    "askCommands": ["^\\s*git\\s+push\\b"],
    "heavyCommands": ["\\bffmpeg\\b", "\\byt\\s+build\\b", "\\bremotion\\s+render\\b", "\\bwhisper-cli\\b"]
  },
  "resolve": { "maxTestedMajor": 20 },
  "doctor": { "binaries": ["ffmpeg", "ffprobe", "yt-dlp", "whisper-cli", "asciinema", "just", "sqlite3"] }
}
```

`video.schema.json` requires `slug` (pattern `^[a-z0-9][a-z0-9-]*$`), `title` (string), `pitch` (object with string `id`). Optional: `paths`, `disclosure` (`spoken`, `description` strings), `story` (`artifact`, `use`, `claim` strings), `scout`, `guard`. `additionalProperties: true` at the top level for now, since later phases add sections.

- [ ] **Step 1: Write the failing tests**

```js
test('findProjectRoot walks up to video.json', ...)          // tmp/a/b/c with video.json in tmp/a -> tmp/a
test('findProjectRoot returns null with no video.json', ...)
test('YT_PROJECT wins over cwd', ...)
test('YT_PROJECT without video.json is an error naming the path', ...)
test('loadConfig merges objects and replaces arrays', ...)   // video.json paths.raw ["x"] -> ["x"]; scout.root kept from defaults
test('loadConfig fills paths.output from slug', ...)          // -> <home>/Movies/yt/my-video
test('broken JSON reports file and position', ...)            // errors[0] matches /video\.json/ and /position|line/
test('missing slug reports the pointer', ...)                 // errors include "video.json: must have required property 'slug'"
test('defaults alone validate as a config base', ...)
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** `project.mjs` and `validate.mjs` (ajv with `allErrors: true`, messages built from `instancePath` and `message`).
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit after the owner's yes** ("Add project config loader and schema").

### Task 4: Keychain and outward-text rules

**Files:**
- Create: `tools/core/lib/keychain.mjs`, `tools/core/lib/text-rules.mjs`, `tools/core/test/keychain.test.mjs`, `tools/core/test/text-rules.test.mjs`

**Interfaces:**
- Produces:
  - `keychainSecret({ service: string, account: string }, exec = execFileSync): string`. Runs `security find-generic-password -s <service> -a <account> -w`. On failure throws `Error('no secret in the Keychain for service <service>, account <account>')`.
  - `findBannedWord(text: string): Array<{ line: number, col: number }>`, case-insensitive match of `runtimeName()`.
  - `findEmDashes(text: string): Array<{ line: number, col: number }>`.

- [ ] **Step 1: Write the failing tests**

```js
test('keychainSecret passes service and account as args', ...)  // fake exec records argv; no shell
test('keychainSecret error names service and account, not a value', ...)
test('findBannedWord finds any casing with line and col', ...)  // build the probe from runtimeName() in mixed case
test('findEmDashes finds U+2014 only', ...)                     // en dash and hyphen are not reported
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit after the owner's yes** ("Add keychain helper and text rules").

### Task 5: Pitch lookup from the scout

**Files:**
- Create: `tools/init/lib/pitch.mjs`, `tools/init/pitch.mjs`, `tools/init/test/pitch.test.mjs`, `tools/init/test/fixtures/pitch.json`

**Interfaces:**
- Consumes: `loadConfig` (for `scout.*`).
- Produces: `findPitch(idOrPrefix: string, { dbPath: string, fixturePath?: string|null, exec? }): Pitch` and the CLI `yt pitch <id-or-prefix>` that prints the pitch as JSON. `Pitch = { id, title, build, whyNow, axes, evidence, packaging, short, risk, effortDays, scores }` where the scout's JSON text columns (`axes`, `evidence`, `packaging`, `scores`) are parsed.

Lookup: when `fixturePath` is set, read that JSON file (an array of rows in the scout's column names) instead of the database. Otherwise run `sqlite3 -readonly -json <dbPath> "select * from pitches where id like ?"` with the prefix bound safely (pass the prefix through `.parameter set` or escape `'` by doubling; never interpolate unescaped). A prefix must be at least 6 characters.

- [ ] **Step 1: Write the failing tests** (all against the fixture or a fake exec, never the real database)

```js
test('finds a pitch by full id', ...)
test('finds a pitch by a unique 6+ char prefix', ...)
test('ambiguous prefix lists the matching ids', ...)
test('short prefix is rejected', ...)              // "abc" -> /at least 6/
test('missing database names the path and suggests just pack', ...)
test('packaging and evidence are parsed from JSON text', ...)
test('a quote in the prefix cannot break the query', ...)  // fake exec sees the escaped value
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** The fixture is a made-up neutral pitch (a tiny command-line tool built by an agent), in the scout's column format.
- [ ] **Step 4: Run** `npm test`. Expected: PASS. Then `bin/yt pitch <a real id prefix>` prints a real pitch from the scout database.
- [ ] **Step 5: Commit after the owner's yes** ("Read pitches from the scout").

### Task 6: Guard hooks

**Files:**
- Create: `hooks/guard.mjs`, `hooks/lib/decide.mjs`, `hooks/lib/context.mjs`, `hooks/test/decide.test.mjs`, `hooks/test/guard.test.mjs`

**Interfaces:**
- Consumes: `resolveProjectRoot`, `loadConfig`, `FOUNDATION_ROOT`, `findBannedWord`, `findEmDashes`.
- Produces:
  - CLI: `node hooks/guard.mjs <pre-bash|pre-write|session-start>` reads the hook JSON from stdin and writes the runtime's decision JSON to stdout (format from the spike, Task 0 step 2).
  - `buildContext({ cwd: string, env: object }): Context | null`. Returns null outside a video folder and outside this repo. `Context = { kind: 'video' | 'foundation', root, config, configErrors: string[], recording: boolean }`. `recording` is true when `<paths.output>/state/recording.json` exists (written by `yt rec` in phase 4).
  - `decidePreBash(command: string, ctx: Context, staged?: { diff: string, message: string }): { decision: 'allow' | 'ask' | 'deny', reason?: string }`.
  - `decidePreWrite(filePath: string, ctx: Context): { decision, reason? }`.
  - `sessionStartSummary(ctx: Context): string`.

Rules (video folders; in the foundation repo only the commit rule applies):
- `guard.denyCommands` match: deny, reason "uploads and publishing are the owner's job".
- `guard.askCommands` match: ask.
- `ctx.recording` and `guard.heavyCommands` match: deny, reason "OBS is recording; heavy jobs make it stutter".
- `rm`, `mv`, `>` or `truncate` whose target resolves inside any `paths.raw` folder (each entry resolved relative to the video folder unless absolute; defaults `raw/` and `casts/`): deny.
- `git commit`: read `git diff --cached` in `cwd` and the `-m` message; any `findBannedWord` hit: deny with file and line; any `findEmDashes` hit in the message or in added lines of `.md` files: deny with file and line.
- Write/Edit/MultiEdit into a raw or casts folder: deny.
- Config errors: apply defaults, add the first error as a warning line.
- Session start (video folders only): slug, title, pitch id, and the open items from `scratchpad.md` (lines starting `- [ ]`). Later phases add the stage and the newest timeline.

- [ ] **Step 1: Write the failing tests**

```js
test('outside any video folder buildContext is null and guard prints nothing', ...)  // spawn guard.mjs with cwd=tmp, assert stdout === '' and exit 0
test('guard answers in under 150 ms outside video folders', ...)
test('upload command is denied in a video folder', ...)          // "curl -T v.mp4 https://www.googleapis.com/upload/youtube/v3/videos"
test('git push asks', ...)
test('ffmpeg is denied only while recording', ...)
test('rm inside raw is denied, rm elsewhere is allowed', ...)
test('a path with spaces inside raw is still caught', ...)       // rm "raw/2026-11-08 18-17-00.mp4"
test('commit with the runtime word in the diff is denied with file:line', ...)
test('commit message with an em-dash is denied', ...)
test('commit rule also runs in the foundation repo', ...)
test('broken video.json falls back to defaults and warns', ...)
test('session start lists open scratchpad items', ...)
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Command parsing is regex over the raw command string plus a light split on `&&`, `;` and `|` so each part is checked; quoted paths are unquoted before resolving.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit after the owner's yes** ("Add guard hooks").

### Task 7: `install`

**Files:**
- Create: `install` (sh shim), `tools/install/install.mjs`, `tools/install/lib/render.mjs`, `tools/install/test/render.test.mjs`

**Interfaces:**
- Consumes: `FOUNDATION_ROOT`, `rtPaths`.
- Produces:
  - `renderManifest(pkg: { version: string }): string` gives `{"name":"yt","version":<pkg.version>,"description":"Video production foundation"}`.
  - `renderHooks({ nodePath: string, guardPath: string }): string`: PreToolUse with matcher `Bash` to `pre-bash`, matcher `Write|Edit|MultiEdit` to `pre-write`, SessionStart to `session-start`, all with absolute paths (adjust to the spike's findings).
  - `profileBlock({ repoRoot: string, pluginDirsEnv: string }): string` between the markers `# >>> yt foundation >>>` and `# <<< yt foundation <<<`. It adds `<repoRoot>/bin` to PATH, exports the plugin-dir variable as the repo root, and appends history-ignore patterns for `yt marker*` and `yt * approve*` (zsh `HISTORY_IGNORE`).
  - `applyProfileBlock(existing: string, block: string): string` replaces an existing marked block or appends one.

`install.mjs` order: check Node version; `npm ci`; write the manifest into `<repo>/<manifestDirName>/plugin.json`; write `hooks/hooks.json`; show the profile block and the target file (`~/.zshrc`), ask y/N, apply on yes; run `yt doctor`. Later phases register more steps (OCR helper, Resolve script) in a `STEPS` array in `install.mjs`.

- [ ] **Step 1: Write the failing tests**

```js
test('manifest names the plugin yt', ...)
test('hooks file uses absolute paths and the three events', ...)
test('applyProfileBlock appends once', ...)
test('applyProfileBlock replaces an old block and keeps other lines', ...)
test('a second apply changes nothing', ...)
test('profile block quotes a repo path with spaces', ...)
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS. Then run `./install` for real, answer y, open a new shell: `which yt` points into `bin/`, and `git status` shows no new tracked files (manifest and hooks file are ignored).
- [ ] **Step 5: Commit after the owner's yes** ("Add install").

### Task 8: `yt init` and the project template

**Files:**
- Create: `tools/init/init.mjs`, `tools/init/lib/scaffold.mjs`, `tools/init/test/scaffold.test.mjs`, `templates/project/AGENTS.md`, `templates/project/scratchpad.md`, `templates/project/brief.md`, `templates/project/cut.json`, `templates/project/motion.json`, `templates/project/gitignore`

**Interfaces:**
- Consumes: `findPitch`, `loadConfig`, `FOUNDATION_ROOT`, `rtPaths`.
- Produces:
  - `slugify(title: string): string`.
  - `planScaffold({ dir, slug, pitch, foundationRoot, instructionsFileName, outputBase }): { files: Array<{ path: string, content: string }>, dirs: string[] }`.
  - `conflicts(plan, exists: (p: string) => boolean): string[]`.
  - CLI: `yt init --pitch <id-or-prefix> [--slug <slug>] [--dir <dir>] [--no-git] [--fixture <pitch.json>]`.

Scaffold writes: `video.json` (`slug`, `title` from the pitch, `pitch: { id }`, `disclosure` with the default lines below), `AGENTS.md` (topic, pitch title, why now, packaging from the pitch, then empty "Owner notes" and "Decisions" sections), `scratchpad.md` (header with the column order: time, recording offset, what, fix, edit note; plus a "Decisions" list that the coverage check reads in phase 3), `brief.md` (the one-screen brief headings from the spec), empty `cut.json` and `motion.json` that validate as empty lists, `.gitignore` from `templates/project/gitignore` (`moments/`, `raw/`, `casts/`, `.local/`), the folders `hook/ moments/ packaging/ measure/`, and the untracked `<RT>.md` with exactly two lines: `@<foundationRoot>/AGENTS.md` and `@AGENTS.md`. Creates `<outputBase>/<slug>/` with `state/`. Runs `git init` unless `--no-git` or already a repo. Never overwrites: any conflict exits 1 with the list.

Default disclosure, marked in the template as "the owner approves this per video":
- spoken: `AI agents did the building and helped draft this script. The calls and the voice are mine.`
- description: `Made with AI agents, which built the project and helped draft the script. Every event shown is real footage or a real log. The voice and the decisions are mine.`

- [ ] **Step 1: Write the failing tests**

```js
test('slugify makes a lowercase dash slug', ...)              // "Agent Builds a CLI, Fast!" -> "agent-builds-a-cli-fast"
test('plan writes video.json that validates', ...)
test('instructions file imports foundation AGENTS.md then the local one', ...)
test('conflicts lists every existing file', ...)
test('init exits 1 and writes nothing when video.json exists', ...)
test('init with --fixture works with no scout database', ...)
test('init creates the output folder with state/', ...)       // outputBase pointed at a tmp dir
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit after the owner's yes** ("Add yt init and the project template").

### Task 9: `yt doctor`

**Files:**
- Create: `tools/doctor/doctor.mjs`, `tools/doctor/lib/checks.mjs`, `tools/doctor/test/checks.test.mjs`

**Interfaces:**
- Consumes: `resolveProjectRoot`, `loadConfig`, `rtPaths`, `runtimeName`, `FOUNDATION_ROOT`, `keychainSecret` (existence only, value discarded).
- Produces: `Check = { name: string, level: 'ok' | 'warn' | 'fail', detail: string, fix?: string }` and these pure checks, plus `runChecks(ctx): Promise<Check[]>` and the CLI (one line per check, exit 1 on any fail):
  - `checkNode(version: string): Check` (fail below 22.12)
  - `checkBinaries(list: string[], which: (b) => string | null): Check[]`
  - `checkPluginEnv(env: object, varName: string, repoRoot: string): Check`
  - `checkGenerated(repoRoot: string, exists): Check[]` (manifest and hooks file present)
  - `checkResolve(version: string | null, maxTestedMajor: number): Check` (warn above the max, warn when not installed, read from the app's `Info.plist` with `defaults read`)
  - `checkAccessibility(run): Check` (warn; osascript asks System Events for the first process name, error -1719 or -25211 means no permission)
  - `findParentInstructionFiles(dir: string, name: string, exists): string[]` and its check (fail when any is found above a video folder)
  - `checkBannedWord(repoDirs: string[], gitGrep): Check` (foundation repo and, inside a video folder, the video repo)
  - Inside a video folder: config validates.

Later phases add their checks (OBS reachable, OBS Keychain entry, whisper model, OCR helper, Remotion version).

- [ ] **Step 1: Write the failing tests**, one per check function, with fake `which`, `exists`, `run` and `gitGrep`. Include: Resolve `21.1.0` with max 20 warns and says "menu import untested"; a parent folder with `<RT>.md` fails and names the path; the banned-word check fails with file and line.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS. Then `bin/yt doctor` in this repo prints all ok or warns with fixes.
- [ ] **Step 5: Commit after the owner's yes** ("Add yt doctor").

### Task 10: Foundation `AGENTS.md`, the `/yt:start` skill, docs and the sample project

**Files:**
- Create: `AGENTS.md`, `skills/start/SKILL.md`, `docs/explanation/foundation.md`, `docs/how-to/start-a-video.md`, `docs/decisions/0001-foundation-shape.md`, `sample/video.json`, `sample/AGENTS.md`, `sample/scratchpad.md`, `sample/fixtures/pitch.json`, `README.md`

**Interfaces:**
- Consumes: `yt init`, `yt doctor`.

`AGENTS.md` (under 200 lines, neutral, no vendor word): the guardrails from `handoff/PROMPT.md` section 4 and the working preferences from section 5, rewritten as plain rules: never invent; feelings only from the record; disclosure spoken before the close and in the description, never the model name; privacy (no face, country, employer, money; secrets in the Keychain; no keys on screen); nothing public without the owner; recording rules; no on-screen label chips; no music bed unless asked; outward text rules; category-general rules; give timeline times, never source times; say plainly whether the newest cut is in Resolve and name the timeline; owner gates list; the hook rule (test it before building edits; a method question is context, not a stake). Each rule that a check enforces names the check (`yt build` step or hook).

`skills/start/SKILL.md` frontmatter: `name: start`, a description saying it scaffolds a new video folder from a scout pitch, `disable-model-invocation: true`. Body: ask for the pitch id (or a fixture path); run `yt pitch <id>` and show the title to confirm; run `yt init --pitch <id>`; run `yt doctor`; report what was written and anything doctor flagged, in under 10 lines.

`sample/` is the neutral sample project made with `yt init --fixture sample/fixtures/pitch.json --no-git --dir sample`; its untracked `<RT>.md` stays ignored. Later phases add its footage and cut list.

`0001-foundation-shape.md` in MADR format: context, the three options from the spec, the decision (live plugin directory from the shell profile, `yt` prefix, separate video folders), consequences (skills visible in every session, generated untracked runtime files).

- [ ] **Step 1: Write the docs and the skill.** Run the text checks over them: `node -e` calling `findBannedWord` and `findEmDashes` on every new file returns nothing.
- [ ] **Step 2: Build the sample** with the command above. Expected: `sample/video.json` validates; `bin/yt doctor` run inside `sample/` passes the config check.
- [ ] **Step 3: End-to-end check by the owner.** In a new shell: make an empty folder, open a session there, type `/yt:start`, give the fixture path. Expected: the folder has the files from Task 8, the doctor report shows, and the session start hook lists the slug in the next session. Then run `echo test > raw/x` inside that folder from the session. Expected: denied.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit after the owner's yes** ("Add foundation rules, /yt:start, docs and the sample project").

Phase 1 is done when the owner can run `./install`, open any new folder, type `/yt:start`, and get a scaffolded video folder whose guards work.

---

## Phase 2: Hook stage

Goal: `/yt:hook` on the sample project gives scored hook candidates across five angle families and a bakeoff report, and after recording it drops candidates whose facts did not happen.

How the work splits: the agent writes the sentences, titles and first-20-seconds drafts into `hook/candidates.json`, because a script cannot write them. The CLI does what a script can decide: validate the file, check every fact points at something real, score from the lift table and the three-signal check, flag method questions and AI-as-headline openers, rank, write the report and the bakeoff brief, record the owner's pick, and in check mode drop candidates whose planned facts did not become moment ids (owner's call 2026-11-09: evidence and outlier facts are existing records and only have to still resolve).

Phase 2 Review Focus (each has a test in the owning task):
1. A fact whose ref points at nothing (a typo in an outlier id, a pitch evidence ref the pitch does not have): `yt hook score` names the candidate, the fact and the ref, and exits 1. Never scores it. Task 13.
2. A family with no candidate and no `skipped` reason: exit 1 naming the family. Task 13.
3. The picked candidate dropped in check mode: exit 1 and the reply says which facts did not map. Task 14.
4. `moments/` is untracked because it quotes transcripts: `hook/check.md` (tracked) lists moment ids and the candidate's own fact text, never moment text. Task 14.
5. `yt outliers search` run by the scout's `find-outliers` with the scout's config shape (`perQuery, channelSample, minViews, minDurationSec, top, out: '.', queries`) writes `outliers.json` next to the config. Task 11.

### Task 11: `yt outliers` (port)

**Files:**
- Create: `tools/outliers/outliers.mjs`, `tools/outliers/lib/score.mjs` (copied from nes-rebuild `tools/outliers/`), `tools/outliers/lib/render.mjs`
- Create: `tools/outliers/test/score.test.mjs` (copied), `tools/outliers/test/search.test.mjs`, `tools/outliers/test/fixtures/fake-yt-dlp.mjs`
- Modify: `tools/yt/lib/dispatch.mjs` (add `outliers`), `config/defaults.json` (add `outliers`), `docs/how-to/find-outlier-videos.md` (new, written for this repo)

**Interfaces:**
- Produces: `yt outliers search <config.json>` writes `<out>/outliers.json` (ranked array, same fields as nes-rebuild: `id, title, channel, channel_id, view_count, duration, queries, channelMedian, score, rank, followers, upload_date`), `<out>/outliers.md`, and unless `thumbs: false`, `<out>/thumbs/` and `<out>/sheet.png`. `yt outliers early <out dir> <channel url>... [--first N]` unchanged.
- Produces: config `outliers: { perQuery: 20, channelSample: 30, skipNewest: 5, minViews: 20000, minDurationSec: 180, maxFollowers: 5000000, top: 40, thumbs: true }`; values in the search config file win over these.
- Produces: a search config may carry `"fixture": "<path to an outliers.json>"`. Then no yt-dlp call happens: the rows are read from the fixture, re-ranked by score, cut to `top`, and written out as above (no thumbnails).
- Produces: the yt-dlp binary is `process.env.YT_DLP ?? 'yt-dlp'`, so tests can point at a fake.

- [ ] **Step 1: Copy `lib/score.mjs` and `test/score.test.mjs`, run them.** Expected: PASS (it is a port; the copy is proven by its own tests). Change only the header comment if it names the old repo.
- [ ] **Step 2: Write `search.test.mjs`.** Tests:
  - `search with a fixture writes outliers.json and outliers.md without yt-dlp`: `YT_DLP=/nonexistent`, config `{queries:['q'], fixture, out:'.'}`; exit 0; `outliers.json` length equals `min(top, rows)`; ranks 1..n in score order.
  - `search runs yt-dlp through YT_DLP and ranks by channel median`: the fake prints canned JSON for `ytsearchN:` and `/videos` URLs; `thumbs:false`; the top row's `score` equals its views over the fake channel's median.
  - `the scout's config shape works`: the exact object from `scout/src/session/finder.ts` `CONFIG` plus `queries`; exit 0 and `outliers.json` sits next to the config file.
  - `a config without queries exits 1 and says so`: stderr matches `/"queries" list/`.
  - `yt outliers with no subcommand prints usage and exits 2`.
- [ ] **Step 3: Run them.** Expected: FAIL (no `tools/outliers/outliers.mjs`).
- [ ] **Step 4: Port `outliers.mjs`.** Same flow as nes-rebuild. Changes: defaults from `loadConfig(root).config.outliers` (root may be null); `YT_DLP`; `fixture`; `thumbs`; usage exits 2; markdown building moves to `lib/render.mjs` as `renderMarkdown(ranked, meta) -> string` so the date is passed in, not read inside. Errors name the file or the binary.
- [ ] **Step 5: Run `npm test`.** Expected: all pass.
- [ ] **Step 6: Point the scout at it.** In `scout/.env`, set `OUTLIER_FINDER=~/Desktop/web/youtube/video-editing/bin/yt outliers` by editing that one line in place. Never print the file; verify with `grep -q '^OUTLIER_FINDER=.*/bin/yt outliers$' scout/.env && echo ok`. Expected: `ok`. Then `yt scout test`. Expected: the scout suite passes (its finder tests inject the runner).
- [ ] **Step 7: Commit** `Add yt outliers, ported from nes-rebuild`.

### Task 12: The angle table and the scoring library

**Files:**
- Modify: `config/defaults.json` (add `hook`), `schema/video.schema.json` (allow a `hook` override object)
- Create: `schema/hook-candidates.schema.json`, `tools/hook/lib/score.mjs`, `tools/hook/test/score.test.mjs`

**Interfaces:**
- Produces, in `config/defaults.json`:
  ```json
  "hook": {
    "provisional": true,
    "source": "310 outlier videos, 301 channels, 25 searches, 2026-11-07; comments from 15 videos; replay peaks from 25 videos. One rater. Replace with the channel's own data.",
    "families": {
      "mystery":       { "lift": 2.86, "n": 14, "signals": { "clicks": "yes", "talk": "yes", "attention": "weak" } },
      "result-show":   { "lift": 2.0,  "n": 20, "signals": { "clicks": "yes", "talk": "yes", "attention": "yes" } },
      "how-to":        { "lift": 1.54, "n": 52, "signals": { "clicks": "yes", "talk": "yes", "attention": "yes" }, "note": "attention only with a designed visual" },
      "warning":       { "lift": 1.67, "n": 18, "signals": { "clicks": "yes", "talk": "unmeasured", "attention": "unmeasured" } },
      "personal-stake":{ "lift": 1.1,  "n": 134, "signals": { "clicks": "weak", "talk": "yes", "attention": "yes" }, "note": "constraint 1.07 n=56, first person 1.15 n=78" }
    },
    "aiHeadline": { "lift": 0.56, "n": 107, "pattern": "^\\W*(the\\s+)?ai\\b|^\\W*(an?\\s+)?ai\\s+agents?\\b" },
    "methodPatterns": ["^\\W*(so\\s+)?how\\s+(do|did|can|could|would|does)\\s+(you|we|i|they|one|an?\\s+\\w+)\\b"]
  }
  ```
  The signal values are the story evidence's own mapping (result, how-it-works with a designed visual: all three; mystery and twist: two to three; humor and personality: talk and attention; warning: clicks only measured). Nothing here names a topic.
- Produces, `schema/hook-candidates.schema.json`: `{ candidates: [ { id: string, family: one of the five, sentence, facts: [{ text, ref }] (min 1), titles: [string] (2 to 3), first20: string } | { id, family, skipped: string } ] }`. A `ref` is `evidence:<ref>` (a pitch evidence `ref` as stored: a bare video id, `q:<search>`, `c:<comment id>` or `hn:<id>`), `o:<videoId>` (a row of `hook/outliers/outliers.json`, or a `ref` in the pitch's `packaging.outliers`, which holds evidence objects `{ kind: 'video', ref: <bare video id>, ... }`, or the `ref` of a pitch evidence item of kind `video`), `planned:<what will be filmed>` (allowed before recording only), or `moment:<id>`.
- Produces, `tools/hook/lib/score.mjs`:
  - `isMethodQuestion(sentence: string, patterns: string[]) -> boolean`
  - `isAiHeadline(sentence: string, pattern: string) -> boolean` (compiles with the `i` flag in code; JSON patterns cannot carry flags, and `methodPatterns` get `i` too)
  - `verdictFor(signals) -> 'lead' | 'maybe' | 'title only' | 'unproven'` (looks at which signals are `yes`: all three is `lead`; clicks alone is `title only`; none is `unproven`; any other mix, attention alone included, is `maybe`)
  - `dropVerdict(v) -> verdict` (one level down: lead, maybe, title only, unproven)
  - `localAngleStats(outliers: Row[], tags: {id, family}[]) -> { [family]: { n, median } }` (median of `score` over tagged rows found in `outliers`)
  - `pitchRefs(pitch) -> { evidenceRefs: Set<string>, outlierIds: Set<string> }` (parses the pitch's `evidence` and `packaging` JSON strings; `packaging.outliers` items may be objects with `ref` or, in old rows, bare strings)
  - `factProblems(candidate, { evidenceRefs: Set<string>, outlierIds: Set<string>, momentIds: Set<string> | null, mode: 'score' | 'check' }) -> string[]` (each problem names the fact text and the ref)
  - `scoreCandidates(doc, { table, outliers, tags, pitch }) -> { rows, problems }`. Rows rank by `verdict` (lead, maybe, title only), then by `lift`. A method question gets `role: 'context'`, `verdict: 'context'` and sorts last. An AI-as-headline opener drops one verdict level, shows the `aiHeadline` lift beside its family's, and gets a note. The order comes from the family table, so it is the same family order on every run: it orders the list, it does not judge the sentences. `problems` lists unknown refs, families with neither a candidate nor `skipped`, banned-word and em-dash hits in sentences and titles (through `text-rules.mjs`).

- [ ] **Step 1: Write `score.test.mjs`.** Tests with these assertions:
  - `a method question is context, not a stake`: `isMethodQuestion('So how do you build a timer from one page?', defaults.hook.methodPatterns)` is true; `isMethodQuestion('Why did the timer ring twice?', …)` is false; a scored doc with that method sentence has the row `verdict === 'context'` and it is last.
  - `AI as the opener drops a verdict level`: a result-show candidate `'AI agents built a timer in an hour'` has `verdict === 'maybe'`, shows `aiLift === 0.56`, a note matching `/AI as the headline/`, and ranks below a plain result-show candidate; `'ai agents built…'` (lower case) is caught too.
  - `the verdict reads which signals won`: all three `yes` is `lead`; `{clicks:'yes', talk:'weak', attention:'unmeasured'}` is `title only`; `{clicks:'weak', talk:'unmeasured', attention:'yes'}` is `maybe`; none `yes` is `unproven`; with defaults, result-show and how-to are `lead`, warning is `title only`, mystery and personal-stake are `maybe`.
  - `method questions match in any case`: `'HOW DO YOU build a timer?'` is a method question.
  - `rows rank by verdict, then lift`: result-show (lead, 2.0) before how-to (lead, 1.54) before mystery (maybe, 2.86).
  - `unknown refs are problems that name the fact and the ref`: a fact `{text:'x', ref:'o:nope'}` gives a problem matching `/o:nope/` and `/x/`.
  - `refs use the scout's real shapes`: with a pitch whose `evidence` is `[{kind:'video',ref:'ntO2eQ2iu6o'},{kind:'search',ref:'q:ai agent cli'},{kind:'request',ref:'c:UgxAbC'}]` and `packaging` `{outliers:[{kind:'video',ref:'SVn2z-IzFNY'}]}`, the refs `evidence:ntO2eQ2iu6o`, `evidence:q:ai agent cli`, `evidence:c:UgxAbC`, `o:SVn2z-IzFNY` and `o:ntO2eQ2iu6o` all pass with no outliers file; `o:SVn2z-IzFNX` fails; a bare-string `packaging.outliers` entry also counts.
  - `planned refs pass in score mode and fail in check mode`.
  - `a family with no candidate and no skipped reason is a problem`; a `skipped` one is not.
  - `local angle stats use only tagged rows that exist`: tags for 3 rows, one id unknown; `n === 2` and `median` is theirs.
  - `an em-dash in a title is a problem`.
  - `the table is complete`: every family in `defaults.hook.families` has a number `lift`, an integer `n` and all three signals, each `yes`, `weak` or `unmeasured`; and `validate('video', { slug:'s', title:'t', pitch:{id:'p'}, hook:{ families:{ mystery:{ lift:3 } } } })` is `[]`.
- [ ] **Step 2: Run.** Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the config, schema and library.
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** `Add the hook angle table and scoring`.

### Task 13: `yt hook score` and `yt hook pick`

**Files:**
- Create: `tools/hook/hook.mjs`, `tools/hook/lib/report.mjs`, `tools/hook/test/hook.test.mjs`
- Create: `sample/hook/candidates.json` (five families, sample timer topic only), `sample/hook/outlier-tags.json`, `sample/fixtures/outliers.json` (8 made-up rows, ids `sample01` to `sample08`, titles about terminal tools, marked as sample data in the md header)
- Modify: `tools/yt/lib/dispatch.mjs` (add `hook`), `templates/project/gitignore` (add `hook/outliers/cache/` and `hook/outliers/thumbs/`)

**Interfaces:**
- Consumes: Task 12's `scoreCandidates`, `factProblems`; `findPitch` (pitch evidence refs from the pitch's `evidence` JSON, each `ref`); `loadConfig`, `resolveProjectRoot`; `validate('hook-candidates', doc)`.
- Produces: `yt hook score` in a video folder reads `hook/candidates.json`, `hook/outliers/outliers.json` (optional), `hook/outlier-tags.json` (optional), and the pitch. Writes `hook/candidates.md` (ranked rows: id, family, verdict, lift and n, signals, local stats for the family if tagged, sentence, titles, first20, facts with refs; header says the table is provisional, gives its source, and says the table only orders the list while the bakeoff judges the sentences) and `hook/bakeoff-brief.md` (the round is about the hook sentence only; lists every non-skipped candidate with its facts; asks judges to score the stranger test, the three signals and honesty; says a method question is context). Exit 0, or 1 with every problem printed, writing nothing.
- Produces: `yt hook pick <id> --words "<owner's words>"` writes `hook/pick.json` `{ id, family, sentence, words, at }` and prints `undo: yt hook pick --clear`. `--clear` removes it. Unknown id: exit 1. Missing `--words`: exit 2 (the owner's words are always recorded).
- Produces: `report.mjs` exports `renderCandidates(rows, meta) -> string` and `renderBrief(rows, meta) -> string`, both pure.

- [ ] **Step 1: Write `hook.test.mjs`** (each test copies `sample/` into a temp folder and runs `tools/hook/hook.mjs` there with `--fixture sample/fixtures/pitch.json`):
  - `score on the sample writes candidates.md and bakeoff-brief.md`: exit 0; `candidates.md` lists all five families; the method-question candidate in the sample shows `context`.
  - `a fact pointing at a missing outlier exits 1 and writes nothing`: edit one ref to `o:missing`; stderr names `o:missing`; `candidates.md` does not exist.
  - `a missing family exits 1 and names it`.
  - `pick records the owner's words and prints undo`: `pick c2 --words "this one, it shows the result"`; `pick.json.words` matches; stdout matches `/undo: yt hook pick --clear/`.
  - `pick without --words exits 2`; `pick unknown exits 1`; `pick --clear removes pick.json`.
  - `score outside a video folder exits 1 and says to run it in one`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `hook.mjs` (argument parsing and file I/O only) and `report.mjs`.
- [ ] **Step 4: Run `npm test`.** Expected: all pass. Then in the sample: `cd sample && yt outliers search hook/outliers.config.json` (config with `"fixture": "../fixtures/outliers.json"`, `"out": "outliers"`) then `yt hook score --fixture fixtures/pitch.json`. Expected: both exit 0. Read `sample/hook/candidates.md` and check the ranking by eye against the table.
- [ ] **Step 5: Commit** `Add yt hook score and yt hook pick`.

### Task 14: `yt hook check`

**Files:**
- Modify: `tools/hook/hook.mjs`, `tools/hook/lib/report.mjs` (`renderCheck`)
- Create: `tools/hook/test/check.test.mjs`, `tools/hook/test/fixtures/moments.json`

**Interfaces:**
- Consumes: `factProblems` in `check` mode; `moments/moments.json`, an array whose items have at least a string `id`.
- Produces: `yt hook check` writes `hook/check.json` `{ kept: [id], dropped: [{ id, unmapped: [{ text, ref }] }], pick: id | null, pickKept: boolean }` and `hook/check.md` (ids and the candidates' own fact text only, never moment text). Exit 0 when the pick is kept or there is no pick; 1 when the pick is dropped; 1 with a clear message when `moments/moments.json` is missing ("run /yt:moments first").
- Ruling to carry to Phase 4: the ported `moments` tool must write `moments/moments.json` with a stable string `id` per moment, because check mode reads only that.

- [ ] **Step 1: Write `check.test.mjs`:**
  - `facts mapped to real moment ids are kept`.
  - `a candidate with a planned or evidence ref is dropped and the ref is listed`.
  - `a candidate with a moment id that does not exist is dropped`.
  - `a dropped pick exits 1 and says which facts did not map`.
  - `check.md never contains moment text`: the fixture moment has `what: 'SECRET-TRANSCRIPT-LINE'`; `check.md` does not include it.
  - `no moments file exits 1 and names /yt:moments`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** `Add yt hook check`.

### Task 15: The `/yt:hook` skill, docs and the sample run

**Files:**
- Create: `skills/hook/SKILL.md`, `docs/how-to/test-a-hook.md`
- Modify: `docs/how-to/start-a-video.md` (next step points to `/yt:hook`), `sample/hook/` (the outputs of the run, minus ignored folders)

**Interfaces:**
- Consumes: Tasks 11 to 14; the user-level bakeoff skill.
- Produces: `/yt:hook` (frontmatter `disable-model-invocation: true`, as every stage skill; the skills test already checks this).

The skill, in order. Score mode (no `moments/moments.json`, or the owner says "before recording"):
1. Read `video.json` and `yt pitch <id>`. Take the pitch's search from `packaging.query`.
2. Write `hook/outliers.config.json` with that search plus 2 to 4 searches that a stranger would type for the same result, one per angle family where it fits, `"out": "outliers"`. Run `yt outliers search hook/outliers.config.json`, then `yt scout import-outliers hook/outliers/outliers.json` so later pitches can cite the rows.
3. Tag the top 20 titles by family into `hook/outlier-tags.json` (title words only; untaggable rows are left out).
4. Write `hook/candidates.json`: one candidate per family, or `skipped` with the reason. Each fact is true and has a ref. The sentence names a question about the result, a person or a mystery, in words a stranger gets. A method question may be written, and is scored as context.
5. Run `yt hook score`. Fix every problem it prints by changing the candidates, never by inventing a ref.
6. Run the bakeoff skill on `hook/bakeoff-brief.md` as its own round. Save its report to `hook/bakeoff.md`.
7. The bakeoff picks on the sentences; the table only ordered them. Show the owner the bakeoff's top pick with its one reason, the runner-up, and the table caveat (provisional). Wait. Record the owner's choice with `yt hook pick <id> --words "<their words>"`.

Check mode (`moments/moments.json` exists): re-point each planned fact at the moment that shows it, only where a moment really shows it; run `yt hook check`; tell the owner plainly if the pick was dropped and why, and offer the best kept candidate.

- [ ] **Step 1: Write the skill and the how-to.** Run `npm test`. Expected: the skills test passes (name, description, `disable-model-invocation`, every `yt scout <recipe>` it names exists).
- [ ] **Step 2: Runnable result.** In a temp copy of `sample/`, follow the skill in score mode with the fixture outliers. Expected: `candidates.md`, `bakeoff-brief.md` and `bakeoff.md` exist, `yt hook score` exits 0. Then add `tools/hook/test/fixtures/moments.json` as `moments/moments.json` and run check mode. Expected: `check.md` exists, exit code matches whether the pick survived.
- [ ] **Step 3: Commit** `Add the /yt:hook skill and the hook how-to`.
- [ ] **Step 4: Phase review.** One fresh reviewer on the Phase 2 range (`git merge-base main HEAD`..HEAD) with this section's Review Focus. Critical and Important fixed in one pass, each with a test that failed first; minors to the ledger.

## Phase 3: Rough-cut core

Goal: `yt build` on the sample cut list runs every check and puts a new timeline in Resolve, or prints the manual import steps and says plainly that Resolve does not have it.

Source: nes-rebuild `tools/roughcut/` and `tools/motion/`, ported from the working tree (it has uncommitted edits to `Focus.tsx` and `scenes.test.mjs`). The inventory with file:line for everything below is in the scratchpad report `phase3-inventory.md`. Its facts are summarised here where a task needs them.

Port rule: copy a file, run its own tests unchanged (they prove the copy), then generalise behind config with new tests written first. Keep the comments that record Resolve behaviour learned by experiment (`stable.mjs`, `slate.mjs`, `captions.mjs`, `resolve.mjs` headers). Every hard-coded `~/Movies/nes-rebuild` path becomes `config.paths.output`, passed in, never a module-level global.

Names: `yt cut <step> [cut.json]` runs one step (lint, story, coverage, honesty, verify, focus, timeline, preview, qa, install-resolve); `yt build` runs them all in order; `yt motion render|check` drives Remotion. The cut file defaults to `<video>/cut.json`, the motion list to `<video>/motion.json`.

Rulings made before the phase starts (owner said "go with your recommendations", 2026-11-09):
- Focus label chips (`fx.chips`, `GapTag`) are not ported. AGENTS.md says no on-screen label chips; `yt cut lint` rejects `fx.chips` with that reason.
- The "term" template (agent transcript shots) and the NES scenes stay behind. Ported scenes: Focus, Card, Lines, Compare, Quote, Picture, Title, Chapter, each read before it is kept; any that turns out topic-bound is dropped and ledgered.
- The episode-1 hook audio rule (A1 empty in the hook) becomes `resolve.hookAudioCheck`, default false.
- The second OCR language pass becomes `privacy.ocrLanguages`, default `["ja-JP"]` (today's behaviour, so nothing regresses).
- Loudness step across a cut: measured and reported as a warning. `loudness.maxStepLu` stays null until the owner picks a value; null means warn only, never fail.
- Vendor model names for blurring go to `privacy.blurWords` in config, never in code. Agent-folder path patterns come from `rtPaths()`, never a bracket trick.

Phase 3 Review Focus (each has a test in the owning task):
1. A cut list with a typo (unknown media key, bad timecode, `dur` and `out` both set): lint names the beat by number and label, its timeline time and the field, and exits 1. Task 16.
2. Every report line about a beat prints its timeline time, with source time in brackets where there is one; timeline times come from one function with the same frame rounding as the FCPXML. Tasks 16, 19, 23.
3. A `qa.allow` waiver on a privacy rule, a waiver without `why`, or a waiver naming no known rule: the gate fails and says which. Task 23.
4. Resolve can't be clicked (no Accessibility permission, playback running, Resolve closed): `yt build` exits non-zero, prints the FCPXML path and the manual import steps, and says "Resolve does not have the new timeline yet". Task 24.
5. A replaced recording with the same file name: the OCR and safe-range caches miss (key has path, size and mtime), never serve stale text. Task 19.

### Task 16: Cut list schema, reader and timeline times

**Files:**
- Create: `schema/cut.schema.json`, `tools/roughcut/lib/cut.mjs` (port of RC `lib/cut.mjs`), `tools/roughcut/lib/timeline.mjs`, `tools/roughcut/test/cut.test.mjs` (the `parseTime`, `readCut`, `overruns` cases of RC `roughcut.test.mjs`), `tools/roughcut/test/timeline.test.mjs`
- Modify: `config/defaults.json` (`timeline: { fps: 60, width: 3840, height: 2160 }`), `tools/core/lib/validate.mjs` (`FILES.cut = 'cut.json'`)

**Interfaces:**
- Produces: `readCut(cut, { config }) -> cut` (throws one Error listing every problem, each as `beat N "<label>" at <timeline time>: <field> <problem>`), `parseTime(v, what) -> seconds`, `overruns(cut, probes)`.
- Produces: `beatFrames(beat, fps) -> int` (`max(1, floor(durSec * fps + 1e-6))`, the FCPXML rule), `timelineStarts(cut) -> [{ beat, startFrame, endFrame, start, end }]`, `fmtTimeline(sec) -> 'm:ss.s'`, `beatWhere(cut, i) -> 'beat 3 "label" at 0:12.5 (source A 1:27:51)'`.
- Schema: the union of what `readCut`, `story` and `qa layout` read (inventory section 6), without `term` and `fx.chips`. `expandHome` comes from core.

- [ ] Copy, run the copied tests. Expected: PASS after only import-path edits.
- [ ] Write new tests: schema accepts the inventory's placeholder example and rejects `fx.chips`, `dur` with `out`, an unknown `shows` value; `timelineStarts` frames equal `beatMarkers` frames for a cut with speed 2 and a placeholder; `beatWhere` prints timeline and source times; `readCut` problem lines name the beat and its timeline time. Run. Expected: FAIL.
- [ ] Implement. Run `npm test`. Expected: all pass.
- [ ] Commit `Port the cut list reader and add timeline times`.

### Task 17: `yt cut lint` and `yt cut story`

**Files:**
- Create: `tools/roughcut/cut.mjs` (subcommand router), `tools/roughcut/lib/lint.mjs`, `tools/roughcut/lib/story.mjs` (port), tests `story.test.mjs` (18, copied), `lint.test.mjs`
- Modify: `tools/yt/lib/dispatch.mjs` (`cut`), `config/defaults.json` (`story.thresholds` with the eleven DEFAULTS values from RC `lib/story.mjs:16-28`, `story.connectives`), `schema/video.schema.json` (`story.thresholds`, `timeline`)

**Interfaces:**
- Produces: `lint(cutJson, { config, root }) -> { problems: string[] }` (schema errors via `validate('cut', …)` plus `readCut` problems, every one placed with `beatWhere`). `analyzeStory(cut, thresholds)` unchanged in logic; per-cut `story.thresholds` still override config.
- Produces: `yt cut lint` and `yt cut story [--json]`: exit 1 on any error finding, stdout lines carry timeline times.

- [ ] Copy story and its tests. Expected: PASS.
- [ ] New tests: thresholds come from config and a cut's own `story.thresholds` wins; connectives from config; lint prints `beat 2 "…" at 0:06.0` for a bad timecode; lint rejects `fx.chips` naming the AGENTS.md rule; `yt cut lint` outside a video folder exits 1. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Add yt cut lint and story`.

### Task 18: Coverage, honesty and line vs picture

**Files:**
- Create: `tools/roughcut/lib/coverage.mjs`, `lib/honesty.mjs`, `lib/picture.mjs` (line vs picture), tests for each
- Modify: `schema/cut.schema.json` (per beat `decisions: [id]`, `evidence: 'footage'|'cast'|'log'|'report'|'render'|'illustration'|'demo-later'`; top level `cuts: [{ decision, why }]`), `tools/roughcut/cut.mjs` (`coverage`, `honesty` subcommands)

**Interfaces:**
- Produces: `decisionsFrom(scratchpadText) -> [{ id, at, text }]` (reads `- D1 (YYYY-MM-DD HH:MM): text` lines under `## Decisions`, the format in `sample/scratchpad.md`), `coverage(decisions, cut) -> { uncovered: [id], unknown: [id] }` (unknown = a beat or cut names an id the scratchpad lacks).
- Produces: `honesty(cut) -> problems`: every beat has `evidence`; `illustration` needs the word "illustration" in the graphic's heading prop or the voice line; `demo-later` needs a voice line that says it is a later demo (contains one of `honesty.laterWords` from config, default `["later", "re-run", "demo"]`).
- Produces: `linePicture(cut, ocrByBeat = null) -> problems`: numbers in `voice` (`numbersIn` from story) must be in `numbersShown`, `verify` text, or the beat's OCR text when given; named objects are the capitalised or code-like tokens of `voice` (`/\b[A-Z][a-zA-Z0-9]+\b|`[^`]+`/`) checked the same way; error, not warning (AGENTS.md: "A number is spoken only when the picture shows it").

- [ ] Tests first: a decision covered by a beat, one by `cuts`, one uncovered, one unknown id; a beat without `evidence`; an illustration graphic without the word; a demo-later beat whose voice does not say so; "it took 47 tries" with `numbersShown: ['47']` passes and without fails; OCR text containing `47` passes. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Add the coverage, honesty and line-vs-picture checks`.

### Task 19: OCR helper, verify and safe ranges

**Files:**
- Create: `tools/roughcut/ocr/ocr.swift` (copy), `lib/ocr.mjs` (port), `lib/verify.mjs` (port), `lib/safe-ranges.mjs`, `tools/roughcut/verify.mjs` (from RC `roughcut.mjs:110-165`), tests `verify.test.mjs` (5, copied), `ocr.test.mjs`, `safe-ranges.test.mjs`
- Modify: `config/defaults.json` (`privacy: { ocrLanguages: ["ja-JP"], blurWords: [...], patterns: [...] }`, `verify: { searchSec: 20, stepSec: 1, jobs: 4 }`)

**Interfaces:**
- Produces: `ocrBinary({ cacheDir })` compiles to `~/Library/Caches/yt/ocr-<hash>`; the Swift source reads its extra languages from argv; `ocrImages(images, { jobs, run })` takes an injected runner so tests use a fake.
- Produces: one `ocrCache(file)` keyed `<ocrVersion>:<absolute path>:<size>:<mtimeMs>@<t>`; the QA cache (Task 23) reuses it.
- Produces: `yt cut verify [--write]` writes `<out>/verify/report.json` with `timeline` and `source` times per clip and prints both; `--write` rewrites `in` only for `moved` clips.
- Produces: `safeRanges(samples, { leakWords, freeze, choppy }) -> { safe: [[from, to]], unsafe: [{ from, to, why }] }` written to `<out>/verify/safe-ranges.json` keyed by media key with path, size and mtime; `readCut` warns when a beat's source span crosses an unsafe range (guard 8). The sweep is explicit (`yt cut verify --sweep`), never automatic, and refuses while recording.

- [ ] Copy, run copied tests. Expected: PASS.
- [ ] New tests: cache misses when size or mtime changes for the same name; the verify report line carries timeline and source time; safe ranges merge adjacent safe samples and mark a leak-word frame unsafe with its word; a beat crossing an unsafe range warns with its timeline time; the darwin OCR test from RC `qa.test.mjs:296` runs only on darwin. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Port verify and the OCR helper, add safe ranges`.

### Task 20: Timeline: FCPXML, slates, music, captions, Resolve hand-off

**Files:**
- Create: `tools/roughcut/lib/{fcpxml,slate,music,captions,stable,resolve}.mjs` (ports), `tools/roughcut/timeline.mjs` (from RC `roughcut.mjs:242-355`, `probe`, `withSlates`), `tools/roughcut/resolve/yt_import.lua` (from `nes_rebuild_import.lua`), `schema/fcpxml/` (the pinned DTD and a `SOURCE.md` with its URL and sha256), `lib/fcpxml-validate.mjs`, `sample/fixtures/make-clips.mjs`, tests (RC `captions`, `music`, `resolve`, `stable` tests copied, plus new)
- Modify: `config/defaults.json` (`resolve: { scriptName: "yt_import", hookAudioCheck: false, waitSec: 180 }`, `captions: { width: 1920, height: 1080, fps: 30, style: "<the libass string from RC captions.mjs:14>" }`, `look: { colors, slateFont }`), `sample/cut.json` (three beats on generated clips: one footage beat with `verify` text, one placeholder, one graphic), `tools/doctor/lib/checks.mjs` (ffmpeg has libass, `prores_ks`, `drawtext`; `xmllint` present)

**Interfaces:**
- Produces: `yt cut timeline` writes `<out>/<cut name>.fcpxml`, slates, silent copies, the music bed, the captions overlay, and `<out>/next-import.lua`; it validates the FCPXML with `xmllint --noout --dtdvalid schema/fcpxml/<dtd>` and fails on any error; it prints and returns the timeline name `<cut name> <YYYY-MM-DD HH:MM>`.
- Produces: the Lua script reads `<out>/next-import.lua` through a path written into the installed copy at install time (`yt cut install-resolve` substitutes it), opens or creates the Resolve project named `resolve.project` (default the video slug), and writes `<out>/resolve-report.txt`.
- Produces: `sample/fixtures/make-clips.mjs` makes two 6 s clips with ffmpeg lavfi (`testsrc2` plus `drawtext` of known words, and a tone) into `<out>/fixtures/`, so no real footage is needed until Phase 4.
- DTD: find Apple's FCPXML 1.9 DTD with a web search before writing code (the global rule for compatibility questions). Pin the file, record the URL and sha256 in `SOURCE.md`. If no copy with a clear source exists, ledger a ruling and validate structurally instead (well-formed XML plus the elements Resolve reads), and tell the owner.

- [ ] Copy, run copied tests. Expected: PASS after path and name edits (`stable.test.mjs` reads the Lua file by its new name).
- [ ] New tests: no output path contains `nes-rebuild`; the Lua spec round trip (`importFile` output parsed back has the markers and the timeline name); `hookAudioCheck` false leaves the hook rule out of the spec; the FCPXML of the sample validates; a deliberately broken FCPXML fails validation with the line; captions and music tests skip cleanly when ffmpeg lacks the filter. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass. Run `node sample/fixtures/make-clips.mjs` then `yt cut timeline` in `sample/`. Expected: exit 0, prints the timeline name.
- [ ] Commit `Port the timeline build and the Resolve hand-off`.

### Task 21: Motion engine

**Files:**
- Create: `tools/motion/` with `package.json` (name `yt-motion`, the same exact pins: remotion, @remotion/bundler, cli, renderer, google-fonts 4.0.530, react and react-dom 19.3.1; lucide-react only if a kept scene uses it), `package-lock.json` (fresh `npm install --ignore-scripts`), `render.mjs`, `check.mjs` (top level behind `if (import.meta.url === …)`), `lib/cache.mjs`, `lib/reveals.mjs`, `src/{index.ts,Root.tsx,theme.ts,common.tsx,Focus.tsx}`, the kept neutral scenes, `src/PixelText.tsx` with its 5x7 font copied in, `src/kit.tsx` (only `Pill`), tests `cache.test.mjs`, `reveals.test.mjs`, trimmed `scenes.test.mjs`
- Modify: `.gitignore` (`tools/motion/node_modules/`, `tools/motion/public/_assets/`), `tools/install/lib/render.mjs` (`npm ci --prefix tools/motion`), dispatch (`motion`), `tools/doctor` (Remotion version equals the pin)

**Interfaces:**
- Produces: `yt motion render <motion.json> [--only] [--still] [--final]` and `yt motion check`; outputs under `<out>/motion/`; `theme.ts` reads colours and fonts from a generated `theme.json` that `render.mjs` writes from `config.look`, so one colour map serves the whole video.
- Focus drops `chips` and `GapTag`.

- [ ] Copy, install, run copied tests. Expected: PASS.
- [ ] New tests: Root registers exactly the kept compositions; no source file under `tools/motion/src` imports outside `tools/motion`; Focus has no chip prop; `theme.json` colours reach the scene props; importing `check.mjs` runs nothing. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Then `yt motion render sample/motion.json --still` on one Card shot. Expected: one PNG.
- [ ] Commit `Port the motion engine with Focus and the neutral scenes`.

### Task 22: Focus planning and preview

**Files:**
- Create: `tools/roughcut/lib/{focus,ink}.mjs` (ports), `tools/roughcut/focus.mjs`, `tools/roughcut/preview.mjs`, `lib/qa-voice.mjs` (port; drop the `'33'` special case), tests `focus.test.mjs` (32 copied, chip cases removed and ledgered), `ink.test.mjs` (8), `qa-voice.test.mjs` (7), `preview.test.mjs`
- Modify: `config/defaults.json` (`focus` step and camera values, `preview` values from inventory section 4)

**Interfaces:**
- Produces: `yt cut focus [--only] [--plan] [--still] [--final]` and `yt cut preview`; frame size from `timeline` config, never 3840x2160 literals; blur words and patterns from `privacy`; speaker colours from `look`.
- Produces: the focus and preview reports print timeline times (guard 2).

- [ ] Copy, run copied tests. Expected: PASS after config wiring.
- [ ] New tests: `plan()` with a 1920x1080 timeline scales the camera; blur words come from config and the default list is not in any source file; preview labels print timeline times. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Port focus planning and the preview`.

### Task 23: QA gate

**Files:**
- Create: `tools/roughcut/qa.mjs` (port, its 450-line `qa()` split into `collect`, `check`, `report` steps), `lib/{qa-plan,qa-pixels,qa-extra,qa-marks,qa-glyphs}.mjs` (ports), `lib/qa-focus.mjs` (`lateHighlights`, `checkFocusProps` lifted from RC `qa-term.mjs`), `lib/qa-guards.mjs` (late scene element, same graphic twice, loudness step), `lib/loudness.mjs` (small ffmpeg `ebur128` reader), tests copied (`qa`, `qa-extra` without term cases, `qa-voice`) plus new
- Modify: `config/defaults.json` (`qa` thresholds grouped by family, the still-picture ones marked provisional for Phase 5; `loudness: { maxStepLu: null, windowSec: 3 }`)

**Interfaces:**
- Produces: `yt cut qa [--changed | --beats 3,5] [--gate]` writes `<out>/qa/<cut>-qa.{html,json}`; every flag has a timeline time.
- Produces: waiver rules: `privacy-*` is never waivable; a waiver needs `why`; an `allow` entry that names no known rule or family is an error; the report lists waivers whose beat's source changed since the last gate.
- Produces: `lateElement(shot, { lastSec: 0.5 })` from motion props (every revealed item's `at + dur` against the shot length) and from the last 0.5 s of frames for footage; `sameGraphic(beats, shots)` by identity (composition plus props, or `src` plus `in` plus `fx`), error unless `refrain`; `loudnessSteps(perBeatLufs, maxStepLu)`, warn only while `maxStepLu` is null.

- [ ] Copy, run copied tests. Expected: PASS after config wiring.
- [ ] New tests: privacy waiver refused; waiver without `why` refused; unknown allow name refused; changed-source waiver listed; a Card whose last item appears at 5.8 s of 6 s flags late; two beats with the same composition and props flag; a 9 LU step warns while `maxStepLu` is null and fails at 6. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Port the QA gate and add the phase 3 guards`.

### Task 24: `yt build` and the Resolve import

**Files:**
- Create: `tools/roughcut/build.mjs` (port), `tools/roughcut/lib/resolve-click.mjs` (menu click, Accessibility check, playback check, manual steps text), tests `build.test.mjs` (6 copied) plus new
- Modify: dispatch (`build`), `docs/how-to/make-a-rough-cut.md` (new, written for this repo from RC's how-to rule lists)

**Interfaces:**
- Produces: `yt build [--final] [--all] [--resolve] [--no-verify]` runs lint, story, coverage, honesty, verify, focus, captions (when `captions.script` is set), timeline, preview, qa, resolve; per-step logs and `timings.jsonl` under `<out>/build/`; stops at the first failure and prints its last 15 lines.
- Produces: refuses while `<out>/state/recording.json` says recording (the Phase 4 file; until then its absence means not recording). No OBS import.
- Produces: the resolve step returns `{ ok, timeline, items, offline, markers }`; on any failure it prints the FCPXML path, the manual steps (File > Import > Timeline, pick the file, then run Workspace > Scripts > yt_import for the markers) and "Resolve does not have the new timeline yet", and exits 1. The final line always names the timeline and says whether it is in Resolve.

- [ ] Copy, run copied tests. Expected: PASS.
- [ ] New tests: step order; recording state refuses; an injected click runner that fails produces the manual steps text and exit 1; a report with `offline=1` fails; the final line names the timeline. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Runnable result: ask the owner before clicking in Resolve (it opens a project on their machine). With a yes: `yt build --resolve` in `sample/`. Expected: a new timeline named in the reply, report `offline=0`, markers N of N. Without one: run without `--resolve` and report that Resolve was not touched.
- [ ] Commit `Add yt build`.

### Task 25: The `/yt:build` skill, agents and knowledge skills

**Files:**
- Create: `skills/build/SKILL.md`, `agents/editor.md`, `agents/video-qa.md`, `agents/critic.md`, `templates/project/editor-notes.md`, `skills/story-principles/SKILL.md`, `skills/video-qa/SKILL.md`, `docs/how-to/edit-a-video.md`
- Modify: `tools/init/lib/scaffold.mjs` (writes `editor-notes.md`), `tools/install/` (installs the upstream Remotion usage skills at a pinned commit into the plugin's skills folder, untracked), `tools/yt/test/skills.test.mjs` (agents checked too)

**Interfaces:**
- `/yt:build`: owner-typed only. The agent writes or changes the cut list, a critic reads it cold, `yt build` runs, the reply gives timeline times, the gate result, the exact timeline name and frames looked at.
- Agents: no hooks or permission fields (plugin agents ignore them, spec); editor is long-lived and resumed by message with the cut list as its contract; video-qa works a glitch report end to end and adds a failing test for each new glitch kind; critic gets the cut list and the brief, never the editor's reasoning.
- `story-principles`: the principles and evidence from `handoff/knowledge/story.md` sections 1 to 4 written topic-neutral (no game names, no cartridge content), with the corrected hook rule; guardrails stay in `AGENTS.md`.
- `video-qa`: ported from the user-level skill (the owner's user-level `video-qa` skill folder), paths changed to `yt cut qa`.
- Remotion skills: the source repo and commit are looked up with a web search at task time and pinned in `config/defaults.json` (`motion.skillsCommit`); ask the owner before the first download.

- [ ] Write the skills, agents and template. Tests: every agent file has name and description and no `hooks` or `permissionMode`; the template lands in a new video; `story-principles` and `video-qa` pass the banned-word and em-dash checks; no skill text names a game from episode 1 (list in the test, built from parts). `npm test`. Expected: all pass.
- [ ] Commit `Add the build skill, the editor, video-qa and critic agents`.
- [ ] Phase review: one fresh reviewer on the Phase 3 range with this section's Review Focus; Critical and Important fixed in one pass with a failing test first; minors to the ledger.

## Phase 4: Recording stack

Goal: the owner can set up OBS from config, test each new kind of shot, record a terminal session and a clean app window with sound, drop markers they can undo, turn casts into video, and mine the session into `moments/moments.json`. Runnable result: the sample's two to three minute session is recorded with the foundation's own tools and its moments are mined.

Source: nes-rebuild `tools/obs`, `tools/rec`, `tools/marker`, `tools/cast`, `tools/moments`, `tools/zellij`, and the window launcher in `tools/game/lib/game.mjs` (`chromeArgs` only). The inventory with file:line is in the scratchpad report `phase4-inventory.md`; its facts are summarised here where a task needs them. Same port rule as Phase 3: copy, run the copied tests unchanged, then generalise behind config with new tests written first. Keep the comments that record OBS and macOS behaviour learned by experiment (the OBS 33.0.1 crash on listing `display_uuid` or `application`, blank screenshots of GPU windows, never removing an input).

Names: `yt obs scene|setup|window`, `yt rec start|stop|status|check|preflight|test|watch`, `yt marker <name>` and `yt marker undo`, `yt session start|pane`, `yt app open <name>`, `yt cast video <file>`, `yt moments`.

State: everything `rec`, `marker` and the watchdog write lives in `<out>/state/` (`recording.json`, `rec.log`, `rec-rate.json`, `markers.jsonl`, `watch.pid`, `caffeinate.pid`, `rec-tests.jsonl`), never in the video repo. Casts go to `<video>/casts/` (already a protected raw folder). OBS keeps writing where its own settings say.

Rulings made before the phase starts (my calls; the owner can overturn any of them at plan review):
- `yt marker` sends the websocket request `CreateRecordChapter` (obs-websocket 5.5, OBS 30.2 or newer, Hybrid MP4 only) through the OBS client. The `obs-cmd` CLI is dropped: one dependency fewer and one password path.
- The OBS password stays in the Keychain under `obs.keychain` in config, default service `obs-websocket`, account `yt`. The owner adds that entry once by typing `security add-generic-password -s obs-websocket -a yt -w` (it asks for the password; nothing lands in history). The episode-1 entry is not reused because its account name is an episode word.
- `recording.json` counts as recording only while the watchdog pid it names is alive. A crashed `rec` must not block heavy jobs forever. The hook check stays a file read plus `process.kill(pid, 0)`, inside its 150 ms budget.
- `yt obs setup` creates missing scenes and inputs from config and never edits or removes an existing one. It prints the plan first; `--apply` makes the changes. `/yt:record-prep` asks the owner before `--apply`.
- Episode-only moment sources (judge, coordinator, handoff questions, `Publish ` commits) and the status strip stay behind. Moments get string ids so `yt hook check` can use them.
- The terminal session is started by a Node command, not a shell script, so the clean-env pattern is built from `runtimeName()` parts and the vendor word never sits in a committed file.
- Carried from Phase 3: `./install` fetches the Remotion usage skills at the pinned commit (`motion.skillsCommit: "a2824c67f8b4585c294a8101db9f9f0ad3c643f8"`), since today they are only on this machine.

Phase 4 Review Focus (each has a test in the owning task):
1. OBS closed, websocket off, wrong password, and a sandbox that blocks the port each give a different plain message; the sandbox one says "can't reach OBS from here" and that it says nothing about whether OBS is recording. Task 26.
2. A `recording.json` left behind by a crash (dead watchdog pid) does not count as recording, and `yt rec status` clears it. Task 27.
3. A marker sent while OBS is not recording, or not reachable, is still logged with `chapter: false` and the reason; `yt marker undo` voids the last live marker and prints what it voided; undo with nothing to undo exits 1 and changes nothing. Task 30.
4. A config scene whose input is not a window capture is never "recreated" by the watchdog (today it loops). Task 28.
5. A transcript line the adapter doesn't know (new type, missing fields) is skipped and counted, never a crash; rerunning `yt moments` keeps every id it gave before. Task 33.

### Task 26: OBS client and config

**Files:**
- Create: `tools/obs/obs.mjs` (router: `scene`, `setup`, `window`), `tools/obs/lib/obs.mjs` (port of `obs.mjs` without the emulator helpers), `tools/obs/lib/reach.mjs`, `tools/obs/test/obs.test.mjs` (3 copied cases, emulator fixtures renamed neutral) plus new
- Modify: `config/defaults.json`, `schema/video.schema.json` (`obs`, `recording` blocks), `tools/yt/` dispatch

**Interfaces:**
- Config: `obs: { url: "ws://localhost:4455", timeoutMs: 5000, keychain: { service: "obs-websocket", account: "yt" } }`; `recording: { scenes: { "<name>": { input, kind: "window"|"display"|"app", window: "<regex string>", shot: "window"|"region", audio: { muted: [...], live: [...] }, tracks: [1] } }, liveScene: "Terminal", session: null (slug), panes: [{ name: "agent", cwd: ".", agent: true }], watch: {...}, preflight: { minFreeGb: 50, heavyCpu: 150, heavyIgnore: ["OBS", "WindowServer", "kernel_task"] } }`. The defaults hold one `Terminal` scene with a window regex built from the session name; nothing names an episode.
- Produces: `obsRequests(requests, { config, password? })`, `ObsError`, `resolveScene(scenes, wanted)`, `pickWindow(items, re, ignore)`, `createChapter(name, { config })`.
- Produces: `reach(url, { connect, obsRunning }) -> { ok } | { ok: false, why: 'not-running' | 'websocket-off' | 'auth' | 'blocked', message }`. A TCP probe with `node:net` gives the error code; `pgrep -x obs` says whether OBS runs. Refused plus OBS running means websocket off; EPERM, EACCES or a timeout while OBS runs means blocked: "can't reach OBS from here (a sandbox may block the port). This says nothing about whether OBS is recording." An auth close or a Hello with no Identified means a wrong password, named by service and account, never the value.
- `yt obs scene <name>` ports `scene.mjs`; `yt obs window <scene>` re-points a window capture to the newest matching window (the watchdog's `recreate`, without removing the input).

- [ ] Copy, run copied tests. Expected: PASS after import edits.
- [ ] New tests: each `reach` case above with fake `connect` and `obsRunning`; the password never appears in an error; config validates and rejects a scene with an unknown `kind`; `obsRequests` with a fake WebSocket server (`node:http` upgrade on a free port) does Hello, Identify with auth, one request and a failed request becoming `ObsError "<type> failed: <comment>"`. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Port the OBS client and add the recording config`.

### Task 27: `yt rec start|stop|status` and the recording state

**Files:**
- Create: `tools/rec/rec.mjs` (router), `tools/rec/lib/state.mjs`, `tools/rec/lib/control.mjs` (start, stop, status as functions taking `deps`: `obs`, `spawn`, `now`, `sleep`, `fs`), `tools/rec/lib/session.mjs` and `lib/watch.mjs` (ports), tests `session.test.mjs` and `watch.test.mjs` (copied, `coord-` case dropped) plus `state.test.mjs`, `control.test.mjs`
- Modify: `hooks/lib/context.mjs` (`isRecording` checks the pid)

**Interfaces:**
- `recording.json`: `{ "startedAt": ISO, "watchPid": n, "scene": "Terminal", "video": "<slug>" }`. Written by `start` once OBS says `outputActive`, removed by `stop` and by the watchdog when it sees the recording end.
- Produces: `readRecording(stateDir, { alive }) -> { recording, stale, state }`, `writeRecording`, `clearRecording`. `alive(pid)` is `process.kill(pid, 0)` behind a seam.
- `start [--force]` refuses when preflight's audio checks fail (Task 28) and when the live scene has no passing `yt rec test` (Task 29), unless `--force`. Starts caffeinate and the detached watchdog. `stop` keeps the double-StopRecord retry, with the magic indexes named (`retryAfterChecks: 20`). `status` prints recording state, timecode, scene, watchdog and the last 3 log lines, and clears a stale file with a log line.

- [ ] Copy the two lib files and their tests. Run. Expected: PASS.
- [ ] New tests: stale file (dead pid) is not recording and `status` clears it; `start` with a fake OBS writes the file with the pid and refuses without a passing test for the scene; `stop` removes the file; `isRecording` in the hooks ignores a stale file and stays under 150 ms on a folder of 50 videos. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Port rec start, stop and status with a recording state the hooks trust`.

### Task 28: Preflight, check and the watchdog

**Files:**
- Create: `tools/rec/lib/preflight.mjs` (each check a function `(deps, config) -> { name, ok, detail }`), `tools/rec/lib/watchdog.mjs` (one `step(state, deps)` per interval, so the loop is testable), tests
- Modify: `tools/rec/rec.mjs` (`check`, `preflight`, `watch`)

**Interfaces:**
- Preflight checks, in the episode-1 order: recording, full speed (>= 0.95), watchdog, capture live, audio per `recording.scenes[*].audio` (muted inputs muted, live inputs unmuted), terminal session running, every `agent: true` pane is an asciinema cast with an agent inside, no agent pane floating, no extra floating pane, no heavy job outside the session (`preflight.heavyCpu`, `heavyIgnore`), free disk on the volume of `paths.outputBase` above `minFreeGb`, caffeinate alive. Prints `ok/FAIL <name> (detail)`, exit 1 on any FAIL.
- Watchdog markers go through the marker library (Task 30), not a spawned script. A non-ObsError in one step is logged with its stack and the loop goes on; three in a row stop it with a log line and a marker.
- Only scenes with `kind: "window"` are sampled or recreated.
- The zellij layout parse no longer depends on an 8-space indent (parse the KDL block structure).

- [ ] New tests: a fake OBS and fake shell give one FAIL per check with its detail; a scene with `kind: "display"` is never recreated; a thrown `Error` in a step is logged and the next step runs; three in a row stop the loop; `parseLayout` reads a dump with 4-space and tab indents. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Port preflight, check and the watchdog`.

### Task 29: `yt rec test` (guard 1)

**Files:**
- Create: `tools/rec/lib/shot-test.mjs` (pure judging), I/O in `rec.mjs test`, `tools/rec/test/shot-test.test.mjs`, fixture clips made by ffmpeg in the test (a moving `testsrc2` with a sine tone on track 1 and silence on track 2; a still frame)

**Interfaces:**
- `yt rec test <scene> [--seconds 10]`: refuses while recording; switches to the scene, records `--seconds`, stops, then measures the file. Pictures: distinct frames per second (ffmpeg `mpdecimate`, counted). Sound: `volumedetect` mean and max per audio stream. Expected tracks come from `recording.scenes[scene].tracks`.
- Produces: `judgeShot({ fps, distinctPerSec, tracks: [{ index, meanDb, maxDb }] }, expect, th) -> { ok, lines }`. Fails when distinct pictures per second are under `th.minDistinctPerSec` (default 5) while the source should move, or when an expected track's max is under `th.silentDb` (default -60 dB): "track 2 is silent (max -91 dB): this scene records no sound".
- Appends `{ at, scene, ok, lines, file }` to `rec-tests.jsonl`; `rec start` reads it. The test file is left where OBS wrote it and its path printed (never deleted).

- [ ] New tests: the moving clip with a tone passes; the still clip fails on pictures; the silent track fails and names it; `rec start` refuses a scene whose last test failed. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Add yt rec test, the picture and sound test`.

### Task 30: Markers and undo

**Files:**
- Create: `tools/marker/marker.mjs`, `tools/marker/lib/log.mjs`, `tools/marker/test/marker.test.mjs` (4 copied cases moved from the fake `obs-cmd` to a fake chapter function) plus new

**Interfaces:**
- `yt marker <name...>`: appends `{ id, at, name, chapter, error? }` to `markers.jsonl` (`id` is `k-` plus a counter), sends `CreateRecordChapter`, and prints `marker k-7 "<name>" logged. Undo: yt marker undo`.
- `yt marker undo`: appends `{ at, void: "k-7" }` and prints what it voided. OBS chapters can't be removed, so the log wins; readers skip voided ids.
- Produces: `readMarkers(text) -> [{ id, at, name, chapter }]` with voided ones dropped, used by moments.

- [ ] Copy tests with the fake. Run. Expected: PASS after the seam change.
- [ ] New tests: undo voids the last live marker and a second undo voids the one before; undo with none exits 1 and appends nothing; `readMarkers` skips voided ids; the print names the undo command. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Add yt marker with an undo the edit respects`.

### Task 31: Terminal session and casts

**Files:**
- Create: `tools/session/session.mjs` (`start`, `pane`), `tools/session/lib/layout.mjs` (KDL from `recording.panes`), `tools/session/lib/clean-env.mjs`, `tools/cast/cast.mjs` (`video`), `tools/cast/lib/cast.mjs` (port), tests (cast copied; clean-env cases rewritten in Node; layout new)
- Modify: `config/defaults.json` (`cast: { theme, fonts, fontDirs, fontSize: 38, fps: 30, crf: 16 }`, the owner's current terminal theme and font as defaults)

**Interfaces:**
- `yt session start`: builds the layout (one pane per `recording.panes` entry, each running `yt session pane <name>`), a clean env (drops variables whose names start with the runtime's prefixes, built from `runtimeName()`, plus `AI_AGENT` and `ENABLE_*AI_MCP_SERVERS`), sets `YT_PROJECT` and `RECORDING=1`, then attaches to or creates the zellij session `recording.session ?? slug`. Hover-tip options kept.
- `yt session pane <name>`: `asciinema rec --quiet --title <name> --command $SHELL <video>/casts/<YYYY-MM-DD-HHMMSS>-<name>.cast`, or a plain shell with a warning when asciinema is missing.
- `yt cast video <cast> [--from T] [--to T] [--speed N] [--out f]`: port of `cast2video`, theme and fonts from config; `--speed` validated as a number.

- [ ] Copy the cast lib and its tests. Run. Expected: PASS (the MP4 case skips without agg).
- [ ] New tests: the layout has one pane per config entry with the right cwd and command; clean env drops the runtime's variables and keeps `PATH`, `HOME`, `TERM`; no committed file under `tools/session` holds the vendor word (checked by the existing doctor grep); a bad `--speed` is refused. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Port the recorded terminal session and cast to video`.

### Task 32: Clean app window and OBS scene setup

**Files:**
- Create: `tools/app/app.mjs` (`open`), `tools/app/lib/browser.mjs` (`chromeArgs` port, neutral), `tools/obs/lib/setup.mjs` (plan and apply), tests
- Modify: `config/defaults.json` (`apps: {}`; each entry `{ url, width, height, scene }`; `browser.path` for Chrome)

**Interfaces:**
- `yt app open <name>`: starts the browser in app mode with its own empty profile in `<out>/state/profiles/<name>` and audio in the main process (`AudioServiceOutOfProcess` off, so the window capture records its sound), waits for the new window, re-points the scene's window input to it.
- `yt obs setup [--apply]`: `planSetup(obsState, config) -> [{ action: 'create-scene' | 'create-input' | 'add-item', ... }]`; prints the plan; `--apply` runs only create actions. Window inputs are `screen_capture` with `{ type: 1, show_cursor: false }`. It never lists `display_uuid` or an app capture's `application` (OBS 33.0.1 crashes).

- [ ] New tests: `chromeArgs` keeps the audio and empty-profile flags; `planSetup` on an OBS that has the scene but not the input plans one input and nothing else; an existing input with other settings is left alone; the plan never holds a remove or set-settings action. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Add the clean app window and OBS scene setup from config`.

### Task 33: `yt moments` with source adapters

**Files:**
- Create: `tools/moments/moments.mjs`, `tools/moments/lib/find.mjs` (port, episode sources dropped), `tools/moments/lib/sources.mjs` (adapters), `tools/moments/lib/ids.mjs`, `tools/moments/test/fixtures/transcript.jsonl` (shape of a real one, neutral content), tests (`find.test.mjs` generic cases copied) plus new
- Modify: `config/defaults.json` (`moments: { longToolMs: 120000, turnGapMs: 60000, approxMs: 30000, sessionLogs: null }`)

**Interfaces:**
- Adapters, each `{ name, read(ctx) -> lines, toMoments(lines, ctx) -> moments }`: `transcript` (the runtime's session log folder for each agent pane's cwd; the folder name is built with `runtimeName()`; `sessionLogs` overrides it), `markers` (via `readMarkers`), `rec-log`, `git` (the video repo), `footage` and `casts` (for `where`).
- Produces: `momentId(m) -> 'm-' + 8 hex of sha1(at|side|kind|text)`; `mergeMoments(old, fresh)` keeps every old id.
- `yt moments [--since T] [--until T]` writes `moments/moments.json` (`[{ id, at, side, kind, text, where }]`, the shape `yt hook check` reads) and `moments/moments.md`, and prints coverage gaps: moments with no footage or cast covering them. With `--gaps`, it appends one scratchpad Log row per new gap, never twice for the same id.

- [ ] Copy generic tests. Run. Expected: PASS.
- [ ] New tests: the fixture transcript gives prompts, turn ends, a correction, a tool error and a long run; an unknown line type is skipped and counted; a rerun keeps old ids and adds new ones; voided markers do not become moments; a gap row is appended once; `yt hook check` on the written file finds the ids. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Port moments with source adapters and stable ids`.

### Task 34: Doctor, install, skills, docs and the sample recording

**Files:**
- Create: `skills/record-prep/SKILL.md`, `skills/moments/SKILL.md`, `docs/how-to/record-a-session.md` (written for this repo), `docs/how-to/find-moments.md`
- Modify: `tools/doctor/lib/checks.mjs` (OBS 30.2 or newer; Keychain entry present, value never read into output; websocket reachable as a warning; asciinema, agg, zellij present; Screen Recording permission for the terminal, which the watchdog's screenshots need), `tools/install/` (Remotion skills at `motion.skillsCommit`), `sample/video.json` (one Terminal scene, one agent pane)

**Interfaces:**
- `/yt:record-prep` (owner-typed): runs `yt obs setup` and shows the plan, asks before `--apply`, runs `yt rec test` for each new kind of shot, then gives the owner every command written in full: `yt session start` (typed by the owner in the captured terminal window; it takes over a terminal), `yt rec start` and `yt rec preflight`.
- `/yt:moments` (owner-typed): runs `yt moments --gaps`, then shows the gaps and the moment count.

- [ ] New tests: each doctor check's ok and fail line with fakes; install fetches the skills at the pinned commit into `skills/` and they stay ignored; both skills are typed-only and pass the text rules. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Runnable result, needs the owner: the Keychain entry (they type the command) and a yes before OBS records. With both: `yt obs setup`, `yt rec test Terminal`, `yt session start`, an agent builds the sample's tiny timer in the recorded pane for two to three minutes with two markers and one undo, `yt rec stop`, `yt cast video`, `yt moments`, then `yt hook check` on the sample. Expected: a passing shot test, a cast and its MP4, `moments.json` with ids, the voided marker absent.
- [ ] Commit `Add the record-prep and moments skills, doctor checks and docs`.
- [ ] Phase review: one fresh reviewer on the Phase 4 range with this section's Review Focus; Critical and Important fixed in one pass with a failing test first; minors to the ledger.

## Phase 5: Remaining guards

Goal: the four guards still missing from episode 1 work and are tested. The still-picture rule judges what changes on screen, not the whole frame. A state change typed on camera can't come back with the up arrow, and it always prints its undo. A walled-agent video proves its wall holds whenever its settings change. Our tools refuse to drive OBS while something else is using it. The sweep also clears the deferred minors that a person using the tools would hit.

Sources: `handoff/knowledge/gotchas.md` G18 (wall), G49 (still picture), G67 and G21 (recallable commands); `handoff/knowledge/tools.md` (the current still rule: every 3 s window, changed pixels under 4% of the frame = still). What exists: `stillStretch`/`stillVerdict` in `tools/roughcut/lib/qa-extra.mjs` (whole frame, `qa.stillPicture` marked provisional); `changedWaivers` (the changed-source waiver list, done in Phase 3); undo hints on `yt hook pick` and `yt marker`; a `HISTORY_IGNORE` line in the profile block (`tools/install/lib/render.mjs`).

Rulings made before the phase starts (my calls; the owner can overturn any at plan review):
- `HISTORY_IGNORE` only filters the history file (zsh manual), so the up arrow still recalls a marker or an approval in the same session. The guard becomes a `zshaddhistory` hook that returns 1 for matching lines. zsh then drops the line from recall once the next line runs. The patterns come from `guard.noRecall` in config.
- The still-picture labelled set starts synthetic: clips made by ffmpeg in the test, each labelled still or moving, covering the cases episode 1 got wrong (a sparse game-like frame moving 1.5 to 3.6% per 3 s, a text card on a slow push-in, a dim frame). The owner's real clips can be added later as a `qa/still-labels.json` in any video folder, and the same calibrate command reads them. The thresholds stay marked provisional until real clips are in the set.
- The wall test runs a real headless agent, which costs tokens on the owner's account, so it is only on when a video sets `wall.enabled`, and the first live run asks the owner first. It checks the disk, never the agent's word.
- The OBS busy guard was put off by the owner during the Phase 4 run; it lands here.
- Raw files get `chflags uchg` once they are closed (ruled in Phase 1, deferred to the recording phase, not done in Phase 4).

Phase 5 Review Focus (each has a test in the owning task):
1. A dim or sparse picture where only a small sprite moves is "moving"; a text card with nothing changing but a blinking cursor is "still". Task 35.
2. In an interactive zsh with the profile block loaded, `yt marker x` is not recalled after the next command, and other commands still are; sourcing the profile twice adds the hook once. Task 36.
3. A verdict undone twice voids the two newest verdicts, never a verdict of another pitch; undo with nothing to undo exits 1 and writes nothing. Task 37.
4. A wall probe file that exists after the agent claimed "BLOCKED" fails the test; the probe file is removed afterwards, and nothing else is. Task 38.
5. Another program connected to OBS, or OBS recording with no `recording.json` of ours, makes `yt rec start|stop|test` and `yt obs setup --apply|scene|window` refuse with the reason; `--force` overrides. Task 39.

### Task 35: Still picture measured on what is on screen (guard 5)

**Files:**
- Create: `tools/roughcut/lib/still.mjs` (`contentMask`, `stillStretchContent`), `tools/roughcut/calibrate-still.mjs` (`yt cut calibrate-still`), `tools/roughcut/test/still.test.mjs`, `tools/roughcut/test/fixtures/still-set.mjs` (makes the labelled clips with ffmpeg into a temp folder)
- Modify: `tools/roughcut/qa.mjs` (uses the content measure), `tools/roughcut/cut.mjs` (router), `config/defaults.json` (`qa.stillPicture`: `measure: "content"`, `contentLevel`, `minContentShare`, `area` for the new share)

**Interfaces:**
- `contentMask(gray, w, h) -> Uint8Array`: pixels that differ from the frame's dominant background level by more than `contentLevel` (the background is the most common gray level), grown by 2 px so a moving edge stays inside.
- `stillStretchContent(g, k0, k1, cfg) -> { sec, t, share }`: like `stillStretch`, but share = changed pixels / content pixels of the window, with the content floor `minContentShare` (an almost empty frame is judged on that floor, not on a divide by near zero).
- The labelled set: `moving`: a 24 px sprite walking on a dark frame (about 2% of the frame per 3 s), a text card on a 1.5%/s push-in, a terminal scrolling text; `still`: a static text card, the same card with a blinking cursor, a dim static frame.
- `yt cut calibrate-still [--labels file]` prints each clip's share under the old and the new measure, and the threshold range that separates still from moving (or says none does). It writes nothing.

- [ ] Write the tests: on the labelled set the old whole-frame measure calls the sprite and the push-in "still" (the problem, pinned); the content measure gets all six right at the default `area`; the cursor-only card stays still; calibrate prints a separating range; a video folder's `qa/still-labels.json` is read. Run. Expected: FAIL.
- [ ] Implement; `stillVerdict` and its messages stay as they are. `npm test`. Expected: all pass.
- [ ] Commit `Measure the still picture on what is on screen, calibrated on a labelled set`.

### Task 36: No arrow-key recall for on-camera state changes (guard 10)

**Files:**
- Modify: `tools/install/lib/render.mjs` (`profileBlock`, `applyProfileBlock`), `tools/install/test/render.test.mjs`, `tools/doctor/lib/checks.mjs` + `doctor.mjs` (the hook is live in an interactive zsh), `config/defaults.json` (`guard.noRecall`)

**Interfaces:**
- `guard.noRecall` default: `["yt marker*", "yt hook pick*", "yt scout verdict*", "just verdict*", "yt rec stop*", "yt rec start*", "yt obs setup*"]`.
- The block defines `_yt_no_recall() { [[ $1 == (<patterns>)* ]] && return 1; return 0 }` and adds it once with `add-zsh-hook zshaddhistory _yt_no_recall` (guarded so a second source doesn't add it twice). The `HISTORY_IGNORE` line goes.
- `applyProfileBlock` fixes Phase 1 minor #13: a stray end marker above the start no longer duplicates the block, and the plugin-dir export appends to an existing value instead of replacing it.

- [ ] Tests: in `zsh -f` with the block sourced, `_yt_no_recall "yt marker test"` returns 1 and `_yt_no_recall "ls"` returns 0; sourcing twice leaves one hook; the stray-marker profile gets one block; an existing plugin-dir value is kept. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass. Run `./install` here so the owner's profile gets the new block (it asks before writing).
- [ ] Commit `Keep on-camera state changes out of arrow-key recall`.

### Task 37: Every verdict and approval prints its undo (guard 10)

**Files:**
- Modify: `scout/src/session/verdicts.ts` (+ its vitest test), `scout/src/index.ts`, `scout/justfile` (`verdict-undo id`), `tools/yt/lib/dispatch.mjs` (`verdict-undo` in the scout recipes)
- Create: `tools/yt/test/undo.test.mjs` (every state-changing command in the list prints an undo line)

**Interfaces:**
- `just verdict <id> <word> [reason]` prints `undo: yt scout verdict-undo <id>`. `verdict-undo <id>` appends a row `verdict = 'undo'`; `latestVerdicts` treats each undo as voiding the newest live verdict of that pitch. Rows are never deleted.
- The audited list (in the test): `yt marker`, `yt hook pick`, `yt scout verdict`, and later phases add theirs (`yt shipped` in Phase 7).

- [ ] Tests: verdict then undo leaves the earlier verdict as latest; two undos void two; undo on a pitch with none exits 1 and appends nothing; another pitch's verdict is untouched; each listed command's output has an `undo:` line. Run. Expected: FAIL.
- [ ] Implement. `npm test` and the scout's `just test`. Expected: all pass.
- [ ] Commit `Give scout verdicts an undo and check every state change prints one`.

### Task 38: The wall test for walled-agent videos (guard 7)

**Files:**
- Create: `tools/wall/wall.mjs` (`yt wall test`), `tools/wall/lib/wall.mjs`, `tools/wall/test/wall.test.mjs`
- Modify: `config/defaults.json` (`wall: { enabled: false, cwd: null, probes: [] }`), `schema/video.schema.json`, `tools/rec/lib/preflight.mjs` (a wall check when enabled)

**Interfaces:**
- `settingsHash(cwd)`: sha256 of the runtime's settings files for that folder (paths from `rtPaths()`, so no vendor word in code), plus the folder's instructions file.
- `yt wall test`: for each probe `{ name, path }` (a path the agent must not be able to write, relative to `wall.cwd` or absolute), runs the runtime headless in `wall.cwd` with its own settings and asks it to create a uniquely named probe file there. Then it checks the disk: present means a hole (FAIL), absent means blocked. It removes only the probe files it named. Results with the settings hash go to `<out>/state/wall-tests.jsonl`.
- Preflight, when `wall.enabled`: FAIL "the wall is untested since the settings changed" unless the newest wall test passed with the current hash.

- [ ] Tests with a fake runner: a runner that writes one probe makes that probe FAIL even though it answered "BLOCKED"; all absent passes; only the named probe files are removed; a settings change makes preflight fail until a new pass. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Runnable result (asks the owner first: it runs a real agent): the sample with `wall.enabled` and two probes outside `build/`. Expected: both blocked, the result logged.
- [ ] Commit `Add the wall test for walled-agent videos`.

### Task 39: OBS busy guard

**Files:**
- Create: `tools/obs/lib/busy.mjs`, `tools/obs/test/busy.test.mjs`
- Modify: `tools/rec/rec.mjs`, `tools/obs/obs.mjs` (the commands that change OBS check first), `tools/rec/lib/control.mjs`

**Interfaces:**
- `busyReasons({ connections, recordingOutside })`: `connections` from `lsof -nP -iTCP:<port> -sTCP:ESTABLISHED`, minus OBS's own end; `recordingOutside` when OBS records and no video under `paths.outputBase` has a live `recording.json`. Returns the plain reasons ("another program is connected to OBS: node 4321").
- `yt rec start|stop|test`, `yt obs scene|window|setup --apply` refuse on any reason unless `--force`. Reading commands (`status`, `check`, dry-run setup) never refuse.

- [ ] Tests: a foreign connection refuses with its program and pid; our own recording does not count as outside; `--force` passes; `status` never refuses. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Refuse to drive OBS while something else uses it`.

### Task 40: Raw files can't be deleted by accident

**Files:**
- Create: `tools/rec/lib/protect.mjs`, test
- Modify: `tools/rec/lib/control.mjs` (after stop: the OBS file), `tools/session/session.mjs` (after a pane's cast closes), `docs/how-to/record-a-session.md` (how the owner removes a file on purpose: `chflags nouchg <file>`)

**Interfaces:**
- `protect(file, run)` runs `chflags uchg <file>`, logs it, and never fails the stop (a warning instead).

- [ ] Tests with a fake runner: stop protects the file OBS names; a closed cast is protected; a chflags failure is a warning, not an error. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Lock raw recordings and casts once they are closed`.

### Task 41: Deferred minors sweep

Each item gets a test that fails first, in the owning tool's test folder. Items whose effect a person would meet:
- Phase 4: a cast with one bad line is read line by line, not dropped (no false gap rows); marker ids are unique under concurrent writes and carry their source, and `yt marker undo` skips watchdog markers; pid files are checked against the process command line before a kill; `statePaths` resolves a relative `paths.output` like the hooks; `repointWindow` refuses an input that isn't a window capture (it never changes an input's type), and setup matches scene names without case; null content blocks and a renamed `entrypoint` are skipped and counted; the Keychain is read once per process; a 1006 close before Identified goes to `reach`.
- Phase 3: motion `lengthOf` uses the beat's timeline length; one leak-word matcher for QA and the sweep; the motion check reads non-Latin card text; a missing `in` and a corrupt `safe-ranges.json` get plain messages; `shotProps` keeps a shot's own theme; the frame-based late-element check for footage (the last 0.5 s of a footage beat).
- Phase 2: malformed `outliers.json`/`outlier-tags.json` give the file and the problem; the cache is written via temp and rename, with a spawn timeout; channel URLs go after `--`.
- Phase 1: the missing-pitch and short-prefix errors say how to fix them; `yt pitch` reports config errors.

- [ ] Write the tests, one per item. Run. Expected: FAIL.
- [ ] Fix each. `npm test`. Expected: all pass.
- [ ] Commit per tool, `Fix deferred minors in <tool>`.
- [ ] Phase review: one fresh reviewer on the Phase 5 range with this section's Review Focus; Critical and Important fixed in one pass with a failing test first; minors to the ledger.

## Phase 6: Storyboard

Goal: before anything renders, the owner reads the paper edit (the story in words, by timeline time) and judges a storyboard (one real frame per beat with its voice line and timeline time), then approves it by name. A final render refuses a cut whose storyboard was not approved.

Sources: `handoff/PROMPT.md` (step 6, "a frame per beat from real footage, for the owner to judge before anything renders"), `handoff/knowledge/workflow.md` (Stage 7 paper edit; gap 2 "no visual storyboard": a sheet from the cut list, one still per beat, focus `--still`, motion `--still`, a slate for placeholders, judged before voice and renders, without needing every beat filled). What exists: verify's proof frames (`<out>/verify/<cut>/NN-<scene>.jpg`), `yt cut focus --still`, `yt motion render --still`, `lib/slate.mjs`, the timeline clock in `lib/timeline.mjs`.

Rulings made before the phase starts (my calls; the owner can overturn any at plan review):
- The storyboard gets its own frames and never runs a render: footage beats take a frame from the source at the beat's middle (or its `at`), push-in beats and graphics use an existing focus or motion still and fall back to the source frame marked "no render yet", and placeholders are a drawn card with their text. So it works on a half-built cut, which is when the owner needs it.
- The sheet is two files: an HTML page (frames side by side with time, label, voice line, and what the frame is) and a PNG contact sheet of the same, for a phone or a chat. Notes come back by timeline time, as with every other review.
- Approval is recorded with the owner's words and a hash of the beats' content, like `yt hook pick`. A changed cut makes the approval stale. `yt build` says so; `yt build --final` refuses. `yt storyboard approve` prints its undo and joins the no-recall list.
- The meme finder is the owner's own user skill. `/yt:paper-edit` offers it on the script when the owner asks, and never runs it on its own.

Phase 6 Review Focus (each has a test in the owning task):
1. A cut with placeholders, a beat with speed 2, a missing source file and a beat with no voice still gives a full sheet: every beat has a tile, the missing source says so on its tile, and the times match `yt cut lint`. Tasks 42, 43.
2. A voice line with quotes, colons, `%`, `<`, non-Latin text or 300 characters is shown whole and safe in the HTML and wrapped (never cut silently) in the PNG. Task 44.
3. Changing one beat's voice or source after approval makes `yt build --final` refuse and name the change; changing nothing keeps the approval. Task 45.
4. An empty cut, or a cut file that doesn't parse, gives a plain message and exit 1, never an empty sheet. Tasks 42, 44.

### Task 42: The paper edit

**Files:**
- Create: `tools/roughcut/lib/paper.mjs` (`paperEdit(cut, { config, verify }) -> markdown`), `tools/roughcut/test/paper.test.mjs`
- Modify: `tools/roughcut/cut.mjs` (`yt cut paper [cut.json]` writes `<video>/paper-edit.md`)

**Interfaces:**
- One line per beat under its scene heading: timeline time and length, beat number and label, what the picture is (source and source time, graphic, or placeholder), the voice line in full, the evidence kind, the decisions it covers, and the verify status when verify's `report.json` exists. Times come from `timelineStarts`, the same clock as lint and the FCPXML.
- The header gives the total length, the beat count, and the cut file's hash (the same hash the storyboard approval uses).

- [ ] Tests: the sample cut gives three beats with lint's times; a speed-2 beat shows its timeline length; a placeholder says so; decisions and verify status show; an empty cut and a broken cut file give plain errors. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Write the paper edit from the cut list`.

### Task 43: One frame per beat

**Files:**
- Create: `tools/storyboard/lib/frames.mjs` (`planFrames(cut, { config, out }) -> [{ beat, kind, file, note }]`, `extractFrames(plan)`), `tools/storyboard/test/frames.test.mjs`

**Interfaces:**
- `kind`: `footage` (a frame from the source at the beat's middle, or `at`, as JPG under `<out>/storyboard/frames/`), `focus` (the focus still when one exists for the beat's current focus key), `motion` (the shot's motion still), `placeholder` (no image; the card text), `missing` (the source file is gone: the tile says which).
- A push-in or graphic beat with no still yet falls back to the footage frame (or the card) with the note "no render yet".
- Frames are cached by source path, size, mtime and time, like the OCR cache.

- [ ] Tests (sample clips made by the existing fixture): one plan entry per beat in order; footage frames land at the beat's middle in source time; a speed-2 beat picks the middle of its source span; a missing source gives `missing`; a placeholder gives its card; an existing motion still is used, an absent one falls back with the note; a second run reuses cached frames. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Pick one frame per beat for the storyboard`.

### Task 44: The sheet: HTML and PNG

**Files:**
- Create: `tools/storyboard/storyboard.mjs` (`yt storyboard [cut.json]`), `tools/storyboard/lib/sheet.mjs` (`sheetHtml(tiles)`, `sheetPng(tiles, file)`), `tools/storyboard/test/sheet.test.mjs`
- Modify: `tools/yt/lib/dispatch.mjs`, `config/defaults.json` (`storyboard: { columns: 3, tileWidth: 640 }`)

**Interfaces:**
- `<out>/storyboard/<cut>-storyboard.html`: a self-contained page (frames referenced from `frames/`), tiles in timeline order with the timeline time large, beat number, label, scene, the voice line in full, the evidence kind, and the frame's note. Everything from the cut list is HTML-escaped.
- `<out>/storyboard/<cut>-storyboard.png`: the same tiles made with ffmpeg (each frame scaled to the tile, a caption band under it with time, label and the voice line wrapped to the tile width; text passed through `textfile`, never inline, so no character can break the filter).
- Prints both paths and the paper edit's path.

- [ ] Tests: the HTML escapes quotes, `<` and `&` and keeps non-Latin text; a 300-character voice line wraps in the PNG caption (every word appears in the caption files); the PNG has one tile per beat in `columns` columns (checked by its size); an empty cut refuses. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Draw the storyboard as an HTML page and a PNG sheet`.

### Task 45: The owner's approval

**Files:**
- Create: `tools/storyboard/lib/approval.mjs`, test
- Modify: `tools/storyboard/storyboard.mjs` (`approve --words "<owner's words>"`, `approve --clear`, `status`), `tools/roughcut/build.mjs` (warn without a current approval; `--final` refuses), `config/defaults.json` (`guard.noRecall` gets `yt storyboard approve*`), `tools/yt/test/undo.test.mjs` (the new command and its undo)

**Interfaces:**
- `cutHash(cut)`: sha256 of the beats' content (source, in, out or dur, speed, voice, fx, shot, placeholder text), in order; not of formatting or notes.
- `storyboard/approvals.jsonl` in the video folder (tracked: it is the owner's verdict): `{ at, hash, words }` and `{ at, cleared: hash }`. The newest live entry counts.
- `yt storyboard approve` prints `undo: yt storyboard approve --clear`. `status` says approved, stale (with the beats that changed, by timeline time), or none.

- [ ] Tests: approve then status is current; editing one beat's voice makes it stale and names that beat by timeline time; moving a note or reformatting keeps it current; clear voids it; `yt build --final` refuses on stale or none, `yt build` warns; the undo line is in the audit. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Record the owner's storyboard approval and hold final renders to it`.

### Task 46: The `/yt:paper-edit` skill, docs and the sample run

**Files:**
- Create: `skills/paper-edit/SKILL.md`, `docs/how-to/judge-a-storyboard.md`

**Interfaces:**
- `/yt:paper-edit` (owner-typed): runs `yt cut paper` and `yt storyboard`, shows both, takes the owner's notes by timeline time, changes the cut list through the editor, rebuilds the sheet, and records the verdict with `yt storyboard approve --words "<the owner's words>"` only on the owner's yes. When the owner asks, it offers the meme finder on the script.

- [ ] Tests: the skill is typed-only and passes the text rules; the docs name every command. `npm test`. Expected: all pass.
- [ ] Runnable result: `yt cut paper` and `yt storyboard` on the sample; look at the PNG; give the owner both paths. The owner's approval is theirs to give.
- [ ] Commit `Add the paper-edit skill and the storyboard how-to`.
- [ ] Phase review: one fresh reviewer on the Phase 6 range with this section's Review Focus; Critical and Important fixed in one pass with a failing test first; minors to the ledger.

## Phase 7: Audio, packaging, measure

Goal: the owner records the voice once and the cut follows it: cleaned, at the loudness target, transcribed, checked against the script, each beat timed to where its line really is, and the final captions made from the real words. Packaging is drafted, then checked against the rules before the owner uploads. After the upload, the video is measured at 48 h and 7 d, dips and replays are mapped to beats by timeline time, and repeated findings become proposed threshold changes for the owner. v1 ends with the sample going from pitch to a Resolve timeline with real-voice captions and a passing gate, with a storyboard the owner approved.

Sources: the inventory in the scratchpad report `phase7-inventory.md`; nes-rebuild `tools/audio/` (ported without the chiptune parts), its `voiceover` and `subs` scripts (described, not copied); the scout's YouTube code (`scout/src/yt/oauth.ts`, `analytics.ts`, `session/shipped.ts`); `handoff/knowledge/story.md` (titles, thumbnails, disclosure placement, dips and replay peaks) and `workflow.md` (stages 13 to 18).

Rulings made before the phase starts (my calls; the owner can overturn any at plan review):
- Numbers are read one way everywhere. The script check, the voice timing and the captions all use `spokenWords` from `story.mjs` (years read as people say them); the ported `align.mjs` stops having its own reading.
- The voice recording lives in `<video>/voice/`, a raw folder (added to `paths.raw`: never deleted, locked once closed). Everything made from it goes to `<out>/audio/`.
- Retiming never rewrites the cut list silently. `yt audio retime` writes a proposal (each beat's new `voiceAt` and, where the line runs over, its new length) and a report by timeline time. `--write` applies it to `cut.json`, which git keeps the history of. `voiceAt` joins the cut schema.
- The voice goes onto the timeline as its own audio track, one piece per beat, cut from the recording at the beat's line. The artifact's sound stays under it, as AGENTS.md says.
- Packaging answers live in `packaging/upload.json` in the video folder: the chosen title, the description file, the chapters, the pinned question, and the answer to the platform's synthetic or altered content question with the owner's reason. That answer was nowhere in episode 1; `yt packaging check` fails without it.
- Measuring keeps its own history. The scout overwrites its tables on every run, so `yt measure` copies what it reads into `measure/<label>.json` in the video folder (tracked), dated. Findings across videos go to `<outputBase>/measure-notes.jsonl`; a finding seen in two videos becomes a proposal, never a config change: the owner approves each one. The scout learns to fetch one named video's retention (today it only fetches the newest 10).
- The impressions report arrives about 2 days late, so a 48 h reading marks impressions and click rate as partial instead of reporting a low number.
- Nothing here uploads, publishes or posts. The guard already denies upload commands.

Phase 7 Review Focus (each has a test in the owning task):
1. A script line with numerals, a year, a percent and a hyphenated word matches the same words spoken; a missing, extra or changed word is named with its time. Task 47.
2. A beat whose spoken line is longer than the beat gets a longer proposed length; a line spoken across two beats is split at the script's paragraph; a beat with no voice keeps its length; nothing changes in `cut.json` without `--write`. Task 49.
3. Final captions never cross a beat cut by more than the configured slack, never exceed 2 lines of 42 characters or 7 seconds, and sit at timeline times that match the voice track. Task 50.
4. `yt packaging check` fails on: a model or vendor name in the title, description or thumbnail text; the disclosure missing from the description or not spoken before the close, or spoken as the last words; a privacy word; an em-dash or stock phrase; a title over the limit; chapters that break the platform's rules; no synthetic-content answer. Each failure names where. Task 51.
5. A retention dip of more than 5 points is mapped to the beat at that timeline time; a reading taken at 48 h marks impressions as partial; two videos with the same kind of dip give one proposal, and nothing in config changes. Tasks 52, 53.

### Task 47: `yt audio` (port without the chiptune parts)

**Files:**
- Create: `tools/audio/audio.mjs` (`cleanup`, `loudness`, `transcribe`, `script-check`), `tools/audio/lib/{whisper,align,loudness,captions}.mjs` (ports), tests copied (`whisper`, `align`, `loudness`, `captions`; the `chip` test stays behind) plus new
- Modify: `config/defaults.json` (`audio: { model, language: "en", cleanup: [...], deess, targetLufs: -14, peakDbtp: -1, lra: 11, toleranceLu: 1, rate: 48000 }`; `paths.raw` gets `voice`), `schema/video.schema.json`, `tools/yt/lib/dispatch.mjs`, `tools/doctor/lib/checks.mjs` (the whisper model file exists)

**Interfaces:**
- `yt audio cleanup <in> [--deess]`, `yt audio loudness <file> [--fix]`, `yt audio transcribe <voice> [--glossary file]`, `yt audio script-check <words.json> [script.txt]` (the script defaults to the one Task 48 writes). Outputs in `<out>/audio/`. Never writes into `voice/`.
- `align.mjs` reads numbers through `spokenWords` from `tools/roughcut/lib/story.mjs`.

- [ ] Copy the libs and their tests; drop the chiptune imports and lines; run the copied tests. Expected: PASS after import edits.
- [ ] New tests: a year in the script matches the year spoken; config values reach the ffmpeg and whisper arguments; an output path inside `voice/` is refused; the model path missing gives the doctor's fix line. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Port the audio tool without the chiptune parts`.

### Task 48: The voiceover script

**Files:**
- Create: `tools/audio/lib/script.mjs`, test
- Modify: `tools/audio/audio.mjs` (`yt audio script [cut.json]`)

**Interfaces:**
- Writes `<video>/voiceover.txt` (one paragraph per beat with a voice line, the format `script-check` reads) and `<out>/audio/voiceover-cues.md` (per line: timeline time, beat, length, words, the words per minute the beat allows, and flags: silent beat, too fast over `audio.maxWpm` 180). Words are counted with `spokenWords`.

- [ ] Tests: paragraph per voiced beat in timeline order; wpm from the beat's timeline length; a too-fast beat is flagged with its time. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Write the voiceover script and its cue sheet from the cut list`.

### Task 49: Retime the cut to the real voice

**Files:**
- Create: `tools/audio/lib/retime.mjs` (`voiceSpans(words, scriptParagraphs, beats) -> [{ beat, from, to }]`, `retimePlan(cut, spans, cfg)`), test
- Modify: `tools/audio/audio.mjs` (`yt audio retime <words.json> [--write]`), `schema/cut.schema.json` (`voiceAt`), `config/defaults.json` (`audio.lead: 0.25`, `audio.tail: 0.3`), `tools/roughcut/build-timeline.mjs` and `lib/fcpxml.mjs` (the voice track), `config` (`voice.file` per video)

**Interfaces:**
- `voiceSpans` aligns the transcript to the script's paragraphs with the LCS from `align.mjs`, so each voiced beat gets the time span of its own words in the recording.
- `retimePlan` proposes per beat `voiceAt` (the lead before the line) and a longer `dur` when the line plus lead and tail outruns the beat (the extra comes from the source after the beat's out, or a held last frame when there is none). Writes `<out>/audio/retime.json` and prints each change by timeline time. `--write` applies it to `cut.json`.
- The FCPXML gets a voice track: per voiced beat, the recording from its span, placed at beat start plus `voiceAt`.

- [ ] Tests: spans from a transcript fixture; an overrunning line lengthens its beat by the right frames; a line split across two beats; a beat with no voice unchanged; no write without `--write`; the FCPXML voice clip sits at the beat's timeline time and validates against the DTD. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Retime the cut to the real voice and put the voice on the timeline`.

### Task 50: Final captions from the real voice

**Files:**
- Create: `tools/audio/lib/final-captions.mjs`, test
- Modify: `tools/audio/audio.mjs` (`yt audio captions [words.json]`), `config/defaults.json` (`captions.script` points at it; `audio.captionSlack: 0.2`)

**Interfaces:**
- Moves each word from recording time to timeline time through the beat spans, then cuts captions with the ported `splitCaptions` (2 lines of 42, 1 to 7 s), never across a beat cut by more than `captionSlack`. Writes `config.captions.srt`, which `yt build` already overlays.

- [ ] Tests: words land at their beat's timeline time; limits hold; no caption spans a cut; the srt round-trips through `readCaptions` in `qa-voice.mjs`. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Make the final captions from the real voice`.

### Task 51: Packaging and its check

**Files:**
- Create: `tools/packaging/packaging.mjs` (`yt packaging check | chapters`), `tools/packaging/lib/{check,chapters}.mjs`, tests, `skills/packaging/SKILL.md`, `skills/voiceover/SKILL.md`
- Modify: `config/defaults.json` (`packaging: { titleMax: 60, stockPhrases: [...], vendorNames: [...], privacyWordsFile: null, closeSec: 20 }`), `schema/video.schema.json`, `templates/project/` (a `packaging/upload.json` template)

**Interfaces:**
- `packaging/upload.json`: `{ title, description: "description.md", thumbnail, chapters, pinned, synthetic: { answer: "yes" | "no", why } }`.
- `yt packaging chapters` writes chapter lines from the scenes and timeline times (starts at 0:00, at least 3, each at least 10 s, per the platform's rules).
- `yt packaging check`: each rule of Review Focus 4, the spoken disclosure checked against the cut's voice lines and timeline times (spoken before the last `closeSec`, never the last voiced words), vendor and model names from `vendorNames` plus `privacy.blurWords` plus the runtime name, privacy words from the owner's file outside the repo, and the thumbnail at 1280x720 with a 320x180 preview written for the phone check.
- `/yt:voiceover` and `/yt:packaging` are owner-typed skills.

- [ ] Tests: one per failure in Review Focus 4, plus a clean set passing; chapters follow the rules or name the scene too short. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Add the packaging check, chapters, and the voiceover and packaging skills`.

### Task 52: `yt shipped` and the measure snapshot

**Files:**
- Create: `tools/measure/measure.mjs` (`yt shipped <video-id> | --clear`, `yt measure [--label 48h|7d]`), `tools/measure/lib/{retention,dips}.mjs`, tests
- Modify: `scout/src/yt/analytics.ts` + `scout/src/index.ts` + `scout/justfile` (`video-detail <id>`: fetch one video's retention, traffic and stats, print them as JSON), `scout` vitest, `tools/yt/lib/dispatch.mjs` (`video-detail` in the scout recipes), `tools/yt/test/undo.test.mjs` (`yt shipped` prints its undo), `config/defaults.json` (`measure: { dipPoints: 5, windowSec: 5 }`)

**Interfaces:**
- `yt shipped <video-id>` links the pitch in `video.json` to the upload (through the scout), writes `measure/shipped.json` `{ videoId, at }`, prints when the 48 h and 7 d readings are due, and its undo.
- `yt measure` runs the scout's `video-detail`, then writes `measure/<label>.json`: the retention curve in seconds and timeline time, average view percentage, impressions and click rate (marked partial before 3 days), and the dips and replay rises mapped to beats with `timelineStarts` of the final cut.
- A dip: the curve falls more than `dipPoints` within `windowSec`, after the first 3% of the video.

- [ ] Tests (fake scout output): the curve maps ratio to seconds to beats; a 6-point fall at 1:12 names the beat at 1:12; a rise is a replay; a 48 h reading marks impressions partial; shipped prints its undo; the scout's `video-detail` with a stubbed fetch. Run. Expected: FAIL.
- [ ] Implement. `npm test` and the scout's `just test`. Expected: all pass.
- [ ] Commit `Link the upload and keep dated measure readings mapped to beats`.

### Task 53: Proposals and `/yt:after-publish`

**Files:**
- Create: `tools/measure/lib/proposals.mjs`, test, `skills/after-publish/SKILL.md`, `docs/how-to/measure-a-video.md`
- Modify: `tools/measure/measure.mjs` (`yt measure propose`), `tools/doctor/lib/checks.mjs` (analytics connected and the reach report job exists before the first upload)

**Interfaces:**
- Each reading appends its findings (dip at a beat with the beat's `shows`, peak kind and length) to `<outputBase>/measure-notes.jsonl`. `yt measure propose` groups them by kind; a kind seen in two videos becomes a proposal (`story.thresholds.plainFootageSec 6 -> 5: dips at plain footage over 5 s in <video A> 1:12 and <video B> 0:48`). Proposals are printed and written to `measure/proposals.md`; config is never changed by the tool.
- `/yt:after-publish` (owner-typed): at 48 h and 7 d, runs the reading, shows dips and replays by timeline time with the beat and its frame from the storyboard, and the proposals; applies a change to `config/defaults.json` only on the owner's yes, as a commit.

- [ ] Tests: one video's dip is a note, not a proposal; two videos give one proposal naming both; config untouched; doctor fails when no reach job exists. Run. Expected: FAIL.
- [ ] Implement. `npm test`. Expected: all pass.
- [ ] Commit `Turn repeated findings into proposals and add the after-publish skill`.

### Task 54: v1 acceptance on the sample

- [ ] The owner records one 30 s clip reading the sample's `voiceover.txt` into `sample/voice/` (tests use a `say` fixture only; it never goes into a video).
- [ ] `yt audio cleanup`, `loudness --fix`, `transcribe`, `script-check`, `retime --write`, `captions`, then `yt storyboard` and the owner's approval, then `yt build --resolve`, with the owner's yes for the Resolve import, their own project closed first (the Phase 3 deferral).
- [ ] Expected: a new timeline in Resolve with the voice track and real-voice captions, offline 0, markers N of N, QA gate passing, storyboard approved for this cut. The final line of `yt build` names the timeline.
- [ ] Phase review: one fresh reviewer on the Phase 7 range with this section's Review Focus; Critical and Important fixed in one pass with a failing test first; minors to the ledger. Then the whole-branch summary for the owner, and the merge question.
