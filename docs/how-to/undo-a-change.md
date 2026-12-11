# Undo a change to the cut, the motion list or the packaging

`yt snap` keeps copies of the contract files in `.history/` inside the video folder (git ignores it). Use it instead of copying `cut.json` to `cut.before-<something>.json` next to it.

Before you rewrite a contract file:

```
yt snap before-c150
```

With no file names it copies the ones that exist: `cut.json`, `motion.json`, `brief.md`, `editor-notes.md`, `voice-draft.json`, `packaging/candidates.json`, `hook/candidates.json`. To copy only some, name them: `yt snap before-c150 cut.json editor-notes.md`.

Look at what you have, and what changed:

```
yt snap list
yt snap list --file cut.json
yt snap diff before-c150 cut.json
```

Put a file back (or all of them):

```
yt snap restore before-c150 cut.json
```

A restore snapshots the current files first, under `before-restore-<label>`, so it can be undone with another restore. A snapshot is named by its id (`20261212-103005-before-c150`), its label (the newest one with that label) or an id prefix.

## Old folders with sibling backups

A folder that already has `cut.before-c108.json`, `editor-notes.before-r46.md` or `candidates.old-...-before-a2.json` can bring them in once:

```
yt snap import-siblings          # lists what it would import
yt snap import-siblings --apply  # copies them into .history/, grouped by label
```

It copies, the originals stay. Delete them yourself when you are happy.

Code: `tools/snap/`.
