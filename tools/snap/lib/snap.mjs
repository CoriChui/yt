// Versioned backups of a video's contract files, in <video>/.history/<time>-<label>/ with a manifest.json.
// Pure file work: no network, nothing outside the video folder.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { dirname, join, relative, resolve, sep } from 'node:path'

export const HISTORY = '.history'
// what a snapshot takes when no files are named (only those that exist)
export const CONTRACT_FILES = ['cut.json', 'motion.json', 'brief.md', 'editor-notes.md', 'voice-draft.json', 'packaging/candidates.json', 'hook/candidates.json']

const pad = (n, w = 2) => String(n).padStart(w, '0')
/** Local time as YYYYMMDD-HHMMSS. */
export const stampOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
export const cleanLabel = (s) => String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9._]+/g, '-').replace(/^-+|-+$/g, '')
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16)

/** A path inside the video folder as a relative path, or throws. */
function inside(root, p) {
  const abs = resolve(root, p)
  const rel = relative(root, abs)
  if (!rel || rel.startsWith('..') || rel.split(sep)[0] === HISTORY) throw new Error(`${p} is not a file inside the video folder`)
  return rel.split(sep).join('/')
}

function freshDir(root, stamp, label) {
  const base = join(root, HISTORY, `${stamp}-${label}`)
  let dir = base
  for (let k = 2; existsSync(dir); k++) dir = `${base}-${k}`
  return dir
}

/**
 * Copies files (default: the contract files that exist) into a new snapshot. Returns { id, dir, files } or throws on a bad
 * label or a named file that is missing. An empty set (no contract file yet) returns { id: null, files: [] }.
 */
export function takeSnap(root, label, files = [], { now = new Date(), at = null } = {}) {
  const lab = cleanLabel(label)
  if (!lab) throw new Error('give the snapshot a label (what you are about to change, e.g. before-c150)')
  const rels = files.length ? files.map((f) => inside(root, f)) : CONTRACT_FILES.filter((f) => existsSync(join(root, f)))
  for (const r of rels) if (!existsSync(join(root, r)) || !statSync(join(root, r)).isFile()) throw new Error(`${r} does not exist`)
  if (!rels.length) return { id: null, dir: null, files: [] }
  const dir = freshDir(root, stampOf(at ?? now), lab)
  const manifest = { label: lab, at: (at ?? now).toISOString(), files: [] }
  for (const r of rels) {
    mkdirSync(dirname(join(dir, r)), { recursive: true })
    copyFileSync(join(root, r), join(dir, r))
    manifest.files.push({ path: r, sha: sha(join(root, r)) })
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  return { id: dir.slice(join(root, HISTORY).length + 1), dir, files: manifest.files }
}

/** Snapshots, newest first: [{ id, label, at, files: [{path, sha}] }]. A folder with no readable manifest is skipped. */
export function listSnaps(root, { file = null } = {}) {
  const base = join(root, HISTORY)
  if (!existsSync(base)) return []
  const out = []
  for (const d of readdirSync(base, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    try {
      const m = JSON.parse(readFileSync(join(base, d.name, 'manifest.json'), 'utf8'))
      out.push({ id: d.name, label: m.label, at: m.at, imported: !!m.imported, files: m.files ?? [] })
    } catch { /* not a snapshot */ }
  }
  const keep = file ? out.filter((s) => s.files.some((f) => f.path === inside(root, file))) : out
  return keep.sort((a, b) => (a.id < b.id ? 1 : -1))
}

/** A snapshot by its full id, or by a unique label or id prefix ("c108", "20261212"). The newest match wins for a label. */
export function findSnap(root, ref) {
  const all = listSnaps(root)
  const exact = all.find((s) => s.id === ref)
  if (exact) return exact
  const hits = all.filter((s) => s.label === cleanLabel(ref) || s.id.startsWith(ref))
  if (!hits.length) throw new Error(`no snapshot "${ref}" (yt snap list)`)
  return hits[0]
}

/** The unified diff of a snapshot's file against the video's file now: '' when equal. */
export function diffSnap(root, ref, file) {
  const s = findSnap(root, ref)
  const rel = inside(root, file)
  if (!s.files.some((f) => f.path === rel)) throw new Error(`${rel} is not in ${s.id}`)
  const now = join(root, rel)
  const r = spawnSync('diff', ['-u', '--label', `${s.id}/${rel}`, '--label', `now/${rel}`, join(root, HISTORY, s.id, rel), existsSync(now) ? now : '/dev/null'], { encoding: 'utf8' })
  return r.stdout
}

/**
 * Puts a snapshot's files back. What is there now is snapshotted first under before-restore-<label>, so a restore can be undone.
 * files limits it to some of the snapshot's files. Returns { restored, undo }.
 */
export function restoreSnap(root, ref, files = [], opts = {}) {
  const s = findSnap(root, ref)
  const want = files.length ? files.map((f) => inside(root, f)) : s.files.map((f) => f.path)
  for (const r of want) if (!s.files.some((f) => f.path === r)) throw new Error(`${r} is not in ${s.id}`)
  const here = want.filter((r) => existsSync(join(root, r)))
  const undo = here.length ? takeSnap(root, `before-restore-${s.label}`, here, opts) : { id: null }
  for (const r of want) {
    mkdirSync(dirname(join(root, r)), { recursive: true })
    copyFileSync(join(root, HISTORY, s.id, r), join(root, r))
  }
  return { restored: want, undo: undo.id }
}

// ---- one-off import of the sibling backups an older video folder grew ----

/** "cut.before-c108.json" -> { target: "cut.json", label: "before-c108" }; "candidates.old-2026-before-x.json" -> label "old-2026-before-x". */
export function parseSibling(name) {
  const m = /^(.+?)\.((?:before|old)-[^.]+(?:\.[^.]+)*?)(\.[A-Za-z0-9]+)$/.exec(name)
  if (!m) return null
  return { target: `${m[1]}${m[3]}`, label: cleanLabel(m[2]) }
}

/** Sibling backup files of the contract files (root and one level down), as [{ file, target, label, mtime }]. */
export function findSiblings(root) {
  const out = []
  for (const dir of ['', ...readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name)]) {
    let names = []
    try { names = readdirSync(join(root, dir), { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name) } catch { continue }
    for (const n of names) {
      const p = parseSibling(n)
      if (!p) continue
      const target = dir ? `${dir}/${p.target}` : p.target
      if (!CONTRACT_FILES.includes(target)) continue
      const file = dir ? `${dir}/${n}` : n
      out.push({ file, target, label: p.label, mtime: statSync(join(root, file)).mtime })
    }
  }
  return out.sort((a, b) => a.mtime - b.mtime || (a.file < b.file ? -1 : 1))
}

/**
 * Imports sibling backups as snapshots, one per label (the files of one label share a snapshot, dated by the oldest
 * of them). The originals stay where they are. apply false only reports. A label already imported is skipped.
 */
export function importSiblings(root, { apply = false } = {}) {
  const groups = new Map()
  for (const s of findSiblings(root)) {
    if (!groups.has(s.label)) groups.set(s.label, [])
    groups.get(s.label).push(s)
  }
  const have = new Set(listSnaps(root).filter((s) => s.imported).map((s) => s.label))
  const plan = [...groups].map(([label, items]) => ({ label, at: items[0].mtime, items, done: have.has(label) }))
  if (!apply) return { plan, made: [] }
  const made = []
  for (const g of plan) {
    if (g.done) continue
    const dir = freshDir(root, stampOf(g.at), g.label)
    const manifest = { label: g.label, at: g.at.toISOString(), imported: true, files: [] }
    for (const it of g.items) {
      mkdirSync(dirname(join(dir, it.target)), { recursive: true })
      copyFileSync(join(root, it.file), join(dir, it.target))
      manifest.files.push({ path: it.target, sha: sha(join(root, it.file)), from: it.file })
    }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    made.push(dir.slice(join(root, HISTORY).length + 1))
  }
  return { plan, made }
}
