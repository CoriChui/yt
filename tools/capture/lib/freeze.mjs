// A freeze: a plain copy of the tracked paths (config.capture.freeze.paths) as they are now, untracked and ignored
// files included, minus the names in freeze.exclude. Each path is copied under its base name in <dest>/files/
// (a second path with the same base name gets -2, -3). The copy clones on APFS, so it is fast and costs no disk at
// first. static also leaves a node_modules link where the original folder had one, so a build of the frozen copy
// finds its packages. commit also records, for each repo, the HEAD commit and a patch of the uncommitted changes.
// <dest>/freeze.json says what was frozen. Only node built-ins: the guard hook loads this.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** The tracked paths as absolute paths. */
export const trackedPaths = (freeze, root) => (freeze.paths ?? []).map((p) => (isAbsolute(p) ? resolve(p) : resolve(root, p)))

/** True when file is one of the tracked paths or inside one. */
export function isTracked(file, freeze, root) {
  const f = resolve(file)
  return trackedPaths(freeze, root).some((p) => {
    const rel = relative(p, f)
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  })
}

// Every file and link under one tracked path, with size and mtime. A missing path gives null.
function walk(abs, exclude) {
  let st
  try {
    st = statSync(abs)
  } catch {
    return null
  }
  const out = []
  const visit = (dir, rel) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (exclude.has(e.name)) continue
      const full = join(dir, e.name)
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) visit(full, r)
      else if (e.isFile() || e.isSymbolicLink()) {
        let s
        try {
          s = lstatSync(full)
        } catch {
          continue
        }
        out.push({ rel: r, full, size: s.size, mtime: s.mtimeMs, link: e.isSymbolicLink() })
      }
    }
  }
  if (st.isDirectory()) visit(abs, '')
  else out.push({ rel: '', full: abs, size: st.size, mtime: st.mtimeMs, link: false })
  return { dir: st.isDirectory(), files: out }
}

function scan(freeze, root) {
  const exclude = new Set(freeze.exclude ?? [])
  return trackedPaths(freeze, root).map((abs) => ({ abs, found: walk(abs, exclude) }))
}

function hashOf(scanned) {
  const h = createHash('sha1')
  for (const { abs, found } of scanned) {
    h.update(`${abs}\0${found ? (found.dir ? 'd' : 'f') : 'missing'}\n`)
    for (const f of found?.files ?? []) h.update(`${f.rel}\0${f.size}\0${f.mtime}\n`)
  }
  return h.digest('hex').slice(0, 16)
}

/** A short hash of every tracked file's path, size and mtime: two equal signatures mean nothing tracked changed. */
export const signature = (freeze, root) => hashOf(scan(freeze, root))

// Base names, with -2, -3 for a second and third path of the same name.
function asNames(paths) {
  const seen = new Map()
  return paths.map((p) => {
    const base = basename(p) || 'root'
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    if (n === 1) return base
    const dot = base.lastIndexOf('.')
    return dot > 0 ? `${base.slice(0, dot)}-${n}${base.slice(dot)}` : `${base}-${n}`
  })
}

function copyOne(f, to) {
  mkdirSync(dirname(to), { recursive: true })
  if (f.link) symlinkSync(readlinkSync(f.full), to)
  else copyFileSync(f.full, to, constants.COPYFILE_FICLONE)
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 })
}

// For each repo a tracked path is in: its top folder, HEAD, and a patch of the uncommitted changes in those paths.
function commits(entries, dest) {
  const repos = new Map()
  for (const e of entries) {
    if (!e.found) continue
    const cwd = e.found.dir ? e.abs : dirname(e.abs)
    let top
    try {
      top = git(['rev-parse', '--show-toplevel'], cwd).trim()
    } catch {
      continue
    }
    if (!repos.has(top)) repos.set(top, [])
    let real = e.abs
    try { real = realpathSync(e.abs) } catch {}
    repos.get(top).push(relative(top, real) || '.')
  }
  const out = []
  let n = 0
  for (const [repo, paths] of repos) {
    let head = null
    try {
      head = git(['rev-parse', 'HEAD'], repo).trim()
    } catch {}
    let patch = ''
    try {
      patch = head ? git(['diff', 'HEAD', '--binary', '--', ...paths], repo) : ''
    } catch {}
    const entry = { repo, head, paths, patch: null, dirty: patch.length > 0 }
    if (patch) {
      n++
      entry.patch = `repos/${n}.patch`
      mkdirSync(join(dest, 'repos'), { recursive: true })
      writeFileSync(join(dest, entry.patch), patch)
    }
    out.push(entry)
  }
  return out
}

/**
 * Freezes the tracked paths into dest (replaced when it exists). Returns the freeze.json record:
 * { card, side, at, kind, paths: [{ path, as, missing }], commits, files, bytes, signature }.
 * Throws only when nothing can be written; a missing tracked path is recorded, not an error.
 */
export function freezeState({ freeze, root, dest, card = null, side = null, at = new Date().toISOString() }) {
  const entries = scan(freeze, root)
  const names = asNames(entries.map((e) => e.abs))
  const part = `${dest}.part-${process.pid}`
  rmSync(part, { recursive: true, force: true })
  mkdirSync(join(part, 'files'), { recursive: true })
  let files = 0
  let bytes = 0
  const paths = entries.map((e, i) => {
    const as = names[i]
    const rec = { path: e.abs, as: `files/${as}`, missing: !e.found }
    if (!e.found) return rec
    const base = join(part, 'files', as)
    if (e.found.dir) mkdirSync(base, { recursive: true })
    for (const f of e.found.files) {
      copyOne(f, f.rel ? join(base, f.rel) : base)
      files++
      bytes += f.size
    }
    if (freeze.kind === 'static' && e.found.dir && existsSync(join(e.abs, 'node_modules'))) {
      symlinkSync(join(e.abs, 'node_modules'), join(base, 'node_modules'))
      rec.nodeModules = true
    }
    return rec
  })
  const record = {
    card, side, at, kind: freeze.kind ?? 'copy', paths,
    commits: freeze.kind === 'commit' ? commits(entries, part) : [],
    files, bytes, signature: hashOf(entries),
  }
  writeFileSync(join(part, 'freeze.json'), JSON.stringify(record, null, 2) + '\n')
  rmSync(dest, { recursive: true, force: true })
  mkdirSync(dirname(dest), { recursive: true })
  renameSync(part, dest)
  return record
}

/** A freeze's freeze.json, or null when it is missing or broken. */
export function readFreeze(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'freeze.json'), 'utf8'))
  } catch {
    return null
  }
}
