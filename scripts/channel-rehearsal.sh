#!/bin/bash
# Rehearsal of `yt channel migrate agent-devlog` on a scratch copy of the real data. Nothing real is written.
#
# usage: scripts/channel-rehearsal.sh <scratch-dir>      (the scratch dir must be empty or new, and outside this repo)
#
# What it does:
#   1. builds a scratch foundation: `git archive HEAD` of this repo into <scratch>/foundation (the migration finds its folders
#      from the code's own location, so a scratch HOME alone would still edit the real scout/.env and scout/data)
#   2. copies the scout data folder into <scratch>/foundation/scout/data, and the ideas, brand, ranks and ledger paths into
#      <scratch>/home/Movies/yt/ (cp -Rp; the originals are only read)
#   3. writes <scratch>/foundation/scout/.env with the real file's KEY NAMES, each with a placeholder value. DATA_DIR keeps its
#      value (a path), except one that names the real data folder, which is pointed at the scratch copy. No value is read out,
#      printed or logged.
#   4. runs the scratch foundation's own bin/yt channel migrate agent-devlog, as a dry run, then with --apply, with
#      HOME=<scratch>/home
#   5. prints, before and after: file counts and bytes of everything the migration moves, PRAGMA integrity_check of scout.db and
#      the row count of every table
#      A missing scout.db or ideas folder, or a running scout, stops the run before anything is copied (exit 2).
#   6. exits 1 on any difference (a dry run that changed something, counts, bytes, contents, integrity, row counts, or an old
#      copy left behind)
#
# Sources (env vars; defaults are the real paths, read only):
#   REHEARSAL_SCOUT_DATA   <repo main checkout>/scout/data      REHEARSAL_SCOUT_ENV  <main checkout>/scout/.env
#   REHEARSAL_MOVIES       ~/Movies/yt (ideas/, brand/, packaging-ledger.jsonl under it)
#   REHEARSAL_RANKS        $REHEARSAL_MOVIES/measure-ranks.jsonl
# Run it under: taskpolicy -c utility scripts/channel-rehearsal.sh <scratch-dir>
set -euo pipefail

die() { echo "channel-rehearsal: $*" >&2; exit 2; }

[ $# -eq 1 ] || die "usage: scripts/channel-rehearsal.sh <scratch-dir>"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO="$(cd "$HERE/.." && git rev-parse --show-toplevel)"
REPO="$(cd "$REPO" && pwd -P)"

# the main checkout of this repo (a worktree's scout/ has no data); the first worktree git lists
MAIN="$(git -C "$REPO" worktree list --porcelain | sed -n '1s/^worktree //p')"
SRC_DATA="${REHEARSAL_SCOUT_DATA:-$MAIN/scout/data}"
SRC_ENV="${REHEARSAL_SCOUT_ENV:-$MAIN/scout/.env}"
SRC_MOVIES="${REHEARSAL_MOVIES:-$HOME/Movies/yt}"
SRC_RANKS="${REHEARSAL_RANKS:-$SRC_MOVIES/measure-ranks.jsonl}"

# the scratch dir: new or empty, a real folder, not inside the repo
SCRATCH_ARG="$1"
PARENT="$(cd "$(dirname "$SCRATCH_ARG")" 2>/dev/null && pwd -P)" || die "the parent of $SCRATCH_ARG does not exist"
SCRATCH="$PARENT/$(basename "$SCRATCH_ARG")"
[ ! -L "$SCRATCH" ] || die "$SCRATCH is a symlink"
case "$SCRATCH/" in "$REPO"/*) die "$SCRATCH is inside the repo ($REPO)";; esac
if [ -e "$SCRATCH" ]; then
  [ -d "$SCRATCH" ] || die "$SCRATCH is not a folder"
  [ -z "$(ls -A "$SCRATCH")" ] || die "$SCRATCH is not empty"
fi

[ -d "$SRC_DATA" ] || die "no scout data folder at $SRC_DATA (REHEARSAL_SCOUT_DATA)"
[ -f "$SRC_ENV" ] || die "no scout env file at $SRC_ENV (REHEARSAL_SCOUT_ENV)"

# required sources: the migration moves these, so a rehearsal without them proves nothing
[ -f "$SRC_DATA/scout.db" ] || die "no scout.db in $SRC_DATA (REHEARSAL_SCOUT_DATA); nothing to rehearse"
[ -d "$SRC_MOVIES/ideas" ] || die "no ideas folder at $SRC_MOVIES/ideas (REHEARSAL_MOVIES); nothing to rehearse"

# a scout that is running makes the copy of its db unreliable (the real migration refuses too)
SCOUT_ROOT="$(cd "$SRC_DATA/.." && pwd -P)"
RUNNING=""
for f in "$SRC_DATA/scout.db" "$SRC_DATA/scout.db-wal" "$SRC_DATA/scout.db-journal"; do
  [ -e "$f" ] && { lsof -t -- "$f" >/dev/null 2>&1 && RUNNING=1; }
done
for pid in $(pgrep -f 'src/index\.ts' 2>/dev/null || true); do
  cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1 || true)"
  [ "$cwd" = "$SCOUT_ROOT" ] && RUNNING=1
done
[ -z "$RUNNING" ] || die "a scout is running (it has $SRC_DATA open); stop it and rerun"

mkdir -p "$SCRATCH"
FR="$SCRATCH/foundation"
HOME_S="$SCRATCH/home"
YT_S="$HOME_S/Movies/yt"
mkdir -p "$FR" "$YT_S"

echo "== scratch foundation: git archive HEAD ($(git -C "$REPO" rev-parse --short HEAD))"
git -C "$REPO" archive HEAD | tar -x -C "$FR"
# the packages are untracked; the scratch code reads the same ones
[ ! -d "$REPO/node_modules" ] || ln -s "$REPO/node_modules" "$FR/node_modules"

echo "== copying the originals (read only)"
mkdir -p "$FR/scout"
rm -rf "$FR/scout/data"
cp -Rp "$SRC_DATA" "$FR/scout/data"
copy_if() { # <source> <name under the scratch Movies/yt>
  if [ -e "$1" ]; then cp -Rp "$1" "$YT_S/$2"; else echo "   not there, skipped: $2"; fi
}
copy_if "$SRC_MOVIES/ideas" ideas
copy_if "$SRC_MOVIES/brand" brand
copy_if "$SRC_MOVIES/packaging-ledger.jsonl" packaging-ledger.jsonl
copy_if "$SRC_RANKS" measure-ranks.jsonl

# the helper goes to a file: macOS /bin/bash 3.2 can't parse a here-doc with backticks inside $( )
JS_FILE="$SCRATCH/rehearsal-helper.mjs"
cat > "$JS_FILE" <<'JSEOF'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const [mode, ...args] = process.argv.slice(2)

if (mode === 'env') {
  // key names only; every value becomes a placeholder. DATA_DIR keeps its value (a path), repointed when it names the real data folder.
  const [src, dst, realData, scratchData] = args
  const keep = []
  for (const line of readFileSync(src, 'utf8').split('\n')) {
    const m = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=(.*)$/.exec(line)
    if (!m) continue
    if (m[1] !== 'DATA_DIR') { keep.push(`${m[1]}=placeholder`); continue }
    const bare = m[2].trim().replace(/^(['"])(.*)\1$/, '$2')
    let same = false
    try { same = realpathSync(resolve(join(src, '..'), bare)) === realpathSync(realData) } catch {}
    keep.push(`DATA_DIR=${same && bare !== '' ? scratchData : m[2].trim()}`)
  }
  writeFileSync(dst, keep.join('\n') + (keep.length ? '\n' : ''))
  console.log(`   scout/.env: ${keep.length} keys, values are placeholders`)
} else if (mode === 'stats') {
  const [scratch, which, out] = args
  const data = join(scratch, 'foundation', 'scout', 'data')
  const yt = join(scratch, 'home', 'Movies', 'yt')
  const own = which === 'after'
  const dataBase = own ? join(data, 'agent-devlog') : data
  const ytBase = own ? join(yt, 'channels', 'agent-devlog') : yt
  const groups = {
    'scout-data': ['scout.db', 'forecasts.jsonl', 'pack.md', 'finder'].map((n) => [n, join(dataBase, n)]),
    ideas: [['ideas', join(ytBase, 'ideas')]],
    brand: [['brand', join(ytBase, 'brand')]],
    ledger: [['packaging-ledger.jsonl', join(ytBase, 'packaging-ledger.jsonl')]],
    ranks: [['measure-ranks.jsonl', join(ytBase, 'measure-ranks.jsonl')]],
  }
  const result = { groups: {}, integrity: null, tables: {} }
  for (const [name, items] of Object.entries(groups)) {
    const entries = []
    const walk = (abs, rel) => {
      const st = lstatSync(abs)
      if (st.isDirectory()) for (const n of readdirSync(abs).sort()) walk(join(abs, n), `${rel}/${n}`)
      else entries.push([rel, st.size, createHash('sha256').update(readFileSync(abs)).digest('hex')])
    }
    for (const [rel, abs] of items) if (existsSync(abs)) walk(abs, rel)
    entries.sort((a, b) => (a[0] < b[0] ? -1 : 1))
    const digest = createHash('sha256').update(entries.map((e) => `${e[0]}\0${e[2]}`).join('\n')).digest('hex')
    result.groups[name] = { files: entries.length, bytes: entries.reduce((n, e) => n + e[1], 0), digest }
  }
  const dbFile = join(dataBase, 'scout.db')
  if (existsSync(dbFile)) {
    // plain path: Node 22.14 cannot open a file: URL string; drop the -wal/-shm a read-only open leaves behind
    const made = ['-wal', '-shm'].map((x) => dbFile + x).filter((f) => !existsSync(f))
    const db = new DatabaseSync(dbFile, { readOnly: true })
    result.integrity = db.prepare('PRAGMA integrity_check').all().map((r) => r.integrity_check).join('; ')
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
      try { result.tables[name] = db.prepare(`SELECT count(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n } catch (e) { result.tables[name] = `error: ${e.message}` }
    }
    db.close()
    for (const f of made) rmSync(f, { force: true })
  }
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n')
  console.log(`-- ${which}`)
  for (const [name, g] of Object.entries(result.groups)) console.log(`   ${name.padEnd(10)} ${String(g.files).padStart(6)} files ${String(g.bytes).padStart(12)} bytes`)
  console.log(`   scout.db integrity_check: ${result.integrity ?? '(no scout.db)'}`)
  for (const [t, n] of Object.entries(result.tables)) console.log(`   rows ${t}: ${n}`)
} else if (mode === 'compare') {
  const [aFile, bFile, label] = args
  const a = JSON.parse(readFileSync(aFile, 'utf8'))
  const b = JSON.parse(readFileSync(bFile, 'utf8'))
  const diffs = []
  for (const k of new Set([...Object.keys(a.groups), ...Object.keys(b.groups)])) {
    const x = a.groups[k]; const y = b.groups[k]
    if (!x || !y || x.files !== y.files || x.bytes !== y.bytes) diffs.push(`${k}: ${x?.files} files ${x?.bytes} bytes -> ${y?.files} files ${y?.bytes} bytes`)
    else if (x.digest !== y.digest) diffs.push(`${k}: same counts, different contents`)
  }
  for (const r of [a, b]) if (r.integrity !== null && r.integrity !== 'ok') diffs.push(`integrity_check says ${r.integrity}`)
  if ((a.integrity === null) !== (b.integrity === null)) diffs.push('scout.db is missing on one side')
  for (const t of new Set([...Object.keys(a.tables), ...Object.keys(b.tables)])) if (a.tables[t] !== b.tables[t]) diffs.push(`table ${t}: ${a.tables[t]} -> ${b.tables[t]} rows`)
  if (diffs.length) { console.log(`DIFFERENT (${label}):`); for (const d of diffs) console.log(`   ${d}`); process.exit(1) }
  console.log(`same (${label})`)
} else if (mode === 'oldgone') {
  // after the apply, nothing the migration moves is left at the old place
  const [scratch] = args
  const data = join(scratch, 'foundation', 'scout', 'data')
  const yt = join(scratch, 'home', 'Movies', 'yt')
  const left = [...['scout.db', 'forecasts.jsonl', 'pack.md', 'finder'].map((n) => join(data, n)), ...['ideas', 'brand', 'packaging-ledger.jsonl', 'measure-ranks.jsonl'].map((n) => join(yt, n))].filter(existsSync)
  if (left.length) { console.log(`old copies still there: ${left.map((p) => p.slice(scratch.length + 1)).join(', ')}`); process.exit(1) }
  console.log('old copies are gone')
}
JSEOF
run_js() { node --disable-warning=ExperimentalWarning "$JS_FILE" "$@"; }

echo "== scout/.env (key names only)"
run_js env "$SRC_ENV" "$FR/scout/.env" "$SRC_DATA" "$FR/scout/data"

YT_BIN="$FR/bin/yt"
yt() { env HOME="$HOME_S" YT_PROJECT= "$YT_BIN" "$@"; }

echo "== before"
run_js stats "$SCRATCH" before "$SCRATCH/before.json"

echo "== dry run: yt channel migrate agent-devlog"
yt channel migrate agent-devlog
run_js stats "$SCRATCH" before "$SCRATCH/before-after-dry-run.json" >/dev/null
STATUS=0
run_js compare "$SCRATCH/before.json" "$SCRATCH/before-after-dry-run.json" "a dry run writes nothing" || STATUS=1

echo "== apply: yt channel migrate agent-devlog --apply"
yt channel migrate agent-devlog --apply

echo "== after"
run_js stats "$SCRATCH" after "$SCRATCH/after.json"
run_js compare "$SCRATCH/before.json" "$SCRATCH/after.json" "before and after the migration" || STATUS=1
run_js oldgone "$SCRATCH" || STATUS=1

if [ "$STATUS" -ne 0 ]; then echo "== REHEARSAL FAILED: something differs, do not run the real migration" >&2; exit 1; fi
echo "== rehearsal clean: nothing differs. Scratch copy is at $SCRATCH"
