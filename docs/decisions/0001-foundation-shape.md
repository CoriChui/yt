# 0001. Shape of the foundation

Status: accepted
Date: 2026-11-08

## Context and problem

Episode 1 grew a working video pipeline inside its own project. Its tools were tied to that project: one session name, one Keychain account, one output folder, game-only scenes and rules. The owner wants every future video, on any topic, to reuse what was learned without copying and patching tools each time. Each video gets its own folder, which the owner creates and opens by hand.

## Options

1. Load this repo live as a plugin directory, through the user settings (a local-directory marketplace, loaded in place). The first version used an environment variable set in the shell profile; that missed any session started without the profile, so `./install` now writes the settings entries instead and the variable is only a fallback. Every session sees it; a fix lands everywhere at the next session start; nothing is copied.
2. Symlink the skills and agents into the user-level skills and agents folders. No env var, but no namespace, and hooks are managed apart.
3. Install from a local plugin marketplace. Versioned, but every install is a copy, so each fix needs an update step.

A constraint shapes all three: the agent runtime's name and its instructions filename must never appear in anything committed. Every file the runtime needs under such a name (plugin manifest, hook wiring, the per-video instructions file) is generated and untracked.

## Decision

Option 1. The repo uses neutral folders (`bin/`, `tools/`, `skills/`, `agents/`, `hooks/`). `./install` generates the plugin manifest with the name `yt`, the hook wiring with absolute paths, a one-plugin marketplace file, the user settings entries that load the repo in every session, and a shell profile block that puts `bin/` on PATH. Skills are called as `/yt:<stage>`; the shell tool is `yt <tool>`. Each video folder holds a `video.json`, and the tools find it by walking up from the current folder. `yt init` writes a small untracked instructions file in the video folder that imports this repo's `AGENTS.md` and then the video's own `AGENTS.md`.

The runtime checks behind this are recorded in ADR 0002.

## Consequences

- The video skills show up in every session, not only in video folders. Skills that act on files run only when typed; the guard hooks do nothing outside video folders and this repo.
- The skills load from the user settings, so an app or another shell gets them too. `yt doctor` reports a machine where the entries are missing or point at another folder. A plugin named `yt` from the old plugin-dir variable still wins over the settings one, so old shells keep working.
- Changes to the foundation reach every video at once. A change that breaks an older video shows up there too, so tools keep old cut lists working or fail with a clear message.
