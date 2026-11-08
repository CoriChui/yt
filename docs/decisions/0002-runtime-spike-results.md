# 0002. Runtime spike results

Status: accepted (Resolve check pending)
Date: 2026-11-08

## Context

The foundation design (ADR 0001) rests on five things the research could not confirm. They were tested with throwaway files in an untracked `spike/` folder and headless sessions of the agent runtime, version 2.1.319. "The runtime" below means that agent runtime; the plugin manifest folder, the plugin-dir environment variable and the instructions filename are built from its name at run time and are not written here.

## Results

### 1. Plugin directory and the `yt` prefix

A plugin directory loads both from the plugin-dir environment variable and from the `--plugin-dir` flag. With a manifest that says `"name": "yt"`, a skill in `skills/ping/` is called as `/yt:ping`. Without a manifest the prefix is the folder name (`plugin:ping` for a folder named `plugin`), so `/yt:ping` does not exist.

Decision: `install` writes the manifest (name `yt`) as an untracked generated file. The env var in the shell profile is the way sessions load the foundation.

### 2. Hook deny in the owner's permission modes

A PreToolUse hook on `Bash` in the plugin's `hooks/hooks.json` that prints

```json
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"..."}}
```

blocked the command in default mode and in bypass mode. The session saw the reason. Exit 0 with no output means no decision. `permissionDecision` also takes `allow`, `ask` and `defer`.

Decision: guards use this format. Plugin hooks are enough; nothing goes into the owner's global settings.

### 3. PATH inside hooks

A hook command given as a bare name resolved, because the hook process inherits the PATH of the runtime process. That only holds when the runtime was started from a shell whose profile adds `bin/`. A session started another way (an app, a different shell) would fail open.

Decision: the generated hooks file uses absolute paths to `node` and to `hooks/guard.mjs`, as planned.

### 4. Instructions import from outside the folder

An untracked instructions file in a video folder with the two lines `@<foundation>/AGENTS.md` and `@AGENTS.md` loaded both files in a headless session. Both sentinel rules were followed. No approval prompt showed in headless mode; an interactive session may ask once per folder for the outside import.

Decision: `yt init` writes that two-line file.

### 5. Resolve 20.2.2 menu import

Pending. Resolve was open with the owner's work when the spike ran, so the test waits for the owner's go-ahead. Until it passes, the manual import is the fallback.

## Consequences

The plan stands as written. Hook wiring is generated with absolute paths; the manifest is generated; no change to the prefix.
