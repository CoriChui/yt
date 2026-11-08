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
- The brainstorm repo is read only: never run its scheduler, digest or anything that sends messages. Its database is opened with `sqlite3 -readonly`.
- Commits: the owner says yes to each one. Every task ends by showing the proposed message and file list and waiting. Never push.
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

## Phases 2 to 7 (outline; each gets task-level detail here before it starts)

### Phase 2: Hook stage
- Port `outliers` from nes-rebuild as `yt outliers` (copy class), with config for queries and a fixture path.
- Add `hook` to config: the angle families and lifts with sample sizes from `handoff/knowledge/story.md` sections 1a and 2 (mystery 2.86 n=14, result-show 2.0 n=20, warning 1.67 n=18, how-to 1.54 n=52, AI as headline 0.56 n=107, constraint and person about 1.1), marked provisional.
- `yt hook candidates` writes `hook/candidates.json` and `.md`: for each family a sentence, the facts it rests on (pitch evidence ids before recording, moment ids after), score from the table plus the three-signal check from the scout's `what-viewers-respond-to.md`, 2 to 3 titles, a first-20-seconds draft. A method question is scored as context.
- `yt hook check` drops candidates whose facts do not map to moment ids.
- `skills/hook/SKILL.md` (`/yt:hook`) runs both modes and hands the candidates to the existing bakeoff skill as a round of its own.
- Runnable result: `/yt:hook` on the sample project produces scored candidates and a bakeoff report.

### Phase 3: Rough-cut core
- Port `roughcut` (generalize): cut list schema in `schema/`, lint (prints timeline times beside source times), story checks with thresholds in config, coverage check against the scratchpad's Decisions list, honesty check, verify with the OCR helper and cache, focus with content-hash renders, captions overlay (ProRes 4444), FCPXML validated against a pinned DTD, preview, QA gate with waivers and `--changed`, `build` with per-step logs and timings, Resolve import with the manual fallback. The Lua script becomes `yt_import.lua` with paths from config. All outputs under `paths.output`.
- Port `motion` (generalize): engine, cache, Focus scene and neutral scenes only, Remotion pinned to one exact version.
- `/yt:build` skill and the editor, video-qa and critic agent definitions, plus the per-video `editor-notes.md` template.
- Knowledge skills: `story-principles` (story-director split: guardrails already in `AGENTS.md`, principles and evidence here, with the corrected hook rule), `video-qa` (ported from the user-level skill), and the Remotion usage skills installed from upstream at a pinned commit, not vendored.
- Guards landing here: 2 (timeline times), 3 (coverage), 4 (late element, loudness step, same graphic twice), 6 (line vs picture), 8 (safe ranges from verify).
- Runnable result: `yt build` on the sample cut list produces a Resolve timeline.

### Phase 4: Recording stack
- Port `obs` (Keychain service and account from `video.json`), `rec` (start, stop, status, check, preflight, watchdog; writes `state/recording.json` for the hooks), `marker` with the jsonl log and `yt marker undo`, `cast` and cast-to-video, the clean app-window capture with sound, the zellij layout and clean-env from config.
- New: `yt rec test` (guard 1) and the sandbox message "can't reach OBS from here" (guard 9). Doctor gains OBS checks.
- `/yt:record-prep` and `/yt:moments`; port `moments` with source adapters and a transcript fixture.
- Runnable result: record the sample's 2 to 3 minute session and mine its moments.

### Phase 5: Remaining guards
- Recalibrated still-picture rule on a labelled set (guard 5), the optional wall test for walled-agent series (guard 7), undo printed by every verdict or approval command (rest of guard 10; `yt marker undo` lands in phase 4), the waiver report for changed sources.

### Phase 6: Storyboard
- `yt storyboard`: HTML and PNG contact sheet, one frame per beat (verify proof frames, focus stills, motion stills, slates) with the voice line and the timeline time. `/yt:paper-edit` shows it, and offers the existing meme-finder user skill on the script when the owner asks.

### Phase 7: Audio, packaging, measure
- Port `audio` without chip (cleanup, loudness, transcribe, script-check) and add retime-to-voice and final captions. `/yt:voiceover`.
- `/yt:packaging` and `yt packaging check` (disclosure placement, no model name, privacy words, title length, outward text rules, synthetic-content answer recorded).
- `yt shipped`, `/yt:after-publish` with the Analytics API retention curve and the Reporting API for impressions and click rate, the retention-to-beat join, and threshold proposals. The reporting job is created before the first upload.
- v1 acceptance: the sample project runs from pitch to a Resolve timeline with captions and a passing gate, with an approved storyboard.
