# Scout move: design

Date: 2026-11-09. Status: approved by the owner on 2026-11-09. Lives at `workspace/features/scout-move/spec.md` on `feature/scout-move` in the video-editing repo once that branch exists.

## Why

Everything the owner types should use one prefix: `/yt:<stage>` and `yt <tool>`. The idea scout lives in its own repo (`~/Desktop/web/youtube/brainstorm`) with its own `/scout` command and `just` recipes, so scouting is a second, unprefixed toolset that only works from that folder. The owner wants the scout's code and scripts packed into the `yt` slash commands so it runs from any folder.

This reverses the yt-foundation non-goal "Merging the brainstorm scout into this repo". That line gets replaced by a pointer to this spec.

## Goals

- The scout's code lives in this repo at `scout/` and keeps its own stack (TypeScript through tsx, better-sqlite3, vitest, its own `package.json`).
- Skills, each `disable-model-invocation: true` so they only run when typed:
  - `/yt:scout`: collect, read the pack and the channel profile, write and save pitches, present them for verdicts (today's `/scout` text).
  - `/yt:outliers <search>...`: run the outlier finder once per search, import, list the top results by score.
  - `/yt:check-idea <idea>`: demand, crowding, channel rules and packaging check, ending in one draft pitch the owner saves.
  - `/yt:verdict <id> <taken|skipped|liked> <reason>`, `/yt:suggest <topic>`, `/yt:made <topic>`, `/yt:shipped <id> <video>`.
- Every skill calls `yt scout <command> ...`. The `yt` dispatcher is already on PATH and resolves `scout/` relative to itself, then runs the scout's entry point with `scout/` as the working folder (its config and data paths are relative). So the skills work from any folder and no committed file needs the runtime's plugin-root variable, whose name breaks the naming rule.
- One outlier finder: the scout's `OUTLIER_FINDER` defaults to `yt outliers` once it is ported. Until then it is set to the NES project's finder by absolute path in the scout's `.env`. The current relative default breaks after the move and is removed.
- `./install` runs `npm ci` in `scout/`.
- `yt pitch` and `yt init` read the scout database at its new path.

## Non-goals

- Porting the scout to plain JavaScript or `node:test`.
- Changing what the scout collects, ranks or gates.
- A scheduler. Nothing runs unattended today, and nothing will.

## Constraints

- The vendor word and the runtime's name never appear in committed files, commit messages or branch names (this repo's rule). The scout's unattended API pitch writer uses the vendor's SDK and names it in code, config and docs, so it is removed in the move (see Approaches). The session flow never used it.
- Secrets stay where they are today: the scout's untracked `.env` and the Keychain. They are never printed or committed.
- `scout/data/` (database, finder cache, pack) and `scout/.env` stay untracked. Because the plugin loads live from this repo, `scout/data` is a stable path. A marketplace install would copy the plugin and lose it, so a marketplace install is out of scope.
- Commits need the owner's yes each time. Nothing is pushed.

## Approaches

1. **Copy the current files in, drop the API pitch writer (picked).** The `scout/` code is a snapshot of brainstorm main. The brainstorm repo stays on disk, read only, as the history. Clean for the vendor-word rule.
2. Move with `git subtree` to keep history. The history carries the vendor word in dozens of commits, which breaks this repo's rule and can't be fixed without rewriting it.
3. Keep the scout separate and only add skills that call into it. Smallest change, but the code isn't packed into the commands, which is what the owner asked for.

## Steps (for the plan)

Done in brainstorm (main at 26ab3a9, 199 tests pass, no vendor word in any tracked file):

1. Branches merged to main, config committed.
2. API pitch writer removed. Shared helpers now in `src/pitch/evidence.ts`, `src/pitch/rank.ts`, `src/yt/recent.ts`. The two old design folders that described it are deleted (history keeps them).
3. `OUTLIER_FINDER` is required, takes a path or a command (`yt outliers`), expands `~`. No relative default.
4. `bin/scout <recipe>` runs any recipe from any folder and follows symlinks. Checked from an unrelated folder: `bin/scout pack` and a real `bin/scout find-outliers` both work.

Left, in video-editing:

5. The yt-foundation work is committed first, so `feature/scout-move` starts from it.
6. Copy brainstorm main's tracked files into `scout/` with `git archive`, then move (not copy) `data/` and `.env` across untracked, so they live in one place.
7. `yt scout <recipe>` in the dispatcher, the skills, `npm ci` in install, `yt pitch` and `yt init` on `scout/data/scout.db`, the non-goal line replaced.
8. Brainstorm side, after 7: retire its `/scout` command and add a README pointing to `video-editing/scout/`.
9. Check: the vendor-word grep over tracked files is empty; the scout suite and the foundation suite pass; `/yt:scout` runs from an unrelated folder.

## Left to the builder

The skill wording and the commit order.
