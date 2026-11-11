# 0002. Runtime spike results

Status: accepted
Date: 2026-11-08 (Resolve check 2026-11-09)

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

Passed on the App Store build. The spike wrote two 3-second test clips (ffmpeg `testsrc2` and `sine`, 25 fps, under `~/Movies/yt/spike/`), a hand-written FCPXML 1.9 with both clips on the spine, and a small Lua file naming the FCPXML, the timeline name, the report path and two markers. A copy of the import script, called `yt_import.lua`, went into the build's sandboxed script folder (`~/Library/Containers/com.blackmagic-design.DaVinciResolveLite/Data/Library/Application Support/Fusion/Scripts/Utility`). An `osascript` click through System Events on Workspace > Scripts > yt_import ran it. The plain Scripts path worked, so the Utility submenu path was not needed. The report:

```
first_project=<the owner's open project>
first_saved=true
project=yt-spike
frames=150
items=2
offline=0
markers=2 of 2
spike_saved=true
first_reopened=yes
```

The App Store build reads and writes under `~/Movies`, and a script it runs may switch projects. The script saves the open project first, works in a project of its own, and reopens the first project at the end.

Decision: the menu import stays the default, and the manual import is the fallback. The ported script keeps the save, switch and reopen steps, and it takes its paths from config.

Update 2026-11-12: the import and prune no longer switch projects. They refuse when another project is open and name both projects (see [import-into-resolve.md](../how-to/import-into-resolve.md)). `yt doctor --resolve-smoke` does the same: it runs only when the `yt-smoke` project is open. No Resolve script switches projects.

### 6. Hook ask in bypass mode

Tested 2026-11-09 after the branch review. In a headless session in bypass mode, a hook answering `ask` on `git push` stopped the push. There was nobody to ask, so the call was blocked and the session saw the reason. Whether an interactive session in bypass mode shows the prompt or blocks it has not been checked. Either way the push doesn't go through without the owner.

Decision: keep `ask` for pushes. When the owner first pushes from a video folder in an interactive bypass session, note what happens here.

## Consequences

The plan stands as written. Hook wiring is generated with absolute paths, the manifest is generated, the prefix stays the same, and the Resolve menu import is the default.
