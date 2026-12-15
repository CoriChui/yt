// The plan for `yt cut prune-resolve`. The Lua script only reads Resolve (an inventory of its timelines
// and Media Pool clips); every decision is made here, in plain JS, so it can be tested on fixture data.
// Rules: the newest N rough-cut timelines stay (the open one always stays); a timeline whose name does
// not look like a build stamp is never a candidate and its clips count as used; a clip is dropped only
// when nothing that stays uses it; a clip under a raw folder (paths.raw), or with no file path, is never dropped.
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'

/**
 * A build names its timeline "<cut name> YYYY-MM-DD HH:MM" (build-timeline.mjs). The import adds ":SS" when Resolve
 * already has that name (yt_import.lua), and "-2" on in the rare case that name is taken too, so both are optional.
 */
export const DEFAULT_PATTERN = '\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}(:\\d{2}(-\\d+)?)?$'

const STAMP = /(\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2}(?:-\d+)?)?)\s*$/

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A timeline's name without its build stamp (and the "draft " before it): "booth-retime-pvc 2026-12-03 22:10" is "booth-retime-pvc". */
export function prefixOf(name) {
  return String(name).replace(STAMP, '').replace(/\s+draft\s*$/, '').trim()
}

/**
 * Which list a timeline belongs to: "short:<n>" for "<long cut name> short <n> YYYY-MM-DD HH:MM" (by the name alone,
 * so a Short whose folder is gone still keeps its own count), or, without the long cut's name, for a name ending
 * " short <n> <stamp>" where <n> is one of the video's Shorts (shortNames). Any other name is a list by its prefix, so a long cut
 * whose own name holds the word "short" stays out of the Shorts' lists. Every other name is its own list, named by its
 * prefix (the name without the stamp and a "draft"), so a preview "x-pvp" never costs the cut "x-pvc" a timeline;
 * the long cut's own list (its name is longName) is "main".
 */
export function listOf(name, { longName = null, shortNames = [] } = {}) {
  const tail = ' short ([a-z0-9][a-z0-9-]{0,39}) (?:draft )?\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}(?::\\d{2}(?:-\\d+)?)?\\s*$'
  if (longName) {
    const m = new RegExp(`^${escapeRe(longName)}${tail}`).exec(String(name))
    if (m) return `short:${m[1]}`
  }
  const m = new RegExp(tail).exec(String(name))
  if (m && shortNames.includes(m[1])) return `short:${m[1]}`
  const prefix = prefixOf(name)
  return longName && prefix === longName ? 'main' : prefix
}

/** The inventory Lua writes: key=value lines; timeline= and clip= rows are tab separated. */
export function parseInventory(text) {
  const inv = { project: null, current: null, error: null, done: false, timelines: [], clips: [] }
  for (const line of String(text).split('\n')) {
    const i = line.indexOf('=')
    if (i <= 0) continue
    const key = line.slice(0, i)
    const val = line.slice(i + 1)
    if (key === 'project') inv.project = val
    else if (key === 'current') inv.current = val
    else if (key === 'error') inv.error = val
    else if (key === 'done') inv.done = val === 'yes'
    else if (key === 'timeline') {
      const [uid, name, clips = ''] = val.split('\t')
      inv.timelines.push({ uid, name, clips: clips ? clips.split(',') : [] })
    } else if (key === 'clip') {
      const [uid, type = '', file = '', name = ''] = val.split('\t')
      inv.clips.push({ uid, type, file, name })
    }
  }
  return inv
}

/** True when a file sits in one of the raw folders: under the folder resolved from the video folder, or in a folder of that name. */
export function isRaw(file, rawDirs, root, home) {
  if (!file) return false
  const f = path.resolve(file)
  for (const dir of rawDirs ?? []) {
    const abs = path.resolve(root ?? '/', expandHome(dir, home))
    if (f === abs || f.startsWith(abs + path.sep)) return true
    const name = path.basename(abs)
    if (name && f.split(path.sep).slice(0, -1).includes(name)) return true
  }
  return false
}

/**
 * What to delete. inv: parseInventory output. opts: { keepNewest, pattern, rawDirs, root, project, home, longName, shortNames }.
 * The newest keepNewest stay per list (the long video, each Short: listOf), so Short builds never push the long
 * video's timelines out. Returns { problems, keep, drop, otherKept, clipsTotal, dropClips, rawKept, noPathKept, lists }.
 */
export function planPrune(inv, { keepNewest = 3, pattern = DEFAULT_PATTERN, rawDirs = [], root = null, project = null, home, longName = null, shortNames = [], protectedFiles = [] } = {}) {
  const problems = []
  if (inv.error) problems.push(`Resolve said: ${inv.error}`)
  if (project && inv.project && inv.project !== project) problems.push(`Resolve has "${inv.project}" open, but this video's project is "${project}". Open "${project}" in Resolve (File > Project Manager), then run again. Nothing was changed.`)
  if (!Number.isInteger(keepNewest) || keepNewest < 1) problems.push('keepNewest must be 1 or more')
  const re = new RegExp(pattern)
  const cands = []
  const others = []
  inv.timelines.forEach((t, order) => {
    if (re.test(t.name)) cands.push({ ...t, order, stamp: (STAMP.exec(t.name) ?? [])[1] ?? '', list: listOf(t.name, { longName, shortNames }) })
    else others.push(t)
  })
  // newest stamp first; the same stamp: the one listed later is the newer import
  cands.sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : b.order - a.order))
  const keep = []
  const drop = []
  const seen = new Map()
  cands.forEach((t) => {
    const i = seen.get(t.list) ?? 0
    seen.set(t.list, i + 1)
    ;(i < keepNewest || t.uid === inv.current || t.name === inv.current ? keep : drop).push(t)
  })
  const used = new Set()
  for (const t of [...keep, ...others]) for (const c of t.clips) used.add(c)
  let clipsTotal = 0
  const dropClips = []
  const rawKept = []
  const noPathKept = []
  const fcpxmlKept = []
  const protectedSet = new Set([...protectedFiles].map((f) => path.resolve(f)))
  for (const c of inv.clips) {
    if (c.type === 'Timeline') continue
    clipsTotal++
    if (used.has(c.uid)) continue
    if (!c.file) noPathKept.push(c)
    // the newest build's fcpxml uses this file (an overlay on lane 2, say) even if the inventory missed it
    else if (protectedSet.has(path.resolve(c.file))) fcpxmlKept.push(c)
    else if (isRaw(c.file, rawDirs, root, home)) rawKept.push(c)
    else dropClips.push(c)
  }
  if (!inv.timelines.length && !problems.length) problems.push('Resolve reported no timelines: nothing to plan')
  return { problems, keep, drop, otherKept: others.length, clipsTotal, dropClips, rawKept, noPathKept, fcpxmlKept, lists: seen.size, usedClips: [...used] }
}

/** Every file an fcpxml points at (src="file:///..." on assets and media-reps), as absolute paths. */
export function fcpxmlFiles(text) {
  const out = new Set()
  for (const m of String(text).matchAll(/\bsrc\s*=\s*"(file:[^"]+)"/g)) {
    try { out.add(path.resolve(decodeURIComponent(new URL(m[1].replace(/&amp;/g, '&')).pathname))) } catch { /* not a file url */ }
  }
  return [...out]
}

/** The files used by the newest *.fcpxml in each dir (a build writes <cut>.fcpxml to the output folder). Reads the disk only. */
export function newestFcpxmlFiles(dirs) {
  const files = new Set()
  for (const dir of dirs) {
    if (!dir) continue
    let best = null
    try {
      for (const e of fs.readdirSync(dir)) {
        if (!/\.fcpxml$/i.test(e)) continue
        const full = path.join(dir, e)
        const m = fs.statSync(full).mtimeMs
        if (!best || m > best.m) best = { full, m }
      }
      if (best) for (const f of fcpxmlFiles(fs.readFileSync(best.full, 'utf8'))) files.add(f)
    } catch { /* unreadable dir: nothing protected from it */ }
  }
  return [...files]
}

/** The per-build clip folders a build writes (stable.mjs buildClipDir): clips-<MMDD-HHMM>. */
export const CLIP_DIR = /^clips-\d{4}-\d{4}$/

/** The clips-<stamp> folders under each root, down to depth levels. Reads the disk; nothing is changed. */
export function findClipFolders(roots, depth = 4) {
  const found = new Set()
  const walk = (dir, left) => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const full = path.join(dir, e.name)
      if (CLIP_DIR.test(e.name)) found.add(full)
      else if (left > 1 && !e.name.startsWith('.') && e.name !== 'node_modules') walk(full, left - 1)
    }
  }
  for (const r of roots) if (r) walk(r, depth)
  return [...found].sort()
}

/**
 * The folders (from findClipFolders) that no timeline staying in Resolve uses: none of the clips in plan.usedClips
 * (kept timelines and hand-made ones) has its file under the folder. A folder no timeline ever used is listed too.
 */
export function unusedClipFolders(inv, plan, folders) {
  const used = new Set(plan.usedClips)
  const files = inv.clips.filter((c) => used.has(c.uid) && c.file).map((c) => path.resolve(c.file)).concat(plan.fcpxmlKept?.map((c) => path.resolve(c.file)) ?? [])
  return folders.filter((d) => !files.some((f) => f.startsWith(path.resolve(d) + path.sep)))
}

const shortName = (c) => c.name || path.basename(c.file)

/** The plan as lines for the terminal. */
export function formatPlan(plan, { apply = false } = {}) {
  const out = []
  if (plan.problems.length) {
    for (const p of plan.problems) out.push(`  problem: ${p}`)
    return out
  }
  out.push(`  timelines: keep ${plan.keep.length}, drop ${plan.drop.length}, other timelines kept ${plan.otherKept}`)
  // with Shorts in the project, each row says which list it counts against
  const tag = (t) => (plan.lists > 1 ? `  [${t.list}]` : '')
  for (const t of plan.keep) out.push(`    keep  ${t.name}${tag(t)}`)
  for (const t of plan.drop) out.push(`    drop  ${t.name}${tag(t)}`)
  out.push(`  Media Pool clips: ${plan.clipsTotal} in all, ${plan.dropClips.length} used by no kept timeline`)
  for (const c of plan.dropClips) out.push(`    drop  ${shortName(c)}  (${c.file})`)
  if (plan.fcpxmlKept?.length) out.push(`  ${plan.fcpxmlKept.length} unused-looking clip(s) stay because the newest build's fcpxml uses their file: ${plan.fcpxmlKept.map(shortName).join(', ')}`)
  if (plan.rawKept.length) out.push(`  ${plan.rawKept.length} unused clip(s) under a raw folder stay: ${plan.rawKept.map(shortName).join(', ')}`)
  if (plan.noPathKept.length) out.push(`  ${plan.noPathKept.length} unused clip(s) with no file (generators, titles) stay`)
  if (plan.oldFolders?.length) out.push(`  ${plan.oldFolders.length} old per-build clip folder(s) on disk that no kept timeline uses (nothing deleted):`, ...plan.oldFolders.map((d) => `    ${d}`))
  out.push(apply ? '  Files on disk are never deleted; the clips leave the Media Pool only.' : '  Dry run: nothing changed. Run again with --apply to delete the rows marked drop.')
  return out
}
