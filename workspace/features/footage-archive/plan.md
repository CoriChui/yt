# yt archive: build plan

Goal: `yt archive plan | push | clean | status | restore`, as in spec.md. Built natively, test first, one reviewer at the end.

Every path in a plan or a manifest is relative to the home folder, which is also the object key.

## Global rules

- Unsure means upload. Only a proven rebuildable file goes without one.
- No pattern ever deletes. `clean` unlinks the plan's own paths one by one.
- The key goes only into the rclone child's environment. Endpoint and bucket come from `~/.config/yt/archive.json`. Neither is printed.
- Tests use a fake `rclone` and a fake `security` on PATH. No network.

## Task 1: what is in the folder (`tools/archive/lib/scan.mjs`, `sources.mjs`)

- `scan(output)` gives `[{ rel, size, mtimeMs, link }]`. Links are never followed, the tool's own plan and manifest are left out.
- `timelineSources(xml)` gives absolute paths (entities and URL-decoded).
- `references(values, bases)` gives `{ files, dirs }`: strings in the lists that name something on disk.
- Tests: a name with `&`, spaces, `%`, a Cyrillic letter; `file://localhost/`; a link to a folder isn't walked.

## Task 2: the label of each file (`classify.mjs`)

- `classify(...)` gives `{ upload, remove, why }` per file, in this order: link, hidden or key-like, timeline or final or referenced, held by an earlier push, node_modules, the exact names of preview and caption pieces, else upload.
- Keep (paths, Shorts) turns `remove` off and nothing else.
- Tests: each rule; a hand-made clip in a tool's folder; a piece that a list names; the seven keep files.

## Task 3: the plan (`plan.mjs`)

- `buildPlan(ctx)`, `planHash(plan)`, `writePlan`, `readPlan` (bad hash throws), `planText(plan)`.
- File: `<output>/archive/plan.json`. Counts: keep, upload, remove, stay. They add up to the files scanned.

## Task 4: the bucket (`bucket.mjs`)

- `settings(home)`, `credentials(service)`, `openBucket({...})` gives `{ push(paths), list(paths), pull(paths), copy(from, to), read(path) }`. `list` gives a Map of path to `{ size, md5 }`.
- Retries three times. A path with a line break is refused at plan time. An object with no md5 counts as not there.

## Task 5: push, clean, restore, status

- `push`: copy, md5 both sides, manifest merged with the last one, manifest uploaded.
- `clean`: every refusal in the spec, then unlink one by one (timelines last) with a size, mtime, identity and hash check before each, then empty folders, then the keep check, then the scratchpad entry.
- `restore`: from the local manifest or the bucket's. Skips same, never overwrites a different file, checks md5 after.
- `status [--all]`: read only.

## Task 6: wiring

`tools/archive/archive.mjs`, dispatch, defaults, schema, guard (clean asks, push, clean and restore are heavy), the raw rule in AGENTS.md with its CHANGED entry, `docs/how-to/archive-a-video.md`.

## Review focus

- A file that changes between push and clean. Expected: refused.
- A folder swapped for a link between plan and clean. Expected: nothing outside the output folder is touched.
- An upload that went through with no hash. Expected: not deleted.
- A second archive after the first clean. Expected: the manifest keeps the earlier files.
- A keep folder with a trailing slash, or a keep path that doesn't exist. Expected: the first works, the second refuses.
